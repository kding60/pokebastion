import { createGridForMap, MAP_BY_ID } from '../../data/maps';
import type { WaveDefinition } from '../../data/waves';
import type { RunDifficulty } from '../../types';
import { canDraftSpecies, DRAFT_BUDGET, getDraftCost } from '../rules';
import { isPokemonUnlocked } from '../save';
import { PREP_INITIAL_POSITIONS } from './constants';
import { applyDifficulty, difficultyOf, setStatus, speciesName } from './state';
import type { SimContext } from './types';
import { spawnUnit } from './units';
import { enterFirstPrep } from './wave';

/** Commands of the menus that lead into a run: home, map, difficulty, draft. */

function mapName(mapId: string): string {
  return MAP_BY_ID[mapId]?.name ?? mapId;
}

export function openMapSelect(sim: SimContext): boolean {
  const { state } = sim;
  if (
    state.phase !== 'HOME' &&
    state.phase !== 'DIFFICULTY_SELECT' &&
    state.phase !== 'DRAFT'
  ) {
    return false;
  }
  state.phase = 'MAP_SELECT';
  setStatus(sim, 'Select a battlefield map.');
  return true;
}

export function selectMap(sim: SimContext, mapId: string): boolean {
  const { state } = sim;
  if (state.phase !== 'MAP_SELECT') return false;
  const spec = MAP_BY_ID[mapId];
  if (!spec || spec.comingSoon) return false;
  if (state.mapId !== mapId) {
    state.mapId = mapId;
    state.tiles = createGridForMap(mapId);
  }
  openDifficultySelect(sim);
  return true;
}

function openDifficultySelect(sim: SimContext): void {
  sim.state.phase = 'DIFFICULTY_SELECT';
  setStatus(
    sim,
    `${mapName(sim.state.mapId)}: Select difficulty and review enemy traits.`,
  );
}

export function backToDifficultySelect(sim: SimContext): boolean {
  if (sim.state.phase !== 'DRAFT') return false;
  openDifficultySelect(sim);
  return true;
}

export function selectDifficulty(
  sim: SimContext,
  difficulty: RunDifficulty,
  wavesOverride?: WaveDefinition[],
): boolean {
  const { state } = sim;
  if (state.phase !== 'DIFFICULTY_SELECT') return false;
  state.difficulty = difficulty;
  applyDifficulty(state, wavesOverride);
  state.phase = 'DRAFT';
  setStatus(
    sim,
    `${mapName(state.mapId)} (${difficultyOf(state).name}): Draft your starting Pokémon (${DRAFT_BUDGET}-point budget).`,
  );
  return true;
}

export function toggleDraft(sim: SimContext, speciesId: string): boolean {
  const { state } = sim;
  if (state.phase !== 'DRAFT') return false;
  const idx = state.draftIds.indexOf(speciesId);
  if (idx !== -1) {
    state.draftIds.splice(idx, 1);
    return true;
  }
  if (!isPokemonUnlocked(sim.save, speciesId)) {
    setStatus(
      sim,
      `${speciesName(speciesId)} is locked. Recruit it in a run to unlock!`,
    );
    return false;
  }
  if (!canDraftSpecies(state.draftIds, speciesId, DRAFT_BUDGET)) {
    setStatus(
      sim,
      `Cannot draft ${speciesName(speciesId)}: ${DRAFT_BUDGET}-point budget or 6-unit cap reached.`,
    );
    return false;
  }
  state.draftIds.push(speciesId);
  return true;
}

export function clearDraft(sim: SimContext): boolean {
  if (sim.state.phase !== 'DRAFT') return false;
  sim.state.draftIds = [];
  return true;
}

export function confirmDraft(sim: SimContext): boolean {
  const { state } = sim;
  if (state.phase !== 'DRAFT' || state.draftIds.length === 0) return false;
  state.draftIds.forEach((id, i) => {
    const pos = PREP_INITIAL_POSITIONS[i % PREP_INITIAL_POSITIONS.length];
    spawnUnit(sim, id, pos.gx, pos.gy);
  });
  enterFirstPrep(
    sim,
    `Wave 1 Prep: ${state.units.length} Pokémon deployed (${getDraftCost(state.draftIds)}/${DRAFT_BUDGET} pts).`,
  );
  return true;
}
