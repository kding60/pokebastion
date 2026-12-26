import { getActiveSpeciesFields } from './activeKits';
import { GEN1_ENEMIES, GEN1_POKEMON } from './gen1';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from './items';
import {
  BossId,
  EnemySpecies,
  HeldItemSpec,
  PokemonSpecies,
  RewardOption,
  RunAct,
  StructureKind,
  StructureSpec,
} from '../types';

export interface WaveSpawnGroup {
  speciesId: string;
  count: number;
  side: 'west' | 'east' | 'both';
  intervalMs: number;
  delayMs?: number;
  isBoss?: boolean;
}

export interface WaveDefinition {
  wave: number;
  act?: RunAct;
  bossId?: BossId;
  /** Per-wave enemy HP multiplier, applied on top of the difficulty multiplier. */
  hpMult?: number;
  title: string;
  desc: string;
  spawns: WaveSpawnGroup[];
}

/** Recommended first team: exactly 10 draft points, five units, storm-flavoured. */
export const INITIAL_ACTIVE_IDS: string[] = [
  '0007', // Squirtle
  '0025', // Pikachu
  '0074', // Geodude
  '0001', // Bulbasaur
  '0016', // Pidgey
];
export const INITIAL_RESERVE_IDS: string[] = [];
/** Unlocked on every save. Together they can start every build archetype. */
export const STARTER_UNLOCKED_IDS: string[] = [
  '0001', // Bulbasaur
  '0004', // Charmander
  '0007', // Squirtle
  '0016', // Pidgey
  '0025', // Pikachu
  '0035', // Clefairy
  '0063', // Abra
  '0074', // Geodude
  '0092', // Gastly
];

/**
 * Draft costs and rarities tuned for the 10-point draft, applied over the
 * species data. Base forms cost 1-3 (heavyweights 4) and evolving always costs
 * more than the form before it.
 */
const ROSTER_TUNING: Record<
  string,
  Partial<Pick<PokemonSpecies, 'atk' | 'draftCost' | 'rarity'>>
> = {
  '0001': { draftCost: 2 }, // Bulbasaur
  '0002': { draftCost: 3 }, // Ivysaur
  '0007': { draftCost: 2 }, // Squirtle
  '0008': { draftCost: 3 }, // Wartortle
  '0010': { atk: 14 }, // Caterpie
  '0011': { atk: 14, draftCost: 2 }, // Metapod
  '0012': { atk: 22, draftCost: 3 }, // Butterfree
  '0063': { draftCost: 2 }, // Abra
  '0066': { draftCost: 2 }, // Machop
  '0092': { draftCost: 2 }, // Gastly
  '0093': { draftCost: 3 }, // Haunter
  '0113': { draftCost: 3 }, // Chansey
  '0131': { draftCost: 4 }, // Lapras
  '0448': { rarity: 'Rare' }, // Lucario
};

/**
 * ATK by range, over the species data. Every tile of range multiplies how much
 * of a route a Pokémon covers, so reach costs power.
 */
const RANGE_ATK_MULT: Record<number, number> = {
  1: 1.75,
  2: 1.45,
  3: 1,
  4: 0.7,
};

/** Melee attacks lunge: a fighter that only hits its neighbours stands idle. */
const MIN_RANGE = 2;

const BASE_POKEMON_SPECIES: Record<string, PokemonSpecies> = {
  ...GEN1_POKEMON,
  '0448': {
    id: '0448',
    name: 'Lucario',
    pokeClass: 'Brawler',
    draftCost: 4,
    color: '#4B78B8',
    maxHp: 215,
    atk: 30,
    def: 14,
    range: 1,
    attackIntervalMs: 850,
    moveRange: 3,
    ultMax: 100,
    ultAutoDefault: true,
    basicDesc: 'Delivers a focused melee Aura Strike.',
    ultName: 'Aura Storm',
    basicVfx: 'melee/dagger-slash',
    impactVfx: 'explosions/small-explosion',
    ultVfx: 'melee/sword-combo',
    isMelee: true,
    ...getActiveSpeciesFields('0448'),
  },
};

export const POKEMON_SPECIES: Record<string, PokemonSpecies> =
  Object.fromEntries(
    Object.entries(BASE_POKEMON_SPECIES).map(([id, base]) => {
      const sp = { ...base, ...ROSTER_TUNING[id] };
      return [
        id,
        {
          ...sp,
          range: Math.max(MIN_RANGE, sp.range),
          atk: Math.round(sp.atk * (RANGE_ATK_MULT[sp.range] ?? 1)),
          unlockedStarter: STARTER_UNLOCKED_IDS.includes(id),
        },
      ];
    }),
  );

export const ENEMY_SPECIES: Record<string, EnemySpecies> = {
  '0019': {
    id: '0019',
    name: 'Rattata',
    color: '#A33EA1',
    maxHp: 90,
    atk: 12,
    speed: 1.85,
    movementType: 'ground',
    wallDmgMult: 1,
    bounty: 12,
    roleLabel: 'Basic Runner',
    hitVfx: 'melee/dagger-slash',
  },
  '0050': {
    id: '0050',
    name: 'Diglett',
    color: '#9C6B43',
    maxHp: 110,
    atk: 14,
    speed: 1.45,
    movementType: 'burrow',
    wallDmgMult: 1,
    bounty: 16,
    roleLabel: 'Wall Burrower',
    hitVfx: 'impacts/rock-shatter',
  },
  '0041': {
    id: '0041',
    name: 'Zubat',
    color: '#7B62A3',
    maxHp: 85,
    atk: 13,
    speed: 2.3,
    movementType: 'fly',
    wallDmgMult: 1,
    bounty: 15,
    roleLabel: 'Flying Flanker',
    hitVfx: 'melee/dagger-slash',
  },
  '0074': {
    id: '0074',
    name: 'Geodude',
    color: '#B6A136',
    maxHp: 210,
    atk: 18,
    speed: 0.95,
    movementType: 'ground',
    wallDmgMult: 2.5,
    bounty: 24,
    roleLabel: 'Structure Breaker',
    hitVfx: 'impacts/rock-shatter',
  },
  '0020': {
    id: '0020',
    name: 'Raticate',
    color: '#C27E3A',
    maxHp: 190,
    atk: 20,
    speed: 2.15,
    movementType: 'ground',
    wallDmgMult: 1.25,
    bounty: 22,
    roleLabel: 'Evolved Runner',
    hitVfx: 'melee/dagger-slash',
  },
  '0051': {
    id: '0051',
    name: 'Dugtrio',
    color: '#C96A3B',
    maxHp: 230,
    atk: 22,
    speed: 1.65,
    movementType: 'burrow',
    wallDmgMult: 1,
    bounty: 28,
    roleLabel: 'Evolved Burrower',
    hitVfx: 'impacts/rock-shatter',
  },
  '0042': {
    id: '0042',
    name: 'Golbat',
    color: '#5B8FD9',
    maxHp: 185,
    atk: 20,
    speed: 2.55,
    movementType: 'fly',
    wallDmgMult: 1,
    bounty: 26,
    roleLabel: 'Evolved Flyer',
    hitVfx: 'melee/dagger-slash',
  },
  '0075': {
    id: '0075',
    name: 'Graveler',
    color: '#9C8D54',
    maxHp: 420,
    atk: 28,
    speed: 0.85,
    movementType: 'ground',
    wallDmgMult: 3.0,
    bounty: 40,
    roleLabel: 'Heavy Breaker',
    hitVfx: 'impacts/rock-shatter',
  },
  '0076': {
    id: '0076',
    name: 'Golem',
    color: '#6E6556',
    maxHp: 780,
    atk: 36,
    speed: 0.65,
    movementType: 'ground',
    wallDmgMult: 3.5,
    bounty: 75,
    roleLabel: 'Siege Juggernaut',
    hitVfx: 'impacts/rock-shatter',
  },
  '0169': {
    id: '0169',
    name: 'Crobat',
    color: '#A855F7',
    maxHp: 340,
    atk: 28,
    speed: 2.9,
    movementType: 'fly',
    ignoresUnits: true,
    wallDmgMult: 1,
    bounty: 55,
    roleLabel: 'Apex Flyer',
    hitVfx: 'melee/dagger-slash',
  },
  '0081': {
    id: '0081',
    name: 'Magnemite',
    color: '#94A3B8',
    maxHp: 115,
    atk: 15,
    speed: 1.9,
    movementType: 'fly',
    range: 3,
    attackIntervalMs: 1400,
    projectileVfx: 'projectiles/lightning-bolt-flight',
    wallDmgMult: 1,
    bounty: 17,
    roleLabel: 'Ranged Striker',
    hitVfx: 'projectiles/lightning-bolt-impact',
  },
  '0092': {
    id: '0092',
    name: 'Gastly',
    color: '#7C3AED',
    maxHp: 85,
    atk: 16,
    speed: 2.15,
    movementType: 'fly',
    range: 3,
    attackIntervalMs: 1350,
    projectileVfx: 'shadow/shadow-bolt',
    wallDmgMult: 0.9,
    bounty: 15,
    roleLabel: 'Spectral Caster',
    hitVfx: 'shadow/shadow-bolt',
  },
  '0082': {
    id: '0082',
    name: 'Magneton',
    color: '#64748B',
    maxHp: 290,
    atk: 27,
    speed: 1.75,
    movementType: 'fly',
    range: 4,
    holdsRange: true,
    attackIntervalMs: 1300,
    projectileVfx: 'projectiles/lightning-bolt-flight',
    wallDmgMult: 1.4,
    bounty: 38,
    roleLabel: 'Evolved Artillery',
    hitVfx: 'projectiles/lightning-bolt-impact',
  },
  '0023': GEN1_ENEMIES['0023'],
  '0024': GEN1_ENEMIES['0024'],
  '0066': { ...GEN1_ENEMIES['0066'], wallDmgMult: 2 },
  '0068': GEN1_ENEMIES['0068'],
  '0111': GEN1_ENEMIES['0111'],
  '0112': GEN1_ENEMIES['0112'],
  '0095': GEN1_ENEMIES['0095'],
  '0021': GEN1_ENEMIES['0021'],
  '0022': GEN1_ENEMIES['0022'],
  '0123': GEN1_ENEMIES['0123'],
  '0142': GEN1_ENEMIES['0142'],
  '0093': GEN1_ENEMIES['0093'],
  // Only fought as bosses, so their base stats are set for those fights.
  '0094': { ...GEN1_ENEMIES['0094'], maxHp: 560, speed: 1.7 },
  '0109': GEN1_ENEMIES['0109'],
  '0010': GEN1_ENEMIES['0010'],
  '0011': GEN1_ENEMIES['0011'],
  '0013': GEN1_ENEMIES['0013'],
  '0017': GEN1_ENEMIES['0017'],
  '0027': GEN1_ENEMIES['0027'],
  '0028': GEN1_ENEMIES['0028'],
  '0043': GEN1_ENEMIES['0043'],
  '0046': GEN1_ENEMIES['0046'],
  '0055': GEN1_ENEMIES['0055'],
  '0057': GEN1_ENEMIES['0057'],
  '0058': GEN1_ENEMIES['0058'],
  '0059': GEN1_ENEMIES['0059'],
  '0060': GEN1_ENEMIES['0060'],
  '0061': GEN1_ENEMIES['0061'],
  '0064': GEN1_ENEMIES['0064'],
  '0067': GEN1_ENEMIES['0067'],
  '0077': GEN1_ENEMIES['0077'],
  '0078': GEN1_ENEMIES['0078'],
  '0097': GEN1_ENEMIES['0097'],
  '0100': GEN1_ENEMIES['0100'],
  '0104': GEN1_ENEMIES['0104'],
  '0105': { ...GEN1_ENEMIES['0105'], wallDmgMult: 2 },
  '0121': GEN1_ENEMIES['0121'],
  '0126': GEN1_ENEMIES['0126'],
  '0148': GEN1_ENEMIES['0148'],
  '0150': {
    ...GEN1_ENEMIES['0150'],
    maxHp: 1000,
    atk: 32,
    speed: 1.4,
    movementType: 'ground',
    wallDmgMult: 3,
  },
};

export const HELD_ITEMS: Record<string, HeldItemSpec> = HELD_ITEM_CATALOG;

export const STRUCTURE_SPECS: Record<StructureKind, StructureSpec> = {
  wood_wall: {
    kind: 'wood_wall',
    name: 'Wooden Barricade',
    cost: 15,
    maxHp: 120,
    blocksGround: true,
    consumable: false,
    desc: 'Cheap ground-blocking barricade for redirecting paths.',
  },
  stone_wall: {
    kind: 'stone_wall',
    name: 'Stone Wall',
    cost: 40,
    maxHp: 300,
    blocksGround: true,
    consumable: false,
    desc: 'Durable ground-blocking wall built to hold chokepoints.',
  },
  thorn_wall: {
    kind: 'thorn_wall',
    name: 'Thorn Barricade',
    cost: 35,
    maxHp: 180,
    blocksGround: true,
    consumable: false,
    desc: 'Deals 50% of every hit it takes back to the attacker.',
  },
  flame_brazier: {
    kind: 'flame_brazier',
    name: 'Flame Brazier',
    cost: 45,
    maxHp: 140,
    blocksGround: true,
    consumable: false,
    desc: 'Blocker that burns adjacent enemies (6 DPS for 3s).',
  },
  berry_bush: {
    kind: 'berry_bush',
    name: 'Berry Bush',
    cost: 55,
    maxHp: 150,
    blocksGround: false,
    consumable: false,
    desc: 'Heals adjacent Pokémon 3 HP/s (non-stacking) without blocking ground paths.',
  },
  tempo_shrine: {
    kind: 'tempo_shrine',
    name: 'Tempo Shrine',
    cost: 65,
    maxHp: 120,
    blocksGround: false,
    consumable: false,
    desc: 'Grants adjacent Pokémon +3 Ult charge every second (non-stacking).',
  },
  honey_trap: {
    kind: 'honey_trap',
    name: 'Honey Trap',
    cost: 25,
    maxHp: 80,
    blocksGround: false,
    consumable: false,
    desc: 'Slows non-flying enemies (including burrowers) passing over it by 40%.',
  },
  lightning_rod: {
    kind: 'lightning_rod',
    name: 'Lightning Rod',
    cost: 50,
    maxHp: 160,
    blocksGround: false,
    consumable: false,
    desc: 'Every 2.2s, zaps the nearest flying enemy within 3 tiles for 24 Electric dmg + 1.8s slow.',
  },
  barrel: {
    kind: 'barrel',
    name: 'Explosive Barrel',
    cost: 25,
    maxHp: 40,
    blocksGround: false,
    consumable: true,
    desc: 'One-time trap that explodes for 85 AoE damage when triggered.',
  },
};

/** Global relics. Class upgrades are added per team by `generateRewardChoices`. */
export const REWARD_POOL: RewardOption[] = [
  ...Object.values(ARTIFACT_CATALOG).map((a) => ({
    id: a.id,
    tags: a.tags,
    kind: 'artifact' as const,
    rarity: a.rarity,
    title: a.name,
    desc: a.desc,
    targetClass: a.targetClass,
  })),
];
