// Shows what each build is made of, from a saved balance report: who it drafts,
// who deals its damage, and how runs with each branch went.
// Usage: npm run balance -- --bot expert --tag all --json report.json
//        node scripts/balance-builds.mjs report.json [tag,tag]
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const TOP = 10;
const [file, tagList] = process.argv.slice(2);
if (!file) {
  console.error('Usage: node scripts/balance-builds.mjs FILE [tag,tag]');
  process.exit(1);
}
const { records } = JSON.parse(fs.readFileSync(file, 'utf8'));

async function loadNames() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const { outputFiles } = await build({
    stdin: {
      contents: "export { POKEMON_SPECIES } from './src/data/pokemon';",
      resolveDir: root,
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'error',
  });
  const code = Buffer.from(outputFiles[0].text).toString('base64');
  const { POKEMON_SPECIES } = await import(
    `data:text/javascript;base64,${code}`
  );
  return (id) => POKEMON_SPECIES[id]?.name ?? id;
}

const percent = (part, whole) => `${Math.round((100 * part) / whole)}%`;
const add = (map, key, amount) => map.set(key, (map.get(key) ?? 0) + amount);
const top = (map) => [...map].sort((a, b) => b[1] - a[1]).slice(0, TOP);

const nameOf = await loadNames();
const groups = Map.groupBy(
  records,
  (run) => `${run.tag ?? 'no build'}, ${run.bot} bot, ${run.difficulty}`,
);
const wanted = tagList?.split(',');

for (const [title, runs] of groups) {
  if (wanted && !wanted.includes(runs[0].tag)) continue;
  const drafts = new Map();
  const damage = new Map();
  const branches = new Map();
  for (const run of runs) {
    for (const { kind, id, wave } of run.acquired) {
      if (kind === 'species' && wave === 1) add(drafts, nameOf(id), 1);
      if (kind === 'branch') {
        const seen = branches.get(id) ?? { runs: 0, wins: 0 };
        seen.runs++;
        if (run.didWin) seen.wins++;
        branches.set(id, seen);
      }
    }
    const dealt = Object.entries(run.damageBySpecies);
    const total = dealt.reduce((sum, [, amount]) => sum + amount, 0) || 1;
    for (const [id, amount] of dealt) add(damage, nameOf(id), amount / total);
  }
  const wins = runs.filter((run) => run.didWin).length;
  // Two standard errors: how far off the win rate may be by chance.
  const rate = wins / runs.length;
  const noise = Math.round(200 * Math.sqrt((rate * (1 - rate)) / runs.length));
  const list = (map) =>
    top(map)
      .map(([name, n]) => `${name} ${percent(n, runs.length)}`)
      .join(', ');
  console.log(`\n${title}: wins ${percent(wins, runs.length)} ± ${noise}`);
  console.log(`  Drafted:  ${list(drafts)}`);
  console.log(`  Damage:   ${list(damage)}`);
  console.log('  Branches (runs, win rate):');
  const byUse = [...branches].sort((a, b) => b[1].runs - a[1].runs);
  for (const [id, seen] of byUse.slice(0, TOP)) {
    console.log(
      `    ${id.padEnd(28)} ${String(seen.runs).padStart(4)}  ${percent(seen.wins, seen.runs)}`,
    );
  }
}
