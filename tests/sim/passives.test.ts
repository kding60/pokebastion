import { describe, expect, it } from 'vitest';
import {
  addUlt,
  inflictStatus,
  computeLiveStats,
  placeHazard,
} from '../../src/engine/sim';
import { damageStructure } from '../../src/engine/sim/structures';
import type { PokemonSubclass } from '../../src/types';
import {
  addDummy,
  addUnit,
  createBattle,
  createPrepSim,
  eventsOf,
  quietWave,
  run,
  type TestSim,
  withSubclass,
} from './helpers';

/** The same scene with and without the 5-star passive: [with, without]. */
function compare(
  speciesId: string,
  subclass: PokemonSubclass,
  scene: (sim: TestSim) => number,
): [number, number] {
  const play = (sub: PokemonSubclass | undefined): number =>
    withSubclass(speciesId, sub, () => scene(createBattle({ potential: 5 })));
  return [play(subclass), play(undefined)];
}

/** Damage of the first attack on a dummy at the given distance. */
function firstHit(sim: TestSim): number {
  run(sim, 300);
  return eventsOf(sim, 'enemy-damaged')[0].amount;
}

describe('5-star subclass passives', () => {
  it('Wallguard: structures next to it take 20% less damage', () => {
    const [guarded, plain] = compare('0074', 'Wallguard', (sim) => {
      addUnit(sim, '0074', 11, 6);
      sim.state.phase = 'PREP';
      sim.state.gold = 1e4;
      sim.placeStructure('wood_wall', 12, 6);
      const [wall] = sim.state.structures;
      damageStructure(sim, wall, 50, null);
      return wall.data.maxHp - wall.data.hp;
    });
    expect([guarded, plain]).toEqual([40, 50]);
  });

  it('Cleave: attacks splash 20% to nearby foes', () => {
    const [splash, none] = compare('0066', 'Cleave', (sim) => {
      addUnit(sim, '0066', 11, 6);
      const target = addDummy(sim, '0019', 11, 5);
      const other = addDummy(sim, '0019', 12, 4);
      sim.step(25);
      return (other.maxHp - other.hp) / (target.maxHp - target.hp);
    });
    expect(splash).toBeCloseTo(0.2, 1);
    expect(none).toBe(0);
  });

  it('Buffer: auras give another 5% ATK and speed', () => {
    const stat = (key: 'atk' | 'attackIntervalMs') =>
      compare('0131', 'Buffer', (sim) => {
        addUnit(sim, '0131', 11, 6);
        return computeLiveStats(sim, addUnit(sim, '0143', 12, 6))[key];
      });
    const [atk, plainAtk] = stat('atk');
    const [interval, plainInterval] = stat('attackIntervalMs');
    expect(atk / plainAtk).toBeCloseTo(1.05, 1);
    expect(atk).toBeGreaterThan(plainAtk);
    expect(plainInterval / interval).toBeCloseTo(1.05, 2);
  });

  it('Tactician: allies in its aura charge 15% faster', () => {
    const [fast, plain] = compare('0010', 'Tactician', (sim) => {
      addUnit(sim, '0010', 11, 6);
      const ally = addUnit(sim, '0143', 12, 6);
      ally.data.ult = 0;
      addUlt(sim, ally, 20);
      return ally.data.ult;
    });
    expect(fast / plain).toBeCloseTo(1.15);
  });

  it('Hazard Setter: hazards hit 20% harder and last another wave', () => {
    const [strong, plain] = compare('0028', 'Hazard Setter', (sim) => {
      const unit = addUnit(sim, '0028', 24, 14);
      placeHazard(sim, 'spikes', 8, 8, unit.data.uid, 100);
      const enemy = addDummy(sim, '0019', 8, 8, { hp: 1e4, maxHp: 1e4 });
      sim.step(25);
      return enemy.maxHp - enemy.hp;
    });
    expect(strong / plain).toBeCloseTo(1.2, 1);

    withSubclass('0028', 'Hazard Setter', () => {
      const empty = { ...quietWave(), spawns: [] };
      const sim = createPrepSim({
        potential: 5,
        waves: [empty, empty, quietWave()],
      });
      const unit = addUnit(sim, '0028', 24, 14);
      const nextWave = (): void => {
        sim.startWave();
        sim.step(25);
      };
      sim.startWave();
      placeHazard(sim, 'spikes', 8, 8, unit.data.uid, 100);
      sim.step(25);
      expect(sim.state.hazards).toHaveLength(1);
      sim.pickReward(sim.state.rewardChoices[0].id);
      nextWave();
      expect(sim.state.hazards).toHaveLength(0);
    });
  });

  it('Interceptor: +15% damage to enemies near the Core', () => {
    const hitAt = (gx: number) =>
      compare('0058', 'Interceptor', (sim) => {
        addUnit(sim, '0058', gx, 6);
        addDummy(sim, '0019', gx, 7);
        return firstHit(sim);
      });
    const [near, nearPlain] = hitAt(11);
    const [far, farPlain] = hitAt(5);
    expect(near / nearPlain).toBeCloseTo(1.15, 1);
    expect(near).toBeGreaterThan(nearPlain);
    expect(far).toBe(farPlain);
  });

  it('Ambusher: +35% on the first attack after a move', () => {
    const [ambush, plain] = compare('0063', 'Ambusher', (sim) => {
      const unit = addUnit(sim, '0063', 11, 14);
      addDummy(sim, '0019', 8, 8);
      sim.orderMove(unit.data.uid, 9, 9);
      return firstHit(sim);
    });
    expect(ambush / plain).toBeCloseTo(1.35, 1);
    const [still, stillPlain] = compare('0063', 'Ambusher', (sim) => {
      addUnit(sim, '0063', 11, 9);
      addDummy(sim, '0019', 9, 9);
      return firstHit(sim);
    });
    expect(still).toBe(stillPlain);
  });

  it('Rapid-Fire: every 5th attack fires an extra bolt', () => {
    const [bolts, plain] = compare('0135', 'Rapid-Fire', (sim) => {
      const unit = addUnit(sim, '0135', 11, 6);
      addDummy(sim, '0019', 11, 4);
      while (unit.data.hitCount < 5) sim.step(25);
      run(sim, 400);
      return eventsOf(sim, 'projectile-landed').length;
    });
    expect([bolts, plain]).toEqual([6, 5]);
  });

  it('Status: effects last 25% longer', () => {
    const [long, plain] = compare('0037', 'Status', (sim) => {
      const unit = addUnit(sim, '0037', 24, 14);
      const enemy = addDummy(sim, '0019', 8, 8);
      inflictStatus(sim, enemy, 'burn', 1, unit.data.uid);
      return enemy.statuses.entries.burn?.remainingMs;
    });
    expect([long, plain]).toEqual([5000, 4000]);
  });

  it('do nothing below 5 stars', () => {
    withSubclass('0037', 'Status', () => {
      const sim = createBattle({ potential: 4 });
      const unit = addUnit(sim, '0037', 24, 14);
      const enemy = addDummy(sim, '0019', 8, 8);
      inflictStatus(sim, enemy, 'burn', 1, unit.data.uid);
      expect(enemy.statuses.entries.burn?.remainingMs).toBe(4000);
    });
  });
});
