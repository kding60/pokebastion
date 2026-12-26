import { STRUCTURE_SPECS } from '../../data/pokemon';
import { GRID_COLS, GRID_ROWS } from '../../types';
import { computeStatusDurationMs } from '../combat';
import {
  compileTeam,
  createEffectLedger,
  type BoardView,
  type CompiledTeam,
  type EffectLedger,
  type StructureView,
  type UnitView,
} from '../effects';
import type { LiveStats } from './hooks';
import { potentialOf, subclassOf } from './state';
import { computeLiveStats } from './stats';
import type { RunState, SimContext, SimStructure, SimUnit } from './types';

/** What the effect engine needs between calls. Belongs to one run. */
export interface EffectRuntime {
  ledger: EffectLedger;
  /** Depth of the request being applied; see "Loop safety" in `../effects.ts`. */
  depth: number;
  team: CompiledTeam;
  /** What `team` was compiled from, to notice when it is out of date. */
  source: TeamSource;
  /** Stats before auras and effects, by unit. Emptied with every new `team`. */
  baseStats: Map<string, BaseStats>;
}

export interface BaseStats extends LiveStats {
  /** The Potential they were worked out for. */
  potential: number;
}

interface TeamSource {
  members: Array<{
    uid: string;
    speciesId: string;
    branchId: string | null;
    heldItems: string[];
  }>;
  artifacts: string[];
  upgrades: string[];
}

export function createEffectRuntime(): EffectRuntime {
  return {
    ledger: createEffectLedger(),
    depth: 0,
    team: compileTeam({ members: [] }),
    source: { members: [], artifacts: [], upgrades: [] },
    baseStats: new Map(),
  };
}

function isSameList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isUpToDate(source: TeamSource, run: RunState): boolean {
  const { members } = source;
  if (
    members.length !== run.units.length ||
    !isSameList(source.artifacts, run.artifacts) ||
    !isSameList(source.upgrades, run.upgrades)
  ) {
    return false;
  }
  for (let i = 0; i < members.length; i++) {
    const member = members[i];
    const { data } = run.units[i];
    if (
      member.uid !== data.uid ||
      member.speciesId !== data.speciesId ||
      member.branchId !== data.branchId ||
      !isSameList(member.heldItems, data.heldItems)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * The run's effects, recompiled whenever the roster, a branch, an item, a
 * relic or an upgrade has changed. The check costs a few dozen comparisons,
 * so no command has to remember to announce a change.
 */
export function getEffects(sim: SimContext): EffectRuntime {
  const { state } = sim;
  const { effects } = state;
  if (isUpToDate(effects.source, state)) return effects;
  effects.source = {
    members: state.units.map(({ data }) => ({
      uid: data.uid,
      speciesId: data.speciesId,
      branchId: data.branchId,
      heldItems: [...data.heldItems],
    })),
    artifacts: [...state.artifacts],
    upgrades: [...state.upgrades],
  };
  effects.baseStats.clear();
  effects.team = compileTeam({
    ...effects.source,
    trace: sim.trace,
    members: effects.source.members.map((member) => ({
      ...member,
      statusDurationPct: getStatusPassivePct(sim, member.speciesId),
    })),
  });
  return effects;
}

function getStatusPassivePct(sim: SimContext, speciesId: string): number {
  const durationMs = computeStatusDurationMs(
    1000,
    potentialOf(sim, speciesId),
    subclassOf(speciesId),
  );
  return durationMs / 1000 - 1;
}

/** Reads a unit's live state on demand. ATK is only worked out when asked for. */
class LiveUnitView implements UnitView {
  constructor(
    private readonly sim: SimContext,
    readonly unit: SimUnit,
  ) {}
  get uid(): string {
    return this.unit.data.uid;
  }
  get gx(): number {
    return this.unit.data.gx;
  }
  get gy(): number {
    return this.unit.data.gy;
  }
  get hp(): number {
    return this.unit.data.hp;
  }
  get maxHp(): number {
    return this.unit.data.maxHp;
  }
  get ult(): number {
    return this.unit.data.ult;
  }
  get ultMax(): number {
    return this.unit.data.ultMax;
  }
  get atk(): number {
    return computeLiveStats(this.sim, this.unit).atk;
  }
  get stationaryMs(): number {
    return this.unit.stationaryMs;
  }
  get nearWater(): boolean {
    const { tiles } = this.sim.state;
    for (let gy = this.gy - 1; gy <= this.gy + 1; gy++) {
      for (let gx = this.gx - 1; gx <= this.gx + 1; gx++) {
        if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) continue;
        if (tiles[gy][gx] === 'water') return true;
      }
    }
    return false;
  }
}

class LiveStructureView implements StructureView {
  constructor(private readonly structure: SimStructure) {}
  get uid(): string {
    return this.structure.data.uid;
  }
  get gx(): number {
    return this.structure.data.gx;
  }
  get gy(): number {
    return this.structure.data.gy;
  }
  get hp(): number {
    return this.structure.data.hp;
  }
  get maxHp(): number {
    return this.structure.data.maxHp;
  }
  get ruined(): boolean {
    return this.structure.data.ruined;
  }
  get blocksGround(): boolean {
    return STRUCTURE_SPECS[this.structure.data.kind].blocksGround;
  }
}

const unitViews = new WeakMap<SimUnit, LiveUnitView>();
const structureViews = new WeakMap<SimStructure, LiveStructureView>();

export function viewUnit(sim: SimContext, unit: SimUnit): UnitView {
  let view = unitViews.get(unit);
  if (!view) {
    view = new LiveUnitView(sim, unit);
    unitViews.set(unit, view);
  }
  return view;
}

export function viewStructure(structure: SimStructure): StructureView {
  let view = structureViews.get(structure);
  if (!view) {
    view = new LiveStructureView(structure);
    structureViews.set(structure, view);
  }
  return view;
}

/** The field as effects see it: units still standing, live enemies, structures. */
export function viewBoard(sim: SimContext): BoardView {
  const { state } = sim;
  let structures: StructureView[] | undefined;
  const units: UnitView[] = [];
  for (const unit of state.units) {
    if (!unit.data.fainted) units.push(viewUnit(sim, unit));
  }
  return {
    units,
    enemies: state.enemies,
    get structures() {
      return (structures ??= state.structures.map(viewStructure));
    },
  };
}
