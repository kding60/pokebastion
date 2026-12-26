import { HELD_ITEMS } from '../../data/pokemon';
import { RUN_DIFFICULTY_BY_ID } from '../../data/waves';
import { ACHIEVEMENTS } from '../../engine/progression';
import { getBranchSpec } from '../../engine/rules';
import type { EggTier, GameSnapshot, RunMetaReward } from '../../types';
import { countBuildTags } from '../buildTags';
import { BUILD_TAG_INFO } from '../glossary';
import {
  HELD_ITEM_ICONS,
  escapeHtml,
  renderPokeIcon,
  renderRelicTile,
  speciesName,
} from '../hudShared';
import type { RunTally } from '../runTally';
import { renderEggProgress } from './eggs';

const TOP_DAMAGE = 5;

const EGG_NAMES: Record<EggTier, string> = {
  common: 'Common Egg',
  rare: 'Rare Egg',
  master: 'Master Egg',
};

function renderEarnings(reward: RunMetaReward): string {
  const eggs = (Object.keys(EGG_NAMES) as EggTier[])
    .filter((tier) => (reward.eggsEarned[tier] ?? 0) > 0)
    .map((tier) => {
      const n = reward.eggsEarned[tier];
      return `<li><b>${n}</b> ${EGG_NAMES[tier]}${n > 1 ? 's' : ''}</li>`;
    });
  const shards = Object.entries(reward.shardsBySpecies)
    .filter(([, n]) => n > 0)
    .sort(([, a], [, b]) => b - a)
    .map(
      ([id, n]) =>
        `<li>${renderPokeIcon(id)}<b>+${n}</b> ${escapeHtml(speciesName(id))} shards</li>`,
    );
  if (reward.universalShardsAwarded > 0) {
    shards.push(
      `<li><b>+${reward.universalShardsAwarded}</b> universal shards</li>`,
    );
  }
  const achievements = ACHIEVEMENTS.filter((a) =>
    reward.newAchievements.includes(a.id),
  ).map((a) => `<li><b>${escapeHtml(a.title)}</b> ${escapeHtml(a.desc)}</li>`);
  return `
    <section>
      <h2>Earned</h2>
      <ul class="earn-list">${eggs.join('')}${shards.join('')}</ul>
      ${achievements.length ? `<h2>Achievements</h2><ul class="earn-list">${achievements.join('')}</ul>` : ''}
      ${reward.eggProgress === undefined ? '' : renderEggProgress(reward.eggProgress, reward.eggProgressGained)}
      ${reward.firstClear ? '<p class="muted">First clear bonus included.</p>' : ''}
    </section>
  `;
}

function renderDamage(tally: RunTally): string {
  const top = [...tally.values()]
    .filter((t) => t.damage > 0)
    .sort((a, b) => b.damage - a.damage)
    .slice(0, TOP_DAMAGE);
  if (top.length === 0) return '';
  const max = top[0].damage;
  return `
    <section>
      <h2>Damage this run</h2>
      <ul class="stat-bars">${top
        .map(
          (t) => `
            <li>
              ${renderPokeIcon(t.speciesId)}
              <span class="stat-bar-name">${escapeHtml(speciesName(t.speciesId))}</span>
              <b>${Math.round(t.damage).toLocaleString()}</b>
              <span class="stat-bar"><span class="stat-fill-dealt" style="width:${((t.damage / max) * 100).toFixed(1)}%"></span></span>
            </li>`,
        )
        .join('')}</ul>
    </section>
  `;
}

function renderBuild(snap: GameSnapshot): string {
  const tags = countBuildTags(snap)
    .map(({ tag, count }) => {
      const info = BUILD_TAG_INFO[tag];
      return `<span class="build-chip" style="--c:${info.color}" data-tip="tag:${tag}" tabindex="0">${info.icon}${info.name} <b>${count}</b></span>`;
    })
    .join('');
  const units = snap.activeUnits
    .map((u) => {
      const branch = getBranchSpec(u.speciesId, u.branchId);
      const items = u.heldItems
        .filter((id) => HELD_ITEMS[id])
        .map(
          (id) =>
            `<span class="item-icon" data-tip="item:${id}">${HELD_ITEM_ICONS[id]}</span>`,
        )
        .join('');
      return `<li>${renderPokeIcon(u.speciesId, 'lg')}<span class="grow"><b>${escapeHtml(speciesName(u.speciesId))}</b><span class="muted">${escapeHtml(branch?.name ?? 'No specialisation')}</span></span>${items}</li>`;
    })
    .join('');
  const relics = [...snap.artifacts, ...snap.upgrades]
    .map(renderRelicTile)
    .join('');
  return `
    <section>
      <h2>Your build</h2>
      ${tags ? `<div class="chip-row">${tags}</div>` : ''}
      <ul class="final-team">${units}</ul>
      ${relics ? `<ul class="run-relics">${relics}</ul>` : ''}
    </section>
  `;
}

export function renderEndgameModal(
  snap: GameSnapshot,
  tally: RunTally,
): string {
  const won = snap.phase === 'VICTORY';
  const lost = snap.coreHp > 0 ? 'Run abandoned' : 'Defeat: the Core fell';
  const difficulty = RUN_DIFFICULTY_BY_ID[snap.selectedDifficulty].name;
  return `
    <div class="modal-card dialog endgame-dialog ${won ? 'is-won' : 'is-lost'}" data-key="endgame" role="dialog" aria-modal="true" aria-labelledby="modal-title-endgame" tabindex="-1">
      <header class="endgame-head">
        <h1 class="modal-title" id="modal-title-endgame">${won ? 'Victory: the Core stands' : lost}</h1>
        <p>${won ? `All ${snap.maxWaves} waves cleared` : `You reached wave ${snap.wave} of ${snap.maxWaves}`} on ${escapeHtml(difficulty)}, with ${snap.kills} ${snap.kills === 1 ? 'kill' : 'kills'}.</p>
      </header>
      <div class="endgame-body">
        <div class="endgame-col">
          ${snap.lastRunReward ? renderEarnings(snap.lastRunReward) : ''}
          ${renderDamage(tally)}
        </div>
        <div class="endgame-col">${renderBuild(snap)}</div>
      </div>
      <footer class="btn-row">
        <button type="button" class="btn btn-primary" data-action="retry-run" data-autofocus>${won ? 'Play again' : 'Try again'} with this draft</button>
        <button type="button" class="btn" data-action="new-draft">Draft a new team</button>
        <button type="button" class="btn" data-action="restart-run">Home</button>
      </footer>
    </div>
  `;
}
