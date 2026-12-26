import { describe, expect, it } from 'vitest';
import { POKEMON_SPECIES } from '../../src/data/pokemon';
import { computeLiveStats } from '../../src/engine/sim';
import { getUnitRange } from '../../src/engine/sim/stats';
import type { ModEffect } from '../../src/engine/effectTypes';
import { addUnit, createPrepSim } from './helpers';

describe('live stats', () => {
  it('follow every change to the unit, although base stats are remembered', () => {
    const sim = createPrepSim();
    const unit = addUnit(sim, '0025', 11, 6);
    const base = computeLiveStats(sim, unit);

    unit.data.heldItems.push('zoom_lens');
    const withLens = computeLiveStats(sim, unit);
    expect(withLens.range).toBeGreaterThan(base.range);
    unit.data.heldItems.pop();
    expect(computeLiveStats(sim, unit)).toEqual(base);

    sim.save.pokemon['0025'].mastery = 5;
    expect(computeLiveStats(sim, unit).atk).toBeGreaterThan(base.atk);
    sim.save.pokemon['0025'].mastery = 0;

    unit.data.speciesId = '0026';
    expect(computeLiveStats(sim, unit).atk).toBeGreaterThan(base.atk);
  });

  it('agree with the shortcut that works out range alone', () => {
    const sim = createPrepSim({ potential: 5 });
    for (const speciesId of Object.keys(POKEMON_SPECIES)) {
      sim.state.units = [];
      const unit = addUnit(sim, speciesId, 11, 6, ['zoom_lens']);
      expect(getUnitRange(sim, unit)).toBe(computeLiveStats(sim, unit).range);
    }
  });

  it('count range effects in the shortcut', () => {
    const effect: ModEffect = { mod: 'stat', stat: 'range', flat: 2 };
    const { effects } = POKEMON_SPECIES['0025'].branches[0];
    POKEMON_SPECIES['0025'].branches[0].effects = [effect];
    try {
      const sim = createPrepSim();
      const unit = addUnit(sim, '0025', 11, 6);
      const base = getUnitRange(sim, unit);
      unit.data.branchId = POKEMON_SPECIES['0025'].branches[0].id;
      const { range } = computeLiveStats(sim, unit);
      expect(range).toBeGreaterThanOrEqual(base + 2);
      expect(getUnitRange(sim, unit)).toBe(range);
    } finally {
      POKEMON_SPECIES['0025'].branches[0].effects = effects;
    }
  });
});
