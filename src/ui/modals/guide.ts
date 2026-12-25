import {
  POKEMON_ELEMENT_TYPES,
  TYPE_CHART,
  TYPE_COLORS,
} from '../../engine/typeChart';
import {
  BUILD_TAGS,
  BUILD_TAG_INFO,
  GLOSSARY,
  REACTION_IDS,
  STATUS_IDS,
  type GlossaryId,
} from '../glossary';
import { escapeHtml, renderTypeBadge } from '../hudShared';
import { renderDialog } from './dialog';

export type GuideTab = 'statuses' | 'builds' | 'types' | 'basics';

export const GUIDE_TABS: Record<GuideTab, string> = {
  basics: 'Basics',
  statuses: 'Statuses and reactions',
  builds: 'Builds',
  types: 'Type chart',
};

function renderEntry(id: GlossaryId): string {
  const entry = GLOSSARY[id];
  return `<li style="--c:${entry.color}"><span class="guide-icon">${entry.icon}</span><div><h3>${entry.name}</h3><p>${escapeHtml(entry.effect)}</p>${entry.detail ? `<p class="muted">${entry.detail}</p>` : ''}</div></li>`;
}

function renderStatuses(): string {
  return `
    <h2>Statuses</h2>
    <ul class="guide-list">${STATUS_IDS.map(renderEntry).join('')}</ul>
    <h2>Reactions</h2>
    <p class="muted">Two statuses, or a status and the right attack type, set off a reaction.</p>
    <ul class="guide-list">${REACTION_IDS.map(renderEntry).join('')}</ul>
  `;
}

function renderBuilds(): string {
  return `
    <p>Specialisations, relics and held items carry build tags. The counts beside your relics show which build your team is turning into.</p>
    <ul class="guide-list">${BUILD_TAGS.map((tag) => {
      const info = BUILD_TAG_INFO[tag];
      return `<li style="--c:${info.color}"><span class="guide-icon">${info.icon}</span><div><h3>${info.name}</h3><p>${escapeHtml(info.desc)}</p></div></li>`;
    }).join('')}</ul>
  `;
}

const BASICS: ReadonlyArray<[string, string]> = [
  [
    'Protect the Core',
    'Enemies walk from the portals to the Pokémon Center. The run ends when the Core has no HP left.',
  ],
  [
    'Prep',
    'Build walls and traps, shop, specialise and place your Pokémon. Moving is free, and nothing happens until you start the wave.',
  ],
  [
    'Combat',
    'Select a Pokémon and click a tile to move it. Moves cost action points (AP), which come back with kills and cleared waves.',
  ],
  [
    'Ultimates',
    'Attacks fill the purple bar. When it is full, use the ultimate from the party bar or let it fire on its own. Cards that give charge can fill at most half the bar between two ultimates.',
  ],
  [
    'Rewards',
    'Every cleared wave offers one reward: an evolution, a recruit, an item or a relic.',
  ],
  [
    'Keys',
    'Space pauses. Escape cancels or closes. Right-click a Pokémon or structure for its actions.',
  ],
];

function renderBasics(): string {
  return `<dl class="guide-basics">${BASICS.map(([term, text]) => `<div><dt>${term}</dt><dd>${text}</dd></div>`).join('')}</dl>`;
}

function renderTypeChart(): string {
  const headerCells = POKEMON_ELEMENT_TYPES.map((defType) => {
    const abbr = defType.slice(0, 3).toUpperCase();
    const color = TYPE_COLORS[defType];
    return `<th scope="col" title="${escapeHtml(defType)}"><span class="type-abbr" style="--type-color:${color}">${abbr}</span></th>`;
  }).join('');

  const rows = POKEMON_ELEMENT_TYPES.map((atkType) => {
    const cells = POKEMON_ELEMENT_TYPES.map((defType) => {
      const raw = TYPE_CHART[atkType]?.[defType] ?? 1;
      if (raw === 2) {
        return `<td class="eff-cell eff-super" title="${escapeHtml(atkType)} → ${escapeHtml(defType)}: 1.5×">1.5×</td>`;
      }
      if (raw === 0.5) {
        return `<td class="eff-cell eff-resist" title="${escapeHtml(atkType)} → ${escapeHtml(defType)}: 0.5×">0.5×</td>`;
      }
      if (raw === 0) {
        return `<td class="eff-cell eff-immune" title="${escapeHtml(atkType)} → ${escapeHtml(defType)}: 0.35×">0.35×</td>`;
      }
      return `<td class="eff-cell eff-neutral" title="${escapeHtml(atkType)} → ${escapeHtml(defType)}: 1.0×">·</td>`;
    }).join('');
    return `<tr><th scope="row">${renderTypeBadge(atkType)}</th>${cells}</tr>`;
  }).join('');

  return `
    <p>Rows attack, columns defend. It applies to both sides. Against two types the effects combine: 2× when both are weak, 0.35× when both resist.</p>
    <ul class="type-legend">
      <li class="eff-super">1.5× strong</li>
      <li class="eff-resist">0.5× weak</li>
      <li class="eff-immune">0.35× barely any effect</li>
    </ul>
    <div class="type-chart-scroll" tabindex="0" role="region" aria-label="Type chart">
      <table class="type-chart-table">
        <thead><tr><th scope="col" class="type-chart-corner">Attack</th>${headerCells}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

const BODIES: Record<GuideTab, () => string> = {
  statuses: renderStatuses,
  builds: renderBuilds,
  types: renderTypeChart,
  basics: renderBasics,
};

export function renderGuideModal(tab: GuideTab): string {
  const tabs = (Object.keys(GUIDE_TABS) as GuideTab[])
    .map(
      (id) =>
        `<button type="button" role="tab" aria-selected="${id === tab}" data-action="guide-tab" data-id="${id}">${GUIDE_TABS[id]}</button>`,
    )
    .join('');
  return renderDialog({
    id: 'guide',
    title: 'Guide',
    closeAction: 'close-overlay',
    size: 'wide',
    body: `
      <div class="segmented" role="tablist" aria-label="Guide sections">${tabs}</div>
      <div class="guide-body" role="tabpanel" data-key="${tab}">${BODIES[tab]()}</div>
    `,
  });
}
