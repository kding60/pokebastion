import type { WaveDefinition } from '../../data/waves';
import type {
  ActiveUnit,
  GamePhase,
  GridStructure,
  HazardKind,
  ReserveMember,
  RewardOption,
  RunDifficulty,
  RunMetaReward,
  TileKind,
} from '../../types';
import type {
  DamageKind as EffectDamageKind,
  EffectTrace,
  HitResult,
} from '../effects';
import type { GridPoint, SpawnPortal } from '../pathfinding';
import type { PlayerSave } from '../save';
import type { StatusState } from '../status';
import type { EffectivenessTier, PokemonElementType } from '../typeChart';
import type { EffectRuntime } from './effectState';
import type { SimEvent } from './events';
import type { SimHooks, UnitMove } from './hooks';

export interface SimUnit {
  data: ActiveUnit;
  /** World position in pixels; differs from the tile centre while walking. */
  x: number;
  y: number;
  stationaryMs: number;
  movePath: GridPoint[];
  moveTarget: GridPoint | null;
  /** The walk under way, reported to the hooks once the unit arrives. */
  move: UnitMove | null;
  /** True from a combat move until the next basic attack (Ambusher passive). */
  movedSinceAttack: boolean;
  /** Enemy whose curse silences this unit, until the unit is moved. */
  cursedByUid: string | null;
  oranUsedThisWave: boolean;
  focusSashUsedThisWave: boolean;
  invulnTimerMs: number;
  weaknessPolicyTimerMs: number;
  leftoversTimerMs: number;
  /** Absorbs damage before HP does. */
  shield: { hp: number; remainingMs: number };
}

export interface SimStructure {
  data: GridStructure;
  zapTimerMs: number;
}

export type BossState =
  | {
      id: 'onix_tunneler';
      stage: 'prowl' | 'tunnel' | 'exposed';
      timerMs: number;
      surface: GridPoint | null;
    }
  | { id: 'gengar_curse'; timerMs: number; windupUnitUid: string | null }
  | {
      id: 'mewtwo_barrier';
      barrier: number;
      barrierMax: number;
      /** Time until a broken barrier is raised again. */
      rechargeMs: number;
      staggerMs: number;
      hasTeleported: boolean;
      teleportMs: number;
      teleportTo: GridPoint | null;
    };

export interface SimEnemy {
  uid: string;
  speciesId: string;
  isBoss: boolean;
  x: number;
  y: number;
  gx: number;
  gy: number;
  hp: number;
  maxHp: number;
  /** Final attack damage, speed (tiles/s) and base bounty for this spawn. */
  atk: number;
  speed: number;
  bounty: number;
  facingDir: number;
  attackCooldownMs: number;
  statuses: StatusState;
  path: GridPoint[];
  targetWallUid: string | null;
  aggroUnitUid: string | null;
  repathTimerMs: number;
  boss: BossState | null;
}

export interface SimHazard {
  uid: string;
  kind: HazardKind;
  gx: number;
  gy: number;
  ownerUid: string | null;
  casterAtk: number;
  damageMult: number;
  charges: number;
  ttlMs: number;
  /** Extra waves the hazard survives. While above 0 its timer does not run. */
  extraWaves: number;
  triggeredEnemyUids: Set<string>;
}

/** A shot in flight. It lands on `(tx, ty)` after `durationMs` of sim time. */
export interface SimProjectile {
  uid: string;
  vfxKey: string;
  impactKey: string;
  startX: number;
  startY: number;
  tx: number;
  ty: number;
  rotation: number;
  /** Negative while a delayed shot has not left the muzzle yet. */
  elapsedMs: number;
  durationMs: number;
  onArrive: () => void;
}

export interface SpawnEntry {
  spawnAtMs: number;
  speciesId: string;
  point: GridPoint;
  isBoss: boolean;
}

/**
 * Where damage to an enemy came from. Only `basic` and `ult` are direct hits;
 * what they set off is `splash`, `chain`, `status`, `reaction` or `effect`.
 */
export type DamageKind = EffectDamageKind | 'structure';

export interface EnemyHit {
  amount: number;
  /** Uid of the unit or structure that gets the credit, if any. */
  sourceUid: string | null;
  element: PokemonElementType | null;
  kind: DamageKind;
  isCrit?: boolean;
  tier?: EffectivenessTier;
  /** One set shared by all direct hits of an attack or cast: who was arced to. */
  arced?: Set<string>;
  /** What the effect engine made of a direct hit; set by `modifyDamage`. */
  outcome?: HitResult;
}

export interface RunState {
  phase: GamePhase;
  mapId: string;
  difficulty: RunDifficulty;
  tiles: TileKind[][];
  waves: WaveDefinition[];
  wave: number;
  maxWaves: number;
  waveElapsedMs: number;
  coreHp: number;
  coreMaxHp: number;
  gold: number;
  ap: number;
  maxAp: number;
  kills: number;
  portals: SpawnPortal[];

  units: SimUnit[];
  reserve: ReserveMember[];
  draftIds: string[];
  structures: SimStructure[];
  enemies: SimEnemy[];
  hazards: SimHazard[];
  projectiles: SimProjectile[];

  spawnQueue: SpawnEntry[];
  spawnQueueIndex: number;
  /** True once the last enemies of a dragging wave run for the Core. */
  isFinalRush: boolean;
  passiveHazardTimerMs: number;
  auraRegenTimerMs: number;
  supportTimerMs: number;

  artifacts: string[];
  upgrades: string[];
  heldItemInventory: string[];
  rewardChoices: RewardOption[];
  rewardRerollsUsed: number;
  shopOfferItemIds: string[];
  shopPurchasedItemIds: Set<string>;
  shopRerollsUsed: number;
  lastRunReward: RunMetaReward | null;
  /** Compiled builds plus their counters, cooldowns and buffs. */
  effects: EffectRuntime;

  statusMessage: string;
  /** Number of status messages so far. */
  statusSeq: number;
  seenSpecialEnemies: Set<string>;
  nextUid: number;
  /** Bumped by every event and silent stat change, so views know to refresh. */
  revision: number;
}

/** What every sim module works on. `RunSim` is the only implementation. */
export interface SimContext {
  readonly state: RunState;
  readonly save: PlayerSave;
  readonly rng: () => number;
  readonly hooks: SimHooks;
  readonly trace?: EffectTrace;
  emit(event: SimEvent): void;
}
