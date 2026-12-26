import Phaser from 'phaser';
import { type SfxKey, SfxPlayer } from '../audio/sfx';
import {
  ENEMY_SPECIES,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../data/pokemon';
import { TARGET_PRIORITIES } from '../engine/combat';
import { getClosingPortal, type GridPoint } from '../engine/pathfinding';
import {
  hatchEggFromSave,
  loadPlayerSave,
  persistPlayerSave,
  unlockSpeciesWithShards as unlockWithShards,
  upgradeSpeciesPotential as upgradePotential,
} from '../engine/save';
import {
  createSeededRng,
  getUltBlocker,
  RunSim,
  type RunState,
  SIM_STEP_MS,
  type SimEvent,
  type SimStructure,
} from '../engine/sim';
import {
  tileCenterX,
  tileCenterY,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  worldToGrid,
} from '../engine/sim/geometry';
import {
  currentWaveDef,
  findStructure,
  findUnit,
  getStructureAt,
  getUnitAt,
  isValidUnitTile,
  setStatus,
  speciesName,
} from '../engine/sim/state';
import {
  type ContextInspectTarget,
  type EggHatchResult,
  type EggTier,
  type GamePhase,
  type GameSnapshot,
  type GameSpeed,
  type RunDifficulty,
  type StructureKind,
  TILE_SIZE,
} from '../types';
import { ensureSpeciesSpritesLoaded, loadVfx } from './assetLoading';
import {
  HazardViews,
  ProjectileViews,
  StructureViews,
} from './battle/BoardViews';
import { BossTelegraphs } from './battle/BossTelegraphs';
import { CameraController } from './battle/CameraController';
import { E2E_FAST_WAVES } from './battle/e2eWaves';
import { EffectsLayer } from './battle/EffectsLayer';
import { EnemyViews } from './battle/EnemyViews';
import { Highlights } from './battle/Highlights';
import { HoverReadout } from './battle/HoverReadout';
import { getHoverWall, PathPreview } from './battle/PathPreview';
import {
  type BoardSelection,
  clearHover,
  clearPicks,
  createSelection,
} from './battle/selection';
import { SimEventPresenter } from './battle/SimEventPresenter';
import { UnitViews } from './battle/UnitViews';
import { getUpcomingSpriteIds } from './battle/upcomingSprites';
import {
  CORE_HP_BAR_WIDTH,
  type PortalVisualState,
  refreshPortalVisuals,
  renderBastionCore,
  renderGridAndMarkers,
  renderTerrain,
  type TerrainRenderRefs,
} from './terrainRenderer';

const MAX_FRAME_MS = 50;
/** Few at a time, to leave room for the pictures of the menus. */
const BACKGROUND_DOWNLOADS = 6;
const SLOW_MO_SCALE = 0.35;
/** What a click on the speed button changes to. */
const NEXT_SPEED: Record<GameSpeed, GameSpeed> = { 1: 2, 2: 0.5, 0.5: 1 };
const COMBAT_SNAPSHOT_INTERVAL_MS = 100;
const ULT_AIM_REFRESH_MS = 100;
const CORE_FLASH_MS = 90;
/** Slow motion after picking a Pokémon ends by itself, in real time. */
const SELECT_SLOW_MO_MS = 4000;

/** `?seed=` makes the whole run repeatable. */
function createRunRng(): () => number {
  const raw = new URLSearchParams(window.location.search).get('seed');
  const seed = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(seed) ? createSeededRng(seed) : Math.random;
}

function hasE2eFlag(): boolean {
  return new URLSearchParams(window.location.search).get('e2eMap') === '1';
}

/**
 * Draws a `RunSim` and turns input into its commands. All rules, numbers and
 * run state live in the simulation; this scene only keeps what the player is
 * pointing at, the game speed, and the visuals.
 */
export class BattleScene extends Phaser.Scene {
  private sim!: RunSim;
  private readonly selection: BoardSelection = createSelection();
  private speedMult: GameSpeed = 1;
  private paused = false;
  private slowMo = false;
  private slowMoLeftMs = 0;

  private stepAccumulatorMs = 0;
  private boardDirty = false;
  private snapshotRevision = -1;
  private snapshotCooldownMs = 0;
  private ultAimRefreshMs = 0;

  /** Whether the pointer went down on the board and not on the HUD. */
  private isPressOnBoard = false;
  /** The last "now click a tile" message; it goes when its pick goes. */
  private promptMessage = '';
  private lastPointer: { x: number; y: number } | null = null;
  private readonly pointerWorld = new Phaser.Math.Vector2();

  private terrainRefs: TerrainRenderRefs = {};
  private portalVisuals!: PortalVisualState;
  private drawnTiles: unknown = null;
  private drawnPortals: unknown = null;
  private coreSprite?: Phaser.GameObjects.Image;
  private coreHpBarFill!: Phaser.GameObjects.Rectangle;
  private coreFlashMs = 0;

  private cameraController!: CameraController;
  private fx!: EffectsLayer;
  private sfx!: SfxPlayer;
  private presenter!: SimEventPresenter;
  private unitViews!: UnitViews;
  private enemyViews!: EnemyViews;
  private structureViews!: StructureViews;
  private hazardViews!: HazardViews;
  private projectileViews!: ProjectileViews;
  private bossTelegraphs!: BossTelegraphs;
  private pathPreview!: PathPreview;
  private highlights!: Highlights;
  private hoverReadout!: HoverReadout;

  constructor() {
    super({ key: 'BattleScene' });
  }

  create(): void {
    (window as unknown as { __battleScene?: BattleScene }).__battleScene = this;
    this.registry.set('battleScene', this);
    this.sfx = new SfxPlayer(this);

    this.sim = new RunSim({
      rng: createRunRng(),
      save: loadPlayerSave(),
      waves: hasE2eFlag() ? E2E_FAST_WAVES : undefined,
      onEvent: (event) => this.handleSimEvent(event),
    });

    this.terrainRefs = { terrainLayer: this.add.group() };
    this.syncTerrain();
    this.portalVisuals = {
      portalGraphics: renderGridAndMarkers(this),
      portalMarkers: [],
      portalBadges: [],
      portalTween: null,
    };
    this.coreHpBarFill = renderBastionCore(this);
    this.coreSprite = this.children.list.find(
      (obj): obj is Phaser.GameObjects.Image =>
        obj instanceof Phaser.GameObjects.Image &&
        obj.texture.key === 'tex:core',
    );

    this.fx = new EffectsLayer(this);
    this.unitViews = new UnitViews(this);
    this.enemyViews = new EnemyViews(this);
    this.structureViews = new StructureViews(this);
    this.hazardViews = new HazardViews(this);
    this.projectileViews = new ProjectileViews(this);
    this.bossTelegraphs = new BossTelegraphs(this);
    this.pathPreview = new PathPreview(this);
    this.highlights = new Highlights(this, (unit) =>
      this.unitViews.getPosition(unit),
    );
    this.hoverReadout = new HoverReadout((label) =>
      this.game.events.emit('hover-readout', label),
    );
    this.presenter = new SimEventPresenter(
      this.fx,
      this.sfx,
      this.unitViews,
      this.enemyViews,
      () => this.time.now,
    );

    this.cameraController = new CameraController(this, () =>
      this.isCameraInputAllowed(),
    );
    this.input.mouse?.disableContextMenu();
    this.input.on('pointermove', this.handlePointerMove, this);
    this.input.on('pointerdown', this.handlePointerDown, this);
    this.input.on('pointerup', this.handlePointerUp, this);
    this.input.on('pointerupoutside', this.handlePointerUpOutside, this);
    this.input.on('gameout', this.handlePointerLeave, this);

    this.load.maxParallelDownloads = BACKGROUND_DOWNLOADS;
    // Asks for the sprites of the first waves, so they are ahead in the queue.
    this.restartRun();
    this.loadInBackground();
  }

  /** Fetches the rest behind the menus. All of it can be missing for a while. */
  private loadInBackground(): void {
    // Music is by far the largest download, so everything else goes first.
    this.load.once('complete', () => this.sfx.loadBgm());
    loadVfx(this);
    this.sfx.loadSfx();
  }

  /** The live run, for tests that need to set up a situation. */
  public get state(): RunState {
    return this.sim.state;
  }

  private get phase(): GamePhase {
    return this.sim.state.phase;
  }

  // ---------------------------------------------------------------------------
  // Frame loop
  // ---------------------------------------------------------------------------

  update(time: number, delta: number): void {
    const frameMs = Math.min(delta, MAX_FRAME_MS);
    this.cameraController.update(frameMs);
    this.updateSlowMo(frameMs);
    const timeScale = this.syncTimeScale();

    const simDeltaMs = this.phase === 'COMBAT' ? frameMs * timeScale : 0;
    this.advanceSim(simDeltaMs);
    this.renderViews(time, frameMs, simDeltaMs);

    if (this.phase === 'PREP') this.pathPreview.update(frameMs);
    if (this.phase === 'PREP' || this.phase === 'COMBAT') {
      this.refreshHoverIfNeeded(frameMs);
    }
    if (this.boardDirty) this.refreshBoard();
    this.emitCombatSnapshot(frameMs);
  }

  /** Aiming an Ult stays slow; a mere selection only for a few seconds. */
  private updateSlowMo(frameMs: number): void {
    if (!this.slowMo || this.paused || this.selection.aimingUltUnitUid) return;
    this.slowMoLeftMs -= frameMs;
    if (this.slowMoLeftMs > 0) return;
    this.slowMo = false;
    this.emitSnapshot();
  }

  private syncTimeScale(): number {
    let scale = 1;
    if (this.phase === 'COMBAT') {
      scale = this.paused ? 0 : this.slowMo ? SLOW_MO_SCALE : this.speedMult;
    }
    this.anims.globalTimeScale = scale;
    this.tweens.timeScale = scale;
    return scale;
  }

  /** Runs whole simulation steps and carries the remainder to the next frame. */
  private advanceSim(simDeltaMs: number): void {
    if (simDeltaMs <= 0) return;
    this.stepAccumulatorMs += simDeltaMs;
    while (this.stepAccumulatorMs >= SIM_STEP_MS && this.phase === 'COMBAT') {
      this.stepAccumulatorMs -= SIM_STEP_MS;
      this.unitViews.beginStep();
      this.enemyViews.beginStep();
      this.sim.step(SIM_STEP_MS);
    }
    if (this.phase !== 'COMBAT') this.leaveCombat();
  }

  private renderViews(time: number, frameMs: number, simDeltaMs: number): void {
    const { state } = this.sim;
    // Combat is drawn part-way between the last two steps to stay smooth.
    const alpha =
      state.phase === 'COMBAT' ? this.stepAccumulatorMs / SIM_STEP_MS : 1;
    this.syncTerrain();
    this.syncPortals();
    this.structureViews.render(state.structures);
    this.hazardViews.render(state.hazards);
    this.unitViews.render(state.units, alpha, state.effects.ledger);
    this.enemyViews.render(state.enemies, alpha, simDeltaMs);
    this.projectileViews.render(state.projectiles, SIM_STEP_MS * (1 - alpha));
    this.bossTelegraphs.render(state, time);
    this.renderCore(time, frameMs);
    this.highlights.updateCasterRing(
      findUnit(state, this.selection.aimingUltUnitUid),
      time,
    );
  }

  private renderCore(time: number, frameMs: number): void {
    const { coreHp, coreMaxHp } = this.sim.state;
    const ratio = Phaser.Math.Clamp(coreHp / Math.max(1, coreMaxHp), 0, 1);
    const isCritical = coreHp > 0 && ratio <= 0.25;
    this.coreHpBarFill
      .setFillStyle(ratio > 0.5 ? 0x22d3ee : ratio > 0.25 ? 0xfacc15 : 0xef4444)
      .setAlpha(isCritical ? 0.55 + 0.45 * Math.sin(time * 0.01) : 1);
    this.coreHpBarFill.width = CORE_HP_BAR_WIDTH * ratio;

    if (this.coreFlashMs <= 0) return;
    this.coreFlashMs -= frameMs;
    if (this.coreFlashMs > 0) this.coreSprite?.setTint(0xff9999);
    else this.coreSprite?.clearTint();
  }

  private syncTerrain(): void {
    const { tiles } = this.sim.state;
    if (this.drawnTiles === tiles) return;
    this.drawnTiles = tiles;
    renderTerrain(this, tiles, this.terrainRefs);
  }

  private syncPortals(): void {
    const { state } = this.sim;
    if (this.drawnPortals === state.portals) return;
    this.drawnPortals = state.portals;
    const movements = (currentWaveDef(state)?.spawns ?? []).map(
      (group) => ENEMY_SPECIES[group.speciesId]?.movementType,
    );
    refreshPortalVisuals(
      this,
      state.portals,
      this.portalVisuals,
      getClosingPortal(state.wave, state.portals)?.id,
      {
        hasFly: movements.includes('fly'),
        hasBurrow: movements.includes('burrow'),
      },
    );
  }

  // ---------------------------------------------------------------------------
  // Simulation events and snapshots
  // ---------------------------------------------------------------------------

  private handleSimEvent(event: SimEvent): void {
    this.presenter.present(event);
    const { selection } = this;
    switch (event.type) {
      case 'enemy-introduced':
        this.game.events.emit('enemy-introduced', event.speciesId);
        break;
      case 'run-reset':
        this.game.events.emit('run-reset');
        break;
      case 'save-changed':
        persistPlayerSave(this.sim.save);
        break;
      case 'core-hit':
        this.coreFlashMs = CORE_FLASH_MS;
        break;
      case 'unit-fainted':
        if (
          selection.unitUid === event.unitUid ||
          selection.aimingUltUnitUid === event.unitUid
        ) {
          selection.unitUid = null;
          selection.aimingUltUnitUid = null;
          this.slowMo = false;
        }
        this.boardDirty = true;
        break;
      case 'barrel-exploded':
      case 'structure-destroyed':
      case 'structure-sold':
        this.boardDirty = true;
        break;
      default:
        break;
    }
  }

  private leaveCombat(): void {
    this.stepAccumulatorMs = 0;
    this.resetTimeControls();
    this.selection.unitUid = null;
    this.selection.aimingUltUnitUid = null;
    this.game.events.emit('context-inspect', null);
    this.refresh();
  }

  /** Redraws everything derived from the selection, then tells the HUD. */
  private refresh(): void {
    this.refreshBoard();
    this.dropStalePrompt();
    this.preloadUpcomingSprites();
    this.emitSnapshot();
  }

  /** Fetches what may come onto the board, before it does. */
  private preloadUpcomingSprites(): void {
    for (const id of getUpcomingSpriteIds(this.sim.state)) {
      ensureSpeciesSpritesLoaded(this, id);
    }
  }

  private refreshBoard(): void {
    const { sim, selection } = this;
    this.boardDirty = false;
    // Forget picks that no longer exist: sold, exploded or released.
    if (!findUnit(sim.state, selection.unitUid)) selection.unitUid = null;
    if (!findStructure(sim.state, selection.structureUid)) {
      selection.structureUid = null;
    }
    if (!findStructure(sim.state, selection.movingStructureUid)) {
      selection.movingStructureUid = null;
    }
    // A command may have changed what is under a resting pointer.
    const pointer = this.getPointerWorld();
    if (pointer) this.updateHover(pointer.x, pointer.y);
    this.pathPreview.refresh(sim.state, selection);
    this.refreshOverlays();
  }

  private refreshOverlays(): void {
    this.highlights.refresh(this.sim, this.selection);
    this.hoverReadout.refresh(this.sim, this.selection);
  }

  private emitSnapshot(): void {
    this.snapshotRevision = this.sim.state.revision;
    this.snapshotCooldownMs = COMBAT_SNAPSHOT_INTERVAL_MS;
    this.sfx.syncPhaseBgm(this.phase);
    this.game.events.emit('snapshot', this.getSnapshot());
  }

  /** In combat the HUD follows the simulation at 10 updates per second. */
  private emitCombatSnapshot(frameMs: number): void {
    if (this.phase !== 'COMBAT') return;
    this.snapshotCooldownMs -= frameMs;
    if (
      this.snapshotCooldownMs <= 0 &&
      this.snapshotRevision !== this.sim.state.revision
    ) {
      this.emitSnapshot();
    }
  }

  /** Tells the player what to click next, for as long as the pick lasts. */
  private prompt(message: string): void {
    this.promptMessage = message;
    this.say(message);
  }

  private dropStalePrompt(): void {
    const { unitUid, movingStructureUid, aimingUltUnitUid } = this.selection;
    if (!this.promptMessage || unitUid || movingStructureUid) return;
    if (aimingUltUnitUid) return;
    if (this.sim.state.statusMessage === this.promptMessage) {
      setStatus(this.sim, '');
    }
    this.promptMessage = '';
  }

  private say(message: string): void {
    setStatus(this.sim, message);
    this.emitSnapshot();
  }

  public getSnapshot(): GameSnapshot {
    const { selection } = this;
    return {
      ...this.sim.snapshot(),
      speedMult: this.speedMult,
      paused: this.paused,
      slowMo: this.slowMo && this.phase === 'COMBAT',
      muted: this.sfx.isMuted(),
      screenShakeEnabled: this.fx.shakeEnabled,
      selectedTool: selection.tool,
      selectedUnitUid: selection.unitUid,
      selectedStructureUid: selection.structureUid,
      movingStructureUid: selection.movingStructureUid,
      aimingUltUnitUid: selection.aimingUltUnitUid,
    };
  }

  // ---------------------------------------------------------------------------
  // HUD actions: selection and time controls
  // ---------------------------------------------------------------------------

  public selectTool(tool: StructureKind | null): void {
    if (this.phase !== 'PREP' && tool !== null) {
      this.say('Structures can only be built, moved, or sold during Prep.');
      return;
    }
    const { selection } = this;
    const nextTool = selection.tool === tool ? null : tool;
    if (nextTool) clearPicks(selection);
    selection.tool = nextTool;
    selection.movingStructureUid = null;
    selection.aimingUltUnitUid = null;
    this.refresh();
  }

  public cancelAction(): void {
    clearPicks(this.selection);
    this.slowMo = false;
    this.syncTimeScale();
    this.refresh();
  }

  public selectUnit(uid: string | null): void {
    if (this.phase !== 'PREP' && this.phase !== 'COMBAT') return;
    const { selection } = this;
    const unit = findUnit(this.sim.state, uid);
    if (uid !== null && !unit) return;
    const isInCombat = this.phase === 'COMBAT';
    if (unit && isInCombat && unit.data.fainted) {
      this.say(`${speciesName(unit.data.speciesId)} is fainted.`);
      return;
    }
    const { tool } = selection;
    clearPicks(selection);
    if (unit) selection.unitUid = unit.data.uid;
    else selection.tool = tool;
    this.slowMo = isInCombat && unit !== undefined;
    this.slowMoLeftMs = SELECT_SLOW_MO_MS;
    this.refresh();
  }

  public togglePause(): void {
    if (this.phase !== 'COMBAT') return;
    this.paused = !this.paused;
    this.sfx.play('ui_click', 0);
    this.say(this.paused ? 'Combat paused.' : 'Combat resumed.');
  }

  /** During slow motion this only goes back to the chosen speed. */
  public toggleSpeed(): void {
    if (this.slowMo) this.slowMo = false;
    else this.speedMult = NEXT_SPEED[this.speedMult];
    this.sfx.play('ui_click', 0);
    this.emitSnapshot();
  }

  public toggleMute(): void {
    this.sfx.toggleMute();
    this.emitSnapshot();
  }

  public toggleScreenShake(): void {
    this.fx.shakeEnabled = !this.fx.shakeEnabled;
    this.emitSnapshot();
  }

  public playUiSfx(
    key: Extract<SfxKey, 'ui_click' | 'ui_confirm' | 'ui_select' | 'coin'>,
  ): void {
    this.sfx.play(key, 40);
  }

  private resetTimeControls(): void {
    this.paused = false;
    this.slowMo = false;
  }

  // ---------------------------------------------------------------------------
  // HUD actions: menus and draft
  // ---------------------------------------------------------------------------

  /** Runs a simulation command, then refreshes the board and the HUD. */
  private run(didApply: boolean, sfxKey?: SfxKey): boolean {
    if (didApply && sfxKey) this.sfx.play(sfxKey, 0);
    this.refresh();
    return didApply;
  }

  public startPlayFromHome(): void {
    this.run(this.sim.openDifficultySelect());
  }

  public selectDifficultyAndDraft(difficulty: RunDifficulty): void {
    this.run(this.sim.selectDifficulty(difficulty));
  }

  public backToDifficultySelect(): void {
    this.run(this.sim.backToDifficultySelect());
  }

  public returnToHome(): void {
    this.restartRun();
  }

  /** Ends the run as a defeat, with its rewards. */
  public abandonRun(): void {
    if (this.sim.abandonRun()) this.leaveCombat();
  }

  public toggleDraftSpecies(speciesId: string): void {
    this.run(this.sim.toggleDraft(speciesId));
  }

  public clearDraft(): void {
    this.run(this.sim.clearDraft());
  }

  public confirmDraft(): void {
    this.run(this.sim.confirmDraft());
  }

  public restartRun(): void {
    this.fx.clear();
    clearPicks(this.selection);
    clearHover(this.selection);
    this.resetTimeControls();
    this.speedMult = 1;
    this.stepAccumulatorMs = 0;
    this.coreFlashMs = 0;
    this.coreSprite?.clearTint();
    this.game.events.emit('context-inspect', null);
    this.sim.restart(loadPlayerSave());
    this.refresh();
  }

  // ---------------------------------------------------------------------------
  // HUD actions: collection
  // ---------------------------------------------------------------------------

  public unlockSpeciesWithShards(speciesId: string): boolean {
    const { save } = this.sim;
    if (!unlockWithShards(save, speciesId)) return false;
    this.saveCollection(`Unlocked ${speciesName(speciesId)}!`);
    return true;
  }

  public upgradeSpeciesPotential(speciesId: string): boolean {
    const { save } = this.sim;
    if (!upgradePotential(save, speciesId)) return false;
    const rank = save.pokemon[speciesId]?.mastery ?? 0;
    this.saveCollection(
      `${speciesName(speciesId)} reached Potential ★${rank}!`,
    );
    return true;
  }

  public hatchEgg(tier: EggTier): EggHatchResult | null {
    const result = hatchEggFromSave(this.sim.save, tier, this.sim.rng);
    if (!result) return null;
    const detail = result.wasNewUnlock
      ? 'NEW!'
      : result.universalShardsAwarded > 0
        ? `+${result.universalShardsAwarded} Universal Shards`
        : `+${result.shardsAwarded} Shards`;
    this.saveCollection(`Hatched ${speciesName(result.speciesId)} (${detail})`);
    return result;
  }

  private saveCollection(message: string): void {
    persistPlayerSave(this.sim.save);
    this.sfx.play('ui_click', 0);
    this.say(message);
  }

  // ---------------------------------------------------------------------------
  // HUD actions: PREP
  // ---------------------------------------------------------------------------

  public startWave(): void {
    if (!this.sim.startWave()) return;
    clearPicks(this.selection);
    this.resetTimeControls();
    this.stepAccumulatorMs = 0;
    this.refresh();
  }

  public sellStructureByUid(uid: string): void {
    this.run(this.sim.sellStructure(uid));
  }

  public repairStructure(uid: string): void {
    this.run(this.sim.repairStructure(uid));
  }

  public repairAllStructures(): void {
    this.run(this.sim.repairAllStructures());
  }

  public healUnit(uid: string): void {
    this.run(this.sim.healUnit(uid));
  }

  public reviveUnit(uid: string): void {
    this.run(this.sim.reviveUnit(uid));
  }

  public specializeUnit(uid: string, branchId: string): void {
    this.run(this.sim.specializeUnit(uid, branchId));
  }

  public deployReserve(reserveUid: string): void {
    const uid = this.sim.deployReserve(reserveUid);
    if (uid) {
      clearPicks(this.selection);
      this.selection.unitUid = uid;
    }
    this.refresh();
  }

  public swapReserve(activeUid: string, reserveUid: string): void {
    this.run(this.sim.swapReserve(activeUid, reserveUid));
  }

  public releaseUnit(uid: string): void {
    this.run(this.sim.releaseUnit(uid), 'ui_click');
  }

  public releaseReserve(reserveUid: string): void {
    this.run(this.sim.releaseReserve(reserveUid), 'ui_click');
  }

  public buyHeldItem(itemId: string): void {
    this.run(this.sim.buyHeldItem(itemId));
  }

  public buyRareCandy(unitUid: string, targetSpeciesId: string): void {
    this.run(this.sim.buyRareCandy(unitUid, targetSpeciesId));
  }

  public rerollShop(): void {
    this.run(this.sim.rerollShop(), 'ui_click');
  }

  public equipHeldItem(unitUid: string, itemId: string): void {
    this.run(this.sim.equipItem(unitUid, itemId));
  }

  public unequipHeldItem(unitUid: string, index: number): void {
    this.run(this.sim.unequipItem(unitUid, index));
  }

  public rerollRewards(): void {
    this.run(this.sim.rerollRewards(), 'ui_click');
  }

  public pickReward(rewardId: string): void {
    this.run(this.sim.pickReward(rewardId));
  }

  // ---------------------------------------------------------------------------
  // HUD actions: combat
  // ---------------------------------------------------------------------------

  public toggleAutoUlt(uid: string): void {
    this.run(this.sim.toggleAutoUlt(uid));
  }

  public cycleUnitTargetPriority(uid: string, delta: 1 | -1 = 1): void {
    const unit = findUnit(this.sim.state, uid);
    if (!unit) return;
    const count = TARGET_PRIORITIES.length;
    const current = TARGET_PRIORITIES.indexOf(
      unit.data.targetPriority ?? 'first',
    );
    const next = TARGET_PRIORITIES[(current + delta + count) % count];
    this.run(this.sim.setTargetPriority(uid, next), 'ui_click');
  }

  public triggerUlt(uid: string): void {
    const unit = findUnit(this.sim.state, uid);
    if (!unit) return;
    const blocker = getUltBlocker(this.sim, unit);
    if (blocker) {
      this.say(blocker);
      return;
    }
    clearPicks(this.selection);
    this.selection.aimingUltUnitUid = uid;
    this.slowMo = true;
    this.refreshBoard();
    this.prompt(
      `Click a tile to cast ${POKEMON_SPECIES[unit.data.speciesId].ultName} (Right-click to cancel).`,
    );
  }

  public detonateBarrel(uid: string): void {
    this.run(this.sim.detonateBarrel(uid));
  }

  // ---------------------------------------------------------------------------
  // Pointer input
  // ---------------------------------------------------------------------------

  private isCameraInputAllowed(): boolean {
    if (this.phase !== 'PREP' && this.phase !== 'COMBAT') return false;
    const active = document.activeElement;
    return !(
      active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement ||
      document.querySelector('#modal-root > *')
    );
  }

  private getTileScreenPosition(
    gx: number,
    gy: number,
  ): { screenX: number; screenY: number } {
    const cam = this.cameras.main;
    const rect = this.game.canvas.getBoundingClientRect();
    const scaleX = rect.width / Math.max(1, cam.width);
    const scaleY = rect.height / Math.max(1, cam.height);
    return {
      screenX:
        rect.left + (tileCenterX(gx) - cam.worldView.x) * cam.zoom * scaleX,
      screenY:
        rect.top + (tileCenterY(gy) - cam.worldView.y) * cam.zoom * scaleY,
    };
  }

  private inspect(
    target: Pick<ContextInspectTarget, 'kind' | 'uid'> & GridPoint,
  ): void {
    this.game.events.emit('context-inspect', {
      kind: target.kind,
      uid: target.uid,
      ...this.getTileScreenPosition(target.gx, target.gy),
    });
  }

  /** Where the pointer rests on the board, or null while it is elsewhere. */
  private getPointerWorld(): Phaser.Math.Vector2 | null {
    if (!this.lastPointer) return null;
    const { x, y } = this.lastPointer;
    return this.cameras.main.getWorldPoint(x, y, this.pointerWorld);
  }

  /** Updates the hover from a world position. Returns whether it changed. */
  private updateHover(x: number, y: number): boolean {
    const { selection } = this;
    const { state } = this.sim;
    const before = hoverKey(selection);
    if (isInWorld(x, y)) {
      const tile = worldToGrid(x, y);
      const living = state.enemies.filter((e) => e.hp > 0);
      const enemy =
        living.find((e) => Math.hypot(e.x - x, e.y - y) <= TILE_SIZE / 2) ??
        living.find((e) => e.gx === tile.gx && e.gy === tile.gy);
      const { gx, gy } = tile;
      selection.hoverTile = tile;
      selection.hoveredUnitUid = getUnitAt(state, gx, gy)?.data.uid ?? null;
      selection.hoveredStructureUid =
        getStructureAt(state, gx, gy)?.data.uid ?? null;
      selection.hoveredEnemyUid = enemy?.uid ?? null;
    } else {
      clearHover(selection);
    }
    return hoverKey(selection) !== before;
  }

  private applyHover(x: number, y: number): void {
    if (!this.updateHover(x, y)) return;
    // The route preview only follows the pointer while it carries a wall.
    const hasHoverWall = getHoverWall(this.sim.state, this.selection) !== null;
    if (hasHoverWall || this.pathPreview.hasHoverWall) {
      this.pathPreview.refresh(this.sim.state, this.selection);
    }
    this.ultAimRefreshMs = 0;
    this.refreshOverlays();
  }

  /** Things move under a resting pointer: the camera, and enemies in combat. */
  private refreshHoverIfNeeded(frameMs: number): void {
    const { selection } = this;
    const isCameraMoved = this.cameraController.consumeMoved();
    if (selection.aimingUltUnitUid) {
      this.ultAimRefreshMs += frameMs;
      if (this.ultAimRefreshMs >= ULT_AIM_REFRESH_MS) {
        this.ultAimRefreshMs = 0;
        this.highlights.refresh(this.sim, selection);
      }
    }
    if (!isCameraMoved && this.phase !== 'COMBAT') return;
    const world = this.getPointerWorld();
    if (!world) return;
    this.applyHover(world.x, world.y);
    this.hoverReadout.refresh(this.sim, selection);
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.cameraController.drag(pointer)) return;
    this.lastPointer = { x: pointer.x, y: pointer.y };
    this.applyHover(pointer.worldX, pointer.worldY);
  }

  /** The pointer moved onto the HUD or out of the window. */
  private handlePointerLeave(): void {
    this.lastPointer = null;
    clearHover(this.selection);
    this.refreshBoard();
  }

  private handlePointerUpOutside(): void {
    this.isPressOnBoard = false;
    this.cameraController.endDrag();
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    this.isPressOnBoard = true;
    if (pointer.rightButtonDown()) this.handleRightClick(pointer);
    else this.cameraController.beginDrag(pointer);
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    const wasDragging = this.cameraController.endDrag();
    const isClick = this.isPressOnBoard && !wasDragging;
    this.isPressOnBoard = false;
    if (!isClick || pointer.rightButtonReleased()) return;
    if (!isInWorld(pointer.worldX, pointer.worldY)) return;
    if (this.phase !== 'PREP' && this.phase !== 'COMBAT') return;

    this.game.events.emit('context-inspect', null);
    const tile = worldToGrid(pointer.worldX, pointer.worldY);
    if (this.selection.aimingUltUnitUid) {
      this.castAimedUlt(tile);
    } else if (this.phase === 'PREP') {
      const event = pointer.event as MouseEvent | undefined;
      this.handlePrepClick(tile, Boolean(event?.shiftKey));
    } else {
      this.handleCombatClick(tile);
    }
  }

  /** Inspects whatever is on the tile, or cancels the current action. */
  private handleRightClick(pointer: Phaser.Input.Pointer): void {
    const { selection } = this;
    const { state } = this.sim;
    const isOnBoard =
      (this.phase === 'PREP' || this.phase === 'COMBAT') &&
      isInWorld(pointer.worldX, pointer.worldY);
    if (isOnBoard && !selection.aimingUltUnitUid) {
      const { gx, gy } = worldToGrid(pointer.worldX, pointer.worldY);
      const structure = getStructureAt(state, gx, gy);
      if (structure) {
        const { uid } = structure.data;
        clearPicks(selection);
        selection.structureUid = uid;
        this.refresh();
        this.inspect({ kind: 'structure', uid, gx, gy });
        return;
      }
      const unit = getUnitAt(state, gx, gy);
      if (unit) {
        const { uid } = unit.data;
        this.selectUnit(uid);
        this.inspect({ kind: 'unit', uid, gx, gy });
        return;
      }
    }
    this.cancelAction();
    this.game.events.emit('context-inspect', null);
  }

  private handlePrepClick({ gx, gy }: GridPoint, isShiftHeld: boolean): void {
    const { sim, selection } = this;
    const unit = getUnitAt(sim.state, gx, gy);
    const structure = getStructureAt(sim.state, gx, gy);

    if (selection.tool) {
      if (unit && !isShiftHeld) this.selectUnit(unit.data.uid);
      else this.run(sim.placeStructure(selection.tool, gx, gy));
      return;
    }

    if (unit) {
      if (selection.unitUid === unit.data.uid) {
        this.selectUnit(null);
        return;
      }
      this.selectUnit(unit.data.uid);
      this.prompt(
        `Selected ${speciesName(unit.data.speciesId)}. Click an empty tile to move (0 AP in Prep).`,
      );
      return;
    }

    const { movingStructureUid, unitUid } = selection;
    if (movingStructureUid) {
      if (structure?.data.uid === movingStructureUid) {
        selection.movingStructureUid = null;
        this.refreshBoard();
        this.say(`Selected ${STRUCTURE_SPECS[structure.data.kind].name}.`);
      } else if (structure) {
        this.pickUpStructure(structure);
      } else if (this.run(sim.moveStructure(movingStructureUid, gx, gy))) {
        selection.movingStructureUid = null;
        selection.structureUid = movingStructureUid;
        this.refresh();
      }
      return;
    }

    if (unitUid && sim.moveUnitInPrep(unitUid, gx, gy)) {
      this.refresh();
      return;
    }
    if (structure) {
      this.pickUpStructure(structure);
      return;
    }
    clearPicks(selection);
    this.refresh();
  }

  private pickUpStructure({ data }: SimStructure): void {
    clearPicks(this.selection);
    this.selection.movingStructureUid = data.uid;
    this.selection.structureUid = data.uid;
    this.refreshBoard();
    this.prompt(
      `Moving ${STRUCTURE_SPECS[data.kind].name}. Click an empty tile (Esc / Right-Click to cancel).`,
    );
  }

  private handleCombatClick({ gx, gy }: GridPoint): void {
    const { sim, selection } = this;
    const { state } = sim;
    const clicked = getUnitAt(state, gx, gy);
    if (clicked && !clicked.data.fainted) {
      const { uid } = clicked.data;
      this.selectUnit(selection.unitUid === uid ? null : uid);
      return;
    }

    const unit = findUnit(state, selection.unitUid);
    if (unit) {
      if (!isValidUnitTile(state, gx, gy, unit.data.speciesId)) {
        this.selectUnit(null);
      } else if (sim.orderMove(unit.data.uid, gx, gy)) {
        this.selectUnit(null);
      } else {
        this.emitSnapshot();
      }
      return;
    }

    selection.structureUid = getStructureAt(state, gx, gy)?.data.uid ?? null;
    this.refresh();
  }

  private castAimedUlt({ gx, gy }: GridPoint): void {
    const { sim, selection } = this;
    const unit = findUnit(sim.state, selection.aimingUltUnitUid);
    const canCast = unit && !getUltBlocker(sim, unit);
    // A missed target keeps the aim up; the status line says why.
    if (canCast && !sim.castUlt(unit.data.uid, gx, gy)) {
      this.emitSnapshot();
      return;
    }
    selection.aimingUltUnitUid = null;
    this.slowMo = false;
    this.refresh();
  }
}

function isInWorld(x: number, y: number): boolean {
  return x >= 0 && x < WORLD_WIDTH && y >= 0 && y < WORLD_HEIGHT;
}

function hoverKey(selection: BoardSelection): string {
  const { hoverTile, hoveredUnitUid, hoveredEnemyUid, hoveredStructureUid } =
    selection;
  return `${hoverTile?.gx},${hoverTile?.gy}|${hoveredUnitUid}|${hoveredEnemyUid}|${hoveredStructureUid}`;
}
