import { describe, expect, it } from 'vitest';
import {
  HELD_ITEMS,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../../src/data/pokemon';
import { getStructureBuildCost, MAX_HELD_ITEMS } from '../../src/engine/rules';
import type { SimUnit } from '../../src/engine/sim';
import type { ReserveMember, StructureKind } from '../../src/types';
import { addUnit, createPrepSim, type TestSim } from './helpers';

function bench(
  sim: TestSim,
  speciesId: string,
  over: Partial<ReserveMember> = {},
): string {
  const uid = `bench-${sim.state.reserve.length}`;
  sim.state.reserve.push({
    uid,
    speciesId,
    branchId: null,
    hpRatio: 1,
    fainted: false,
    ...over,
  });
  return uid;
}

function condition({ data }: SimUnit): unknown {
  const { speciesId, branchId, hp, maxHp, fainted, ult } = data;
  return { speciesId, branchId, hp, maxHp, fainted, ult };
}

describe('the reserve', () => {
  it.each([
    ['hurt', { hp: 40 }],
    ['fainted', { hp: 0, fainted: true }],
  ])('gives a %s Pokémon back exactly as it was', (_name, state) => {
    const sim = createPrepSim();
    sim.state.gold = 1000;
    const unit = addUnit(sim, '0143', 11, 6, ['leftovers']);
    const [branch] = POKEMON_SPECIES['0143'].branches;
    sim.specializeUnit(unit.data.uid, branch.id);
    Object.assign(unit.data, state, { ult: 33 });
    const before = condition(unit);
    const { gold } = sim.state;

    sim.swapReserve(unit.data.uid, bench(sim, '0007'));
    expect(unit.data).toMatchObject({ speciesId: '0007', fainted: false });
    expect(unit.data.branchId).toBeNull();
    sim.swapReserve(unit.data.uid, sim.state.reserve[0].uid);
    expect(condition(unit)).toEqual(before);
    expect(sim.state.gold).toBe(gold);

    // Deployed on its own, it is still no better off.
    sim.swapReserve(unit.data.uid, sim.state.reserve[0].uid);
    const uid = sim.deployReserve(sim.state.reserve[0].uid);
    const deployed = sim.state.units.find((u) => u.data.uid === uid);
    expect(deployed?.data).toMatchObject({
      speciesId: '0143',
      branchId: branch.id,
      fainted: state.hp === 0,
    });
    expect(deployed!.data.hp / deployed!.data.maxHp).toBeCloseTo(
      state.hp / (before as { maxHp: number }).maxHp,
      1,
    );
    expect(sim.state.reserve).toEqual([]);
  });

  it('does not leave a land Pokémon standing in the water', () => {
    const sim = createPrepSim();
    const water = { gx: 9, gy: 10 };
    expect(sim.state.tiles[water.gy][water.gx]).toBe('water');
    const unit = addUnit(sim, '0007', water.gx, water.gy);
    expect(sim.swapReserve(unit.data.uid, bench(sim, '0143'))).toBe(true);
    const { gx, gy } = unit.data;
    expect(sim.state.tiles[gy][gx]).not.toBe('water');

    // A swimmer keeps the spot.
    const swimmer = addUnit(sim, '0007', water.gx, water.gy);
    sim.swapReserve(swimmer.data.uid, bench(sim, '0054'));
    expect(swimmer.data).toMatchObject(water);
  });

  it('releases one Pokémon at a time, specialization included in the price', () => {
    const sim = createPrepSim();
    const [branch] = POKEMON_SPECIES['0007'].branches;
    const plain = bench(sim, '0007');
    const special = bench(sim, '0007', { branchId: branch.id });
    const { gold } = sim.state;
    expect(sim.releaseReserve(special)).toBe(true);
    expect(sim.releaseReserve(special)).toBe(false);
    expect(sim.state.gold).toBe(gold + 35);
    expect(sim.state.reserve.map((r) => r.uid)).toEqual([plain]);
  });
});

describe('held items', () => {
  it.each(Object.keys(HELD_ITEMS))('%s never heals its holder', (itemId) => {
    const sim = createPrepSim();
    const unit = addUnit(sim, '0143', 11, 6);
    unit.data.hp = 1;
    for (let i = 0; i < MAX_HELD_ITEMS + 2; i++) {
      sim.state.heldItemInventory = [itemId];
      expect(sim.equipItem(unit.data.uid, itemId)).toBe(true);
      expect(unit.data.hp).toBe(1);
      sim.unequipItem(unit.data.uid, 0);
      expect(unit.data.hp).toBe(1);
    }
  });

  it('clamp HP when they are taken away', () => {
    const sim = createPrepSim();
    const unit = addUnit(sim, '0143', 11, 6, ['leftovers']);
    sim.unequipItem(unit.data.uid, 0);
    expect(unit.data.hp).toBe(unit.data.maxHp);
  });
});

describe('selling structures', () => {
  const kinds = Object.keys(STRUCTURE_SPECS) as StructureKind[];

  it.each(kinds)('%s: a repair beats selling and rebuilding', (kind) => {
    for (const artifacts of [[], ['amulet_coin_relic']]) {
      for (const share of [0, 0.1, 0.5, 0.9]) {
        const sim = createPrepSim();
        sim.state.gold = 1000;
        sim.state.artifacts = artifacts;
        sim.placeStructure(kind, 11, 6);
        const [struct] = sim.state.structures;
        struct.data.hp = Math.round(struct.data.maxHp * share);
        struct.data.ruined = share === 0;
        const start = sim.state.gold;
        const { uid } = struct.data;
        const hp = struct.data.hp;

        sim.repairStructure(uid);
        const repairCost = start - sim.state.gold;
        Object.assign(struct.data, { hp, ruined: share === 0 });
        sim.state.gold = start;
        sim.sellStructure(uid);
        const refund = sim.state.gold - start;
        expect(refund).toBeGreaterThan(0);
        expect(getStructureBuildCost(kind, 0) - refund).toBeGreaterThanOrEqual(
          repairCost,
        );
      }
    }
  });
});

describe('evolving', () => {
  it('keeps the auto-Ult setting of the player', () => {
    const sim = createPrepSim();
    const unit = addUnit(sim, '0004', 11, 6);
    unit.data.autoUlt = true;
    sim.toggleAutoUlt(unit.data.uid);
    sim.state.gold = 1000;
    sim.buyRareCandy(unit.data.uid, '0005');
    expect(unit.data).toMatchObject({ speciesId: '0005', autoUlt: false });
  });
});
