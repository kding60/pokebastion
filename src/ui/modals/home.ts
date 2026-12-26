import type { GameSnapshot } from '../../types';
import { ACTIVE_SPECIES } from '../draftPlan';
import {
  SVG_GITHUB,
  SVG_SHAKE_OFF,
  SVG_SHAKE_ON,
  SVG_SOUND_OFF,
  SVG_SOUND_ON,
} from '../hudShared';

export function renderHomeModal(snap: GameSnapshot): string {
  const unlocked = new Set(snap.unlockedIds);
  const owned = ACTIVE_SPECIES.filter((sp) => unlocked.has(sp.id)).length;
  const { common, rare, master } = snap.eggs;
  const eggs = common + rare + master;
  const sound = snap.muted ? 'Sound: off' : 'Sound: on';
  const shake = snap.screenShakeEnabled
    ? 'Screen shake: on'
    : 'Screen shake: off';
  return `
    <div class="modal-card home-modal" data-key="home" role="dialog" aria-modal="true" aria-labelledby="modal-title-home" tabindex="-1">
      <div class="home-bg-hit" aria-hidden="true"></div>
      <div class="home-hero">
        <div class="home-title-row">
          <h1 class="home-title" id="modal-title-home">PokéBastion TD</h1>
          <span class="home-alpha-badge">Alpha</span>
        </div>
        <p class="home-subtitle">Build walls, move your Pokémon in real time, and keep the Pokémon Center standing.</p>
      </div>
      <div class="home-press-play" aria-hidden="true">Click anywhere to play</div>
      <div class="home-actions">
        <button type="button" class="btn btn-primary" data-action="home-play" data-autofocus>Play</button>
        <button type="button" class="btn" data-action="open-pokedex">Pokédex (${owned}/${ACTIVE_SPECIES.length})</button>
        <button type="button" class="btn ${eggs > 0 ? 'has-eggs' : ''}" data-action="open-eggs">Eggs (${eggs})</button>
        <button type="button" class="btn" data-action="open-guide">Guide</button>
        <div class="home-links">
          <button type="button" class="btn" data-action="toggle-credits">Credits</button>
          <a class="btn" href="about.html">About</a>
        </div>
      </div>
      <div class="home-top-controls">
        <button type="button" class="btn btn-icon" data-action="toggle-mute" aria-pressed="${snap.muted}" aria-label="${sound}" title="${sound}">${snap.muted ? SVG_SOUND_OFF : SVG_SOUND_ON}</button>
        <button type="button" class="btn btn-icon" data-action="toggle-shake" aria-pressed="${!snap.screenShakeEnabled}" aria-label="${shake}" title="${shake}">${snap.screenShakeEnabled ? SVG_SHAKE_ON : SVG_SHAKE_OFF}</button>
        <a class="btn btn-icon" href="https://github.com/phanturne/pokebastion" target="_blank" rel="noopener noreferrer" aria-label="GitHub repository" title="View on GitHub">${SVG_GITHUB}</a>
      </div>
    </div>
  `;
}
