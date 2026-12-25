import { BOSS_SPECS } from '../../data/bosses';
import { TILE_SIZE, type BossId } from '../../types';
import { findPath, type GridPoint } from '../pathfinding';
import {
  getEnemyMoveSpeed,
  moveEnemyAlongPath,
  resetEnemyPath,
} from './enemies';
import type { BossAction, SimEvent } from './events';
import {
  chebyshevDist,
  coreDistance,
  tileCenterX,
  tileCenterY,
} from './geometry';
import { isStanding, setStatus } from './state';
import { computeLiveStats } from './stats';
import { breakStructure } from './structures';
import type { BossState, SimContext, SimEnemy, SimUnit } from './types';

/** Tuning of the three boss mechanics described in `src/data/bosses.ts`. */
export const BOSS_TUNING = {
  onix: {
    firstBurrowMs: 4000,
    burrowEveryMs: 6000,
    retryMs: 1500,
    minTiles: 3,
    maxTiles: 9,
    tunnelSpeedMult: 3,
    tunnelDamageTaken: 0.25,
    wreckRadius: 1,
    exposedMs: 3500,
    exposedDamageTaken: 1.5,
  },
  gengar: {
    firstCurseMs: 5000,
    curseEveryMs: 9000,
    windupMs: 1200,
    maxCursed: 2,
  },
  mewtwo: {
    barrierHpRatio: 0.12,
    barrierShare: 0.85,
    rechargeMs: 10000,
    staggerMs: 2000,
    teleportAtHpRatio: 0.5,
    teleportWindupMs: 1200,
  },
} as const;

type Onix = Extract<BossState, { id: 'onix_tunneler' }>;
type Gengar = Extract<BossState, { id: 'gengar_curse' }>;
type Mewtwo = Extract<BossState, { id: 'mewtwo_barrier' }>;

function emitBoss(
  sim: SimContext,
  enemy: SimEnemy,
  action: BossAction,
  extra: Partial<Extract<SimEvent, { type: 'boss' }>> = {},
): void {
  if (!enemy.boss) return;
  sim.emit({
    type: 'boss',
    bossId: enemy.boss.id,
    action,
    enemyUid: enemy.uid,
    x: enemy.x,
    y: enemy.y,
    ...extra,
  });
}

/** Gives a freshly spawned boss its mechanic. */
export function initBoss(
  sim: SimContext,
  enemy: SimEnemy,
  bossId: BossId,
): void {
  switch (bossId) {
    case 'onix_tunneler':
      enemy.boss = {
        id: bossId,
        stage: 'prowl',
        timerMs: BOSS_TUNING.onix.firstBurrowMs,
        surface: null,
      };
      break;
    case 'gengar_curse':
      enemy.boss = {
        id: bossId,
        timerMs: BOSS_TUNING.gengar.firstCurseMs,
        windupUnitUid: null,
      };
      break;
    case 'mewtwo_barrier':
      enemy.boss = {
        id: bossId,
        barrier: 0,
        barrierMax: Math.max(
          1,
          Math.round(enemy.maxHp * BOSS_TUNING.mewtwo.barrierHpRatio),
        ),
        rechargeMs: 0,
        staggerMs: 0,
        hasTeleported: false,
        teleportMs: 0,
        teleportTo: null,
      };
      raiseBarrier(sim, enemy, enemy.boss);
      break;
  }
  emitBoss(sim, enemy, 'spawned');
  const spec = BOSS_SPECS[bossId];
  setStatus(sim, `${spec.name}! ${spec.counterplay}`);
}

/** Splits incoming damage into HP loss and what the boss's mechanic absorbs. */
export function mitigateBossDamage(
  sim: SimContext,
  enemy: SimEnemy,
  amount: number,
): { toHp: number; absorbed: number } {
  const { boss } = enemy;
  if (!boss || amount <= 0) return { toHp: amount, absorbed: 0 };
  if (boss.id === 'onix_tunneler') {
    const mult =
      boss.stage === 'tunnel'
        ? BOSS_TUNING.onix.tunnelDamageTaken
        : boss.stage === 'exposed'
          ? BOSS_TUNING.onix.exposedDamageTaken
          : 1;
    return { toHp: Math.max(1, Math.round(amount * mult)), absorbed: 0 };
  }
  if (boss.id === 'mewtwo_barrier' && boss.barrier > 0) {
    const absorbed = Math.min(
      boss.barrier,
      Math.round(amount * BOSS_TUNING.mewtwo.barrierShare),
    );
    boss.barrier -= absorbed;
    if (boss.barrier <= 0) dropBarrier(sim, enemy, boss, 'damage');
    return { toHp: amount - absorbed, absorbed };
  }
  return { toHp: amount, absorbed: 0 };
}

/**
 * Runs the boss's own behaviour for this step. Returns true when the boss is
 * busy (tunnelling, exposed, staggered, teleporting) and must not also walk
 * or attack like a normal enemy.
 */
export function stepBoss(
  sim: SimContext,
  enemy: SimEnemy,
  dtMs: number,
): boolean {
  switch (enemy.boss?.id) {
    case 'onix_tunneler':
      return stepOnix(sim, enemy, enemy.boss, dtMs);
    case 'gengar_curse':
      return stepGengar(sim, enemy, enemy.boss, dtMs);
    case 'mewtwo_barrier':
      return stepMewtwo(sim, enemy, enemy.boss, dtMs);
    default:
      return false;
  }
}

// --- Onix -------------------------------------------------------------------

/**
 * Picks where to surface: the tile further along the wall-ignoring route to
 * the Core that wrecks the most structures.
 */
function pickSurfaceRoute(
  sim: SimContext,
  enemy: SimEnemy,
): GridPoint[] | null {
  const { minTiles, maxTiles, wreckRadius } = BOSS_TUNING.onix;
  const route = findPath(
    { gx: enemy.gx, gy: enemy.gy },
    sim.state.tiles,
    new Set(),
    'burrow',
  );
  if (!route) return null;

  let bestIdx = -1;
  let bestWrecked = -1;
  const last = Math.min(maxTiles, route.length - 1);
  for (let i = minTiles; i <= last; i++) {
    const { gx, gy } = route[i];
    if (coreDistance(gx, gy) < 2) break;
    const wrecked = sim.state.structures.filter(
      (s) =>
        isStanding(s) &&
        chebyshevDist(s.data.gx, s.data.gy, gx, gy) <= wreckRadius,
    ).length;
    if (wrecked >= bestWrecked) {
      bestWrecked = wrecked;
      bestIdx = i;
    }
  }
  return bestIdx < 0 ? null : route.slice(0, bestIdx + 1);
}

function stepOnix(
  sim: SimContext,
  enemy: SimEnemy,
  boss: Onix,
  dtMs: number,
): boolean {
  const tuning = BOSS_TUNING.onix;

  if (boss.stage === 'prowl') {
    boss.timerMs -= dtMs;
    if (boss.timerMs > 0) return false;
    const route = pickSurfaceRoute(sim, enemy);
    if (!route) {
      boss.timerMs = tuning.retryMs;
      return false;
    }
    boss.stage = 'tunnel';
    boss.surface = route[route.length - 1];
    enemy.path = route;
    enemy.targetWallUid = null;
    enemy.aggroUnitUid = null;
    const speed = getEnemyMoveSpeed(enemy) * tuning.tunnelSpeedMult;
    boss.timerMs = Math.round(
      ((route.length - 1) * TILE_SIZE * 1000) / Math.max(1, speed),
    );
    emitBoss(sim, enemy, 'burrowed', {
      x: tileCenterX(boss.surface.gx),
      y: tileCenterY(boss.surface.gy),
      durationMs: boss.timerMs,
    });
    return true;
  }

  if (boss.stage === 'tunnel') {
    boss.timerMs = Math.max(0, boss.timerMs - dtMs);
    moveEnemyAlongPath(sim, enemy, dtMs, undefined, tuning.tunnelSpeedMult);
    if (enemy.hp <= 0) return true;
    const { surface } = boss;
    const hasArrived =
      !surface ||
      Math.hypot(
        tileCenterX(surface.gx) - enemy.x,
        tileCenterY(surface.gy) - enemy.y,
      ) < 2;
    if (hasArrived) surfaceOnix(sim, enemy, boss);
    return true;
  }

  boss.timerMs -= dtMs;
  if (boss.timerMs > 0) return true;
  boss.stage = 'prowl';
  boss.timerMs = tuning.burrowEveryMs;
  resetEnemyPath(enemy);
  emitBoss(sim, enemy, 'recovered');
  return false;
}

function surfaceOnix(sim: SimContext, enemy: SimEnemy, boss: Onix): void {
  boss.stage = 'exposed';
  boss.surface = null;
  boss.timerMs = BOSS_TUNING.onix.exposedMs;
  emitBoss(sim, enemy, 'surfaced', { durationMs: boss.timerMs });
  for (const struct of [...sim.state.structures]) {
    const isNear =
      chebyshevDist(struct.data.gx, struct.data.gy, enemy.gx, enemy.gy) <=
      BOSS_TUNING.onix.wreckRadius;
    if (isNear && isStanding(struct)) breakStructure(sim, struct, enemy);
  }
}

// --- Gengar -----------------------------------------------------------------

function pickCurseTarget(sim: SimContext): SimUnit | null {
  const living = sim.state.units.filter((u) => !u.data.fainted);
  const cursed = living.filter((u) => u.cursedByUid).length;
  // Someone must always be left able to fight.
  const limit = Math.min(BOSS_TUNING.gengar.maxCursed, living.length - 1);
  if (cursed >= limit) return null;

  let best: SimUnit | null = null;
  let bestDamage = -1;
  let bestAtk = -1;
  for (const unit of living) {
    if (unit.cursedByUid) continue;
    const damage = unit.data.damageDealt ?? 0;
    const { atk } = computeLiveStats(sim, unit);
    if (damage > bestDamage || (damage === bestDamage && atk > bestAtk)) {
      best = unit;
      bestDamage = damage;
      bestAtk = atk;
    }
  }
  return best;
}

function stepGengar(
  sim: SimContext,
  enemy: SimEnemy,
  boss: Gengar,
  dtMs: number,
): boolean {
  boss.timerMs -= dtMs;
  if (boss.timerMs > 0) return false;

  if (boss.windupUnitUid) {
    const target = sim.state.units.find(
      (u) => u.data.uid === boss.windupUnitUid,
    );
    boss.windupUnitUid = null;
    boss.timerMs = BOSS_TUNING.gengar.curseEveryMs;
    // Moving during the windup dodges the curse.
    if (target && !target.data.fainted && target.movePath.length === 0) {
      target.cursedByUid = enemy.uid;
      emitBoss(sim, enemy, 'cursed', {
        unitUid: target.data.uid,
        x: target.x,
        y: target.y,
      });
    }
    return false;
  }

  const target = pickCurseTarget(sim);
  if (!target) {
    boss.timerMs = BOSS_TUNING.gengar.windupMs;
    return false;
  }
  boss.windupUnitUid = target.data.uid;
  boss.timerMs = BOSS_TUNING.gengar.windupMs;
  emitBoss(sim, enemy, 'curse_windup', {
    unitUid: target.data.uid,
    x: target.x,
    y: target.y,
    durationMs: boss.timerMs,
  });
  return false;
}

/** Frees a unit from a curse. Called when it moves. */
export function breakCurse(sim: SimContext, unit: SimUnit): void {
  // Moving away also dodges a curse that is still winding up.
  for (const enemy of sim.state.enemies) {
    if (
      enemy.boss?.id === 'gengar_curse' &&
      enemy.boss.windupUnitUid === unit.data.uid
    ) {
      enemy.boss.windupUnitUid = null;
      enemy.boss.timerMs = BOSS_TUNING.gengar.curseEveryMs;
    }
  }
  if (!unit.cursedByUid) return;
  const caster = sim.state.enemies.find((e) => e.uid === unit.cursedByUid);
  unit.cursedByUid = null;
  if (caster) {
    emitBoss(sim, caster, 'curse_broken', {
      unitUid: unit.data.uid,
      x: unit.x,
      y: unit.y,
    });
  }
}

/** Frees everyone cursed by a boss that has just died. */
export function releaseCursesOf(sim: SimContext, enemy: SimEnemy): void {
  for (const unit of sim.state.units) {
    if (unit.cursedByUid === enemy.uid) breakCurse(sim, unit);
  }
}

// --- Mewtwo -----------------------------------------------------------------

function raiseBarrier(sim: SimContext, enemy: SimEnemy, boss: Mewtwo): void {
  boss.barrier = boss.barrierMax;
  boss.rechargeMs = 0;
  emitBoss(sim, enemy, 'barrier_raised');
}

function dropBarrier(
  sim: SimContext,
  enemy: SimEnemy,
  boss: Mewtwo,
  cause: 'damage' | 'reaction',
): void {
  boss.barrier = 0;
  boss.rechargeMs = BOSS_TUNING.mewtwo.rechargeMs;
  emitBoss(sim, enemy, 'barrier_broken', { cause });
}

/**
 * Shatters a boss's barrier at once and staggers it. Status reactions call
 * this; plain damage only wears the barrier down. Returns false when the
 * enemy has no barrier up.
 */
export function shatterBarrier(sim: SimContext, enemy: SimEnemy): boolean {
  const { boss } = enemy;
  if (enemy.hp <= 0 || boss?.id !== 'mewtwo_barrier' || boss.barrier <= 0) {
    return false;
  }
  boss.staggerMs = BOSS_TUNING.mewtwo.staggerMs;
  dropBarrier(sim, enemy, boss, 'reaction');
  return true;
}

function stepMewtwo(
  sim: SimContext,
  enemy: SimEnemy,
  boss: Mewtwo,
  dtMs: number,
): boolean {
  if (boss.teleportTo) {
    boss.teleportMs -= dtMs;
    if (boss.teleportMs <= 0) finishTeleport(sim, enemy, boss);
    return true;
  }
  if (
    !boss.hasTeleported &&
    enemy.hp <= enemy.maxHp * BOSS_TUNING.mewtwo.teleportAtHpRatio
  ) {
    startTeleport(sim, enemy, boss);
    return true;
  }
  if (boss.barrier <= 0) {
    boss.rechargeMs -= dtMs;
    if (boss.rechargeMs <= 0) raiseBarrier(sim, enemy, boss);
  }
  if (boss.staggerMs > 0) {
    boss.staggerMs -= dtMs;
    return true;
  }
  return false;
}

function startTeleport(sim: SimContext, enemy: SimEnemy, boss: Mewtwo): void {
  const cells = sim.state.portals.map((p) => p.cells[0]);
  let target: GridPoint = { gx: enemy.gx, gy: enemy.gy };
  let farthest = -1;
  for (const cell of cells) {
    const dist = Math.hypot(cell.gx - enemy.gx, cell.gy - enemy.gy);
    if (dist > farthest) {
      farthest = dist;
      target = cell;
    }
  }
  boss.hasTeleported = true;
  boss.teleportTo = target;
  boss.teleportMs = BOSS_TUNING.mewtwo.teleportWindupMs;
  emitBoss(sim, enemy, 'teleport_windup', {
    x: tileCenterX(target.gx),
    y: tileCenterY(target.gy),
    durationMs: boss.teleportMs,
  });
}

function finishTeleport(sim: SimContext, enemy: SimEnemy, boss: Mewtwo): void {
  const { teleportTo } = boss;
  if (!teleportTo) return;
  boss.teleportTo = null;
  enemy.gx = teleportTo.gx;
  enemy.gy = teleportTo.gy;
  enemy.x = tileCenterX(teleportTo.gx);
  enemy.y = tileCenterY(teleportTo.gy);
  resetEnemyPath(enemy);
  raiseBarrier(sim, enemy, boss);
  emitBoss(sim, enemy, 'teleported');
}
