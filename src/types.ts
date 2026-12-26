import type { BuildEffect } from './engine/effectTypes';
import type { PortalSide } from './engine/pathfinding';

export const GRID_COLS = 28;
export const GRID_ROWS = 18;
export const TILE_SIZE = 32;

export type GamePhase =
  | 'HOME'
  | 'DIFFICULTY_SELECT'
  | 'DRAFT'
  | 'PREP'
  | 'COMBAT'
  | 'REWARD'
  | 'VICTORY'
  | 'DEFEAT';

export type MapDifficulty = 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';
export type RunDifficulty = 'easy' | 'normal' | 'hard' | 'expert';

export type TileKind = 'grass' | 'dirt' | 'water' | 'core' | 'spawn' | 'tree';

export type PokemonClass =
  'Defender' | 'Brawler' | 'Marksman' | 'Blaster' | 'Support' | 'Specialist';

export type PokemonSubclass =
  | 'Bastion'
  | 'Wallguard'
  | 'Juggernaut'
  | 'Duelist'
  | 'Cleave'
  | 'Interceptor'
  | 'Sniper'
  | 'Rapid-Fire'
  | 'Artillery'
  | 'Elemental AoE'
  | 'Chain'
  | 'Status'
  | 'Healer'
  | 'Buffer'
  | 'Tactician'
  | 'Hazard Setter'
  | 'Displacer'
  | 'Ambusher';

export type PokemonRarity =
  'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary';

export type EggTier = 'common' | 'rare' | 'master';

export interface EggHatchResult {
  eggTier: EggTier;
  speciesId: string;
  rarity: PokemonRarity;
  wasNewUnlock: boolean;
  shardsAwarded: number;
  universalShardsAwarded: number;
}

export interface PokemonProgress {
  unlocked: boolean;
  shards: number;
  potential: number; // 0..5
}

export interface RunMetaReward {
  shardsBySpecies: Record<string, number>;
  universalShardsAwarded: number;
  eggsEarned: Record<EggTier, number>;
  newAchievements: string[];
  firstClear: boolean;
  pityTriggered: boolean;
  /** Points this run added towards the next guaranteed Common Egg. */
  eggProgressGained?: number;
  /** Points held after this run, out of `EGG_PROGRESS_PER_EGG`. */
  eggProgress?: number;
}

export interface MinorUpgradeSpec {
  id: string;
  tags?: readonly BuildTag[];
  title: string;
  desc: string;
  /** The rule this upgrade adds. Resolved by `src/engine/effects.ts`. */
  effects?: readonly BuildEffect[];
  targetClass: PokemonClass;
  targetSubclass?: PokemonSubclass;
  hpMult?: number;
  atkMult?: number;
  defBonus?: number;
  rangeBonus?: number;
  attackIntervalMult?: number;
  ultChargeMult?: number;
}

export type MovementType = 'ground' | 'burrow' | 'fly';

export type HazardKind =
  'stealth_rock' | 'spikes' | 'toxic_spikes' | 'sticky_web';

export interface UnitStatusBadge {
  id: string;
  label: string;
  desc: string;
  kind: 'buff' | 'debuff';
  icon: string;
}

export type StructureKind =
  | 'wood_wall'
  | 'stone_wall'
  | 'thorn_wall'
  | 'flame_brazier'
  | 'berry_bush'
  | 'tempo_shrine'
  | 'honey_trap'
  | 'lightning_rod'
  | 'barrel';

/** Stackable enemy statuses. Reactions between them live in `src/engine/status.ts`. */
export type StatusKind = 'burn' | 'poison' | 'soaked' | 'chill' | 'shock';

/** Build archetypes used to tag branches, relics, items and reward cards. */
export type BuildTag = 'storm' | 'toxic' | 'fortress' | 'blink' | 'battery';

export type RunAct = 1 | 2 | 3;
export type BossId = 'onix_tunneler' | 'gengar_curse' | 'mewtwo_barrier';

export interface BossSpec {
  id: BossId;
  speciesId: string;
  name: string;
  mechanicName: string;
  mechanicDesc: string;
  counterplay: string;
}

export interface PokemonBranch {
  id: string;
  name: string;
  desc: string;
  tags?: readonly BuildTag[];
  effects?: readonly BuildEffect[];
  atkMult?: number;
  hpMult?: number;
  defBonus?: number;
  rangeBonus?: number;
  attackIntervalMult?: number;
  ultMult?: number;
  /** Only on species without a kit yet; nothing reads it. */
  special?:
    | 'burn_spread'
    | 'chain_hit'
    | 'lifesteal'
    | 'slow_hit'
    | 'thorns'
    | 'crit_boost';
}

export interface HeldItemSpec {
  id: string;
  tags?: readonly BuildTag[];
  effects?: readonly BuildEffect[];
  name: string;
  rarity?: PokemonRarity;
  spriteSlug?: string;
  cost: number;
  desc: string;
  atkMult?: number;
  hpMult?: number;
  defBonus?: number;
  rangeBonus?: number;
  attackIntervalMult?: number;
  ultChargeMult?: number;
  special?:
    | 'bloodthirsty'
    | 'storm_conductor'
    | 'guardian_charm'
    | 'melee_atk_bonus'
    | 'ult_charge_boost'
    | 'oran_emergency_heal'
    | 'first_strike_haste'
    | 'expert_belt'
    | 'rocky_helmet_thorns'
    | 'shell_bell_lifesteal'
    | 'scope_lens_crit'
    | 'eviolite_unevolved'
    | 'leftovers_regen'
    | 'life_orb_recoil'
    | 'kings_rock_flinch'
    | 'weakness_policy_surge'
    | 'focus_sash_endure'
    | 'adamant_boss_slayer'
    | 'lustrous_bastion'
    | 'griseous_chain_burn';
}

export interface ArtifactSpec {
  id: string;
  tags?: readonly BuildTag[];
  effects?: readonly BuildEffect[];
  name: string;
  rarity: PokemonRarity;
  spriteSlug: string;
  desc: string;
  targetClass?: PokemonClass;
}

export interface PokemonSpecies {
  id: string; // PMDCollab 4-digit ID e.g. '0025'
  name: string;
  rarity?: PokemonRarity;
  pokeClass: PokemonClass;
  secondaryClass?: PokemonClass;
  subclass?: PokemonSubclass;
  draftCost: number;
  unlockedStarter?: boolean;
  color: string;
  maxHp: number;
  atk: number;
  def: number;
  range: number; // grid tiles (Manhattan/Chebyshev)
  attackIntervalMs: number;
  moveRange: number; // 1 AP ring; 2 * moveRange = 2 AP ring
  ultMax: number;
  ultAutoDefault: boolean;
  passiveDesc: string;
  basicDesc: string;
  ultName: string;
  ultDesc: string;
  basicVfx: string;
  impactVfx: string;
  ultVfx: string;
  isMelee: boolean;
  canEnterWater?: boolean;
  canFly?: boolean;
  branches: [PokemonBranch, PokemonBranch, PokemonBranch];
}

export interface EnemySpecies {
  id: string; // PMDCollab 4-digit ID
  spriteId?: string;
  spriteScale?: number;
  spriteTint?: number;
  name: string;
  color: string;
  maxHp: number;
  atk: number;
  speed: number; // tiles per second
  movementType: MovementType;
  range?: number; // default 1
  attackIntervalMs?: number; // default 1000
  /** A shooter that stops at full range. Others walk on between shots. */
  holdsRange?: boolean;
  projectileVfx?: string;
  ignoresUnits?: boolean;
  wallDmgMult: number;
  bounty: number;
  roleLabel: string;
  hitVfx: string;
}

export interface StructureSpec {
  kind: StructureKind;
  name: string;
  cost: number;
  maxHp: number;
  blocksGround: boolean;
  consumable: boolean;
  desc: string;
}

export interface GridStructure {
  uid: string;
  kind: StructureKind;
  gx: number;
  gy: number;
  hp: number;
  maxHp: number;
  ruined: boolean;
}

/** How fast combat runs when no order slows it down. */
export type GameSpeed = 0.5 | 1 | 2;

export type TargetPriority =
  'first' | 'last' | 'close' | 'strong' | 'advantageous';

export const TARGET_PRIORITIES: readonly TargetPriority[] = [
  'first',
  'last',
  'close',
  'strong',
  'advantageous',
];

export interface ActiveUnit {
  uid: string;
  speciesId: string;
  branchId: string | null;
  heldItems: string[];
  gx: number;
  gy: number;
  hp: number;
  maxHp: number;
  ult: number;
  ultMax: number;
  autoUlt: boolean;
  targetPriority?: TargetPriority;
  fainted: boolean;
  facingDir: number; // 0..7 PMD direction
  attackCooldownMs: number;
  hitCount: number;
  damageDealt?: number;
  damageTaken?: number;
  healingDone?: number;
  effectiveAtk?: number;
  effectiveDef?: number;
  effectiveRange?: number;
  effectiveAttackIntervalMs?: number;
  statusBadges?: UnitStatusBadge[];
}

export interface RewardOption {
  id: string;
  tags?: readonly BuildTag[];
  kind: 'upgrade' | 'artifact' | 'recruit' | 'evolve' | 'item';
  rarity?: PokemonRarity;
  title: string;
  desc: string;
  speciesId?: string;
  targetSpeciesId?: string;
  unitUid?: string;
  targetClass?: PokemonClass;
  itemId?: string;
}

/** A benched Pokémon. It comes back in the condition it left the board in. */
export interface ReserveMember {
  uid: string;
  speciesId: string;
  branchId: string | null;
  /** HP left, from 0 to 1. */
  hpRatio: number;
  fainted: boolean;
  /** Ult charge; undefined for a Pokémon that has never been deployed. */
  ult?: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  wave: number;
  maxWaves: number;
  waveElapsedMs?: number;
  coreHp: number;
  coreMaxHp: number;
  gold: number;
  ap: number;
  maxAp: number;
  kills: number;
  speedMult: GameSpeed;
  paused: boolean;
  /** Combat runs slowly while the player gives an order. */
  slowMo: boolean;
  muted: boolean;
  screenShakeEnabled: boolean;
  selectedTool: StructureKind | null;
  movingStructureUid?: string | null;
  selectedUnitUid: string | null;
  selectedStructureUid: string | null;
  aimingUltUnitUid: string | null;
  activeUnits: ActiveUnit[];
  reserve: ReserveMember[];
  draftIds: string[];
  unlockedIds: string[];
  selectedMapId: string;
  selectedDifficulty: RunDifficulty;
  draftBudget: number;
  heldItemInventory: string[];
  shopOfferItemIds: string[];
  shopPurchasedItemIds: string[];
  /** Cost of the next shop reroll. The shop is open during every PREP phase. */
  shopRerollCost?: number;
  /** Meta rewards granted by the run that just ended (VICTORY or DEFEAT). */
  lastRunReward?: RunMetaReward | null;
  /** Enemies of the running wave that have not spawned yet, by species. */
  pendingSpawns?: Array<{ speciesId: string; count: number }>;
  /** Where enemies come in; `closing` ones are gone after this wave. */
  portals: Array<{ id: string; side: PortalSide; closing: boolean }>;
  structures: GridStructure[];
  artifacts: string[];
  upgrades: string[];
  rewardChoices: RewardOption[];
  rewardRerollsUsed: number;
  statusMessage: string;
  /** Grows with every status message, so a repeated one can be told apart. */
  statusSeq?: number;
  pokemonProgress: Record<string, PokemonProgress>;
  universalShards: number;
  eggs: Record<EggTier, number>;
  pityWins: number;
  achievements: string[];
  clearedMaps: string[];
  clearedDifficulties?: RunDifficulty[];
  /** Points towards the next guaranteed Common Egg, out of `EGG_PROGRESS_PER_EGG`. */
  eggProgress?: number;
}

export interface ContextInspectTarget {
  kind: 'structure' | 'unit';
  uid: string;
  screenX: number;
  screenY: number;
}
