// Plays many bot runs on the real simulation and prints a balance report.
// Usage: npm run balance -- --runs 200 --difficulty normal --bot average
// With --check it plays a fixed set of runs and fails when balance is off target.
import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

const DIFFICULTIES = ['easy', 'normal', 'hard', 'expert'];
const BOTS = ['passive', 'static', 'average', 'expert'];
const TAGS = ['storm', 'toxic', 'fortress', 'blink', 'battery'];
const COLLECTIONS = ['starter', 'full'];
const RUNS_PER_BATCH = 5;

const HELP = `Usage: npm run balance -- [options]

  --runs N          runs per bot, difficulty and --tag (default 300)
  --difficulty D    ${DIFFICULTIES.join(', ')}; comma-separated (default all)
  --bot B           ${BOTS.join(', ')}; comma-separated (default all)
  --tag T           build the bots follow: ${TAGS.join(', ')},
                    or all; comma-separated (default: experts pick the best one
                    for their draft, the others take turns)
  --collection C    draft from a "starter" save or the "full" roster (default starter)
  --potential N     Potential stars on every species, 0-5 (default 0)
  --funnel          give bots free walls each wave that send all ground enemies
                    through one gate, to see what rerouting is worth
  --seed N          first seed; the same seeds give the same report (default 1)
  --min-runs N      hide choices seen in fewer runs (default 10)
  --jobs N          worker processes (default: half the CPU cores)
  --json FILE       also write the summary and every run as JSON
  --check           play a fixed set of runs instead (about a minute) and exit
                    with an error when win rates are outside the targets;
                    only --seed and --jobs apply`;

const self = fileURLToPath(import.meta.url);

function fail(message) {
  console.error(`${message}\n\n${HELP}`);
  process.exit(1);
}

function readInt(name, value, min) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min) {
    fail(`--${name} must be a whole number of at least ${min}.`);
  }
  return number;
}

function readList(name, value, allowed) {
  if (value === undefined) return allowed;
  const list = value.split(',');
  const unknown = list.find((item) => !allowed.includes(item));
  if (unknown !== undefined) fail(`Unknown --${name} "${unknown}".`);
  return list;
}

function readOptions() {
  try {
    return parseArgs({
      options: {
        runs: { type: 'string', default: '300' },
        difficulty: { type: 'string' },
        bot: { type: 'string' },
        tag: { type: 'string' },
        collection: { type: 'string', default: 'starter' },
        potential: { type: 'string', default: '0' },
        funnel: { type: 'boolean', default: false },
        seed: { type: 'string', default: '1' },
        'min-runs': { type: 'string', default: '10' },
        jobs: { type: 'string' },
        json: { type: 'string' },
        check: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    }).values;
  } catch (error) {
    return fail(error.message);
  }
}

/** Hands batches to worker processes until every run has been played. */
function playAll(bundlePath, queue, jobs) {
  const batches = [];
  for (let i = 0; i < queue.length; i += RUNS_PER_BATCH) {
    batches.push(queue.slice(i, i + RUNS_PER_BATCH));
  }
  const results = [];
  let nextBatch = 0;
  const runWorker = () =>
    new Promise((resolve, reject) => {
      const worker = fork(self, ['--worker', bundlePath]);
      let isDone = false;
      const sendNext = () => {
        if (nextBatch < batches.length) {
          const index = nextBatch++;
          worker.send({ index, batch: batches[index] });
        } else {
          isDone = true;
          worker.disconnect();
        }
      };
      worker.on('message', ({ index, records }) => {
        results[index] = records;
        sendNext();
      });
      worker.on('error', reject);
      worker.on('exit', (code) => {
        if (isDone && code === 0) resolve();
        else reject(new Error(`A worker stopped early (exit code ${code}).`));
      });
      sendNext();
    });
  const count = Math.min(jobs, batches.length);
  return Promise.all(Array.from({ length: count }, runWorker)).then(() =>
    results.flat(),
  );
}

async function runAsWorker(bundlePath) {
  // Give way to whatever else the computer is doing.
  // Already lower when started with `nice`; raising it again is not allowed.
  if (os.getPriority() < os.constants.priority.PRIORITY_BELOW_NORMAL)
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  const { simulateRun } = await import(pathToFileURL(bundlePath).href);
  process.on('message', ({ index, batch }) => {
    process.send({ index, records: batch.map((run) => simulateRun(run)) });
  });
}

async function main() {
  const options = readOptions();
  if (options.help) {
    console.log(HELP);
    return;
  }
  const runs = readInt('runs', options.runs, 1);
  const firstSeed = readInt('seed', options.seed, 0);
  const potential = readInt('potential', options.potential, 0);
  const minRuns = readInt('min-runs', options['min-runs'], 1);
  const jobs = options.jobs
    ? readInt('jobs', options.jobs, 1)
    : Math.max(1, Math.floor(os.availableParallelism() / 2));
  const { collection, funnel } = options;
  if (!COLLECTIONS.includes(collection)) {
    fail(`Unknown --collection "${collection}".`);
  }

  const tags =
    options.tag === undefined
      ? [null]
      : readList('tag', options.tag === 'all' ? undefined : options.tag, TAGS);
  const queue = [];
  for (const difficulty of readList(
    'difficulty',
    options.difficulty,
    DIFFICULTIES,
  )) {
    for (const bot of readList('bot', options.bot, BOTS)) {
      for (const tag of bot === 'passive' ? [null] : tags) {
        for (let i = 0; i < runs; i++) {
          const seed = firstSeed + i;
          queue.push({
            difficulty,
            bot,
            tag,
            seed,
            collection,
            potential,
            funnel,
          });
        }
      }
    }
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'balance-'));
  try {
    const bundlePath = path.join(tempDir, 'balance.mjs');
    await build({
      stdin: {
        contents:
          "export * from './src/engine/balanceSim'; export * from './src/engine/balanceReport'; export * from './src/engine/balanceCheck';",
        resolveDir: path.resolve(path.dirname(self), '..'),
      },
      bundle: true,
      format: 'esm',
      platform: 'node',
      outfile: bundlePath,
      logLevel: 'error',
    });
    const { summarizeRuns, formatBalanceReport, planCheck, checkBalance } =
      await import(pathToFileURL(bundlePath).href);
    const startedAt = Date.now();
    const records = await playAll(
      bundlePath,
      options.check ? planCheck(firstSeed) : queue,
      jobs,
    );
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);

    if (options.check) {
      const { isOk, report } = checkBalance(records);
      console.log(`${report}\n\n${records.length} runs in ${seconds} s.`);
      if (!isOk) process.exitCode = 1;
      return;
    }
    const summary = summarizeRuns(records);
    console.log(formatBalanceReport(summary, minRuns));
    console.log(
      `\n${records.length} runs in ${seconds} s. Seeds ${firstSeed}-${firstSeed + runs - 1}, ${collection} collection, potential ${potential}${funnel ? ', free walls' : ''}.`,
    );
    if (options.json) {
      fs.writeFileSync(
        options.json,
        JSON.stringify({ summary, records }, null, 2),
      );
      console.log(`Wrote ${options.json}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--worker') {
  await runAsWorker(process.argv[3]);
} else {
  await main();
}
