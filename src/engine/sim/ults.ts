import { ENEMY_SPECIES, POKEMON_SPECIES } from '../../data/pokemon';
import { computeUltPower } from '../combat';
import { getSpeciesKit, type SpeciesKit } from '../kits';
import type { GridPoint } from '../pathfinding';
import { isInCircularRange } from '../rules';
import {
  computeTypeEffectiveness,
  getSpeciesAttackType,
  getSpeciesTypes,
} from '../typeChart';
import { ULT_RADIUS } from './constants';
import { dealDamage, healUnit } from './damage';
import { knockbackEnemy } from './enemies';
import { tileCenterX, tileCenterY, vectorToPmdDir } from './geometry';
import { placeHazard } from './hazards';
import { passiveOf, potentialOf, setStatus } from './state';
import { computeLiveStats, getUnitRange } from './stats';
import { applyBurn, applyPoison, applySlow, applyStun } from './statuses';
import type { SimContext, SimEnemy, SimUnit } from './types';
import { findTargetInRange } from './units';

const HAZARD_ULT_OFFSETS = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Displacer passive: knockback is 25% stronger. */
const DISPLACER_KNOCKBACK_MULT = 1.25;

export function isHealUltSpecies(speciesId: string): boolean {
  return getSpeciesKit(speciesId).ultMode === 'heal_aoe';
}

/** Best single target near a tile: bosses first, then tough and close ones. */
export function findSniperTargetAt(
  sim: SimContext,
  gx: number,
  gy: number,
  radius: number,
): SimEnemy | null {
  let best: SimEnemy | null = null;
  let bestScore = -Infinity;
  for (const enemy of sim.state.enemies) {
    if (enemy.hp <= 0) continue;
    const dist = Math.hypot(enemy.gx - gx, enemy.gy - gy);
    if (dist > radius) continue;
    const score = (enemy.isBoss ? 1000 : 0) + enemy.hp * 0.01 - dist * 10;
    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
}

/** Where an auto-cast ult should land, or null to keep holding it. */
export function findAutoUltTarget(
  sim: SimContext,
  unit: SimUnit,
): GridPoint | null {
  const { data } = unit;
  const kit = getSpeciesKit(data.speciesId);
  const searchRange = kit.ultRange ?? getUnitRange(sim, unit) + 2;
  const inRange = (gx: number, gy: number): boolean =>
    isInCircularRange(data.gx, data.gy, gx, gy, searchRange);

  if (kit.ultMode === 'heal_aoe') {
    let bestAlly: SimUnit | null = null;
    let lowestRatio = 0.85;
    for (const ally of sim.state.units) {
      if (ally.data.fainted || !inRange(ally.data.gx, ally.data.gy)) continue;
      const ratio = ally.data.hp / ally.data.maxHp;
      if (ratio < lowestRatio) {
        lowestRatio = ratio;
        bestAlly = ally;
      }
    }
    if (bestAlly) return { gx: bestAlly.data.gx, gy: bestAlly.data.gy };
    if (!kit.ultSlowMs && !kit.ultStunMs) return null;
  }

  if (kit.ultMode === 'sniper') {
    let best: SimEnemy | null = null;
    let bestScore = -Infinity;
    for (const enemy of sim.state.enemies) {
      if (enemy.hp <= 0 || !inRange(enemy.gx, enemy.gy)) continue;
      const score = (enemy.isBoss ? 100000 : 0) + enemy.hp;
      if (score > bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    return best ? { gx: best.gx, gy: best.gy } : null;
  }

  const target = findTargetInRange(sim, unit, searchRange);
  return target ? { gx: target.gx, gy: target.gy } : null;
}

export interface UltOptions {
  /** Leaves the unit's charge alone (casts granted by effects). */
  isFree?: boolean;
  /** Scales the ult's damage and healing. */
  power?: number;
}

/** Casts the unit's ult on a tile, spending its whole charge. */
export function castUltimate(
  sim: SimContext,
  unit: SimUnit,
  gx: number,
  gy: number,
  { isFree = false, power = 1 }: UltOptions = {},
): void {
  const { data } = unit;
  const spec = POKEMON_SPECIES[data.speciesId];
  const kit = getSpeciesKit(data.speciesId);
  if (!isFree) data.ult = 0;
  data.facingDir = vectorToPmdDir(gx - data.gx, gy - data.gy, data.facingDir);
  sim.emit({
    type: 'ult-cast',
    unitUid: data.uid,
    speciesId: data.speciesId,
    x: tileCenterX(gx),
    y: tileCenterY(gy),
  });

  sim.hooks.onUltCast(sim, unit, { gx, gy, isFree });

  const cast: UltCast = {
    unit,
    kit,
    gx,
    gy,
    radius: kit.ultRadius ?? ULT_RADIUS,
    atk: computeLiveStats(sim, unit).atk,
    power,
    arced: new Set(),
  };
  if (kit.ultHealSelfRatio) {
    const amount = Math.max(1, Math.round(data.maxHp * kit.ultHealSelfRatio));
    healUnit(sim, unit, amount, unit, 'ult');
  }
  if (kit.ultMode === 'heal_aoe') castHeal(sim, cast);
  else if (kit.ultMode === 'sniper') castSniper(sim, cast);
  else if (kit.ultMode === 'chain_storm') castChainStorm(sim, cast);
  else castBlast(sim, cast);

  setStatus(sim, `${spec.name} unleashed ${spec.ultName}!`);
}

interface UltCast {
  unit: SimUnit;
  kit: SpeciesKit;
  gx: number;
  gy: number;
  radius: number;
  atk: number;
  power: number;
  arced: Set<string>;
}

function ultDamage(sim: SimContext, cast: UltCast, powerMult: number): number {
  const { speciesId } = cast.unit.data;
  return computeUltPower(
    cast.atk,
    cast.power,
    false,
    potentialOf(sim, speciesId),
    POKEMON_SPECIES[speciesId].subclass,
    powerMult,
  );
}

/** Deals ult damage with type effectiveness applied. */
function hitWithUlt(
  sim: SimContext,
  { unit, arced }: UltCast,
  enemy: SimEnemy,
  damage: number,
  bonusMult = 1,
): void {
  const element = getSpeciesAttackType(unit.data.speciesId);
  const eff = computeTypeEffectiveness(
    element,
    getSpeciesTypes(enemy.speciesId),
  );
  const typed = Math.max(1, Math.round(damage * eff.multiplier));
  dealDamage(sim, enemy, {
    amount: Math.round(typed * bonusMult),
    sourceUid: unit.data.uid,
    element,
    kind: 'ult',
    isCrit: true,
    tier: eff.tier,
    arced,
  });
}

function enemiesInBlast(sim: SimContext, cast: UltCast): SimEnemy[] {
  return sim.state.enemies.filter(
    (e) =>
      e.hp > 0 && Math.hypot(e.gx - cast.gx, e.gy - cast.gy) <= cast.radius,
  );
}

function castHeal(sim: SimContext, cast: UltCast): void {
  const { unit, kit } = cast;
  const { speciesId, uid } = unit.data;
  const spec = POKEMON_SPECIES[speciesId];
  const amount = computeUltPower(
    cast.atk,
    cast.power,
    true,
    potentialOf(sim, speciesId),
    spec.subclass,
    kit.ultPowerMult ?? 1,
    sim.state.artifacts,
    spec.pokeClass,
  );
  for (const ally of sim.state.units) {
    const dist = Math.hypot(ally.data.gx - cast.gx, ally.data.gy - cast.gy);
    if (dist <= cast.radius) healUnit(sim, ally, amount, unit, 'ult');
  }
  for (const enemy of enemiesInBlast(sim, cast)) {
    if (kit.ultStunMs) applyStun(sim, enemy, kit.ultStunMs, uid);
    if (kit.ultSlowMs) applySlow(sim, enemy, kit.ultSlowMs, uid);
  }
}

function castSniper(sim: SimContext, cast: UltCast): void {
  const { unit, kit } = cast;
  const { data } = unit;
  const target = findSniperTargetAt(sim, cast.gx, cast.gy, cast.radius);
  if (!target) return;
  sim.emit({
    type: 'impact',
    vfxKey: POKEMON_SPECIES[data.speciesId].impactVfx,
    x: target.x,
    y: target.y,
    scale: 1.35,
  });
  let bonus = 1;
  if (kit.ultExecuteBonusPct && target.hp < target.maxHp * 0.5) {
    bonus *= 1 + kit.ultExecuteBonusPct;
  }
  if (
    kit.antiAirBonusPct &&
    ENEMY_SPECIES[target.speciesId]?.movementType === 'fly'
  ) {
    bonus *= 1 + kit.antiAirBonusPct;
  }
  const damage = ultDamage(sim, cast, kit.ultPowerMult ?? 2.3);
  hitWithUlt(sim, cast, target, damage, bonus);
  if (target.hp <= 0 && kit.ultKillRefundRatio) {
    data.ult = Math.min(
      data.ultMax,
      data.ult + Math.round(data.ultMax * kit.ultKillRefundRatio),
    );
    sim.emit({
      type: 'ult-refunded',
      unitUid: data.uid,
      x: unit.x,
      y: unit.y,
    });
  }
}

function castChainStorm(sim: SimContext, cast: UltCast): void {
  const { unit, kit } = cast;
  const { data } = unit;
  const primary = findSniperTargetAt(sim, cast.gx, cast.gy, cast.radius + 1);
  if (!primary) return;
  const damage = ultDamage(sim, cast, kit.ultPowerMult ?? 1.15);
  hitWithUlt(sim, cast, primary, damage);
  applyStun(sim, primary, 900, data.uid);

  const chained = sim.state.enemies
    .filter(
      (e) =>
        e !== primary &&
        e.hp > 0 &&
        Math.hypot(e.gx - primary.gx, e.gy - primary.gy) <= 3.5,
    )
    .slice(0, 4);
  const chainDamage = Math.max(1, Math.round(damage * 0.65));
  for (const enemy of chained) {
    sim.emit({
      type: 'impact',
      vfxKey: POKEMON_SPECIES[data.speciesId].impactVfx,
      x: enemy.x,
      y: enemy.y,
      scale: 0.9,
    });
    dealDamage(sim, enemy, {
      amount: chainDamage,
      sourceUid: data.uid,
      element: getSpeciesAttackType(data.speciesId),
      kind: 'ult',
      arced: cast.arced,
    });
  }
}

/** Area ults, including the hazard and knockback variants. */
function castBlast(sim: SimContext, cast: UltCast): void {
  const { unit, kit, gx, gy } = cast;
  const { uid } = unit.data;
  const isHazardUlt = kit.ultMode === 'hazard' && kit.ultHazardKind;
  if (kit.ultMode === 'hazard' && kit.ultHazardKind) {
    for (const [dx, dy] of HAZARD_ULT_OFFSETS) {
      placeHazard(sim, kit.ultHazardKind, gx + dx, gy + dy, uid, cast.atk);
    }
  }

  const damage = ultDamage(
    sim,
    cast,
    (kit.ultPowerMult ?? 1) * (isHazardUlt ? 0.65 : 1),
  );
  const knockbackMult =
    passiveOf(sim, unit) === 'Displacer' ? DISPLACER_KNOCKBACK_MULT : 1;
  for (const enemy of enemiesInBlast(sim, cast)) {
    if (kit.ultStunMs) applyStun(sim, enemy, kit.ultStunMs, uid);
    if (kit.ultSlowMs) applySlow(sim, enemy, kit.ultSlowMs, uid);
    if (kit.ultBurn) {
      const { dps, durationMs } = kit.ultBurn;
      applyBurn(sim, enemy, dps, durationMs, uid);
    }
    if (kit.ultPoison) {
      const { dps, durationMs } = kit.ultPoison;
      applyPoison(sim, enemy, dps, durationMs, uid);
    }
    if (kit.ultKnockback) {
      knockbackEnemy(
        sim,
        enemy,
        tileCenterX(gx),
        tileCenterY(gy),
        knockbackMult,
      );
    }
    hitWithUlt(sim, cast, enemy, damage);
  }
}
