import { STRUCTURE_SPECS } from '../../data/pokemon';
import type { StructureKind } from '../../types';
import { isNoBuildTile } from '../pathfinding';
import { getRepairCost, getSellRefund, getStructureBuildCost } from '../rules';
import {
  findStructure,
  getStructureAt,
  getUnitAt,
  nextUid,
  setStatus,
} from './state';
import { computeStructureMaxHp } from './stats';
import { explodeBarrel, removeStructure } from './structures';
import type { SimContext, SimStructure } from './types';

function requirePrep(sim: SimContext): boolean {
  if (sim.state.phase === 'PREP') return true;
  setStatus(
    sim,
    'Structures can only be built, moved, repaired or sold during Prep.',
  );
  return false;
}

export function placeStructure(
  sim: SimContext,
  kind: StructureKind,
  gx: number,
  gy: number,
): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const spec = STRUCTURE_SPECS[kind];
  if (isNoBuildTile(gx, gy, state.tiles, state.portals)) {
    setStatus(
      sim,
      'Cannot build on spawn lanes, water moats, or the Bastion Core.',
    );
    return false;
  }
  if (getStructureAt(state, gx, gy) || getUnitAt(state, gx, gy)) {
    setStatus(sim, 'Tile is already occupied.');
    return false;
  }
  const cost = getBuildCost(sim, kind);
  if (state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to build ${spec.name}.`);
    return false;
  }

  state.gold -= cost;
  const maxHp = computeStructureMaxHp(sim, kind);
  const uid = nextUid(state, 'struct');
  state.structures.push({
    data: { uid, kind, gx, gy, hp: maxHp, maxHp, ruined: false },
    zapTimerMs: 0,
  });
  sim.emit({ type: 'structure-built', structureUid: uid, kind });
  setStatus(sim, `Built ${spec.name} (-₽${cost}).`);
  return true;
}

/** Price of the next structure of this kind; copies on the board raise it. */
export function getBuildCost(sim: SimContext, kind: StructureKind): number {
  return getStructureBuildCost(
    kind,
    sim.state.structures.filter((s) => s.data.kind === kind && !s.data.ruined)
      .length,
  );
}

export function moveStructure(
  sim: SimContext,
  uid: string,
  gx: number,
  gy: number,
): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const struct = findStructure(state, uid);
  if (!struct) return false;
  if (
    isNoBuildTile(gx, gy, state.tiles, state.portals) ||
    getStructureAt(state, gx, gy) ||
    getUnitAt(state, gx, gy)
  ) {
    setStatus(sim, 'Cannot move structure to that tile.');
    return false;
  }
  struct.data.gx = gx;
  struct.data.gy = gy;
  setStatus(sim, `Moved ${STRUCTURE_SPECS[struct.data.kind].name}.`);
  return true;
}

export function sellStructure(sim: SimContext, uid: string): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const struct = findStructure(state, uid);
  if (!struct) return false;
  const { kind, hp, maxHp, ruined } = struct.data;
  const hpRatio = ruined ? 0 : hp / Math.max(1, maxHp);
  const refund = getSellRefund(kind, state.artifacts, hpRatio);
  state.gold += refund;
  removeStructure(sim, struct);
  sim.emit({ type: 'structure-sold', structureUid: uid, kind });
  setStatus(sim, `Sold ${STRUCTURE_SPECS[kind].name} (+₽${refund}).`);
  return true;
}

function needsRepair({ data }: SimStructure): boolean {
  return data.ruined || data.hp < data.maxHp;
}

/** Rubble under a unit cannot be rebuilt until the unit steps off. */
function isRubbleOccupied(sim: SimContext, { data }: SimStructure): boolean {
  return data.ruined && Boolean(getUnitAt(sim.state, data.gx, data.gy));
}

function repairCostOf({ data }: SimStructure): number {
  return getRepairCost(data.kind, data.hp, data.maxHp);
}

function restore(sim: SimContext, struct: SimStructure): void {
  sim.state.gold -= repairCostOf(struct);
  struct.data.hp = struct.data.maxHp;
  struct.data.ruined = false;
}

export function repairStructure(sim: SimContext, uid: string): boolean {
  if (!requirePrep(sim)) return false;
  const struct = findStructure(sim.state, uid);
  if (!struct || !needsRepair(struct)) return false;
  const { name } = STRUCTURE_SPECS[struct.data.kind];
  const cost = repairCostOf(struct);
  if (sim.state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to repair ${name}.`);
    return false;
  }
  if (isRubbleOccupied(sim, struct)) {
    setStatus(sim, 'Cannot repair while a Pokémon is standing on the rubble.');
    return false;
  }
  restore(sim, struct);
  sim.emit({ type: 'structure-repaired', count: 1 });
  setStatus(sim, `Repaired ${name} (-₽${cost}).`);
  return true;
}

export function repairAllStructures(sim: SimContext): boolean {
  const { state } = sim;
  if (state.phase !== 'PREP') return false;
  const damaged = state.structures.filter(needsRepair);
  if (damaged.length === 0) {
    setStatus(sim, 'All structures are already at full HP.');
    return false;
  }
  const goldBefore = state.gold;
  let count = 0;
  for (const struct of damaged) {
    if (isRubbleOccupied(sim, struct)) continue;
    if (state.gold < repairCostOf(struct)) break;
    restore(sim, struct);
    count += 1;
  }
  if (count === 0) {
    setStatus(sim, 'Not enough ₽ to repair structures.');
    return false;
  }
  sim.emit({ type: 'structure-repaired', count });
  setStatus(
    sim,
    `Repaired ${count} structure${count === 1 ? '' : 's'} (-₽${goldBefore - state.gold}).`,
  );
  return true;
}

export function detonateBarrel(sim: SimContext, uid: string): boolean {
  const struct = findStructure(sim.state, uid);
  if (!struct || struct.data.kind !== 'barrel' || struct.data.ruined) {
    return false;
  }
  explodeBarrel(sim, struct);
  return true;
}
