import { POKEMON_SPECIES } from '../../data/pokemon';
import {
  MAX_ACTIVE_UNITS,
  canDraftSpecies,
  getDraftCost,
} from '../../engine/rules';
import type { GameSnapshot, PokemonSpecies } from '../../types';
import {
  getDraftCoverage,
  getDraftRoster,
  type DraftCoverage,
} from '../draftPlan';
import { BUILD_TAG_INFO } from '../glossary';
import {
  CLASS_ICONS,
  escapeHtml,
  renderPokeIcon,
  renderSpeciesHead,
  renderSpeciesSheet,
  renderTypeBadge,
  speciesName,
} from '../hudShared';
import { getRunWaves, groupWaveStages } from '../waveIntel';

export interface DraftViewState {
  inspectedDraftId: string | null;
  showLocked: boolean;
}

function points(n: number): string {
  return `${n} ${n === 1 ? 'point' : 'points'}`;
}

function renderRosterCard(
  snap: GameSnapshot,
  sp: PokemonSpecies,
  inspected: boolean,
): string {
  const owned = snap.unlockedIds.includes(sp.id);
  const picked = snap.draftIds.includes(sp.id);
  const fits =
    owned &&
    (picked || canDraftSpecies(snap.draftIds, sp.id, snap.draftBudget));
  const potential = snap.pokemonProgress[sp.id]?.potential ?? 0;
  const state = picked
    ? 'is-picked'
    : !owned
      ? 'is-locked'
      : fits
        ? ''
        : 'is-over';
  return `
    <button type="button" class="mon-card ${state} ${inspected ? 'is-inspected' : ''}" data-action="toggle-draft-card" data-id="${sp.id}" aria-pressed="${picked}" aria-label="${escapeHtml(sp.name)}, ${sp.pokeClass}, ${points(sp.draftCost)}${owned ? '' : ', locked'}">
      <span class="mon-cost">${sp.draftCost}</span>
      ${potential > 0 ? `<span class="mon-star">★${potential}</span>` : ''}
      ${renderPokeIcon(sp.id, 'lg')}
      <span class="mon-name">${escapeHtml(sp.name)}</span>
      <span class="mon-class">${CLASS_ICONS[sp.pokeClass]}${sp.pokeClass}</span>
    </button>
  `;
}

/** The team so far and the way out, in the place of the party bar in a run. */
function renderFooter(snap: GameSnapshot): string {
  const slots = Array.from({ length: MAX_ACTIVE_UNITS }, (_, i) => {
    const id = snap.draftIds[i];
    if (!id) return '<li class="tray-slot is-empty" aria-hidden="true"></li>';
    const name = escapeHtml(speciesName(id));
    return `<li class="tray-slot"><button type="button" data-action="toggle-draft-card" data-id="${id}" aria-label="Remove ${name}" title="Remove ${name}">${renderPokeIcon(id, 'lg')}<i aria-hidden="true">×</i></button></li>`;
  }).join('');
  const left = snap.draftBudget - getDraftCost(snap.draftIds);
  const pips = Array.from(
    { length: snap.draftBudget },
    (_, i) => `<i class="${i < left ? '' : 'is-spent'}"></i>`,
  ).join('');
  const disabled = snap.draftIds.length === 0 ? 'disabled' : '';
  return `
    <footer class="modal-footer draft-footer">
      <ul class="tray-slots" aria-label="Your team">${slots}</ul>
      <div class="budget"><b>${points(left)} left</b><span class="budget-pips" aria-hidden="true">${pips}</span></div>
      <div class="footer-actions">
        <button type="button" class="btn btn-quiet" data-action="random-team">Random team</button>
        <button type="button" class="btn btn-quiet" data-action="clear-draft" ${disabled}>Clear</button>
        <button type="button" class="btn btn-primary btn-lg" data-action="confirm-draft" ${disabled}>Start run</button>
      </div>
    </footer>
  `;
}

function renderThreats(
  threats: DraftCoverage['threats'],
  firstWaves: ReadonlyMap<string, number>,
): string {
  const open = threats.filter((t) => !t.answered);
  if (open.length === 0) {
    return `<p>Strong against all ${threats.length} early enemies.</p>`;
  }
  const icons = open
    .map(
      ({ speciesId }) =>
        `<li tabindex="0" data-tip="enemy:${speciesId}:${firstWaves.get(speciesId)}" aria-label="${escapeHtml(speciesName(speciesId))}">${renderPokeIcon(speciesId)}</li>`,
    )
    .join('');
  return `
    <p>Strong against ${threats.length - open.length} of ${threats.length} early enemies</p>
    <div class="gaps"><span>but not</span><ul aria-label="Early enemies nobody is strong against">${icons}</ul></div>
  `;
}

/** What the picks add up to. Names what is there and only the gaps that hurt. */
function renderCoverage(
  cov: DraftCoverage,
  firstWaves: ReadonlyMap<string, number>,
): string {
  if (cov.melee + cov.ranged === 0) {
    return '<p class="coverage-empty">Pick up to 6 Pokémon. What they cover together shows up here.</p>';
  }
  const times = (count: number): string =>
    count > 1 ? ` <b>×${count}</b>` : '';
  const roles = cov.classes
    .filter(({ count }) => count > 0)
    .map(
      ({ id, count }) =>
        `<li>${CLASS_ICONS[id]}<span>${id}${times(count)}</span></li>`,
    )
    .join('');
  const builds = [...cov.buildTags]
    .sort((a, b) => b.count - a.count)
    .map(({ tag, count }) => {
      const info = BUILD_TAG_INFO[tag];
      return `<li tabindex="0" data-tip="tag:${tag}">${info.icon}<span>${info.name}${times(count)}</span></li>`;
    })
    .join('');
  return `
    <section class="coverage" aria-label="What your team covers">
      <div>
        <h3>Attacks</h3>
        <div class="chip-row">${cov.attackTypes.map(renderTypeBadge).join('')}</div>
        ${renderThreats(cov.threats, firstWaves)}
      </div>
      <div>
        <h3>Classes</h3>
        <ul class="fact-list">${roles}</ul>
        <p>${cov.melee} melee, ${cov.ranged} ranged</p>
      </div>
      <div>
        <h3>Possible builds</h3>
        <ul class="fact-list">${builds}</ul>
      </div>
    </section>
  `;
}

/** Why the card cannot be picked right now, if it cannot. */
function getBlocker(snap: GameSnapshot, sp: PokemonSpecies): string {
  if (!snap.unlockedIds.includes(sp.id)) {
    return 'Locked. Recruit it during a run or hatch it from an egg to unlock it.';
  }
  if (snap.draftIds.includes(sp.id)) return '';
  if (snap.draftIds.length >= MAX_ACTIVE_UNITS) return 'Your team is full.';
  const over = getDraftCost(snap.draftIds) + sp.draftCost - snap.draftBudget;
  return over > 0 ? `You need ${points(over)} more to pick it.` : '';
}

function renderDetail(snap: GameSnapshot, sp: PokemonSpecies): string {
  const blocker = getBlocker(snap, sp);
  const cost = `${points(sp.draftCost)}${snap.draftIds.includes(sp.id) ? ', on your team' : ''}`;
  return `
    <aside class="mon-detail" data-key="${sp.id}" aria-label="${escapeHtml(sp.name)}">
      ${renderSpeciesHead(sp, cost)}
      ${blocker ? `<p class="mon-note">${blocker}</p>` : ''}
      ${renderSpeciesSheet(sp)}
    </aside>
  `;
}

export function renderDraftModal(
  snap: GameSnapshot,
  state: DraftViewState,
): string {
  const { owned, locked } = getDraftRoster(snap.unlockedIds);
  const inspected =
    POKEMON_SPECIES[state.inspectedDraftId ?? ''] ??
    POKEMON_SPECIES[snap.draftIds[0] ?? ''] ??
    owned[0];
  const firstStage = groupWaveStages(
    getRunWaves(snap.selectedMapId, snap.selectedDifficulty),
  )[0];
  const firstWaves = new Map<string, number>();
  for (const wave of firstStage?.waves ?? []) {
    for (const { speciesId, isBoss } of wave.spawns) {
      if (!isBoss && !firstWaves.has(speciesId)) {
        firstWaves.set(speciesId, wave.wave);
      }
    }
  }
  const card = (sp: PokemonSpecies): string =>
    renderRosterCard(snap, sp, sp.id === inspected?.id);

  return `
    <div class="modal-card dialog wide draft-dialog" data-key="draft" role="dialog" aria-modal="true" aria-labelledby="modal-title-draft" tabindex="-1">
      <header class="modal-header">
        <button type="button" class="btn" data-action="back-difficulty-select">Back</button>
        <h1 class="modal-title" id="modal-title-draft">Draft your team</h1>
      </header>
      <div class="draft-body">
        <div class="draft-main">
          <div class="mon-grid" data-key="owned" role="group" aria-label="Pokémon you own">${owned.map(card).join('')}</div>
          ${renderCoverage(getDraftCoverage(snap.draftIds, [...firstWaves.keys()]), firstWaves)}
          ${
            locked.length
              ? `<button type="button" class="show-locked" data-action="toggle-locked" aria-expanded="${state.showLocked}">${state.showLocked ? 'Hide' : 'Show'} ${locked.length} locked</button>
                 ${state.showLocked ? `<div class="mon-grid" data-key="locked" role="group" aria-label="Locked Pokémon">${locked.map(card).join('')}</div>` : ''}`
              : ''
          }
        </div>
        ${inspected ? renderDetail(snap, inspected) : ''}
      </div>
      ${renderFooter(snap)}
    </div>
  `;
}
