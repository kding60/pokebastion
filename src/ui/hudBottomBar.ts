import { HELD_ITEMS, POKEMON_SPECIES } from '../data/pokemon';
import {
  MAX_ACTIVE_UNITS,
  MAX_HELD_ITEMS,
  MAX_RESERVE_UNITS,
  getBranchSpec,
  getHealCost,
  getPokemonReleaseRefund,
  getReviveCost,
} from '../engine/rules';
import type {
  ActiveUnit,
  GameSnapshot,
  ReserveMember,
  UnitStatusBadge,
} from '../types';
import { GLOSSARY, isGlossaryId } from './glossary';
import {
  HELD_ITEM_ICONS,
  escapeHtml,
  pct,
  renderPokeIcon,
  speciesName,
} from './hudShared';

/** Status icon from the shared glossary when there is one, else its emoji. */
export function renderBadgeIcon(badge: UnitStatusBadge): string {
  return isGlossaryId(badge.id)
    ? GLOSSARY[badge.id].icon
    : escapeHtml(badge.icon);
}

function renderBadges(badges: readonly UnitStatusBadge[]): string {
  if (badges.length === 0) return '';
  const shown = badges.slice(0, 3);
  const rest = badges.length - shown.length;
  return `<div class="bp-badges">${shown
    .map((b) => `<span class="bp-badge ${b.kind}">${renderBadgeIcon(b)}</span>`)
    .join(
      '',
    )}${rest > 0 ? `<span class="bp-badge">+${rest}</span>` : ''}</div>`;
}

function renderItemPips(snap: GameSnapshot, unit: ActiveUnit): string {
  const canEdit = snap.phase === 'PREP';
  return Array.from({ length: MAX_HELD_ITEMS }, (_, idx) => {
    const item = HELD_ITEMS[unit.heldItems[idx] ?? ''];
    if (!item) return '<span class="bp-item"></span>';
    const icon = HELD_ITEM_ICONS[item.id] ?? '';
    return canEdit
      ? `<button type="button" class="bp-item is-filled" data-action="unequip-item" data-unit="${unit.uid}" data-id="${idx}" data-tip="item:${item.id}" aria-label="Take back ${escapeHtml(item.name)}">${icon}</button>`
      : `<span class="bp-item is-filled" data-tip="item:${item.id}">${icon}</span>`;
  }).join('');
}

function renderActionPill(snap: GameSnapshot, unit: ActiveUnit): string {
  if (snap.phase === 'COMBAT' && !unit.fainted && unit.ult >= unit.ultMax) {
    const aiming = snap.aimingUltUnitUid === unit.uid;
    return `<button type="button" class="bp-pill is-ult" data-action="cast-ult" data-id="${unit.uid}">${aiming ? 'Aim' : 'Ult'}</button>`;
  }
  if (snap.phase !== 'PREP') return '';
  if (unit.fainted) {
    const cost = getReviveCost(snap.wave);
    return `<button type="button" class="bp-pill is-revive" data-action="revive-unit" data-id="${unit.uid}" ${snap.gold >= cost ? '' : 'disabled'} aria-label="Revive for ₽${cost}">Revive ₽${cost}</button>`;
  }
  if (unit.hp < unit.maxHp) {
    const cost = getHealCost(snap.wave);
    return `<button type="button" class="bp-pill is-heal" data-action="heal-unit" data-id="${unit.uid}" ${snap.gold >= cost ? '' : 'disabled'} aria-label="Heal for ₽${cost}">Heal ₽${cost}</button>`;
  }
  return '';
}

function renderPartySlot(snap: GameSnapshot, unit: ActiveUnit): string {
  const name = escapeHtml(speciesName(unit.speciesId));
  const selected = snap.selectedUnitUid === unit.uid;
  const ultReady = !unit.fainted && unit.ult >= unit.ultMax;
  const branch = getBranchSpec(unit.speciesId, unit.branchId);
  const canSpecialize =
    snap.phase === 'PREP' &&
    !unit.branchId &&
    (POKEMON_SPECIES[unit.speciesId]?.branches.length ?? 0) > 0;
  return `
    <div class="bp-slot ${selected ? 'is-selected' : ''} ${unit.fainted ? 'is-fainted' : ''} ${ultReady ? 'is-ult-ready' : ''}">
      <div class="bp-items">${renderItemPips(snap, unit)}</div>
      <div class="bp-portrait-wrap">
        ${renderBadges(unit.statusBadges ?? [])}
        <button type="button" class="bp-portrait-btn" data-action="select-unit" data-id="${unit.uid}" data-tip="unit:${unit.uid}" aria-pressed="${selected}" aria-label="${name}${branch ? `, ${escapeHtml(branch.name)}` : ''}${unit.fainted ? ', fainted' : ''}">${renderPokeIcon(unit.speciesId)}</button>
        <button type="button" class="bp-info-btn ${canSpecialize ? 'is-hinting' : ''}" data-action="expand-unit" data-id="${unit.uid}" title="${canSpecialize ? 'Choose a specialisation' : 'Details'}" aria-label="${canSpecialize ? `Choose a specialisation for ${name}` : `${name} details`}">${canSpecialize ? '★' : 'i'}</button>
        ${renderActionPill(snap, unit)}
      </div>
      <div class="bp-bars">
        <span class="bp-bar"><span class="hp" style="width:${pct(unit.hp, unit.maxHp).toFixed(1)}%"></span></span>
        <span class="bp-bar"><span class="ult" style="width:${pct(unit.ult, unit.ultMax).toFixed(1)}%"></span></span>
      </div>
      <span class="bp-name">${name}</span>
    </div>
  `;
}

function renderReserveSlot(
  snap: GameSnapshot,
  { uid, speciesId, branchId, hpRatio, fainted }: ReserveMember,
): string {
  const name = escapeHtml(speciesName(speciesId));
  const isPrep = snap.phase === 'PREP';
  const selected = snap.activeUnits.find((u) => u.uid === snap.selectedUnitUid);
  const canDeploy = isPrep && snap.activeUnits.length < MAX_ACTIVE_UNITS;
  const canSwap = isPrep && selected !== undefined;
  const refund = getPokemonReleaseRefund(speciesId, branchId);
  const condition = fainted ? ', fainted' : hpRatio < 1 ? ', hurt' : '';
  const hint = canDeploy
    ? `Deploy ${name}`
    : canSwap
      ? `Swap ${name} with ${escapeHtml(speciesName(selected.speciesId))}`
      : `${name}. Select a Pokémon on the board during prep to swap.`;
  return `
    <div class="bp-slot is-reserve ${fainted ? 'is-fainted' : ''}" data-key="${uid}">
      <div class="bp-portrait-wrap">
        <button type="button" class="bp-portrait-btn" data-action="${canDeploy ? 'deploy-reserve' : 'swap-reserve'}" data-id="${uid}" data-tip="species:${speciesId}" ${canDeploy || canSwap ? '' : 'disabled'} aria-label="${hint}${condition}">${renderPokeIcon(speciesId)}</button>
        ${isPrep ? `<button type="button" class="bp-info-btn" data-action="release-reserve" data-id="${uid}" aria-label="Release ${name} for ₽${refund}" title="Release for ₽${refund}">×</button>` : ''}
      </div>
      <div class="bp-bars">
        <span class="bp-bar"><span class="hp" style="width:${(hpRatio * 100).toFixed(1)}%"></span></span>
      </div>
      <span class="bp-name">${name}</span>
    </div>
  `;
}

export function renderBottomBarHtml(snap: GameSnapshot): string {
  const party = Array.from({ length: MAX_ACTIVE_UNITS }, (_, i) => {
    const unit = snap.activeUnits[i];
    return unit
      ? renderPartySlot(snap, unit)
      : '<div class="bp-slot is-empty" aria-hidden="true"><span class="bp-empty"></span></div>';
  }).join('');
  const reserve = Array.from({ length: MAX_RESERVE_UNITS }, (_, i) => {
    const member = snap.reserve[i];
    return member
      ? renderReserveSlot(snap, member)
      : '<div class="bp-slot is-reserve is-empty" aria-hidden="true"><span class="bp-empty"></span></div>';
  }).join('');
  return `
    <div class="roster-bar">
      <div class="roster-group" role="group" aria-label="Party">${party}</div>
      <div class="roster-group is-reserve" role="group" aria-label="Reserve">
        <span class="roster-label">Reserve</span>
        <div class="roster-slots">${reserve}</div>
      </div>
    </div>
  `;
}
