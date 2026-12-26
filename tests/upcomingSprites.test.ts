import { describe, expect, it } from 'vitest';
import { REWARD_POOL } from '../src/data/pokemon';
import { ENEMY_SPECIES } from '../src/data/pokemon';
import { WAVE_DEFINITIONS } from '../src/data/waves';
import { getUpcomingSpriteIds } from '../src/scenes/battle/upcomingSprites';
import { createPrepSim } from './sim/helpers';

const enemySprites = (wave: number): string[] =>
  WAVE_DEFINITIONS[wave - 1].spawns.map(
    ({ speciesId }) => ENEMY_SPECIES[speciesId].spriteId ?? speciesId,
  );

describe('getUpcomingSpriteIds', () => {
  it('has the enemies of this wave and the next, for every wave', () => {
    const { state } = createPrepSim({ waves: WAVE_DEFINITIONS });
    for (let wave = 1; wave <= WAVE_DEFINITIONS.length; wave++) {
      state.wave = wave;
      const ids = getUpcomingSpriteIds(state);
      const next = wave < WAVE_DEFINITIONS.length ? enemySprites(wave + 1) : [];
      for (const id of [...enemySprites(wave), ...next]) {
        expect(ids, `wave ${wave}`).toContain(id);
      }
    }
  });

  it('has the draft and the reserve', () => {
    const { state } = createPrepSim();
    state.draftIds = ['0063'];
    state.reserve = [{ ...state.reserve[0], uid: 'r1', speciesId: '0092' }];
    const ids = getUpcomingSpriteIds(state);
    expect(ids).toContain('0063');
    expect(ids).toContain('0092');
  });

  it('has what a reward would put on the board, while it is offered', () => {
    const { state } = createPrepSim();
    state.rewardChoices = [
      { ...REWARD_POOL[0], speciesId: '0004', targetSpeciesId: '0005' },
      { ...REWARD_POOL[0], speciesId: '0147', targetSpeciesId: undefined },
    ];
    expect(getUpcomingSpriteIds(state)).not.toContain('0005');
    state.phase = 'REWARD';
    const ids = getUpcomingSpriteIds(state);
    expect(ids).toContain('0005');
    expect(ids).toContain('0147');
  });
});
