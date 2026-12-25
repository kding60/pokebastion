import { CLASS_MINOR_UPGRADES } from '../data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../data/items';
import { POKEMON_SPECIES, REWARD_POOL } from '../data/pokemon';
import { TARGET_PRIORITY_LABELS } from '../engine/combat';
import { getBranchCost } from '../engine/rules';
import {
  PokemonElementType,
  TYPE_COLORS,
  getSpeciesAttackType,
  getSpeciesTypes,
} from '../engine/typeChart';
import type {
  ActiveUnit,
  BuildTag,
  PokemonBranch,
  PokemonClass,
  PokemonRarity,
  PokemonSpecies,
  RewardOption,
  StructureKind,
} from '../types';
import {
  BUILD_TAG_INFO,
  GLOSSARY,
  splitRuleText,
  type GlossaryId,
} from './glossary';

export type ToolId = StructureKind;

export const SVG_PAUSE =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3.5 2.5h3v11h-3v-11zm6 0h3v11h-3v-11z"/></svg>';
export const SVG_PLAY =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2.5l9 5.5-9 5.5V2.5z"/></svg>';
export const SVG_SOUND_ON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 5.5h3l3.5-3v11L5 10.5H2v-5zm8.2-.2a4 4 0 0 1 0 5.4l-1-1a2.6 2.6 0 0 0 0-3.4l1-1zm2-2a6.6 6.6 0 0 1 0 9.4l-1-1a5.2 5.2 0 0 0 0-7.4l1-1z"/></svg>';
export const SVG_SOUND_OFF =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 5.5h3l3.5-3v11L5 10.5H2v-5zm8.3.4l1.4 1.4 1.4-1.4 1 1-1.4 1.4 1.4 1.4-1 1-1.4-1.4-1.4 1.4-1-1 1.4-1.4-1.4-1.4 1-1z"/></svg>';
export const SVG_SHAKE_ON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 2.5h6v11H5v-11zm1.5 1.5v8h3V4h-3zM2.8 5.2l-1.5 1.5L2.8 8.2 1.3 9.7l1.5 1.5.9-.9-.6-.6 1.5-1.5-1.5-1.5.6-.6-.9-.9zm10.4 0l-.9.9.6.6-1.5 1.5 1.5 1.5-.6.6.9.9 1.5-1.5-1.5-1.5 1.5-1.5-1.5-1.5z"/></svg>';
export const SVG_SHAKE_OFF =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 2.5h6v11H5v-11zm1.5 1.5v8h3V4h-3zM2.3 2.3l11.4 11.4-1 1L1.3 3.3l1-1z"/></svg>';
export const SVG_GITHUB =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

export const TOOL_SHORT_NAME: Record<ToolId, string> = {
  wood_wall: 'Barricade',
  stone_wall: 'Stone Wall',
  thorn_wall: 'Thorn Wall',
  flame_brazier: 'Flame Brazier',
  berry_bush: 'Berry Bush',
  tempo_shrine: 'Tempo Shrine',
  honey_trap: 'Honey Trap',
  lightning_rod: 'Lightning Rod',
  barrel: 'Bomb Barrel',
};

export const TOOL_ICONS: Record<ToolId, string> = {
  wood_wall: `<img src="assets/structures/wood_wall.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  stone_wall: `<img src="assets/structures/stone_wall.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  thorn_wall: `<img src="assets/structures/thorn_wall.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  flame_brazier: `<img src="assets/structures/flame_brazier.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  berry_bush: `<img src="assets/structures/berry_bush.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  tempo_shrine: `<img src="assets/structures/tempo_shrine.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  honey_trap: `<img src="assets/structures/honey_trap.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  lightning_rod: `<img src="assets/structures/lightning_rod.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
  barrel: `<img src="assets/structures/barrel.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`,
};

export const REWARD_BY_ID: Record<string, RewardOption> = Object.fromEntries([
  ...CLASS_MINOR_UPGRADES.map((u): [string, RewardOption] => [
    u.id,
    {
      id: u.id,
      kind: 'upgrade',
      title: u.title,
      desc: u.desc,
      targetClass: u.targetClass,
    },
  ]),
  ...REWARD_POOL.map((r): [string, RewardOption] => [r.id, r]),
]);

function getHeldItemIcon(id: string): string {
  const item = HELD_ITEM_CATALOG[id];
  if (!item) return '';
  return `<img src="assets/items/${item.spriteSlug}.png" width="20" height="20" style="image-rendering:pixelated" alt="" />`;
}

export const HELD_ITEM_ICONS: Record<string, string> = Object.fromEntries(
  Object.keys(HELD_ITEM_CATALOG).map((id) => [id, getHeldItemIcon(id)]),
);

const RELIC_ICONS: Record<string, string> = {
  fortification_core: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="3" width="10" height="10" fill="#8b949e"/><rect x="5" y="5" width="6" height="6" fill="#d29922"/></svg>`,
  temporal_gear: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="5" y="2" width="6" height="12" fill="#bc8cff"/><rect x="2" y="5" width="12" height="6" fill="#bc8cff"/><rect x="6" y="6" width="4" height="4" fill="#0d1117"/></svg>`,
  arcane_conduit: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="6" y="2" width="4" height="12" fill="#58a6ff"/><rect x="4" y="5" width="8" height="6" fill="#bc8cff"/><rect x="7" y="6" width="2" height="4" fill="#e6edf3"/></svg>`,
  commanders_insignia: `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="2" width="2" height="12" fill="#f7cc45"/><rect x="4" y="5" width="8" height="6" fill="#d29922"/><rect x="6" y="6" width="4" height="4" fill="#fde047"/></svg>`,
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function pct(cur: number, max: number): number {
  if (max <= 0) return 0;
  return Math.max(0, Math.min(100, (cur / max) * 100));
}

export function renderTypeBadge(type: PokemonElementType): string {
  const color = TYPE_COLORS[type] ?? '#64748b';
  return `<span class="type-badge" style="--type-color:${color}">${escapeHtml(type)}</span>`;
}

export function renderSpeciesTypeBadges(
  speciesId: string,
  includeMove = true,
): string {
  const types = getSpeciesTypes(speciesId);
  if (!includeMove) {
    return types.map(renderTypeBadge).join('');
  }
  const moveType = getSpeciesAttackType(speciesId);
  if (types.length === 1 && types[0] === moveType) {
    return renderTypeBadge(moveType);
  }
  return `${types.map(renderTypeBadge).join('')}<span class="move-type-pill">attacks with ${renderTypeBadge(moveType)}</span>`;
}

export function renderTargetPriorityControl(unit: ActiveUnit): string {
  const priority = unit.targetPriority ?? 'first';
  const label = TARGET_PRIORITY_LABELS[priority];
  return `
    <div class="target-priority-row">
      <span class="target-priority-label">Target:</span>
      <div class="target-priority-stepper">
        <button type="button" class="btn btn-xs target-step-btn" data-action="target-prev" data-id="${unit.uid}" aria-label="Previous targeting priority" title="Previous targeting priority">◀</button>
        <span class="target-priority-value">${escapeHtml(label)}</span>
        <button type="button" class="btn btn-xs target-step-btn" data-action="target-next" data-id="${unit.uid}" aria-label="Next targeting priority" title="Next targeting priority">▶</button>
      </div>
    </div>
  `;
}

export function renderPokeIcon(
  speciesId: string,
  size: 'sm' | 'lg' = 'sm',
): string {
  const px = size === 'lg' ? 40 : 28;
  const cls = size === 'lg' ? 'poke-icon-wrap lg' : 'poke-icon-wrap';
  return `
    <span class="${cls}" aria-hidden="true">
      <img src="assets/pokemon/${escapeHtml(speciesId)}/Normal.png" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" />
    </span>
  `;
}

interface SnowflakeAxis {
  label: string;
  getValue: (s: PokemonSpecies) => number;
  format: (v: number) => string;
}

const SNOWFLAKE_AXES: SnowflakeAxis[] = [
  { label: 'HP', getValue: (s) => s.maxHp, format: (v) => `${Math.round(v)}` },
  { label: 'ATK', getValue: (s) => s.atk, format: (v) => `${Math.round(v)}` },
  {
    label: 'SPD',
    getValue: (s) => (s.attackIntervalMs > 0 ? 1000 / s.attackIntervalMs : 0),
    format: (v) => `${v.toFixed(2)}/s`,
  },
  { label: 'RNG', getValue: (s) => s.range, format: (v) => `${v}` },
  { label: 'DEF', getValue: (s) => s.def, format: (v) => `${Math.round(v)}` },
];

const SNOWFLAKE_CX = 170;
const SNOWFLAKE_CY = 135;
const SNOWFLAKE_R_MAX = 80;

const pt = (r: number, angle: number): [number, number] => [
  SNOWFLAKE_CX + r * Math.cos(angle),
  SNOWFLAKE_CY + r * Math.sin(angle),
];

const ALL_SPECIES = Object.values(POKEMON_SPECIES);
const SNOWFLAKE_BOUNDS = SNOWFLAKE_AXES.map((ax) => {
  let min = Infinity;
  let max = -Infinity;
  for (const s of ALL_SPECIES) {
    const v = ax.getValue(s);
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return { min, max };
});

const SNOWFLAKE_STEP = (2 * Math.PI) / SNOWFLAKE_AXES.length;

const SNOWFLAKE_GRID_SVG =
  [0.25, 0.5, 0.75, 1.0]
    .map((frac) => {
      const pts = SNOWFLAKE_AXES.map((_, i) => {
        const [x, y] = pt(
          SNOWFLAKE_R_MAX * frac,
          -Math.PI / 2 + i * SNOWFLAKE_STEP,
        );
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="#30363d" stroke-width="1" />`;
    })
    .join('') +
  SNOWFLAKE_AXES.map((_, i) => {
    const [x, y] = pt(SNOWFLAKE_R_MAX, -Math.PI / 2 + i * SNOWFLAKE_STEP);
    return `<line x1="${SNOWFLAKE_CX}" y1="${SNOWFLAKE_CY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#30363d" stroke-width="1" />`;
  }).join('');

export function renderDraftSnowflake(sp: PokemonSpecies): string {
  const normalize = (val: number, min: number, max: number): number =>
    max <= min ? 0.625 : 0.25 + 0.75 * ((val - min) / (max - min));

  const spPoints: string[] = [];
  const spDots: string[] = [];
  const labels: string[] = [];

  SNOWFLAKE_AXES.forEach((ax, i) => {
    const { min, max } = SNOWFLAKE_BOUNDS[i];
    const raw = ax.getValue(sp);

    const angle = -Math.PI / 2 + i * SNOWFLAKE_STEP;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    const [spX, spY] = pt(SNOWFLAKE_R_MAX * normalize(raw, min, max), angle);
    spPoints.push(`${spX.toFixed(1)},${spY.toFixed(1)}`);
    spDots.push(
      `<circle cx="${spX.toFixed(1)}" cy="${spY.toFixed(1)}" r="3.2" fill="${escapeHtml(sp.color)}" stroke="#0d1117" stroke-width="1" />`,
    );

    const [lx, ly] = pt(SNOWFLAKE_R_MAX + 22, angle);
    const anchor = Math.abs(cos) < 0.1 ? 'middle' : cos > 0 ? 'start' : 'end';
    const labelY = i === 0 ? ly - 12 : sin > 0.5 ? ly - 1 : ly - 4;
    const valY = i === 0 ? ly + 4 : sin > 0.5 ? ly + 15 : ly + 12;

    labels.push(
      `<text x="${lx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="${anchor}" fill="#8b949e" font-size="11" font-weight="700">${ax.label}</text>`,
      `<text x="${lx.toFixed(1)}" y="${valY.toFixed(1)}" text-anchor="${anchor}" fill="#e6edf3" font-size="13" font-weight="700">${escapeHtml(ax.format(raw))}</text>`,
    );
  });

  const color = escapeHtml(sp.color);
  return `
    <div class="snowflake-wrap">
      <svg class="snowflake-svg" viewBox="0 0 340 270" role="img" aria-label="${escapeHtml(sp.name)} stat comparison radar">
        ${SNOWFLAKE_GRID_SVG}
        <polygon points="${spPoints.join(' ')}" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="2" />
        ${spDots.join('')}
        ${labels.join('')}
      </svg>
    </div>
  `;
}

const ICON = (body: string): string =>
  `<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="${body}"/></svg>`;

export const CLASS_ICONS: Record<PokemonClass, string> = {
  Defender: ICON(
    'M8 1 2.5 3v4.5c0 3.4 2.2 6.2 5.5 7.5 3.3-1.3 5.5-4.1 5.5-7.5V3L8 1z',
  ),
  Brawler: ICON(
    'M3 6V4.5a1 1 0 0 1 2 0V3.6a1.1 1.1 0 0 1 2.2 0V3.4a1.1 1.1 0 0 1 2.2 0v.4a1.1 1.1 0 0 1 2.1.4V6l1.5 1.4V10l-2 2.4V14H5v-1.7L3 10V6z',
  ),
  Marksman: ICON(
    'M7.2 1h1.6v2.1a5 5 0 0 1 4.1 4.1H15v1.6h-2.1a5 5 0 0 1-4.1 4.1V15H7.2v-2.1a5 5 0 0 1-4.1-4.1H1V7.2h2.1a5 5 0 0 1 4.1-4.1V1zM8 4.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8zM8 6.8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z',
  ),
  Blaster: ICON(
    'M8 0l1.7 4.4L14 2.5l-1.9 4.2L16 8l-3.9 1.4L14 13.5l-4.3-1.9L8 16l-1.7-4.4L2 13.5l1.9-4.1L0 8l3.9-1.3L2 2.5l4.3 1.9L8 0z',
  ),
  Support: ICON('M6 2h4v4h4v4h-4v4H6v-4H2V6h4V2z'),
  Specialist: ICON('M8 1l7 7-7 7-7-7 7-7zm0 3.4L4.4 8 8 11.6 11.6 8 8 4.4z'),
};

const GEM_ICON =
  '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M4 2h8v2h2v4h-2v2h-2v2H9v2H7v-2H6v-2H4V8H2V4h2z"/><path fill="#fff" opacity=".45" d="M4 4h4v2H6v2H4z"/></svg>';

/**
 * Relics have no sprites on disk, so draw one from what the relic is about:
 * its own icon, its build, the class it targets, or a gem in its rarity colour.
 */
export function renderRelicIcon(id: string): string {
  const own = RELIC_ICONS[id];
  if (own) return own;
  const meta = REWARD_BY_ID[id];
  const tag = (meta?.tags ?? ARTIFACT_CATALOG[id]?.tags)?.[0];
  if (tag) return BUILD_TAG_INFO[tag].icon;
  const targetClass = meta?.targetClass ?? ARTIFACT_CATALOG[id]?.targetClass;
  const rarity = meta?.rarity ?? ARTIFACT_CATALOG[id]?.rarity ?? 'Common';
  return `<span class="relic-glyph" style="color:${RARITY_COLORS[rarity]}">${targetClass ? CLASS_ICONS[targetClass] : GEM_ICON}</span>`;
}

/** Relic tile with initials, because relics of one build share their icon. */
export function renderRelicTile(id: string): string {
  const title = REWARD_BY_ID[id]?.title ?? id;
  const initials = title
    .split(/[\s-]+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
  return `<li class="relic-tile" tabindex="0" data-tip="relic:${escapeHtml(id)}" aria-label="${escapeHtml(title)}">${renderRelicIcon(id)}<i aria-hidden="true">${escapeHtml(initials)}</i></li>`;
}

export const RARITY_COLORS: Record<PokemonRarity, string> = {
  Common: '#b8c4d4',
  Uncommon: '#4ade80',
  Rare: '#6cb0ff',
  Epic: '#c792ff',
  Legendary: '#fde047',
};

export function renderRarity(rarity: PokemonRarity): string {
  return `<span class="rarity" style="--c:${RARITY_COLORS[rarity]}">${rarity}</span>`;
}

export function renderClassBadge(cls: PokemonClass): string {
  return `<span class="class-badge">${CLASS_ICONS[cls]}${cls}</span>`;
}

export function renderTagChips(
  tags: readonly BuildTag[] | undefined,
  opts: { focusable?: boolean } = {},
): string {
  return (tags ?? [])
    .map((tag) => {
      const info = BUILD_TAG_INFO[tag];
      return `<span class="build-chip" style="--c:${info.color}" data-tip="tag:${tag}" ${opts.focusable ? 'tabindex="0"' : ''}>${info.icon}${info.name}</span>`;
    })
    .join('');
}

export function renderTerm(id: GlossaryId, text?: string): string {
  const entry = GLOSSARY[id];
  return `<span class="term" style="--c:${entry.color}" data-tip="term:${id}">${entry.icon}${escapeHtml(text ?? entry.name)}</span>`;
}

/** Escaped rules text with glossary words shown as icon + coloured term. */
export function renderRuleText(text: string): string {
  return splitRuleText(text)
    .map((part) =>
      part.term ? renderTerm(part.term, part.text) : escapeHtml(part.text),
    )
    .join('');
}

const SPECIAL_LABELS: Record<NonNullable<PokemonBranch['special']>, string> = {
  burn_spread: 'Burn spread',
  chain_hit: 'Chain hit',
  lifesteal: 'Lifesteal',
  slow_hit: 'Slowing hits',
  thorns: 'Thorns',
  crit_boost: 'Crits',
};

/** Stat changes of a specialisation, for branches whose text leaves them out. */
export function getBranchStatChips(b: PokemonBranch): string[] {
  if (/\d/.test(b.desc)) return [];
  const pct = (mult: number): string => {
    const delta = Math.round((mult - 1) * 100);
    return `${delta > 0 ? '+' : ''}${delta}%`;
  };
  const chips: string[] = [];
  if (b.atkMult) chips.push(`${pct(b.atkMult)} ATK`);
  if (b.hpMult) chips.push(`${pct(b.hpMult)} HP`);
  if (b.defBonus) chips.push(`${b.defBonus > 0 ? '+' : ''}${b.defBonus} DEF`);
  if (b.rangeBonus) {
    chips.push(`${b.rangeBonus > 0 ? '+' : ''}${b.rangeBonus} range`);
  }
  if (b.attackIntervalMult) {
    chips.push(`${pct(1 / b.attackIntervalMult)} attack speed`);
  }
  if (b.ultMult) chips.push(`${pct(b.ultMult)} ult power`);
  if (b.special) chips.push(SPECIAL_LABELS[b.special]);
  return chips;
}

export function renderBranchCards(
  sp: PokemonSpecies,
  opts: {
    activeBranchId?: string | null;
    unitUid?: string;
    canSpecialize?: boolean;
    gold?: number;
  } = {},
): string {
  const { activeBranchId = null, unitUid, canSpecialize, gold = 0 } = opts;
  return `<div class="branch-cards">${sp.branches
    .map((b, idx) => {
      const chosen = activeBranchId === b.id;
      const passed = activeBranchId !== null && !chosen;
      const cost = getBranchCost(sp.id, idx);
      const chips = getBranchStatChips(b);
      let footer = '';
      if (unitUid && chosen) {
        footer = '<span class="branch-state">✓ Active</span>';
      } else if (unitUid && !passed && canSpecialize) {
        const short = cost - gold;
        footer = `<button type="button" class="btn btn-accent" data-action="specialize-unit" data-unit="${unitUid}" data-id="${escapeHtml(b.id)}" ${short > 0 ? 'disabled' : ''}>${short > 0 ? `₽${cost}, need ₽${short} more` : `Choose for ₽${cost}`}</button>`;
      } else if (unitUid && !passed) {
        footer = `<span class="branch-state">₽${cost} during prep</span>`;
      }
      return `
        <article class="branch-card ${chosen ? 'is-chosen' : ''} ${passed ? 'is-passed' : ''}">
          <h3>${escapeHtml(b.name)}</h3>
          ${b.tags?.length ? `<div class="chip-row">${renderTagChips(b.tags, { focusable: true })}</div>` : ''}
          <p>${renderRuleText(b.desc)}</p>
          ${chips.length ? `<div class="chip-row">${chips.map((c) => `<span class="stat-chip">${escapeHtml(c)}</span>`).join('')}</div>` : ''}
          ${footer}
        </article>
      `;
    })
    .join('')}</div>`;
}

export function renderKit(
  sp: Pick<PokemonSpecies, 'passiveDesc' | 'basicDesc' | 'ultName' | 'ultDesc'>,
): string {
  return `
    <dl class="kit">
      <div><dt>Passive</dt><dd>${renderRuleText(sp.passiveDesc)}</dd></div>
      <div><dt>Attack</dt><dd>${renderRuleText(sp.basicDesc)}</dd></div>
      <div><dt>${escapeHtml(sp.ultName)}</dt><dd>${renderRuleText(sp.ultDesc)}</dd></div>
    </dl>
  `;
}

export function speciesName(id: string): string {
  return POKEMON_SPECIES[id]?.name ?? id;
}
