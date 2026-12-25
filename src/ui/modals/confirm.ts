import type { BattleScene } from '../../scenes/BattleScene';
import type { GameSnapshot } from '../../types';
import { getPokemonReleaseRefund } from '../../engine/rules';
import { escapeHtml, speciesName } from '../hudShared';

/** A question before something the player cannot take back. */
export interface ConfirmRequest {
  title: string;
  text: string;
  yes: string;
  no: string;
  run: (scene: BattleScene) => void;
}

export function renderConfirmModal(request: ConfirmRequest): string {
  return `
    <div class="modal-card dialog compact confirm-dialog" data-key="confirm" role="alertdialog" aria-modal="true" aria-labelledby="modal-title-confirm" aria-describedby="confirm-text" tabindex="-1">
      <h1 class="modal-title" id="modal-title-confirm">${escapeHtml(request.title)}</h1>
      <p id="confirm-text">${escapeHtml(request.text)}</p>
      <div class="btn-row">
        <button type="button" class="btn" data-action="close-overlay" data-autofocus>${escapeHtml(request.no)}</button>
        <button type="button" class="btn btn-danger" data-action="confirm-yes">${escapeHtml(request.yes)}</button>
      </div>
    </div>
  `;
}

export function askAbandonRun(wave: number): ConfirmRequest {
  return {
    title: 'Abandon this run?',
    text: `The run ends here and cannot be resumed. You get the same rewards as for losing on wave ${wave}.`,
    yes: 'Abandon run',
    no: 'Keep playing',
    run: (scene) => scene.abandonRun(),
  };
}

export function askReleaseUnit(
  snap: GameSnapshot,
  uid: string,
): ConfirmRequest | null {
  const unit = snap.activeUnits.find((u) => u.uid === uid);
  if (!unit) return null;
  const refund = getPokemonReleaseRefund(unit.speciesId, unit.branchId);
  const items = unit.heldItems.length > 0 ? ' Its items go to your bag.' : '';
  return askRelease(unit.speciesId, refund, items, (scene) =>
    scene.releaseUnit(uid),
  );
}

export function askReleaseReserve(
  snap: GameSnapshot,
  uid: string,
): ConfirmRequest | null {
  const member = snap.reserve.find((r) => r.uid === uid);
  if (!member) return null;
  const refund = getPokemonReleaseRefund(member.speciesId, member.branchId);
  return askRelease(member.speciesId, refund, '', (scene) =>
    scene.releaseReserve(uid),
  );
}

function askRelease(
  speciesId: string,
  refund: number,
  extra: string,
  run: ConfirmRequest['run'],
): ConfirmRequest {
  const name = speciesName(speciesId);
  return {
    title: `Release ${name}?`,
    text: `${name} leaves the team for good and you get ₽${refund}.${extra}`,
    yes: 'Release',
    no: 'Keep',
    run,
  };
}
