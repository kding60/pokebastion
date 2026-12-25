import { describe, expect, it } from 'vitest';
import { BOSS_SPECS } from '../src/data/bosses';
import { ENEMY_SPECIES } from '../src/data/pokemon';
import {
  RUN_DIFFICULTIES,
  RUN_WAVE_COUNT,
  WAVE_DEFINITIONS,
  getWavesForRun,
} from '../src/data/waves';
import {
  BOSS_ATK_MULT,
  BOSS_BOUNTY_MULT,
  BOSS_HP_MULT,
  getBountyWaveMult,
  getEnemySpawnStats,
  getWaveTotals,
} from '../src/engine/rules';
import { getSpeciesTypes } from '../src/engine/typeChart';

const BOSS_WAVES = [5, 10, 15];

describe('Run difficulties', () => {
  it('shares 15 waves and gets harder on every other axis', () => {
    expect(RUN_DIFFICULTIES.map((d) => d.id)).toEqual([
      'easy',
      'normal',
      'hard',
      'expert',
    ]);
    for (const d of RUN_DIFFICULTIES) {
      expect(d.maxWaves).toBe(15);
      expect(getWavesForRun('viridian_outpost', d.id)).toEqual(
        WAVE_DEFINITIONS,
      );
    }
    for (let i = 1; i < RUN_DIFFICULTIES.length; i++) {
      const prev = RUN_DIFFICULTIES[i - 1];
      const curr = RUN_DIFFICULTIES[i];
      expect(curr.coreMaxHp).toBeLessThan(prev.coreMaxHp);
      expect(curr.startingGold).toBeLessThan(prev.startingGold);
      expect(curr.bountyMult).toBeLessThan(prev.bountyMult);
      expect(curr.enemyHpMult).toBeGreaterThan(prev.enemyHpMult);
      expect(curr.enemyAtkMult).toBeGreaterThan(prev.enemyAtkMult);
      expect(curr.enemySpeedMult).toBeGreaterThan(prev.enemySpeedMult);
    }
  });
});

describe('The 15 waves', () => {
  it('number up in 3 acts of 5 and only spawn known enemies', () => {
    expect(RUN_WAVE_COUNT).toBe(15);
    WAVE_DEFINITIONS.forEach((w, idx) => {
      expect(w.wave).toBe(idx + 1);
      expect(w.act).toBe(Math.floor(idx / 5) + 1);
      expect(w.hpMult).toBeGreaterThan(0);
      for (const g of w.spawns) {
        expect(ENEMY_SPECIES[g.speciesId], g.speciesId).toBeDefined();
        expect(g.count).toBeGreaterThan(0);
        expect(g.intervalMs).toBeGreaterThan(0);
      }
    });
  });

  it.each(WAVE_DEFINITIONS.map((w) => [w.wave, w] as const))(
    'wave %i has the right boss and overlapping groups',
    (_, w) => {
      const bosses = w.spawns.filter((g) => g.isBoss);
      if (BOSS_WAVES.includes(w.wave)) {
        const spec = BOSS_SPECS[w.bossId!];
        expect(bosses).toHaveLength(1);
        expect(bosses[0]).toMatchObject({
          speciesId: spec.speciesId,
          count: 1,
        });
      } else {
        expect(w.bossId).toBeUndefined();
        expect(bosses).toHaveLength(0);
      }

      // Every later group starts while an earlier one is still arriving.
      const groups = [...w.spawns].sort(
        (a, b) => (a.delayMs ?? 0) - (b.delayMs ?? 0),
      );
      let busyUntil = 0;
      for (const g of groups) {
        const start = g.delayMs ?? 0;
        expect(start).toBeLessThanOrEqual(busyUntil);
        busyUntil = Math.max(busyUntil, start + g.count * g.intervalMs);
      }
    },
  );

  it.each(RUN_DIFFICULTIES.map((d) => d.id))(
    'climb in total HP on %s, with bosses as spikes',
    (difficulty) => {
      const hp = WAVE_DEFINITIONS.map(
        (w) => getWaveTotals(w, difficulty).totalHp,
      );
      for (let i = 1; i < hp.length; i++) {
        const wave = i + 1;
        const label = `wave ${wave}`;
        if (BOSS_WAVES.includes(wave)) {
          expect(hp[i], label).toBeGreaterThan(Math.max(...hp.slice(0, i)));
        } else if (BOSS_WAVES.includes(wave - 1)) {
          // May dip after the boss, but never below two waves before it.
          expect(hp[i], label).toBeGreaterThanOrEqual(hp[i - 3]);
          expect(hp[i], label).toBeGreaterThan(hp[i - 2]);
        } else {
          expect(hp[i], label).toBeGreaterThan(hp[i - 1]);
        }
        expect(hp[i], label).toBeLessThan(hp[i - 1] * 1.8);
      }
    },
  );

  it.each([
    ['ranged flyer', '0081'],
    ['core diver', '0169'],
  ])('introduce the %s alone before it comes in numbers', (_, speciesId) => {
    const counts = WAVE_DEFINITIONS.flatMap((w) =>
      w.spawns.filter((g) => g.speciesId === speciesId).map((g) => g.count),
    );
    expect(counts.length).toBeGreaterThan(1);
    expect(counts[0]).toBe(1);
    expect(Math.max(...counts)).toBeGreaterThan(1);
  });

  it('teach burrowers before Onix and send no flyer before the lone Magnemite', () => {
    const firstWaveWith = (movementType: string) =>
      WAVE_DEFINITIONS.find((w) =>
        w.spawns.some(
          (g) => ENEMY_SPECIES[g.speciesId].movementType === movementType,
        ),
      )?.wave;
    expect(firstWaveWith('burrow')).toBe(4);
    expect(firstWaveWith('fly')).toBe(3);
  });

  it('span enough types for matchups to matter', () => {
    const types = new Set(
      WAVE_DEFINITIONS.flatMap((w) =>
        w.spawns.flatMap((g) => getSpeciesTypes(g.speciesId)),
      ),
    );
    expect(types.size).toBeGreaterThanOrEqual(12);
  });
});

describe('getEnemySpawnStats', () => {
  it('stacks difficulty, wave and boss multipliers on the species base', () => {
    const rattata = ENEMY_SPECIES['0019'];
    const wave = { wave: 6, hpMult: 1.5 };
    expect(
      getEnemySpawnStats({ speciesId: '0019' }, wave, 'normal'),
    ).toMatchObject({
      maxHp: Math.round(rattata.maxHp * 1.5),
      atk: rattata.atk,
      speed: rattata.speed,
      bounty: Math.round(rattata.bounty * getBountyWaveMult(6)),
    });

    const hard = RUN_DIFFICULTIES.find((d) => d.id === 'hard')!;
    expect(
      getEnemySpawnStats({ speciesId: '0019', isBoss: true }, wave, 'hard'),
    ).toEqual({
      maxHp: Math.round(rattata.maxHp * hard.enemyHpMult * 1.5 * BOSS_HP_MULT),
      atk: Math.round(rattata.atk * hard.enemyAtkMult * BOSS_ATK_MULT),
      speed: rattata.speed * hard.enemySpeedMult,
      bounty: Math.round(
        rattata.bounty *
          hard.bountyMult *
          getBountyWaveMult(6) *
          BOSS_BOUNTY_MULT,
      ),
    });
  });

  it('returns null for an unknown enemy and defaults hpMult to 1', () => {
    expect(
      getEnemySpawnStats({ speciesId: 'nope' }, { wave: 1 }, 'easy'),
    ).toBeNull();
    expect(
      getEnemySpawnStats({ speciesId: '0074' }, { wave: 1 }, 'normal')?.maxHp,
    ).toBe(ENEMY_SPECIES['0074'].maxHp);
  });
});
