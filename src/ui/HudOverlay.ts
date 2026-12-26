import type Phaser from 'phaser';
import { ACTIVE_SPECIES_IDS } from '../data/roster';
import { RUN_DIFFICULTY_BY_ID } from '../data/waves';
import type { BattleScene } from '../scenes/BattleScene';
import type {
  ContextInspectTarget,
  EggHatchResult,
  EggTier,
  GameSnapshot,
  RunDifficulty,
  StructureKind,
} from '../types';
import { BoardCamera, type BoardInsets } from './boardCamera';
import { patchHtml } from './domPatch';
import { suggestTeam } from './draftPlan';
import { renderBottomBarHtml } from './hudBottomBar';
import {
  isMenuPhase,
  renderModalView,
  type ModalState,
  type OverlayId,
} from './hudModals';
import { HudNotices } from './hudNotices';
import {
  renderStructurePopoverHtml,
  renderUnitPopoverHtml,
} from './hudPopover';
import {
  renderSidePanelHtml,
  type DrawerId,
  type SidePanelState,
} from './hudSidePanel';
import { HudTooltip } from './hudTooltip';
import { formatTimerMs, renderTopBarHtml } from './hudTopBar';
import {
  askAbandonRun,
  askReleaseReserve,
  askReleaseUnit,
} from './modals/confirm';
import { GUIDE_TABS, type GuideTab } from './modals/guide';
import type { PokedexFilter } from './modals/pokedex';
import { addToTally } from './runTally';

type ActionHandler = (id: string, el: HTMLElement, scene: BattleScene) => void;

const COMPACT_QUERY = '(max-width: 900px), (max-height: 520px)';
const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

const COIN_ACTIONS = new Set([
  'buy-item',
  'buy-rare-candy',
  'heal-unit',
  'revive-unit',
  'reroll-shop',
]);
const CONFIRM_ACTIONS = new Set([
  'confirm-draft',
  'pick-reward',
  'specialize-unit',
  'unlock-species',
  'upgrade-potential',
  'hatch-egg',
  'hatch-another',
  'home-play',
  'retry-run',
]);
const LOOK_AROUND_MS = 1200;

/** The scene plays its own sound for these, or none fits. */
const SILENT_ACTIONS = new Set([
  'toggle-speed',
  'toggle-mute',
  'start-wave',
  'target-prev',
  'target-next',
]);

function isDifficulty(id: string): id is RunDifficulty {
  return Object.prototype.hasOwnProperty.call(RUN_DIFFICULTY_BY_ID, id);
}

export class HudOverlay {
  private readonly app = document.getElementById('app')!;
  private readonly topBar = document.getElementById('top-bar')!;
  private readonly sidePanel = document.getElementById('side-panel')!;
  private readonly bottomBar = document.getElementById('bottom-bar')!;
  private readonly popover = document.getElementById('map-popover')!;
  private readonly modalRoot = document.getElementById('modal-root')!;
  private readonly hoverReadout = document.getElementById('hover-readout')!;
  private readonly notices: HudNotices;
  private readonly tooltip: HudTooltip;
  private readonly camera: BoardCamera;
  private readonly compact = window.matchMedia(COMPACT_QUERY);

  private snap: GameSnapshot | null = null;
  private popoverTarget: ContextInspectTarget | null = null;
  private menuOpen = false;
  /** Whether something of ours covers the board. */
  private isCovered = false;
  /** Whether it was us who paused the fight, so we may resume it. */
  private pausedByHud = false;
  /** Whether the player moves the focus by keyboard right now. */
  private isTabbing = false;
  /** True while several scene calls run back to back. */
  private suspended = false;

  private readonly side: SidePanelState = {
    combatStatTab: 'dealt',
    prepTab: 'build',
    drawer: null,
    equipItemId: null,
  };
  private readonly modal: ModalState = {
    overlay: null,
    guideTab: 'basics',
    showHatchRates: false,
    confirm: null,
    hatchResult: null,
    hatchSeq: 0,
    pokedexFilter: 'all',
    pokedexClass: 'All',
    inspectedPokedexId: null,
    selectedDifficultyPreview: 'normal',
    inspectedDraftId: null,
    showLocked: false,
    expandedUnitUid: null,
    runTally: new Map(),
  };

  private modalKind = '';
  /** The control last used in each view, to put the focus back on return. */
  private readonly focusByView = new Map<string, string>();
  private lastControl = '';

  constructor(private readonly game: Phaser.Game) {
    this.notices = new HudNotices(document.getElementById('hud-notices')!);
    this.tooltip = new HudTooltip(() => this.getTipSnapshot());
    this.camera = new BoardCamera(game, () => this.getBoardInsets());

    game.events.on('snapshot', this.onSnapshot);
    game.events.on('inspect-unit', this.onInspectUnit);
    game.events.on('context-inspect', this.onContextInspect);
    game.events.on('enemy-introduced', this.onEnemyIntroduced);
    game.events.on('run-reset', this.onRunReset);
    game.events.on('hover-readout', this.onHoverReadout);

    document.addEventListener('click', this.onClick);
    document.addEventListener('change', this.onChange);
    document.addEventListener('pointerover', this.onPointerOver);
    document.addEventListener('pointerdown', this.onPointerDown);
    document.addEventListener('contextmenu', this.onContextMenu);
    this.bottomBar.addEventListener('dblclick', this.onRosterDblClick);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('beforeunload', this.onBeforeUnload);
  }

  public destroy(): void {
    this.game.events.off('snapshot', this.onSnapshot);
    this.game.events.off('inspect-unit', this.onInspectUnit);
    this.game.events.off('context-inspect', this.onContextInspect);
    this.game.events.off('enemy-introduced', this.onEnemyIntroduced);
    this.game.events.off('run-reset', this.onRunReset);
    this.game.events.off('hover-readout', this.onHoverReadout);
    document.removeEventListener('click', this.onClick);
    document.removeEventListener('change', this.onChange);
    document.removeEventListener('pointerover', this.onPointerOver);
    document.removeEventListener('pointerdown', this.onPointerDown);
    document.removeEventListener('contextmenu', this.onContextMenu);
    this.bottomBar.removeEventListener('dblclick', this.onRosterDblClick);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
    this.notices.destroy();
    this.tooltip.destroy();
    this.camera.destroy();
  }

  private scene(): BattleScene | undefined {
    return this.game.scene.getScene('BattleScene') as BattleScene | undefined;
  }

  // --- Scene events ---------------------------------------------------------

  private readonly onSnapshot = (snap: GameSnapshot): void => {
    if (!this.suspended) this.render(snap);
  };

  private readonly onInspectUnit = (uid: string): void => {
    if (uid) this.expandUnit(uid);
  };

  private readonly onContextInspect = (
    target: ContextInspectTarget | null,
  ): void => {
    this.popoverTarget = target;
    this.renderPopover();
  };

  private readonly onEnemyIntroduced = (speciesId: string): void => {
    this.notices.introduceEnemy(speciesId);
  };

  private readonly onRunReset = (): void => {
    this.notices.reset();
    this.modal.runTally = new Map();
    this.modal.expandedUnitUid = null;
    this.modal.confirm = null;
    this.popoverTarget = null;
    this.isCovered = false;
    this.pausedByHud = false;
    this.focusByView.clear();
  };

  private readonly onHoverReadout = (label: string): void => {
    this.hoverReadout.textContent = label;
    this.hoverReadout.hidden = label === '';
  };

  /** A reload loses the run, because only the collection is saved. */
  private readonly onBeforeUnload = (ev: BeforeUnloadEvent): void => {
    const phase = this.snap?.phase;
    if (phase === 'PREP' || phase === 'COMBAT' || phase === 'REWARD') {
      ev.preventDefault();
    }
  };

  // --- Actions --------------------------------------------------------------

  private readonly actions: Record<string, ActionHandler> = {
    // Menus and dialogs
    'home-play': () => this.openDifficulty(),
    'preview-difficulty': (id) => {
      if (isDifficulty(id)) this.modal.selectedDifficultyPreview = id;
    },
    'confirm-difficulty': (id, _el, scene) => {
      if (isDifficulty(id)) scene.selectDifficultyAndDraft(id);
    },
    'back-difficulty-select': (_id, _el, scene) =>
      scene.backToDifficultySelect(),
    'back-home': (_id, _el, scene) => scene.returnToHome(),
    'ask-abandon': () => {
      this.menuOpen = false;
      this.modal.confirm = askAbandonRun(this.snap?.wave ?? 1);
    },
    'confirm-yes': (_id, _el, scene) => {
      const { confirm } = this.modal;
      this.modal.confirm = null;
      confirm?.run(scene);
    },
    'restart-run': (_id, _el, scene) => scene.restartRun(),
    'retry-run': () => this.startOver(true),
    'new-draft': () => this.startOver(false),
    'toggle-credits': () => this.openOverlay('credits'),
    'open-pokedex': () => this.openOverlay('pokedex'),
    'open-eggs': () => {
      this.modal.showHatchRates = false;
      this.openOverlay('eggs');
    },
    'open-guide': () => this.openOverlay('guide'),
    'close-overlay': () => this.closeTopLayer(),
    'guide-tab': (id) => {
      if (id in GUIDE_TABS) this.modal.guideTab = id as GuideTab;
    },
    'pokedex-filter': (id) => {
      this.modal.pokedexFilter = id as PokedexFilter;
    },
    'inspect-pokedex': (id) => {
      this.modal.inspectedPokedexId = id;
    },
    'unlock-species': (id, _el, scene) => scene.unlockSpeciesWithShards(id),
    'upgrade-potential': (id, _el, scene) => scene.upgradeSpeciesPotential(id),
    'toggle-hatch-rates': () => {
      this.modal.showHatchRates = !this.modal.showHatchRates;
    },
    'hatch-egg': (id, _el, scene) =>
      this.showHatch(scene.hatchEgg(id as EggTier)),
    'hatch-another': (_id, _el, scene) => {
      const tier = this.modal.hatchResult?.eggTier;
      if (tier) this.showHatch(scene.hatchEgg(tier));
    },

    // Draft
    'toggle-draft-card': (id, _el, scene) => {
      this.modal.inspectedDraftId = id;
      scene.toggleDraftSpecies(id);
    },
    'toggle-locked': () => {
      this.modal.showLocked = !this.modal.showLocked;
    },
    'random-team': (_id, _el, scene) => this.draftRandomTeam(scene),
    'clear-draft': (_id, _el, scene) => scene.clearDraft(),
    'confirm-draft': (_id, _el, scene) => scene.confirmDraft(),

    // Run controls
    'toggle-pause': () => this.togglePause(),
    'toggle-speed': (_id, _el, scene) => scene.toggleSpeed(),
    'toggle-mute': (_id, _el, scene) => scene.toggleMute(),
    'toggle-shake': (_id, _el, scene) => scene.toggleScreenShake(),
    'toggle-menu': () => {
      this.menuOpen = !this.menuOpen;
    },
    'start-wave': (_id, _el, scene) => scene.startWave(),
    'pick-reward': (id, _el, scene) => scene.pickReward(id),
    'reroll-rewards': (_id, _el, scene) => scene.rerollRewards(),
    'cancel-action': (_id, _el, scene) => scene.cancelAction(),
    'switch-stat-tab': (id) => {
      this.side.combatStatTab =
        id === 'taken' || id === 'healed' ? id : 'dealt';
    },
    'prep-tab': (id) => {
      this.side.prepTab = id === 'shop' ? 'shop' : 'build';
    },
    'toggle-drawer': (id) => this.toggleDrawer(id as DrawerId),

    // Structures
    'select-tool': (id, _el, scene) => {
      const same = this.snap?.selectedTool === id;
      this.side.drawer = null;
      scene.selectTool(same ? null : (id as StructureKind));
    },
    'repair-struct': (id, _el, scene) => scene.repairStructure(id),
    'repair-all': (_id, _el, scene) => scene.repairAllStructures(),
    'detonate-barrel': (id, _el, scene) => {
      scene.detonateBarrel(id);
      this.closePopover();
    },
    'sell-struct-uid': (id, _el, scene) => {
      scene.sellStructureByUid(id);
      this.closePopover();
    },
    'close-popover': () => this.closePopover(),

    // Units
    'select-unit': (id, _el, scene) =>
      scene.selectUnit(this.snap?.selectedUnitUid === id ? null : id),
    'expand-unit': (id) => this.expandUnit(id),
    'close-expanded-unit': () => {
      this.modal.expandedUnitUid = null;
    },
    'cast-ult': (id, _el, scene) => scene.triggerUlt(id),
    'heal-unit': (id, _el, scene) => scene.healUnit(id),
    'revive-unit': (id, _el, scene) => scene.reviveUnit(id),
    'target-prev': (id, _el, scene) => scene.cycleUnitTargetPriority(id, -1),
    'target-next': (id, _el, scene) => scene.cycleUnitTargetPriority(id, 1),
    'specialize-unit': (id, el, scene) => {
      if (el.dataset.unit) scene.specializeUnit(el.dataset.unit, id);
    },
    'deploy-reserve': (id, _el, scene) => scene.deployReserve(id),
    'swap-reserve': (id, _el, scene) => {
      const uid = this.snap?.selectedUnitUid;
      if (uid) scene.swapReserve(uid, id);
    },
    'release-reserve': (id) => {
      if (this.snap) this.modal.confirm = askReleaseReserve(this.snap, id);
    },
    'release-unit': (id) => {
      if (this.snap) this.modal.confirm = askReleaseUnit(this.snap, id);
    },

    // Shop and items
    'buy-item': (id, _el, scene) => {
      const owned = (): number =>
        this.scene()
          ?.getSnapshot()
          .heldItemInventory.filter((i) => i === id).length ?? 0;
      const before = owned();
      scene.buyHeldItem(id);
      if (owned() <= before) return;
      this.side.equipItemId = id;
      this.rerender();
      this.sidePanel
        .querySelector('.give-row')
        ?.scrollIntoView({ block: 'nearest' });
    },
    'buy-rare-candy': (id, el, scene) => {
      if (el.dataset.unit) scene.buyRareCandy(el.dataset.unit, id);
    },
    'reroll-shop': (_id, _el, scene) => scene.rerollShop(),
    'pick-bag-item': (id) => {
      this.side.equipItemId = this.side.equipItemId === id ? null : id;
    },
    'equip-item': (id, el, scene) => {
      const uid = el.dataset.unit ?? this.snap?.selectedUnitUid;
      if (!uid) return;
      scene.equipHeldItem(uid, id);
      this.side.equipItemId = null;
    },
    'unequip-item': (id, el, scene) => {
      const uid = el.dataset.unit ?? this.snap?.selectedUnitUid;
      if (uid) scene.unequipHeldItem(uid, Number(id));
    },
  };

  private readonly onClick = (ev: MouseEvent): void => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const el = target.closest<HTMLElement>('[data-action]');
    if (!el) {
      // The second half of a double-click must not close what the first opened.
      if (ev.detail < 2) this.onPlainClick(target);
      return;
    }
    // Checkboxes and selects report through `change`.
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
      return;
    }
    const action = el.dataset.action ?? '';
    const handler = this.actions[action];
    const scene = this.scene();
    if (!handler || !scene) return;
    if (!SILENT_ACTIONS.has(action)) {
      scene.playUiSfx(
        COIN_ACTIONS.has(action)
          ? 'coin'
          : CONFIRM_ACTIONS.has(action)
            ? 'ui_confirm'
            : 'ui_click',
      );
    }
    this.lastControl = getControlSelector(el);
    handler(el.dataset.id ?? '', el, scene);
    this.rerender();
  };

  private onPlainClick(target: HTMLElement): void {
    if (target.classList.contains('home-bg-hit')) {
      this.scene()?.playUiSfx('ui_confirm');
      this.openDifficulty();
    } else if (
      target === this.modalRoot ||
      target.classList.contains('menu-backdrop')
    ) {
      this.closeTopLayer();
      this.rerender();
    } else if (this.menuOpen) {
      this.menuOpen = false;
      this.rerender();
    }
  }

  private readonly onChange = (ev: Event): void => {
    const el = ev.target;
    if (el instanceof HTMLInputElement) {
      if (el.dataset.action === 'toggle-auto-ult' && el.dataset.id) {
        this.scene()?.toggleAutoUlt(el.dataset.id);
      }
    } else if (el instanceof HTMLSelectElement) {
      if (el.dataset.action === 'pokedex-class') {
        this.modal.pokedexClass = el.value as ModalState['pokedexClass'];
        this.rerender();
      }
    }
  };

  /** Pointing at a card shows it in the detail pane before you commit to it. */
  private readonly onPointerOver = (ev: PointerEvent): void => {
    if (ev.pointerType === 'touch' || this.snap?.phase !== 'DRAFT') return;
    const card = (ev.target as Element | null)?.closest<HTMLElement>(
      '.mon-card[data-action="toggle-draft-card"]',
    );
    const id = card?.dataset.id;
    if (!id || id === this.modal.inspectedDraftId) return;
    this.modal.inspectedDraftId = id;
    this.renderModal();
  };

  private readonly onPointerDown = (ev: PointerEvent): void => {
    this.isTabbing = false;
    if (!this.popoverTarget || ev.button === 2) return;
    if (ev.target instanceof Node && this.popover.contains(ev.target)) return;
    this.closePopover();
  };

  private readonly onContextMenu = (ev: MouseEvent): void => {
    const snap = this.snap;
    const onHud = ev.target instanceof Node && this.app.contains(ev.target);
    if (!snap || !onHud || (snap.phase !== 'PREP' && snap.phase !== 'COMBAT')) {
      return;
    }
    if (
      ev.target instanceof HTMLCanvasElement ||
      !(
        snap.selectedTool !== null ||
        snap.movingStructureUid ||
        snap.aimingUltUnitUid !== null ||
        snap.selectedUnitUid !== null
      )
    ) {
      return;
    }
    ev.preventDefault();
    this.scene()?.cancelAction();
  };

  private readonly onRosterDblClick = (ev: Event): void => {
    const uid = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-action="select-unit"]',
    )?.dataset.id;
    if (uid) this.expandUnit(uid);
  };

  // --- Keyboard -------------------------------------------------------------

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Tab') {
      this.isTabbing = true;
      this.trapFocus(ev);
    } else if (ev.key === ' ') this.onSpace(ev);
    else if (ev.key === 'Escape') this.onEscape();
  };

  private onSpace(ev: KeyboardEvent): void {
    if (this.snap?.phase !== 'COMBAT') return;
    // The unit card leaves the board in reach, other dialogs do not.
    if (this.modalKind !== '' && !this.modalKind.startsWith('unit:')) return;
    const el = ev.target;
    if (
      el instanceof HTMLElement &&
      el.matches('input, select, textarea, button, a')
    ) {
      // Leave Space to a control the player reached with the keyboard. After
      // a click the focus only stayed behind, and Space means pause.
      if (this.isTabbing) return;
      el.blur();
    }
    ev.preventDefault();
    if (!ev.repeat) this.togglePause();
  }

  /** The player's own choice, which closing a dialog must not undo. */
  private togglePause(): void {
    this.pausedByHud = false;
    this.scene()?.togglePause();
  }

  private onEscape(): void {
    if (this.closeTopLayer()) {
      this.rerender();
    } else if (this.modalKind === '') {
      this.scene()?.cancelAction();
    }
  }

  /** Closes the frontmost thing the player opened; false if there is none. */
  private closeTopLayer(): boolean {
    if (this.modal.confirm) {
      this.modal.confirm = null;
    } else if (this.modal.hatchResult) {
      this.modal.hatchResult = null;
    } else if (this.modal.overlay) {
      this.modal.overlay = null;
    } else if (this.modal.expandedUnitUid) {
      this.modal.expandedUnitUid = null;
    } else if (this.menuOpen) {
      this.menuOpen = false;
      this.lastControl = '[data-action="toggle-menu"]';
      this.focusControl(this.lastControl);
    } else if (this.side.drawer) {
      this.side.drawer = null;
    } else if (this.popoverTarget) {
      this.closePopover();
    } else {
      return false;
    }
    return true;
  }

  private trapFocus(ev: KeyboardEvent): void {
    if (this.modalKind === '' || this.modalRoot.dataset.layout === 'docked') {
      return;
    }
    const items = this.getModalFocusables();
    const active = document.activeElement;
    const inside = active !== null && this.modalRoot.contains(active);
    const edge = ev.shiftKey ? items[0] : items[items.length - 1];
    const wrapTo = ev.shiftKey ? items[items.length - 1] : items[0];
    const onCard = active?.classList.contains('modal-card') && ev.shiftKey;
    if (!inside || active === edge || onCard || items.length === 0) {
      ev.preventDefault();
      wrapTo?.focus();
    }
  }

  // --- Flows ----------------------------------------------------------------

  /** Runs several scene calls as one step, then renders the result. */
  private batch(run: (scene: BattleScene) => void): void {
    const scene = this.scene();
    if (!scene) return;
    this.suspended = true;
    try {
      run(scene);
    } finally {
      this.suspended = false;
    }
    this.render(scene.getSnapshot());
  }

  private openDifficulty(): void {
    this.modal.selectedDifficultyPreview =
      this.snap?.selectedDifficulty ?? 'normal';
    this.batch((scene) => scene.startPlayFromHome());
  }

  /** A new run on the same difficulty, with the same draft or a fresh pick. */
  private startOver(sameDraft: boolean): void {
    const last = this.snap;
    if (!last) return;
    const { selectedDifficulty, draftIds } = last;
    this.modal.selectedDifficultyPreview = selectedDifficulty;
    this.batch((scene) => {
      scene.restartRun();
      scene.startPlayFromHome();
      scene.selectDifficultyAndDraft(selectedDifficulty);
      if (!sameDraft) return;
      scene.clearDraft();
      draftIds.forEach((id) => scene.toggleDraftSpecies(id));
      scene.confirmDraft();
    });
  }

  private draftRandomTeam(scene: BattleScene): void {
    const snap = this.snap;
    if (!snap) return;
    const owned = snap.unlockedIds.filter((id) => ACTIVE_SPECIES_IDS.has(id));
    const team = suggestTeam(owned, Math.random, snap.draftBudget);
    this.batch(() => {
      scene.clearDraft();
      team.forEach((id) => scene.toggleDraftSpecies(id));
    });
  }

  private showHatch(result: EggHatchResult | null): void {
    if (!result) return;
    this.modal.hatchResult = result;
    this.modal.hatchSeq += 1;
  }

  private openOverlay(id: OverlayId): void {
    this.menuOpen = false;
    this.modal.overlay = this.modal.overlay === id ? null : id;
  }

  private expandUnit(uid: string): void {
    this.closePopover();
    this.modal.expandedUnitUid = uid;
    this.rerender();
  }

  private toggleDrawer(id: DrawerId): void {
    this.side.drawer = this.side.drawer === id ? null : id;
    if (id === 'build' || id === 'shop') this.side.prepTab = id;
  }

  private closePopover(): void {
    this.popoverTarget = null;
    this.renderPopover();
  }

  /** The fight waits while a dialog, a unit card or the menu covers it. */
  private syncHudPause(): void {
    const isCovered =
      this.menuOpen ||
      this.modal.overlay !== null ||
      this.modal.confirm !== null ||
      this.modal.expandedUnitUid !== null;
    if (isCovered === this.isCovered) return;
    this.isCovered = isCovered;
    if (this.snap?.phase !== 'COMBAT') return;
    const { paused } = this.snap;
    const shouldToggle = isCovered ? !paused : paused && this.pausedByHud;
    this.pausedByHud = isCovered && !paused;
    if (shouldToggle) this.scene()?.togglePause();
  }

  // --- Rendering ------------------------------------------------------------

  private rerender(): void {
    this.syncHudPause();
    if (this.snap) this.render(this.snap);
  }

  public render(snap: GameSnapshot): void {
    const prev = this.snap;
    this.snap = snap;
    const inGame = !isMenuPhase(snap);
    if (prev?.phase !== snap.phase) this.onPhaseChange(prev, snap);
    const { expandedUnitUid } = this.modal;
    if (!snap.activeUnits.some((u) => u.uid === expandedUnitUid)) {
      this.modal.expandedUnitUid = null;
    }
    if (inGame) {
      this.modal.runTally = addToTally(this.modal.runTally, prev, snap);
    }

    this.app.classList.toggle('in-game', inGame);
    this.app.dataset.phase = snap.phase;
    if (inGame) {
      patchHtml(this.topBar, renderTopBarHtml(snap, this.menuOpen));
      const timer = document.getElementById('hud-timer');
      if (timer) timer.textContent = formatTimerMs(snap.waveElapsedMs);
      this.sidePanel.dataset.drawer = this.side.drawer ?? '';
      patchHtml(this.sidePanel, renderSidePanelHtml(snap, this.side));
      patchHtml(this.bottomBar, renderBottomBarHtml(snap));
    }
    this.notices.update(prev, snap);
    this.renderModal();
    this.renderPopover();
    this.tooltip.refresh();
  }

  private onPhaseChange(prev: GameSnapshot | null, next: GameSnapshot): void {
    this.side.drawer = null;
    this.menuOpen = false;
    if (next.phase !== 'PREP') this.side.equipItemId = null;
    this.modal.expandedUnitUid = null;
    this.modal.confirm = null;
    this.isCovered = false;
    this.pausedByHud = false;
    // A control from the last phase would catch the next Space or Enter.
    if (!isMenuPhase(next)) this.focusByView.clear();
    if (next.phase === 'VICTORY' || next.phase === 'DEFEAT') {
      this.notices.reset();
    }
    if (isMenuPhase(prev) !== isMenuPhase(next)) {
      this.camera.refit();
      if (!isMenuPhase(next)) this.hintToLookAround();
    }
  }

  /** Only where the board does not fit, which the camera knows a bit later. */
  private hintToLookAround(): void {
    setTimeout(() => {
      if (this.snap?.phase !== 'PREP' || !this.camera.isBoardCutOff()) return;
      this.notices.toast({
        text: 'Drag the board to look around',
        tone: 'info',
      });
    }, LOOK_AROUND_MS);
  }

  /** Previews on the difficulty screen use the difficulty being looked at. */
  private getTipSnapshot(): GameSnapshot | null {
    if (this.snap?.phase !== 'DIFFICULTY_SELECT') return this.snap;
    return {
      ...this.snap,
      selectedDifficulty: this.modal.selectedDifficultyPreview,
    };
  }

  private getBoardInsets(): BoardInsets {
    const row = this.topBar.querySelector('.top-row');
    const roster = this.bottomBar.querySelector('.roster-bar');
    const rail = this.compact.matches
      ? this.sidePanel.querySelector('.rail')
      : null;
    return {
      top: (row?.getBoundingClientRect().bottom ?? 0) + 4,
      right: rail?.getBoundingClientRect().width ?? 0,
      bottom: (roster?.getBoundingClientRect().height ?? 0) + 4,
    };
  }

  private renderPopover(): void {
    const { popoverTarget: target, snap } = this;
    const active =
      target !== null &&
      snap !== null &&
      this.modalKind === '' &&
      (snap.phase === 'PREP' || snap.phase === 'COMBAT');
    let html = '';
    if (active) {
      if (target.kind === 'structure') {
        const struct = snap.structures.find((s) => s.uid === target.uid);
        if (struct) html = renderStructurePopoverHtml(snap, struct);
      } else {
        const unit = snap.activeUnits.find((u) => u.uid === target.uid);
        if (unit) html = renderUnitPopoverHtml(snap, unit);
      }
    }
    this.popover.hidden = html === '';
    if (!html || !target) {
      this.popoverTarget = null;
      return;
    }
    patchHtml(this.popover, html);

    const pad = 10;
    const board = document.getElementById('phaser-host')!;
    const right = board.getBoundingClientRect().right;
    const maxLeft = right - this.popover.offsetWidth - pad;
    const maxTop = window.innerHeight - this.popover.offsetHeight - pad;
    const left = Math.max(pad, Math.min(target.screenX + 18, maxLeft));
    const top = Math.max(pad, Math.min(target.screenY - 12, maxTop));
    this.popover.style.left = `${Math.round(left)}px`;
    this.popover.style.top = `${Math.round(top)}px`;
  }

  private renderModal(): void {
    const view = renderModalView(this.snap, this.modal);
    const kind = view?.kind ?? '';
    const changed = kind !== this.modalKind;
    if (changed) {
      const active = document.activeElement?.closest<HTMLElement>('button');
      this.focusByView.set(
        this.modalKind,
        active?.dataset.action ? getControlSelector(active) : this.lastControl,
      );
    }
    this.modalKind = kind;
    this.modalRoot.dataset.layout = view?.layout ?? '';
    patchHtml(this.modalRoot, view?.html ?? '');
    if (!changed) return;
    this.tooltip.hide();
    const back = this.focusByView.get(kind);
    this.focusByView.delete(kind);
    if (back && this.focusControl(back)) return;
    if (view) this.focusModal();
  }

  private getModalFocusables(): HTMLElement[] {
    return Array.from(
      this.modalRoot.querySelectorAll<HTMLElement>(FOCUSABLE),
    ).filter((el) => el.offsetParent !== null);
  }

  private focusModal(): void {
    const card = this.modalRoot.querySelector<HTMLElement>('.modal-card');
    const start = card?.querySelector<HTMLElement>('[data-autofocus]') ?? card;
    start?.focus({ preventScroll: true });
  }

  /** Returns false if the control is gone or hidden. */
  private focusControl(selector: string): boolean {
    const el = [...document.querySelectorAll<HTMLElement>(selector)].find(
      (e) => e.offsetParent !== null && !e.matches(':disabled'),
    );
    el?.focus({ preventScroll: true });
    return el !== undefined;
  }
}

/** Finds the same control again after a render replaced its element. */
function getControlSelector({ dataset: { action, id } }: HTMLElement): string {
  return (
    `[data-action="${CSS.escape(action ?? '')}"]` +
    (id ? `[data-id="${CSS.escape(id)}"]` : '')
  );
}
