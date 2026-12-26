import type { GamePhase, GameSnapshot } from '../types';
import { countBuildTags } from './buildTags';
import { BUILD_TAG_INFO } from './glossary';
import {
  SVG_PAUSE,
  SVG_PLAY,
  SVG_SHAKE_OFF,
  SVG_SHAKE_ON,
  SVG_SOUND_OFF,
  SVG_SOUND_ON,
  escapeHtml,
  pct,
  renderPokeIcon,
  renderRelicTile,
} from './hudShared';
import {
  getBossName,
  getBossSpriteId,
  getRunWaves,
  groupWaveStages,
  isBossWave,
} from './waveIntel';

const PHASE_LABELS: Partial<Record<GamePhase, string>> = {
  PREP: 'Prep',
  COMBAT: 'Combat',
  REWARD: 'Reward',
};

const SVG_BOOK =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1.5 2.5C4 2 6 2.3 7.4 3.3v10.2C6 12.6 4 12.3 1.5 12.8V2.5zm13 0C12 2 10 2.3 8.6 3.3v10.2c1.4-.9 3.4-1.2 5.9-.7V2.5z"/></svg>';
const SVG_MENU =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M2 3h12v2H2V3zm0 4h12v2H2V7zm0 4h12v2H2v-2z"/></svg>';

export function formatTimerMs(ms: number | undefined): string {
  const totalSec = Math.max(0, Math.floor((ms ?? 0) / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function renderTimeline(snap: GameSnapshot): string {
  const waves = getRunWaves(snap.selectedMapId, snap.selectedDifficulty).slice(
    0,
    snap.maxWaves,
  );
  const stages = groupWaveStages(waves);
  const stage = stages.find((s) => s.waves.some((w) => w.wave === snap.wave));
  if (!stage) return '';
  const nodes = stage.waves
    .map((def) => {
      const state =
        def.wave === snap.wave
          ? 'is-current'
          : def.wave < snap.wave
            ? 'is-done'
            : '';
      const bossSprite = isBossWave(def) ? getBossSpriteId(def) : null;
      const label = bossSprite
        ? `Wave ${def.wave}, boss: ${getBossName(def)}`
        : `Wave ${def.wave}`;
      return `<li class="tl-node ${state} ${bossSprite ? 'is-boss' : ''}" data-tip="wave:${def.wave}" tabindex="0" aria-label="${escapeHtml(label)}">${bossSprite ? renderPokeIcon(bossSprite) : def.wave}</li>`;
    })
    .join('');
  return `
    <div class="timeline">
      <span class="timeline-label">${stage.label.startsWith('Act') ? `${stage.label}<span class="muted">/${stages.length}</span>` : ''}</span>
      <ol>${nodes}</ol>
    </div>
  `;
}

function renderRelics(snap: GameSnapshot): string {
  const relics = [...snap.artifacts, ...snap.upgrades]
    .map(renderRelicTile)
    .join('');
  const tags = countBuildTags(snap)
    .map(({ tag, count }) => {
      const info = BUILD_TAG_INFO[tag];
      return `<li class="build-chip" style="--c:${info.color}" tabindex="0" data-tip="tag:${tag}">${info.icon}${info.name} <b>${count}</b></li>`;
    })
    .join('');
  if (!relics && !tags) return '';
  return `
    <div class="run-build">
      ${tags ? `<ul class="run-tags" aria-label="Your build">${tags}</ul>` : ''}
      ${relics ? `<ul class="run-relics" aria-label="Relics and upgrades">${relics}</ul>` : ''}
    </div>
  `;
}

export function renderTopBarHtml(
  snap: GameSnapshot,
  menuOpen: boolean,
): string {
  const coreRatio = snap.coreHp / Math.max(1, snap.coreMaxHp);
  const coreState =
    coreRatio <= 0.25 ? 'is-critical' : coreRatio <= 0.5 ? 'is-low' : '';
  const phaseLabel = PHASE_LABELS[snap.phase] ?? '';
  return `
    <div class="top-row">
      <div class="resources">
        <span class="res-gold" title="Gold">₽${snap.gold}</span>
        <span class="res-core ${coreState}" title="Core HP. You lose at 0.">
          <span class="res-label">Core</span>
          <span class="bar-track"><span class="bar-fill bar-core" style="width:${pct(snap.coreHp, snap.coreMaxHp).toFixed(1)}%"></span></span>
          <b>${Math.max(0, Math.ceil(snap.coreHp))}</b>
        </span>
        <span class="res-ap" title="Action points. Moving a Pokémon in combat costs 1."><span class="res-label">AP</span> <b>${snap.ap}</b><span class="muted">/${snap.maxAp}</span></span>
      </div>
      <div class="wave-status">
        <span class="wave-count">Wave ${snap.wave}<span class="muted">/${snap.maxWaves}</span></span>
        <span class="phase-badge" data-phase="${snap.phase}">${phaseLabel}</span>
        ${snap.phase === 'COMBAT' ? '<span class="hud-timer" id="hud-timer"></span>' : ''}
        ${renderTimeline(snap)}
      </div>
      <div class="controls">
        <button type="button" class="btn btn-icon" data-action="toggle-pause" aria-pressed="${snap.paused}" aria-label="${snap.paused ? 'Resume' : 'Pause'}" title="${snap.paused ? 'Resume (Space)' : 'Pause (Space)'}" ${snap.phase === 'COMBAT' ? '' : 'disabled'}>${snap.paused ? SVG_PLAY : SVG_PAUSE}</button>
        <button type="button" class="btn btn-speed ${snap.slowMo ? 'is-slow' : ''}" data-action="toggle-speed" aria-pressed="${snap.speedMult !== 1}" title="${snap.slowMo ? `Slow while you give an order. Click for ${snap.speedMult}×.` : 'Game speed: 1×, 2× or 0.5×'}">${snap.slowMo ? 'Slow' : `${snap.speedMult}×`}</button>
        <button type="button" class="btn btn-guide" data-action="open-guide" title="Statuses, builds and type chart">${SVG_BOOK}<span>Guide</span></button>
        <div class="menu-wrap">
          <button type="button" class="btn btn-icon" data-action="toggle-menu" aria-expanded="${menuOpen}" aria-label="Menu" title="Menu">${SVG_MENU}</button>
          ${
            menuOpen
              ? `
            <div class="hud-menu">
              <button type="button" class="menu-guide" data-action="open-guide">${SVG_BOOK}Guide</button>
              <button type="button" data-action="toggle-mute" aria-pressed="${snap.muted}">${snap.muted ? SVG_SOUND_OFF : SVG_SOUND_ON}Sound <b>${snap.muted ? 'Off' : 'On'}</b></button>
              <button type="button" data-action="toggle-shake" aria-pressed="${!snap.screenShakeEnabled}">${snap.screenShakeEnabled ? SVG_SHAKE_ON : SVG_SHAKE_OFF}Screen shake <b>${snap.screenShakeEnabled ? 'On' : 'Off'}</b></button>
              <button type="button" data-action="toggle-credits">Credits</button>
              <button type="button" class="is-danger" data-action="ask-abandon">Abandon run</button>
            </div>`
              : ''
          }
        </div>
      </div>
    </div>
    ${renderRelics(snap)}
  `;
}
