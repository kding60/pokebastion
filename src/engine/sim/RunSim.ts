import type { WaveDefinition } from '../../data/waves';
import type { RunDifficulty, StructureKind, TargetPriority } from '../../types';
import type { EffectTrace } from '../effects';
import { createDefaultSave, type PlayerSave } from '../save';
import * as combat from './combatCommands';
import { SIM_STEP_MS } from './constants';
import { EFFECT_HOOKS } from './effectHooks';
import { stepEnemies } from './enemies';
import type { SimEvent } from './events';
import { stepHazards, stepRegenAuras } from './hazards';
import type { SimHooks } from './hooks';
import { stepProjectiles } from './projectiles';
import * as rewards from './rewards';
import * as setup from './setupCommands';
import * as shop from './shopCommands';
import { buildRunSnapshot, type RunSnapshot } from './snapshot';
import { processSpawnQueue, updateFinalRush } from './spawning';
import * as squad from './squadCommands';
import { applyDifficulty, createRunState, setStatus } from './state';
import * as structureCommands from './structureCommands';
import { stepLightningRods, stepSupportStructures } from './structures';
import type { RunState, SimContext } from './types';
import { stepUnits } from './units';
import {
  abandonRun,
  completeWave,
  isWaveCleared,
  loseRun,
  startWave,
} from './wave';

export interface RunSimOptions {
  /** Every random roll in the run comes from here. */
  rng: () => number;
  save?: PlayerSave;
  mapId?: string;
  difficulty?: RunDifficulty;
  /** Replaces the wave list of every map and difficulty (tests, E2E). */
  waves?: WaveDefinition[];
  /** Replaces single hooks. The rest keep running the effect engine. */
  hooks?: Partial<SimHooks>;
  onEvent?: (event: SimEvent) => void;
  /** Told about every build effect that does something. */
  trace?: EffectTrace;
}

/**
 * One run of the game, without rendering: the state, the commands a player
 * can give, and a fixed-step clock for combat. `BattleScene` draws it and the
 * balance bots play it.
 *
 * Commands return whether they took effect and explain themselves through
 * `state.statusMessage`.
 */
export class RunSim implements SimContext {
  state: RunState;
  save: PlayerSave;
  readonly rng: () => number;
  readonly hooks: SimHooks;
  readonly trace: EffectTrace | undefined;
  onEvent: ((event: SimEvent) => void) | undefined;
  private readonly waves: WaveDefinition[] | undefined;

  constructor(options: RunSimOptions) {
    this.rng = options.rng;
    this.save = options.save ?? createDefaultSave();
    this.hooks = { ...EFFECT_HOOKS, ...options.hooks };
    this.trace = options.trace;
    this.onEvent = options.onEvent;
    this.waves = options.waves;
    this.state = createRunState(
      options.mapId ?? 'viridian_outpost',
      options.difficulty ?? 'normal',
      this.save,
    );
    applyDifficulty(this.state, this.waves);
  }

  emit(event: SimEvent): void {
    this.state.revision += 1;
    this.onEvent?.(event);
  }

  /** Throws the run away and returns to HOME, keeping map and difficulty. */
  restart(save: PlayerSave = this.save): void {
    this.save = save;
    const { mapId, difficulty, tiles } = this.state;
    this.state = createRunState(mapId, difficulty, save, tiles);
    applyDifficulty(this.state, this.waves);
    this.emit({ type: 'run-reset' });
    setStatus(
      this,
      'Welcome to PokéBastion TD! Press Play to draft your team or open the Pokédex.',
    );
  }

  /** Advances combat by one step. Does nothing outside COMBAT. */
  step(dtMs: number = SIM_STEP_MS): void {
    const { state } = this;
    if (state.phase !== 'COMBAT') return;
    const prevSecond = Math.floor(state.waveElapsedMs / 1000);
    state.waveElapsedMs += dtMs;
    if (Math.floor(state.waveElapsedMs / 1000) !== prevSecond) {
      state.revision += 1;
    }

    this.hooks.onTick(this, dtMs);
    stepProjectiles(this, dtMs);
    processSpawnQueue(this);
    updateFinalRush(this);
    stepHazards(this, dtMs);
    stepRegenAuras(this, dtMs);
    stepSupportStructures(this, dtMs);
    stepLightningRods(this, dtMs);
    stepEnemies(this, dtMs);
    stepUnits(this, dtMs);
    this.removeDead();

    if (state.coreHp <= 0) loseRun(this);
    else if (isWaveCleared(state)) completeWave(this);
  }

  snapshot(): RunSnapshot {
    return buildRunSnapshot(this);
  }

  private removeDead(): void {
    const { state } = this;
    if (state.enemies.some((e) => e.hp <= 0)) {
      state.enemies = state.enemies.filter((e) => e.hp > 0);
    }
  }

  // --- Menus ---------------------------------------------------------------

  openDifficultySelect = (): boolean => setup.openDifficultySelect(this);
  selectDifficulty = (difficulty: RunDifficulty): boolean =>
    setup.selectDifficulty(this, difficulty, this.waves);
  backToDifficultySelect = (): boolean => setup.backToDifficultySelect(this);
  toggleDraft = (speciesId: string): boolean =>
    setup.toggleDraft(this, speciesId);
  clearDraft = (): boolean => setup.clearDraft(this);
  confirmDraft = (): boolean => setup.confirmDraft(this);

  // --- PREP: structures ----------------------------------------------------

  placeStructure = (kind: StructureKind, gx: number, gy: number): boolean =>
    structureCommands.placeStructure(this, kind, gx, gy);
  moveStructure = (uid: string, gx: number, gy: number): boolean =>
    structureCommands.moveStructure(this, uid, gx, gy);
  sellStructure = (uid: string): boolean =>
    structureCommands.sellStructure(this, uid);
  repairStructure = (uid: string): boolean =>
    structureCommands.repairStructure(this, uid);
  repairAllStructures = (): boolean =>
    structureCommands.repairAllStructures(this);

  // --- PREP: squad and shop ------------------------------------------------

  moveUnitInPrep = (uid: string, gx: number, gy: number): boolean =>
    squad.moveUnitInPrep(this, uid, gx, gy);
  healUnit = (uid: string): boolean => squad.buyHeal(this, uid);
  reviveUnit = (uid: string): boolean => squad.buyRevive(this, uid);
  specializeUnit = (uid: string, branchId: string): boolean =>
    squad.specializeUnit(this, uid, branchId);
  deployReserve = (reserveUid: string): string | null =>
    squad.deployReserve(this, reserveUid);
  swapReserve = (uid: string, reserveUid: string): boolean =>
    squad.swapReserve(this, uid, reserveUid);
  releaseUnit = (uid: string): boolean => squad.releaseUnit(this, uid);
  releaseReserve = (reserveUid: string): boolean =>
    squad.releaseReserve(this, reserveUid);
  toggleAutoUlt = (uid: string): boolean => squad.toggleAutoUlt(this, uid);
  setTargetPriority = (uid: string, priority: TargetPriority): boolean =>
    squad.setTargetPriority(this, uid, priority);

  buyHeldItem = (itemId: string): boolean => shop.buyHeldItem(this, itemId);
  buyRareCandy = (uid: string, targetSpeciesId: string): boolean =>
    shop.buyRareCandy(this, uid, targetSpeciesId);
  rerollShop = (): boolean => shop.rerollShop(this);
  equipItem = (uid: string, itemId: string): boolean =>
    shop.equipItem(this, uid, itemId);
  unequipItem = (uid: string, index: number): boolean =>
    shop.unequipItem(this, uid, index);

  startWave = (): boolean => startWave(this);
  abandonRun = (): boolean => abandonRun(this);

  // --- COMBAT --------------------------------------------------------------

  orderMove = (uid: string, gx: number, gy: number): boolean =>
    combat.orderMove(this, uid, gx, gy);

  castUlt(uid: string, gx: number, gy: number): boolean {
    const didCast = combat.castUlt(this, uid, gx, gy);
    this.removeDead();
    return didCast;
  }

  detonateBarrel(uid: string): boolean {
    const didExplode = structureCommands.detonateBarrel(this, uid);
    this.removeDead();
    return didExplode;
  }

  // --- REWARD --------------------------------------------------------------

  pickReward = (rewardId: string): boolean =>
    rewards.pickReward(this, rewardId);
  rerollRewards = (): boolean => rewards.rerollRewards(this);
}
