import { describe, expect, it } from 'vitest';
import { MAP_CATALOG } from '../src/data/maps';
import { POKEMON_SPECIES } from '../src/data/pokemon';
import { RUN_DIFFICULTIES } from '../src/data/waves';
import { checkBalance, planCheck } from '../src/engine/balanceCheck';
import { formatBalanceReport } from '../src/engine/balanceReport';
import {
  computeSpeciesEfficiency,
  computeWaveCurveMetrics,
  type RunRecord,
  simulateRun,
  summarizeRuns,
} from '../src/engine/balanceSim';
import { BUILD_TAGS } from '../src/engine/rules';
import { BOT_KINDS, type BotKind } from '../src/engine/sim/bots';
import type { RunDifficulty } from '../src/types';

const SEEDS = [1, 2, 3, 4, 5, 6];

function playAll(bot: BotKind, difficulty: RunDifficulty): RunRecord[] {
  return SEEDS.map((seed) => simulateRun({ bot, difficulty, seed }));
}

function meanWavesCleared(runs: readonly RunRecord[]): number {
  return runs.reduce((sum, r) => sum + r.wavesCleared, 0) / runs.length;
}

describe('static audits', () => {
  it('keeps every active species within reach of the median DPS per cost', () => {
    const metrics = computeSpeciesEfficiency();
    const sorted = metrics.map((m) => m.dpsPerCost).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    expect(median).toBeGreaterThan(0);
    for (const m of metrics) {
      expect(m.ehp, m.name).toBeGreaterThan(0);
      expect(m.dpsPerCost, m.name).toBeLessThan(median * 5);
      expect(m.dpsPerCost, m.name).toBeGreaterThan(median * 0.1);
    }
  });

  it('has no sudden jumps in enemy HP from wave to wave', () => {
    for (const map of MAP_CATALOG) {
      for (const { id, maxWaves } of RUN_DIFFICULTIES) {
        const curve = computeWaveCurveMetrics(map.id, id);
        expect(curve).toHaveLength(maxWaves);
        for (let i = 1; i < curve.length; i++) {
          const prev = curve[i - 1];
          const curr = curve[i];
          expect(curr.totalBounty).toBeGreaterThan(0);
          if (curr.isBoss) {
            expect(curr.totalEnemyHp).toBeGreaterThan(prev.totalEnemyHp * 0.7);
          } else if (!prev.isBoss) {
            expect(curr.totalEnemyHp).toBeLessThan(prev.totalEnemyHp * 4);
          }
        }
      }
    }
  });
});

describe('bots on the real simulation', () => {
  const average = playAll('average', 'normal');

  it('plays the same run again for the same seed', () => {
    for (const bot of BOT_KINDS) {
      const options = { bot, difficulty: 'normal', seed: 42 } as const;
      expect(simulateRun(options)).toEqual(simulateRun(options));
    }
    expect(average[0]).not.toEqual({ ...average[1], seed: 1 });
  });

  it('fights, spends and picks rewards', () => {
    for (const run of average) {
      expect(run.kills).toBeGreaterThan(0);
      expect(run.wavesCleared).toBeGreaterThan(0);
      expect(Object.values(run.damageBySpecies).some((d) => d > 0)).toBe(true);
    }
    expect(average.some((r) => r.apSpent > 0)).toBe(true);
    for (const kind of ['species', 'branch', 'item'] as const) {
      expect(
        average.some((r) => r.acquired.some((a) => a.kind === kind)),
        kind,
      ).toBe(true);
    }
  });

  it('never gets stuck in a wave', () => {
    const runs = [
      ...average,
      ...playAll('passive', 'easy'),
      ...playAll('static', 'expert'),
      // Used to hang: Onix lost its tunnel route to a knockback.
      simulateRun({ bot: 'average', difficulty: 'hard', seed: 30 }),
    ];
    expect(runs.filter((r) => r.isStuck)).toEqual([]);
  });

  it('follows the build it was given', () => {
    const run = simulateRun({
      bot: 'average',
      difficulty: 'easy',
      seed: 3,
      tag: 'fortress',
    });
    expect(run.tag).toBe('fortress');
    const branches = run.acquired.filter((a) => a.kind === 'branch');
    const fitting = branches.filter(({ id }) =>
      Object.values(POKEMON_SPECIES).some((species) =>
        species.branches.some(
          (b) => b.id === id && b.tags?.includes('fortress'),
        ),
      ),
    );
    expect(branches.length).toBeGreaterThan(0);
    expect(fitting.length).toBeGreaterThan(branches.length / 2);
  });
});

/**
 * Wide guardrails that catch a broken balance, not a slightly worse one. The
 * targets themselves are checked by `npm run balance -- --check`.
 */
describe('balance guardrails', () => {
  const playBuilds = (
    bot: BotKind,
    difficulty: RunDifficulty,
    seeds: readonly number[],
  ): RunRecord[] =>
    BUILD_TAGS.flatMap((tag) =>
      seeds.map((seed) => simulateRun({ bot, difficulty, seed, tag })),
    );
  const wins = (runs: readonly RunRecord[]): number =>
    runs.filter((r) => r.didWin).length;

  const easy = playBuilds('expert', 'easy', [1]);
  const normal = playBuilds('expert', 'normal', [1, 2]);
  const hard = playBuilds('expert', 'hard', [1]);
  const expert = playBuilds('expert', 'expert', [1]);

  it('lets average players win on normal now and then', () => {
    const runs = playBuilds('average', 'normal', [1, 2, 3, 4]);
    expect(wins(runs)).toBeGreaterThanOrEqual(1);
    expect(wins(runs)).toBeLessThanOrEqual(12);
  });

  it('makes each difficulty harder than the one before', () => {
    const waves = [easy, normal, hard, expert].map(meanWavesCleared);
    for (let i = 1; i < waves.length; i++) {
      expect(waves[i], RUN_DIFFICULTIES[i].id).toBeLessThan(waves[i - 1]);
    }
  });

  it('can be won on easy and is no walkover on expert', () => {
    expect(wins(easy)).toBeGreaterThanOrEqual(4);
    expect(wins(expert)).toBeLessThanOrEqual(1);
    expect(meanWavesCleared(expert)).toBeGreaterThan(4);
  });

  it('rewards better play', () => {
    const waves = [
      normal,
      playAll('average', 'normal'),
      playAll('static', 'normal'),
      playAll('passive', 'normal'),
    ].map(meanWavesCleared);
    for (let i = 1; i < waves.length; i++) {
      expect(waves[i], `bot ${i}`).toBeLessThan(waves[i - 1]);
    }
  });

  it('leaves no build behind', () => {
    for (const tag of BUILD_TAGS) {
      const own = normal.filter((r) => r.tag === tag);
      expect(meanWavesCleared(own), tag).toBeGreaterThan(
        meanWavesCleared(normal) - 4,
      );
    }
  });

  it('finishes every wave', () => {
    const runs = [...easy, ...normal, ...hard, ...expert];
    expect(runs.filter((r) => r.isStuck)).toEqual([]);
  });
});

describe('balance --check', () => {
  const play = (didWin: (i: number) => boolean): RunRecord[] =>
    planCheck(1).map(({ bot, difficulty, seed, tag }, i) => ({
      bot,
      difficulty,
      seed,
      tag: tag ?? null,
      didWin: didWin(i),
      isStuck: false,
      wave: 15,
      maxWaves: 15,
      wavesCleared: didWin(i) ? 15 : 14,
      goldLeft: 0,
      coreHpRatio: 0,
      kills: 0,
      apSpent: 0,
      damageBySpecies: {},
      offered: {},
      picked: {},
      acquired: [],
    }));

  it('fails when win rates are off target and says where', () => {
    const { isOk, report } = checkBalance(play(() => false));
    expect(isOk).toBe(false);
    const lines = report.split('\n');
    // Only a beginner's collection on Expert may lose every run.
    expect(lines.filter((l) => l.endsWith('ok'))).toHaveLength(1);
    expect(lines.filter((l) => l.includes('FAILED: wins 0%'))).toHaveLength(8);
  });

  it('fails when one wave ends too many runs', () => {
    const { report } = checkBalance(play((i) => i % 2 === 0));
    expect(report).toMatch(/wave 15 ends 50% of runs/);
  });
});

describe('summarizeRuns', () => {
  const base: RunRecord = {
    bot: 'static',
    difficulty: 'normal',
    seed: 1,
    tag: null,
    didWin: false,
    isStuck: false,
    wave: 2,
    maxWaves: 15,
    wavesCleared: 1,
    goldLeft: 0,
    coreHpRatio: 0,
    kills: 0,
    apSpent: 0,
    damageBySpecies: {},
    offered: { item: 3 },
    picked: { item: 1 },
    acquired: [],
  };
  const early = base;
  const late: RunRecord = { ...base, wave: 10, wavesCleared: 9 };
  const won: RunRecord = {
    ...base,
    didWin: true,
    wave: 15,
    wavesCleared: 15,
    goldLeft: 50,
    coreHpRatio: 0.5,
    acquired: [{ kind: 'relic', id: 'loaded_dice', wave: 5 }],
  };

  it('counts wins, deaths and rewards per bot and difficulty', () => {
    const { groups } = summarizeRuns([early, late, won, late]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      runs: 4,
      winRate: 0.25,
      stuckRuns: 0,
      coreHpRatioOnWin: 0.5,
      offered: { item: 12 },
      picked: { item: 4 },
    });
    expect(groups[0].deathsByWave[1]).toBe(1);
    expect(groups[0].deathsByWave[9]).toBe(2);
  });

  it('compares a choice only with runs that got far enough to make it', () => {
    const { impacts } = summarizeRuns([early, late, won]);
    // Against `late` and `won` (mean 12 waves, 50% wins), not against `early`.
    expect(impacts).toEqual([
      {
        kind: 'relic',
        id: 'loaded_dice',
        runs: 1,
        waveDelta: 3,
        winDelta: 50,
        waveError: 0,
      },
    ]);
  });

  it('reports each build a bot went for', () => {
    const storm: RunRecord = { ...late, bot: 'average', tag: 'storm' };
    const wonStorm: RunRecord = { ...won, bot: 'average', tag: 'storm' };
    const summary = summarizeRuns([early, storm, wonStorm]);
    expect(summary.tags).toMatchObject([
      { tag: 'storm', runs: 2, winRate: 0.5, meanWavesCleared: 12 },
    ]);
    expect(formatBalanceReport(summary, 1)).toContain('BUILDS');
  });

  it('formats a report with readable names', () => {
    const report = formatBalanceReport(summarizeRuns([early, late, won]), 1);
    expect(report).toContain('Loaded Dice');
    expect(report).toContain('33%');
  });
});
