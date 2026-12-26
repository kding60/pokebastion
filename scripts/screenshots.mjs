// Takes screenshots of the built game on a desktop and a phone screen.
// Usage: npm run build && node scripts/screenshots.mjs OUT_DIR [desktop|phone]
// The run is seeded, so two calls show the same situation: call it before and
// after a change to compare. Exits with an error when the page reports one.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const VIEWS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  },
};
const TEAM = {
  '0001': 'bulbasaur_leech_seed',
  '0004': 'charmander_toxic_blaze',
  '0007': 'squirtle_rain_dance',
};
const WAVE = 7;

const [outDir, only] = process.argv.slice(2);
if (!outDir || (only && !VIEWS[only])) {
  console.error('Usage: node scripts/screenshots.mjs OUT_DIR [desktop|phone]');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const problems = [];

/** Turns the running game into a mid-run battle, using the real commands. */
function stageMidRun({ team, wave }) {
  const scene = globalThis.__battleScene;
  const { state, sim } = scene;
  state.gold = 3000;
  state.wave = wave;
  state.artifacts = ['damp_rock', 'toxic_orb'];
  for (const { data } of [...state.units]) {
    scene.specializeUnit(data.uid, team[data.speciesId]);
  }
  sim.placeStructure('wood_wall', 9, 8);
  sim.placeStructure('stone_wall', 18, 8);
  sim.placeStructure('stone_wall', 18, 9);
  sim.placeStructure('berry_bush', 13, 6);
  state.gold = 240;
  scene.emitSnapshot();
}

async function capture(browser, url, name) {
  const context = await browser.newContext(VIEWS[name]);
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`${name}: ${message.text()}`);
  });
  const act = (action, id) =>
    page
      .locator(`[data-action="${action}"]${id ? `[data-id="${id}"]` : ''}`)
      .filter({ visible: true })
      .first()
      .click({ timeout: 10_000 });
  const shoot = async (view) => {
    await sleep(500);
    await page.screenshot({ path: path.join(outDir, `${name}-${view}.png`) });
  };

  await page.goto(`${url}?seed=7`);
  await page
    .locator('[data-action="home-play"]')
    .waitFor({ state: 'visible', timeout: 40_000 });
  await shoot('home');
  await act('open-pokedex');
  await shoot('pokedex');
  await page.keyboard.press('Escape');
  await act('home-play');
  await act('confirm-difficulty');
  // The draft opens with a suggested team.
  const clear = page.locator('[data-action="clear-draft"]:enabled');
  if ((await clear.count()) > 0) await clear.click();
  for (const id of Object.keys(TEAM)) await act('toggle-draft-card', id);
  await shoot('draft');
  await act('confirm-draft');
  await sleep(1000);
  await shoot('prep');
  if (name === 'phone') {
    await act('toggle-drawer', 'build');
    await shoot('build-drawer');
    await page.keyboard.press('Escape');
  }
  await page.evaluate(stageMidRun, { team: TEAM, wave: WAVE });
  await shoot('mid-run');
  await act('start-wave');
  await sleep(5000);
  await shoot('combat');
  if (name === 'phone') {
    await act('toggle-menu');
    await shoot('menu');
  } else {
    await act('select-unit');
    await shoot('selected');
  }
  await context.close();
}

const server = await preview({
  root: path.resolve(import.meta.dirname, '..'),
  preview: { host: '127.0.0.1', port: 4190 },
});
// Without the graphics card, drawing takes several CPU cores.
const browser = await chromium.launch({
  args:
    process.platform === 'darwin'
      ? ['--use-angle=metal', '--ignore-gpu-blocklist']
      : [],
});
try {
  const url = server.resolvedUrls.local[0];
  const names = only ? [only] : Object.keys(VIEWS);
  await Promise.all(names.map((name) => capture(browser, url, name)));
} finally {
  await browser.close();
  await server.close();
}
if (problems.length > 0) {
  console.error(`The page reported errors:\n${problems.join('\n')}`);
  process.exitCode = 1;
}
console.log(`Saved to ${path.resolve(outDir)}`);
