import { BOSS_SPECS } from '../data/bosses';
import {
  ENEMY_SPECIES,
  HELD_ITEMS,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../data/pokemon';
import {
  getBranchSpec,
  getEffectiveStructureMaxHp,
  getStructurePower,
  getStructureBuildCost,
} from '../engine/rules';
import type { BossId, BuildTag, GameSnapshot, StructureKind } from '../types';
import { countBuildTags } from './buildTags';
import { BUILD_TAG_INFO, GLOSSARY, isGlossaryId } from './glossary';
import {
  REWARD_BY_ID,
  TOOL_SHORT_NAME,
  escapeHtml,
  renderClassBadge,
  renderPokeIcon,
  renderRarity,
  renderRelicIcon,
  renderRuleText,
  renderSpeciesTypeBadges,
  renderTagChips,
  renderTypeBadge,
  speciesName,
} from './hudShared';
import {
  STAT_LABELS,
  computeStats,
  formatStat,
  getItemBeneficiaries,
  type Beneficiary,
  type StatDelta,
} from './rewardInsight';
import { buildWaveIntel, getRunWaves, type EnemyIntel } from './waveIntel';

export function formatDelta(d: StatDelta): string {
  const cls = d.after >= d.before ? 'up' : 'down';
  return `<span class="delta ${cls}">${STAT_LABELS[d.key]} ${formatStat(d.key, d.before)} → <b>${formatStat(d.key, d.after)}</b></span>`;
}

export function renderBeneficiaryLine(b: Beneficiary): string {
  const detail = b.deltas.length
    ? b.deltas.map(formatDelta).join(' ')
    : escapeHtml(b.reason ?? '');
  return `<li>${renderPokeIcon(b.speciesId)}<span><b>${escapeHtml(b.name)}</b> ${detail}</span></li>`;
}

function head(title: string, right = '', icon = ''): string {
  return `<div class="tip-head">${icon}<b>${escapeHtml(title)}</b>${right ? `<span class="tip-right">${right}</span>` : ''}</div>`;
}

/** Structures whose effect grows with the act too, not only their HP. */
const GROWING_EFFECTS: ReadonlySet<StructureKind> = new Set([
  'flame_brazier',
  'berry_bush',
  'lightning_rod',
  'barrel',
]);

function toolTip(snap: GameSnapshot, kind: StructureKind): string {
  const spec = STRUCTURE_SPECS[kind];
  if (!spec) return '';
  const built = snap.structures.filter(
    (s) => s.kind === kind && !s.ruined,
  ).length;
  const cost = getStructureBuildCost(kind, built);
  const short = cost - snap.gold;
  const power = getStructurePower(snap.wave);
  const path = spec.blocksGround
    ? 'Blocks ground enemies'
    : spec.consumable
      ? 'Used up when it triggers'
      : 'Enemies walk through';
  return `
    ${head(TOOL_SHORT_NAME[kind], `<span class="gold">₽${cost}</span>`)}
    <p>${renderRuleText(spec.desc)}</p>
    <ul class="tip-facts">
      <li>${getEffectiveStructureMaxHp(kind, snap.artifacts, snap.wave)} HP</li>
      <li>${path}</li>
      ${power > 1 ? `<li>+${Math.round((power - 1) * 100)}% HP${GROWING_EFFECTS.has(kind) ? ' and effect' : ''} this act</li>` : ''}
      ${built > 0 ? `<li>${built} built</li>` : ''}
    </ul>
    ${short > 0 ? `<p class="tip-warn">Need ₽${short} more</p>` : ''}
  `;
}

function relicTip(id: string): string {
  const meta = REWARD_BY_ID[id];
  if (!meta) return '';
  return `
    ${head(meta.title, meta.rarity ? renderRarity(meta.rarity) : '', `<span class="tip-icon">${renderRelicIcon(id)}</span>`)}
    <p>${renderRuleText(meta.desc)}</p>
    ${meta.tags?.length ? `<div class="chip-row">${renderTagChips(meta.tags)}</div>` : ''}
  `;
}

function itemTip(snap: GameSnapshot, id: string): string {
  const item = HELD_ITEMS[id];
  if (!item) return '';
  const best = getItemBeneficiaries(snap, id).slice(0, 3);
  return `
    ${head(item.name, item.rarity ? renderRarity(item.rarity) : '')}
    <p>${renderRuleText(item.desc)}</p>
    ${item.tags?.length ? `<div class="chip-row">${renderTagChips(item.tags)}</div>` : ''}
    ${best.length ? `<ul class="tip-team">${best.map(renderBeneficiaryLine).join('')}</ul>` : ''}
  `;
}

function matchupLine(label: string, list: EnemyIntel['strong']): string {
  if (list.length === 0) return '';
  return `<li>${label} ${list.map((m) => `<b>${escapeHtml(m.name)}</b> ${m.multiplier}×`).join(', ')}</li>`;
}

function enemyTip(
  snap: GameSnapshot,
  wave: number,
  speciesId: string,
  isBoss: boolean,
): string {
  const spec = ENEMY_SPECIES[speciesId];
  if (!spec) return '';
  const def = getRunWaves(snap.selectedMapId, snap.selectedDifficulty)[
    wave - 1
  ];
  const enemy = def
    ? buildWaveIntel(
        def,
        snap.selectedDifficulty,
        snap.activeUnits.map((u) => u.speciesId),
      ).enemies.find((e) => e.speciesId === speciesId && e.isBoss === isBoss)
    : undefined;
  if (!enemy) return '';
  return `
    ${head(spec.name, enemy.isBoss ? 'Boss' : escapeHtml(spec.roleLabel))}
    <div class="chip-row">${enemy.types.map(renderTypeBadge).join('')}</div>
    <ul class="tip-facts">
      <li>${enemy.hp} HP</li><li>${enemy.atk} ATK</li>
      <li>${enemy.speed.toFixed(1)} tiles/s</li>
      <li class="gold">₽${enemy.bounty}</li>
    </ul>
    <ul class="tip-lines">
      ${enemy.traits.map((t) => `<li><b>${t.label}.</b> ${t.desc}</li>`).join('')}
      ${matchupLine('Strong against it:', enemy.strong)}
      ${matchupLine('Weak against it:', enemy.weak)}
    </ul>
  `;
}

export function renderBossText(id: BossId): string {
  const boss = BOSS_SPECS[id];
  return `
    <p><b>${escapeHtml(boss.mechanicName)}.</b> ${renderRuleText(boss.mechanicDesc)}</p>
    <p class="counterplay"><b>Counter:</b> ${renderRuleText(boss.counterplay)}</p>
  `;
}

function waveTip(snap: GameSnapshot, wave: number): string {
  const def = getRunWaves(snap.selectedMapId, snap.selectedDifficulty)[
    wave - 1
  ];
  if (!def) return '';
  const intel = buildWaveIntel(def, snap.selectedDifficulty, []);
  return `
    ${head(`Wave ${wave}: ${intel.title}`, `${intel.total} enemies`)}
    ${intel.boss ? `<p><b>${escapeHtml(intel.boss.name)}</b></p>${renderBossText(intel.boss.id)}` : ''}
    ${intel.boss ? '' : `<p>${escapeHtml(intel.desc)}</p>`}
    <ul class="tip-enemies">
      ${intel.enemies
        .map(
          (e) =>
            `<li>${renderPokeIcon(e.spriteId)}<span>${escapeHtml(e.name)}${e.isBoss ? ' (boss)' : ` ×${e.count}`}</span></li>`,
        )
        .join('')}
    </ul>
  `;
}

function tagTip(snap: GameSnapshot, tag: BuildTag): string {
  const info = BUILD_TAG_INFO[tag];
  if (!info) return '';
  const own = countBuildTags(snap).find((c) => c.tag === tag);
  return `
    ${head(`${info.name} build`, '', `<span class="tip-icon">${info.icon}</span>`)}
    <p>${escapeHtml(info.desc)}</p>
    ${own ? `<p class="muted">From ${own.sources.map(escapeHtml).join(', ')}.</p>` : ''}
  `;
}

function termTip(id: string): string {
  if (!isGlossaryId(id)) return '';
  const entry = GLOSSARY[id];
  return `
    ${head(entry.name, entry.kind === 'reaction' ? 'Reaction' : 'Status', `<span class="tip-icon">${entry.icon}</span>`)}
    <p>${escapeHtml(entry.effect)}</p>
    ${entry.detail ? `<p class="muted">${entry.detail}</p>` : ''}
  `;
}

function unitTip(snap: GameSnapshot, uid: string): string {
  const unit = snap.activeUnits.find((u) => u.uid === uid);
  const sp = unit ? POKEMON_SPECIES[unit.speciesId] : undefined;
  if (!unit || !sp) return '';
  const branch = getBranchSpec(unit.speciesId, unit.branchId);
  return `
    ${head(sp.name, branch ? escapeHtml(branch.name) : 'No specialisation')}
    <div class="chip-row">${renderClassBadge(sp.pokeClass)}${renderSpeciesTypeBadges(sp.id)}</div>
    <ul class="tip-facts">
      <li>${Math.max(0, Math.ceil(unit.hp))}/${unit.maxHp} HP</li>
      <li>${unit.effectiveAtk ?? sp.atk} ATK</li>
      <li>${unit.effectiveDef ?? sp.def} DEF</li>
      <li>Range ${unit.effectiveRange ?? sp.range}</li>
      <li>${Math.floor(unit.ult)}/${unit.ultMax} ult</li>
    </ul>
    ${unit.statusBadges?.length ? `<ul class="tip-lines">${unit.statusBadges.map((b) => `<li>${escapeHtml(b.desc)}</li>`).join('')}</ul>` : ''}
    <p class="muted">Double-click for details.</p>
  `;
}

export function renderSpeciesTip(snap: GameSnapshot, id: string): string {
  const sp = POKEMON_SPECIES[id];
  if (!sp) return '';
  const stats = computeStats(snap, {
    speciesId: id,
    branchId: null,
    heldItems: [],
    artifacts: snap.artifacts,
    upgrades: snap.upgrades,
  });
  return `
    ${head(speciesName(id))}
    <div class="chip-row">${renderClassBadge(sp.pokeClass)}${renderSpeciesTypeBadges(id)}</div>
    <ul class="tip-facts">
      <li>${stats.hp} HP</li><li>${stats.atk} ATK</li><li>${stats.def} DEF</li><li>Range ${stats.range}</li>
    </ul>
    <p>${renderRuleText(sp.passiveDesc)}</p>
  `;
}

/** Tooltip body for a `data-tip` key such as `tool:barrel` or `term:burn`. */
export function renderTip(snap: GameSnapshot, key: string): string {
  const [kind, id, extra, flag] = key.split(':');
  switch (kind) {
    case 'tool':
      return toolTip(snap, id as StructureKind);
    case 'relic':
      return relicTip(id);
    case 'item':
      return itemTip(snap, id);
    case 'enemy':
      return enemyTip(snap, Number(extra), id, flag === 'boss');
    case 'wave':
      return waveTip(snap, Number(id));
    case 'tag':
      return tagTip(snap, id as BuildTag);
    case 'term':
      return termTip(id);
    case 'unit':
      return unitTip(snap, id);
    case 'species':
      return renderSpeciesTip(snap, id);
    default:
      return '';
  }
}
