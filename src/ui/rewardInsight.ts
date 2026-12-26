import {
  CLASS_MINOR_UPGRADES,
  SUBCLASS_DEFINITIONS,
  CLASS_DEFINITIONS,
} from '../data/classes';
import { ARTIFACT_CATALOG } from '../data/items';
import { HELD_ITEMS, POKEMON_SPECIES } from '../data/pokemon';
import {
  computeUnitAtk,
  computeUnitAttackIntervalMs,
  computeUnitDef,
  computeUnitMaxHp,
  computeUnitRange,
} from '../engine/combat';
import { getSpeciesRarity } from '../engine/progression';
import {
  MAX_ACTIVE_UNITS,
  MAX_HELD_ITEMS,
  doesMinorUpgradeMatchSpecies,
  getBranchSpec,
  getSpeciesBuildTags,
} from '../engine/rules';
import {
  getSpeciesAttackType,
  getSpeciesTypes,
  type PokemonElementType,
} from '../engine/typeChart';
import type {
  ActiveUnit,
  BuildTag,
  GameSnapshot,
  PokemonClass,
  PokemonRarity,
  RewardOption,
} from '../types';

export type StatKey = 'hp' | 'atk' | 'def' | 'range' | 'aps';

export const STAT_LABELS: Record<StatKey, string> = {
  hp: 'HP',
  atk: 'ATK',
  def: 'DEF',
  range: 'Range',
  aps: 'Attacks/s',
};

export function formatStat(key: StatKey, value: number): string {
  return key === 'aps' ? value.toFixed(2) : `${value}`;
}

export type UnitStats = Record<StatKey, number>;

export interface StatDelta {
  key: StatKey;
  before: number;
  after: number;
}

export interface Beneficiary {
  uid: string;
  speciesId: string;
  name: string;
  /** The stats this choice changes for that Pokémon; empty for rule effects. */
  deltas: StatDelta[];
  reason?: string;
}

export interface RecruitFacts {
  className: PokemonClass;
  role: string;
  types: readonly PokemonElementType[];
  attackType: PokemonElementType;
  /** True when nobody on the team attacks with this type yet. */
  isNewAttackType: boolean;
  isMelee: boolean;
  stats: UnitStats;
  destination: string;
}

export interface RewardInsight {
  rarity: PokemonRarity | null;
  tags: readonly BuildTag[];
  /** Evolution only: the unit's numbers now and after evolving. */
  evolution: { stats: StatDelta[]; warning: string | null } | null;
  recruit: RecruitFacts | null;
  /** Kit of the new form or recruit. */
  kit: { passive: string; ultName: string; ult: string } | null;
  beneficiaries: Beneficiary[];
  affectsWholeTeam: boolean;
}

export type TeamContext = Pick<
  GameSnapshot,
  | 'activeUnits'
  | 'artifacts'
  | 'upgrades'
  | 'pokemonProgress'
  | 'heldItemInventory'
>;

interface Loadout {
  speciesId: string;
  branchId: string | null;
  heldItems: string[];
  artifacts: string[];
  upgrades: string[];
}

export function computeStats(snap: TeamContext, load: Loadout): UnitStats {
  const { speciesId, branchId, heldItems, upgrades } = load;
  const potential = snap.pokemonProgress[speciesId]?.potential ?? 0;
  const intervalMs = computeUnitAttackIntervalMs(
    speciesId,
    branchId,
    heldItems,
    upgrades,
    potential,
  );
  return {
    hp: computeUnitMaxHp(speciesId, upgrades, branchId, heldItems, potential),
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
    aps: Math.round(100000 / Math.max(1, intervalMs)) / 100,
  };
}

function loadoutOf(snap: TeamContext, unit: ActiveUnit): Loadout {
  return {
    speciesId: unit.speciesId,
    branchId: unit.branchId,
    heldItems: unit.heldItems,
    artifacts: snap.artifacts,
    upgrades: snap.upgrades,
  };
}

const STAT_KEYS: readonly StatKey[] = ['hp', 'atk', 'def', 'range', 'aps'];

export function diffStats(before: UnitStats, after: UnitStats): StatDelta[] {
  return STAT_KEYS.filter((key) => before[key] !== after[key]).map((key) => ({
    key,
    before: before[key],
    after: after[key],
  }));
}

function unitName(speciesId: string): string {
  return POKEMON_SPECIES[speciesId]?.name ?? speciesId;
}

function damagePerSecond({ atk, aps }: UnitStats): number {
  return atk * aps;
}

/** How much damage it takes to bring the unit down. */
function toughness({ hp, def }: UnitStats): number {
  return hp * (1 + def / 100);
}

/**
 * Whether `a` gets more out of an item than `b`. Compares what the team gains
 * in total, because a percentage favours whoever has the lowest numbers.
 */
function compareGains(a: Gain, b: Gain): number {
  const gain = (g: Gain, of: (stats: UnitStats) => number): number =>
    of(g.after) - of(g.before);
  return (
    gain(b, damagePerSecond) - gain(a, damagePerSecond) ||
    gain(b, (s) => s.range) - gain(a, (s) => s.range) ||
    gain(b, toughness) - gain(a, toughness)
  );
}

interface Gain {
  before: UnitStats;
  after: UnitStats;
}

/** Stat change on every team member that could hold `itemId`, best first. */
export function getItemBeneficiaries(
  snap: TeamContext,
  itemId: string,
): Beneficiary[] {
  const item = HELD_ITEMS[itemId];
  if (!item) return [];
  return snap.activeUnits
    .filter(
      (u) =>
        u.heldItems.length < MAX_HELD_ITEMS && !u.heldItems.includes(itemId),
    )
    .map((unit) => {
      const load = loadoutOf(snap, unit);
      const before = computeStats(snap, load);
      const after = computeStats(snap, {
        ...load,
        heldItems: [...unit.heldItems, itemId],
      });
      const beneficiary: Beneficiary = {
        uid: unit.uid,
        speciesId: unit.speciesId,
        name: unitName(unit.speciesId),
        deltas: diffStats(before, after),
        ...sharedTagReason(unit, item.tags),
      };
      return { beneficiary, before, after };
    })
    .filter(({ beneficiary: b }) => b.deltas.length > 0 || b.reason)
    .sort(
      (a, b) =>
        Number(Boolean(b.beneficiary.reason)) -
          Number(Boolean(a.beneficiary.reason)) || compareGains(a, b),
    )
    .map(({ beneficiary }) => beneficiary);
}

function sharedTagReason(
  unit: ActiveUnit,
  tags: readonly BuildTag[] | undefined,
): { reason?: string } {
  if (!tags?.length) return {};
  const branch = getBranchSpec(unit.speciesId, unit.branchId);
  if (branch?.tags?.some((t) => tags.includes(t))) {
    return { reason: `Fits ${branch.name}` };
  }
  const open = unit.branchId
    ? []
    : (POKEMON_SPECIES[unit.speciesId]?.branches ?? []).filter((b) =>
        b.tags?.some((t) => tags.includes(t)),
      );
  return open.length > 0 ? { reason: `Fits ${open[0].name}` } : {};
}

function getRelicBeneficiaries(
  snap: TeamContext,
  choice: RewardOption,
): Beneficiary[] {
  const isArtifact = choice.kind === 'artifact';
  const minor = CLASS_MINOR_UPGRADES.find((u) => u.id === choice.id);
  const targetClass =
    choice.targetClass ?? ARTIFACT_CATALOG[choice.id]?.targetClass;

  return snap.activeUnits.flatMap((unit) => {
    const sp = POKEMON_SPECIES[unit.speciesId];
    if (!sp) return [];
    const load = loadoutOf(snap, unit);
    const deltas = diffStats(
      computeStats(snap, load),
      computeStats(snap, {
        ...load,
        artifacts: isArtifact ? [...snap.artifacts, choice.id] : snap.artifacts,
        upgrades: isArtifact ? snap.upgrades : [...snap.upgrades, choice.id],
      }),
    );
    const matchesClass = minor
      ? doesMinorUpgradeMatchSpecies(minor, sp)
      : targetClass !== undefined &&
        (sp.pokeClass === targetClass || sp.secondaryClass === targetClass);
    const tagReason = sharedTagReason(unit, choice.tags);
    if (deltas.length === 0 && !matchesClass && !tagReason.reason) return [];
    return [
      {
        uid: unit.uid,
        speciesId: unit.speciesId,
        name: sp.name,
        deltas,
        ...(matchesClass && deltas.length === 0
          ? { reason: sp.pokeClass }
          : tagReason),
      },
    ];
  });
}

function getChoiceTags(
  snap: TeamContext,
  choice: RewardOption,
): readonly BuildTag[] {
  if (choice.tags?.length) return choice.tags;
  if (choice.kind === 'item' && choice.itemId) {
    return HELD_ITEMS[choice.itemId]?.tags ?? [];
  }
  if (choice.kind === 'artifact') {
    return ARTIFACT_CATALOG[choice.id]?.tags ?? [];
  }
  if (choice.kind === 'recruit' && choice.speciesId) {
    return getSpeciesBuildTags(choice.speciesId);
  }
  if (choice.kind === 'evolve' && choice.targetSpeciesId) {
    const unit = snap.activeUnits.find((u) => u.uid === choice.unitUid);
    return (
      getBranchSpec(choice.targetSpeciesId, unit?.branchId ?? null)?.tags ?? []
    );
  }
  return [];
}

/** Everything a reward card needs to explain what the choice does for you. */
export function describeReward(
  snap: TeamContext & Pick<GameSnapshot, 'reserve'>,
  choice: RewardOption,
): RewardInsight {
  const newSpeciesId =
    choice.kind === 'evolve'
      ? choice.targetSpeciesId
      : choice.kind === 'recruit'
        ? choice.speciesId
        : undefined;
  const newSpecies = newSpeciesId ? POKEMON_SPECIES[newSpeciesId] : undefined;

  const insight: RewardInsight = {
    rarity:
      choice.rarity ?? (newSpecies ? getSpeciesRarity(newSpecies.id) : null),
    tags: getChoiceTags(snap, choice),
    evolution: null,
    recruit: null,
    kit: newSpecies
      ? {
          passive: newSpecies.passiveDesc,
          ultName: newSpecies.ultName,
          ult: newSpecies.ultDesc,
        }
      : null,
    beneficiaries: [],
    affectsWholeTeam: false,
  };

  if (choice.kind === 'evolve' && newSpecies) {
    const unit = snap.activeUnits.find((u) => u.uid === choice.unitUid);
    if (unit) {
      const load = loadoutOf(snap, unit);
      const branch = getBranchSpec(unit.speciesId, unit.branchId);
      const keepsBranch =
        !branch || Boolean(getBranchSpec(newSpecies.id, unit.branchId));
      insight.evolution = {
        stats: diffStats(
          computeStats(snap, load),
          computeStats(snap, { ...load, speciesId: newSpecies.id }),
        ),
        warning: keepsBranch
          ? null
          : `${newSpecies.name} does not keep ${branch.name}.`,
      };
    }
  } else if (choice.kind === 'recruit' && newSpecies) {
    const attackType = getSpeciesAttackType(newSpecies.id);
    insight.recruit = {
      className: newSpecies.pokeClass,
      role: newSpecies.subclass
        ? SUBCLASS_DEFINITIONS[newSpecies.subclass].desc
        : CLASS_DEFINITIONS[newSpecies.pokeClass].purpose,
      types: getSpeciesTypes(newSpecies.id),
      attackType,
      isNewAttackType: !snap.activeUnits.some(
        (u) => getSpeciesAttackType(u.speciesId) === attackType,
      ),
      isMelee: newSpecies.isMelee,
      stats: computeStats(snap, {
        speciesId: newSpecies.id,
        branchId: null,
        heldItems: [],
        artifacts: snap.artifacts,
        upgrades: snap.upgrades,
      }),
      destination:
        snap.activeUnits.length < MAX_ACTIVE_UNITS
          ? 'Joins the board'
          : 'Goes to your reserve',
    };
  } else if (choice.kind === 'item' && choice.itemId) {
    insight.beneficiaries = getItemBeneficiaries(snap, choice.itemId);
  } else if (choice.kind === 'artifact' || choice.kind === 'upgrade') {
    insight.beneficiaries = getRelicBeneficiaries(snap, choice);
  }

  insight.affectsWholeTeam =
    choice.kind !== 'item' &&
    insight.beneficiaries.length > 1 &&
    insight.beneficiaries.length === snap.activeUnits.length;
  return insight;
}
