import { POKEMON_SPECIES, STRUCTURE_SPECS } from '../data/pokemon';
import { getRepairCost, getSellRefund } from '../engine/rules';
import type { GameSnapshot, GridStructure } from '../types';
import { TOOL_SHORT_NAME, escapeHtml } from './hudShared';

export function renderStructureActions(
  snap: GameSnapshot,
  struct: GridStructure,
): string {
  const buttons: string[] = [];
  if (snap.phase === 'PREP') {
    const refund = getSellRefund(
      struct.kind,
      snap.artifacts,
      struct.ruined ? 0 : struct.hp / struct.maxHp,
    );
    const cost = getRepairCost(struct.kind, struct.hp, struct.maxHp);
    if ((struct.ruined || struct.hp < struct.maxHp) && cost > 0) {
      buttons.push(
        `<button type="button" class="btn btn-accent btn-xs" data-action="repair-struct" data-id="${struct.uid}" ${snap.gold >= cost ? '' : 'disabled'}>Repair ₽${cost}</button>`,
      );
    }
    buttons.push(
      `<button type="button" class="btn btn-danger btn-xs" data-action="sell-struct-uid" data-id="${struct.uid}">Sell for ₽${refund}</button>`,
    );
  } else if (
    snap.phase === 'COMBAT' &&
    struct.kind === 'barrel' &&
    !struct.ruined
  ) {
    buttons.push(
      `<button type="button" class="btn btn-danger btn-xs" data-action="detonate-barrel" data-id="${struct.uid}">Detonate</button>`,
    );
  }
  return buttons.join('');
}

/** What the next click on the board will do, shown right above the board. */
export function renderModeBarHtml(snap: GameSnapshot): string {
  if (snap.phase !== 'PREP' && snap.phase !== 'COMBAT') return '';
  const cancel =
    '<button type="button" class="btn btn-xs" data-action="cancel-action">Cancel <kbd>Esc</kbd></button>';

  if (snap.aimingUltUnitUid !== null) {
    const unit = snap.activeUnits.find((u) => u.uid === snap.aimingUltUnitUid);
    const ult = unit ? POKEMON_SPECIES[unit.speciesId]?.ultName : undefined;
    return `<div class="active-mode-bar is-ult"><span>Aim ${escapeHtml(ult ?? 'ultimate')}: pick a tile</span>${cancel}</div>`;
  }
  if (snap.movingStructureUid) {
    const struct = snap.structures.find(
      (s) => s.uid === snap.movingStructureUid,
    );
    if (!struct) return '';
    return `<div class="active-mode-bar"><span>Moving ${escapeHtml(TOOL_SHORT_NAME[struct.kind])}: pick a free tile</span>${renderStructureActions(snap, struct)}${cancel}</div>`;
  }
  if (snap.selectedTool !== null) {
    const { desc } = STRUCTURE_SPECS[snap.selectedTool];
    return `<div class="active-mode-bar"><span>Placing ${escapeHtml(TOOL_SHORT_NAME[snap.selectedTool])}: pick a free tile<small>${escapeHtml(desc)}</small></span>${cancel}</div>`;
  }
  const struct = snap.structures.find(
    (s) => s.uid === snap.selectedStructureUid,
  );
  if (snap.phase === 'COMBAT' && struct?.kind === 'barrel' && !struct.ruined) {
    return `<div class="active-mode-bar"><span>${escapeHtml(TOOL_SHORT_NAME.barrel)}</span>${renderStructureActions(snap, struct)}${cancel}</div>`;
  }
  return '';
}
