import { describe, expect, it } from 'vitest';
import {
  dealDamage,
  shatterBarrier,
  type SimEnemy,
} from '../../src/engine/sim';
import { BOSS_TUNING } from '../../src/engine/sim/bosses';
import {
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

const BOSS = { isBoss: true, atk: 0 };

function actions(sim: TestSim): string[] {
  return eventsOf(sim, 'boss').map((e) => e.action);
}

function hit(sim: TestSim, enemy: SimEnemy, amount: number): number {
  const before = enemy.hp;
  dealDamage(sim, enemy, {
    amount,
    sourceUid: null,
    element: null,
    kind: 'basic',
  });
  return before - enemy.hp;
}

describe('Onix, the Tunneler', () => {
  it('burrows, wrecks what it surfaces under, then rests exposed', () => {
    const sim = createPrepSim({ waves: [quietWave('onix_tunneler')] });
    sim.state.gold = 1e4;
    for (const gy of [7, 9]) sim.placeStructure('wood_wall', 9, gy);
    sim.startWave();
    const onix = addEnemy(sim, '0095', 2, 8, BOSS);

    runUntil(sim, () => actions(sim).includes('burrowed'));
    const [burrow] = eventsOf(sim, 'boss').filter(
      (e) => e.action === 'burrowed',
    );
    expect(burrow.durationMs).toBeGreaterThan(0);
    expect(hit(sim, onix, 100)).toBe(100 * BOSS_TUNING.onix.tunnelDamageTaken);

    runUntil(sim, () => actions(sim).includes('surfaced'));
    // It comes up where the telegraph said.
    expect([onix.x, onix.y]).toEqual([
      expect.closeTo(burrow.x, -1),
      expect.closeTo(burrow.y, -1),
    ]);
    expect(sim.state.structures.some((s) => s.data.ruined)).toBe(true);
    expect(hit(sim, onix, 100)).toBe(100 * BOSS_TUNING.onix.exposedDamageTaken);
    const { x, y } = onix;
    run(sim, BOSS_TUNING.onix.exposedMs - 200);
    expect([onix.x, onix.y]).toEqual([x, y]);
    runUntil(sim, () => actions(sim).includes('recovered'), 500);
  });
});

describe('Gengar, the Curse', () => {
  it('silences the top damage dealer until it moves', () => {
    const sim = createBattle({ bossId: 'gengar_curse' });
    const star = addUnit(sim, '0025', 11, 6);
    const other = addUnit(sim, '0004', 16, 6);
    star.data.damageDealt = 500;
    addEnemy(sim, '0094', 4, 3, { ...BOSS, speed: 0 });

    runUntil(sim, () => star.cursedByUid !== null, 10000);
    expect(actions(sim)).toEqual(['spawned', 'curse_windup', 'cursed']);
    expect(other.cursedByUid).toBeNull();

    addEnemy(sim, '0019', 11, 4, { speed: 0, atk: 0, hp: 1e6 });
    const { hitCount } = star.data;
    star.data.ult = star.data.ultMax;
    run(sim, 3000);
    expect(star.data.hitCount).toBe(hitCount);
    expect(sim.castUlt(star.data.uid, 11, 4)).toBe(false);

    sim.orderMove(star.data.uid, 12, 6);
    expect(star.cursedByUid).toBeNull();
    run(sim, 2000);
    expect(star.data.hitCount).toBeGreaterThan(hitCount);
  });

  it('never curses the last unit able to fight', () => {
    const sim = createBattle({ bossId: 'gengar_curse' });
    const unit = addUnit(sim, '0025', 11, 6);
    addEnemy(sim, '0094', 4, 3, { ...BOSS, speed: 0 });
    run(sim, 30000);
    expect(unit.cursedByUid).toBeNull();
  });

  it('frees everyone when it dies', () => {
    const sim = createBattle({ bossId: 'gengar_curse' });
    const units = [addUnit(sim, '0025', 11, 6), addUnit(sim, '0004', 16, 6)];
    const gengar = addEnemy(sim, '0094', 4, 3, { ...BOSS, speed: 0 });
    runUntil(sim, () => units.some((u) => u.cursedByUid !== null), 10000);
    hit(sim, gengar, 1e6);
    expect(units.some((u) => u.cursedByUid !== null)).toBe(false);
  });
});

describe('Mewtwo, the Barrier', () => {
  function meetMewtwo(): { sim: TestSim; mewtwo: SimEnemy } {
    const sim = createBattle({ bossId: 'mewtwo_barrier' });
    const mewtwo = addEnemy(sim, '0150', 4, 8, { ...BOSS, speed: 1 });
    return { sim, mewtwo };
  }

  it('absorbs most damage until damage wears the barrier down', () => {
    const { sim, mewtwo } = meetMewtwo();
    expect(hit(sim, mewtwo, 100)).toBe(
      Math.round(100 * (1 - BOSS_TUNING.mewtwo.barrierShare)),
    );
    let hits = 0;
    while (!actions(sim).includes('barrier_broken') && hits < 100) {
      hit(sim, mewtwo, 100);
      hits += 1;
    }
    expect(mewtwo.hp).toBeGreaterThan(mewtwo.maxHp / 2);
    expect(hit(sim, mewtwo, 100)).toBe(100);
    expect(eventsOf(sim, 'boss').at(-1)?.cause).toBe('damage');
    run(sim, BOSS_TUNING.mewtwo.rechargeMs + 100);
    expect(actions(sim).at(-1)).toBe('barrier_raised');
  });

  it('is shattered and staggered by a reaction', () => {
    const { sim, mewtwo } = meetMewtwo();
    expect(shatterBarrier(sim, mewtwo)).toBe(true);
    expect(shatterBarrier(sim, mewtwo)).toBe(false);
    expect(eventsOf(sim, 'boss').at(-1)?.cause).toBe('reaction');
    const { x } = mewtwo;
    run(sim, BOSS_TUNING.mewtwo.staggerMs - 100);
    expect(mewtwo.x).toBe(x);
    run(sim, 1000);
    expect(mewtwo.x).not.toBe(x);
    expect(shatterBarrier(sim, addEnemy(sim, '0019', 4, 8))).toBe(false);
  });

  it('teleports to another portal once, at half HP', () => {
    const { sim, mewtwo } = meetMewtwo();
    run(sim, 500);
    mewtwo.hp = mewtwo.maxHp / 2;
    runUntil(sim, () => actions(sim).includes('teleported'), 3000);
    const portals = sim.state.portals.map((p) => p.cells[0]);
    expect(portals).toContainEqual({ gx: mewtwo.gx, gy: mewtwo.gy });
    run(sim, 5000);
    expect(actions(sim).filter((a) => a === 'teleported')).toHaveLength(1);
  });
});
