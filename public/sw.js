/*
 * Keeps the files of the game on the player's device.
 *
 * - Pages come from the network, and from the cache only when that fails. So a
 *   new version is always seen on the next visit.
 * - Everything in `assets/` comes from the cache while its fingerprint in
 *   `asset-manifest.json` is unchanged. The manifest is fetched with each page.
 *
 * Deleting this file would not remove it from browsers that have it. To turn it
 * off, replace it with one that calls `self.registration.unregister()`.
 */
const CACHE = 'pokebastion-files';
const ROOT = new URL('./', self.location.href).href;
const MANIFEST_URL = `${ROOT}asset-manifest.json`;

/** Promise of the fingerprints by path; lost whenever the browser stops us. */
let manifest = null;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    if (request.url.startsWith(ROOT)) event.respondWith(servePage(event));
  } else if (request.url.startsWith(`${ROOT}assets/`)) {
    event.respondWith(serveAsset(event));
  }
});

async function servePage(event) {
  const { origin, pathname } = new URL(event.request.url);
  const key = origin + pathname;
  const cache = await caches.open(CACHE);
  const fresh = fetchManifest(cache);
  // Files of the new page must not be looked up in the old manifest.
  manifest = fresh;
  try {
    const response = await fetch(event.request.url, { cache: 'no-cache' });
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(
        cache
          .put(key, copy)
          .then(() => fresh)
          .then((files) => dropOutdated(cache, files)),
      );
    }
    return response;
  } catch (error) {
    const stored = await cache.match(key);
    if (stored) return stored;
    throw error;
  }
}

async function serveAsset(event) {
  const { request } = event;
  const cache = await caches.open(CACHE);
  manifest ??= readManifest(cache).then(
    (files) => files ?? fetchManifest(cache),
  );
  const { origin, pathname } = new URL(request.url);
  const url = origin + pathname;
  const hash = (await manifest)[decodeURI(url.slice(ROOT.length))];
  if (!hash) return fetch(request);

  const key = `${url}?v=${hash}`;
  const stored = await cache.match(key);
  if (stored) return stored;

  // The browser's own copy may be from before the last release.
  const response = await fetch(request, { cache: 'no-cache' });
  if (response.status === 200) {
    event.waitUntil(storeIfCurrent(cache, key, hash, response.clone()));
  }
  return response;
}

/** Right after a release, some servers still send the old file: skip those. */
async function storeIfCurrent(cache, key, hash, response) {
  const body = await response.clone().arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', body);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  if (hex.startsWith(hash)) await cache.put(key, response);
}

/** The latest manifest, or the stored one while offline. */
async function fetchManifest(cache) {
  try {
    const response = await fetch(MANIFEST_URL, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Status ${response.status}`);
    const copy = response.clone();
    const files = await response.json();
    await cache.put(MANIFEST_URL, copy);
    return files;
  } catch {
    return (await readManifest(cache)) ?? {};
  }
}

async function readManifest(cache) {
  const stored = await cache.match(MANIFEST_URL);
  return stored ? stored.json() : null;
}

async function dropOutdated(cache, files) {
  for (const { url } of await cache.keys()) {
    const [file, hash] = url.slice(ROOT.length).split('?v=');
    if (hash && files[decodeURI(file)] !== hash) await cache.delete(url);
  }
}
