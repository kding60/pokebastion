import { STRUCTURE_SPECS } from '../../data/pokemon';
import {
  GRID_COLS,
  GRID_ROWS,
  type StructureKind,
  type UnitStatusBadge,
} from '../../types';
import {
  computeUnitAtk,
  computeUnitAttackIntervalMs,
  computeUnitDef,
  computeUnitMaxHp,
  computeUnitRange,
} from '../combat';
import { getSpeciesKit } from '../kits';
import { getEffectiveStructureMaxHp } from '../rules';
import { STATIONARY_MS } from './constants';
import { getEffects, type BaseStats } from './effectState';
import { chebyshevDist } from './geometry';
import type { LiveStats } from './hooks';
import { getStructureAt, passiveOf, potentialOf, speciesName } from './state';
import type { RunState, SimContext, SimUnit } from './types';

/** Bonus the Buffer passive adds to every aura that unit projects. */
const BUFFER_AURA_BONUS = 0.05;

export function computeMaxHp(
  sim: SimContext,
  speciesId: string,
  branchId: string | null = null,
  heldItems: string[] = [],
): number {
  return computeUnitMaxHp(
    speciesId,
    sim.state.upgrades,
    branchId,
    heldItems,
    potentialOf(sim, speciesId),
  );
}

/**
 * Refreshes max HP. Lasting gains (upgrades, specializations) also heal the
 * unit by as much. Held items do not, or swapping them would be a free heal.
 */
export function recalcUnitMaxHp(
  sim: SimContext,
  unit: SimUnit,
  { isLasting = true } = {},
): void {
  const { data } = unit;
  const prevMax = data.maxHp;
  data.maxHp = computeMaxHp(sim, data.speciesId, data.branchId, data.heldItems);
  if (data.fainted) return;
  const gain = isLasting ? Math.max(0, data.maxHp - prevMax) : 0;
  data.hp = Math.min(data.maxHp, data.hp + gain);
}

/** Refreshes every max HP on the board after an upgrade or relic is gained. */
export function recalcAllMaxHp(sim: SimContext): void {
  for (const unit of sim.state.units) recalcUnitMaxHp(sim, unit);
  for (const { data } of sim.state.structures) {
    const prevMax = data.maxHp;
    data.maxHp = computeStructureMaxHp(sim, data.kind);
    if (!data.ruined) {
      data.hp = Math.min(data.maxHp, data.hp + (data.maxHp - prevMax));
    }
  }
}

export function computeStructureMaxHp(
  sim: SimContext,
  kind: StructureKind,
): number {
  return getEffectiveStructureMaxHp(kind, sim.state.artifacts, sim.state.wave);
}

function isNearWaterOrStructure(
  state: RunState,
  gx: number,
  gy: number,
): boolean {
  for (let ny = gy - 1; ny <= gy + 1; ny++) {
    for (let nx = gx - 1; nx <= gx + 1; nx++) {
      if (nx < 0 || nx >= GRID_COLS || ny < 0 || ny >= GRID_ROWS) continue;
      if (state.tiles[ny][nx] === 'water') return true;
      const struct = getStructureAt(state, nx, ny);
      if (struct && !struct.data.ruined) return true;
    }
  }
  return false;
}

function isAdjacentToWall(state: RunState, gx: number, gy: number): boolean {
  return state.structures.some(
    (s) =>
      !s.data.ruined &&
      STRUCTURE_SPECS[s.data.kind].blocksGround &&
      chebyshevDist(gx, gy, s.data.gx, s.data.gy) <= 1,
  );
}

interface AuraTotals {
  atk: number;
  atkSource: string;
  def: number;
  defSource: string;
  spd: number;
  spdSource: string;
  regenSource: string;
  nearbyAllies: number;
}

/** Strongest of each aura type reaching the unit, plus its ally count. */
function collectAuras(sim: SimContext, unit: SimUnit): AuraTotals {
  const totals: AuraTotals = {
    atk: 0,
    atkSource: '',
    def: 0,
    defSource: '',
    spd: 0,
    spdSource: '',
    regenSource: getSpeciesKit(unit.data.speciesId).auraRegenPerSec
      ? speciesName(unit.data.speciesId)
      : '',
    nearbyAllies: 0,
  };
  for (const other of sim.state.units) {
    if (other.data.fainted || other === unit) continue;
    const dist = chebyshevDist(
      other.data.gx,
      other.data.gy,
      unit.data.gx,
      unit.data.gy,
    );
    if (dist <= 2) totals.nearbyAllies += 1;
    const kit = getSpeciesKit(other.data.speciesId);
    if (dist > (kit.auraRadius ?? 2)) continue;

    const bonus = passiveOf(sim, other) === 'Buffer' ? BUFFER_AURA_BONUS : 0;
    const atk = (kit.auraAtkPct ?? 0) + bonus;
    const def = kit.auraDefPct ?? 0;
    const spd = (kit.auraSpdPct ?? 0) + bonus;
    if (atk > totals.atk) {
      totals.atk = atk;
      totals.atkSource = speciesName(other.data.speciesId);
    }
    if (def > totals.def) {
      totals.def = def;
      totals.defSource = speciesName(other.data.speciesId);
    }
    if (spd > totals.spd) {
      totals.spd = spd;
      totals.spdSource = speciesName(other.data.speciesId);
    }
    if (kit.auraRegenPerSec) {
      totals.regenSource = speciesName(other.data.speciesId);
    }
  }
  return totals;
}

const pct = (ratio: number): number => Math.round(ratio * 100);

/** Species, branch, items, upgrades and Potential, before anything situational. */
function getBaseStats(sim: SimContext, { data }: SimUnit): BaseStats {
  const { baseStats } = getEffects(sim);
  const { uid, speciesId, branchId, heldItems } = data;
  const { upgrades } = sim.state;
  const potential = potentialOf(sim, speciesId);
  const known = baseStats.get(uid);
  if (known?.potential === potential) return known;
  const stats: BaseStats = {
    potential,
    atk: computeUnitAtk(
      speciesId,
      upgrades,
      false,
      branchId,
      heldItems,
      potential,
    ),
    def: computeUnitDef(speciesId, branchId, heldItems, upgrades, potential),
    range: computeUnitRange(
      speciesId,
      branchId,
      upgrades,
      potential,
      undefined,
      heldItems,
    ),
    attackIntervalMs: computeUnitAttackIntervalMs(
      speciesId,
      branchId,
      heldItems,
      upgrades,
      potential,
    ),
  };
  baseStats.set(uid, stats);
  return stats;
}

/**
 * Stats of a unit on the board right now: species, upgrades, items, auras,
 * position and hooks. Pass `badges` to also collect what is affecting it.
 */
export function computeLiveStats(
  sim: SimContext,
  unit: SimUnit,
  badges?: UnitStatusBadge[],
): LiveStats {
  const { data } = unit;
  const { state } = sim;
  const kit = getSpeciesKit(data.speciesId);
  const { atk, def, range, attackIntervalMs } = getBaseStats(sim, unit);
  const stats: LiveStats = { atk, def, range, attackIntervalMs };

  if (data.fainted) {
    badges?.push({
      id: 'fainted',
      label: 'Fainted',
      desc: 'Unit is fainted. Revive during PREP.',
      kind: 'debuff',
      icon: '💀',
    });
    return stats;
  }

  if (unit.cursedByUid) {
    badges?.push({
      id: 'cursed',
      label: 'Cursed',
      desc: 'Cannot attack until it is moved',
      kind: 'debuff',
      icon: '☠',
    });
  }

  const auras = collectAuras(sim, unit);
  let atkMult = 1 + auras.atk;
  if (auras.atk > 0) {
    badges?.push({
      id: 'aura_atk',
      label: `+${pct(auras.atk)}% ATK`,
      desc: `+${pct(auras.atk)}% ATK from ${auras.atkSource} Aura`,
      kind: 'buff',
      icon: '⚔',
    });
  }
  const isStationary = unit.stationaryMs >= STATIONARY_MS;
  if (kit.stationaryAtkPct && isStationary) {
    atkMult += kit.stationaryAtkPct;
    badges?.push({
      id: 'stationary_atk',
      label: `+${pct(kit.stationaryAtkPct)}% Focus`,
      desc: `+${pct(kit.stationaryAtkPct)}% ATK while stationary`,
      kind: 'buff',
      icon: '🎯',
    });
  }
  if (kit.soloAtkPct && auras.nearbyAllies === 0) {
    atkMult += kit.soloAtkPct;
    badges?.push({
      id: 'solo_atk',
      label: `+${pct(kit.soloAtkPct)}% Solo`,
      desc: `+${pct(kit.soloAtkPct)}% ATK with no nearby allies`,
      kind: 'buff',
      icon: '★',
    });
  }
  if (kit.packAtkPerAllyPct && auras.nearbyAllies > 0) {
    const bonus = Math.min(0.3, kit.packAtkPerAllyPct * auras.nearbyAllies);
    atkMult += bonus;
    badges?.push({
      id: 'pack_atk',
      label: `+${pct(bonus)}% Pack`,
      desc: `+${pct(bonus)}% ATK from ${auras.nearbyAllies} nearby allies`,
      kind: 'buff',
      icon: '▲',
    });
  }
  if (unit.weaknessPolicyTimerMs > 0) {
    atkMult += 0.2;
    badges?.push({
      id: 'weakness_policy',
      label: '+20% Policy',
      desc: '+20% ATK from Weakness Policy',
      kind: 'buff',
      icon: '⚡',
    });
  }
  stats.atk = Math.round(stats.atk * atkMult);

  let defMult = 1 + auras.def;
  if (auras.def > 0) {
    badges?.push({
      id: 'aura_def',
      label: `+${pct(auras.def)}% DEF`,
      desc: `+${pct(auras.def)}% DEF from ${auras.defSource} Aura`,
      kind: 'buff',
      icon: '🛡',
    });
  }
  if (
    kit.nearWallOrWaterDefPct &&
    isNearWaterOrStructure(state, data.gx, data.gy)
  ) {
    defMult += kit.nearWallOrWaterDefPct;
    badges?.push({
      id: 'wall_water_def',
      label: `+${pct(kit.nearWallOrWaterDefPct)}% Shell`,
      desc: `+${pct(kit.nearWallOrWaterDefPct)}% DEF near wall or water`,
      kind: 'buff',
      icon: '🌊',
    });
  } else if (
    kit.nearWallOnlyDefPct &&
    isAdjacentToWall(state, data.gx, data.gy)
  ) {
    defMult += kit.nearWallOnlyDefPct;
    badges?.push({
      id: 'wall_def',
      label: `+${pct(kit.nearWallOnlyDefPct)}% Rock`,
      desc: `+${pct(kit.nearWallOnlyDefPct)}% DEF adjacent to wall`,
      kind: 'buff',
      icon: '🪨',
    });
  }
  stats.def = Math.round(stats.def * defMult);

  const spdBonus = (kit.atkSpdBonusPct ?? 0) + auras.spd;
  if (spdBonus > 0) {
    stats.attackIntervalMs = Math.round(
      stats.attackIntervalMs / (1 + spdBonus),
    );
    if (auras.spd > 0) {
      badges?.push({
        id: 'aura_spd',
        label: `+${pct(auras.spd)}% SPD`,
        desc: `+${pct(auras.spd)}% Attack Speed from ${auras.spdSource} Aura`,
        kind: 'buff',
        icon: '⚡',
      });
    }
  }

  if (badges) pushSituationBadges(state, unit, auras.regenSource, badges);
  sim.hooks.modifyUnitStats(sim, unit, stats, badges);
  return stats;
}

function pushSituationBadges(
  state: RunState,
  unit: SimUnit,
  regenSource: string,
  badges: UnitStatusBadge[],
): void {
  const { data } = unit;
  const kit = getSpeciesKit(data.speciesId);
  if (regenSource) {
    badges.push({
      id: 'aura_regen',
      label: 'Regen',
      desc: `Restoring HP from ${regenSource} Aura`,
      kind: 'buff',
      icon: '✚',
    });
  }
  if (kit.stationaryDrPct && unit.stationaryMs >= STATIONARY_MS) {
    badges.push({
      id: 'stationary_dr',
      label: `-${pct(kit.stationaryDrPct)}% DMG`,
      desc: `-${pct(kit.stationaryDrPct)}% Damage Taken while stationary`,
      kind: 'buff',
      icon: '◈',
    });
  }
  if (kit.canTeleport) {
    badges.push({
      id: 'teleport',
      label: 'Teleport',
      desc: 'Instantly teleports to target tile in combat',
      kind: 'buff',
      icon: '✦',
    });
  }

  const support = state.structures.find(
    (s) =>
      !s.data.ruined &&
      (s.data.kind === 'tempo_shrine' || s.data.kind === 'berry_bush') &&
      chebyshevDist(s.data.gx, s.data.gy, data.gx, data.gy) <= 1,
  );
  if (support?.data.kind === 'tempo_shrine') {
    badges.push({
      id: 'tempo_shrine',
      label: '+Ult',
      desc: 'Tempo Shrine: +Ult charge over time',
      kind: 'buff',
      icon: '♫',
    });
  } else if (support) {
    badges.push({
      id: 'berry_bush',
      label: '+Heal',
      desc: 'Berry Bush: +HP regen over time',
      kind: 'buff',
      icon: '🍒',
    });
  }

  if (data.hp / Math.max(1, data.maxHp) < 0.35) {
    badges.push({
      id: 'low_hp',
      label: 'Low HP',
      desc: 'Below 35% HP!',
      kind: 'debuff',
      icon: '!',
    });
  }
}

/** Range alone, for targeting checks and previews. */
export function getUnitRange(sim: SimContext, unit: SimUnit): number {
  const { range } = getBaseStats(sim, unit);
  if (unit.data.fainted) return range;
  return sim.hooks.modifyUnitRange(sim, unit, range);
}

/** True when a living ally other than `unit` with the passive is in reach. */
export function hasPassiveNearby(
  sim: SimContext,
  passive: 'Tactician' | 'Wallguard',
  gx: number,
  gy: number,
  radius: number | 'aura',
  excludeUid?: string,
): boolean {
  return sim.state.units.some((u) => {
    if (u.data.fainted || u.data.uid === excludeUid) return false;
    const reach =
      radius === 'aura'
        ? (getSpeciesKit(u.data.speciesId).auraRadius ?? 2)
        : radius;
    return (
      chebyshevDist(u.data.gx, u.data.gy, gx, gy) <= reach &&
      passiveOf(sim, u) === passive
    );
  });
}
