import { ENEMY_SPECIES } from '../../data/pokemon';
import type { RunState } from '../../engine/sim';

/** The current wave and the next: a whole wave of time to fetch new enemies. */
const WAVES_AHEAD = 2;

/**
 * Sprite ids that are on the board or may soon be: the team, what a reward
 * offers, and the enemies of the next waves.
 */
export function getUpcomingSpriteIds(state: RunState): Set<string> {
  const ids = new Set<string>(state.draftIds);
  for (const { data } of state.units) ids.add(data.speciesId);
  for (const { speciesId } of state.reserve) ids.add(speciesId);
  if (state.phase === 'REWARD') {
    for (const { speciesId, targetSpeciesId } of state.rewardChoices) {
      const id = targetSpeciesId ?? speciesId;
      if (id) ids.add(id);
    }
  }
  const from = Math.max(0, state.wave - 1);
  for (const { spawns } of state.waves.slice(from, from + WAVES_AHEAD)) {
    for (const { speciesId } of spawns) {
      ids.add(ENEMY_SPECIES[speciesId]?.spriteId ?? speciesId);
    }
  }
  return ids;
}
