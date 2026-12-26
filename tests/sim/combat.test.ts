import { describe, expect, it } from 'vitest';
import type { WaveDefinition } from '../../src/data/waves';
import { getEnemySpawnStats, getWaveClearGold } from '../../src/engine/rules';
import {
  addUlt,
  castUltimate,
  dealDamage,
  inflictStatus,
  placeHazard,
  type SimHooks,
} from '../../src/engine/sim';
import { damageStructure } from '../../src/engine/sim/structures';
import { findTargetInRange } from '../../src/engine/sim/units';
import {
  addDummy,
  addEnemy,
  addUnit,
  createBattle,
  createPrepSim,
  eventsOf,
  quietWave,
  run,
  runUntil,
  type TestSim,
} from './helpers';

function lost(enemy: { hp: number; maxHp: number }): number {
  return enemy.maxHp - enemy.hp;
}

describe('spawning', () => {
  const wave: WaveDefinition = {
    ...quietWave(),
    spawns: [
      { side: 'both', speciesId: '0019', count: 3, intervalMs: 1000 },
      {
        side: 'both',
        speciesId: '0010',
        count: 2,
        intervalMs: 1000,
        delayMs: 500,
      },
    ],
  };

  it('overlaps groups on their own delays', () => {
    const sim = createPrepSim({ waves: [wave] });
    sim.startWave();
    expect(sim.state.spawnQueue.map((s) => [s.spawnAtMs, s.speciesId])).toEqual(
      [
        [0, '0019'],
        [500, '0010'],
        [1000, '0019'],
        [1500, '0010'],
        [2000, '0019'],
      ],
    );
    run(sim, 1000);
    expect(sim.state.enemies.map((e) => e.speciesId)).toEqual([
      '0019',
      '0010',
      '0019',
    ]);
  });

  it('applies the wave and difficulty multipliers once', () => {
    const tough = { ...wave, hpMult: 2 };
    const sim = createPrepSim({ waves: [tough], difficulty: 'hard' });
    sim.startWave();
    run(sim, 100);
    const [enemy] = sim.state.enemies;
    const stats = getEnemySpawnStats(tough.spawns[0], tough, 'hard');
    expect(enemy).toMatchObject({
      maxHp: stats?.maxHp,
      atk: stats?.atk,
      bounty: stats?.bounty,
    });
  });
});

describe('damage and credit', () => {
  it('pays bounty, ult charge and AP for kills', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0025', 11, 6);
    sim.state.ap = 0;
    sim.state.kills = 5;
    const { gold } = sim.state;
    const enemy = addEnemy(sim, '0019', 20, 14);
    dealDamage(sim, enemy, {
      amount: 1e4,
      sourceUid: unit.data.uid,
      element: null,
      kind: 'basic',
    });
    expect(sim.state.gold).toBe(gold + enemy.bounty);
    expect(sim.state.ap).toBe(1);
    expect(unit.data.ult).toBeGreaterThan(0);
    expect(eventsOf(sim, 'enemy-killed')).toHaveLength(1);
    run(sim, 25);
    expect(sim.state.enemies).toEqual([]);
  });

  it.each([
    ['burn', 0],
    ['poison', 1],
  ] as const)('credits %s to the unit that applied it', (kind, speed) => {
    const sim = createBattle();
    const unit = addUnit(sim, '0004', 10, 14);
    const enemy = addEnemy(sim, '0019', 20, 3, { speed, hp: 12 });
    inflictStatus(sim, enemy, kind, 5, unit.data.uid);
    run(sim, 3000);
    expect(enemy.hp).toBe(0);
    expect(unit.data.damageDealt).toBe(12);
    expect(unit.data.ult).toBeGreaterThan(0);
    expect(eventsOf(sim, 'enemy-killed')[0].sourceUid).toBe(unit.data.uid);
  });
});

describe('targeting', () => {
  it('takes the enemy closest to the Core first, not one held at a wall', () => {
    const sim = createPrepSim({ waves: [quietWave(), quietWave()] });
    sim.state.gold = 1000;
    for (const gy of [8, 9]) sim.placeStructure('stone_wall', 9, gy);
    const unit = addUnit(sim, '0025', 10, 10);
    sim.startWave();
    const held = addDummy(sim, '0074', 8, 9);
    const loose = addDummy(sim, '0019', 11, 9);
    runUntil(sim, () => held.path.length > 0 && loose.path.length > 0);
    expect(held.path.length).toBeLessThan(loose.path.length);
    expect(findTargetInRange(sim, unit, 3)).toBe(loose);
  });
});

describe('shooters', () => {
  /** How far one gets in 6 seconds of shooting at a Geodude, and its shots. */
  function approach(speciesId: string): { tiles: number; shots: number } {
    const sim = createBattle();
    const unit = addUnit(sim, '0074', 11, 8);
    unit.data.maxHp = unit.data.hp = 1e6;
    unit.data.attackCooldownMs = Infinity;
    const enemy = addEnemy(sim, speciesId, 5, 8, { hp: 1e6, maxHp: 1e6 });
    run(sim, 6000);
    const shots = eventsOf(sim, 'enemy-attacked').length;
    return { tiles: enemy.gx - 5, shots };
  }

  it('walk on between shots until the Core is in range', () => {
    const { tiles, shots } = approach('0081');
    expect(shots).toBeGreaterThan(2);
    // 3 tiles from the Core at 13.
    expect(tiles).toBe(5);
  });

  it('stay at full range when they are made for sieges', () => {
    const { tiles, shots } = approach('0082');
    expect(shots).toBeGreaterThan(2);
    expect(tiles).toBe(2);
  });
});

describe('projectiles', () => {
  it('deal damage after their travel time in sim time', () => {
    const sim = createBattle();
    addUnit(sim, '0025', 11, 6);
    const enemy = addDummy(sim, '0019', 13, 6);
    sim.step(25);
    const [shot] = sim.state.projectiles;
    expect(shot.durationMs).toBeGreaterThanOrEqual(90);
    expect(lost(enemy)).toBe(0);
    runUntil(sim, () => lost(enemy) > 0, shot.durationMs + 50);
    expect(sim.state.projectiles).toEqual([]);
    expect(eventsOf(sim, 'projectile-landed')).toHaveLength(1);
  });

  it('do not reach into the next wave', () => {
    const sim = createPrepSim({
      waves: [{ ...quietWave(), spawns: [] }, quietWave()],
    });
    addUnit(sim, '0025', 11, 6);
    sim.startWave();
    const enemy = addDummy(sim, '0019', 13, 6);
    sim.step(25);
    expect(sim.state.projectiles).toHaveLength(1);
    dealDamage(sim, enemy, {
      amount: 1e7,
      sourceUid: null,
      element: null,
      kind: 'basic',
    });
    sim.step(25);
    expect(sim.state.phase).toBe('REWARD');
    expect(sim.state.projectiles).toEqual([]);
  });
});

/** Closes a ring of walls around the Core so that nobody can walk in. */
function ringOfWalls(sim: TestSim): void {
  sim.state.gold = 1e5;
  for (let gx = 11; gx <= 16; gx++) {
    for (let gy = 6; gy <= 11; gy++) {
      const isRing = gx === 11 || gx === 16 || gy === 6 || gy === 11;
      if (isRing) sim.placeStructure('wood_wall', gx, gy);
    }
  }
}

describe('structures', () => {
  it('are broken by ground enemies that have no way around', () => {
    const sim = createPrepSim({ waves: [quietWave()] });
    ringOfWalls(sim);
    sim.startWave();
    addEnemy(sim, '0019', 4, 8);
    runUntil(sim, () => eventsOf(sim, 'structure-destroyed').length > 0);
    const before = sim.state.coreHp;
    runUntil(sim, () => sim.state.coreHp < before);
    expect(sim.state.structures.filter((s) => s.data.ruined)).toHaveLength(1);
  });

  it('draw wall-breakers in from beside their route', () => {
    const brokenBy = (speciesId: string): number => {
      const sim = createPrepSim({ waves: [quietWave()] });
      sim.state.gold = 1e5;
      expect(sim.placeStructure('berry_bush', 5, 10)).toBe(true);
      sim.startWave();
      addEnemy(sim, speciesId, 2, 8);
      runUntil(sim, () => sim.state.coreHp < sim.state.coreMaxHp);
      return sim.state.structures.filter((s) => s.data.ruined).length;
    };
    expect(brokenBy('0074')).toBe(1);
    expect(brokenBy('0019')).toBe(0);
  });

  it('do not trap enemies in front of a unit they cannot get to', () => {
    const sim = createPrepSim({ waves: [quietWave()] });
    sim.state.gold = 1e5;
    for (const [gx, gy] of [
      [9, 8],
      [8, 9],
      [7, 9],
      [6, 9],
      [5, 9],
    ]) {
      expect(sim.placeStructure('stone_wall', gx, gy)).toBe(true);
    }
    addUnit(sim, '0143', 7, 10).data.attackCooldownMs = 1e9;
    sim.startWave();
    addEnemy(sim, '0019', 2, 8, { hp: 1e6, maxHp: 1e6 });
    runUntil(sim, () => sim.state.coreHp < sim.state.coreMaxHp);
    expect(sim.state.coreHp).toBeLessThan(sim.state.coreMaxHp);
  });

  it('leave enemies free to walk up to a unit two tiles off their route', () => {
    const sim = createPrepSim({ waves: [quietWave()] });
    const { data } = addUnit(sim, '0143', 7, 10);
    data.attackCooldownMs = 1e9;
    sim.startWave();
    addEnemy(sim, '0019', 2, 8, { hp: 1e6, maxHp: 1e6 });
    runUntil(sim, () => data.hp < data.maxHp);
    expect(sim.state.coreHp).toBe(sim.state.coreMaxHp);
  });

  it('do not stop flying and burrowing enemies', () => {
    for (const speciesId of ['0041', '0050']) {
      const sim = createPrepSim({ waves: [quietWave()] });
      ringOfWalls(sim);
      sim.startWave();
      addEnemy(sim, speciesId, 4, 8);
      runUntil(sim, () => sim.state.coreHp < sim.state.coreMaxHp);
      expect(sim.state.structures.some((s) => s.data.ruined)).toBe(false);
    }
  });

  it('take effect as traps, retaliation and support', () => {
    const sim = createPrepSim({ waves: [quietWave()] });
    sim.state.gold = 1e5;
    sim.placeStructure('barrel', 6, 8);
    sim.placeStructure('berry_bush', 11, 7);
    sim.startWave();
    const unit = addUnit(sim, '0025', 12, 7);
    unit.data.hp = 10;
    const enemy = addEnemy(sim, '0019', 4, 8, { hp: 1e4, maxHp: 1e4 });
    runUntil(sim, () => eventsOf(sim, 'barrel-exploded').length > 0);
    expect(lost(enemy)).toBe(85);
    run(sim, 1000);
    expect(unit.data.hp).toBeGreaterThan(10);
  });
});

describe('hazards', () => {
  it('hit each enemy once and run out of charges', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0028', 24, 14);
    placeHazard(sim, 'spikes', 8, 8, unit.data.uid, 30);
    const [hazard] = sim.state.hazards;
    const enemy = addDummy(sim, '0019', 8, 8);
    run(sim, 500);
    expect(lost(enemy)).toBeGreaterThan(0);
    expect(unit.data.damageDealt).toBe(lost(enemy));
    const after = enemy.hp;
    const { charges } = hazard;
    run(sim, 500);
    expect(enemy.hp).toBe(after);
    for (let i = 0; i < charges; i++) addDummy(sim, '0019', 8, 8);
    run(sim, 100);
    expect(sim.state.hazards).not.toContain(hazard);
  });

  it('leave with the wave', () => {
    const sim = createPrepSim({
      waves: [{ ...quietWave(), spawns: [] }, quietWave()],
    });
    const unit = addUnit(sim, '0028', 24, 14);
    sim.startWave();
    placeHazard(sim, 'spikes', 8, 8, unit.data.uid, 30);
    sim.step(25);
    expect(sim.state.phase).toBe('REWARD');
    expect(sim.state.hazards).toEqual([]);
  });
});

describe('held items', () => {
  it('Focus Sash endures one lethal hit per wave', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0025', 11, 6, ['focus_sash']);
    addDummy(sim, '0019', 11, 5, { atk: 1e4 });
    runUntil(sim, () => unit.data.hp === 1);
    expect(unit.data.fainted).toBe(false);
    expect(eventsOf(sim, 'unit-endured')).toHaveLength(1);
    runUntil(sim, () => unit.data.fainted, 5000);
  });

  it('Oran Berry heals once when HP runs low', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0143', 11, 6, ['oran_charm']);
    addDummy(sim, '0019', 11, 5, { atk: 40 });
    unit.data.hp = Math.round(unit.data.maxHp * 0.36);
    run(sim, 3000);
    const heals = eventsOf(sim, 'unit-healed').filter(
      (e) => e.source === 'item',
    );
    expect(heals.map((h) => h.amount)).toEqual([
      Math.round(unit.data.maxHp * 0.2),
    ]);
  });

  it('Leftovers restore HP every four seconds', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0143', 11, 6, ['leftovers']);
    unit.data.hp = 100;
    run(sim, 3900);
    expect(unit.data.hp).toBe(100);
    run(sim, 200);
    expect(unit.data.hp).toBe(100 + Math.round(unit.data.maxHp * 0.02));
  });

  it('Life Orb costs HP but never the last one', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0066', 11, 6, ['life_orb']);
    addDummy(sim, '0019', 11, 5);
    sim.step(25);
    expect(unit.data.hp).toBeLessThan(unit.data.maxHp);
    unit.data.hp = 2;
    run(sim, 5000);
    expect(unit.data.hp).toBe(1);
    expect(unit.data.fainted).toBe(false);
  });
});

describe('ultimates', () => {
  it('blast every enemy in the area and spend the charge', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0004', 11, 14);
    const near = [8, 9].map((gx) => addDummy(sim, '0019', gx, 8));
    const far = addDummy(sim, '0019', 4, 8);
    unit.data.ult = unit.data.ultMax;
    expect(sim.castUlt(unit.data.uid, 8, 8)).toBe(true);
    expect(near.every((e) => lost(e) > 0)).toBe(true);
    expect(lost(far)).toBe(0);
    expect(unit.data.ult).toBe(0);
    expect(sim.castUlt(unit.data.uid, 8, 8)).toBe(false);
  });

  it('heal allies', () => {
    const sim = createBattle();
    const healer = addUnit(sim, '0113', 11, 6);
    const ally = addUnit(sim, '0143', 12, 6);
    ally.data.hp = 10;
    castUltimate(sim, healer, 12, 6);
    expect(ally.data.hp).toBeGreaterThan(10);
    expect(healer.data.healingDone).toBe(ally.data.hp - 10);
  });

  it('snipe one target and need one', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0018', 11, 12);
    unit.data.ult = unit.data.ultMax;
    expect(sim.castUlt(unit.data.uid, 8, 8)).toBe(false);
    const target = addDummy(sim, '0019', 8, 8);
    const other = addDummy(sim, '0019', 9, 8, { hp: 10 });
    expect(sim.castUlt(unit.data.uid, 8, 8)).toBe(true);
    expect([lost(target) > 0, other.hp]).toEqual([true, 10]);
  });

  it('chain a storm through a group and stun its first target', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0026', 11, 14);
    const group = [8, 9, 10].map((gx) => addDummy(sim, '0019', gx, 8));
    castUltimate(sim, unit, 8, 8);
    expect(group.every((e) => lost(e) > 0)).toBe(true);
    expect(group[0].statuses.stunMs).toBeGreaterThan(0);
  });

  it('push enemies away', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0143', 11, 14);
    const enemy = addDummy(sim, '0019', 9, 8);
    const { x } = enemy;
    castUltimate(sim, unit, 8, 8);
    expect(enemy.x).toBeGreaterThan(x);
  });

  it('leave hazards on the ground', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0028', 11, 14);
    castUltimate(sim, unit, 6, 8);
    expect(sim.state.hazards).toHaveLength(5);
  });

  it('can be cast for free at reduced power', () => {
    const cast = (options?: { isFree?: boolean; power?: number }): number[] => {
      const sim = createBattle();
      const unit = addUnit(sim, '0004', 11, 14);
      unit.data.ult = 40;
      const enemy = addDummy(sim, '0019', 8, 8);
      castUltimate(sim, unit, 8, 8, options);
      return [unit.data.ult, lost(enemy)];
    };
    const [spent, full] = cast();
    const [kept, half] = cast({ isFree: true, power: 0.5 });
    expect([spent, kept]).toEqual([0, 40]);
    expect(half / full).toBeCloseTo(0.5, 1);
  });
});

describe('moving in combat', () => {
  it('costs 1 AP, takes time to walk, and teleporters arrive at once', () => {
    const sim = createBattle();
    const walker = addUnit(sim, '0025', 11, 6);
    const teleporter = addUnit(sim, '0063', 12, 6);
    const { ap } = sim.state;
    expect(sim.orderMove(walker.data.uid, 11, 4)).toBe(true);
    expect(sim.orderMove(teleporter.data.uid, 16, 6)).toBe(true);
    expect(sim.state.ap).toBe(ap - 2);
    expect([teleporter.data.gx, walker.data.gy]).toEqual([16, 6]);
    runUntil(sim, () => walker.movePath.length === 0, 3000);
    expect(walker.data.gy).toBe(4);
    sim.state.ap = 0;
    expect(sim.orderMove(walker.data.uid, 11, 6)).toBe(false);
  });
});

describe('end of a wave', () => {
  it('pays the clear bonus once and offers rewards', () => {
    const sim = createPrepSim({
      waves: [{ ...quietWave(), spawns: [] }, quietWave()],
    });
    const { gold } = sim.state;
    sim.startWave();
    sim.step(25);
    expect(sim.state.phase).toBe('REWARD');
    expect(sim.state.gold).toBe(gold + getWaveClearGold(1, 'normal'));
    expect(sim.state.rewardChoices.length).toBeGreaterThanOrEqual(3);
  });

  it('sends the last enemies to the Core when a fight drags on', () => {
    const wave = { ...quietWave(), spawns: [] };
    const sim = createPrepSim({ waves: [wave, quietWave()] });
    // Magneton cannot hurt Geodude, and Geodude cannot reach Magneton.
    addUnit(sim, '0074', 11, 5);
    sim.startWave();
    sim.state.spawnQueue = [
      {
        spawnAtMs: 0,
        speciesId: '0082',
        point: { gx: 8, gy: 5 },
        isBoss: false,
      },
    ];
    run(sim, 44000);
    expect(sim.state.coreHp).toBe(sim.state.coreMaxHp);
    run(sim, 10000);
    expect(sim.state.isFinalRush).toBe(true);
    expect(sim.state.coreHp).toBeLessThan(sim.state.coreMaxHp);
  });
});

describe('hooks', () => {
  it('are called at each point of the contract', () => {
    const calls: string[] = [];
    const log = (name: string) => (): void => {
      calls.push(name);
    };
    const hooks: Partial<SimHooks> = {
      onHit: log('hit'),
      onKill: log('kill'),
      onUltOverflow: log('overflow'),
      onEnemyMovedTile: log('tile'),
      onStructureDamaged: log('structure-damaged'),
      onStructureBroken: log('structure-broken'),
      onUnitDamaged: log('unit-damaged'),
      onUnitFainted: log('faint'),
      onTick: log('tick'),
      onWaveStart: log('wave-start'),
      onWaveEnd: log('wave-end'),
      onUnitMoved: (_sim, _unit, move) =>
        calls.push(`moved ${move.apSpent} ${move.tiles} from ${move.from.gx}`),
      onUltCast: (_sim, unit, target) =>
        calls.push(
          `ult ${unit.data.ult} ${target.gx} dealt ${unit.data.damageDealt}`,
        ),
      modifyDamage: (_sim, _enemy, hit) => hit.amount * 2,
    };
    const sim = createPrepSim({
      hooks,
      waves: [{ ...quietWave(), spawns: [] }, quietWave()],
    });
    sim.state.gold = 1e4;
    sim.placeStructure('wood_wall', 9, 9);
    sim.startWave();
    const unit = addUnit(sim, '0143', 11, 6);
    const enemy = addDummy(sim, '0019', 11, 5, { atk: 1e4, speed: 3 });
    sim.orderMove(unit.data.uid, 12, 6);
    unit.data.ult = unit.data.ultMax;
    addUlt(sim, unit, 10);
    sim.castUlt(unit.data.uid, 11, 5);
    dealDamage(sim, enemy, {
      amount: 50,
      sourceUid: null,
      element: null,
      kind: 'hazard',
    });
    expect(eventsOf(sim, 'enemy-damaged').at(-1)?.amount).toBe(100);
    runUntil(sim, () => unit.data.fainted);
    damageStructure(sim, sim.state.structures[0], 1e4, enemy);
    runUntil(sim, () => calls.includes('tile'));
    enemy.hp = 1;
    dealDamage(sim, enemy, {
      amount: 1,
      sourceUid: null,
      element: null,
      kind: 'hazard',
    });
    sim.step(25);
    expect(sim.state.phase).toBe('REWARD');
    expect(new Set(calls)).toEqual(
      new Set([
        'wave-start',
        'tick',
        'moved 1 1 from 11',
        'overflow',
        'ult 0 11 dealt 0',
        'hit',
        'kill',
        'tile',
        'unit-damaged',
        'faint',
        'structure-damaged',
        'structure-broken',
        'wave-end',
      ]),
    );
  });

  it('can change damage to units and structures', () => {
    const sim = createPrepSim({
      waves: [quietWave()],
      hooks: {
        modifyUnitDamage: () => 7,
        modifyStructureDamage: () => 3,
      },
    });
    ringOfWalls(sim);
    sim.startWave();
    const unit = addUnit(sim, '0143', 9, 5);
    addDummy(sim, '0019', 9, 4, { atk: 50 });
    addEnemy(sim, '0074', 4, 8);
    runUntil(sim, () => eventsOf(sim, 'structure-damaged').length > 0);
    expect(eventsOf(sim, 'structure-damaged')[0].amount).toBe(3);
    expect((unit.data.maxHp - unit.data.hp) % 7).toBe(0);
    expect(unit.data.hp).toBeLessThan(unit.data.maxHp);
  });
});
