import { POKEMON_SPECIES } from '../../data/pokemon';
import { computeEnemyAttackDamage, computeKillBounty } from '../combat';
import { getSpeciesKit } from '../kits';
import { getApKillThreshold, getUltChargeMult } from '../rules';
import {
  getSpeciesAttackType,
  getSpeciesTypes,
  type EffectivenessTier,
} from '../typeChart';
import { mitigateBossDamage, releaseCursesOf } from './bosses';
import { ULT_CHARGE_PER_KILL } from './constants';
import type { HealSource } from './events';
import {
  enemySpec,
  findUnit,
  isAdjacentToAnyStructure,
  potentialOf,
} from './state';
import { computeLiveStats, hasPassiveNearby } from './stats';
import type { EnemyHit, SimContext, SimEnemy, SimUnit } from './types';

/**
 * The only way enemies lose HP. Credits the source unit, runs the damage
 * hooks and resolves the kill. Returns the damage dealt (HP plus barrier).
 */
export function dealDamage(
  sim: SimContext,
  enemy: SimEnemy,
  hit: EnemyHit,
): number {
  if (enemy.hp <= 0) return 0;
  const { state, hooks } = sim;
  const source = findUnit(state, hit.sourceUid) ?? null;

  const wanted = Math.max(0, hooks.modifyDamage(sim, enemy, hit));
  const { toHp, absorbed } = mitigateBossDamage(sim, enemy, wanted);
  const dealt = Math.min(enemy.hp, toHp) + absorbed;
  enemy.hp = Math.max(0, enemy.hp - toHp);
  const isLethal = enemy.hp <= 0;
  if (source) {
    source.data.damageDealt =
      (source.data.damageDealt ?? 0) + Math.round(dealt);
  }

  sim.emit({
    type: 'enemy-damaged',
    enemyUid: enemy.uid,
    sourceUid: hit.sourceUid,
    x: enemy.x,
    y: enemy.y,
    amount: toHp + absorbed,
    kind: hit.kind,
    element: hit.element,
    isCrit: hit.isCrit ?? false,
    isEmpowered: hit.outcome?.empowered ?? false,
    tier: hit.tier,
  });
  hooks.onHit(sim, enemy, hit, dealt, source);
  if (isLethal) resolveKill(sim, enemy, hit, source);
  return dealt;
}

function resolveKill(
  sim: SimContext,
  enemy: SimEnemy,
  hit: EnemyHit,
  killer: SimUnit | null,
): void {
  const { state } = sim;
  const bounty = Math.max(
    1,
    computeKillBounty(
      enemy.bounty,
      state.artifacts.includes('commanders_insignia'),
      killer ? potentialOf(sim, killer.data.speciesId) : 0,
    ),
  );
  state.gold += bounty;
  state.kills += 1;

  let apGained = 0;
  if (state.kills % getApKillThreshold(state.artifacts) === 0) {
    apGained = gainAp(sim, 1);
  }
  if (killer && !killer.data.fainted) {
    addUlt(sim, killer, ULT_CHARGE_PER_KILL);
  }
  if (enemy.boss) releaseCursesOf(sim, enemy);

  sim.emit({
    type: 'enemy-killed',
    enemyUid: enemy.uid,
    speciesId: enemy.speciesId,
    sourceUid: hit.sourceUid,
    x: enemy.x,
    y: enemy.y,
    bounty,
    apGained,
  });
  sim.hooks.onKill(sim, enemy, hit, killer);
}

/** Adds AP up to the cap and returns how much was gained. */
export function gainAp(sim: SimContext, amount: number): number {
  const { state } = sim;
  const gained = Math.max(0, Math.min(amount, state.maxAp - state.ap));
  state.ap += gained;
  return gained;
}

/**
 * Restores HP and returns the amount actually healed. `healer` is the unit
 * whose healing-done stat grows, or null for structures and purchases.
 */
export function healUnit(
  sim: SimContext,
  target: SimUnit,
  amount: number,
  healer: SimUnit | null,
  source: HealSource,
): number {
  if (target.data.fainted) return 0;
  const prevHp = target.data.hp;
  target.data.hp = Math.min(target.data.maxHp, prevHp + amount);
  const healed = Math.round(target.data.hp - prevHp);
  if (healed <= 0) return 0;
  if (healer) {
    healer.data.healingDone = (healer.data.healingDone ?? 0) + healed;
  }
  sim.emit({
    type: 'unit-healed',
    unitUid: target.data.uid,
    x: target.x,
    y: target.y,
    amount: healed,
    source,
  });
  return healed;
}

/**
 * Charges the ult. Pass `raw` to skip charge-rate bonuses (Tempo Shrine and
 * the fixed amounts that effects give).
 */
export function addUlt(
  sim: SimContext,
  unit: SimUnit,
  amount: number,
  raw = false,
): void {
  if (amount <= 0) return;
  const { data } = unit;
  let gain = amount;
  if (!raw) {
    gain *= getUltChargeMult(
      data.speciesId,
      sim.state.upgrades,
      sim.state.artifacts,
      data.heldItems,
    );
    if (
      hasPassiveNearby(sim, 'Tactician', data.gx, data.gy, 'aura', data.uid)
    ) {
      gain *= 1.15;
    }
  }
  const total = data.ult + gain;
  data.ult = Math.min(data.ultMax, total);
  sim.state.revision += 1;
  const overflow = total - data.ultMax;
  if (overflow > 0) sim.hooks.onUltOverflow(sim, unit, overflow);
}

/** Lands an enemy attack on a unit, with every defensive item and passive. */
export function attackUnit(
  sim: SimContext,
  unit: SimUnit,
  enemy: SimEnemy,
): void {
  const { data } = unit;
  if (data.fainted || unit.invulnTimerMs > 0) return;

  const { damage, reflectedThorns, effectivenessTier } =
    computeEnemyAttackDamage({
      enemyAtk: enemy.atk,
      unitDef: computeLiveStats(sim, unit).def,
      unitSpeciesId: data.speciesId,
      unitStationaryMs: unit.stationaryMs,
      unitHeldItems: data.heldItems,
      unitAdjacentToStructure: isAdjacentToAnyStructure(
        sim.state,
        data.gx,
        data.gy,
      ),
      unitPotential: potentialOf(sim, data.speciesId),
      unitSubclass: POKEMON_SPECIES[data.speciesId]?.subclass,
      isMelee: (enemySpec(enemy).range ?? 1) <= 1,
      attackType: getSpeciesAttackType(enemy.speciesId),
      defenderTypes: getSpeciesTypes(data.speciesId),
    });
  const amount = sim.hooks.modifyUnitDamage(sim, unit, damage, enemy);
  hurtUnit(sim, unit, amount, enemy, effectivenessTier);
  if (reflectedThorns > 0) {
    dealDamage(sim, enemy, {
      amount: reflectedThorns,
      sourceUid: data.uid,
      element: null,
      kind: 'thorns',
    });
  }
}

/**
 * The only way units lose HP to enemies. Damage arrives here after every
 * modifier; Focus Sash, reactions to being hit and fainting happen here.
 */
export function hurtUnit(
  sim: SimContext,
  unit: SimUnit,
  amount: number,
  attacker: SimEnemy | null,
  tier?: EffectivenessTier,
): void {
  const { data } = unit;
  if (data.fainted || unit.invulnTimerMs > 0) return;

  const { shield } = unit;
  const absorbed = Math.min(shield.hp, Math.max(0, amount));
  shield.hp -= absorbed;
  const prevHp = data.hp;
  data.hp = Math.max(0, data.hp - Math.max(0, amount - absorbed));
  if (
    data.hp <= 0 &&
    !unit.focusSashUsedThisWave &&
    data.heldItems.includes('focus_sash')
  ) {
    unit.focusSashUsedThisWave = true;
    unit.invulnTimerMs = 1500;
    data.hp = 1;
    sim.emit({
      type: 'unit-endured',
      unitUid: data.uid,
      x: unit.x,
      y: unit.y,
    });
  }
  sim.emit({
    type: 'unit-damaged',
    unitUid: data.uid,
    x: unit.x,
    y: unit.y,
    amount: amount - absorbed,
    absorbed,
    tier,
  });

  const lost = Math.max(0, prevHp - data.hp);
  data.damageTaken = (data.damageTaken ?? 0) + Math.round(lost);
  // A hit the shield stopped is still a hit.
  if (lost + absorbed > 0) {
    if (data.hp > 0) reactToDamage(sim, unit);
    sim.hooks.onUnitDamaged(sim, unit, lost + absorbed, attacker);
  }
  if (data.hp <= 0) faintUnit(sim, unit);
}

/** Kit and item reactions of a unit that survived a hit. */
function reactToDamage(sim: SimContext, unit: SimUnit): void {
  const { data } = unit;
  const kit = getSpeciesKit(data.speciesId);
  if (kit.ultChargeOnHitTaken) addUlt(sim, unit, kit.ultChargeOnHitTaken);
  if (data.heldItems.includes('weakness_policy')) {
    unit.weaknessPolicyTimerMs = 4000;
  }
  if (
    !unit.oranUsedThisWave &&
    data.hp < data.maxHp * 0.35 &&
    data.heldItems.includes('oran_charm')
  ) {
    unit.oranUsedThisWave = true;
    healUnit(
      sim,
      unit,
      Math.max(1, Math.round(data.maxHp * 0.2)),
      unit,
      'item',
    );
  }
}

function faintUnit(sim: SimContext, unit: SimUnit): void {
  unit.data.fainted = true;
  unit.data.hp = 0;
  unit.movePath = [];
  unit.moveTarget = null;
  unit.move = null;
  unit.cursedByUid = null;
  sim.emit({
    type: 'unit-fainted',
    unitUid: unit.data.uid,
    x: unit.x,
    y: unit.y,
  });
  sim.hooks.onUnitFainted(sim, unit);
}
