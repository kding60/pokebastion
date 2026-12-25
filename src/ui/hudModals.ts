import type { EggHatchResult, GameSnapshot, RunDifficulty } from '../types';
import { renderConfirmModal, type ConfirmRequest } from './modals/confirm';
import { renderCreditsModal } from './modals/credits';
import { onMenuBackdrop } from './modals/dialog';
import { renderDifficultyModal } from './modals/difficulty';
import { renderDraftModal, type DraftViewState } from './modals/draft';
import { renderEggsModal, renderHatchRevealModal } from './modals/eggs';
import { renderEndgameModal } from './modals/endgame';
import { renderGuideModal, type GuideTab } from './modals/guide';
import { renderHomeModal } from './modals/home';
import { renderPokedexModal, type PokedexViewState } from './modals/pokedex';
import { renderRewardModal } from './modals/reward';
import { renderUnitModal } from './modals/unit';
import type { RunTally } from './runTally';

/** Dialogs the player opens on top of whatever phase the game is in. */
export type OverlayId = 'credits' | 'pokedex' | 'eggs' | 'guide';

export interface ModalState extends DraftViewState, PokedexViewState {
  /** Asked on top of everything else until it is answered. */
  confirm: ConfirmRequest | null;
  overlay: OverlayId | null;
  guideTab: GuideTab;
  showHatchRates: boolean;
  hatchResult: EggHatchResult | null;
  hatchSeq: number;
  selectedDifficultyPreview: RunDifficulty;
  expandedUnitUid: string | null;
  runTally: RunTally;
}

/**
 * - `menu`: painted background, no board behind it.
 * - `dialog`: over a dimmed board, focus stays inside.
 * - `docked`: over the board, which stays usable.
 */
export type ModalLayout = 'menu' | 'dialog' | 'docked';

export interface ModalView {
  /** Changes when a different modal opens, so focus moves only then. */
  kind: string;
  layout: ModalLayout;
  html: string;
}

export function isMenuPhase(snap: GameSnapshot | null): boolean {
  return (
    !snap ||
    snap.phase === 'HOME' ||
    snap.phase === 'DIFFICULTY_SELECT' ||
    snap.phase === 'DRAFT'
  );
}

function renderOverlay(
  id: OverlayId,
  snap: GameSnapshot | null,
  state: ModalState,
): string {
  switch (id) {
    case 'credits':
      return renderCreditsModal();
    case 'guide':
      return renderGuideModal(state.guideTab);
    case 'pokedex':
      return renderPokedexModal(snap, state);
    case 'eggs':
      return renderEggsModal(snap, state.showHatchRates);
  }
}

/** The one modal to show, from the most to the least urgent; null for none. */
export function renderModalView(
  snap: GameSnapshot | null,
  state: ModalState,
): ModalView | null {
  const inMenu = isMenuPhase(snap);
  const over = (kind: string, card: string): ModalView =>
    inMenu
      ? { kind, layout: 'menu', html: onMenuBackdrop(card) }
      : { kind, layout: 'dialog', html: card };

  if (state.confirm) {
    return over('confirm', renderConfirmModal(state.confirm));
  }
  if (state.hatchResult) {
    return over(
      `hatch:${state.hatchSeq}`,
      renderHatchRevealModal(snap, state.hatchResult, state.hatchSeq),
    );
  }
  if (state.overlay) {
    return over(state.overlay, renderOverlay(state.overlay, snap, state));
  }
  if (!snap) return null;

  switch (snap.phase) {
    case 'HOME':
      return {
        kind: 'home',
        layout: 'menu',
        html: onMenuBackdrop(renderHomeModal(snap), true),
      };
    case 'DIFFICULTY_SELECT':
      return over(
        'difficulty',
        renderDifficultyModal(snap, state.selectedDifficultyPreview),
      );
    case 'DRAFT':
      return over('draft', renderDraftModal(snap, state));
    case 'REWARD':
      return {
        kind: 'reward',
        layout: 'docked',
        html: renderRewardModal(snap),
      };
    case 'VICTORY':
    case 'DEFEAT':
      return over('endgame', renderEndgameModal(snap, state.runTally));
    default:
      break;
  }

  if (state.expandedUnitUid) {
    const html = renderUnitModal(snap, state.expandedUnitUid);
    if (html) {
      return { kind: `unit:${state.expandedUnitUid}`, layout: 'docked', html };
    }
  }
  return null;
}
