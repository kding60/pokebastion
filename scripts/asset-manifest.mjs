import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Fingerprint of every file the game may ask for, by path from the site root.
 * `public/sw.js` compares them to know which cached files are still current.
 */
export function createAssetManifest(root) {
  const files = fs
    .readdirSync(path.join(root, 'assets'), { recursive: true })
    .map((file) => `assets/${file.split(path.sep).join('/')}`)
    .filter((file) => /\.(js|css|json|png|jpg|ogg|mp3)$/.test(file))
    .sort();
  return Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256')
        .update(fs.readFileSync(path.join(root, file)))
        .digest('hex')
        .slice(0, 16),
    ]),
  );
}

/** Vite plugin: writes `asset-manifest.json` next to the built page. */
export function assetManifest() {
  let outDir = 'dist';
  return {
    name: 'asset-manifest',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      fs.writeFileSync(
        path.join(outDir, 'asset-manifest.json'),
        JSON.stringify(createAssetManifest(outDir)),
      );
    },
  };
}
