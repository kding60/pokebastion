import { describe, expect, it } from 'vitest';
import type { SimUnit, UnitMove } from '../../src/engine/sim';
import { hurtUnit } from '../../src/engine/sim';
import { isValidUnitTile } from '../../src/engine/sim/state';
import { getUltChargeMult } from '../../src/engine/rules';
import {
  addDummy,
  addUnit,
  createBattle,
  createPrepSim,
  quietWave,
  run,
  type TestSim,
} from './helpers';

/** Ends the running wave without a single enemy left. */
function clearField(sim: TestSim): void {
  sim.state.enemies = [];
  sim.state.spawnQueueIndex = sim.state.spawnQueue.length;
  sim.step(25);
  expect(sim.state.phase).toBe('REWARD');
}

function tileOf({ data }: SimUnit): string {
  return `${data.gx},${data.gy}`;
}

function wallColumn(gx: number, from: number, to: number): TestSim {
  const sim = createPrepSim({ waves: [quietWave(), quietWave()] });
  sim.state.gold = 1e4;
  for (let gy = from; gy <= to; gy++) sim.placeStructure('stone_wall', gx, gy);
  return sim;
}

describe('where Pokémon end up after a wave', () => {
  it('lets them walk through their own walls, but not stay there', () => {
    const sim = wallColumn(8, 4, 13);
    const unit = addUnit(sim, '0025', 7, 8);
    sim.startWave();
    expect(sim.orderMove(unit.data.uid, 10, 8)).toBe(true);
    while (tileOf(unit) !== '8,8') sim.step(25);
    clearField(sim);
    const { gx, gy, speciesId } = unit.data;
    expect(Math.max(Math.abs(gx - 8), Math.abs(gy - 8))).toBe(1);
    sim.state.units = [];
    expect(isValidUnitTile(sim.state, gx, gy, speciesId)).toBe(true);
  });

  it('gives a tile to the Pokémon that stood there, not to one passing by', () => {
    const sim = createBattle();
    const walker = addUnit(sim, '0025', 5, 8);
    const guard = addUnit(sim, '0143', 7, 8);
    sim.orderMove(walker.data.uid, 9, 8);
    while (tileOf(walker) !== '7,8') sim.step(25);
    clearField(sim);
    expect(tileOf(guard)).toBe('7,8');
    expect(tileOf(walker)).not.toBe('7,8');
  });

  it('moves a Pokémon that fainted on top of another', () => {
    const sim = createBattle();
    const guard = addUnit(sim, '0143', 7, 8);
    const walker = addUnit(sim, '0025', 5, 8);
    sim.orderMove(walker.data.uid, 9, 8);
    while (tileOf(walker) !== '7,8') sim.step(25);
    hurtUnit(sim, walker, 1e6, null);
    clearField(sim);
    expect(tileOf(guard)).toBe('7,8');
    expect(tileOf(walker)).not.toBe('7,8');
  });
});

describe('a move cut short by fainting', () => {
  it('is not added to the next one', () => {
    const moves: UnitMove[] = [];
    const sim = createBattle({
      hooks: { onUnitMoved: (_sim, _unit, move) => moves.push({ ...move }) },
    });
    const unit = addUnit(sim, '0025', 5, 8);
    sim.orderMove(unit.data.uid, 11, 8);
    while (tileOf(unit) !== '7,8') sim.step(25);
    hurtUnit(sim, unit, 1e6, null);
    Object.assign(unit.data, { fainted: false, hp: unit.data.maxHp });
    sim.orderMove(unit.data.uid, 8, 8);
    run(sim, 1500);
    expect(moves).toEqual([{ apSpent: 1, tiles: 1, from: { gx: 7, gy: 8 } }]);
  });
});

describe('Ult charge items', () => {
  it('speed up every kind of charge a Pokémon earns', () => {
    expect(getUltChargeMult('0143', [], [], ['wise_glasses'])).toBeCloseTo(
      1.15,
    );
    const chargeFromHit = (items: string[]): number => {
      const sim = createBattle();
      // Snorlax charges from being hit, not from attacking.
      const unit = addUnit(sim, '0143', 11, 6, items);
      unit.data.ult = 0;
      hurtUnit(sim, unit, 10, null);
      return unit.data.ult;
    };
    expect(chargeFromHit(['kings_rock'])).toBeCloseTo(chargeFromHit([]) * 1.25);
  });
});

describe('bonus damage against certain targets', () => {
  const ultDamage = (
    speciesId: string,
    items: string[],
    target: { isBoss?: boolean; hp?: number } = {},
  ): number => {
    const sim = createBattle();
    const unit = addUnit(sim, speciesId, 11, 6, items);
    const foe = addDummy(sim, '0019', 12, 5, target);
    const { hp } = foe;
    unit.data.ult = unit.data.ultMax;
    sim.castUlt(unit.data.uid, 12, 5);
    return hp - foe.hp;
  };

  it.each([
    ['expert_belt', 1.2, { isBoss: true }],
    ['sacred_crown', 1.25, { isBoss: true }],
    ['bloodthirsty_edge', 1.25, { hp: 4e5 }],
  ])('%s counts for Ults as well', (item, mult, target) => {
    // Items also raise ATK; only what depends on the target is compared.
    const ratio =
      ultDamage('0011', [item], target) / ultDamage('0011', [], target);
    const plain = ultDamage('0011', [item]) / ultDamage('0011', []);
    expect(ratio / plain).toBeCloseTo(mult, 1);
  });
});
