import { ENEMY_SPECIES, POKEMON_SPECIES } from '../../data/pokemon';
import { TILE_SIZE, type ActiveUnit } from '../../types';
import {
  computeBasicAttackDamage,
  computeStartingUlt,
  selectUnitTarget,
  type BasicAttackDamageResult,
  type UnitTargetCandidate,
} from '../combat';
import { getSpeciesKit } from '../kits';
import { getBranchSpec, isInCircularRange } from '../rules';
import { getSpeciesAttackType, getSpeciesTypes } from '../typeChart';
import { EXTRA_BOLT_DELAY_MS, LEAK_DISTANCE, STATIONARY_MS } from './constants';
import { addUlt, dealDamage, healUnit } from './damage';
import {
  chebyshevDist,
  coreDistance,
  tileCenterX,
  tileCenterY,
  vectorToPmdDir,
} from './geometry';
import { launchProjectile } from './projectiles';
import { nextUid, passiveOf, potentialOf } from './state';
import { computeLiveStats, computeMaxHp } from './stats';
import {
  applyBurn,
  applyPoison,
  applySlow,
  applyStun,
  hasAnyStatus,
} from './statuses';
import type { SimContext, SimEnemy, SimUnit } from './types';
import { castUltimate, findAutoUltTarget } from './ults';

const CLEAVE_SPLASH = { dmgRatio: 0.2, radius: 1.5 };
const ARTILLERY_RADIUS_MULT = 1.2;

export function spawnUnit(
  sim: SimContext,
  speciesId: string,
  gx: number,
  gy: number,
): SimUnit {
  const spec = POKEMON_SPECIES[speciesId];
  const maxHp = computeMaxHp(sim, speciesId);
  const data: ActiveUnit = {
    uid: nextUid(sim.state, 'unit'),
    speciesId,
    branchId: null,
    heldItems: [],
    gx,
    gy,
    hp: maxHp,
    maxHp,
    ult: computeStartingUlt(spec.ultMax, potentialOf(sim, speciesId)),
    ultMax: spec.ultMax,
    autoUlt: spec.ultAutoDefault,
    targetPriority: 'first',
    fainted: false,
    facingDir: 0,
    attackCooldownMs: 0,
    hitCount: 0,
    damageDealt: 0,
    damageTaken: 0,
    healingDone: 0,
  };
  const unit: SimUnit = {
    data,
    x: tileCenterX(gx),
    y: tileCenterY(gy),
    stationaryMs: STATIONARY_MS * 2,
    movePath: [],
    moveTarget: null,
    movedSinceAttack: false,
    cursedByUid: null,
    oranUsedThisWave: false,
    focusSashUsedThisWave: false,
    invulnTimerMs: 0,
    weaknessPolicyTimerMs: 0,
    leftoversTimerMs: 0,
  };
  sim.state.units.push(unit);
  return unit;
}

export function stepUnits(sim: SimContext, dtMs: number): void {
  for (const unit of [...sim.state.units]) {
    if (!unit.data.fainted) stepUnit(sim, unit, dtMs);
  }
}

function stepUnit(sim: SimContext, unit: SimUnit, dtMs: number): void {
  const { data } = unit;
  unit.invulnTimerMs = Math.max(0, unit.invulnTimerMs - dtMs);
  unit.weaknessPolicyTimerMs = Math.max(0, unit.weaknessPolicyTimerMs - dtMs);
  data.attackCooldownMs = Math.max(0, data.attackCooldownMs - dtMs);
  stepLeftovers(sim, unit, dtMs);

  if (unit.movePath.length > 0) {
    stepWalk(sim, unit, dtMs);
    return;
  }
  unit.stationaryMs += dtMs;
  if (unit.cursedByUid) return;

  if (data.autoUlt && data.ult >= data.ultMax) {
    const target = findAutoUltTarget(sim, unit);
    if (target) {
      castUltimate(sim, unit, target.gx, target.gy);
      return;
    }
  }
  if (data.attackCooldownMs > 0 || sim.state.enemies.length === 0) return;

  const stats = computeLiveStats(sim, unit);
  const target = findTargetInRange(sim, unit, stats.range);
  if (!target) return;
  data.facingDir = vectorToPmdDir(
    target.x - unit.x,
    target.y - unit.y,
    data.facingDir,
  );
  data.attackCooldownMs = stats.attackIntervalMs;
  performBasicAttack(sim, unit, target, stats.atk);
}

function stepLeftovers(sim: SimContext, unit: SimUnit, dtMs: number): void {
  const { data } = unit;
  if (data.hp >= data.maxHp || !data.heldItems.includes('leftovers')) return;
  unit.leftoversTimerMs += dtMs;
  if (unit.leftoversTimerMs < 4000) return;
  unit.leftoversTimerMs -= 4000;
  healUnit(
    sim,
    unit,
    Math.max(1, Math.round(data.maxHp * 0.02)),
    unit,
    'regen',
  );
}

// --- Movement ----------------------------------------------------------------

function stepWalk(sim: SimContext, unit: SimUnit, dtMs: number): void {
  const { data } = unit;
  const { moveRange } = POKEMON_SPECIES[data.speciesId];
  let remainingPx = (2.5 + moveRange * 1.5) * TILE_SIZE * (dtMs / 1000);

  while (remainingPx > 0 && unit.movePath.length > 0) {
    const next = unit.movePath[0];
    const dx = tileCenterX(next.gx) - unit.x;
    const dy = tileCenterY(next.gy) - unit.y;
    const dist = Math.hypot(dx, dy);
    data.facingDir = vectorToPmdDir(dx, dy, data.facingDir);
    if (dist > remainingPx) {
      unit.x += (dx * remainingPx) / dist;
      unit.y += (dy * remainingPx) / dist;
      break;
    }
    unit.x = tileCenterX(next.gx);
    unit.y = tileCenterY(next.gy);
    data.gx = next.gx;
    data.gy = next.gy;
    unit.movePath.shift();
    remainingPx -= dist;
  }

  unit.stationaryMs = 0;
  if (unit.movePath.length === 0) {
    unit.moveTarget = null;
    data.facingDir = 0;
    sim.state.revision += 1;
  }
}

/** Puts a unit on a tile at once (PREP moves and teleports). */
export function placeUnit(unit: SimUnit, gx: number, gy: number): void {
  unit.movePath = [];
  unit.moveTarget = null;
  unit.data.gx = gx;
  unit.data.gy = gy;
  unit.x = tileCenterX(gx);
  unit.y = tileCenterY(gy);
  unit.stationaryMs = 0;
  unit.data.facingDir = 0;
}

/** Halts every walk on the last tile reached. */
export function stopAllUnitMovement(sim: SimContext): void {
  for (const unit of sim.state.units) {
    if (unit.movePath.length === 0 && !unit.moveTarget) continue;
    placeUnit(unit, unit.data.gx, unit.data.gy);
  }
}

// --- Targeting ---------------------------------------------------------------

export function findTargetInRange(
  sim: SimContext,
  unit: SimUnit,
  range: number,
): SimEnemy | null {
  const { data } = unit;
  const candidates: UnitTargetCandidate[] = [];
  for (const enemy of sim.state.enemies) {
    if (enemy.hp <= 0) continue;
    if (!isInCircularRange(data.gx, data.gy, enemy.gx, enemy.gy, range)) {
      continue;
    }
    candidates.push({
      uid: enemy.uid,
      gx: enemy.gx,
      gy: enemy.gy,
      hp: enemy.hp,
      speciesId: enemy.speciesId,
      coreProgressDist:
        enemy.path.length > 0
          ? enemy.path.length
          : coreDistance(enemy.gx, enemy.gy),
    });
  }
  if (candidates.length === 0) return null;
  const picked = selectUnitTarget({
    unitGx: data.gx,
    unitGy: data.gy,
    attackType: getSpeciesAttackType(data.speciesId),
    priority: data.targetPriority,
    candidates,
  });
  return sim.state.enemies.find((e) => e.uid === picked?.uid) ?? null;
}

export function isLeaking(enemy: SimEnemy): boolean {
  return coreDistance(enemy.gx, enemy.gy) <= LEAK_DISTANCE;
}

// --- Basic attacks -----------------------------------------------------------

function performBasicAttack(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  atk: number,
): void {
  const { data } = unit;
  const spec = POKEMON_SPECIES[data.speciesId];
  const branch = getBranchSpec(data.speciesId, data.branchId);
  data.hitCount += 1;

  const result = computeBasicAttackDamage({
    baseAtk: atk,
    speciesId: data.speciesId,
    hitCount: data.hitCount,
    branchSpecial: branch?.special,
    heldItems: data.heldItems,
    targetHp: target.hp,
    targetMaxHp: target.maxHp,
    targetHasStatus: hasAnyStatus(target),
    potential: potentialOf(sim, data.speciesId),
    subclass: spec.subclass,
    targetMovementType: ENEMY_SPECIES[target.speciesId]?.movementType,
    targetIsBoss: target.isBoss,
    targetIsLeaking: isLeaking(target),
    isFirstAttackAfterMove: unit.movedSinceAttack,
    attackType: getSpeciesAttackType(data.speciesId),
    defenderTypes: getSpeciesTypes(target.speciesId),
    artifacts: sim.state.artifacts,
  });
  unit.movedSinceAttack = false;

  sim.emit({
    type: 'unit-attacked',
    unitUid: data.uid,
    speciesId: data.speciesId,
  });
  addUlt(sim, unit, result.ultCharge);

  fireShot(sim, unit, target, 0, () =>
    landBasicAttack(sim, unit, target, result),
  );
  if (result.extraBolt) {
    // Rapid-Fire passive: a bare second bolt without on-hit effects.
    fireShot(sim, unit, target, EXTRA_BOLT_DELAY_MS, () =>
      dealBasicDamage(sim, unit, target, result),
    );
  }
}

/** Sends a projectile, or strikes at once for melee attacks. */
function fireShot(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  delayMs: number,
  onArrive: () => void,
): void {
  const spec = POKEMON_SPECIES[unit.data.speciesId];
  if (spec.basicVfx.includes('flight')) {
    launchProjectile(sim, {
      vfxKey: spec.basicVfx,
      impactKey: spec.impactVfx,
      fromX: unit.x,
      fromY: unit.y,
      toX: target.x,
      toY: target.y,
      delayMs,
      onArrive,
    });
    return;
  }
  sim.emit({
    type: 'impact',
    vfxKey: spec.impactVfx,
    x: target.x,
    y: target.y,
    scale: 0.9,
  });
  onArrive();
}

function dealBasicDamage(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  result: BasicAttackDamageResult,
): void {
  dealDamage(sim, target, {
    amount: result.damage,
    sourceUid: unit.data.uid,
    element: getSpeciesAttackType(unit.data.speciesId),
    kind: 'basic',
    isCrit: result.isCrit,
    tier: result.effectivenessTier,
  });
}

function landBasicAttack(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  result: BasicAttackDamageResult,
): void {
  if (target.hp <= 0) return;
  applyOnHitStatuses(sim, unit, target, result);
  dealBasicDamage(sim, unit, target, result);
  dealSplash(sim, unit, target, result.damage);
  if (result.lifestealHeal > 0) {
    healUnit(sim, unit, result.lifestealHeal, unit, 'lifesteal');
  }
  const { data } = unit;
  if (result.recoilPct && !data.fainted && data.hp > 1) {
    const recoil = Math.max(1, Math.round(data.maxHp * result.recoilPct));
    data.hp = Math.max(1, data.hp - recoil);
  }
  dealChain(sim, unit, target, result);
}

function applyOnHitStatuses(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  result: BasicAttackDamageResult,
): void {
  const { uid, speciesId, branchId, hitCount } = unit.data;
  const kit = getSpeciesKit(speciesId);
  const special = getBranchSpec(speciesId, branchId)?.special;

  if (kit.onHitBurn || special === 'burn_spread' || result.inflictBurn) {
    const dps = kit.onHitBurn?.dps ?? 6;
    const durationMs = kit.onHitBurn?.durationMs ?? 3000;
    applyBurn(sim, target, dps, durationMs, uid);
  }
  if (special === 'burn_spread') {
    for (const other of sim.state.enemies) {
      if (other === target) continue;
      if (chebyshevDist(other.gx, other.gy, target.gx, target.gy) <= 1) {
        applyBurn(sim, other, 5, 2500, uid);
      }
    }
  }
  if (kit.onHitPoison) {
    applyPoison(
      sim,
      target,
      kit.onHitPoison.dps,
      kit.onHitPoison.durationMs,
      uid,
    );
  }
  applySlow(
    sim,
    target,
    Math.max(
      kit.onHitSlowMs ?? 0,
      special === 'slow_hit' ? 2000 : 0,
      result.slowDurationMs ?? 0,
    ),
    uid,
  );
  const stun = kit.onHitStunEveryN;
  if (stun && hitCount % stun.everyN === 0) {
    applyStun(sim, target, stun.durationMs, uid);
  }
}

/** Kit splash plus the Cleave passive; Artillery widens it. */
function dealSplash(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  damage: number,
): void {
  const { uid, speciesId } = unit.data;
  const passive = passiveOf(sim, unit);
  const kitSplash = getSpeciesKit(speciesId).onHitSplash;
  let ratio = kitSplash?.dmgRatio ?? 0;
  let radius = kitSplash?.radius ?? 0;
  if (passive === 'Cleave') {
    ratio += CLEAVE_SPLASH.dmgRatio;
    radius = Math.max(radius, CLEAVE_SPLASH.radius);
  } else if (passive === 'Artillery') {
    radius *= ARTILLERY_RADIUS_MULT;
  }
  if (ratio <= 0 || damage <= 0) return;
  const amount = Math.max(1, Math.round(damage * ratio));
  for (const other of [...sim.state.enemies]) {
    if (other === target || other.hp <= 0) continue;
    if (Math.hypot(other.gx - target.gx, other.gy - target.gy) > radius) {
      continue;
    }
    dealDamage(sim, other, {
      amount,
      sourceUid: uid,
      element: getSpeciesAttackType(speciesId),
      kind: 'basic',
    });
  }
}

function dealChain(
  sim: SimContext,
  unit: SimUnit,
  target: SimEnemy,
  { chainDamage, chainTargets }: BasicAttackDamageResult,
): void {
  if (chainDamage <= 0 || chainTargets <= 0) return;
  const hits = sim.state.enemies
    .filter(
      (e) =>
        e !== target &&
        e.hp > 0 &&
        chebyshevDist(e.gx, e.gy, target.gx, target.gy) <= 2,
    )
    .slice(0, chainTargets);
  for (const enemy of hits) {
    dealDamage(sim, enemy, {
      amount: chainDamage,
      sourceUid: unit.data.uid,
      element: getSpeciesAttackType(unit.data.speciesId),
      kind: 'basic',
    });
  }
}
