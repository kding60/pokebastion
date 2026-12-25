import { getEvolutionTargets } from '../../data/evolutions';
import { POKEMON_SPECIES } from '../../data/pokemon';
import type { TargetPriority } from '../../types';
import { computeStartingUlt } from '../combat';
import type { GridPoint } from '../pathfinding';
import {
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
  potentialOf,
  setStatus,
  speciesName,
} from './state';
import { computeMaxHp, recalcUnitMaxHp } from './stats';
import type { RunState, SimContext } from './types';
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
  data.speciesId = targetSpeciesId;
  data.ultMax = target.ultMax;
  data.ult = Math.min(data.ult, target.ultMax);
  data.autoUlt = target.ultAutoDefault;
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

/** Returns the uid of the deployed unit, or null if it could not deploy. */
export function deployReserve(
  sim: SimContext,
  speciesId: string,
): string | null {
  if (!requirePrep(sim, 'Deploying reserves is only allowed during Prep.')) {
    return null;
  }
  const { state } = sim;
  if (state.units.length >= MAX_ACTIVE_UNITS) {
    setStatus(sim, `Maximum ${MAX_ACTIVE_UNITS} deployed Pokémon reached.`);
    return null;
  }
  const idx = state.reserveIds.indexOf(speciesId);
  if (idx === -1) return null;
  const tile = findDeployTile(state, speciesId);
  if (!tile) {
    setStatus(sim, 'No open tile available to deploy.');
    return null;
  }
  state.reserveIds.splice(idx, 1);
  const unit = spawnUnit(sim, speciesId, tile.gx, tile.gy);
  setStatus(
    sim,
    `Deployed ${speciesName(speciesId)} (${state.units.length}/${MAX_ACTIVE_UNITS}).`,
  );
  return unit.data.uid;
}

/** Trades places with a benched species; items stay, specialization is lost. */
export function swapReserve(
  sim: SimContext,
  uid: string,
  reserveSpeciesId: string,
): boolean {
  if (!requirePrep(sim, 'Team swaps are only allowed during Prep.')) {
    return false;
  }
  const { state } = sim;
  const unit = findUnit(state, uid);
  const idx = state.reserveIds.indexOf(reserveSpeciesId);
  const spec = POKEMON_SPECIES[reserveSpeciesId];
  if (!unit || idx === -1 || !spec) return false;

  const { data } = unit;
  const oldSpeciesId = data.speciesId;
  state.reserveIds[idx] = oldSpeciesId;
  data.speciesId = reserveSpeciesId;
  data.branchId = null;
  data.maxHp = computeMaxHp(sim, reserveSpeciesId, null, data.heldItems);
  data.hp = data.maxHp;
  data.ultMax = spec.ultMax;
  data.ult = computeStartingUlt(
    spec.ultMax,
    potentialOf(sim, reserveSpeciesId),
  );
  data.autoUlt = spec.ultAutoDefault;
  data.fainted = false;
  data.attackCooldownMs = 0;
  data.hitCount = 0;
  setStatus(sim, `Swapped ${speciesName(oldSpeciesId)} for ${spec.name}.`);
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

export function releaseReserve(sim: SimContext, speciesId: string): boolean {
  if (!requirePrep(sim, 'Pokémon can only be released during Prep.')) {
    return false;
  }
  const { state } = sim;
  const idx = state.reserveIds.indexOf(speciesId);
  if (idx === -1) return false;
  state.reserveIds.splice(idx, 1);
  const refund = getPokemonReleaseRefund(speciesId);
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
