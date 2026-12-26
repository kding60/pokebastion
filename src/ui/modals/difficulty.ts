import {
  RUN_DIFFICULTIES,
  RUN_DIFFICULTY_BY_ID,
  type RunDifficultySpec,
} from '../../data/waves';
import type { GameSnapshot, RunDifficulty } from '../../types';
import { escapeHtml, renderPokeIcon } from '../hudShared';
import {
  buildWaveIntel,
  getRunWaves,
  groupWaveStages,
  isBossWave,
  type EnemyIntel,
  type WaveStage,
} from '../waveIntel';

function getWaves(snap: GameSnapshot, diff: RunDifficultySpec) {
  return getRunWaves(snap.selectedMapId, diff.id).slice(0, diff.maxWaves);
}

/** "+25%" coloured by whether the change helps the player. */
function renderModifier(label: string, mult: number, helps: boolean): string {
  const delta = Math.round((mult - 1) * 100);
  const tone = delta === 0 ? '' : delta > 0 === helps ? 'up' : 'down';
  const text = delta === 0 ? 'Normal' : `${delta > 0 ? '+' : ''}${delta}%`;
  return `<div><dt>${label}</dt><dd class="${tone}">${text}</dd></div>`;
}

function renderDifficultyCard(
  snap: GameSnapshot,
  diff: RunDifficultySpec,
  selected: boolean,
): string {
  const cleared = snap.clearedDifficulties?.includes(diff.id) ?? false;
  return `
    <button type="button" class="diff-card diff-${diff.id}" data-action="preview-difficulty" data-id="${diff.id}" aria-pressed="${selected}">
      <span class="diff-name">${escapeHtml(diff.name)}${cleared ? '<span class="diff-cleared">✓ Cleared</span>' : ''}</span>
      <span class="diff-text">${escapeHtml(diff.subtitle)}</span>
    </button>
  `;
}

/** The numbers of the chosen difficulty only; the cards say it in words. */
function renderRules(diff: RunDifficultySpec): string {
  return `
    <dl class="diff-mods" aria-label="Rules on ${escapeHtml(diff.name)}">
      <div><dt>Core HP</dt><dd>${diff.coreMaxHp}</dd></div>
      <div><dt>Starting gold</dt><dd>₽${diff.startingGold}</dd></div>
      ${renderModifier('Gold per kill', diff.bountyMult, true)}
      ${renderModifier('Enemy HP', diff.enemyHpMult, false)}
      ${renderModifier('Enemy ATK', diff.enemyAtkMult, false)}
      ${renderModifier('Enemy speed', diff.enemySpeedMult, false)}
    </dl>
  `;
}

/** One line per stage: who shows up for the first time, and its bosses. */
function renderStage(
  stage: WaveStage,
  difficulty: RunDifficulty,
  seen: Set<string>,
): string {
  const fresh: string[] = [];
  const bosses: string[] = [];
  const chip = (enemy: EnemyIntel, wave: number): string =>
    `<li class="${enemy.isBoss ? 'is-boss' : ''}" tabindex="0" data-tip="enemy:${enemy.speciesId}:${wave}${enemy.isBoss ? ':boss' : ''}" aria-label="${escapeHtml(enemy.name)}${enemy.isBoss ? `, boss of wave ${wave}` : ''}">${renderPokeIcon(enemy.spriteId)}${enemy.isBoss ? `<span>Wave ${wave}</span>` : ''}</li>`;
  for (const def of stage.waves) {
    for (const enemy of buildWaveIntel(def, difficulty, []).enemies) {
      const key = `${enemy.speciesId}:${enemy.isBoss}`;
      if (enemy.isBoss) {
        bosses.push(chip(enemy, def.wave));
      } else if (!seen.has(key)) {
        seen.add(key);
        fresh.push(chip(enemy, def.wave));
      }
    }
  }
  if (fresh.length + bosses.length === 0) return '';
  return `<div class="stage-row"><h3>${stage.label}</h3><ul>${fresh.join('')}</ul>${bosses.length ? `<ul class="stage-bosses">${bosses.join('')}</ul>` : ''}</div>`;
}

export function renderDifficultyModal(
  snap: GameSnapshot,
  selected: RunDifficulty,
): string {
  const active = RUN_DIFFICULTY_BY_ID[selected];
  const waves = getWaves(snap, active);
  const bosses = waves.filter(isBossWave).length;
  const seen = new Set<string>();
  const stages = groupWaveStages(waves)
    .map((stage) => renderStage(stage, selected, seen))
    .join('');
  return `
    <div class="modal-card dialog wide difficulty-dialog" data-key="difficulty" role="dialog" aria-modal="true" aria-labelledby="modal-title-difficulty" tabindex="-1">
      <header class="modal-header">
        <button type="button" class="btn" data-action="back-home">Back</button>
        <h1 class="modal-title" id="modal-title-difficulty">Choose a difficulty</h1>
      </header>
      <div class="diff-grid" role="group" aria-label="Difficulty">
        ${RUN_DIFFICULTIES.map((d) => renderDifficultyCard(snap, d, d.id === selected)).join('')}
      </div>
      ${renderRules(active)}
      <section class="stages" aria-label="New enemies on ${escapeHtml(active.name)}">
        <h2>${active.maxWaves} waves, ${bosses} ${bosses === 1 ? 'boss' : 'bosses'}</h2>
        ${stages}
      </section>
      <footer class="modal-footer">
        <div class="footer-actions">
          <button type="button" class="btn btn-primary btn-lg" data-action="confirm-difficulty" data-id="${active.id}" data-autofocus>Draft a team</button>
        </div>
      </footer>
    </div>
  `;
}
