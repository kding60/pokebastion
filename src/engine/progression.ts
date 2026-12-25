import { POKEMON_SPECIES } from '../data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../data/roster';
import { RUN_WAVE_COUNT } from '../data/waves';
import type {
  BuildTag,
  EggTier,
  PokemonRarity,
  PokemonSubclass,
  RunDifficulty,
} from '../types';

export const MAX_POTENTIAL = 5;

export const UNLOCK_SHARD_COST: Record<PokemonRarity, number> = {
  Common: 15,
  Uncommon: 25,
  Rare: 40,
  Epic: 60,
  Legendary: 100,
};

export const POTENTIAL_UPGRADE_COSTS: readonly [
  number,
  number,
  number,
  number,
  number,
] = [15, 30, 50, 75, 100];

export const POTENTIAL_TIER_DESCRIPTIONS: readonly [
  string,
  string,
  string,
  string,
  string,
] = [
  '+4% Max HP and +4% ATK',
  '+10% gold from its kills',
  'Starts each wave with 25% Ultimate charge',
  '+5% Attack Speed',
  'Starts each wave with 50% Ultimate charge',
];

export const SUBCLASS_PASSIVE_DESCS: Record<PokemonSubclass, string> = {
  Bastion: '+5 DEF and +10% Max HP.',
  Wallguard: 'Adjacent structures take 20% less damage.',
  Juggernaut: 'Reflects 15% of melee damage taken.',
  Duelist: '+15% damage against single targets and bosses.',
  Cleave: 'Basic attacks deal +20% splash damage to nearby foes.',
  Interceptor: '+15% damage to leaking enemies.',
  Sniper: '+1 Range and +20% damage to flying enemies.',
  'Rapid-Fire': 'Every 5th attack fires an extra bolt.',
  Artillery: '+20% splash radius and +10% AoE damage.',
  'Elemental AoE': '+15% elemental AoE damage.',
  Chain: 'Chain hits strike at least 2 targets.',
  Status: 'Status effects last 25% longer.',
  Healer: '+25% healing output.',
  Buffer: 'Aura buffs grant an extra +5% ATK & Speed.',
  Tactician: '+15% Ult charge rate for nearby allies.',
  'Hazard Setter': 'Hazards deal +20% damage and last 1 extra wave.',
  Displacer: 'Knockback and slow effects are 25% stronger.',
  Ambusher: 'First attack after moving deals +35% damage.',
};

const RARITY_ORDER: readonly PokemonRarity[] = [
  'Common',
  'Uncommon',
  'Rare',
  'Epic',
  'Legendary',
];

/**
 * The playable rarity an egg pays out for `rarity`: itself, else the closest
 * lower tier with active species, else the closest higher one. No active line
 * is Legendary today, so those rolls hatch an Epic.
 */
export function resolveHatchRarity(rarity: PokemonRarity): PokemonRarity {
  const start = RARITY_ORDER.indexOf(rarity);
  const candidates = [
    ...RARITY_ORDER.slice(0, start + 1).reverse(),
    ...RARITY_ORDER.slice(start + 1),
  ];
  return candidates.find((r) => getActiveIdsByRarity(r).length > 0) ?? rarity;
}

function getActiveIdsByRarity(rarity: PokemonRarity): string[] {
  return [...ACTIVE_SPECIES_IDS].filter(
    (id) => getSpeciesRarity(id) === rarity,
  );
}

const BASE_EGG_HATCH_RATES: Record<EggTier, Record<PokemonRarity, number>> = {
  common: {
    Common: 65,
    Uncommon: 25,
    Rare: 8,
    Epic: 1.5,
    Legendary: 0.5,
  },
  rare: {
    Common: 0,
    Uncommon: 40,
    Rare: 42,
    Epic: 15,
    Legendary: 3,
  },
  master: {
    Common: 0,
    Uncommon: 0,
    Rare: 0,
    Epic: 70,
    Legendary: 30,
  },
};

/** Hatch odds with empty rarities folded into the tier they pay out as. */
export const EGG_HATCH_RATES = Object.fromEntries(
  Object.entries(BASE_EGG_HATCH_RATES).map(([tier, baseRates]) => {
    const rates: Record<PokemonRarity, number> = {
      Common: 0,
      Uncommon: 0,
      Rare: 0,
      Epic: 0,
      Legendary: 0,
    };
    for (const rarity of RARITY_ORDER) {
      rates[resolveHatchRarity(rarity)] += baseRates[rarity];
    }
    return [tier, rates];
  }),
) as Record<EggTier, Record<PokemonRarity, number>>;

export const EGG_DUPLICATE_SHARDS: Record<PokemonRarity, number> = {
  Common: 10,
  Uncommon: 15,
  Rare: 20,
  Epic: 30,
  Legendary: 40,
};

export const RECRUIT_SHARDS = 5;

/** Every run adds the waves it reached; each full bar pays one Common Egg. */
export const EGG_PROGRESS_PER_EGG = RUN_WAVE_COUNT;

/** Shards per squad member. A defeat always pays less than any victory. */
export const VICTORY_SQUAD_SHARDS = 10;
export const DEFEAT_SQUAD_SHARDS_MAX = 6;

export const VICTORY_UNIVERSAL_SHARDS: Record<RunDifficulty, number> = {
  easy: 10,
  normal: 15,
  hard: 25,
  expert: 40,
};

/** Universal shards a defeat pays per act cleared. */
export const DEFEAT_UNIVERSAL_SHARDS_PER_ACT: Record<RunDifficulty, number> = {
  easy: 1,
  normal: 2,
  hard: 3,
  expert: 4,
};

export const FIRST_CLEAR_EGGS: Record<
  RunDifficulty,
  Partial<Record<EggTier, number>>
> = {
  easy: { rare: 1 },
  normal: { rare: 2 },
  hard: { master: 1 },
  expert: { master: 2 },
};

/** Bonus egg for repeat clears: a random drop, guaranteed by the pity counter. */
export const REPEAT_WIN_BONUS_EGG: Record<RunDifficulty, EggTier> = {
  easy: 'common',
  normal: 'rare',
  hard: 'rare',
  expert: 'master',
};
export const PITY_WIN_THRESHOLD = 4;
export const REPEAT_WIN_EGG_DROP_CHANCE = 0.25;

export interface AchievementSpec {
  id: string;
  title: string;
  desc: string;
  rewardEggs: Partial<Record<EggTier, number>>;
  /** Won by finishing with this many units specialized into one build. */
  build?: { tag: BuildTag; units: number };
}

function buildAchievement(tag: BuildTag, title: string): AchievementSpec {
  const units = 3;
  return {
    id: `build_${tag}`,
    title,
    desc: `Win with ${units} or more Pokémon specialized into ${tag}.`,
    rewardEggs: { rare: 1 },
    build: { tag, units },
  };
}

export const ACHIEVEMENTS: readonly AchievementSpec[] = [
  {
    id: 'first_victory',
    title: 'First Bastion',
    desc: 'Win your first run on any difficulty.',
    rewardEggs: { common: 1 },
  },
  {
    id: 'perfect_core',
    title: 'Untouched Core',
    desc: 'Win a run with 100% Core HP remaining.',
    rewardEggs: { rare: 1 },
  },
  {
    id: 'budget_squad',
    title: 'Budget Squad',
    desc: 'Win a run using only Common and Uncommon Pokémon.',
    rewardEggs: { rare: 1 },
  },
  {
    id: 'defender_bastion',
    title: 'Iron Bastion',
    desc: 'Win a run with 3 or more Defender Pokémon in your squad.',
    rewardEggs: { rare: 1 },
  },
  buildAchievement('storm', 'Perfect Storm'),
  buildAchievement('toxic', 'Slow Poison'),
  buildAchievement('fortress', 'Living Walls'),
  buildAchievement('blink', 'Never Standing Still'),
  buildAchievement('battery', 'Chain Reaction'),
  {
    id: 'veteran_5',
    title: 'Bastion Veteran',
    desc: 'Achieve 5 total victories.',
    rewardEggs: { master: 1 },
  },
  {
    id: 'expert_clear',
    title: 'Master Tactician',
    desc: 'Win a run on Expert.',
    rewardEggs: { master: 1 },
  },
];

export interface PotentialBonuses {
  hpMult: number;
  atkMult: number;
  attackIntervalMult: number;
  killGoldMult: number;
  startingUltRatio: number;
  subclassPassive: PokemonSubclass | null;
}

export function getSpeciesRarity(speciesId: string): PokemonRarity {
  return POKEMON_SPECIES[speciesId]?.rarity ?? 'Rare';
}

export function getUnlockShardCost(speciesId: string): number {
  return UNLOCK_SHARD_COST[getSpeciesRarity(speciesId)];
}

export function getPotentialUpgradeCost(
  currentPotential: number,
): number | null {
  if (
    !Number.isInteger(currentPotential) ||
    currentPotential < 0 ||
    currentPotential >= MAX_POTENTIAL
  ) {
    return null;
  }
  return POTENTIAL_UPGRADE_COSTS[currentPotential] ?? null;
}

/**
 * Potential is a small edge, mostly utility, so difficulty stays about the run
 * and not about duplicates. Rank 5 also grants the subclass passive to species
 * that have a subclass.
 */
export function getPotentialBonuses(
  potential: number,
  subclass?: PokemonSubclass,
): PotentialBonuses {
  const level = Math.max(0, Math.min(MAX_POTENTIAL, Math.floor(potential)));
  return {
    hpMult: level >= 1 ? 1.04 : 1,
    atkMult: level >= 1 ? 1.04 : 1,
    attackIntervalMult: level >= 4 ? 1 / 1.05 : 1,
    killGoldMult: level >= 2 ? 1.1 : 1,
    startingUltRatio: level >= 5 ? 0.5 : level >= 3 ? 0.25 : 0,
    subclassPassive: level >= 5 ? (subclass ?? null) : null,
  };
}

export function rollEggRarity(
  tier: EggTier,
  rng: () => number = Math.random,
): PokemonRarity {
  const rates = EGG_HATCH_RATES[tier];
  const roll = Math.max(0, Math.min(0.999999999, rng())) * 100;
  let cumulative = 0;
  for (const rarity of RARITY_ORDER) {
    cumulative += rates[rarity];
    if (roll < cumulative) {
      return rarity;
    }
  }
  // Fallback to the highest non-zero rarity in this tier
  for (let i = RARITY_ORDER.length - 1; i >= 0; i--) {
    const rarity = RARITY_ORDER[i];
    if (rates[rarity] > 0) return rarity;
  }
  return 'Common';
}

export function pickSpeciesForEgg(
  rarity: PokemonRarity,
  save: { pokemon: Record<string, { unlocked?: boolean }> },
  rng: () => number = Math.random,
): string {
  const pool = getActiveIdsByRarity(resolveHatchRarity(rarity));
  const unowned = pool.filter((id) => !save.pokemon[id]?.unlocked);
  const candidates = unowned.length > 0 ? unowned : pool;
  const idx = Math.min(
    candidates.length - 1,
    Math.max(0, Math.floor(rng() * candidates.length)),
  );
  return candidates[idx];
}
