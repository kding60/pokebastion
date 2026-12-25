import { HELD_ITEMS, POKEMON_SPECIES } from '../../data/pokemon';
import {
  MAX_HELD_ITEMS,
  getBranchSpec,
  getPokemonReleaseRefund,
} from '../../engine/rules';
import type { ActiveUnit, GameSnapshot } from '../../types';
import {
  HELD_ITEM_ICONS,
  escapeHtml,
  renderBranchCards,
  renderClassBadge,
  renderKit,
  renderPokeIcon,
  renderSpeciesTypeBadges,
  renderTargetPriorityControl,
} from '../hudShared';
import { renderStatGrid } from '../hudPopover';

function renderHeldItems(snap: GameSnapshot, unit: ActiveUnit): string {
  const canEdit = snap.phase === 'PREP' || snap.phase === 'SHOP';
  const held = Array.from({ length: MAX_HELD_ITEMS }, (_, idx) => {
    const item = HELD_ITEMS[unit.heldItems[idx] ?? ''];
    if (!item) return '<li class="held-slot is-empty">Empty slot</li>';
    return `
      <li class="held-slot" data-tip="item:${item.id}">
        <span class="item-icon">${HELD_ITEM_ICONS[item.id] ?? ''}</span>
        <span class="grow">${escapeHtml(item.name)}</span>
        ${canEdit ? `<button type="button" class="btn btn-icon" data-action="unequip-item" data-unit="${unit.uid}" data-id="${idx}" aria-label="Take back ${escapeHtml(item.name)}" title="Take back">×</button>` : ''}
      </li>`;
  }).join('');
  const canHold = canEdit && unit.heldItems.length < MAX_HELD_ITEMS;
  const bag = canHold
    ? [...new Set(snap.heldItemInventory)]
        .filter((id) => HELD_ITEMS[id] && !unit.heldItems.includes(id))
        .map(
          (id) =>
            `<button type="button" class="bag-item" data-action="equip-item" data-unit="${unit.uid}" data-id="${id}" data-tip="item:${id}" aria-label="Equip ${escapeHtml(HELD_ITEMS[id].name)}">${HELD_ITEM_ICONS[id] ?? ''}${escapeHtml(HELD_ITEMS[id].name)}</button>`,
        )
        .join('')
    : '';
  return `
    <section>
      <h2>Held items</h2>
      <ul class="held-slots">${held}</ul>
      ${bag ? `<div class="bag-items"><span class="muted">From your bag</span>${bag}</div>` : ''}
    </section>
  `;
}

export function renderUnitModal(snap: GameSnapshot, uid: string): string {
  const unit = snap.activeUnits.find((u) => u.uid === uid);
  const sp = unit ? POKEMON_SPECIES[unit.speciesId] : undefined;
  if (!unit || !sp) return '';
  const branch = getBranchSpec(unit.speciesId, unit.branchId);
  const inPrep = snap.phase === 'PREP';
  return `
    <div class="modal-card docked unit-dialog" data-key="unit-${uid}" role="dialog" aria-modal="false" aria-labelledby="modal-title-unit" tabindex="-1">
      <header class="modal-header">
        ${renderPokeIcon(sp.id, 'lg')}
        <div class="grow">
          <h1 class="modal-title" id="modal-title-unit">${escapeHtml(sp.name)}${branch ? `<span class="unit-branch">${escapeHtml(branch.name)}</span>` : ''}</h1>
          <div class="chip-row">${renderClassBadge(sp.pokeClass)}${renderSpeciesTypeBadges(sp.id)}</div>
        </div>
        <button type="button" class="btn btn-icon" data-action="close-expanded-unit" aria-label="Close" title="Close (Esc)">✕</button>
      </header>
      <div class="unit-body">
        <section>
          <h2>${branch ? 'Specialisation' : inPrep ? 'Choose a specialisation' : 'Specialisations'}</h2>
          ${renderBranchCards(sp, {
            activeBranchId: unit.branchId,
            unitUid: unit.uid,
            canSpecialize: inPrep,
            gold: snap.gold,
          })}
        </section>
        <div class="unit-cols">
          <section>
            <h2>Stats and moves</h2>
            ${renderStatGrid(snap, unit)}
            ${renderKit(sp)}
          </section>
          ${renderHeldItems(snap, unit)}
        </div>
      </div>
      <footer class="unit-footer">
        ${renderTargetPriorityControl(unit)}
        <label class="check"><input type="checkbox" data-action="toggle-auto-ult" data-id="${unit.uid}" ${unit.autoUlt ? 'checked' : ''} />Use ultimate automatically</label>
        ${inPrep && snap.activeUnits.length > 1 ? `<button type="button" class="btn btn-danger" data-action="release-unit" data-id="${unit.uid}">Release for ₽${getPokemonReleaseRefund(unit.speciesId, unit.branchId)}</button>` : ''}
      </footer>
    </div>
  `;
}
