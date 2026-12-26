import { POKEMON_SPECIES } from '../../data/pokemon';
import { TILE_SIZE, type MovementType } from '../../types';
import {
  isEnemyInAttackRange,
  selectEnemyTarget,
  type EnemyTargetUnit,
} from '../combat';
import {
  CORE_CELLS,
  findEnemyPathToTarget,
  findPath,
  isStructureTarget,
  isWallbreaker,
  planGroundRoute,
  type GridPoint,
} from '../pathfinding';
import { isFlyingSpecies } from '../rules';
import { getMissChance, getMoveFactor, isDisabled } from '../status';
import { stepBoss } from './bosses';
import {
  AGGRO_RADIUS,
  ENEMY_REPATH_MS,
  KNOCKBACK_PX,
  SHOOTER_STAND_RATIO,
} from './constants';
import { attackUnit } from './damage';
import {
  chebyshevDist,
  clamp,
  keyOf,
  manhattanDist,
  tileCenterX,
  tileCenterY,
  vectorToPmdDir,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  worldToGrid,
} from './geometry';
import { triggerHazardsAt } from './hazards';
import { launchProjectile } from './projectiles';
import {
  enemySpec,
  findStructure,
  findUnit,
  getBlockedWallKeys,
  getFlyingUnitKeys,
  getStructureAt,
  isBlockingWall,
  isStanding,
} from './state';
import { applySlow, stepStatuses, stepTileStatuses } from './statuses';
import { enemyHitsStructure, explodeBarrel } from './structures';
import type {
  RunState,
  SimContext,
  SimEnemy,
  SimStructure,
  SimUnit,
} from './types';

/** Shoves are checked this often, so nothing is pushed through an obstacle. */
const SHOVE_STEP_PX = TILE_SIZE / 2;

/** How the enemy gets around. Onix walks like any other when not tunnelling. */
export function movementTypeOf(enemy: SimEnemy): MovementType {
  return enemy.boss?.id === 'onix_tunneler'
    ? 'ground'
    : enemySpec(enemy).movementType;
}

/** A tunnelling boss is committed to its route: nothing may redirect it. */
function isTunnelling({ boss }: SimEnemy): boolean {
  return boss?.id === 'onix_tunneler' && boss.stage === 'tunnel';
}

function ignoresUnits(state: RunState, enemy: SimEnemy): boolean {
  return state.isFinalRush || (enemySpec(enemy).ignoresUnits ?? false);
}

/**
 * Whether an enemy can walk straight up to a unit, each step bringing it closer.
 * If walls or water are in the way, the way round is long: an enemy that set off
 * on it would lose sight of the unit, turn back, see it again and never get
 * anywhere.
 */
function canWalkUpTo(
  state: RunState,
  movementType: MovementType,
  from: GridPoint,
  unit: GridPoint,
): boolean {
  if (movementType === 'fly') return true;
  if (manhattanDist(from.gx, from.gy, unit.gx, unit.gy) <= 1) return true;
  const isOpen = ({ gx, gy }: GridPoint): boolean => {
    const tile = state.tiles[gy][gx];
    if (tile === 'water' || tile === 'tree') return false;
    if (movementType === 'burrow') return true;
    const structure = getStructureAt(state, gx, gy);
    return !structure || !isBlockingWall(structure);
  };
  const dx = Math.sign(unit.gx - from.gx);
  const dy = Math.sign(unit.gy - from.gy);
  return [
    { gx: from.gx + dx, gy: from.gy },
    { gx: from.gx, gy: from.gy + dy },
  ].some(
    (next) =>
      (next.gx !== from.gx || next.gy !== from.gy) &&
      isOpen(next) &&
      canWalkUpTo(state, movementType, next, unit),
  );
}

/**
 * Whether a shooter uses the time until its next shot to get closer. It stays
 * once it has the Core in range.
 */
function isAdvancing(enemy: SimEnemy): boolean {
  const { range = 1, attackIntervalMs = 1000, holdsRange } = enemySpec(enemy);
  const { gx, gy, attackCooldownMs } = enemy;
  return (
    range > 1 &&
    !holdsRange &&
    attackCooldownMs > 0 &&
    attackCooldownMs <= attackIntervalMs * (1 - SHOOTER_STAND_RATIO) &&
    !CORE_CELLS.some((c) => isEnemyInAttackRange(gx, gy, c.gx, c.gy, range))
  );
}

export function stepEnemies(sim: SimContext, dtMs: number): void {
  const { state } = sim;
  const livingUnits: EnemyTargetUnit[] = [];
  for (const { data } of state.units) {
    if (data.fainted || data.hp <= 0) continue;
    livingUnits.push({
      uid: data.uid,
      gx: data.gx,
      gy: data.gy,
      hp: data.hp,
      isFlying: isFlyingSpecies(
        data.speciesId,
        POKEMON_SPECIES[data.speciesId],
      ),
    });
  }
  const flyBlocked = getFlyingUnitKeys(state);

  for (const enemy of [...state.enemies]) {
    if (enemy.hp > 0) stepEnemy(sim, enemy, dtMs, livingUnits, flyBlocked);
  }
}

function stepEnemy(
  sim: SimContext,
  enemy: SimEnemy,
  dtMs: number,
  livingUnits: readonly EnemyTargetUnit[],
  flyBlocked: Set<string>,
): void {
  const { state } = sim;
  const spec = enemySpec(enemy);
  const movementType = movementTypeOf(enemy);
  enemy.attackCooldownMs = Math.max(0, enemy.attackCooldownMs - dtMs);
  enemy.repathTimerMs -= dtMs;

  stepStatuses(sim, enemy, dtMs);
  if (enemy.hp <= 0 || isDisabled(enemy.statuses, enemy.isBoss)) return;

  if (stepBoss(sim, enemy, dtMs)) return;

  triggerHazardsAt(sim, enemy);
  if (enemy.hp <= 0) return;

  if (movementType !== 'fly') {
    const struct = getStructureAt(state, enemy.gx, enemy.gy);
    if (struct && !struct.data.ruined) {
      if (struct.data.kind === 'barrel') {
        explodeBarrel(sim, struct);
        if (enemy.hp <= 0) return;
      } else if (struct.data.kind === 'honey_trap') {
        applySlow(sim, enemy, 2500, struct.data.uid);
      }
    }
  }

  // A wall it has come to break -> units in range -> aggro nearby units -> Core.
  // Walls first, so they shelter the Pokémon behind them.
  if (tryAttackBlockingWall(sim, enemy)) return;
  const decision = selectEnemyTarget({
    gx: enemy.gx,
    gy: enemy.gy,
    range: spec.range ?? 1,
    aggroRadius: AGGRO_RADIUS,
    canReach: (unit) => canWalkUpTo(state, movementType, enemy, unit),
    ignoresUnits: ignoresUnits(state, enemy),
    movementType,
    units: livingUnits,
    coreCells: CORE_CELLS,
  });

  const isOnTheMove = isAdvancing(enemy);
  const victim = findUnit(state, decision.attackUnitUid);
  if (victim && !isOnTheMove) {
    swingAtUnit(sim, enemy, victim);
    return;
  }

  const aggroUnit = findUnit(state, decision.aggroUnitUid);
  if (aggroUnit) {
    if (
      enemy.aggroUnitUid !== aggroUnit.data.uid ||
      enemy.path.length === 0 ||
      enemy.repathTimerMs <= 0
    ) {
      computeEnemyPath(sim, enemy, aggroUnit, flyBlocked);
    }
    moveEnemyAlongPath(sim, enemy, dtMs, flyBlocked);
    return;
  }

  if (enemy.aggroUnitUid !== null) {
    enemy.aggroUnitUid = null;
    enemy.repathTimerMs = 0;
  }

  if (decision.attackCoreCell) {
    attackCore(sim, enemy, decision.attackCoreCell);
    return;
  }

  if (!isOnTheMove && tryShootStructure(sim, enemy)) return;

  if (enemy.path.length === 0 || enemy.repathTimerMs <= 0) {
    computeEnemyPath(sim, enemy, undefined, flyBlocked);
  }
  moveEnemyAlongPath(sim, enemy, dtMs, flyBlocked);
}

// --- Movement ----------------------------------------------------------------

export function resetEnemyPath(enemy: SimEnemy): void {
  enemy.path = [];
  enemy.targetWallUid = null;
  enemy.aggroUnitUid = null;
  enemy.repathTimerMs = 0;
}

export function invalidateEnemyPaths(state: RunState): void {
  for (const enemy of state.enemies) {
    if (isTunnelling(enemy)) continue;
    enemy.path = [];
    enemy.targetWallUid = null;
    enemy.repathTimerMs = 0;
  }
}

export function computeEnemyPath(
  sim: SimContext,
  enemy: SimEnemy,
  aggroUnit?: SimUnit,
  flyBlocked?: Set<string>,
): void {
  const { state } = sim;
  const spec = enemySpec(enemy);
  const movementType = movementTypeOf(enemy);
  const start: GridPoint = { gx: enemy.gx, gy: enemy.gy };

  enemy.repathTimerMs = ENEMY_REPATH_MS;
  enemy.targetWallUid = null;
  enemy.aggroUnitUid = aggroUnit ? aggroUnit.data.uid : null;

  let path: GridPoint[] | null;
  if (!aggroUnit && movementType === 'ground') {
    const route = planGroundRoute(
      start,
      state.tiles,
      state.structures.map((s) => s.data),
      isWallbreaker(spec),
    );
    path = route?.path ?? null;
    enemy.targetWallUid = route?.targetWall?.uid ?? null;
  } else {
    const blockedWalls = getBlockedWallKeys(state);
    const blockedFlyers =
      movementType === 'fly' && !ignoresUnits(state, enemy)
        ? (flyBlocked ?? getFlyingUnitKeys(state))
        : undefined;
    path = aggroUnit
      ? findEnemyPathToTarget(
          start,
          { gx: aggroUnit.data.gx, gy: aggroUnit.data.gy },
          state.tiles,
          blockedWalls,
          movementType,
          blockedFlyers,
        )
      : findPath(start, state.tiles, blockedWalls, movementType, blockedFlyers);
  }

  enemy.path = path && path.length > 0 ? path : [start];
  skipPassedWaypoint(enemy);
}

/** Drops the start tile if the enemy is already on or past its centre. */
function skipPassedWaypoint(enemy: SimEnemy): void {
  if (enemy.path.length <= 1) return;
  const [p0, p1] = enemy.path;
  const ex = enemy.x - tileCenterX(p0.gx);
  const ey = enemy.y - tileCenterY(p0.gy);
  const dx = tileCenterX(p1.gx) - tileCenterX(p0.gx);
  const dy = tileCenterY(p1.gy) - tileCenterY(p0.gy);
  if (Math.hypot(ex, ey) < 4 || ex * dx + ey * dy > 0) enemy.path.shift();
}

/** Pixels per second with slows applied. */
export function getEnemyMoveSpeed(enemy: SimEnemy): number {
  return enemy.speed * TILE_SIZE * getMoveFactor(enemy.statuses, enemy.isBoss);
}

export function moveEnemyAlongPath(
  sim: SimContext,
  enemy: SimEnemy,
  dtMs: number,
  flyBlocked?: Set<string>,
  speedMult = 1,
): void {
  if (enemy.path.length === 0) return;

  while (enemy.path.length > 1) {
    const wx = tileCenterX(enemy.path[0].gx);
    const wy = tileCenterY(enemy.path[0].gy);
    if (Math.hypot(wx - enemy.x, wy - enemy.y) >= 3) break;
    enemy.path.shift();
  }

  const next = enemy.path[0];
  if (
    flyBlocked &&
    movementTypeOf(enemy) === 'fly' &&
    !ignoresUnits(sim.state, enemy) &&
    (next.gx !== enemy.gx || next.gy !== enemy.gy) &&
    flyBlocked.has(keyOf(next.gx, next.gy))
  ) {
    enemy.repathTimerMs = 0;
    return;
  }

  const dx = tileCenterX(next.gx) - enemy.x;
  const dy = tileCenterY(next.gy) - enemy.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) {
    if (enemy.path.length > 1) enemy.path.shift();
    return;
  }

  const step = (getEnemyMoveSpeed(enemy) * speedMult * dtMs) / 1000;
  const ratio = Math.min(1, step / dist);
  enemy.facingDir = vectorToPmdDir(dx, dy, enemy.facingDir);
  placeEnemy(sim, enemy, enemy.x + dx * ratio, enemy.y + dy * ratio);
}

/**
 * Moves an enemy to a world position. Poison and the hooks hear about every
 * tile change, so the enemy may be dead afterwards.
 */
function placeEnemy(
  sim: SimContext,
  enemy: SimEnemy,
  x: number,
  y: number,
): void {
  const from = { gx: enemy.gx, gy: enemy.gy };
  const to = worldToGrid(x, y);
  enemy.x = x;
  enemy.y = y;
  enemy.gx = to.gx;
  enemy.gy = to.gy;
  if (from.gx !== to.gx || from.gy !== to.gy) {
    const tiles = chebyshevDist(from.gx, from.gy, to.gx, to.gy);
    stepTileStatuses(sim, enemy, tiles);
    sim.hooks.onEnemyMovedTile(sim, enemy, from);
  }
}

/** Whether a shove can carry an enemy onto a tile. Flyers go anywhere. */
function canBeShovedTo(
  sim: SimContext,
  enemy: SimEnemy,
  { gx, gy }: GridPoint,
): boolean {
  if (movementTypeOf(enemy) === 'fly') return true;
  if (gx === enemy.gx && gy === enemy.gy) return true;
  const tile = sim.state.tiles[gy][gx];
  if (tile === 'water' || tile === 'tree' || tile === 'core') return false;
  const structure = getStructureAt(sim.state, gx, gy);
  return !structure || !isBlockingWall(structure);
}

/** Slides an enemy along a direction until something is in the way. */
function shoveEnemy(
  sim: SimContext,
  enemy: SimEnemy,
  dx: number,
  dy: number,
  distancePx: number,
): void {
  const length = Math.hypot(dx, dy);
  if (isTunnelling(enemy) || length === 0) return;
  let x = enemy.x;
  let y = enemy.y;
  for (let left = distancePx; left > 0; left -= SHOVE_STEP_PX) {
    const step = Math.min(left, SHOVE_STEP_PX) / length;
    const nx = clamp(x + dx * step, 12, WORLD_WIDTH - 12);
    const ny = clamp(y + dy * step, 12, WORLD_HEIGHT - 12);
    if (!canBeShovedTo(sim, enemy, worldToGrid(nx, ny))) break;
    x = nx;
    y = ny;
  }
  if (x === enemy.x && y === enemy.y) return;
  enemy.path = [];
  placeEnemy(sim, enemy, x, y);
}

/** Pushes an enemy away from a point. Water, trees and walls stop it. */
export function knockbackEnemy(
  sim: SimContext,
  enemy: SimEnemy,
  fromX: number,
  fromY: number,
  strength = 1,
): void {
  shoveEnemy(
    sim,
    enemy,
    enemy.x - fromX,
    enemy.y - fromY,
    KNOCKBACK_PX * strength,
  );
}

/** Drags an enemy towards a point, but not past it. */
export function pullEnemy(
  sim: SimContext,
  enemy: SimEnemy,
  toX: number,
  toY: number,
  distancePx: number,
): void {
  const dx = toX - enemy.x;
  const dy = toY - enemy.y;
  shoveEnemy(sim, enemy, dx, dy, Math.min(distancePx, Math.hypot(dx, dy)));
}

// --- Attacks -----------------------------------------------------------------

/** Turns to the target and swings. False while on cooldown or on a miss. */
function beginAttack(
  sim: SimContext,
  enemy: SimEnemy,
  tx: number,
  ty: number,
  target: 'unit' | 'structure' | 'core',
): boolean {
  enemy.facingDir = vectorToPmdDir(tx - enemy.x, ty - enemy.y, enemy.facingDir);
  if (enemy.attackCooldownMs > 0) return false;
  enemy.attackCooldownMs = enemySpec(enemy).attackIntervalMs ?? 1000;
  sim.emit({ type: 'enemy-attacked', enemyUid: enemy.uid, target });
  const missChance = getMissChance(enemy.statuses);
  if (missChance > 0 && sim.rng() < missChance) {
    const { uid, x, y } = enemy;
    sim.emit({ type: 'enemy-missed', enemyUid: uid, x, y });
    return false;
  }
  return true;
}

/** Ranged enemies fire a projectile; melee ones land the hit at once. */
function deliverAttack(
  sim: SimContext,
  enemy: SimEnemy,
  tx: number,
  ty: number,
  scale: number,
  onHit: () => void,
): void {
  const spec = enemySpec(enemy);
  if ((spec.range ?? 1) > 1 && spec.projectileVfx) {
    launchProjectile(sim, {
      vfxKey: spec.projectileVfx,
      impactKey: spec.hitVfx,
      fromX: enemy.x,
      fromY: enemy.y,
      toX: tx,
      toY: ty,
      onArrive: onHit,
    });
    return;
  }
  sim.emit({ type: 'impact', vfxKey: spec.hitVfx, x: tx, y: ty, scale });
  onHit();
}

function swingAtUnit(sim: SimContext, enemy: SimEnemy, unit: SimUnit): void {
  if (!beginAttack(sim, enemy, unit.x, unit.y, 'unit')) return;
  deliverAttack(sim, enemy, unit.x, unit.y, 0.85, () =>
    attackUnit(sim, unit, enemy),
  );
}

function attackCore(sim: SimContext, enemy: SimEnemy, cell: GridPoint): void {
  const tx = tileCenterX(cell.gx);
  const ty = tileCenterY(cell.gy);
  if (!beginAttack(sim, enemy, tx, ty, 'core')) return;
  deliverAttack(sim, enemy, tx, ty, 0.9, () => {
    sim.state.coreHp = Math.max(0, sim.state.coreHp - enemy.atk);
    sim.emit({ type: 'core-hit', amount: enemy.atk, coreHp: sim.state.coreHp });
  });
}

/** Hits the wall it is after once next to it. True if the enemy is busy with it. */
function tryAttackBlockingWall(sim: SimContext, enemy: SimEnemy): boolean {
  if (movementTypeOf(enemy) !== 'ground' || !enemy.targetWallUid) return false;
  const wall = findStructure(sim.state, enemy.targetWallUid);
  if (!wall || !isStanding(wall)) return false;
  const { gx, gy } = wall.data;
  if (manhattanDist(enemy.gx, enemy.gy, gx, gy) > 1) return false;

  swingAtStructure(sim, enemy, wall);
  return true;
}

/** Shooters stop to fire at the nearest structure in range. True if they do. */
function tryShootStructure(sim: SimContext, enemy: SimEnemy): boolean {
  const range = enemySpec(enemy).range ?? 1;
  if (range <= 1 || ignoresUnits(sim.state, enemy)) return false;
  let nearest: SimStructure | null = null;
  let nearestDist = Infinity;
  for (const struct of sim.state.structures) {
    const { gx, gy } = struct.data;
    if (!isStructureTarget(struct.data)) continue;
    if (!isEnemyInAttackRange(enemy.gx, enemy.gy, gx, gy, range)) continue;
    const dist = Math.hypot(gx - enemy.gx, gy - enemy.gy);
    if (dist < nearestDist) {
      nearest = struct;
      nearestDist = dist;
    }
  }
  if (!nearest) return false;
  swingAtStructure(sim, enemy, nearest);
  return true;
}

function swingAtStructure(
  sim: SimContext,
  enemy: SimEnemy,
  struct: SimStructure,
): void {
  const tx = tileCenterX(struct.data.gx);
  const ty = tileCenterY(struct.data.gy);
  if (!beginAttack(sim, enemy, tx, ty, 'structure')) return;
  deliverAttack(sim, enemy, tx, ty, 0.85, () =>
    enemyHitsStructure(sim, enemy, struct),
  );
}
