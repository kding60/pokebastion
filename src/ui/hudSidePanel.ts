import { getEvolutionTargets } from '../data/evolutions';
import { ARTIFACT_CATALOG } from '../data/items';
import { HELD_ITEMS, POKEMON_SPECIES, STRUCTURE_SPECS } from '../data/pokemon';
import {
  MAX_HELD_ITEMS,
  RARE_CANDY_COST,
  getBranchSpec,
  getHealCost,
  getRepairCost,
  getReviveCost,
  getStructureBuildCost,
} from '../engine/rules';
import type { ActiveUnit, GameSnapshot } from '../types';
import { renderBadgeIcon } from './hudBottomBar';
import { renderStatGrid } from './hudPopover';
import { renderBossText } from './hudTips';
import {
  HELD_ITEM_ICONS,
  RARITY_COLORS,
  TOOL_ICONS,
  TOOL_SHORT_NAME,
  escapeHtml,
  renderPokeIcon,
  renderRelicIcon,
  renderRuleText,
  renderTagChips,
  renderTargetPriorityControl,
  renderTypeBadge,
  speciesName,
} from './hudShared';
import { listSides } from './notices';
import {
  STAT_LABELS,
  formatStat,
  getItemBeneficiaries,
  type StatDelta,
} from './rewardInsight';
import {
  buildWaveIntel,
  findNextBossWave,
  getBossName,
  getBossSpriteId,
  getRunWaves,
  type EnemyIntel,
  type EnemyTraitId,
} from './waveIntel';

export type CombatStatTab = 'dealt' | 'taken' | 'healed';
export type PrepTab = 'build' | 'shop';
/** Which part of the panel is slid in on small screens. */
export type DrawerId = 'wave' | 'stats' | PrepTab;

export interface SidePanelState {
  combatStatTab: CombatStatTab;
  prepTab: PrepTab;
  drawer: DrawerId | null;
  /** Bag item waiting for the player to pick who holds it. */
  equipItemId: string | null;
}

const TRAIT_ICONS: Record<EnemyTraitId, string> = {
  ground: '',
  fly: '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M15 2c-5 0-8.5 1.5-10.5 5L1 8.5l3.2.6L5 14l2-3.2C11 10.5 14.5 8 15 2z"/></svg>',
  burrow:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1 4h14v2H1V4zm5.5 3h3v4H13l-5 4-5-4h3.5V7z"/></svg>',
  ranged:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9 1h6v6h-2V4.4l-7.6 7.6 1.6 1.6L5.6 15 1 10.4 2.4 9 4 10.6 11.6 3H9V1z"/></svg>',
  breaker:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 1h8v5H9.2v9H6.8V6H4V1z"/></svg>',
  rusher:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 2l6 6-6 6V2zm6 0l6 6-6 6V2z"/></svg>',
};

function formatStatNum(val: number): string {
  const n = Math.max(0, Math.round(val));
  if (n >= 100000) return `${Math.round(n / 1000)}K`;
  if (n >= 10000) return `${(n / 1000).toFixed(1)}K`;
  return n.toLocaleString();
}

// --- Wave intel ------------------------------------------------------------

function renderEnemyRow(enemy: EnemyIntel, wave: number): string {
  const traits = enemy.traits.filter((t) => t.id !== 'ground');
  const strong = enemy.strong.slice(0, 3);
  const label = [
    enemy.isBoss ? `Boss ${enemy.name}` : `${enemy.count} ${enemy.name}`,
    enemy.types.join(' and '),
    ...enemy.traits.map((t) => t.label),
    strong.length
      ? `${strong.map((m) => m.name).join(', ')} strong against it`
      : '',
  ]
    .filter(Boolean)
    .join(', ');
  return `
    <li class="intel-row ${enemy.isBoss ? 'is-boss' : ''}" tabindex="0" data-tip="enemy:${enemy.speciesId}:${wave}${enemy.isBoss ? ':boss' : ''}" aria-label="${escapeHtml(label)}">
      <span class="intel-sprite">${renderPokeIcon(enemy.spriteId)}<b>${enemy.isBoss ? 'Boss' : `×${enemy.count}`}</b></span>
      <span class="intel-main">
        <span class="intel-name">${escapeHtml(enemy.name)}</span>
        <span class="intel-types">${enemy.types.map(renderTypeBadge).join('')}</span>
      </span>
      <span class="intel-traits">${traits.map((t) => `<span class="trait trait-${t.id}">${TRAIT_ICONS[t.id]}${t.label}</span>`).join('')}</span>
      <span class="intel-strong">${strong.map((m) => renderPokeIcon(m.speciesId)).join('')}</span>
    </li>
  `;
}

/** Which sides to defend, and which one changes after this wave. */
function renderPortalLine({ portals }: GameSnapshot): string {
  if (portals.length === 0) return '';
  const closing = portals.filter((p) => p.closing);
  return `<p class="portal-line">Enemies come from: <b>${listSides(portals)}</b>.${closing.length ? ` The ${listSides(closing)} portal closes after this wave.` : ''}</p>`;
}

function renderWaveCard(snap: GameSnapshot): string {
  const waves = getRunWaves(snap.selectedMapId, snap.selectedDifficulty);
  const def = waves[snap.wave - 1];
  if (!def) return '';
  const intel = buildWaveIntel(
    def,
    snap.selectedDifficulty,
    snap.activeUnits.filter((u) => !u.fainted).map((u) => u.speciesId),
  );
  const inCombat = snap.phase === 'COMBAT';

  if (inCombat && snap.pendingSpawns) {
    const left = snap.pendingSpawns;
    const total = left.reduce((sum, s) => sum + s.count, 0);
    return `
      <section class="card sec-wave">
        <header class="card-head"><h2>Still to come</h2><span class="muted">${total}</span></header>
        ${total > 0 ? `<ul class="pending-list">${left.map((s) => `<li>${renderPokeIcon(s.speciesId)}×${s.count}</li>`).join('')}</ul>` : '<p class="muted">Everyone is on the board.</p>'}
      </section>
    `;
  }

  const nextBoss = findNextBossWave(waves.slice(0, snap.maxWaves), snap.wave);
  const bossSprite = nextBoss ? getBossSpriteId(nextBoss) : null;
  const anyStrong = intel.enemies.some((e) => e.strong.length > 0);

  return `
    <section class="card sec-wave">
      <header class="card-head">
        <h2>${inCombat ? 'In this wave' : intel.boss ? `Wave ${snap.wave}` : `Wave ${snap.wave}: ${escapeHtml(intel.title)}`}</h2>
        <span class="muted">${anyStrong ? 'Your counters' : `${intel.total} enemies`}</span>
      </header>
      ${
        intel.boss
          ? `<div class="boss-card">
              <div class="boss-card-head">${renderPokeIcon(intel.boss.speciesId, 'lg')}<div><span class="boss-kicker">Boss wave</span><strong>${escapeHtml(intel.boss.name)}</strong></div></div>
              ${renderBossText(intel.boss.id)}
            </div>`
          : ''
      }
      ${!inCombat && !intel.boss ? `<p class="wave-desc">${escapeHtml(intel.desc)}</p>` : ''}
      ${inCombat ? '' : renderPortalLine(snap)}
      <ul class="intel-list">${intel.enemies.map((e) => renderEnemyRow(e, snap.wave)).join('')}</ul>
      ${
        !inCombat && nextBoss && bossSprite && !intel.boss
          ? `<p class="next-boss" tabindex="0" data-tip="wave:${nextBoss.wave}">${renderPokeIcon(bossSprite)}<span>Boss at wave ${nextBoss.wave}: <b>${escapeHtml(getBossName(nextBoss))}</b></span></p>`
          : ''
      }
    </section>
  `;
}

/** What to do before the very first wave. */
function renderFirstSteps(snap: GameSnapshot): string {
  if (snap.wave !== 1) return '';
  return `
    <section class="card sec-steps">
      <header class="card-head"><h2>First steps</h2><button type="button" class="btn btn-xs" data-action="open-guide">Open the guide</button></header>
      <ol>
        <li>Enemies follow the dashed lines to your Core. Select a Pokémon, then a tile next to a line. Moving is free until the wave starts.</li>
        <li>Put a wall on a line: enemies walk round it, or stop to break it if the way round is long.</li>
        <li>The ★ on a portrait opens its specialisations, which change how it fights.</li>
      </ol>
    </section>
  `;
}

// --- Combat stats ----------------------------------------------------------

const STAT_TABS: Record<
  CombatStatTab,
  { label: string; title: string; value: (u: ActiveUnit) => number }
> = {
  dealt: {
    label: 'Dealt',
    title: 'Damage dealt',
    value: (u) => u.damageDealt ?? 0,
  },
  taken: {
    label: 'Taken',
    title: 'Damage taken',
    value: (u) => u.damageTaken ?? 0,
  },
  healed: {
    label: 'Healed',
    title: 'Healing done',
    value: (u) => u.healingDone ?? 0,
  },
};

/** Bars for each unit, biggest first. */
export function renderStatBars(
  units: readonly ActiveUnit[],
  tab: CombatStatTab,
): string {
  const { value } = STAT_TABS[tab];
  const sorted = [...units].sort((a, b) => value(b) - value(a));
  const max = Math.max(1, ...sorted.map(value));
  return `<ul class="stat-bars">${sorted
    .map((u) => {
      const val = value(u);
      return `
        <li class="${u.fainted ? 'is-fainted' : ''}">
          ${renderPokeIcon(u.speciesId)}
          <span class="stat-bar-name">${escapeHtml(speciesName(u.speciesId))}</span>
          <b>${formatStatNum(val)}</b>
          <span class="stat-bar"><span class="stat-fill-${tab}" style="width:${((val / max) * 100).toFixed(1)}%"></span></span>
        </li>`;
    })
    .join('')}</ul>`;
}

function renderStatsCard(snap: GameSnapshot, active: CombatStatTab): string {
  const tabs = (Object.keys(STAT_TABS) as CombatStatTab[])
    .map(
      (id) =>
        `<button type="button" role="tab" aria-selected="${id === active}" data-action="switch-stat-tab" data-id="${id}" title="${STAT_TABS[id].title}">${STAT_TABS[id].label}</button>`,
    )
    .join('');
  return `
    <section class="card sec-stats">
      <header class="card-head"><h2>${STAT_TABS[active].title}</h2><span class="muted">Wave ${snap.wave}</span></header>
      <div class="segmented" role="tablist" aria-label="Combat stats">${tabs}</div>
      ${renderStatBars(snap.activeUnits, active)}
    </section>
  `;
}

// --- Build -----------------------------------------------------------------

function renderBuildPalette(snap: GameSnapshot): string {
  const built = new Map<string, number>();
  for (const s of snap.structures) {
    if (!s.ruined) built.set(s.kind, (built.get(s.kind) ?? 0) + 1);
  }
  const buttons = Object.values(STRUCTURE_SPECS)
    .map((spec) => {
      const cost = getStructureBuildCost(spec.kind, built.get(spec.kind) ?? 0);
      const active = snap.selectedTool === spec.kind;
      return `
        <button type="button" class="tool-btn ${active ? 'is-active' : ''} ${snap.gold < cost ? 'is-unaffordable' : ''}" data-action="select-tool" data-id="${spec.kind}" data-tip="tool:${spec.kind}" aria-pressed="${active}">
          ${TOOL_ICONS[spec.kind]}
          <span class="tool-name">${escapeHtml(TOOL_SHORT_NAME[spec.kind])}</span>
          <span class="tool-cost">₽${cost}</span>
        </button>`;
    })
    .join('');

  const damaged = snap.structures.filter((s) => s.ruined || s.hp < s.maxHp);
  const repairCost = damaged.reduce(
    (sum, s) => sum + getRepairCost(s.kind, s.hp, s.maxHp),
    0,
  );
  return `
    <div class="tool-grid">${buttons}</div>
    ${
      repairCost > 0
        ? `<button type="button" class="btn btn-accent" data-action="repair-all" ${snap.gold >= repairCost ? '' : 'disabled'}>Repair all ${damaged.length} for ₽${repairCost}</button>`
        : ''
    }
  `;
}

// --- Shop ------------------------------------------------------------------

function shortDeltas(deltas: readonly StatDelta[]): string {
  return deltas
    .slice(0, 2)
    .map(
      (d) =>
        `${STAT_LABELS[d.key]} ${formatStat(d.key, d.before)} → ${formatStat(d.key, d.after)}`,
    )
    .join(', ');
}

function renderOffer(snap: GameSnapshot, itemId: string): string {
  const item = HELD_ITEMS[itemId];
  if (!item) return '';
  const soldOut = snap.shopPurchasedItemIds.includes(itemId);
  const best = soldOut ? undefined : getItemBeneficiaries(snap, itemId)[0];
  const color = item.rarity ? RARITY_COLORS[item.rarity] : 'inherit';
  return `
    <li class="offer ${soldOut ? 'is-sold' : ''}">
      <span class="item-icon" data-tip="item:${itemId}">${HELD_ITEM_ICONS[itemId] ?? ''}</span>
      <div class="offer-text">
        <b style="color:${color}">${escapeHtml(item.name)}</b>
        <span>${escapeHtml(item.desc)}</span>
        ${item.tags?.length ? `<span class="chip-row">${renderTagChips(item.tags)}</span>` : ''}
        ${best ? `<span class="offer-best">${renderPokeIcon(best.speciesId)}${best.deltas.length ? shortDeltas(best.deltas) : escapeHtml(best.reason ?? '')}</span>` : ''}
      </div>
      <button type="button" class="btn btn-buy" data-action="buy-item" data-id="${itemId}" ${soldOut || snap.gold < item.cost ? 'disabled' : ''} aria-label="${soldOut ? `${escapeHtml(item.name)} sold out` : `Buy ${escapeHtml(item.name)} for ₽${item.cost}`}">${soldOut ? 'Sold' : `₽${item.cost}`}</button>
    </li>
  `;
}

function renderBag(snap: GameSnapshot, equipItemId: string | null): string {
  if (snap.heldItemInventory.length === 0) return '';
  const chips = [...new Set(snap.heldItemInventory)]
    .map((id) => {
      const item = HELD_ITEMS[id];
      if (!item) return '';
      const count = snap.heldItemInventory.filter((i) => i === id).length;
      return `<button type="button" class="bag-item" data-action="pick-bag-item" data-id="${id}" data-tip="item:${id}" aria-pressed="${equipItemId === id}">${HELD_ITEM_ICONS[id] ?? ''}${escapeHtml(item.name)}${count > 1 ? ` ×${count}` : ''}</button>`;
    })
    .join('');
  const picked =
    equipItemId && snap.heldItemInventory.includes(equipItemId)
      ? HELD_ITEMS[equipItemId]
      : null;
  return `
    <div class="bag">
      <h3>Bag</h3>
      <div class="bag-items">${chips}</div>
      ${
        picked
          ? `<p class="bag-hint">Give ${escapeHtml(picked.name)} to</p>
             <div class="give-row">${snap.activeUnits
               .map((u) => {
                 const full = u.heldItems.length >= MAX_HELD_ITEMS;
                 const holds = u.heldItems.includes(picked.id);
                 const why = holds ? 'has one' : full ? 'full' : '';
                 return `<button type="button" class="give-btn" data-action="equip-item" data-unit="${u.uid}" data-id="${picked.id}" ${why ? 'disabled' : ''} aria-label="Give ${escapeHtml(picked.name)} to ${escapeHtml(speciesName(u.speciesId))}">${renderPokeIcon(u.speciesId)}<span>${why || escapeHtml(speciesName(u.speciesId))}</span></button>`;
               })
               .join('')}</div>`
          : '<p class="bag-hint muted">Pick an item to give it to a Pokémon.</p>'
      }
    </div>
  `;
}

function renderEvolveRows(snap: GameSnapshot): string {
  const rows = snap.activeUnits.flatMap((u) =>
    getEvolutionTargets(u.speciesId)
      .filter((id) => POKEMON_SPECIES[id])
      .map(
        (id) => `
          <li data-tip="species:${id}">
            ${renderPokeIcon(u.speciesId)}<span aria-hidden="true">→</span>${renderPokeIcon(id)}
            <span class="grow">${escapeHtml(speciesName(id))}</span>
            <button type="button" class="btn btn-buy" data-action="buy-rare-candy" data-unit="${u.uid}" data-id="${id}" ${snap.gold >= RARE_CANDY_COST ? '' : 'disabled'} aria-label="Evolve ${escapeHtml(speciesName(u.speciesId))} into ${escapeHtml(speciesName(id))} for ₽${RARE_CANDY_COST}">₽${RARE_CANDY_COST}</button>
          </li>`,
      ),
  );
  return rows.length
    ? `<h3>Rare Candy: evolve now</h3><ul class="shop-rows">${rows.join('')}</ul>`
    : '';
}

function renderCareRows(snap: GameSnapshot): string {
  const heal = getHealCost(snap.wave);
  const revive = getReviveCost(snap.wave);
  const rows = snap.activeUnits
    .filter((u) => u.fainted || u.hp < u.maxHp)
    .map((u) => {
      const cost = u.fainted ? revive : heal;
      const verb = u.fainted ? 'Revive' : 'Heal';
      return `
        <li>
          ${renderPokeIcon(u.speciesId)}
          <span class="grow">${escapeHtml(speciesName(u.speciesId))} <span class="muted">${u.fainted ? 'fainted' : `${Math.ceil(u.hp)}/${u.maxHp}`}</span></span>
          <button type="button" class="btn btn-buy" data-action="${u.fainted ? 'revive-unit' : 'heal-unit'}" data-id="${u.uid}" ${snap.gold >= cost ? '' : 'disabled'}>${verb} ₽${cost}</button>
        </li>`;
    });
  return rows.length
    ? `<h3>Team care</h3><ul class="shop-rows">${rows.join('')}</ul>`
    : '';
}

function renderShop(snap: GameSnapshot, equipItemId: string | null): string {
  const reroll = snap.shopRerollCost;
  return `
    ${
      snap.shopOfferItemIds.length
        ? `<ul class="offers">${snap.shopOfferItemIds.map((id) => renderOffer(snap, id)).join('')}</ul>`
        : '<p class="muted">Nothing in stock. New items arrive after the next wave.</p>'
    }
    ${reroll === undefined ? '' : `<button type="button" class="btn btn-accent" data-action="reroll-shop" ${snap.gold >= reroll ? '' : 'disabled'}>New stock for ₽${reroll}</button>`}
    ${renderBag(snap, equipItemId)}
    ${renderEvolveRows(snap)}
    ${renderCareRows(snap)}
  `;
}

// --- Panel -----------------------------------------------------------------

const DRAWER_TITLES: Record<DrawerId, string> = {
  wave: 'Next wave',
  build: 'Build',
  shop: 'Shop',
  stats: 'Damage',
};

/** Primary button plus drawer toggles; only shown on small screens. */
function renderRail(snap: GameSnapshot, state: SidePanelState): string {
  const ids: DrawerId[] =
    snap.phase === 'COMBAT'
      ? ['stats', 'wave']
      : snap.phase === 'REWARD'
        ? ['stats']
        : ['wave', 'build', 'shop'];
  const bag = snap.heldItemInventory.length;
  return `
    <div class="rail">
      ${snap.phase === 'PREP' ? `<button type="button" class="btn btn-primary" data-action="start-wave" aria-label="Start wave ${snap.wave}">Start</button>` : ''}
      ${ids
        .map(
          (id) =>
            `<button type="button" class="btn" data-action="toggle-drawer" data-id="${id}" aria-expanded="${state.drawer === id}">${id === 'wave' ? 'Wave' : DRAWER_TITLES[id]}${id === 'shop' && bag > 0 ? `<i class="count-dot">${bag}</i>` : ''}</button>`,
        )
        .join('')}
    </div>
  `;
}

// --- What the team does ------------------------------------------------------

/** The selected Pokémon: numbers right now, and what it specialises in. */
function renderSelectedUnit(snap: GameSnapshot, unit: ActiveUnit): string {
  const branch = getBranchSpec(unit.speciesId, unit.branchId);
  const badges = unit.statusBadges ?? [];
  return `
    <section class="card sec-team" data-key="unit-${unit.uid}">
      <header class="card-head"><h2>${escapeHtml(speciesName(unit.speciesId))}</h2><span class="muted">Selected</span></header>
      ${renderStatGrid(snap, unit)}
      ${branch ? `<p class="team-text"><b>${escapeHtml(branch.name)}</b> ${renderRuleText(branch.desc)}</p>` : ''}
      ${badges.length ? `<ul class="badge-list">${badges.map((b) => `<li class="${b.kind}">${renderBadgeIcon(b)} ${escapeHtml(b.desc)}</li>`).join('')}</ul>` : ''}
      ${renderTargetPriorityControl(unit)}
    </section>
  `;
}

/** Specialisations and relics at work, to read while the fight goes on. */
function renderTeamEffects(snap: GameSnapshot): string {
  const row = (icon: string, name: string, desc: string): string =>
    `<li>${icon}<p class="team-text"><b>${escapeHtml(name)}</b> ${renderRuleText(desc)}</p></li>`;
  const rows = [
    ...snap.activeUnits.flatMap((u) => {
      const branch = getBranchSpec(u.speciesId, u.branchId);
      return branch
        ? [row(renderPokeIcon(u.speciesId), branch.name, branch.desc)]
        : [];
    }),
    ...snap.artifacts.flatMap((id) => {
      const relic = ARTIFACT_CATALOG[id];
      return relic ? [row(renderRelicIcon(id), relic.name, relic.desc)] : [];
    }),
  ];
  if (rows.length === 0) return '';
  return `
    <section class="card sec-team" data-key="effects">
      <header class="card-head"><h2>Working for you</h2></header>
      <ul class="team-effects">${rows.join('')}</ul>
    </section>
  `;
}

function renderTeamCard(snap: GameSnapshot): string {
  const selected = snap.activeUnits.find((u) => u.uid === snap.selectedUnitUid);
  return selected
    ? renderSelectedUnit(snap, selected)
    : renderTeamEffects(snap);
}

export function renderSidePanelHtml(
  snap: GameSnapshot,
  state: SidePanelState,
): string {
  const parts: string[] = [];
  if (snap.phase === 'COMBAT') {
    parts.push(
      renderStatsCard(snap, state.combatStatTab),
      renderWaveCard(snap),
      renderTeamCard(snap),
    );
  } else if (snap.phase === 'REWARD') {
    parts.push(renderStatsCard(snap, state.combatStatTab));
  } else if (snap.phase === 'PREP') {
    const isShop = state.prepTab === 'shop';
    const bag = snap.heldItemInventory.length;
    parts.push(
      `<button type="button" class="btn btn-primary btn-wave" data-action="start-wave">Start wave ${snap.wave}</button>`,
      renderWaveCard(snap),
      isShop ? '' : renderFirstSteps(snap),
      `
        <section class="card sec-prep">
          <div class="segmented" role="tablist" aria-label="Prepare">
            <button type="button" role="tab" aria-selected="${!isShop}" data-action="prep-tab" data-id="build">Build</button>
            <button type="button" role="tab" aria-selected="${isShop}" data-action="prep-tab" data-id="shop">Shop${bag > 0 ? `<i class="count-dot" title="${bag} in your bag">${bag}</i>` : ''}</button>
          </div>
          <div class="prep-body" data-key="${state.prepTab}">
            ${isShop ? renderShop(snap, state.equipItemId) : renderBuildPalette(snap)}
          </div>
        </section>
      `,
    );
  }
  return `
    ${renderRail(snap, state)}
    <div class="side-body">
      <div class="drawer-head"><b>${state.drawer ? DRAWER_TITLES[state.drawer] : ''}</b><button type="button" class="btn btn-icon" data-action="toggle-drawer" data-id="${state.drawer ?? ''}" aria-label="Close panel">✕</button></div>
      ${parts.join('')}
      <p class="last-message" role="status" aria-live="polite">${escapeHtml(snap.statusMessage)}</p>
    </div>
  `;
}
