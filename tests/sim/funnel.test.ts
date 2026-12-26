import { describe, expect, it } from 'vitest';
import { ENEMY_SPECIES } from '../../src/data/pokemon';
import type { WaveDefinition } from '../../src/data/waves';
import { planGroundRoute, type GridPoint } from '../../src/engine/pathfinding';
import { BOSS_HP_MULT } from '../../src/engine/rules';
import { createSeededRng, type RunSim } from '../../src/engine/sim';
import { createExpertTactics } from '../../src/engine/sim/bots/expertCombat';
import { prepareExpert } from '../../src/engine/sim/bots/expertPrep';
import { Funnel, planFunnel } from '../../src/engine/sim/bots/funnel';
import { getApproaches } from '../../src/engine/sim/bots/placement';
import { EXPERT_SKILL, type Plan } from '../../src/engine/sim/bots/skill';
import {
  addDummy,
  addUnit,
  createBattle,
  createPrepSim,
  eventsOf,
  quietWave,
  runUntil,
} from './helpers';

const WAVES = [quietWave(), quietWave()];
const PORTALS: Record<string, GridPoint> = {
  north: { gx: 13, gy: 0 },
  south: { gx: 14, gy: 17 },
  west: { gx: 0, gy: 8 },
  east: { gx: 27, gy: 9 },
};

function openPortals(sim: RunSim, ...sides: string[]): void {
  sim.state.portals = sides.map((side) => ({
    id: side,
    side: side as 'north',
    cells: [PORTALS[side]],
  }));
}

type SpawnGroup = WaveDefinition['spawns'][number];

function waveOf(...groups: Partial<SpawnGroup>[]): WaveDefinition {
  const [wave] = WAVES;
  const spawns = groups.map((g) => ({ ...wave.spawns[0], count: 1, ...g }));
  return { ...wave, spawns };
}

/** Where each portal's ground enemies step into the courtyard. */
function getEntries(sim: RunSim): (string | undefined)[] {
  return sim.state.portals.map(({ cells }) => {
    const { tiles, structures } = sim.state;
    const walls = structures.map((s) => s.data);
    const route = planGroundRoute(cells[0], tiles, walls, false);
    if (!route || route.targetWall) return undefined;
    const { gx, gy } = route.path.find(
      (p) => p.gx >= 10 && p.gx <= 17 && p.gy >= 6 && p.gy <= 11,
    )!;
    if (gy === 6) return 'north';
    if (gy === 11) return 'south';
    return gx === 10 ? 'west' : 'east';
  });
}

describe('a funnel', () => {
  it.each([
    [['north', 'east']],
    [['south', 'west']],
    [['north', 'south', 'west']],
    [['east', 'north', 'south']],
  ])('sends %j through one gate', (sides) => {
    const sim = createPrepSim({ waves: WAVES });
    openPortals(sim, ...sides);
    expect(new Set(getEntries(sim)).size).toBe(sides.length);
    new Funnel().build(sim);
    const entries = getEntries(sim);
    expect(new Set(entries).size).toBe(1);
    expect(sides).toContain(entries[0]);
  });

  it('needs no walls for a single route', () => {
    const sim = createPrepSim({ waves: WAVES });
    openPortals(sim, 'north');
    expect(planFunnel(sim)).toEqual([]);
  });

  it('is free, spares what stands in its way, and leaves nothing behind', () => {
    const sim = createPrepSim({ waves: WAVES });
    openPortals(sim, 'north', 'east');
    const [tile] = planFunnel(sim)!;
    const unit = addUnit(sim, '0025', tile.gx, tile.gy);
    sim.state.gold = 100;
    expect(sim.placeStructure('berry_bush', 12, 7)).toBe(true);
    const { gold } = sim.state;
    const funnel = new Funnel();
    funnel.build(sim);
    funnel.build(sim);
    expect(planFunnel(sim)).toEqual([]);
    expect(funnel.uids.size).toBeGreaterThan(0);
    expect(sim.state.gold).toBe(gold);
    expect([unit.data.gx, unit.data.gy]).not.toEqual([tile.gx, tile.gy]);
    funnel.remove(sim);
    expect(sim.state.gold).toBe(gold);
    expect(sim.state.structures.map((s) => s.data.kind)).toEqual([
      'berry_bush',
    ]);
  });

  it('closes a gate with a single layer of barricades', () => {
    const sim = createPrepSim({ waves: WAVES });
    openPortals(sim, 'north', 'south', 'west');
    expect(planFunnel(sim)!.length).toBeLessThanOrEqual(6);
  });

  it.each([
    ['walkers', true, '0019'],
    ['wall-breakers', false, '0074'],
    ['flyers', false, '0041'],
  ])('against %s goes up: %s', (_, isUp, speciesId) => {
    const sim = createPrepSim({ waves: [waveOf({ speciesId }), WAVES[1]] });
    openPortals(sim, 'north', 'east');
    const funnel = new Funnel();
    funnel.build(sim);
    expect(funnel.uids.size > 0).toBe(isUp);
  });

  it('stays up when the bot braces its team with walls', () => {
    const sim = createPrepSim({ waves: WAVES });
    openPortals(sim, 'north', 'east');
    addUnit(sim, '0025', 15, 11);
    const plan: Plan = {
      tag: 'fortress',
      skill: EXPERT_SKILL,
      rng: createSeededRng(2),
      funnel: new Funnel(),
    };
    prepareExpert(sim, plan);
    expect(new Set(getEntries(sim)).size).toBe(1);
  });
});

describe('the bots expect', () => {
  function getLastTile(speciesId: string, walls: number[][]): GridPoint {
    const sim = createPrepSim({ waves: [waveOf({ speciesId }), WAVES[1]] });
    openPortals(sim, 'west');
    sim.state.gold = 1000;
    for (const [gx, gy] of walls) sim.placeStructure('stone_wall', gx, gy);
    return getApproaches(sim)[0].tiles.at(-1)!;
  }
  const bridge = [
    [9, 8],
    [9, 9],
  ];

  it('wall-breakers in front of the wall they attack', () => {
    expect(getLastTile('0074', []).gx).toBe(13);
    expect(getLastTile('0074', bridge).gx).toBe(8);
  });

  it('bosses to matter as much as their HP', () => {
    const groups = [{ speciesId: '0094', isBoss: true }, { speciesId: '0019' }];
    const sim = createPrepSim({ waves: [waveOf(...groups), WAVES[1]] });
    openPortals(sim, 'west');
    const [boss, walker] = getApproaches(sim).map((a) => a.weight);
    const { '0094': gengar, '0019': rattata } = ENEMY_SPECIES;
    expect(boss / walker).toBeCloseTo(
      (BOSS_HP_MULT * gengar.maxHp) / rattata.maxHp,
    );
  });

  it('siege shooters where the first structure comes into range', () => {
    expect(getLastTile('0082', []).gx).toBe(13);
    expect(getLastTile('0082', [[12, 8]]).gx).toBe(8);
    // Magnemite only shoots in passing.
    expect(getLastTile('0081', [[12, 8]]).gx).toBe(13);
  });
});

it('the expert leaves enemies alone that are busy with a wall', () => {
  const play = (hasWall: boolean): number => {
    const sim = createBattle();
    addUnit(sim, '0025', 17, 10);
    if (hasWall) {
      sim.state.phase = 'PREP';
      sim.state.gold = 1000;
      for (const gy of [8, 9]) sim.placeStructure('stone_wall', 9, gy);
      sim.state.phase = 'COMBAT';
    }
    addDummy(sim, '0074', 8, 8);
    runUntil(sim, () => sim.state.enemies[0].path.length > 0);
    createExpertTactics({
      tag: null,
      skill: EXPERT_SKILL,
      rng: createSeededRng(2),
    })(sim, EXPERT_SKILL.lookEveryMs);
    return eventsOf(sim, 'unit-moved').length;
  };
  expect(play(false)).toBe(1);
  expect(play(true)).toBe(0);
});
