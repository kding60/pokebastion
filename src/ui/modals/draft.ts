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
  renderBranchCards,
  renderClassBadge,
  renderDraftSnowflake,
  renderKit,
  renderPokeIcon,
  renderSpeciesTypeBadges,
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

function renderTray(snap: GameSnapshot, spent: number): string {
  const slots = Array.from({ length: MAX_ACTIVE_UNITS }, (_, i) => {
    const id = snap.draftIds[i];
    if (!id) return '<li class="tray-slot is-empty" aria-hidden="true"></li>';
    const name = escapeHtml(speciesName(id));
    return `<li class="tray-slot"><button type="button" data-action="toggle-draft-card" data-id="${id}" aria-label="Remove ${name}" title="Remove ${name}">${renderPokeIcon(id, 'lg')}<i aria-hidden="true">×</i></button></li>`;
  }).join('');
  const left = snap.draftBudget - spent;
  const pips = Array.from(
    { length: snap.draftBudget },
    (_, i) => `<i class="${i < spent ? 'is-spent' : ''}"></i>`,
  ).join('');
  return `
    <div class="draft-tray">
      <ul class="tray-slots" aria-label="Your team">${slots}</ul>
      <div class="budget" role="img" aria-label="${points(spent)} of ${snap.draftBudget} spent"><span class="budget-pips">${pips}</span><b>${points(left)} left</b></div>
    </div>
  `;
}

function renderCoverage(
  cov: DraftCoverage,
  firstWaves: ReadonlyMap<string, number>,
): string {
  const classes = cov.classes
    .map(
      ({ id, count }) =>
        `<li class="cov-class ${count > 0 ? 'is-on' : ''}" title="${id}${count > 0 ? `: ${count}` : ': none'}">${CLASS_ICONS[id]}<span>${id}</span>${count > 1 ? `<b>${count}</b>` : ''}</li>`,
    )
    .join('');
  const threats = cov.threats
    .map(
      ({ speciesId, answered }) =>
        `<li class="cov-threat ${answered ? 'is-on' : ''}" tabindex="0" data-tip="enemy:${speciesId}:${firstWaves.get(speciesId)}" aria-label="${escapeHtml(speciesName(speciesId))}: ${answered ? 'covered' : 'nobody is strong against it'}">${renderPokeIcon(speciesId)}<i aria-hidden="true">${answered ? '✓' : '–'}</i></li>`,
    )
    .join('');
  return `
    <dl class="coverage">
      <div><dt>Classes</dt><dd><ul>${classes}</ul></dd></div>
      <div><dt>Attacks</dt><dd>${cov.attackTypes.map(renderTypeBadge).join('') || '<span class="muted">Pick someone</span>'}${cov.melee + cov.ranged > 0 ? `<span class="muted">${cov.melee} melee, ${cov.ranged} ranged</span>` : ''}</dd></div>
      <div><dt>Early enemies</dt><dd><ul>${threats}</ul></dd></div>
      ${
        cov.buildTags.length
          ? `<div><dt>Can build</dt><dd>${cov.buildTags
              .map(({ tag, count }) => {
                const info = BUILD_TAG_INFO[tag];
                return `<span class="build-chip" style="--c:${info.color}" tabindex="0" data-tip="tag:${tag}">${info.icon}${info.name} <b>${count}</b></span>`;
              })
              .join('')}</dd></div>`
          : ''
      }
    </dl>
  `;
}

function renderDetail(snap: GameSnapshot, sp: PokemonSpecies): string {
  const owned = snap.unlockedIds.includes(sp.id);
  const picked = snap.draftIds.includes(sp.id);
  const spent = getDraftCost(snap.draftIds);
  const over = spent + sp.draftCost - snap.draftBudget;
  const note = !owned
    ? 'Locked. Recruit it during a run or hatch it from an egg to unlock it.'
    : picked
      ? 'On your team.'
      : snap.draftIds.length >= MAX_ACTIVE_UNITS
        ? 'Your team is full.'
        : over > 0
          ? `Costs ${points(over)} more than you have left.`
          : `Costs ${points(sp.draftCost)}.`;
  return `
    <aside class="mon-detail" data-key="${sp.id}" aria-label="${escapeHtml(sp.name)}">
      <div class="mon-detail-head">
        ${renderPokeIcon(sp.id, 'lg')}
        <div>
          <h2>${escapeHtml(sp.name)}</h2>
          <div class="chip-row">${renderClassBadge(sp.pokeClass)}${renderSpeciesTypeBadges(sp.id)}</div>
        </div>
      </div>
      <p class="mon-note ${owned && !picked && over > 0 ? 'is-warn' : ''}">${note}</p>
      ${renderKit(sp)}
      <h3>Specialisations</h3>
      ${renderBranchCards(sp)}
      ${renderDraftSnowflake(sp)}
    </aside>
  `;
}

export function renderDraftModal(
  snap: GameSnapshot,
  state: DraftViewState,
): string {
  const spent = getDraftCost(snap.draftIds);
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
  const empty = snap.draftIds.length === 0;

  return `
    <div class="modal-card dialog wide draft-dialog" data-key="draft" role="dialog" aria-modal="true" aria-labelledby="modal-title-draft" tabindex="-1">
      <header class="modal-header">
        <button type="button" class="btn" data-action="back-difficulty-select">Back</button>
        <h1 class="modal-title" id="modal-title-draft">Draft your team</h1>
        <button type="button" class="btn" data-action="random-team">Random team</button>
        <button type="button" class="btn" data-action="clear-draft" ${empty ? 'disabled' : ''}>Clear</button>
        <button type="button" class="btn btn-primary" data-action="confirm-draft" ${empty ? 'disabled' : ''}>Start run</button>
      </header>
      <div class="draft-body">
        <div class="draft-main">
          ${renderTray(snap, spent)}
          ${renderCoverage(getDraftCoverage(snap.draftIds, [...firstWaves.keys()]), firstWaves)}
          <div class="mon-grid" data-key="owned" role="group" aria-label="Pokémon you own">${owned.map(card).join('')}</div>
          ${
            locked.length
              ? `<button type="button" class="btn show-locked" data-action="toggle-locked" aria-expanded="${state.showLocked}">${state.showLocked ? 'Hide' : 'Show'} ${locked.length} locked</button>
                 ${state.showLocked ? `<div class="mon-grid" data-key="locked" role="group" aria-label="Locked Pokémon">${locked.map(card).join('')}</div>` : ''}`
              : ''
          }
        </div>
        ${inspected ? renderDetail(snap, inspected) : ''}
      </div>
    </div>
  `;
}
