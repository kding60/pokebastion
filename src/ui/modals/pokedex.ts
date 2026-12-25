import { POKEMON_SPECIES } from '../../data/pokemon';
import {
  MAX_POTENTIAL,
  POTENTIAL_TIER_DESCRIPTIONS,
  POTENTIAL_UPGRADE_COSTS,
  SUBCLASS_PASSIVE_DESCS,
  getPotentialUpgradeCost,
  getSpeciesRarity,
  getUnlockShardCost,
} from '../../engine/progression';
import type { GameSnapshot, PokemonClass, PokemonSpecies } from '../../types';
import { ACTIVE_SPECIES, CLASS_ORDER } from '../draftPlan';
import {
  escapeHtml,
  pct,
  renderBranchCards,
  renderClassBadge,
  renderDraftSnowflake,
  renderKit,
  renderPokeIcon,
  renderRarity,
  renderSpeciesTypeBadges,
} from '../hudShared';
import { renderDialog } from './dialog';

export type PokedexFilter = 'all' | 'unlocked' | 'locked';

export interface PokedexViewState {
  pokedexFilter: PokedexFilter;
  pokedexClass: 'All' | PokemonClass;
  inspectedPokedexId: string | null;
}

interface Progress {
  unlocked: boolean;
  shards: number;
  universal: number;
  potential: number;
  /** Shards for the next step (unlock or potential); null when maxed. */
  nextCost: number | null;
}

function getProgress(snap: GameSnapshot | null, id: string): Progress {
  const unlocked = snap?.unlockedIds.includes(id) ?? false;
  const saved = snap?.pokemonProgress[id];
  const potential = saved?.potential ?? 0;
  return {
    unlocked,
    shards: saved?.shards ?? 0,
    universal: snap?.universalShards ?? 0,
    potential,
    nextCost: unlocked
      ? getPotentialUpgradeCost(potential)
      : getUnlockShardCost(id),
  };
}

function canAfford(p: Progress): boolean {
  return p.nextCost !== null && p.shards + p.universal >= p.nextCost;
}

function renderProgress(id: string, p: Progress): string {
  if (p.nextCost === null) {
    return '<p class="muted">Potential is at its maximum.</p>';
  }
  const fromUniversal = Math.max(0, p.nextCost - p.shards);
  const ready = canAfford(p);
  const verb = p.unlocked ? `Raise potential to ★${p.potential + 1}` : 'Unlock';
  const cost =
    fromUniversal === 0 || !ready
      ? `${p.nextCost} shards`
      : `${p.shards} + ${fromUniversal} universal shards`;
  return `
    <div class="dex-progress">
      <span>${p.shards} of ${p.nextCost} shards</span>
      <div class="shard-bar" role="progressbar" aria-label="Shards" aria-valuenow="${Math.min(p.shards, p.nextCost)}" aria-valuemin="0" aria-valuemax="${p.nextCost}"><span style="width:${pct(p.shards, p.nextCost)}%"></span></div>
      <button type="button" class="btn ${ready ? 'btn-primary' : ''}" data-action="${p.unlocked ? 'upgrade-potential' : 'unlock-species'}" data-id="${id}" ${ready ? '' : 'disabled'}>${verb} for ${cost}</button>
    </div>
  `;
}

function renderPotentialTiers(sp: PokemonSpecies, p: Progress): string {
  const rows = POTENTIAL_TIER_DESCRIPTIONS.map((base, idx) => {
    const tier = idx + 1;
    const desc =
      tier === MAX_POTENTIAL && sp.subclass
        ? `${base}. ${sp.subclass}: ${SUBCLASS_PASSIVE_DESCS[sp.subclass]}`
        : base;
    const reached = p.unlocked && p.potential >= tier;
    return `<li class="${reached ? 'is-reached' : ''}"><b>★${tier}</b><span>${escapeHtml(desc)}</span><span class="muted">${reached ? 'Active' : `${POTENTIAL_UPGRADE_COSTS[idx]} shards`}</span></li>`;
  }).join('');
  return `
    <details class="potential">
      <summary>Potential ★${p.potential} of ${MAX_POTENTIAL}</summary>
      <ol>${rows}</ol>
    </details>
  `;
}

function renderCard(
  sp: PokemonSpecies,
  p: Progress,
  inspected: boolean,
): string {
  const ready = canAfford(p);
  const status = p.unlocked
    ? `potential ${p.potential} of ${MAX_POTENTIAL}`
    : `locked, ${p.shards} of ${p.nextCost} shards`;
  return `
    <button type="button" class="mon-card ${p.unlocked ? '' : 'is-locked'} ${inspected ? 'is-inspected' : ''}" data-action="inspect-pokedex" data-id="${sp.id}" aria-pressed="${inspected}" aria-label="${escapeHtml(sp.name)}, ${status}${ready ? ', ready to spend shards' : ''}">
      <span class="mon-star">${p.unlocked ? `★${p.potential}` : `${p.shards}/${p.nextCost}`}</span>
      ${ready ? '<span class="mon-ready" aria-hidden="true">!</span>' : ''}
      ${renderPokeIcon(sp.id, 'lg')}
      <span class="mon-name">${escapeHtml(sp.name)}</span>
    </button>
  `;
}

function renderDetail(sp: PokemonSpecies, p: Progress): string {
  return `
    <aside class="mon-detail" data-key="${sp.id}" aria-label="${escapeHtml(sp.name)}">
      <div class="mon-detail-head">
        ${renderPokeIcon(sp.id, 'lg')}
        <div>
          <h2>${escapeHtml(sp.name)} ${renderRarity(getSpeciesRarity(sp.id))}</h2>
          <div class="chip-row">${renderClassBadge(sp.pokeClass)}${renderSpeciesTypeBadges(sp.id)}</div>
        </div>
      </div>
      <p class="mon-note">Costs ${sp.draftCost} ${sp.draftCost === 1 ? 'point' : 'points'} to draft.</p>
      ${renderProgress(sp.id, p)}
      ${renderPotentialTiers(sp, p)}
      ${renderKit(sp)}
      <h3>Specialisations</h3>
      ${renderBranchCards(sp)}
      ${renderDraftSnowflake(sp)}
    </aside>
  `;
}

export function renderPokedexModal(
  snap: GameSnapshot | null,
  state: PokedexViewState,
): string {
  const isOwned = (sp: PokemonSpecies): boolean =>
    snap?.unlockedIds.includes(sp.id) ?? false;
  const owned = ACTIVE_SPECIES.filter(isOwned).length;
  const shown = ACTIVE_SPECIES.filter(
    (sp) =>
      (state.pokedexFilter === 'all' ||
        isOwned(sp) === (state.pokedexFilter === 'unlocked')) &&
      (state.pokedexClass === 'All' ||
        sp.pokeClass === state.pokedexClass ||
        sp.secondaryClass === state.pokedexClass),
  );
  const inspected =
    POKEMON_SPECIES[state.inspectedPokedexId ?? ''] ??
    shown[0] ??
    ACTIVE_SPECIES[0];

  const filters: Array<[PokedexFilter, string]> = [
    ['all', `All ${ACTIVE_SPECIES.length}`],
    ['unlocked', `Owned ${owned}`],
    ['locked', `Locked ${ACTIVE_SPECIES.length - owned}`],
  ];
  return renderDialog({
    id: 'pokedex',
    title: 'Pokédex',
    closeAction: 'close-overlay',
    size: 'wide',
    actions: `<span class="dex-universal">Universal shards <b>${snap?.universalShards ?? 0}</b></span>`,
    body: `
      <div class="dex-filters">
        <div class="segmented" role="group" aria-label="Show">
          ${filters.map(([id, label]) => `<button type="button" data-action="pokedex-filter" data-id="${id}" aria-pressed="${state.pokedexFilter === id}">${label}</button>`).join('')}
        </div>
        <label>Class
          <select data-action="pokedex-class">
            ${['All', ...CLASS_ORDER].map((c) => `<option value="${c}" ${state.pokedexClass === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="draft-body">
        <div class="draft-main">
          ${shown.length ? `<div class="mon-grid">${shown.map((sp) => renderCard(sp, getProgress(snap, sp.id), sp.id === inspected.id)).join('')}</div>` : '<p class="muted">No Pokémon match. Try another class or filter.</p>'}
        </div>
        ${renderDetail(inspected, getProgress(snap, inspected.id))}
      </div>
    `,
  });
}
