import { getBaseFamilyId } from '../data/evolutions';
import { POKEMON_SPECIES, STARTER_UNLOCKED_IDS } from '../data/pokemon';
import { ACTIVE_SPECIES_IDS, isActiveSpecies } from '../data/roster';
import { RUN_DIFFICULTY_BY_ID } from '../data/waves';
import type {
  EggHatchResult,
  EggTier,
  PokemonProgress,
  RunDifficulty,
  RunMetaReward,
} from '../types';
import {
  ACHIEVEMENTS,
  type AchievementSpec,
  DEFEAT_SQUAD_SHARDS_MAX,
  DEFEAT_UNIVERSAL_SHARDS_PER_ACT,
  EGG_DUPLICATE_SHARDS,
  EGG_PROGRESS_PER_EGG,
  FIRST_CLEAR_EGGS,
  MAX_POTENTIAL,
  PITY_WIN_THRESHOLD,
  REPEAT_WIN_BONUS_EGG,
  REPEAT_WIN_EGG_DROP_CHANCE,
  VICTORY_SQUAD_SHARDS,
  VICTORY_UNIVERSAL_SHARDS,
  getPotentialUpgradeCost,
  getSpeciesRarity,
  getUnlockShardCost,
  pickSpeciesForEgg,
  rollEggRarity,
} from './progression';
import { countTeamBuildTags } from './rules';

export const SAVE_STORAGE_KEY = 'pokebastion:save_v1';

export interface PokemonSaveEntry {
  unlocked: boolean;
  shiny?: boolean;
  mastery?: number;
  shards?: number;
}

export interface PlayerSave {
  version: 1;
  pokemon: Record<string, PokemonSaveEntry>;
  universalShards?: number;
  eggs?: Record<EggTier, number>;
  pityWins?: number;
  /** Points towards the next guaranteed Common Egg. */
  eggProgress?: number;
  clearedMaps?: string[];
  clearedDifficulties?: RunDifficulty[];
  achievements?: string[];
  wins?: number;
}

export interface RunVictoryParams {
  mapId: string;
  difficulty: RunDifficulty;
  /** Everyone who took part: draft, final team and reserve. */
  squadSpeciesIds: string[];
  /** The final team with its specializations, for build achievements. */
  units: readonly { speciesId: string; branchId: string | null }[];
  coreHp: number;
  coreMaxHp: number;
  rng?: () => number;
}

export interface RunDefeatParams {
  /** The wave the run ended on, starting at 1. */
  waveReached: number;
  maxWaves: number;
  difficulty: RunDifficulty;
  squadSpeciesIds: string[];
}

function emptyEggs(): Record<EggTier, number> {
  return { common: 0, rare: 0, master: 0 };
}

function ensureEggs(save: PlayerSave): Record<EggTier, number> {
  if (!save.eggs) {
    save.eggs = emptyEggs();
  }
  return save.eggs;
}

function addEggs(
  eggs: Record<EggTier, number>,
  delta: Partial<Record<EggTier, number>>,
): void {
  for (const tier of ['common', 'rare', 'master'] as const) {
    const count = delta[tier] ?? 0;
    if (count > 0) {
      eggs[tier] = (eggs[tier] ?? 0) + count;
    }
  }
}

export function createDefaultSave(
  starterIds: readonly string[] = STARTER_UNLOCKED_IDS,
): PlayerSave {
  const pokemon: Record<string, PokemonSaveEntry> = {};
  for (const id of starterIds) {
    pokemon[id] = { unlocked: true };
  }
  return {
    version: 1,
    pokemon,
    universalShards: 0,
    eggs: emptyEggs(),
    pityWins: 0,
    eggProgress: 0,
    clearedMaps: [],
    clearedDifficulties: [],
    achievements: [],
    wins: 0,
  };
}

export function isPokemonUnlocked(
  save: PlayerSave,
  speciesId: string,
): boolean {
  return Boolean(save.pokemon[speciesId]?.unlocked);
}

/** Unlocked species that are playable now. Dormant unlocks stay in the save. */
export function getUnlockedIds(save: PlayerSave): string[] {
  return Object.entries(save.pokemon)
    .filter(([id, entry]) => entry.unlocked && isActiveSpecies(id))
    .map(([id]) => id);
}

export function unlockPokemon(save: PlayerSave, speciesId: string): boolean {
  const existing = save.pokemon[speciesId];
  if (existing?.unlocked) return false;
  save.pokemon[speciesId] = { ...existing, unlocked: true };
  return true;
}

export function buildPokemonProgressMap(
  save: PlayerSave,
): Record<string, PokemonProgress> {
  const out: Record<string, PokemonProgress> = {};
  for (const id of ACTIVE_SPECIES_IDS) {
    const entry = save.pokemon[id];
    out[id] = {
      unlocked: Boolean(entry?.unlocked),
      shards: entry?.shards ?? 0,
      potential: Math.max(
        0,
        Math.min(MAX_POTENTIAL, Math.floor(entry?.mastery ?? 0)),
      ),
    };
  }
  return out;
}

export function addShardsToSpecies(
  save: PlayerSave,
  speciesId: string,
  amount: number,
): { speciesShardsAdded: number; universalShardsAdded: number } {
  if (amount <= 0) {
    return { speciesShardsAdded: 0, universalShardsAdded: 0 };
  }
  const entry = save.pokemon[speciesId] ?? { unlocked: false };
  const potential = entry.mastery ?? 0;
  if (entry.unlocked && potential >= MAX_POTENTIAL) {
    save.universalShards = (save.universalShards ?? 0) + amount;
    return { speciesShardsAdded: 0, universalShardsAdded: amount };
  }
  save.pokemon[speciesId] = {
    ...entry,
    shards: (entry.shards ?? 0) + amount,
  };
  return { speciesShardsAdded: amount, universalShardsAdded: 0 };
}

export function unlockSpeciesWithShards(
  save: PlayerSave,
  speciesId: string,
  useUniversal = true,
): boolean {
  if (!isActiveSpecies(speciesId)) return false;
  if (isPokemonUnlocked(save, speciesId)) return false;
  const cost = getUnlockShardCost(speciesId);
  const entry = save.pokemon[speciesId] ?? { unlocked: false };
  const speciesShards = entry.shards ?? 0;
  const universalShards = useUniversal ? (save.universalShards ?? 0) : 0;
  if (speciesShards + universalShards < cost) return false;

  const fromSpecies = Math.min(speciesShards, cost);
  const fromUniversal = cost - fromSpecies;
  save.pokemon[speciesId] = {
    ...entry,
    unlocked: true,
    shards: speciesShards - fromSpecies,
  };
  if (fromUniversal > 0) {
    save.universalShards = (save.universalShards ?? 0) - fromUniversal;
  }
  return true;
}

export function upgradeSpeciesPotential(
  save: PlayerSave,
  speciesId: string,
  useUniversal = true,
): boolean {
  if (!isActiveSpecies(speciesId)) return false;
  if (!isPokemonUnlocked(save, speciesId)) return false;
  const entry = save.pokemon[speciesId];
  const currentPotential = entry.mastery ?? 0;
  const cost = getPotentialUpgradeCost(currentPotential);
  if (cost === null) return false;

  const speciesShards = entry.shards ?? 0;
  const universalShards = useUniversal ? (save.universalShards ?? 0) : 0;
  if (speciesShards + universalShards < cost) return false;

  const fromSpecies = Math.min(speciesShards, cost);
  const fromUniversal = cost - fromSpecies;
  const newPotential = currentPotential + 1;
  let remainingSpeciesShards = speciesShards - fromSpecies;
  if (fromUniversal > 0) {
    save.universalShards = (save.universalShards ?? 0) - fromUniversal;
  }
  if (newPotential >= MAX_POTENTIAL && remainingSpeciesShards > 0) {
    save.universalShards = (save.universalShards ?? 0) + remainingSpeciesShards;
    remainingSpeciesShards = 0;
  }
  save.pokemon[speciesId] = {
    ...entry,
    mastery: newPotential,
    shards: remainingSpeciesShards,
  };
  return true;
}

export function hatchEggFromSave(
  save: PlayerSave,
  tier: EggTier,
  rng: () => number = Math.random,
): EggHatchResult | null {
  const eggs = ensureEggs(save);
  const count = eggs[tier] ?? 0;
  if (count <= 0) return null;

  eggs[tier] = count - 1;
  const speciesId = pickSpeciesForEgg(rollEggRarity(tier, rng), save, rng);
  const rarity = getSpeciesRarity(speciesId);
  const wasNewUnlock = !isPokemonUnlocked(save, speciesId);

  if (wasNewUnlock) {
    unlockPokemon(save, speciesId);
    return {
      eggTier: tier,
      speciesId,
      rarity,
      wasNewUnlock: true,
      shardsAwarded: 0,
      universalShardsAwarded: 0,
    };
  }

  const dupAmount = EGG_DUPLICATE_SHARDS[rarity];
  const { speciesShardsAdded, universalShardsAdded } = addShardsToSpecies(
    save,
    speciesId,
    dupAmount,
  );
  return {
    eggTier: tier,
    speciesId,
    rarity,
    wasNewUnlock: false,
    shardsAwarded: speciesShardsAdded,
    universalShardsAwarded: universalShardsAdded,
  };
}

function isAchievementEarned(
  { id, build }: AchievementSpec,
  save: PlayerSave,
  params: RunVictoryParams,
  uniqueSpecies: string[],
): boolean {
  if (build) {
    const counts = countTeamBuildTags({
      units: params.units.map(({ speciesId, branchId }) => ({
        speciesId,
        branchId,
      })),
    });
    return (counts[build.tag] ?? 0) >= build.units;
  }
  switch (id) {
    case 'first_victory':
      return (save.wins ?? 0) >= 1;
    case 'perfect_core':
      return params.coreMaxHp > 0 && params.coreHp >= params.coreMaxHp;
    case 'budget_squad':
      return (
        uniqueSpecies.length > 0 &&
        uniqueSpecies.every((id) => {
          const r = getSpeciesRarity(id);
          return r === 'Common' || r === 'Uncommon';
        })
      );
    case 'defender_bastion': {
      const defenders = uniqueSpecies.filter((id) => {
        const spec = POKEMON_SPECIES[id];
        return (
          spec?.pokeClass === 'Defender' || spec?.secondaryClass === 'Defender'
        );
      });
      // A unit that evolved mid-run is listed twice but counts once.
      return new Set(defenders.map(getBaseFamilyId)).size >= 3;
    }
    case 'veteran_5':
      return (save.wins ?? 0) >= 5;
    case 'expert_clear':
      return params.difficulty === 'expert';
    default:
      return false;
  }
}

/** Pays `amount` shards to each distinct playable squad member. */
function awardSquadShards(
  save: PlayerSave,
  speciesIds: readonly string[],
  amount: number,
): Pick<RunMetaReward, 'shardsBySpecies' | 'universalShardsAwarded'> {
  const shardsBySpecies: Record<string, number> = {};
  let universalShardsAwarded = 0;
  for (const id of new Set(speciesIds.filter(isActiveSpecies))) {
    const added = addShardsToSpecies(save, id, amount);
    if (added.speciesShardsAdded > 0) {
      shardsBySpecies[id] = added.speciesShardsAdded;
    }
    universalShardsAwarded += added.universalShardsAdded;
  }
  return { shardsBySpecies, universalShardsAwarded };
}

/** Adds run progress to the egg bar and returns how many Common Eggs it paid. */
function advanceEggProgress(save: PlayerSave, points: number): number {
  const total = (save.eggProgress ?? 0) + points;
  save.eggProgress = total % EGG_PROGRESS_PER_EGG;
  return Math.floor(total / EGG_PROGRESS_PER_EGG);
}

export function applyRunVictoryRewards(
  save: PlayerSave,
  params: RunVictoryParams,
): RunMetaReward {
  const rng = params.rng ?? Math.random;
  const { difficulty } = params;
  const clearedMaps = (save.clearedMaps ??= []);
  const clearedDifficulties = (save.clearedDifficulties ??= []);
  const achievements = (save.achievements ??= []);
  save.wins = (save.wins ?? 0) + 1;
  if (!clearedMaps.includes(params.mapId)) clearedMaps.push(params.mapId);

  const uniqueSpecies = Array.from(new Set(params.squadSpeciesIds));
  const squad = awardSquadShards(save, uniqueSpecies, VICTORY_SQUAD_SHARDS);
  const universalBonus = VICTORY_UNIVERSAL_SHARDS[difficulty];
  save.universalShards = (save.universalShards ?? 0) + universalBonus;

  const eggsEarned = emptyEggs();
  addEggs(eggsEarned, {
    common: advanceEggProgress(save, EGG_PROGRESS_PER_EGG),
  });

  const firstClear = !clearedDifficulties.includes(difficulty);
  let pityTriggered = false;
  if (firstClear) {
    clearedDifficulties.push(difficulty);
    addEggs(eggsEarned, FIRST_CLEAR_EGGS[difficulty]);
  } else {
    const isDrop = rng() < REPEAT_WIN_EGG_DROP_CHANCE;
    const missedWins = (save.pityWins ?? 0) + 1;
    pityTriggered = !isDrop && missedWins >= PITY_WIN_THRESHOLD;
    if (isDrop || pityTriggered) {
      addEggs(eggsEarned, { [REPEAT_WIN_BONUS_EGG[difficulty]]: 1 });
      save.pityWins = 0;
    } else {
      save.pityWins = missedWins;
    }
  }

  const newAchievements: string[] = [];
  for (const ach of ACHIEVEMENTS) {
    if (achievements.includes(ach.id)) continue;
    if (isAchievementEarned(ach, save, params, uniqueSpecies)) {
      achievements.push(ach.id);
      newAchievements.push(ach.id);
      addEggs(eggsEarned, ach.rewardEggs);
    }
  }
  addEggs(ensureEggs(save), eggsEarned);

  return {
    shardsBySpecies: squad.shardsBySpecies,
    universalShardsAwarded: squad.universalShardsAwarded + universalBonus,
    eggsEarned,
    newAchievements,
    firstClear,
    pityTriggered,
    eggProgressGained: EGG_PROGRESS_PER_EGG,
    eggProgress: save.eggProgress ?? 0,
  };
}

/**
 * Consolation rewards for a lost run, scaled by how far it got. The egg bar
 * guarantees a new hatch every few losses, and a single defeat always pays less
 * than winning on any difficulty.
 */
export function applyRunDefeatRewards(
  save: PlayerSave,
  params: RunDefeatParams,
): RunMetaReward {
  const maxWaves = Math.max(1, params.maxWaves);
  const waveReached = Math.max(
    1,
    Math.min(maxWaves, Math.floor(params.waveReached)),
  );
  const cleared = waveReached - 1;
  const progress = cleared / maxWaves;

  const squad = awardSquadShards(
    save,
    params.squadSpeciesIds,
    Math.ceil(progress * DEFEAT_SQUAD_SHARDS_MAX),
  );
  const universalBonus =
    Math.floor(progress * 3) *
    DEFEAT_UNIVERSAL_SHARDS_PER_ACT[params.difficulty];
  save.universalShards = (save.universalShards ?? 0) + universalBonus;

  const eggsEarned = emptyEggs();
  addEggs(eggsEarned, { common: advanceEggProgress(save, waveReached) });
  addEggs(ensureEggs(save), eggsEarned);

  return {
    shardsBySpecies: squad.shardsBySpecies,
    universalShardsAwarded: squad.universalShardsAwarded + universalBonus,
    eggsEarned,
    newAchievements: [],
    firstClear: false,
    pityTriggered: false,
    eggProgressGained: waveReached,
    eggProgress: save.eggProgress ?? 0,
  };
}

function parseNonNegInt(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0
    ? Math.floor(val)
    : fallback;
}

function parseStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string');
}

export function loadPlayerSave(
  storage?: Pick<Storage, 'getItem'> | null,
  starterIds: readonly string[] = STARTER_UNLOCKED_IDS,
): PlayerSave {
  const save = createDefaultSave(starterIds);
  const store =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return save;

  try {
    const raw = store.getItem(SAVE_STORAGE_KEY);
    if (!raw) return save;
    const parsed = JSON.parse(raw) as Partial<PlayerSave>;
    if (
      parsed.version !== 1 ||
      !parsed.pokemon ||
      typeof parsed.pokemon !== 'object'
    ) {
      return save;
    }
    for (const [id, entry] of Object.entries(parsed.pokemon)) {
      if (entry && typeof entry === 'object') {
        save.pokemon[id] = {
          unlocked:
            Boolean(entry.unlocked) || Boolean(save.pokemon[id]?.unlocked),
          ...(entry.shiny !== undefined ? { shiny: Boolean(entry.shiny) } : {}),
          ...(typeof entry.mastery === 'number' &&
          Number.isFinite(entry.mastery) &&
          entry.mastery >= 0
            ? { mastery: Math.min(MAX_POTENTIAL, Math.floor(entry.mastery)) }
            : {}),
          ...(typeof entry.shards === 'number' &&
          Number.isFinite(entry.shards) &&
          entry.shards >= 0
            ? { shards: Math.floor(entry.shards) }
            : {}),
        };
      }
    }
    save.universalShards = parseNonNegInt(parsed.universalShards);
    save.pityWins = parseNonNegInt(parsed.pityWins);
    save.eggProgress = parseNonNegInt(parsed.eggProgress);
    save.wins = parseNonNegInt(parsed.wins);
    save.clearedMaps = parseStringArray(parsed.clearedMaps);
    save.clearedDifficulties = parseStringArray(
      parsed.clearedDifficulties,
    ).filter((d): d is RunDifficulty => d in RUN_DIFFICULTY_BY_ID);
    save.achievements = parseStringArray(parsed.achievements);
    if (parsed.eggs && typeof parsed.eggs === 'object') {
      save.eggs = {
        common: parseNonNegInt(parsed.eggs.common),
        rare: parseNonNegInt(parsed.eggs.rare),
        master: parseNonNegInt(parsed.eggs.master),
      };
    }
  } catch {
    // Ignore corrupt or restricted storage and fall back to starter defaults.
  }
  return save;
}

export function persistPlayerSave(
  save: PlayerSave,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  const store =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota/security errors in restricted contexts.
  }
}
