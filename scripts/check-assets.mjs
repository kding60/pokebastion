// Makes sure that players do not download more than they have to.
// npm run check:assets         fails when a file in public/assets is not compressed
// npm run check:assets -- --fix  compresses the PNGs without loss, in place
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import initOxipng, {
  optimise,
} from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js';

const ROOT = path.resolve(import.meta.dirname, '../public/assets');
/** A PNG fails when a quick pass alone would make it this much smaller. */
const MAX_WASTE = 0.1;
const MAX_WASTE_BYTES = 200;
const CHECK_LEVEL = 1;
const FIX_LEVEL = 4;

/** What a single file may weigh. The first match counts. */
const LIMITS = [
  { pattern: /^sfx\//, maxKb: 48, hint: 'ffmpeg -c:a libvorbis -q:a 5' },
  { pattern: /^bgm\//, maxKb: 1100, hint: 'ffmpeg -c:a libvorbis -q:a 2' },
  { pattern: /^ui\//, maxKb: 320, hint: 'save the JPEG at quality 80' },
  {
    pattern: /^pokemon\/.*\.png$/,
    maxKb: 100,
    hint: 'fewer or smaller frames',
  },
  { pattern: /^(vfx|themes|tiles)\//, maxKb: 80, hint: 'a smaller picture' },
];
const FORMATS = /\.(png|jpg|ogg|mp3|json|xml)$/;

const fix = process.argv.includes('--fix');
const wasm = createRequire(import.meta.url).resolve(
  '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm',
);
await initOxipng(new WebAssembly.Module(fs.readFileSync(wasm)));

const problems = [];
let savedBytes = 0;
const files = fs
  .readdirSync(ROOT, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
  .map((entry) => path.join(entry.parentPath, entry.name))
  .sort();

for (const file of files) {
  const name = path.relative(ROOT, file).split(path.sep).join('/');
  if (!FORMATS.test(name)) {
    problems.push(`${name}: use PNG, JPEG or Ogg Vorbis, never WAV`);
    continue;
  }
  if (name.endsWith('.png')) {
    const before = fs.readFileSync(file);
    const quick = optimise(before, CHECK_LEVEL, false, false);
    const waste = before.length - quick.length;
    if (waste > MAX_WASTE_BYTES && waste > before.length * MAX_WASTE) {
      if (fix) {
        const after = optimise(before, FIX_LEVEL, false, false);
        fs.writeFileSync(file, after);
        savedBytes += before.length - after.length;
      } else {
        problems.push(
          `${name}: ${Math.round((waste / before.length) * 100)}% too big, run "npm run check:assets -- --fix"`,
        );
      }
    }
  }
  const limit = LIMITS.find(({ pattern }) => pattern.test(name));
  const kb = fs.statSync(file).size / 1024;
  if (limit && kb > limit.maxKb) {
    problems.push(
      `${name}: ${kb.toFixed(0)} kB is over ${limit.maxKb} kB, try ${limit.hint}`,
    );
  }
}

if (savedBytes > 0) console.log(`Saved ${(savedBytes / 1024).toFixed(0)} kB`);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${files.length} assets are compressed and within their limits`);
