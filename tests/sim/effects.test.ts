import { describe, expect, it } from 'vitest';
import { CORE_CELLS } from '../../src/engine/pathfinding';
import {
  addUlt,
  applySlow,
  castUltimate,
  dealDamage,
  hurtUnit,
  inflictStatus,
  type SimEnemy,
  type SimUnit,
} from '../../src/engine/sim';
import { damageStructure } from '../../src/engine/sim/structures';
import { getStacks } from '../../src/engine/status';
import type { PokemonElementType } from '../../src/engine/typeChart';
import type { StructureKind } from '../../src/types';
import {
  addDummy,
  addUnit,
  createBattle,
  eventsOf,
  run,
  type TestSim,
} from './helpers';

/** One test per thing the effect engine can ask the simulation to do. */

function specialize(unit: SimUnit, branchId: string): SimUnit {
  unit.data.branchId = branchId;
  return unit;
}

/** A direct hit as a basic attack of the unit would deal it. */
function hit(
  sim: TestSim,
  unit: SimUnit,
  enemy: SimEnemy,
  element: PokemonElementType = 'Normal',
  amount = 100,
): void {
  dealDamage(sim, enemy, {
    amount,
    element,
    sourceUid: unit.data.uid,
    kind: 'basic',
  });
}

function build(
  sim: TestSim,
  kind: StructureKind,
  gx: number,
  gy: number,
): TestSim['state']['structures'][number] {
  const { phase, gold } = sim.state;
  sim.state.phase = 'PREP';
  sim.state.gold = 1e4;
  expect(sim.placeStructure(kind, gx, gy)).toBe(true);
  Object.assign(sim.state, { phase, gold });
  return sim.state.structures[sim.state.structures.length - 1];
}

function move(sim: TestSim, unit: SimUnit, gx: number, gy: number): void {
  sim.state.ap = Math.max(sim.state.ap, 5);
  expect(sim.orderMove(unit.data.uid, gx, gy)).toBe(true);
  for (let i = 0; i < 400 && unit.movePath.length > 0; i++) run(sim, 25);
}

const damageOf = (sim: TestSim, enemy: SimEnemy, kind: string): number[] =>
  eventsOf(sim, 'enemy-damaged')
    .filter((e) => e.enemyUid === enemy.uid && e.kind === kind)
    .map((e) => e.amount);

describe('Requests of the effect engine', () => {
  it('damage: Phase Echo hurts whoever Abra lands next to', () => {
    const sim = createBattle();
    const abra = specialize(addUnit(sim, '0063', 3, 4), 'abra_phase_echo');
    const near = addDummy(sim, '0019', 5, 9);
    const far = addDummy(sim, '0019', 5, 13);
    move(sim, abra, 5, 8);
    expect(damageOf(sim, near, 'effect')).toHaveLength(1);
    expect(damageOf(sim, far, 'effect')).toHaveLength(0);
    expect(abra.data.damageDealt).toBeGreaterThan(0);
  });

  it('status and empowered attacks: Flame Charge', () => {
    const sim = createBattle();
    const unit = specialize(
      addUnit(sim, '0004', 4, 6),
      'charmander_flame_charge',
    );
    const enemy = addDummy(sim, '0019', 5, 8);
    move(sim, unit, 5, 7);
    expect(getStacks(enemy.statuses, 'burn')).toBeGreaterThanOrEqual(2);
    expect(eventsOf(sim, 'unit-buffed').length).toBeGreaterThan(0);
    run(sim, 6000);
    const attacks = eventsOf(sim, 'enemy-damaged').filter(
      (e) => e.kind === 'basic',
    );
    expect(attacks.slice(0, 5).map((e) => e.isEmpowered)).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
    expect(attacks[0].amount).toBeGreaterThan(attacks[4].amount * 1.3);
  });

  it('stun and a hazard where it left: Dig', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0027', 4, 6), 'sandshrew_dig');
    const enemy = addDummy(sim, '0019', 5, 10);
    move(sim, unit, 5, 9);
    expect(enemy.statuses.stunMs).toBeGreaterThan(0);
    const [spikes] = sim.state.hazards;
    expect(spikes).toMatchObject({ kind: 'spikes', gx: 4, gy: 6 });
  });

  it('slow and push: Toxic Haunt', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0092', 4, 8), 'gastly_toxic_haunt');
    unit.data.attackCooldownMs = Infinity;
    const enemy = addDummy(sim, '0019', 5, 8);
    inflictStatus(sim, enemy, 'poison', 6, unit.data.uid);
    for (let i = 0; i < 5; i++) hit(sim, unit, enemy, 'Ghost');
    expect(enemy.statuses.slowMs).toBeGreaterThan(0);
    expect(enemy.gx).toBe(6);
  });

  it('pull: Whirlpool drags neighbours to its target', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0060', 4, 11), 'poliwag_whirlpool');
    unit.data.attackCooldownMs = Infinity;
    const target = addDummy(sim, '0019', 4, 8);
    const other = addDummy(sim, '0019', 6, 8);
    const { x } = other;
    for (let i = 0; i < 4; i++) hit(sim, unit, target);
    expect(other.x).toBeLessThan(x);
    expect(getStacks(other.statuses, 'soaked')).toBe(1);
  });

  it('heal: Moon Step mends the allies it lands next to', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0035', 3, 6), 'clefairy_moon_step');
    const ally = addUnit(sim, '0143', 6, 8);
    ally.data.hp = 10;
    move(sim, unit, 5, 8);
    expect(ally.data.hp).toBeGreaterThan(10 + ally.data.maxHp * 0.1);
  });

  it('shield: House Call absorbs damage, then runs out', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0113', 3, 6), 'chansey_house_call');
    const ally = addUnit(sim, '0143', 6, 8);
    move(sim, unit, 5, 8);
    const shield = Math.round(ally.data.maxHp * 0.15);
    expect(ally.shield.hp).toBe(shield);
    const { hp } = ally.data;
    hurtUnit(sim, ally, shield + 7, null);
    expect(ally.data.hp).toBe(hp - 7);
    expect(eventsOf(sim, 'unit-damaged')[0]).toMatchObject({
      amount: 7,
      absorbed: shield,
    });
    hurtUnit(sim, ally, 5, null);
    expect(ally.data.hp).toBe(hp - 12);
  });

  it('charge: Solar Sharing charges the neighbours of the caster', () => {
    const sim = createBattle();
    const unit = specialize(
      addUnit(sim, '0001', 4, 8),
      'bulbasaur_solar_sharing',
    );
    const near = addUnit(sim, '0143', 5, 8);
    const far = addUnit(sim, '0143', 4, 12);
    near.data.ult = far.data.ult = 0;
    castUltimate(sim, unit, 6, 8);
    expect(near.data.ult).toBeCloseTo(20);
    expect(far.data.ult).toBe(0);
  });

  it('overflow: Live Wire passes on what it cannot hold', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0025', 4, 8), 'pikachu_live_wire');
    const ally = addUnit(sim, '0143', 5, 8);
    ally.data.ult = 0;
    unit.data.ult = unit.data.ultMax;
    addUlt(sim, unit, 10, true);
    expect(ally.data.ult).toBeCloseTo(10);
  });

  it('free Ult: Metronome makes a neighbour cast at half power', () => {
    const sim = createBattle();
    const unit = specialize(addUnit(sim, '0035', 4, 8), 'clefairy_metronome');
    const ally = addUnit(sim, '0025', 5, 8);
    addDummy(sim, '0019', 6, 8);
    const { ult } = ally.data;
    castUltimate(sim, unit, 4, 8);
    const casts = eventsOf(sim, 'ult-cast');
    expect(casts.map((e) => [e.unitUid, e.isFree])).toEqual([
      [unit.data.uid, false],
      [ally.data.uid, true],
    ]);
    // Free: it costs nothing.
    expect(ally.data.ult).toBeGreaterThanOrEqual(ult);
  });

  it('AP: Extreme Speed pays back a move, twice per wave', () => {
    const sim = createBattle();
    const unit = specialize(
      addUnit(sim, '0058', 4, 6),
      'growlithe_extreme_speed',
    );
    move(sim, unit, 4, 7);
    move(sim, unit, 4, 8);
    move(sim, unit, 4, 9);
    expect(eventsOf(sim, 'ap-refunded').map((e) => e.amount)).toEqual([1, 1]);
  });

  it('gold: Lucky Egg pays for reactions', () => {
    const sim = createBattle();
    sim.state.artifacts = ['lucky_egg'];
    const unit = addUnit(sim, '0004', 4, 12);
    const enemy = addDummy(sim, '0019', 4, 8);
    const { gold } = sim.state;
    inflictStatus(sim, enemy, 'soaked', 1, unit.data.uid);
    inflictStatus(sim, enemy, 'burn', 1, unit.data.uid);
    expect(sim.state.gold).toBe(gold + 2);
    expect(eventsOf(sim, 'gold-gained')).toHaveLength(1);
  });

  it('ready attack: Quick Claw strikes as soon as it arrives', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0066', 4, 6, ['quick_claw']);
    unit.data.attackCooldownMs = 1e5;
    addDummy(sim, '0019', 5, 8);
    move(sim, unit, 5, 7);
    run(sim, 100);
    expect(eventsOf(sim, 'unit-attacked')).toHaveLength(1);
  });

  it('hazard on a path tile nearby: Venom Shards', () => {
    const sim = createBattle();
    specialize(addUnit(sim, '0095', 4, 8), 'onix_venom_shards');
    run(sim, 6100);
    const [spikes] = sim.state.hazards;
    expect(spikes.kind).toBe('toxic_spikes');
    expect(Math.abs(spikes.gx - 4)).toBeLessThanOrEqual(3);
  });

  it('repair: Silk Cocoon mends walls every 5 seconds', () => {
    const sim = createBattle();
    specialize(addUnit(sim, '0010', 4, 8), 'caterpie_silk_cocoon');
    const { data } = build(sim, 'stone_wall', 5, 8);
    data.hp = 100;
    run(sim, 5100);
    expect(data.hp).toBe(100 + data.maxHp * 0.08);
    expect(eventsOf(sim, 'structure-mended')).toHaveLength(1);
  });

  it('rebuild: Invisible Walls puts a broken wall back up', () => {
    const sim = createBattle();
    specialize(addUnit(sim, '0122', 4, 8), 'mr_mime_invisible_walls');
    const wall = build(sim, 'stone_wall', 5, 8);
    damageStructure(sim, wall, 1e4, null);
    expect(wall.data.ruined).toBe(false);
    expect(wall.data.hp).toBe(wall.data.maxHp * 0.6);
    // Then it has to recharge.
    damageStructure(sim, wall, 1e4, null);
    expect(wall.data.ruined).toBe(true);
  });
});

describe('Guards, thorns and shared walls', () => {
  it('Living Wall takes half of what a wall would take', () => {
    const sim = createBattle();
    const onix = specialize(addUnit(sim, '0095', 4, 8), 'onix_living_wall');
    const wall = build(sim, 'stone_wall', 5, 8);
    const attacker = addDummy(sim, '0019', 6, 8);
    damageStructure(sim, wall, 100, attacker);
    expect(wall.data.maxHp - wall.data.hp).toBe(50);
    expect(onix.data.hp).toBeLessThan(onix.data.maxHp);
  });

  it('Sticky Barb and Never-Melt Ice answer hits on any structure', () => {
    const sim = createBattle();
    sim.state.artifacts = ['sticky_barb', 'never_melt_ice'];
    const wall = build(sim, 'stone_wall', 5, 8);
    const attacker = addDummy(sim, '0019', 6, 8);
    damageStructure(sim, wall, 100, attacker);
    expect(attacker.maxHp - attacker.hp).toBe(35);
    expect(getStacks(attacker.statuses, 'chill')).toBe(1);
  });

  it('Fortification Core splits a hit between connected walls', () => {
    const sim = createBattle();
    sim.state.artifacts = ['fortification_core'];
    const walls = [8, 9, 10].map((gy) => build(sim, 'stone_wall', 5, gy));
    damageStructure(sim, walls[1], 100, null);
    expect(walls.map(({ data }) => data.maxHp - data.hp)).toEqual([25, 50, 25]);
  });
});

describe('Reactions in combat', () => {
  it('Conduct hurts its target more and arcs to every Soaked enemy nearby', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0025', 4, 12);
    unit.data.attackCooldownMs = Infinity;
    const [target, near, dry, far] = [
      [5, 8, true],
      [7, 8, true],
      [5, 9, false],
      [5, 4, true],
    ].map(([gx, gy, isSoaked]) => {
      const enemy = addDummy(sim, '0019', gx as number, gy as number);
      if (isSoaked) inflictStatus(sim, enemy, 'soaked', 1, null);
      return enemy;
    });
    hit(sim, unit, target, 'Electric');
    const lost = (e: SimEnemy): number => e.maxHp - e.hp;
    expect([target, near, dry, far].map(lost)).toEqual([140, 40, 0, 0]);
    expect(eventsOf(sim, 'reaction')).toMatchObject([
      { reaction: 'conduct', arcs: [{ x: near.x, y: near.y }] },
    ]);
  });

  it('Combust bursts the Poison of its target', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0004', 4, 12);
    unit.data.attackCooldownMs = Infinity;
    const target = addDummy(sim, '0019', 5, 8);
    const near = addDummy(sim, '0019', 6, 8);
    inflictStatus(sim, target, 'poison', 6, unit.data.uid);
    hit(sim, unit, target, 'Fire');
    expect(getStacks(target.statuses, 'poison')).toBe(0);
    expect(damageOf(sim, near, 'reaction')[0]).toBeGreaterThan(10);
    expect(eventsOf(sim, 'reaction')).toMatchObject([{ reaction: 'combust' }]);
  });

  it('Steam makes enemies nearby slow and miss', () => {
    const misses = (isSteamed: boolean): number => {
      const sim = createBattle();
      const unit = addUnit(sim, '0143', 4, 8);
      Object.assign(unit.data, { hp: 1e6, maxHp: 1e6 });
      const enemy = addDummy(sim, '0019', 5, 8, { atk: 5 });
      for (let i = 0; i < 20; i++) {
        if (isSteamed) {
          inflictStatus(sim, enemy, 'soaked', 1, null);
          inflictStatus(sim, enemy, 'burn', 1, null);
        }
        run(sim, 2000);
      }
      if (isSteamed) {
        expect(eventsOf(sim, 'reaction')[0].reaction).toBe('steam');
      }
      const missed = eventsOf(sim, 'enemy-missed').length;
      return missed / (missed + eventsOf(sim, 'enemy-attacked').length);
    };
    expect(misses(true)).toBeGreaterThan(0.2);
    expect(misses(true)).toBeLessThan(0.6);
    expect(misses(false)).toBe(0);
  });

  it('Chill freezes, and a Rock hit shatters the ice', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0074', 4, 12);
    unit.data.attackCooldownMs = Infinity;
    const enemy = addDummy(sim, '0019', 5, 8, { speed: 60 });
    inflictStatus(sim, enemy, 'chill', 5, unit.data.uid);
    const { x, y } = enemy;
    run(sim, 1000);
    expect([enemy.x, enemy.y]).toEqual([x, y]);
    hit(sim, unit, enemy, 'Rock');
    expect(enemy.maxHp - enemy.hp).toBe(250);
    expect(enemy.statuses.frozenMs).toBe(0);
    expect(eventsOf(sim, 'reaction').map((e) => e.reaction)).toEqual([
      'freeze',
      'shatter',
    ]);
  });

  it('breaks the barrier of Mewtwo with a reaction, not with plain hits', () => {
    const sim = createBattle({ bossId: 'mewtwo_barrier' });
    const unit = addUnit(sim, '0025', 4, 12);
    unit.data.attackCooldownMs = Infinity;
    const boss = addDummy(sim, '0150', 5, 8, { isBoss: true });
    const mate = addDummy(sim, '0019', 6, 8);
    const barrier = (): number =>
      boss.boss?.id === 'mewtwo_barrier' ? boss.boss.barrier : NaN;
    hit(sim, unit, boss, 'Electric', 10);
    expect(barrier()).toBeGreaterThan(0);
    for (const e of [boss, mate]) inflictStatus(sim, e, 'soaked', 1, null);
    hit(sim, unit, boss, 'Electric', 10);
    expect(barrier()).toBe(0);
  });
});

describe('Keeping up with the run', () => {
  it('notices a new relic at once', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0025', 4, 12);
    unit.data.attackCooldownMs = Infinity;
    const enemies = [5, 9].map((gx) => {
      const enemy = addDummy(sim, '0019', gx, 13);
      inflictStatus(sim, enemy, 'soaked', 1, null);
      return enemy;
    });
    hit(sim, unit, enemies[0], 'Electric');
    expect(enemies[1].hp).toBe(enemies[1].maxHp);
    sim.state.artifacts.push('thunder_stone');
    hit(sim, unit, enemies[0], 'Electric');
    expect(enemies[1].hp).toBeLessThan(enemies[1].maxHp);
    expect(getStacks(enemies[1].statuses, 'shock')).toBe(1);
  });

  it('forgets buffs after the wave and everything on restart', () => {
    const sim = createBattle();
    sim.state.artifacts = ['float_stone'];
    const unit = addUnit(sim, '0066', 4, 6);
    move(sim, unit, 4, 8);
    const { uid } = unit.data;
    expect(sim.state.effects.ledger.empower[uid].hits).toBe(2);
    sim.state.spawnQueue = [];
    run(sim, 50);
    expect(sim.state.phase).toBe('REWARD');
    expect(sim.state.effects.ledger.empower).toEqual({});
    sim.restart();
    expect(sim.state.effects.source.artifacts).toEqual([]);
    expect(sim.state.effects.team.units).toEqual({});
  });

  it('slows and stuns bosses less than others', () => {
    const sim = createBattle();
    const [boss, normal] = [true, false].map((isBoss) => {
      const enemy = addDummy(sim, '0019', 5, 8, { isBoss, speed: 40 });
      applySlow(sim, enemy, 4000, null);
      return enemy;
    });
    const start = boss.x;
    run(sim, 1000);
    expect(CORE_CELLS[0].gx).toBeGreaterThan(boss.gx);
    expect(boss.x - start).toBeGreaterThan(normal.x - start);
    expect(normal.x).toBeGreaterThan(start);
  });
});
