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
  pct,
  renderPokeIcon,
  renderRelicTile,
  speciesName,
} from '../hudShared';
import type { RunTally } from '../runTally';
import {
  getBossName,
  getBossSpriteId,
  getRunWaves,
  isBossWave,
} from '../waveIntel';
import { EGG_TIER_META, renderEggProgress, renderEggSvg } from './eggs';
import { canAfford, getProgress } from './pokedex';

const EGG_TIERS: readonly EggTier[] = ['common', 'rare', 'master'];

const SVG_SHARD =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="#f7cc45" d="M8 1l5 5.5L8 15 3 6.5z"/><path fill="#fff" opacity=".5" d="M8 1L3 6.5h5z"/></svg>';

/** One bar per wave, with the bosses on it, up to where the run ended. */
function renderRunTrack(snap: GameSnapshot, won: boolean): string {
  const waves = getRunWaves(snap.selectedMapId, snap.selectedDifficulty).slice(
    0,
    snap.maxWaves,
  );
  const bosses = waves.filter(isBossWave);
  const isCleared = (wave: number): boolean => won || wave < snap.wave;
  const beaten = bosses.filter((def) => isCleared(def.wave)).length;
  const steps = waves
    .map((def) => {
      const state = isCleared(def.wave)
        ? 'is-done'
        : def.wave === snap.wave
          ? 'is-end'
          : '';
      const sprite = isBossWave(def) ? getBossSpriteId(def) : null;
      const boss = sprite
        ? `<span class="track-boss" title="Wave ${def.wave}: ${escapeHtml(getBossName(def))}">${renderPokeIcon(sprite)}</span>`
        : '';
      return `<span class="track-step ${state}">${boss}</span>`;
    })
    .join('');
  const cleared = won ? waves.length : snap.wave - 1;
  return `<div class="run-track" role="img" aria-label="${cleared} of ${waves.length} waves cleared, ${beaten} of ${bosses.length} bosses beaten">${steps}</div>`;
}

interface FinalUnit {
  speciesId: string;
  branchId: string | null;
  heldItems: string[];
  damage: number;
  /** Where a Pokémon is that fought but does not stand on the board. */
  note: string;
}

/** Everyone who fought in the run, the strongest first. */
export function getFinalTeam(
  snap: Pick<GameSnapshot, 'activeUnits' | 'reserve'>,
  tally: RunTally,
): FinalUnit[] {
  const activeUids = new Set(snap.activeUnits.map((u) => u.uid));
  const active = snap.activeUnits.map((u) => ({
    speciesId: u.speciesId,
    branchId: u.branchId,
    heldItems: u.heldItems,
    damage: tally.get(u.uid)?.damage ?? 0,
    note: '',
  }));
  const others = [...tally]
    .filter(([uid, { damage }]) => damage > 0 && !activeUids.has(uid))
    .map(([uid, { speciesId, damage }]) => {
      const member = snap.reserve.find((r) => r.uid === uid);
      return {
        speciesId: member?.speciesId ?? speciesId,
        branchId: member?.branchId ?? null,
        heldItems: [],
        damage,
        note: member ? 'In reserve' : 'Left the team',
      };
    });
  return [...active, ...others].sort((a, b) => b.damage - a.damage);
}

function renderTeam(snap: GameSnapshot, tally: RunTally): string {
  const team = getFinalTeam(snap, tally);
  const max = Math.max(0, ...team.map((u) => u.damage));
  const rows = team
    .map((u) => {
      const details = [getBranchSpec(u.speciesId, u.branchId)?.name, u.note]
        .filter(Boolean)
        .join(', ');
      const items = u.heldItems
        .filter((id) => HELD_ITEMS[id])
        .map(
          (id) =>
            `<span class="item-icon" data-tip="item:${id}" tabindex="0" aria-label="${escapeHtml(HELD_ITEMS[id].name)}">${HELD_ITEM_ICONS[id]}</span>`,
        )
        .join('');
      return `
        <li>
          ${renderPokeIcon(u.speciesId, 'lg')}
          <span class="final-name"><b>${escapeHtml(speciesName(u.speciesId))}</b>${details ? ` <span class="muted">${escapeHtml(details)}</span>` : ''}</span>
          <span class="final-items">${items}</span>
          ${
            max > 0
              ? `<b class="final-damage">${Math.round(u.damage).toLocaleString()}</b>
          <span class="stat-bar"><span class="stat-fill-dealt" style="width:${pct(u.damage, max).toFixed(1)}%"></span></span>`
              : ''
          }
        </li>`;
    })
    .join('');
  const tags = countBuildTags(snap)
    .map(({ tag, count }) => {
      const info = BUILD_TAG_INFO[tag];
      return `<span class="build-chip" style="--c:${info.color}" data-tip="tag:${tag}" tabindex="0">${info.icon}${info.name} <b>${count}</b></span>`;
    })
    .join('');
  const relics = [...snap.artifacts, ...snap.upgrades]
    .map(renderRelicTile)
    .join('');
  return `
    <section>
      <header class="card-head">
        <h2>Your team</h2>
        ${max > 0 ? '<span class="muted">Damage this run</span>' : ''}
      </header>
      <ul class="final-team ${max > 0 ? '' : 'has-no-damage'}">${rows}</ul>
      ${tags ? `<div class="final-extra"><h3>Build</h3><div class="chip-row">${tags}</div></div>` : ''}
      ${relics ? `<div class="final-extra"><h3>Relics</h3><ul class="chip-row">${relics}</ul></div>` : ''}
    </section>
  `;
}

function renderEarned(opts: {
  icon: string;
  name: string;
  gain: number;
  body: string;
  isReady?: boolean;
}): string {
  return `
    <li class="${opts.isReady ? 'is-ready' : ''}">
      ${opts.icon}
      <span class="earn-name">${escapeHtml(opts.name)}</span>
      <b>+${opts.gain}</b>
      ${opts.body}
    </li>`;
}

/** What the shards are good for: how far the next unlock or star is. */
function renderSpeciesShards(
  snap: GameSnapshot,
  id: string,
  gain: number,
): string {
  const progress = getProgress(snap, id);
  const { nextCost, shards, unlocked, potential } = progress;
  const goal = unlocked ? `★${potential + 1}` : 'unlock';
  const isReady = canAfford(progress);
  const text =
    nextCost === null
      ? 'Potential is at its maximum'
      : isReady
        ? `Ready to ${unlocked ? `raise to ${goal}` : goal}`
        : `${shards} of ${nextCost} to ${goal}`;
  return renderEarned({
    icon: renderPokeIcon(id),
    name: speciesName(id),
    gain,
    isReady,
    body: `
      <span class="shard-bar" aria-hidden="true"><span style="width:${nextCost === null ? 100 : pct(shards, nextCost)}%"></span></span>
      <span class="earn-note">${text}</span>`,
  });
}

function renderEarnings(snap: GameSnapshot, reward: RunMetaReward): string {
  const eggs = EGG_TIERS.filter((tier) => reward.eggsEarned[tier] > 0).map(
    (tier) =>
      renderEarned({
        icon: `<span class="earn-icon">${renderEggSvg(tier)}</span>`,
        name: EGG_TIER_META[tier].label,
        gain: reward.eggsEarned[tier],
        body: '<span class="earn-note">Hatch it in Eggs</span>',
      }),
  );
  const shards = Object.entries(reward.shardsBySpecies)
    .filter(([, n]) => n > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([id, n]) => renderSpeciesShards(snap, id, n));
  if (reward.universalShardsAwarded > 0) {
    shards.push(
      renderEarned({
        icon: `<span class="earn-icon">${SVG_SHARD}</span>`,
        name: 'Universal shards',
        gain: reward.universalShardsAwarded,
        body: `<span class="earn-note">${snap.universalShards} held, for any Pokémon</span>`,
      }),
    );
  }
  const achievements = ACHIEVEMENTS.filter((a) =>
    reward.newAchievements.includes(a.id),
  )
    .map(
      (a) =>
        `<li><b>${escapeHtml(a.title)}</b> <span class="muted">${escapeHtml(a.desc)}</span></li>`,
    )
    .join('');
  const items = [...eggs, ...shards].join('');
  return `
    <section>
      <header class="card-head">
        <h2>Earned</h2>
        ${reward.firstClear ? '<span class="muted">With first clear bonus</span>' : ''}
      </header>
      ${items ? `<ul class="earn-grid">${items}</ul>` : ''}
      ${reward.eggProgress === undefined ? '' : renderEggProgress(reward.eggProgress, reward.eggProgressGained)}
    </section>
    ${achievements ? `<section><h2>New achievements</h2><ul class="earn-achievements">${achievements}</ul></section>` : ''}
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
        ${renderRunTrack(snap, won)}
      </header>
      <div class="endgame-body">
        <div class="endgame-col">${renderTeam(snap, tally)}</div>
        ${snap.lastRunReward ? `<div class="endgame-col">${renderEarnings(snap, snap.lastRunReward)}</div>` : ''}
      </div>
      <footer class="modal-footer">
        <button type="button" class="btn btn-quiet" data-action="restart-run">Home</button>
        <div class="footer-actions">
          <button type="button" class="btn" data-action="new-draft">Draft a new team</button>
          <button type="button" class="btn btn-primary btn-lg" data-action="retry-run" data-autofocus>${won ? 'Play again' : 'Try again'} with this draft</button>
        </div>
      </footer>
    </div>
  `;
}
