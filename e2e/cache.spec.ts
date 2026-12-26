import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAssetManifest } from '../scripts/asset-manifest.mjs';
import { attachErrorGuards, openHome } from './helpers';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};
const SPRITE = 'assets/pokemon/0025/Walk-Anim.png';

/** A copy of the site that tests can change, and what was asked of it. */
function serveCopy(): {
  root: string;
  server: http.Server;
  requested: string[];
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pokebastion-e2e-'));
  fs.cpSync(path.resolve('dist'), root, { recursive: true });
  const requested: string[] = [];
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    requested.push(file);
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(file)] ?? 'audio/ogg',
      // Like GitHub Pages: the browser alone would keep an old file this long.
      'cache-control': 'max-age=600',
    });
    res.end(fs.readFileSync(full));
  });
  return { root, server, requested };
}

/** Waits until all sound, which loads last, has arrived and been stored. */
async function waitUntilStored(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const cache = await caches.open('pokebastion-files');
          const urls = (await cache.keys()).map(({ url }) => url);
          return ['vendor-phaser', 'bgm/prep', 'bgm/combat', '0025/Walk'].every(
            (part) => urls.some((url) => url.includes(part)),
          );
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
}

test('keeps files for the next visit, and fetches only what a release changed', async ({
  page,
}) => {
  const errors = attachErrorGuards(page);
  const { root, server, requested } = serveCopy();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const assets = (): string[] =>
    requested.filter((file) => file.startsWith('assets/'));
  try {
    // The first visit installs the cache, the second one fills it.
    await openHome(page, url);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => null));
    await openHome(page, url);
    await waitUntilStored(page);

    // Nothing changed: only the page and the manifest are asked for.
    requested.length = 0;
    await openHome(page, url);
    await page.waitForLoadState('networkidle');
    expect(assets()).toEqual([]);
    expect(requested).toContain('index.html');
    expect(requested).toContain('asset-manifest.json');

    // A release with one new sprite and a new page
    fs.copyFileSync(
      path.join(root, 'assets/pokemon/0025/Idle-Anim.png'),
      path.join(root, SPRITE),
    );
    fs.writeFileSync(
      path.join(root, 'asset-manifest.json'),
      JSON.stringify(createAssetManifest(root)),
    );
    const html = path.join(root, 'index.html');
    fs.writeFileSync(
      html,
      fs.readFileSync(html, 'utf8').replace('<title>', '<title>New '),
    );
    requested.length = 0;
    await openHome(page, url);
    await expect(page).toHaveTitle(/^New /);
    await page.waitForLoadState('networkidle');
    expect(assets()).toEqual([SPRITE]);
    await waitUntilStored(page);

    expect(errors).toEqual([]);

    // Without a connection the game still starts.
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await openHome(page, url);
    await expect(page).toHaveTitle(/^New /);
  } finally {
    server.closeAllConnections();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
