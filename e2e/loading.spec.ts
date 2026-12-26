import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { attachErrorGuards, openHome } from './helpers';

/** What may load behind the menus. None of it may hold back the home screen. */
const BACKGROUND_FILES =
  /\/assets\/(bgm|sfx|ui|items)\/|\/assets\/(pokemon|vfx)\/.*\.png/;
/** Raise this only for something the home screen cannot do without. */
const HOME_BUDGET_KB = 900;

// The home screen must not depend on what an earlier visit left behind.
test.use({ serviceWorkers: 'block' });

test('shows the home screen before sprites, effects, sounds and pictures', async ({
  page,
}) => {
  const errors = attachErrorGuards(page);
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(BACKGROUND_FILES, async (route) => {
    await held;
    await route.continue();
  });
  const sizes: Array<Promise<{ file: string; kb: number }>> = [];
  page.on('response', (response) => {
    const file = new URL(response.url()).pathname;
    // Pictures and sounds are sent as they are, everything else zipped.
    const measure = async (): Promise<{ file: string; kb: number }> => {
      const body = await response.body();
      const isZipped = /\.(js|css|json)$|\/$/.test(file);
      return { file, kb: (isZipped ? gzipSync(body) : body).length / 1024 };
    };
    if (response.url().startsWith('http')) sizes.push(measure());
  });

  await openHome(page);
  const loaded = (await Promise.all(sizes)).sort((a, b) => b.kb - a.kb);
  const total = loaded.reduce((sum, { kb }) => sum + kb, 0);
  const largest = loaded
    .slice(0, 8)
    .map(({ file, kb }) => `${file} ${kb.toFixed(0)} kB`)
    .join('\n');
  expect(total, `Largest files:\n${largest}`).toBeGreaterThan(300);
  expect(total, `Largest files:\n${largest}`).toBeLessThan(HOME_BUDGET_KB);
  console.log(`Home screen: ${total.toFixed(0)} kB of ${HOME_BUDGET_KB} kB`);

  release();
  await page.waitForLoadState('networkidle');
  expect(errors).toEqual([]);
});
