import { getEvolutionTargets } from '../../data/evolutions';
import { POKEMON_SPECIES } from '../../data/pokemon';
import type { ReserveMember, TargetPriority } from '../../types';
import { computeStartingUlt } from '../combat';
import type { GridPoint } from '../pathfinding';
import {
  canUnitEnterWater,
  getBranchCost,
  getHealCost,
  getPokemonReleaseRefund,
  getReviveCost,
  MAX_ACTIVE_UNITS,
} from '../rules';
import { PREP_INITIAL_POSITIONS } from './constants';
import { healUnit } from './damage';
import { chebyshevDist } from './geometry';
import {
  findUnit,
  isValidUnitTile,
  nextUid,
  potentialOf,
  setStatus,
  speciesName,
} from './state';
import { computeMaxHp, recalcUnitMaxHp } from './stats';
import type { RunState, SimContext, SimUnit } from './types';
import { placeUnit, spawnUnit } from './units';

function requirePrep(sim: SimContext, message: string): boolean {
  if (sim.state.phase === 'PREP') return true;
  setStatus(sim, message);
  return false;
}

/** Free, instant repositioning between waves. */
export function moveUnitInPrep(
  sim: SimContext,
  uid: string,
  gx: number,
  gy: number,
): boolean {
  const { state } = sim;
  const unit = findUnit(state, uid);
  if (state.phase !== 'PREP' || !unit) return false;
  if (!isValidUnitTile(state, gx, gy, unit.data.speciesId)) return false;
  const from = { gx: unit.data.gx, gy: unit.data.gy };
  placeUnit(unit, gx, gy);
  sim.hooks.onUnitMoved(sim, unit, {
    apSpent: 0,
    tiles: chebyshevDist(from.gx, from.gy, gx, gy),
    from,
  });
  return true;
}

export function buyHeal(sim: SimContext, uid: string): boolean {
  const { state } = sim;
  const unit = findUnit(state, uid);
  if (state.phase !== 'PREP' || !unit) return false;
  if (unit.data.fainted || unit.data.hp >= unit.data.maxHp) return false;
  const name = speciesName(unit.data.speciesId);
  const cost = getHealCost(state.wave);
  if (state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to heal ${name}.`);
    return false;
  }
  state.gold -= cost;
  healUnit(sim, unit, unit.data.maxHp, null, 'purchase');
  setStatus(sim, `Healed ${name} (-₽${cost}).`);
  return true;
}

export function buyRevive(sim: SimContext, uid: string): boolean {
  const { state } = sim;
  const unit = findUnit(state, uid);
  if (state.phase !== 'PREP' || !unit?.data.fainted) return false;
  const name = speciesName(unit.data.speciesId);
  const cost = getReviveCost(state.wave);
  if (state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to revive ${name}.`);
    return false;
  }
  state.gold -= cost;
  unit.data.fainted = false;
  unit.data.hp = unit.data.maxHp;
  unit.data.attackCooldownMs = 0;
  sim.emit({ type: 'unit-revived', unitUid: uid, x: unit.x, y: unit.y });
  setStatus(sim, `Revived ${name} (-₽${cost}).`);
  return true;
}

export function specializeUnit(
  sim: SimContext,
  uid: string,
  branchId: string,
): boolean {
  if (!requirePrep(sim, 'Specializing Pokémon is only allowed during Prep.')) {
    return false;
  }
  const { state } = sim;
  const unit = findUnit(state, uid);
  if (!unit || unit.data.branchId) return false;
  const spec = POKEMON_SPECIES[unit.data.speciesId];
  const index = spec.branches.findIndex((b) => b.id === branchId);
  if (index === -1) return false;
  const { name } = spec.branches[index];
  const cost = getBranchCost(spec.id, index);
  if (state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to specialize ${spec.name} into ${name}.`);
    return false;
  }
  state.gold -= cost;
  unit.data.branchId = branchId;
  recalcUnitMaxHp(sim, unit);
  sim.emit({ type: 'unit-specialized', unitUid: uid, branchId });
  setStatus(sim, `${spec.name} specialized into ${name} (-₽${cost})!`);
  return true;
}

export function evolveUnit(
  sim: SimContext,
  uid: string,
  targetSpeciesId: string,
): boolean {
  const unit = findUnit(sim.state, uid);
  const target = POKEMON_SPECIES[targetSpeciesId];
  if (!unit || !target) return false;
  const { data } = unit;
  if (!getEvolutionTargets(data.speciesId).includes(targetSpeciesId)) {
    return false;
  }
  const hpRatio = data.hp / Math.max(1, data.maxHp);
  const prevDefault = POKEMON_SPECIES[data.speciesId].ultAutoDefault;
  data.speciesId = targetSpeciesId;
  data.ultMax = target.ultMax;
  data.ult = Math.min(data.ult, target.ultMax);
  if (prevDefault !== target.ultAutoDefault) {
    data.autoUlt = target.ultAutoDefault;
  }
  data.maxHp = computeMaxHp(
    sim,
    targetSpeciesId,
    data.branchId,
    data.heldItems,
  );
  if (!data.fainted) {
    data.hp = Math.max(1, Math.round(data.maxHp * Math.min(1, hpRatio)));
  }
  sim.emit({
    type: 'unit-evolved',
    unitUid: uid,
    speciesId: targetSpeciesId,
    x: unit.x,
    y: unit.y,
  });
  return true;
}

/** Preferred starting spots first, then any free tile around the Core. */
export function findDeployTile(
  state: RunState,
  speciesId: string,
): GridPoint | null {
  const preferred = PREP_INITIAL_POSITIONS.find((p) =>
    isValidUnitTile(state, p.gx, p.gy, speciesId),
  );
  if (preferred) return preferred;
  for (let radius = 2; radius <= 6; radius++) {
    for (let gy = 9 - radius; gy <= 9 + radius; gy++) {
      for (let gx = 14 - radius; gx <= 14 + radius; gx++) {
        if (isValidUnitTile(state, gx, gy, speciesId)) return { gx, gy };
      }
    }
  }
  return null;
}

/** Turns a unit into the given Pokémon, in the condition it was benched in. */
function takeField(
  sim: SimContext,
  unit: SimUnit,
  member: ReserveMember,
): void {
  const { data } = unit;
  const { speciesId, branchId, hpRatio, fainted, ult } = member;
  const spec = POKEMON_SPECIES[speciesId];
  data.speciesId = speciesId;
  data.branchId = branchId;
  data.maxHp = computeMaxHp(sim, speciesId, branchId, data.heldItems);
  data.fainted = fainted;
  data.hp = fainted ? 0 : Math.max(1, Math.round(data.maxHp * hpRatio));
  data.ultMax = spec.ultMax;
  data.ult =
    ult ?? computeStartingUlt(spec.ultMax, potentialOf(sim, speciesId));
  data.autoUlt = spec.ultAutoDefault;
  data.attackCooldownMs = 0;
  data.hitCount = 0;
}

function benchMember({ state }: SimContext, { data }: SimUnit): ReserveMember {
  return {
    uid: nextUid(state, 'reserve'),
    speciesId: data.speciesId,
    branchId: data.branchId,
    hpRatio: data.hp / Math.max(1, data.maxHp),
    fainted: data.fainted,
    ult: data.ult,
  };
}

/** Returns the uid of the deployed unit, or null if it could not deploy. */
export function deployReserve(
  sim: SimContext,
  reserveUid: string,
): string | null {
  if (!requirePrep(sim, 'Deploying reserves is only allowed during Prep.')) {
    return null;
  }
  const { state } = sim;
  if (state.units.length >= MAX_ACTIVE_UNITS) {
    setStatus(sim, `Maximum ${MAX_ACTIVE_UNITS} deployed Pokémon reached.`);
    return null;
  }
  const member = state.reserve.find((r) => r.uid === reserveUid);
  if (!member) return null;
  const { speciesId } = member;
  const tile = findDeployTile(state, speciesId);
  if (!tile) {
    setStatus(sim, 'No open tile available to deploy.');
    return null;
  }
  state.reserve = state.reserve.filter((r) => r !== member);
  const unit = spawnUnit(sim, speciesId, tile.gx, tile.gy);
  takeField(sim, unit, member);
  setStatus(
    sim,
    `Deployed ${speciesName(speciesId)} (${state.units.length}/${MAX_ACTIVE_UNITS}).`,
  );
  return unit.data.uid;
}

/**
 * Trades places with a benched Pokémon. Held items stay with the place on the
 * board; HP, fainting, Ult charge and specialization go with the Pokémon.
 */
export function swapReserve(
  sim: SimContext,
  uid: string,
  reserveUid: string,
): boolean {
  if (!requirePrep(sim, 'Team swaps are only allowed during Prep.')) {
    return false;
  }
  const { state } = sim;
  const unit = findUnit(state, uid);
  const idx = state.reserve.findIndex((r) => r.uid === reserveUid);
  if (!unit || idx === -1) return false;

  const member = state.reserve[idx];
  const newName = speciesName(member.speciesId);
  const oldName = speciesName(unit.data.speciesId);
  const { gx, gy } = unit.data;
  if (
    state.tiles[gy][gx] === 'water' &&
    !canUnitEnterWater(member.speciesId, POKEMON_SPECIES[member.speciesId])
  ) {
    const dry = findDeployTile(state, member.speciesId);
    if (!dry) {
      setStatus(sim, `No open tile available for ${newName}.`);
      return false;
    }
    placeUnit(unit, dry.gx, dry.gy);
  }
  state.reserve[idx] = benchMember(sim, unit);
  takeField(sim, unit, member);
  setStatus(sim, `Swapped ${oldName} for ${newName}.`);
  return true;
}

export function releaseUnit(sim: SimContext, uid: string): boolean {
  if (!requirePrep(sim, 'Pokémon can only be released during Prep.')) {
    return false;
  }
  const { state } = sim;
  if (state.units.length <= 1) {
    setStatus(sim, 'Cannot release your last active Pokémon.');
    return false;
  }
  const unit = findUnit(state, uid);
  if (!unit) return false;
  const { speciesId, branchId, heldItems } = unit.data;
  state.units = state.units.filter((u) => u !== unit);
  state.heldItemInventory.push(...heldItems);
  const refund = getPokemonReleaseRefund(speciesId, branchId);
  state.gold += refund;
  const count = heldItems.length;
  const note =
    count > 0 ? ` (${count} item${count > 1 ? 's' : ''} moved to bag)` : '';
  setStatus(sim, `Released ${speciesName(speciesId)} (+₽${refund})${note}.`);
  return true;
}

export function releaseReserve(sim: SimContext, reserveUid: string): boolean {
  if (!requirePrep(sim, 'Pokémon can only be released during Prep.')) {
    return false;
  }
  const { state } = sim;
  const member = state.reserve.find((r) => r.uid === reserveUid);
  if (!member) return false;
  const { speciesId, branchId } = member;
  state.reserve = state.reserve.filter((r) => r !== member);
  const refund = getPokemonReleaseRefund(speciesId, branchId);
  state.gold += refund;
  setStatus(
    sim,
    `Released ${speciesName(speciesId)} from reserve (+₽${refund}).`,
  );
  return true;
}

export function toggleAutoUlt(sim: SimContext, uid: string): boolean {
  const unit = findUnit(sim.state, uid);
  if (!unit) return false;
  unit.data.autoUlt = !unit.data.autoUlt;
  return true;
}

export function setTargetPriority(
  sim: SimContext,
  uid: string,
  priority: TargetPriority,
): boolean {
  const unit = findUnit(sim.state, uid);
  if (!unit) return false;
  unit.data.targetPriority = priority;
  return true;
}
