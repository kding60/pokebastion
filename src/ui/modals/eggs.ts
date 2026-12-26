import { POKEMON_SPECIES } from '../../data/pokemon';
import {
  EGG_DUPLICATE_SHARDS,
  EGG_HATCH_RATES,
  EGG_PROGRESS_PER_EGG,
} from '../../engine/progression';
import type {
  EggHatchResult,
  EggTier,
  GameSnapshot,
  PokemonRarity,
} from '../../types';
import { RARITY_COLORS, escapeHtml, pct, renderRarity } from '../hudShared';
import { renderDialog } from './dialog';

export const EGG_TIER_META: Record<
  EggTier,
  { label: string; primaryColor: string; spotColor: string }
> = {
  common: {
    label: 'Common Egg',
    primaryColor: '#cbd5e1',
    spotColor: '#64748b',
  },
  rare: {
    label: 'Rare Egg',
    primaryColor: '#58a6ff',
    spotColor: '#1d4ed8',
  },
  master: {
    label: 'Master Egg',
    primaryColor: '#bc8cff',
    spotColor: '#f7cc45',
  },
};

export function renderEggSvg(tier: EggTier, cls = 'egg-svg'): string {
  const meta = EGG_TIER_META[tier];
  return `
    <svg class="${cls}" viewBox="0 0 32 38" aria-hidden="true">
      <path d="M16 3C10 3 5 13 5 22c0 7.5 4.8 13 11 13s11-5.5 11-13C27 13 22 3 16 3z" fill="${meta.primaryColor}" stroke="#0d1117" stroke-width="2"/>
      <ellipse cx="12" cy="15" rx="3" ry="4" fill="${meta.spotColor}" opacity="0.65"/>
      <circle cx="20" cy="22" r="2.6" fill="${meta.spotColor}" opacity="0.65"/>
      <circle cx="13" cy="27" r="2" fill="${meta.spotColor}" opacity="0.5"/>
      <path d="M11 9c1.5-2.5 3.2-3.5 5-3.5" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>
    </svg>
  `;
}

const RARITIES: readonly PokemonRarity[] = [
  'Common',
  'Uncommon',
  'Rare',
  'Epic',
  'Legendary',
];

/** "Uncommon to Epic", from the actual hatch rates. */
function getRarityRange(tier: EggTier): string {
  const possible = RARITIES.filter((r) => EGG_HATCH_RATES[tier][r] > 0);
  const first = possible[0];
  const last = possible[possible.length - 1];
  return first === last ? `Always ${first}` : `${first} to ${last}`;
}

function renderHatchRatesInfoHtml(): string {
  const tiers: EggTier[] = ['common', 'rare', 'master'];
  const rarities = RARITIES.filter((r) =>
    tiers.some((tier) => EGG_HATCH_RATES[tier][r] > 0),
  );

  const rowsHtml = rarities
    .map((rarity) => {
      const cells = tiers
        .map((tier) => {
          const rate = EGG_HATCH_RATES[tier][rarity];
          return `<td class="${rate === 0 ? 'is-zero' : ''}">${rate > 0 ? `${rate}%` : '—'}</td>`;
        })
        .join('');
      return `
        <tr>
          <td>${renderRarity(rarity)}</td>
          ${cells}
          <td>+${EGG_DUPLICATE_SHARDS[rarity]} shards</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="hatch-rates-panel">
      <div class="muted">
        An egg first rolls a rarity, then picks a Pokémon of that rarity you do not own yet. Once you own them all, you get shards for one of them instead.
      </div>
      <div class="hatch-table-wrap">
        <table class="hatch-rates-table">
          <thead>
            <tr>
              <th>Rarity</th>
              <th>Common Egg</th>
              <th>Rare Egg</th>
              <th>Master Egg</th>
              <th>If you own them all</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/** How close the player is to the egg that every run counts towards. */
export function renderEggProgress(points: number, gained = 0): string {
  const left = EGG_PROGRESS_PER_EGG - points;
  return `
    <div class="egg-progress">
      <span>${gained > 0 ? `+${gained} towards your next Common Egg. ` : ''}Reach ${left} more ${left === 1 ? 'wave' : 'waves'} in any run to earn ${gained > 0 ? 'it' : 'a Common Egg'}.</span>
      <div class="shard-bar" role="progressbar" aria-label="Progress to the next Common Egg" aria-valuenow="${points}" aria-valuemin="0" aria-valuemax="${EGG_PROGRESS_PER_EGG}"><span style="width:${pct(points, EGG_PROGRESS_PER_EGG)}%"></span></div>
    </div>
  `;
}

export function renderEggsModal(
  snap: GameSnapshot | null,
  showRates: boolean,
): string {
  const eggs = snap?.eggs ?? { common: 0, rare: 0, master: 0 };
  const cards = (['common', 'rare', 'master'] as EggTier[])
    .map((tier) => {
      const meta = EGG_TIER_META[tier];
      const count = eggs[tier] ?? 0;
      return `
        <li class="egg-card ${count > 0 ? '' : 'is-none'}">
          ${renderEggSvg(tier)}
          <h2>${meta.label}</h2>
          <p class="muted">${getRarityRange(tier)}</p>
          <button type="button" class="btn ${count > 0 ? 'btn-primary' : ''}" data-action="hatch-egg" data-id="${tier}" ${count > 0 ? '' : 'disabled'}>${count > 0 ? `Hatch 1 of ${count}` : 'None yet'}</button>
        </li>
      `;
    })
    .join('');

  return renderDialog({
    id: 'eggs',
    title: showRates ? 'Hatch rates' : 'Eggs',
    closeAction: 'close-overlay',
    actions: `<button type="button" class="btn" data-action="toggle-hatch-rates" aria-pressed="${showRates}">${showRates ? 'Back to eggs' : 'Hatch rates'}</button>`,
    body: showRates
      ? renderHatchRatesInfoHtml()
      : `<ul class="egg-grid">${cards}</ul>${renderEggProgress(snap?.eggProgress ?? 0)}`,
  });
}

export function renderHatchRevealModal(
  snap: GameSnapshot | null,
  result: EggHatchResult,
  hatchSeq: number,
): string {
  const name = escapeHtml(
    POKEMON_SPECIES[result.speciesId]?.name ?? result.speciesId,
  );
  const left = snap?.eggs?.[result.eggTier] ?? 0;
  const gains = [
    result.shardsAwarded > 0 ? `+${result.shardsAwarded} ${name} shards` : '',
    result.universalShardsAwarded > 0
      ? `+${result.universalShardsAwarded} universal shards`
      : '',
  ].filter(Boolean);
  return `
    <div class="modal-card dialog compact hatch-dialog" data-key="hatch-${hatchSeq}" style="--c:${RARITY_COLORS[result.rarity]}" role="dialog" aria-modal="true" aria-labelledby="modal-title-hatch" tabindex="-1">
      <div class="hatch-stage">
        <div class="hatch-egg-wobble" aria-hidden="true">${renderEggSvg(result.eggTier, 'egg-svg hatch-egg-svg')}</div>
        <div class="hatch-flash" aria-hidden="true"></div>
        <div class="hatch-pokemon-reveal">
          <div class="hatch-glow"></div>
          <img class="hatch-pokemon-sprite" src="assets/pokemon/${escapeHtml(result.speciesId)}/Normal.png" alt="" width="80" height="80" />
        </div>
      </div>
      <div class="hatch-info">
        <h1 class="modal-title" id="modal-title-hatch">${name}</h1>
        <p>${renderRarity(result.rarity)}${result.wasNewUnlock ? ' <b class="hatch-new">New: you can draft it now</b>' : ''}</p>
        ${gains.length ? `<p>${gains.join(', ')}</p>` : ''}
      </div>
      <footer class="btn-row">
        ${left > 0 ? `<button type="button" class="btn btn-primary" data-action="hatch-another">Hatch another (${left} left)</button>` : ''}
        <button type="button" class="btn" data-action="close-overlay">Close</button>
      </footer>
    </div>
  `;
}
