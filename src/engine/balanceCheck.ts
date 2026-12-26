import type { RunDifficulty } from '../types';
import { formatTable } from './balanceReport';
import {
  type Collection,
  type RunOptions,
  type RunRecord,
  summarizeRuns,
} from './balanceSim';
import { BUILD_TAGS } from './rules';
import type { BotKind } from './sim/bots';

/**
 * The balance the game aims for, as win rates in percent, and the check behind
 * `npm run balance -- --check`.
 */

interface Goal {
  bot: BotKind;
  difficulty: RunDifficulty;
  collection: Collection;
  potential: number;
  /** Runs for each build. */
  runsPerTag: number;
  /** Win rate to fail outside of: the target, and room for a small sample. */
  band: readonly [min: number, max: number];
}

const starter = { collection: 'starter', potential: 0 } as const;
const veteran = { collection: 'full', potential: 5 } as const;

const GOALS: readonly Goal[] = [
  {
    bot: 'average',
    difficulty: 'easy',
    ...starter,
    runsPerTag: 20,
    band: [72, 97],
  },
  {
    bot: 'average',
    difficulty: 'normal',
    ...starter,
    runsPerTag: 30,
    band: [10, 34],
  },
  {
    bot: 'average',
    difficulty: 'normal',
    ...veteran,
    runsPerTag: 15,
    band: [42, 72],
  },
  {
    bot: 'average',
    difficulty: 'hard',
    ...veteran,
    runsPerTag: 20,
    band: [2, 24],
  },
  {
    bot: 'expert',
    difficulty: 'normal',
    ...starter,
    runsPerTag: 40,
    band: [52, 80],
  },
  {
    bot: 'expert',
    difficulty: 'hard',
    ...starter,
    runsPerTag: 25,
    band: [5, 27],
  },
  {
    bot: 'expert',
    difficulty: 'expert',
    ...starter,
    runsPerTag: 20,
    band: [0, 10],
  },
  {
    bot: 'expert',
    difficulty: 'hard',
    ...veteran,
    runsPerTag: 20,
    band: [35, 65],
  },
  {
    bot: 'expert',
    difficulty: 'expert',
    ...veteran,
    runsPerTag: 20,
    band: [8, 34],
  },
];

/**
 * On Easy and Normal no wave should end more of the runs that reach it. Small
 * samples get one standard error of leeway.
 */
const MAX_WAVE_LOSS = 30;
/** Fewer runs than this say nothing about a wave. */
const MIN_RUNS_AT_WAVE = 60;
/** How far one build may be from the average of all, in points. */
const MAX_BUILD_GAP = 22;
const MIN_RUNS_PER_BUILD = 40;

/** Every run the check needs, in the order `checkBalance` expects them. */
export function planCheck(firstSeed: number): RunOptions[] {
  return GOALS.flatMap(
    ({ bot, difficulty, collection, potential, runsPerTag }) =>
      BUILD_TAGS.flatMap((tag) =>
        Array.from({ length: runsPerTag }, (_, i) => ({
          bot,
          difficulty,
          collection,
          potential,
          tag,
          seed: firstSeed + i,
        })),
      ),
  );
}

const toPercent = (ratio: number): number => Math.round(ratio * 100);

function findProblems(goal: Goal, runs: readonly RunRecord[]): string[] {
  const { groups, tags } = summarizeRuns(runs);
  const [{ winRate, stuckRuns, deathsByWave }] = groups;
  const [min, max] = goal.band;
  const problems: string[] = [];
  const won = toPercent(winRate);
  if (won < min || won > max) problems.push(`wins ${won}%`);
  if (stuckRuns > 0) problems.push(`${stuckRuns} stuck runs`);

  if (goal.runsPerTag >= MIN_RUNS_PER_BUILD) {
    for (const tag of tags) {
      const gap = toPercent(tag.winRate - winRate);
      if (Math.abs(gap) > MAX_BUILD_GAP) {
        problems.push(`${tag.tag} is ${gap > 0 ? '+' : ''}${gap} points off`);
      }
    }
  }
  if (goal.difficulty === 'easy' || goal.difficulty === 'normal') {
    let alive = runs.length;
    deathsByWave.forEach((deaths, i) => {
      const loss = deaths / Math.max(1, alive);
      const error = Math.sqrt((loss * (1 - loss)) / Math.max(1, alive));
      if (
        alive >= MIN_RUNS_AT_WAVE &&
        toPercent(loss - error) > MAX_WAVE_LOSS
      ) {
        problems.push(`wave ${i + 1} ends ${toPercent(loss)}% of runs`);
      }
      alive -= deaths;
    });
  }
  return problems;
}

/** Compares the runs of `planCheck` with the goals. */
export function checkBalance(records: readonly RunRecord[]): {
  isOk: boolean;
  report: string;
} {
  let start = 0;
  let isOk = true;
  const rows = GOALS.map((goal) => {
    const count = goal.runsPerTag * BUILD_TAGS.length;
    const runs = records.slice(start, start + count);
    start += count;
    const problems = findProblems(goal, runs);
    if (problems.length > 0) isOk = false;
    const wins = runs.filter((r) => r.didWin).length;
    return [
      goal.difficulty,
      goal.bot,
      `${goal.collection}, potential ${goal.potential}`,
      String(count),
      `${toPercent(wins / count)}%`,
      `${goal.band[0]}-${goal.band[1]}%`,
      problems.length > 0 ? `FAILED: ${problems.join(', ')}` : 'ok',
    ];
  });
  const report = formatTable(
    [
      ['Difficulty', 'Bot', 'Collection', 'Runs', 'Won', 'Allowed', '  Result'],
      ...rows.map((row) => [...row.slice(0, -1), `  ${row[row.length - 1]}`]),
    ],
    3,
  );
  return { isOk, report };
}
