import type Phaser from 'phaser';

interface VfxManifestEntry {
  path: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  frameRate: number;
  loop: boolean;
}

type PokeAnimName = 'Walk' | 'Idle' | 'Attack';

interface PokeAnimEntry {
  frameWidth: number;
  frameHeight: number;
  frames: number;
  frameRate: number;
}

type SpeciesAnims = Record<PokeAnimName, PokeAnimEntry>;

const POKE_ANIMS: readonly PokeAnimName[] = ['Walk', 'Idle', 'Attack'];
const PMD_DIRECTIONS = 8;

/** Who waits for the sheets of a species that are on their way. */
const pendingSpeciesLoads = new WeakMap<
  Phaser.Scene,
  Map<string, Array<() => void>>
>();

/** Starts the loader; while it runs, it picks up new files by itself. */
export function startLoading(scene: Phaser.Scene): void {
  if (!scene.load.isLoading()) scene.load.start();
}

function registerSpeciesAnimations(
  scene: Phaser.Scene,
  id: string,
  anims: SpeciesAnims,
): void {
  for (const animName of POKE_ANIMS) {
    const anim = anims[animName];
    if (!anim || anim.frames <= 0) continue;

    const sheetKey = `pmd:${id}:${animName}`;
    if (!scene.textures.exists(sheetKey)) continue;
    const repeat = animName === 'Attack' ? 0 : -1;

    for (let dir = 0; dir < PMD_DIRECTIONS; dir++) {
      const animKey = `anim:pmd:${id}:${animName}:${dir}`;
      if (scene.anims.exists(animKey)) continue;

      const start = dir * anim.frames;
      const end = start + anim.frames - 1;
      scene.anims.create({
        key: animKey,
        frames: scene.anims.generateFrameNumbers(sheetKey, { start, end }),
        frameRate: anim.frameRate,
        repeat,
      });
    }
  }
}

/**
 * Fetches the sheets of a species unless they are there, and calls `onReady`
 * once they are. It waits for these files only, not for the whole queue, which
 * may hold megabytes of sound.
 */
export function ensureSpeciesSpritesLoaded(
  scene: Phaser.Scene,
  id: string,
  onReady?: () => void,
): void {
  let scenePending = pendingSpeciesLoads.get(scene);
  if (!scenePending) {
    scenePending = new Map();
    pendingSpeciesLoads.set(scene, scenePending);
  }
  const waiting = scenePending.get(id);
  if (waiting) {
    if (onReady) waiting.push(onReady);
    return;
  }
  if (scene.textures.exists(`pmd:${id}:Idle`)) {
    onReady?.();
    return;
  }

  const manifest = scene.cache.json.get('poke-manifest') as
    Record<string, SpeciesAnims> | undefined;
  const anims = manifest?.[id];
  if (!anims) return;

  const callbacks = onReady ? [onReady] : [];
  const missing = new Set<string>();
  const settle = (file: { key: string }): void => {
    if (!missing.delete(file.key) || missing.size > 0) return;
    scene.load.off('filecomplete', settleKey);
    scene.load.off('loaderror', settle);
    scenePending.delete(id);
    registerSpeciesAnimations(scene, id, anims);
    for (const callback of callbacks) callback();
  };
  const settleKey = (key: string): void => settle({ key });

  for (const animName of POKE_ANIMS) {
    const anim = anims[animName];
    const key = `pmd:${id}:${animName}`;
    if (!anim || scene.textures.exists(key)) continue;
    missing.add(key);
    scene.load.spritesheet(key, `assets/pokemon/${id}/${animName}-Anim.png`, {
      frameWidth: anim.frameWidth,
      frameHeight: anim.frameHeight,
    });
  }
  if (missing.size === 0) return;

  scenePending.set(id, callbacks);
  scene.load.on('filecomplete', settleKey);
  // A sheet that fails must not hold back the others.
  scene.load.on('loaderror', settle);
  startLoading(scene);
}

/** Fetches all combat effects. Each one can be played as soon as it is there. */
export function loadVfx(scene: Phaser.Scene): void {
  const manifest =
    (scene.cache.json.get('vfx-manifest') as
      Record<string, VfxManifestEntry> | undefined) ?? {};
  for (const [effectKey, entry] of Object.entries(manifest)) {
    if (entry.frames <= 0) continue;
    const sheetKey = `vfx:${effectKey}`;
    scene.load.once(`filecomplete-spritesheet-${sheetKey}`, () => {
      scene.anims.create({
        key: `anim:vfx:${effectKey}`,
        frames: scene.anims.generateFrameNumbers(sheetKey, {
          start: 0,
          end: entry.frames - 1,
        }),
        frameRate: entry.frameRate,
        repeat: entry.loop ? -1 : 0,
      });
    });
    scene.load.spritesheet(sheetKey, entry.path, {
      frameWidth: entry.frameWidth,
      frameHeight: entry.frameHeight,
    });
  }
  startLoading(scene);
}
