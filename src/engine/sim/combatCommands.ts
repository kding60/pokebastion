import { POKEMON_SPECIES } from '../../data/pokemon';
import { getSpeciesKit } from '../kits';
import { findUnitPath } from '../pathfinding';
import { canUnitEnterWater, isInCircularRange } from '../rules';
import { breakCurse } from './bosses';
import { MOVE_AP_COST, ULT_RADIUS } from './constants';
import { chebyshevDist, tileCenterX, tileCenterY } from './geometry';
import { findUnit, isValidUnitTile, setStatus, speciesName } from './state';
import type { SimContext, SimUnit } from './types';
import { castUltimate, findSniperTargetAt } from './ults';
import { placeUnit } from './units';

/** Spends AP to walk (or teleport) a unit to a tile during combat. */
export function orderMove(
  sim: SimContext,
  uid: string,
  gx: number,
  gy: number,
): boolean {
  const { state } = sim;
  const unit = findUnit(state, uid);
  if (state.phase !== 'COMBAT' || !unit || unit.data.fainted) return false;
  const { data } = unit;
  if (data.gx === gx && data.gy === gy) return false;
  if (!isValidUnitTile(state, gx, gy, data.speciesId)) return false;

  const spec = POKEMON_SPECIES[data.speciesId];
  const canTeleport = Boolean(getSpeciesKit(data.speciesId).canTeleport);
  const path = canTeleport
    ? null
    : findUnitPath(
        { gx: data.gx, gy: data.gy },
        { gx, gy },
        state.tiles,
        new Set(), // Their own walls let them through.
        canUnitEnterWater(data.speciesId, spec),
      );
  if (!canTeleport && (!path || path.length < 2)) {
    setStatus(sim, 'No path to that tile.');
    return false;
  }
  if (state.ap < MOVE_AP_COST) {
    setStatus(
      sim,
      `Need ${MOVE_AP_COST} AP to ${canTeleport ? 'teleport' : 'move'} there.`,
    );
    return false;
  }

  state.ap -= MOVE_AP_COST;
  const from = { x: unit.x, y: unit.y, gx: data.gx, gy: data.gy };
  if (path) {
    unit.movePath = path.slice(1);
    unit.moveTarget = { gx, gy };
    unit.move = {
      apSpent: (unit.move?.apSpent ?? 0) + MOVE_AP_COST,
      tiles: unit.move?.tiles ?? 0,
      from: unit.move?.from ?? { gx: from.gx, gy: from.gy },
    };
    unit.stationaryMs = 0;
  } else {
    placeUnit(unit, gx, gy);
  }
  unit.movedSinceAttack = true;
  breakCurse(sim, unit);
  sim.emit({
    type: 'unit-moved',
    unitUid: uid,
    speciesId: data.speciesId,
    apSpent: MOVE_AP_COST,
    teleported: canTeleport,
    fromX: from.x,
    fromY: from.y,
    toX: tileCenterX(gx),
    toY: tileCenterY(gy),
  });
  // Walkers report their move when they arrive.
  if (canTeleport) {
    sim.hooks.onUnitMoved(sim, unit, {
      apSpent: MOVE_AP_COST,
      tiles: chebyshevDist(from.gx, from.gy, gx, gy),
      from: { gx: from.gx, gy: from.gy },
    });
  }
  setStatus(
    sim,
    canTeleport
      ? `${spec.name} teleported (-${MOVE_AP_COST} AP)!`
      : `${spec.name} moving (-${MOVE_AP_COST} AP).`,
  );
  return true;
}

/** Why the unit cannot cast right now, or null if it can. */
export function getUltBlocker(sim: SimContext, unit: SimUnit): string | null {
  const name = speciesName(unit.data.speciesId);
  if (sim.state.phase !== 'COMBAT') {
    return 'Ultimates can only be used during combat.';
  }
  if (unit.data.fainted) return `${name} is fainted.`;
  if (unit.cursedByUid) return `${name} is cursed. Move it to break the curse.`;
  if (unit.data.ult < unit.data.ultMax) {
    return `${name}'s Ultimate is not ready.`;
  }
  return null;
}

/** Manually casts a charged ult on a tile. */
export function castUlt(
  sim: SimContext,
  uid: string,
  gx: number,
  gy: number,
): boolean {
  const unit = findUnit(sim.state, uid);
  if (!unit) return false;
  const blocker = getUltBlocker(sim, unit);
  if (blocker) {
    setStatus(sim, blocker);
    return false;
  }
  const { data } = unit;
  const kit = getSpeciesKit(data.speciesId);
  if (
    kit.ultRange !== undefined &&
    !isInCircularRange(data.gx, data.gy, gx, gy, kit.ultRange)
  ) {
    setStatus(
      sim,
      `Out of Ult range (max ${kit.ultRange} tiles). Click closer or right-click to cancel.`,
    );
    return false;
  }
  if (
    kit.ultMode === 'sniper' &&
    !findSniperTargetAt(sim, gx, gy, kit.ultRadius ?? ULT_RADIUS)
  ) {
    setStatus(
      sim,
      'No enemy in sniper reticle. Click an enemy or right-click to cancel.',
    );
    return false;
  }
  castUltimate(sim, unit, gx, gy);
  return true;
}
