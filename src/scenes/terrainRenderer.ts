import Phaser from 'phaser';
import { SpawnPortal } from '../engine/pathfinding';
import { GRID_COLS, GRID_ROWS, TILE_SIZE, TileKind } from '../types';

const CANVAS_WIDTH = GRID_COLS * TILE_SIZE;
const CANVAS_HEIGHT = GRID_ROWS * TILE_SIZE;
const BORDER_PAD_TILES = 14;
const BORDER_PAD_PX = BORDER_PAD_TILES * TILE_SIZE;

export const CORE_HP_BAR_WIDTH = 58;

export interface TerrainRenderRefs {
  terrainLayer?: Phaser.GameObjects.Group;
  arenaGroundImg?: Phaser.GameObjects.Image;
  borderBakedImg?: Phaser.GameObjects.Image;
}

export interface PortalVisualState {
  portalGraphics: Phaser.GameObjects.Graphics;
  portalMarkers: Phaser.GameObjects.Rectangle[];
  portalBadges: Phaser.GameObjects.GameObject[];
  portalTween: Phaser.Tweens.Tween | null;
}

function tileCenterX(gx: number): number {
  return gx * TILE_SIZE + TILE_SIZE / 2;
}

function tileCenterY(gy: number): number {
  return gy * TILE_SIZE + TILE_SIZE / 2;
}

export function renderTerrain(
  scene: Phaser.Scene,
  tiles: TileKind[][],
  refs: TerrainRenderRefs,
): void {
  refs.terrainLayer?.clear(true, true);
  refs.arenaGroundImg?.destroy();
  refs.borderBakedImg?.destroy();

  const worldW = CANVAS_WIDTH + BORDER_PAD_PX * 2;
  const worldH = CANVAS_HEIGHT + BORDER_PAD_PX * 2;

  const grassSrc = scene.textures
    .get('ground:grass')
    .getSourceImage() as CanvasImageSource;
  const dirtSrc = scene.textures
    .get('ground:dirt')
    .getSourceImage() as CanvasImageSource;
  const waterSrc = scene.textures
    .get('ground:water')
    .getSourceImage() as CanvasImageSource;
  const stoneSrc = scene.textures
    .get('ground:stone')
    .getSourceImage() as CanvasImageSource;

  const isBorderRoad = (gx: number, gy: number) =>
    ((gx === 13 || gx === 14) &&
      (gy < 0 || gy >= GRID_ROWS) &&
      tiles[gy < 0 ? 0 : GRID_ROWS - 1][gx] === 'dirt') ||
    ((gy === 8 || gy === 9) &&
      (gx < 0 || gx >= GRID_COLS) &&
      tiles[gy][gx < 0 ? 0 : GRID_COLS - 1] === 'dirt');
  const tileAt = (gx: number, gy: number): TileKind =>
    gx >= 0 && gx < GRID_COLS && gy >= 0 && gy < GRID_ROWS
      ? tiles[gy][gx]
      : isBorderRoad(gx, gy)
        ? 'dirt'
        : 'grass';
  const isPath = (gx: number, gy: number) => {
    const t = tileAt(gx, gy);
    return t === 'dirt' || t === 'spawn' || t === 'core';
  };

  // High-res 2.5D arena ground canvas (2x supersampled for razor-sharp details)
  const scale = 2;
  const groundKey = 'arena-ground';
  if (scene.textures.exists(groundKey)) {
    scene.textures.remove(groundKey);
  }
  const groundTex = scene.textures.createCanvas(
    groundKey,
    CANVAS_WIDTH * scale,
    CANVAS_HEIGHT * scale,
  );
  if (groundTex) {
    const ctx = groundTex.getContext();
    ctx.save();
    ctx.scale(scale, scale);

    const grassPat = ctx.createPattern(grassSrc, 'repeat');
    const dirtPat = ctx.createPattern(dirtSrc, 'repeat');
    const waterPat = ctx.createPattern(waterSrc, 'repeat');
    const stonePat = ctx.createPattern(stoneSrc, 'repeat');

    // 1. Base meadow grass across the whole arena
    if (grassPat) {
      ctx.fillStyle = grassPat;
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    }

    // 2. Dirt / cobble roads with sculpted 2.5D sandstone curb & grass-lip overhang
    for (let gy = 0; gy < GRID_ROWS; gy++) {
      for (let gx = 0; gx < GRID_COLS; gx++) {
        const t = tiles[gy][gx];
        if (t !== 'dirt' && t !== 'spawn') continue;
        const x = gx * TILE_SIZE;
        const y = gy * TILE_SIZE;
        if (dirtPat) {
          ctx.fillStyle = dirtPat;
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        }
        const nGrass = !isPath(gx, gy - 1) && tileAt(gx, gy - 1) !== 'water';
        const sGrass = !isPath(gx, gy + 1) && tileAt(gx, gy + 1) !== 'water';
        const wGrass = !isPath(gx - 1, gy) && tileAt(gx - 1, gy) !== 'water';
        const eGrass = !isPath(gx + 1, gy) && tileAt(gx + 1, gy) !== 'water';

        if (nGrass) {
          // Recessed earth/grass curb on north edge
          ctx.fillStyle = '#4e7a2b';
          ctx.fillRect(x, y, TILE_SIZE, 2.5);
          const grad = ctx.createLinearGradient(0, y + 2, 0, y + 8);
          grad.addColorStop(0, 'rgba(34, 48, 22, 0.34)');
          grad.addColorStop(1, 'rgba(34, 48, 22, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(x, y + 2, TILE_SIZE, 6);
        }
        if (sGrass) {
          // Warm sunlit curb highlight on south edge
          ctx.fillStyle = 'rgba(255, 249, 228, 0.45)';
          ctx.fillRect(x, y + TILE_SIZE - 3, TILE_SIZE, 1.8);
          ctx.fillStyle = '#5f8d34';
          ctx.fillRect(x, y + TILE_SIZE - 1.5, TILE_SIZE, 1.5);
        }
        if (wGrass) {
          ctx.fillStyle = '#53812e';
          ctx.fillRect(x, y, 2, TILE_SIZE);
          ctx.fillStyle = 'rgba(26, 40, 18, 0.22)';
          ctx.fillRect(x + 2, y, 3, TILE_SIZE);
        }
        if (eGrass) {
          ctx.fillStyle = 'rgba(255, 249, 228, 0.28)';
          ctx.fillRect(x + TILE_SIZE - 2.5, y, 1.2, TILE_SIZE);
          ctx.fillStyle = '#53812e';
          ctx.fillRect(x + TILE_SIZE - 1.5, y, 1.5, TILE_SIZE);
        }
      }
    }

    // 2b. Subtle cel-shaded meadow accents (tiny wildflower & pebble dots on open grass)
    for (let gy = 1; gy < GRID_ROWS - 1; gy++) {
      for (let gx = 1; gx < GRID_COLS - 1; gx++) {
        if (tiles[gy][gx] !== 'grass') continue;
        // Skip plateau footprint
        if (gx >= 11 && gx <= 16 && gy >= 6 && gy <= 11) continue;
        let h = Math.imul(gx ^ (gy << 7), 0x27d4eb2d);
        h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
        const r = (h >>> 0) % 100;
        const cx = gx * TILE_SIZE + 8 + ((h >>> 8) % 16);
        const cy = gy * TILE_SIZE + 8 + ((h >>> 16) % 16);
        if (r < 9) {
          // Tiny cel daisy cluster
          ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.beginPath();
          ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.arc(cx, cy, 1.1, 0, Math.PI * 2);
          ctx.fill();
        } else if (r < 14) {
          // Soft sunlit buttercup blossom
          ctx.fillStyle = 'rgba(253, 224, 71, 0.85)';
          ctx.beginPath();
          ctx.arc(cx, cy, 1.9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f59e0b';
          ctx.beginPath();
          ctx.arc(cx, cy, 0.8, 0, Math.PI * 2);
          ctx.fill();
        } else if (r < 18) {
          // Smooth sunlit meadow pebble pair
          ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
          ctx.beginPath();
          ctx.ellipse(cx, cy, 2.5, 1.7, 0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
          ctx.beginPath();
          ctx.ellipse(cx + 3.2, cy + 1.4, 1.6, 1.1, -0.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 3. Recessed 2.5D water moats with cel-shaded slate embankment walls & foam rim
    for (let gy = 0; gy < GRID_ROWS; gy++) {
      for (let gx = 0; gx < GRID_COLS; gx++) {
        if (tiles[gy][gx] !== 'water') continue;
        const x = gx * TILE_SIZE;
        const y = gy * TILE_SIZE;
        if (waterPat) {
          ctx.fillStyle = waterPat;
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        }
        const northLand = tileAt(gx, gy - 1) !== 'water';
        const southLand = tileAt(gx, gy + 1) !== 'water';
        const westLand = tileAt(gx - 1, gy) !== 'water';
        const eastLand = tileAt(gx + 1, gy) !== 'water';

        if (northLand) {
          // Clean 2.5D cel-shaded slate embankment wall dropping into water
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(x, y, TILE_SIZE, 2);
          ctx.fillStyle = '#64748b';
          ctx.fillRect(x, y + 2, TILE_SIZE, 5.5);
          ctx.fillStyle = '#334155';
          ctx.fillRect(x, y + 6.5, TILE_SIZE, 1.5);
          // Masonry block joints
          ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
          ctx.fillRect(x + 10, y + 2, 1.2, 5.5);
          ctx.fillRect(x + 24, y + 2, 1.2, 5.5);
          // Crisp cel-shaded water foam line
          ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
          ctx.fillRect(x, y + 8, TILE_SIZE, 1.6);
          // Deep recessed shadow on water surface
          const wg = ctx.createLinearGradient(0, y + 9, 0, y + 18);
          wg.addColorStop(0, 'rgba(7, 36, 68, 0.36)');
          wg.addColorStop(1, 'rgba(7, 36, 68, 0)');
          ctx.fillStyle = wg;
          ctx.fillRect(x, y + 9, TILE_SIZE, 9);
        }
        if (westLand) {
          ctx.fillStyle = '#64748b';
          ctx.fillRect(x, y, 3.5, TILE_SIZE);
          ctx.fillStyle = '#cbd5e1';
          ctx.fillRect(x, y, 1.2, TILE_SIZE);
          ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
          ctx.fillRect(x + 3.5, y, 1.4, TILE_SIZE);
          ctx.fillStyle = 'rgba(7, 36, 68, 0.2)';
          ctx.fillRect(x + 5, y, 4, TILE_SIZE);
        }
        if (eastLand) {
          ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
          ctx.fillRect(x + TILE_SIZE - 4.8, y, 1.4, TILE_SIZE);
          ctx.fillStyle = '#64748b';
          ctx.fillRect(x + TILE_SIZE - 3.5, y, 3.5, TILE_SIZE);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(x + TILE_SIZE - 3.5, y, 1.2, TILE_SIZE);
        }
        if (southLand) {
          ctx.fillStyle = 'rgba(224, 242, 254, 0.62)';
          ctx.fillRect(x, y + TILE_SIZE - 4.2, TILE_SIZE, 1.6);
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(x, y + TILE_SIZE - 2.8, TILE_SIZE, 2.8);
          ctx.fillStyle = '#475569';
          ctx.fillRect(x, y + TILE_SIZE - 1, TILE_SIZE, 1);
        }
      }
    }

    // 4. Chunky cel-shaded 2.5D wooden bridges with rounded rail posts & cast water shadow
    for (let gy = 0; gy < GRID_ROWS; gy++) {
      for (let gx = 0; gx < GRID_COLS; gx++) {
        if (
          tiles[gy][gx] !== 'dirt' ||
          (tileAt(gx, gy - 1) !== 'water' && tileAt(gx, gy + 1) !== 'water')
        ) {
          continue;
        }
        const bx = gx * TILE_SIZE;
        const by = gy * TILE_SIZE;
        // Cast shadow onto water south of bridge
        if (tileAt(gx, gy + 1) === 'water') {
          ctx.fillStyle = 'rgba(7, 30, 58, 0.38)';
          ctx.fillRect(bx, by + TILE_SIZE, TILE_SIZE, 8);
        }
        // Timber deck backing outline
        ctx.fillStyle = '#3b2110';
        ctx.fillRect(bx, by + 1, TILE_SIZE, TILE_SIZE - 2);
        // Chunky cel-shaded oak planks
        const plankW = 7;
        const gap = 1;
        for (let px = 0; px < TILE_SIZE; px += plankW + gap) {
          const w = Math.min(plankW, TILE_SIZE - px);
          ctx.fillStyle = '#c28344';
          ctx.fillRect(bx + px, by + 2.5, w, TILE_SIZE - 5);
          ctx.fillStyle = '#dfa462';
          ctx.fillRect(bx + px, by + 2.5, w, 3.5);
          ctx.fillStyle = '#8b5324';
          ctx.fillRect(bx + px, by + TILE_SIZE - 6.5, w, 4);
          // Crisp iron bolt studs
          ctx.fillStyle = '#475569';
          ctx.fillRect(bx + px + 2.5, by + 6.5, 1.8, 1.8);
          ctx.fillRect(bx + px + 2.5, by + TILE_SIZE - 9, 1.8, 1.8);
        }
        // North & South chunky timber rails with highlighted cap posts
        if (tileAt(gx, gy - 1) === 'water') {
          ctx.fillStyle = '#3b2110';
          ctx.fillRect(bx, by - 1.5, TILE_SIZE, 5.5);
          ctx.fillStyle = '#b47439';
          ctx.fillRect(bx, by - 0.5, TILE_SIZE, 3);
          ctx.fillStyle = '#e5ad6e';
          ctx.fillRect(bx, by - 0.5, TILE_SIZE, 1.2);
          for (const postX of [bx + 2, bx + TILE_SIZE - 7]) {
            ctx.fillStyle = '#3b2110';
            ctx.fillRect(postX, by - 3, 5, 7);
            ctx.fillStyle = '#c98849';
            ctx.fillRect(postX + 0.8, by - 2.2, 3.4, 5.4);
            ctx.fillStyle = '#f2c48d';
            ctx.fillRect(postX + 0.8, by - 2.2, 3.4, 1.5);
          }
        }
        if (tileAt(gx, gy + 1) === 'water') {
          ctx.fillStyle = '#3b2110';
          ctx.fillRect(bx, by + TILE_SIZE - 5.5, TILE_SIZE, 6.5);
          ctx.fillStyle = '#a4652d';
          ctx.fillRect(bx, by + TILE_SIZE - 4.5, TILE_SIZE, 3.8);
          ctx.fillStyle = '#dda262';
          ctx.fillRect(bx, by + TILE_SIZE - 4.5, TILE_SIZE, 1.4);
          for (const postX of [bx + 2, bx + TILE_SIZE - 7]) {
            ctx.fillStyle = '#3b2110';
            ctx.fillRect(postX, by + TILE_SIZE - 7, 5, 8);
            ctx.fillStyle = '#b9783b';
            ctx.fillRect(postX + 0.8, by + TILE_SIZE - 6.2, 3.4, 6.2);
            ctx.fillStyle = '#f2c48d';
            ctx.fillRect(postX + 0.8, by + TILE_SIZE - 6.2, 3.4, 1.6);
          }
        }
      }
    }

    // 5. Elevated 2.5D Architectural Slate Bastion Plateau (gx: 11..16, gy: 6..11)
    const platX = 11 * TILE_SIZE;
    const platY = 6 * TILE_SIZE;
    const platW = 6 * TILE_SIZE;
    const platH = 6 * TILE_SIZE;
    const wallH = 15;
    const deckX = platX + 5;
    const deckY = platY + 3;
    const deckW = platW - 10;
    const deckH = platH - wallH - 3;

    // Grounded ambient cast shadow south & east of plateau
    ctx.fillStyle = 'rgba(10, 20, 38, 0.34)';
    ctx.beginPath();
    ctx.roundRect(platX - 2, platY + 8, platW + 8, platH + 4, 6);
    ctx.fill();

    // Crisp dark slate outer outline & retaining base
    ctx.fillStyle = '#263244';
    ctx.beginPath();
    ctx.roundRect(platX, platY, platW, platH, 5);
    ctx.fill();

    // Cool-slate cel-shaded ashlar retaining wall along the south cliff face
    const cliffGrad = ctx.createLinearGradient(
      0,
      deckY + deckH,
      0,
      platY + platH,
    );
    cliffGrad.addColorStop(0, '#7c8ea3');
    cliffGrad.addColorStop(0.55, '#5b6d82');
    cliffGrad.addColorStop(1, '#3b4a5e');
    ctx.fillStyle = cliffGrad;
    ctx.fillRect(
      platX + 2,
      deckY + deckH,
      platW - 4,
      platY + platH - (deckY + deckH) - 1.5,
    );
    // Clean ashlar stone block joints
    ctx.fillStyle = 'rgba(24, 34, 48, 0.55)';
    ctx.fillRect(platX + 2, deckY + deckH + 6.5, platW - 4, 1.3);
    for (let sx = platX + 14; sx < platX + platW - 10; sx += 18) {
      ctx.fillRect(sx, deckY + deckH, 1.4, 6.5);
      ctx.fillRect(sx - 9, deckY + deckH + 7, 1.4, wallH - 8);
    }

    // Side & top parapet trim in cool slate
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(platX + 2, platY + 1.5, platW - 4, 3);
    ctx.fillRect(platX + 1.5, platY + 2, 4, deckH + 2);
    ctx.fillRect(platX + platW - 5.5, platY + 2, 4, deckH + 2);

    // Flagstone courtyard deck filled with theme stone texture
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(deckX, deckY, deckW, deckH, 3);
    ctx.clip();
    if (stonePat) {
      ctx.fillStyle = stonePat;
      ctx.fillRect(deckX, deckY, deckW, deckH);
    }
    // Crisp sunlit inner coping highlight
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 2;
    ctx.strokeRect(deckX + 1, deckY + 1, deckW - 2, deckH - 2);
    ctx.restore();

    // Crisp stone parapet lip along south edge of deck
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(deckX - 2, deckY + deckH - 2.5, deckW + 4, 2.5);
    ctx.fillStyle = '#334155';
    ctx.fillRect(deckX - 2, deckY + deckH, deckW + 4, 1.8);

    // Sculpted corner stone pilasters on the 4 corners of the bastion
    for (const [cx, cy] of [
      [platX + 1, platY + 1],
      [platX + platW - 11, platY + 1],
      [platX + 1, deckY + deckH - 6],
      [platX + platW - 11, deckY + deckH - 6],
    ]) {
      ctx.fillStyle = '#263244';
      ctx.fillRect(cx, cy, 10, 10);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(cx + 1.2, cy + 1.2, 7.6, 5.2);
      ctx.fillStyle = '#64748b';
      ctx.fillRect(cx + 1.2, cy + 6.4, 7.6, 2.4);
    }

    // 4-way 2.5D Stone staircases with side stringers
    const roadMidX = 13 * TILE_SIZE;
    const roadMidY = 8 * TILE_SIZE;
    const roadSpan = TILE_SIZE * 2;
    // South stair side curbs
    ctx.fillStyle = '#334155';
    ctx.fillRect(roadMidX + 1, deckY + deckH - 1, 3.5, wallH + 1);
    ctx.fillRect(roadMidX + roadSpan - 4.5, deckY + deckH - 1, 3.5, wallH + 1);
    for (let step = 0; step < 3; step++) {
      const topCol =
        step === 0 ? '#f1f5f9' : step === 1 ? '#e2e8f0' : '#cbd5e1';
      const riserCol = '#475569';
      // South stairs
      ctx.fillStyle = topCol;
      ctx.fillRect(
        roadMidX + 4.5,
        deckY + deckH + step * 4.8,
        roadSpan - 9,
        3.2,
      );
      ctx.fillStyle = riserCol;
      ctx.fillRect(
        roadMidX + 4.5,
        deckY + deckH + step * 4.8 + 3.2,
        roadSpan - 9,
        1.6,
      );
      // North stairs
      ctx.fillStyle = topCol;
      ctx.fillRect(roadMidX + 4, platY + (2 - step) * 2.5, roadSpan - 8, 2);
      // West stairs
      ctx.fillStyle = topCol;
      ctx.fillRect(platX + step * 2.5, roadMidY + 4, 2, roadSpan - 8);
      // East stairs
      ctx.fillStyle = topCol;
      ctx.fillRect(
        platX + platW - 2.5 - step * 2.5,
        roadMidY + 4,
        2,
        roadSpan - 8,
      );
    }

    // 6. Subtle top-left warm sunlight glaze to unify 2.5D directional lighting
    const sunGrad = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    sunGrad.addColorStop(0, 'rgba(255, 250, 215, 0.06)');
    sunGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    sunGrad.addColorStop(1, 'rgba(15, 23, 42, 0.07)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    ctx.restore();
    groundTex.refresh();
    groundTex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }

  refs.arenaGroundImg = scene.add
    .image(0, 0, groundKey)
    .setOrigin(0, 0)
    .setDisplaySize(CANVAS_WIDTH, CANVAS_HEIGHT)
    .setDepth(0);

  // 2.5D Arena trees with organic size variety, soft contact shadows & Y-sorted overhang
  const addTerrain = (obj: Phaser.GameObjects.GameObject) => {
    refs.terrainLayer?.add(obj);
    return obj;
  };
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      if (tiles[gy][gx] === 'tree') {
        const isOak = (gx + gy) % 2 === 0;
        let th = Math.imul(gx ^ (gy << 5), 0x45d9f3b);
        th = (th ^ (th >>> 16)) >>> 0;
        const sizeJitter = 0.94 + (th % 13) * 0.01; // 0.94..1.06 organic variety
        const yJitter = ((th >>> 8) % 5) - 2;
        const cx = tileCenterX(gx);
        const cy = tileCenterY(gy) + yJitter;
        addTerrain(
          scene.add
            .ellipse(
              cx + 2,
              cy + 12,
              (isOak ? 40 : 32) * sizeJitter,
              14 * sizeJitter,
              0x0d1b12,
              0.3,
            )
            .setDepth(1.5),
        );
        addTerrain(
          scene.add
            .image(cx, cy + 15, isOak ? 'tex:tree_oak' : 'tex:tree_pine')
            .setOrigin(0.5, 0.94)
            .setDisplaySize((isOak ? 56 : 48) * sizeJitter, 66 * sizeJitter)
            .setDepth(4 + gy * 0.1 + 0.02),
        );
      }
    }
  }

  // Bake blurred 2.5D wilderness border once
  const borderKey = 'border-baked';
  const borderScale = 2;
  const bw = Math.ceil(worldW / borderScale);
  const bh = Math.ceil(worldH / borderScale);
  if (!scene.textures.exists(borderKey)) {
    const off = document.createElement('canvas');
    off.width = bw;
    off.height = bh;
    const bctx = off.getContext('2d');
    if (bctx) {
      bctx.save();
      bctx.scale(1 / borderScale, 1 / borderScale);
      const gp = bctx.createPattern(grassSrc, 'repeat');
      if (gp) {
        bctx.fillStyle = gp;
        bctx.fillRect(0, 0, worldW, worldH);
      }
      const dp = bctx.createPattern(dirtSrc, 'repeat');
      const oakSrc = scene.textures
        .get('tex:tree_oak')
        .getSourceImage() as CanvasImageSource;
      const pineSrc = scene.textures
        .get('tex:tree_pine')
        .getSourceImage() as CanvasImageSource;

      for (
        let gy = -BORDER_PAD_TILES;
        gy < GRID_ROWS + BORDER_PAD_TILES;
        gy++
      ) {
        for (
          let gx = -BORDER_PAD_TILES;
          gx < GRID_COLS + BORDER_PAD_TILES;
          gx++
        ) {
          if (gx >= 0 && gx < GRID_COLS && gy >= 0 && gy < GRID_ROWS) continue;
          const wx = gx * TILE_SIZE + BORDER_PAD_PX;
          const wy = gy * TILE_SIZE + BORDER_PAD_PX;
          if (isBorderRoad(gx, gy) && dp) {
            bctx.fillStyle = dp;
            bctx.fillRect(wx, wy, TILE_SIZE, TILE_SIZE);
            continue;
          }
          const nearRoad =
            isBorderRoad(gx - 1, gy) ||
            isBorderRoad(gx + 1, gy) ||
            isBorderRoad(gx, gy - 1) ||
            isBorderRoad(gx, gy + 1);
          let bh2 = Math.imul(gx ^ (gy << 7), 0x27d4eb2d);
          bh2 = Math.imul(bh2 ^ (bh2 >>> 15), 0x85ebca6b);
          const br = (bh2 >>> 0) % 100;
          const distFromArena = Math.max(
            gx < 0 ? -gx : gx >= GRID_COLS ? gx - GRID_COLS + 1 : 0,
            gy < 0 ? -gy : gy >= GRID_ROWS ? gy - GRID_ROWS + 1 : 0,
          );
          const treeChance = nearRoad ? 0 : distFromArena >= 2 ? 38 : 26;
          if (br < treeChance) {
            const isOak = (((gx + gy) % 2) + 2) % 2 === 0;
            const tw = isOak ? 56 : 48;
            const th = 66;
            bctx.drawImage(
              isOak ? oakSrc : pineSrc,
              wx + TILE_SIZE / 2 - tw / 2,
              wy + TILE_SIZE - th + 6,
              tw,
              th,
            );
          }
        }
      }
      bctx.restore();

      const borderTex = scene.textures.createCanvas(borderKey, bw, bh);
      if (borderTex) {
        const ctx = borderTex.getContext();
        ctx.filter = 'blur(2px)';
        ctx.drawImage(off, 0, 0);
        borderTex.refresh();
        borderTex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
  }
  refs.borderBakedImg = scene.add
    .image(-BORDER_PAD_PX, -BORDER_PAD_PX, borderKey)
    .setOrigin(0, 0)
    .setScale(borderScale)
    .setDepth(-1);
}

export function renderGridAndMarkers(
  scene: Phaser.Scene,
): Phaser.GameObjects.Graphics {
  const gridG = scene.add.graphics().setDepth(1);
  gridG.lineStyle(1, 0xffffff, 0.08);
  for (let gx = 0; gx <= GRID_COLS; gx++) {
    gridG.lineBetween(gx * TILE_SIZE, 0, gx * TILE_SIZE, CANVAS_HEIGHT);
  }
  for (let gy = 0; gy <= GRID_ROWS; gy++) {
    gridG.lineBetween(0, gy * TILE_SIZE, CANVAS_WIDTH, gy * TILE_SIZE);
  }

  // Quarter-resolution blurred wilderness fog (16x less VRAM)
  const worldW = CANVAS_WIDTH + BORDER_PAD_PX * 2;
  const worldH = CANVAS_HEIGHT + BORDER_PAD_PX * 2;
  const fogScale = 4;
  const fogW = Math.ceil(worldW / fogScale);
  const fogH = Math.ceil(worldH / fogScale);
  if (!scene.textures.exists('arena-fog')) {
    const fogTex = scene.textures.createCanvas('arena-fog', fogW, fogH);
    if (fogTex) {
      const ctx = fogTex.getContext();
      const off = document.createElement('canvas');
      off.width = fogW;
      off.height = fogH;
      const octx = off.getContext('2d');
      if (octx) {
        octx.fillStyle = 'rgba(8, 13, 22, 0.45)';
        octx.fillRect(0, 0, fogW, fogH);
        octx.globalCompositeOperation = 'destination-out';
        octx.filter = 'blur(5px)';
        octx.fillStyle = '#000';
        octx.beginPath();
        octx.roundRect(
          BORDER_PAD_PX / fogScale,
          BORDER_PAD_PX / fogScale,
          CANVAS_WIDTH / fogScale,
          CANVAS_HEIGHT / fogScale,
          24 / fogScale,
        );
        octx.fill();
        ctx.drawImage(off, 0, 0);
        fogTex.refresh();
        fogTex.setFilter(Phaser.Textures.FilterMode.LINEAR);
      }
    }
  }
  scene.add
    .image(-BORDER_PAD_PX, -BORDER_PAD_PX, 'arena-fog')
    .setOrigin(0, 0)
    .setScale(fogScale)
    .setDepth(8);

  return scene.add.graphics().setDepth(1.2);
}

export function refreshPortalVisuals(
  scene: Phaser.Scene,
  activePortals: SpawnPortal[],
  state: PortalVisualState,
  closingPortalId?: string,
  threats?: { hasFly: boolean; hasBurrow: boolean },
): void {
  if (state.portalTween) {
    state.portalTween.stop();
    state.portalTween = null;
  }
  for (const m of state.portalMarkers) m.destroy();
  state.portalMarkers = [];
  for (const b of state.portalBadges) b.destroy();
  state.portalBadges = [];
  state.portalGraphics.clear();

  for (const portal of activePortals) {
    const isClosing = Boolean(closingPortalId && portal.id === closingPortalId);
    const fillColor = isClosing ? 0xf59e0b : 0xd946ef;
    const strokeColor = isClosing ? 0xfbbf24 : 0xf43f5e;
    const ringColor = isClosing ? 0xfde68a : 0xf0abfc;
    const dirX = portal.side === 'west' ? 1 : portal.side === 'east' ? -1 : 0;
    const dirY = portal.side === 'north' ? 1 : portal.side === 'south' ? -1 : 0;

    for (const pt of portal.cells) {
      const marker = scene.add
        .rectangle(
          tileCenterX(pt.gx),
          tileCenterY(pt.gy),
          TILE_SIZE - 4,
          TILE_SIZE - 4,
          fillColor,
          0.24,
        )
        .setStrokeStyle(1.5, strokeColor, 0.85)
        .setDepth(1.1);
      state.portalMarkers.push(marker);

      const cx = tileCenterX(pt.gx);
      const cy = tileCenterY(pt.gy);
      state.portalGraphics.lineStyle(1.5, ringColor, 0.75);
      state.portalGraphics.strokeCircle(cx, cy, TILE_SIZE * 0.28);

      state.portalGraphics.lineStyle(2, 0xffffff, 0.95);
      if (dirX !== 0) {
        state.portalGraphics.lineBetween(
          cx - 4 * dirX,
          cy - 5,
          cx + 4 * dirX,
          cy,
        );
        state.portalGraphics.lineBetween(
          cx + 4 * dirX,
          cy,
          cx - 4 * dirX,
          cy + 5,
        );
      } else {
        state.portalGraphics.lineBetween(
          cx - 5,
          cy - 4 * dirY,
          cx,
          cy + 4 * dirY,
        );
        state.portalGraphics.lineBetween(
          cx,
          cy + 4 * dirY,
          cx + 5,
          cy - 4 * dirY,
        );
      }
    }

    // Draw 1-tile no-build buffer around this portal
    const drawnBuffer = new Set<string>();
    for (const pt of portal.cells) {
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const bx = pt.gx + dx;
        const by = pt.gy + dy;
        if (bx < 0 || bx >= GRID_COLS || by < 0 || by >= GRID_ROWS) continue;
        if (portal.cells.some((c) => c.gx === bx && c.gy === by)) continue;
        const bKey = `${bx},${by}`;
        if (drawnBuffer.has(bKey)) continue;
        drawnBuffer.add(bKey);
        const x = bx * TILE_SIZE;
        const y = by * TILE_SIZE;
        state.portalGraphics.lineStyle(1, 0xfb7185, 0.28);
        state.portalGraphics.strokeRect(
          x + 2,
          y + 2,
          TILE_SIZE - 4,
          TILE_SIZE - 4,
        );
      }
    }

    if ((threats?.hasFly || threats?.hasBurrow) && portal.cells.length > 0) {
      const avgX =
        portal.cells.reduce((sum, pt) => sum + tileCenterX(pt.gx), 0) /
        portal.cells.length;
      const avgY =
        portal.cells.reduce((sum, pt) => sum + tileCenterY(pt.gy), 0) /
        portal.cells.length;
      const bx = Phaser.Math.Clamp(
        avgX + dirX * TILE_SIZE * 0.9,
        24,
        CANVAS_WIDTH - 24,
      );
      const by = Phaser.Math.Clamp(
        avgY + dirY * TILE_SIZE * 0.9,
        14,
        CANVAS_HEIGHT - 14,
      );

      const badges: Array<{
        label: string;
        colorHex: number;
        colorCss: string;
      }> = [];
      if (threats.hasFly) {
        badges.push({ label: 'FLY', colorHex: 0x38bdf8, colorCss: '#38bdf8' });
      }
      if (threats.hasBurrow) {
        badges.push({ label: 'DIG', colorHex: 0xf59e0b, colorCss: '#f59e0b' });
      }

      const startOffsetY = badges.length > 1 ? -9 : 0;
      badges.forEach((badge, idx) => {
        const py = by + startOffsetY + idx * 18;
        const pill = scene.add
          .rectangle(bx, py, 30, 15, 0x0f172a, 0.9)
          .setStrokeStyle(1, badge.colorHex, 0.9)
          .setDepth(7);
        const text = scene.add
          .text(bx, py, badge.label, {
            fontFamily: 'monospace',
            fontSize: '9px',
            fontStyle: 'bold',
            color: badge.colorCss,
          })
          .setOrigin(0.5)
          .setDepth(7);
        state.portalBadges.push(pill, text);
      });
    }
  }

  if (state.portalMarkers.length > 0) {
    state.portalTween = scene.tweens.add({
      targets: state.portalMarkers,
      alpha: { from: 0.35, to: 0.9 },
      duration: 950,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}

export function renderBastionCore(
  scene: Phaser.Scene,
): Phaser.GameObjects.Rectangle {
  const cx = (GRID_COLS / 2) * TILE_SIZE;
  const cy = (GRID_ROWS / 2) * TILE_SIZE;
  scene.add
    .ellipse(
      cx,
      cy + TILE_SIZE - 4,
      TILE_SIZE * 2.9,
      TILE_SIZE * 1.15,
      0x0a101c,
      0.36,
    )
    .setDepth(2.1);
  const coreSize = TILE_SIZE * 3.1;
  scene.add
    .image(cx, cy + TILE_SIZE + 4, 'tex:core')
    .setOrigin(0.5, 1)
    .setDisplaySize(coreSize, coreSize)
    .setDepth(4 + (GRID_ROWS / 2) * 0.1);

  scene.add
    .rectangle(cx, cy + TILE_SIZE + 6, 60, 6, 0x0f172a, 0.85)
    .setDepth(7);
  return scene.add
    .rectangle(cx - 29, cy + TILE_SIZE + 6, CORE_HP_BAR_WIDTH, 4, 0x22d3ee, 1)
    .setOrigin(0, 0.5)
    .setDepth(7);
}
