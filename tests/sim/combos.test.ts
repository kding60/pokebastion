import { describe, expect, it } from 'vitest';
import { damageStructure } from '../../src/engine/sim/structures';
import {
  addDummy,
  addUnit,
  createBattle,
  eventsOf,
  run,
  type TestSim,
} from './helpers';

/**
 * One combo per build tag, played out: the pieces together must do clearly
 * more than the same pieces apart.
 */

const totalDamage = (sim: TestSim): number =>
  sim.state.enemies.reduce((sum, e) => sum + e.maxHp - e.hp, 0);

/** Sum of what each subset of the pieces achieves on its own. */
function compare<T extends string>(
  pieces: readonly T[],
  play: (has: (piece: T) => boolean) => number,
): { together: number; apart: number } {
  return {
    together: play(() => true),
    apart: pieces.reduce((sum, own) => sum + play((p) => p === own), 0),
  };
}

function addPack(sim: TestSim): void {
  for (const [gx, gy] of [
    [5, 8],
    [6, 8],
    [5, 9],
    [6, 9],
    [6, 7],
  ]) {
    addDummy(sim, '0019', gx, gy);
  }
}

describe('Build combos', () => {
  it('storm: a rain maker turns every Electric hit into a chain', () => {
    const { together, apart } = compare(['rain', 'thunder'], (has) => {
      const sim = createBattle();
      addPack(sim);
      if (has('rain')) {
        addUnit(sim, '0007', 4, 8).data.branchId = 'squirtle_rain_dance';
      }
      if (has('thunder')) {
        addUnit(sim, '0025', 4, 9).data.branchId = 'pikachu_storm_caller';
      }
      run(sim, 20000);
      return totalDamage(sim);
    });
    expect(together).toBeGreaterThan(apart * 1.4);
  });

  it('toxic: Poison piles up until a Fire hit bursts them', () => {
    const { together, apart } = compare(['poison', 'fire'], (has) => {
      const sim = createBattle();
      addPack(sim);
      if (has('poison')) {
        addUnit(sim, '0109', 4, 8).data.branchId = 'koffing_smog';
      }
      if (has('fire')) {
        addUnit(sim, '0004', 4, 9).data.branchId = 'charmander_toxic_blaze';
      }
      run(sim, 20000);
      return totalDamage(sim);
    });
    expect(together).toBeGreaterThan(apart * 1.4);
  });

  it('fortress: guards and thorns turn a wall into a weapon', () => {
    /** Damage the attacker takes before 1 stone wall falls. */
    const play = (has: (piece: string) => boolean): number => {
      const sim = createBattle();
      sim.state.phase = 'PREP';
      sim.state.gold = 1e4;
      sim.placeStructure('stone_wall', 5, 8);
      sim.state.phase = 'COMBAT';
      const [wall] = sim.state.structures;
      const attacker = addDummy(sim, '0019', 6, 8);
      if (has('guard')) {
        addUnit(sim, '0007', 4, 8).data.branchId = 'squirtle_shell_wall';
      }
      if (has('thorns')) {
        addUnit(sim, '0027', 4, 9).data.branchId = 'sandshrew_spiked_bulwark';
      }
      for (const unit of sim.state.units) unit.data.attackCooldownMs = 1e9;
      while (!wall.data.ruined) damageStructure(sim, wall, 40, attacker);
      return attacker.maxHp - attacker.hp;
    };
    const { together, apart } = compare(['guard', 'thorns'], play);
    expect(together).toBeGreaterThan(apart * 1.4);
  });

  it('blink: moving feeds the next attacks', () => {
    /** Damage above a Scyther with neither moves nor a build. */
    const play = (has: (piece: string) => boolean): number => {
      const sim = createBattle();
      addPack(sim);
      const unit = addUnit(sim, '0123', 4, 8);
      if (has('build')) {
        unit.data.branchId = 'scyther_u_turn';
        sim.state.artifacts = ['float_stone'];
      }
      for (let i = 0; i < 8; i++) {
        sim.state.ap = 10;
        if (has('moves')) {
          sim.orderMove(unit.data.uid, 4, i % 2 === 0 ? 9 : 8);
        }
        run(sim, 2500);
      }
      return totalDamage(sim);
    };
    const base = play(() => false);
    const { together, apart } = compare(['build', 'moves'], play);
    expect(together - base).toBeGreaterThan((apart - 2 * base) * 1.4);
    expect(together).toBeGreaterThan(base * 1.4);
  });

  it('battery: neighbours keep charging each other', () => {
    /** Ults cast by the same three units, side by side or out of reach. */
    const casts = (rows: readonly number[]): number => {
      const sim = createBattle();
      const team = [
        ['0063', 'abra_synchronize'],
        ['0025', 'pikachu_live_wire'],
        ['0001', 'bulbasaur_solar_sharing'],
      ].map(([id, branchId], i) => {
        const unit = addUnit(sim, id, 4, rows[i]);
        unit.data.branchId = branchId;
        unit.data.autoUlt = true;
        // Something to shoot at, in reach of this unit only.
        addDummy(sim, '0019', 5, rows[i]);
        return unit;
      });
      run(sim, 40000);
      expect(team).toHaveLength(3);
      return eventsOf(sim, 'ult-cast').length;
    };
    expect(casts([7, 8, 9])).toBeGreaterThan(casts([4, 8, 12]) * 1.3);
  });
});
