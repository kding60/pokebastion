import { CLASS_MINOR_UPGRADES, CLASS_MINOR_UPGRADE_MAP } from '../data/classes';
import { getBaseFamilyId, getEvolutionTargets } from '../data/evolutions';
import {
  ENEMY_SPECIES,
  HELD_ITEMS,
  POKEMON_SPECIES,
  REWARD_POOL,
  STRUCTURE_SPECS,
} from '../data/pokemon';
import { isActiveSpecies } from '../data/roster';
import {
  RUN_DIFFICULTY_BY_ID,
  RUN_WAVE_COUNT,
  type WaveDefinition,
  type WaveSpawnGroup,
} from '../data/waves';
import {
  BuildTag,
  EnemySpecies,
  GamePhase,
  MinorUpgradeSpec,
  PokemonBranch,
  PokemonRarity,
  PokemonSpecies,
  RewardOption,
  RunDifficulty,
  StructureKind,
} from '../types';

export const HEAL_COST = 15;
export const REVIVE_COST = 35;
export const RARE_CANDY_COST = 150;
export const SELL_REFUND_RATE = 0.7;
export const REPAIR_COST_RATE = 0.5;
export const BASE_AP_KILL_THRESHOLD = 6;
export const TEMPORAL_GEAR_KILL_THRESHOLD = 4;
export const WAVE_AP_RECOVERY = 3;
export const DRAFT_BUDGET = 10;
export const MAX_ACTIVE_UNITS = 6;
export const MAX_RESERVE_UNITS = 3;
export const MAX_HELD_ITEMS = 3;
export const SHOP_OFFER_COUNT = 4;
export const BOSS_HP_MULT = 3.5;
export const BOSS_ATK_MULT = 1.6;
export const BOSS_BOUNTY_MULT = 3;

const WATER_SPECIES_IDS = new Set([
  '0007',
  '0008',
  '0009',
  '0054',
  '0055',
  '0060',
  '0061',
  '0062',
  '0072',
  '0073',
  '0079',
  '0080',
  '0086',
  '0087',
  '0090',
  '0091',
  '0098',
  '0099',
  '0116',
  '0117',
  '0118',
  '0119',
  '0120',
  '0121',
  '0129',
  '0130',
  '0131',
  '0134',
  '0138',
  '0139',
  '0140',
  '0141',
]);

/** Returns true if a Pokémon species can be placed on and move through water tiles. */
export function isWaterSpecies(
  speciesId: string,
  spec?: Pick<PokemonSpecies, 'canEnterWater'>,
): boolean {
  return spec?.canEnterWater ?? WATER_SPECIES_IDS.has(speciesId);
}

const FLYING_SPECIES_IDS = new Set([
  '0006',
  '0012',
  '0016',
  '0017',
  '0018',
  '0021',
  '0022',
  '0041',
  '0042',
  '0083',
  '0084',
  '0085',
  '0123',
  '0130',
  '0142',
  '0144',
  '0145',
  '0146',
  '0149',
]);

/** Returns true if a Pokémon species is a flying unit that blocks enemy flyers. */
export function isFlyingSpecies(
  speciesId: string,
  spec?: Pick<PokemonSpecies, 'canFly'>,
): boolean {
  return spec?.canFly ?? FLYING_SPECIES_IDS.has(speciesId);
}

/** Returns true if a Pokémon species can be placed on and move over water tiles (Water or Flying). */
export function canUnitEnterWater(
  speciesId: string,
  spec?: Pick<PokemonSpecies, 'canEnterWater' | 'canFly'>,
): boolean {
  return isWaterSpecies(speciesId, spec) || isFlyingSpecies(speciesId, spec);
}

/**
 * Whether the old SHOP phase follows `wave`.
 * @deprecated The shop is open in every PREP. Delete once BattleScene and
 * hudSidePanel stop importing this.
 */
export function isShopAfterWave(wave: number, maxWaves: number): boolean {
  return wave > 0 && wave < maxWaves && wave % 5 === 0;
}

export function getDraftCost(speciesIds: string[]): number {
  return speciesIds.reduce(
    (sum, id) => sum + (POKEMON_SPECIES[id]?.draftCost ?? 0),
    0,
  );
}

export function canDraftSpecies(
  currentIds: string[],
  speciesId: string,
  budget = DRAFT_BUDGET,
  maxUnits = MAX_ACTIVE_UNITS,
): boolean {
  const sp = POKEMON_SPECIES[speciesId];
  if (!sp || !isActiveSpecies(speciesId)) return false;
  if (currentIds.includes(speciesId)) return false;
  if (currentIds.length >= maxUnits) return false;
  return getDraftCost(currentIds) + sp.draftCost <= budget;
}

export function getBranchSpec(
  speciesId: string,
  branchId: string | null,
): PokemonBranch | undefined {
  if (!branchId) return undefined;
  return POKEMON_SPECIES[speciesId]?.branches.find((b) => b.id === branchId);
}

export function chebyshevDist(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function doesMinorUpgradeMatchSpecies(
  upgrade: MinorUpgradeSpec,
  species: Pick<PokemonSpecies, 'pokeClass' | 'secondaryClass' | 'subclass'>,
): boolean {
  const matchesClass =
    species.pokeClass === upgrade.targetClass ||
    species.secondaryClass === upgrade.targetClass;
  if (!matchesClass) return false;
  if (upgrade.targetSubclass && species.subclass !== upgrade.targetSubclass) {
    return false;
  }
  return true;
}

export function getEligibleMinorUpgrades(
  species: Pick<PokemonSpecies, 'pokeClass' | 'secondaryClass' | 'subclass'>,
  ownedUpgradeIds: readonly string[] | ReadonlySet<string> = [],
): MinorUpgradeSpec[] {
  const owned =
    ownedUpgradeIds instanceof Set ? ownedUpgradeIds : new Set(ownedUpgradeIds);
  return CLASS_MINOR_UPGRADES.filter(
    (u) => !owned.has(u.id) && doesMinorUpgradeMatchSpecies(u, species),
  );
}

export function getMatchingMinorUpgrades(
  speciesId: string,
  upgrades: string[],
): MinorUpgradeSpec[] {
  const sp = POKEMON_SPECIES[speciesId];
  if (!sp || upgrades.length === 0) return [];
  const matched: MinorUpgradeSpec[] = [];
  for (const id of upgrades) {
    const spec = CLASS_MINOR_UPGRADE_MAP[id];
    if (spec && doesMinorUpgradeMatchSpecies(spec, sp)) {
      matched.push(spec);
    }
  }
  return matched;
}

/**
 * Returns the AP cost to move from (fromX, fromY) to (toX, toY), or null if same tile.
 * During PREP phase, any reachable tile costs 0 AP;
 * during COMBAT, moving to any valid tile costs 1 AP.
 */
export function getMovementCost(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  _moveRange: number,
  phase: GamePhase,
): number | null {
  if (fromX === toX && fromY === toY) return null;
  if (phase === 'PREP') return 0;
  return 1;
}

type StatModifiers = {
  hpMult?: number;
  atkMult?: number;
  defBonus?: number;
  rangeBonus?: number;
  attackIntervalMult?: number;
};

function applyStatModifiers(
  speciesId: string,
  branchId: string | null,
  heldItems: string[],
  upgrades: string[],
  initial: number,
  mode: 'mult' | 'add',
  pick: (m: StatModifiers) => number | undefined,
): number {
  let acc = initial;
  const step = (val: number | undefined): void => {
    if (val === undefined) return;
    acc = mode === 'mult' ? acc * val : acc + val;
  };
  const branch = getBranchSpec(speciesId, branchId);
  if (branch) step(pick(branch));
  for (const itemId of heldItems) {
    const item = HELD_ITEMS[itemId];
    if (item) step(pick(item));
  }
  for (const u of getMatchingMinorUpgrades(speciesId, upgrades)) {
    step(pick(u));
  }
  return acc;
}

export function getEffectiveMaxHp(
  speciesId: string,
  upgrades: string[],
  branchId: string | null = null,
  heldItems: string[] = [],
  artifacts: string[] = [],
): number {
  const sp = POKEMON_SPECIES[speciesId];
  const base = sp?.maxHp ?? 100;
  let initMult = 1;
  if (artifacts.includes('safety_goggles') && sp?.pokeClass === 'Blaster') {
    initMult *= 1.1;
  }
  if (artifacts.includes('protective_pads') && sp?.pokeClass === 'Defender') {
    initMult *= 1.2;
  }
  if (branchId && artifacts.includes('mega_bracelet')) {
    initMult *= 1.2;
  }
  if (getEvolutionTargets(speciesId).length > 0) {
    for (const itemId of heldItems) {
      if (HELD_ITEMS[itemId]?.special === 'eviolite_unevolved') {
        initMult *= 1.3 / 1.15;
      }
    }
  }
  return Math.round(
    base *
      applyStatModifiers(
        speciesId,
        branchId,
        heldItems,
        upgrades,
        initMult,
        'mult',
        (m) => m.hpMult,
      ),
  );
}

export function getEffectiveAtk(
  speciesId: string,
  upgrades: string[],
  hasBulbasaurAura = false,
  branchId: string | null = null,
  heldItems: string[] = [],
  artifacts: string[] = [],
): number {
  const sp = POKEMON_SPECIES[speciesId];
  const base = sp?.atk ?? 20;
  let initMult = 1;
  if (hasBulbasaurAura) initMult += 0.1;
  if (
    artifacts.includes('macho_brace') &&
    (sp?.pokeClass === 'Brawler' || sp?.pokeClass === 'Defender')
  ) {
    initMult *= 1.1;
  }
  if (artifacts.includes('wide_lens') && sp?.pokeClass === 'Marksman') {
    initMult *= 1.1;
  }
  if (artifacts.includes('safety_goggles') && sp?.pokeClass === 'Blaster') {
    initMult *= 1.15;
  }
  if (branchId && artifacts.includes('mega_bracelet')) {
    initMult *= 1.2;
  }
  if (sp?.isMelee) {
    for (const itemId of heldItems) {
      if (HELD_ITEMS[itemId]?.special === 'melee_atk_bonus') {
        initMult *= 1.14 / 1.06;
      }
    }
  }
  return Math.round(
    base *
      applyStatModifiers(
        speciesId,
        branchId,
        heldItems,
        upgrades,
        initMult,
        'mult',
        (m) => m.atkMult,
      ),
  );
}

export function getEffectiveDef(
  speciesId: string,
  branchId: string | null = null,
  heldItems: string[] = [],
  upgrades: string[] = [],
  artifacts: string[] = [],
): number {
  const sp = POKEMON_SPECIES[speciesId];
  const base = sp?.def ?? 0;
  let extraDef = 0;
  if (artifacts.includes('protective_pads') && sp?.pokeClass === 'Defender') {
    extraDef += 10;
  }
  if (getEvolutionTargets(speciesId).length > 0) {
    for (const itemId of heldItems) {
      if (HELD_ITEMS[itemId]?.special === 'eviolite_unevolved') {
        extraDef += 8;
      }
    }
  }
  return applyStatModifiers(
    speciesId,
    branchId,
    heldItems,
    upgrades,
    base + extraDef,
    'add',
    (m) => m.defBonus,
  );
}

export function getEffectiveRange(
  speciesId: string,
  branchId: string | null = null,
  upgrades: string[] = [],
  heldItems: string[] = [],
): number {
  const base = POKEMON_SPECIES[speciesId]?.range ?? 1;
  return applyStatModifiers(
    speciesId,
    branchId,
    heldItems,
    upgrades,
    base,
    'add',
    (m) => m.rangeBonus,
  );
}

export function getEffectiveAttackIntervalMs(
  speciesId: string,
  artifacts: string[],
  branchId: string | null = null,
  heldItems: string[] = [],
  upgrades: string[] = [],
): number {
  const base = POKEMON_SPECIES[speciesId]?.attackIntervalMs ?? 1000;
  let initMult = artifacts.includes('arcane_conduit') ? 0.83 : 1;
  if (branchId && artifacts.includes('mega_bracelet')) {
    initMult *= 1 / 1.15;
  }
  return Math.round(
    base *
      applyStatModifiers(
        speciesId,
        branchId,
        heldItems,
        upgrades,
        initMult,
        'mult',
        (m) => m.attackIntervalMult,
      ),
  );
}

export function getEffectiveStructureMaxHp(
  kind: StructureKind,
  artifacts: string[],
): number {
  const base = STRUCTURE_SPECS[kind].maxHp;
  let mult = 1;
  if (artifacts.includes('light_clay')) mult *= 1.2;
  if (artifacts.includes('fortification_core')) mult *= 1.4;
  return Math.round(base * mult);
}

export function getSellRefund(
  kind: StructureKind,
  artifacts: string[] = [],
): number {
  const rate =
    SELL_REFUND_RATE + (artifacts.includes('amulet_coin_relic') ? 0.15 : 0);
  return Math.round(STRUCTURE_SPECS[kind].cost * rate);
}

export function getUltChargeMult(
  speciesId: string,
  upgrades: string[],
  artifacts: string[],
): number {
  let mult = 1;
  for (const u of getMatchingMinorUpgrades(speciesId, upgrades)) {
    if (u.ultChargeMult !== undefined) {
      mult *= u.ultChargeMult;
    }
  }
  if (artifacts.includes('exp_share')) {
    mult *= 1.2;
  }
  if (
    artifacts.includes('terrain_extender') &&
    POKEMON_SPECIES[speciesId]?.pokeClass === 'Specialist'
  ) {
    mult *= 1.15;
  }
  return mult;
}

/**
 * Scales structure build cost by the number of active structures of the same kind on the board.
 * Ground-blocking walls get a 4-wall grace threshold (+15% each thereafter);
 * non-wall structures scale +25% per active copy after the first.
 */
export function getStructureBuildCost(
  kind: StructureKind,
  activeCount: number,
): number {
  const spec = STRUCTURE_SPECS[kind];
  const count = Math.max(0, activeCount);
  if (spec.blocksGround) {
    const extra = Math.max(0, count - 4);
    return Math.round(spec.cost * (1 + extra * 0.15));
  }
  return Math.round(spec.cost * (1 + count * 0.25));
}

export function getPokemonReleaseRefund(
  speciesId: string,
  branchId: string | null = null,
): number {
  const draftCost = POKEMON_SPECIES[speciesId]?.draftCost ?? 3;
  return draftCost * 10 + (branchId ? 15 : 0);
}

export function getRepairCost(
  kind: StructureKind,
  hp?: number,
  maxHp?: number,
): number {
  const base = STRUCTURE_SPECS[kind].cost;
  if (hp === undefined || maxHp === undefined || maxHp <= 0) {
    return Math.round(base * REPAIR_COST_RATE);
  }
  const missingRatio = Math.max(0, Math.min(1, (maxHp - hp) / maxHp));
  if (missingRatio <= 0) return 0;
  return Math.max(5, Math.ceil(base * REPAIR_COST_RATE * missingRatio));
}

export function getApKillThreshold(artifacts: string[]): number {
  return artifacts.includes('temporal_gear')
    ? TEMPORAL_GEAR_KILL_THRESHOLD
    : BASE_AP_KILL_THRESHOLD;
}

export function getBountyGold(baseBounty: number, artifacts: string[]): number {
  return artifacts.includes('commanders_insignia')
    ? Math.round(baseBounty * 1.35)
    : baseBounty;
}

/**
 * Kill bounty taper. Later waves bring more and bigger enemies, so bounties
 * shrink to keep kill gold growing slowly (about 75 on wave 1, 140 on wave 14).
 */
export function getBountyWaveMult(wave: number): number {
  return 0.6 / (1 + Math.max(0, wave - 1) * 0.15);
}

/** Gold paid for clearing a wave, on top of kill bounties. */
export function getWaveClearGold(
  wave: number,
  difficulty: RunDifficulty = 'normal',
): number {
  return Math.round(
    (40 + 5 * Math.max(1, wave)) * RUN_DIFFICULTY_BY_ID[difficulty].bountyMult,
  );
}

export interface EnemySpawnStats {
  maxHp: number;
  atk: number;
  speed: number;
  bounty: number;
}

/**
 * Final stats of an enemy spawned by `group` during `wave`: species base times
 * difficulty, wave `hpMult`, bounty taper and boss multipliers. Bounty excludes
 * relic and Potential bonuses, which belong to the killer.
 */
export function getEnemySpawnStats(
  group: Pick<WaveSpawnGroup, 'speciesId' | 'isBoss'>,
  wave: Pick<WaveDefinition, 'wave' | 'hpMult'>,
  difficulty: RunDifficulty,
): EnemySpawnStats | null {
  const spec = ENEMY_SPECIES[group.speciesId];
  if (!spec) return null;
  const diff = RUN_DIFFICULTY_BY_ID[difficulty];
  const isBoss = Boolean(group.isBoss);
  return {
    maxHp: Math.max(
      1,
      Math.round(
        spec.maxHp *
          diff.enemyHpMult *
          (wave.hpMult ?? 1) *
          (isBoss ? BOSS_HP_MULT : 1),
      ),
    ),
    atk: Math.max(
      1,
      Math.round(spec.atk * diff.enemyAtkMult * (isBoss ? BOSS_ATK_MULT : 1)),
    ),
    speed: spec.speed * diff.enemySpeedMult,
    bounty: Math.max(
      1,
      Math.round(
        spec.bounty *
          diff.bountyMult *
          getBountyWaveMult(wave.wave) *
          (isBoss ? BOSS_BOUNTY_MULT : 1),
      ),
    ),
  };
}

export interface WaveTotals {
  enemyCount: number;
  totalHp: number;
  killGold: number;
  clearGold: number;
}

/** Totals for one wave after every multiplier: the numbers balance is tuned on. */
export function getWaveTotals(
  wave: WaveDefinition,
  difficulty: RunDifficulty,
): WaveTotals {
  const totals: WaveTotals = {
    enemyCount: 0,
    totalHp: 0,
    killGold: 0,
    clearGold: getWaveClearGold(wave.wave, difficulty),
  };
  for (const group of wave.spawns) {
    const stats = getEnemySpawnStats(group, wave, difficulty);
    if (!stats) continue;
    totals.enemyCount += group.count;
    totals.totalHp += stats.maxHp * group.count;
    totals.killGold += stats.bounty * group.count;
  }
  return totals;
}

export function getHealCost(wave: number): number {
  return Math.round(HEAL_COST * (1 + Math.max(0, wave - 1) * 0.12));
}

export function getReviveCost(wave: number): number {
  return Math.round(REVIVE_COST * (1 + Math.max(0, wave - 1) * 0.12));
}

const RARITY_BRANCH_BASE_COST: Record<PokemonRarity, number> = {
  Common: 50,
  Uncommon: 70,
  Rare: 95,
  Epic: 125,
  Legendary: 160,
};
const BRANCH_INDEX_COST_MULT = [1, 1.25, 1.5] as const;

/** Specialization cost scales with Pokémon rarity and branch index (Path 1 < Path 2 < Path 3). */
export function getBranchCost(speciesId: string, branchIndex: number): number {
  const rarity = POKEMON_SPECIES[speciesId]?.rarity ?? 'Common';
  const base = RARITY_BRANCH_BASE_COST[rarity];
  const mult =
    BRANCH_INDEX_COST_MULT[
      Math.max(0, Math.min(BRANCH_INDEX_COST_MULT.length - 1, branchIndex))
    ];
  return Math.round(base * mult);
}

export function getRewardRerollCost(rerollsUsed: number, wave = 1): number {
  const base = Math.round(20 * (1 + Math.max(0, wave - 1) * 0.15));
  return Math.round(base * Math.pow(1.75, Math.max(0, rerollsUsed)));
}

/** Cost of restocking the shop during a PREP. Rerolls reset every wave. */
export function getShopRerollCost(rerollsUsed: number, wave = 1): number {
  const base = 10 * (1 + Math.max(0, wave - 1) * 0.1);
  return Math.round(base * Math.pow(1.5, Math.max(0, rerollsUsed)));
}

const EARLY_RARITY_WEIGHT: Record<PokemonRarity, number> = {
  Common: 52,
  Uncommon: 28,
  Rare: 12,
  Epic: 3,
  Legendary: 1,
};

const LATE_RARITY_WEIGHT: Record<PokemonRarity, number> = {
  Common: 12,
  Uncommon: 24,
  Rare: 26,
  Epic: 20,
  Legendary: 10,
};

/**
 * Computes rarity weights scaled by wave progression (`wave` / `maxWaves`),
 * favoring Common/Uncommon early and increasing Rare/Epic/Legendary odds later.
 */
export function getRarityWeightsForWave(
  wave = 1,
  maxWaves = RUN_WAVE_COUNT,
): Record<PokemonRarity, number> {
  const t = Math.max(0, Math.min(1, (wave - 1) / Math.max(1, maxWaves - 1)));
  return {
    Common:
      EARLY_RARITY_WEIGHT.Common +
      (LATE_RARITY_WEIGHT.Common - EARLY_RARITY_WEIGHT.Common) * t,
    Uncommon:
      EARLY_RARITY_WEIGHT.Uncommon +
      (LATE_RARITY_WEIGHT.Uncommon - EARLY_RARITY_WEIGHT.Uncommon) * t,
    Rare:
      EARLY_RARITY_WEIGHT.Rare +
      (LATE_RARITY_WEIGHT.Rare - EARLY_RARITY_WEIGHT.Rare) * t,
    Epic:
      EARLY_RARITY_WEIGHT.Epic +
      (LATE_RARITY_WEIGHT.Epic - EARLY_RARITY_WEIGHT.Epic) * t,
    Legendary:
      EARLY_RARITY_WEIGHT.Legendary +
      (LATE_RARITY_WEIGHT.Legendary - EARLY_RARITY_WEIGHT.Legendary) * t,
  };
}

/** How much likelier a relic or item is when it shares a tag with the team. */
const TAG_MATCH_WEIGHT = 2.5;

interface RarityPickOptions<T> {
  rng: () => number;
  weights: Record<PokemonRarity, number>;
  /** Extra weight for an entry within and across its rarity tier. */
  boost?: (item: T) => number;
}

/**
 * Weighted pick where each rarity tier's weight is shared by its members, so a
 * crowded tier does not drown out a small one.
 */
function pickByRarity<T extends { rarity?: PokemonRarity }>(
  items: readonly T[],
  { rng, weights, boost = () => 1 }: RarityPickOptions<T>,
): T {
  const tierSize = new Map<PokemonRarity, number>();
  for (const item of items) {
    const tier = item.rarity ?? 'Uncommon';
    tierSize.set(tier, (tierSize.get(tier) ?? 0) + 1);
  }
  return pickWeighted(
    items,
    (item) => {
      const tier = item.rarity ?? 'Uncommon';
      return (weights[tier] / (tierSize.get(tier) ?? 1)) * boost(item);
    },
    rng,
  );
}

function pickWeighted<T>(
  items: readonly T[],
  weightOf: (item: T) => number,
  rng: () => number,
): T {
  let roll = rng() * items.reduce((sum, item) => sum + weightOf(item), 0);
  for (const item of items) {
    roll -= weightOf(item);
    if (roll < 0) return item;
  }
  return items[items.length - 1];
}

/**
 * Picks the shop's held items for one PREP, weighted by wave-scaled rarity.
 * On a reroll pass the current offers as `excludeIds` so every slot changes.
 */
export function pickShopItemIds(
  rng: () => number = Math.random,
  count = SHOP_OFFER_COUNT,
  wave = 1,
  maxWaves = RUN_WAVE_COUNT,
  excludeIds: readonly string[] = [],
): string[] {
  const weights = getRarityWeightsForWave(wave, maxWaves);
  const pool = Object.values(HELD_ITEMS).filter(
    (item) => !excludeIds.includes(item.id),
  );
  const picked: string[] = [];
  while (picked.length < count && pool.length > 0) {
    const item = pickByRarity(pool, { rng, weights });
    picked.push(item.id);
    pool.splice(pool.indexOf(item), 1);
  }
  return picked;
}

/** Every build tag a species' three branches can lead to, without repeats. */
export function getSpeciesBuildTags(speciesId: string): BuildTag[] {
  const branches = POKEMON_SPECIES[speciesId]?.branches ?? [];
  return [...new Set(branches.flatMap((b) => b.tags ?? []))];
}

export interface TeamBuild {
  units: readonly {
    speciesId: string;
    branchId: string | null;
    heldItems?: readonly string[];
  }[];
  artifacts?: readonly string[];
  upgrades?: readonly string[];
}

/** Counts the build tags a team has committed to through branches and gear. */
export function countTeamBuildTags({
  units,
  artifacts = [],
  upgrades = [],
}: TeamBuild): Partial<Record<BuildTag, number>> {
  const sources = [
    ...units.map((u) => getBranchSpec(u.speciesId, u.branchId)),
    ...units.flatMap((u) => u.heldItems ?? []).map((id) => HELD_ITEMS[id]),
    ...artifacts.map((id) => REWARD_POOL.find((r) => r.id === id)),
    ...upgrades.map((id) => CLASS_MINOR_UPGRADE_MAP[id]),
  ];
  const counts: Partial<Record<BuildTag, number>> = {};
  for (const tag of sources.flatMap((s) => s?.tags ?? [])) {
    counts[tag] = (counts[tag] ?? 0) + 1;
  }
  return counts;
}

export interface EvolvableUnit {
  uid: string;
  speciesId: string;
  targetSpeciesId: string;
}

export interface RewardChoiceOptions {
  ownedSpeciesIds: ReadonlySet<string>;
  ownedUpgrades: readonly string[];
  ownedArtifacts: readonly string[];
  rng?: () => number;
  wave?: number;
  maxWaves?: number;
  /** False when both the board and the reserve are full. */
  canRecruit?: boolean;
  evolvableUnits?: readonly EvolvableUnit[];
  /** Offers to avoid on a reroll. They return only if nothing else is left. */
  excludeRewardIds?: ReadonlySet<string>;
  /** Tags the team already has, from `countTeamBuildTags`. */
  teamTags?: readonly BuildTag[];
}

type TeamRewardKind = 'evolve' | 'recruit' | 'item';

/** Odds of each kind filling one of the two team slots. */
const TEAM_SLOT_WEIGHT: Record<TeamRewardKind, number> = {
  evolve: 1,
  recruit: 1,
  item: 1,
};

function toEvolveReward(unit: EvolvableUnit): RewardOption[] {
  const fromSp = POKEMON_SPECIES[unit.speciesId];
  const toSp = POKEMON_SPECIES[unit.targetSpeciesId];
  if (!fromSp || !toSp) return [];
  return [
    {
      id: `evolve_${unit.uid}_${unit.targetSpeciesId}`,
      tags: getSpeciesBuildTags(toSp.id),
      kind: 'evolve',
      title: `Evolve ${fromSp.name} → ${toSp.name}`,
      desc: `Evolve ${fromSp.name} into ${toSp.name} (HP ${toSp.maxHp}, ATK ${toSp.atk}).`,
      speciesId: unit.speciesId,
      targetSpeciesId: unit.targetSpeciesId,
      unitUid: unit.uid,
    },
  ];
}

function getRecruitRewards(
  ownedSpeciesIds: ReadonlySet<string>,
): RewardOption[] {
  const ownedFamilies = new Set([...ownedSpeciesIds].map(getBaseFamilyId));
  return Object.values(POKEMON_SPECIES)
    .filter(
      (sp) =>
        isActiveSpecies(sp.id) && !ownedFamilies.has(getBaseFamilyId(sp.id)),
    )
    .map((sp) => ({
      id: `recruit_${sp.id}`,
      tags: getSpeciesBuildTags(sp.id),
      kind: 'recruit',
      rarity: sp.rarity,
      title: `Recruit ${sp.name}`,
      desc: `${sp.pokeClass} — ${sp.ultName}: ${sp.ultDesc}`,
      speciesId: sp.id,
    }));
}

/** Unowned relics plus the class upgrades that fit someone on the team. */
function getRelicRewards(
  ownedSpeciesIds: ReadonlySet<string>,
  ownedUpgrades: readonly string[],
  ownedArtifacts: readonly string[],
): RewardOption[] {
  const owned = new Set([...ownedUpgrades, ...ownedArtifacts]);
  const team = [...ownedSpeciesIds].flatMap((id) => POKEMON_SPECIES[id] ?? []);
  const upgrades = CLASS_MINOR_UPGRADES.filter((u) =>
    team.some((sp) => doesMinorUpgradeMatchSpecies(u, sp)),
  ).map((u): RewardOption => ({
    id: u.id,
    tags: u.tags,
    kind: 'upgrade',
    title: u.title,
    desc: u.desc,
    targetClass: u.targetClass,
  }));
  return [...REWARD_POOL, ...upgrades].filter((r) => !owned.has(r.id));
}

/**
 * Rolls the reward cards after a wave: one relic or class upgrade while any
 * remain, then different kinds out of evolve, recruit and item. Three cards, or
 * four with the Shiny Charm. Relics and items lean towards the team's tags.
 */
export function generateRewardChoices({
  ownedSpeciesIds,
  ownedUpgrades,
  ownedArtifacts,
  rng = Math.random,
  wave = 1,
  maxWaves = RUN_WAVE_COUNT,
  canRecruit = true,
  evolvableUnits = [],
  excludeRewardIds = new Set(),
  teamTags = [],
}: RewardChoiceOptions): RewardOption[] {
  const maxChoices = ownedArtifacts.includes('shiny_charm') ? 4 : 3;
  const weights = getRarityWeightsForWave(wave, maxWaves);
  const boost = (r: RewardOption): number =>
    (r.kind === 'artifact' || r.kind === 'upgrade' || r.kind === 'item') &&
    r.tags?.some((tag) => teamTags.includes(tag))
      ? TAG_MATCH_WEIGHT
      : 1;

  const relics = getRelicRewards(
    ownedSpeciesIds,
    ownedUpgrades,
    ownedArtifacts,
  );
  const teamRewards: Record<TeamRewardKind, RewardOption[]> = {
    evolve: evolvableUnits.flatMap(toEvolveReward),
    recruit: canRecruit ? getRecruitRewards(ownedSpeciesIds) : [],
    item: Object.values(HELD_ITEMS).map((item) => ({
      id: `item_${item.id}`,
      tags: item.tags,
      kind: 'item',
      rarity: item.rarity,
      title: item.name,
      desc: item.desc,
      itemId: item.id,
    })),
  };

  const choices: RewardOption[] = [];
  const isOpen = (r: RewardOption): boolean => !choices.includes(r);
  const isFresh = (r: RewardOption): boolean =>
    isOpen(r) && !excludeRewardIds.has(r.id);
  const pickFrom = (pool: readonly RewardOption[]): boolean => {
    if (pool.length === 0) return false;
    choices.push(pickByRarity(pool, { rng, weights, boost }));
    return true;
  };
  const pickTeamReward = (
    isEligible: (r: RewardOption) => boolean,
    allowRepeatKind: boolean,
  ): boolean => {
    const kinds = (Object.keys(teamRewards) as TeamRewardKind[]).filter(
      (kind) =>
        (allowRepeatKind || !choices.some((c) => c.kind === kind)) &&
        teamRewards[kind].some(isEligible),
    );
    if (kinds.length === 0) return false;
    const kind = pickWeighted(kinds, (k) => TEAM_SLOT_WEIGHT[k], rng);
    return pickFrom(teamRewards[kind].filter(isEligible));
  };

  if (!pickFrom(relics.filter(isFresh))) pickFrom(relics.filter(isOpen));
  while (choices.length < maxChoices) {
    const filled =
      pickTeamReward(isFresh, false) ||
      pickTeamReward(isFresh, true) ||
      pickFrom(relics.filter(isFresh)) ||
      pickTeamReward(isOpen, true);
    if (!filled) break;
  }
  return choices;
}

/**
 * Checks whether grid coordinate `(bx, by)` falls inside the circular attack
 * perimeter of radius `range + 0.5` tiles centered on `(ax, ay)`.
 */
export function isInCircularRange(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  range: number,
): boolean {
  if (range < 0) return false;
  const dx = bx - ax;
  const dy = by - ay;
  const r = range + 0.5;
  return dx * dx + dy * dy <= r * r;
}

export interface ProjectileLaunch {
  startX: number;
  startY: number;
  rotation: number;
}

/**
 * Computes a muzzle-offset spawn point and rotation angle (radians, 0 = +x)
 * from `(sx, sy)` toward `(tx, ty)`, clamped so it never overshoots the target.
 */
export function computeProjectileLaunch(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  muzzleOffset = 16,
): ProjectileLaunch {
  const dx = tx - sx;
  const dy = ty - sy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    return { startX: sx, startY: sy, rotation: 0 };
  }
  const rotation = Math.atan2(dy, dx);
  const offset = Math.min(Math.max(0, muzzleOffset), dist * 0.5);
  return {
    startX: sx + Math.cos(rotation) * offset,
    startY: sy + Math.sin(rotation) * offset,
    rotation,
  };
}

/**
 * Returns true when an enemy species has special tactical traits
 * (bypasses defenders, ranged attack, non-ground movement, or heavy wall damage).
 */
export function isSpecialEnemy(
  spec: Pick<
    EnemySpecies,
    'ignoresUnits' | 'range' | 'movementType' | 'wallDmgMult'
  >,
): boolean {
  return (
    Boolean(spec.ignoresUnits) ||
    (spec.range ?? 1) > 1 ||
    spec.movementType !== 'ground' ||
    spec.wallDmgMult >= 2
  );
}

/**
 * Returns a concise 1-line tactical threat callout for an enemy species.
 */
export function getEnemyThreatSummary(spec: EnemySpecies): string {
  if (spec.ignoresUnits) {
    return 'Ignores Pokémon — rushes Core';
  }
  if ((spec.range ?? 1) > 1) {
    return `Ranged attacker (${spec.range} tiles)`;
  }
  if (spec.movementType === 'fly') {
    return 'Flying — bypasses walls & ground traps';
  }
  if (spec.movementType === 'burrow') {
    return 'Burrower — tunnels under walls';
  }
  if (spec.wallDmgMult >= 2) {
    return `Structure Breaker (${spec.wallDmgMult}× wall dmg)`;
  }
  return spec.roleLabel;
}
