import Phaser from 'phaser';
import type { StructureKind } from '../../types';

export type ConnectedWallKind = 'wood_wall' | 'stone_wall' | 'thorn_wall';

const CONNECTED_WALL_KINDS = new Set<string>([
  'wood_wall',
  'stone_wall',
  'thorn_wall',
]);

/** Bit flags for 4-way cardinal connectivity. */
export const WALL_N = 1;
export const WALL_E = 2;
export const WALL_S = 4;
export const WALL_W = 8;

/** Logical texture box in world px (32x32 tile sits at x:8..40, y:8..40). */
export const WALL_TEX_SIZE = 48;
const SUPERSAMPLE = 2;
const CELL_MIN = 8;
const CELL_MAX = 40;

export function isConnectedWallKind(
  kind: StructureKind,
): kind is ConnectedWallKind {
  return CONNECTED_WALL_KINDS.has(kind);
}

export function getWallTextureKey(
  kind: ConnectedWallKind,
  mask: number,
): string {
  return `celwall:${kind}:${mask & 15}`;
}

/** Lazily bakes a 2x-supersampled 2.5D cel-shaded wall tile for the given mask. */
export function ensureWallTexture(
  scene: Phaser.Scene,
  kind: ConnectedWallKind,
  mask: number,
): string {
  const m = mask & 15;
  const key = getWallTextureKey(kind, m);
  if (scene.textures.exists(key)) return key;

  const tex = scene.textures.createCanvas(
    key,
    WALL_TEX_SIZE * SUPERSAMPLE,
    WALL_TEX_SIZE * SUPERSAMPLE,
  );
  if (!tex) return `tex:${kind}`;

  const ctx = tex.getContext();
  ctx.save();
  ctx.scale(SUPERSAMPLE, SUPERSAMPLE);
  if (kind === 'wood_wall') {
    drawWoodWall(ctx, m);
  } else if (kind === 'stone_wall') {
    drawStoneWall(ctx, m);
  } else {
    drawThornWall(ctx, m);
  }
  ctx.restore();
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return key;
}

interface WallBounds {
  x0: number;
  x1: number;
  topY0: number;
  topY1: number;
  frontY1: number;
  hasN: boolean;
  hasE: boolean;
  hasS: boolean;
  hasW: boolean;
}

function getBounds(mask: number): WallBounds {
  const hasN = (mask & WALL_N) !== 0;
  const hasE = (mask & WALL_E) !== 0;
  const hasS = (mask & WALL_S) !== 0;
  const hasW = (mask & WALL_W) !== 0;
  const pureVertical = (hasN || hasS) && !hasE && !hasW;
  // Horizontal span: extend 1px past cell edge when connected for zero subpixel seams
  const x0 = hasW ? CELL_MIN - 1 : pureVertical ? 15 : 12;
  const x1 = hasE ? CELL_MAX + 1 : pureVertical ? 33 : 36;
  // 2.5D vertical projection: top cap sits slightly above cell center, front face drops to bottom
  const topY0 = hasN ? CELL_MIN - 1 : 10;
  const topY1 = hasS ? CELL_MAX + 1 : 25;
  const frontY1 = hasS ? CELL_MAX + 1 : 38;
  return { x0, x1, topY0, topY1, frontY1, hasN, hasE, hasS, hasW };
}

function drawWoodWall(ctx: CanvasRenderingContext2D, mask: number): void {
  const b = getBounds(mask);
  const w = b.x1 - b.x0;
  const outline = '#361e0e';

  // Ground shadow directly beneath non-south-connected front face
  if (!b.hasS) {
    ctx.fillStyle = 'rgba(10, 20, 32, 0.30)';
    ctx.beginPath();
    ctx.roundRect(b.x0 - 1, b.frontY1 - 2, w + 2, 6, 3);
    ctx.fill();
  }

  // Main silhouette outline
  ctx.fillStyle = outline;
  ctx.fillRect(
    b.x0 - (b.hasW ? 0 : 1.5),
    b.topY0 - (b.hasN ? 0 : 1.5),
    w + (b.hasW ? 0 : 1.5) + (b.hasE ? 0 : 1.5),
    b.frontY1 - b.topY0 + (b.hasN ? 0 : 1.5) + (b.hasS ? 0 : 1.5),
  );

  // Shaded 2.5D front timber plank face (visible whenever south is open)
  if (!b.hasS) {
    const fh = b.frontY1 - b.topY1;
    ctx.fillStyle = '#995c2b';
    ctx.fillRect(b.x0, b.topY1, w, fh);
    // Horizontal plank shading bands
    ctx.fillStyle = '#b47239';
    ctx.fillRect(b.x0, b.topY1 + 1, w, 4);
    ctx.fillStyle = '#7e481e';
    ctx.fillRect(b.x0, b.topY1 + fh - 4, w, 4);
    // Plank seam lines
    ctx.fillStyle = 'rgba(42, 22, 10, 0.55)';
    ctx.fillRect(b.x0, b.topY1 + 5, w, 1.2);
    ctx.fillRect(b.x0, b.topY1 + 9.5, w, 1.2);

    // Vertical palisade joints on front face
    for (let px = 14; px < 36; px += 6) {
      if (px > b.x0 + 2 && px < b.x1 - 2) {
        ctx.fillStyle = 'rgba(48, 26, 12, 0.42)';
        ctx.fillRect(px, b.topY1, 1.1, fh);
      }
    }

    // Iron reinforcement straps across front face
    for (const sx of [14, 30]) {
      if (sx >= b.x0 && sx + 4 <= b.x1) {
        ctx.fillStyle = '#334155';
        ctx.fillRect(sx, b.topY1, 4, fh);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(sx + 0.8, b.topY1 + 1, 2.4, fh - 2);
        // Rivet highlights
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(sx + 1.4, b.topY1 + 2.5, 1.2, 1.2);
        ctx.fillRect(sx + 1.4, b.frontY1 - 3.5, 1.2, 1.2);
      }
    }
  }

  // Sunlit 2.5D top timber beam / log walkway
  const th = b.topY1 - b.topY0;
  ctx.fillStyle = '#c88848';
  ctx.fillRect(b.x0, b.topY0, w, th);
  // Warm sunlit highlight on top-left
  ctx.fillStyle = '#e7b172';
  ctx.fillRect(b.x0, b.topY0 + (b.hasN ? 0 : 1.5), w, Math.min(4.5, th));

  // If vertical spine (N or S), draw crisp continuous vertical side rails & log caps
  if (b.hasN || b.hasS) {
    const vx0 = 15;
    const vw = 18;
    ctx.fillStyle = '#c68545';
    ctx.fillRect(vx0, b.topY0, vw, b.frontY1 - b.topY0);
    ctx.fillStyle = '#e8b375';
    ctx.fillRect(vx0 + 1.5, b.topY0, 4.5, b.frontY1 - b.topY0);
    ctx.fillStyle = '#995c2b';
    ctx.fillRect(vx0 + vw - 4, b.topY0, 4, b.frontY1 - b.topY0);
    // Horizontal timber cross-ties along the vertical run
    for (let ty = b.topY0 + 3; ty < b.frontY1 - 3; ty += 8) {
      ctx.fillStyle = 'rgba(54, 30, 14, 0.5)';
      ctx.fillRect(vx0, ty, vw, 1.2);
      ctx.fillStyle = '#475569';
      ctx.fillRect(vx0 + 1, ty + 2, vw - 2, 2.2);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(vx0 + 2, ty + 2.3, vw - 4, 1);
    }
    // Crisp dark left/right borders along vertical section where not branching E/W
    if (!b.hasW) {
      ctx.fillStyle = outline;
      ctx.fillRect(vx0 - 1.5, b.topY0, 1.5, b.frontY1 - b.topY0);
    }
    if (!b.hasE) {
      ctx.fillStyle = outline;
      ctx.fillRect(vx0 + vw, b.topY0, 1.5, b.frontY1 - b.topY0);
    }
  }

  // Horizontal beam iron bands & top-edge bevel when extending E/W or isolated
  if (b.hasE || b.hasW || (!b.hasN && !b.hasS)) {
    ctx.fillStyle = 'rgba(54, 30, 14, 0.45)';
    ctx.fillRect(b.x0, b.topY0 + 6, w, 1.1);
    ctx.fillRect(b.x0, b.topY0 + 11, w, 1.1);
    // Top iron strap wraps
    for (const sx of [14, 30]) {
      if (sx >= b.x0 && sx + 4 <= b.x1) {
        ctx.fillStyle = '#475569';
        ctx.fillRect(sx, b.topY0, 4, Math.min(15, th));
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(sx + 0.8, b.topY0 + 1, 2.4, Math.min(13, th - 1));
      }
    }
    // Crisp front lip separating top face from shaded front face
    if (!b.hasS) {
      ctx.fillStyle = '#f3c68f';
      ctx.fillRect(b.x0, b.topY1 - 1.6, w, 1.6);
      ctx.fillStyle = outline;
      ctx.fillRect(b.x0, b.topY1, w, 1.2);
    }
  }

  // Corner / end timber post caps for chunky 2.5D silhouette
  const drawPost = (px: number, py: number) => {
    ctx.fillStyle = outline;
    ctx.beginPath();
    ctx.roundRect(px, py, 7, 7, 2);
    ctx.fill();
    ctx.fillStyle = '#d99a58';
    ctx.beginPath();
    ctx.roundRect(px + 1.2, py + 1.2, 4.6, 4.6, 1.2);
    ctx.fill();
    ctx.fillStyle = '#f6cfa0';
    ctx.fillRect(px + 1.6, py + 1.6, 3.8, 1.8);
  };

  if (!b.hasN && !b.hasW) drawPost(b.x0 - 0.5, b.topY0 - 0.5);
  if (!b.hasN && !b.hasE) drawPost(b.x1 - 6.5, b.topY0 - 0.5);
  if (!b.hasS && !b.hasW) drawPost(b.x0 - 0.5, b.topY1 - 6);
  if (!b.hasS && !b.hasE) drawPost(b.x1 - 6.5, b.topY1 - 6);
  // Central junction post on L/T/cross corners
  if ((b.hasN || b.hasS) && (b.hasE || b.hasW)) {
    drawPost(20.5, 16);
  }
}

function drawStoneWall(ctx: CanvasRenderingContext2D, mask: number): void {
  const b = getBounds(mask);
  const w = b.x1 - b.x0;
  const outline = '#243042';

  if (!b.hasS) {
    ctx.fillStyle = 'rgba(10, 20, 34, 0.32)';
    ctx.beginPath();
    ctx.roundRect(b.x0 - 1, b.frontY1 - 2, w + 2, 6, 3);
    ctx.fill();
  }

  // Outer silhouette
  ctx.fillStyle = outline;
  ctx.fillRect(
    b.x0 - (b.hasW ? 0 : 1.5),
    b.topY0 - (b.hasN ? 0 : 1.5),
    w + (b.hasW ? 0 : 1.5) + (b.hasE ? 0 : 1.5),
    b.frontY1 - b.topY0 + (b.hasN ? 0 : 1.5) + (b.hasS ? 0 : 1.5),
  );

  // Shaded 2.5D front ashlar stone masonry face
  if (!b.hasS) {
    const fh = b.frontY1 - b.topY1;
    const grad = ctx.createLinearGradient(0, b.topY1, 0, b.frontY1);
    grad.addColorStop(0, '#7c8ea3');
    grad.addColorStop(0.55, '#5b6d82');
    grad.addColorStop(1, '#3e4e63');
    ctx.fillStyle = grad;
    ctx.fillRect(b.x0, b.topY1, w, fh);

    // Crisp ashlar courses
    ctx.fillStyle = 'rgba(24, 34, 48, 0.58)';
    ctx.fillRect(b.x0, b.topY1 + 4.5, w, 1.2);
    ctx.fillRect(b.x0, b.topY1 + 9, w, 1.2);
    for (let sx = 12; sx < 38; sx += 8) {
      if (sx > b.x0 + 1 && sx < b.x1 - 1) {
        ctx.fillRect(sx, b.topY1, 1.2, 4.5);
        ctx.fillRect(sx, b.topY1 + 9, 1.2, fh - 9);
      }
      const off = sx + 4;
      if (off > b.x0 + 1 && off < b.x1 - 1) {
        ctx.fillRect(off, b.topY1 + 4.5, 1.2, 4.5);
      }
    }
  }

  // Top stone walkway / battlement deck
  const th = b.topY1 - b.topY0;
  ctx.fillStyle = '#aebcc9';
  ctx.fillRect(b.x0, b.topY0, w, th);
  ctx.fillStyle = '#d5e0ea';
  ctx.fillRect(b.x0, b.topY0 + (b.hasN ? 0 : 1.5), w, Math.min(4, th));

  // Vertical rampart spine when connected N or S
  if (b.hasN || b.hasS) {
    const vx0 = 14;
    const vw = 20;
    ctx.fillStyle = '#aebcc9';
    ctx.fillRect(vx0, b.topY0, vw, b.frontY1 - b.topY0);
    ctx.fillStyle = '#dce6f0';
    ctx.fillRect(vx0 + 1.5, b.topY0, 4, b.frontY1 - b.topY0);
    ctx.fillStyle = '#7c8ea3';
    ctx.fillRect(vx0 + vw - 4, b.topY0, 4, b.frontY1 - b.topY0);
    // Stone slab joints along vertical walkway
    for (let sy = b.topY0 + 6; sy < b.frontY1 - 2; sy += 8) {
      ctx.fillStyle = 'rgba(36, 48, 66, 0.45)';
      ctx.fillRect(vx0 + 1, sy, vw - 2, 1.1);
    }
    if (!b.hasW) {
      ctx.fillStyle = outline;
      ctx.fillRect(vx0 - 1.5, b.topY0, 1.5, b.frontY1 - b.topY0);
    }
    if (!b.hasE) {
      ctx.fillStyle = outline;
      ctx.fillRect(vx0 + vw, b.topY0, 1.5, b.frontY1 - b.topY0);
    }
  }

  // Crisp battlement merlons along exposed north & south lips
  const drawMerlon = (mx: number, my: number, mw = 6, mh = 5) => {
    ctx.fillStyle = outline;
    ctx.fillRect(mx, my, mw, mh);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(mx + 1, my + 1, mw - 2, mh - 2.5);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(mx + 1, my + mh - 2, mw - 2, 1.2);
  };

  if (!b.hasS) {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(b.x0, b.topY1 - 2, w, 2);
    ctx.fillStyle = outline;
    ctx.fillRect(b.x0, b.topY1, w, 1.3);
    for (let mx = b.x0 + 1; mx + 5 <= b.x1; mx += 10) {
      drawMerlon(mx, b.topY1 - 5.5, 6, 5);
    }
  }
  if (!b.hasN) {
    for (let mx = b.x0 + 1; mx + 5 <= b.x1; mx += 10) {
      drawMerlon(mx, b.topY0 - 1.5, 6, 4.5);
    }
  }
}

function drawThornWall(ctx: CanvasRenderingContext2D, mask: number): void {
  // Build on a darker reinforced timber barricade, then crown with cel-shaded iron spikes
  const b = getBounds(mask);
  const w = b.x1 - b.x0;
  const outline = '#2c190d';

  if (!b.hasS) {
    ctx.fillStyle = 'rgba(10, 18, 28, 0.32)';
    ctx.beginPath();
    ctx.roundRect(b.x0 - 1, b.frontY1 - 2, w + 2, 6, 3);
    ctx.fill();
  }

  ctx.fillStyle = outline;
  ctx.fillRect(
    b.x0 - (b.hasW ? 0 : 1.5),
    b.topY0 - (b.hasN ? 0 : 1.5),
    w + (b.hasW ? 0 : 1.5) + (b.hasE ? 0 : 1.5),
    b.frontY1 - b.topY0 + (b.hasN ? 0 : 1.5) + (b.hasS ? 0 : 1.5),
  );

  // Dark weathered oak front face with diagonal iron braces
  if (!b.hasS) {
    const fh = b.frontY1 - b.topY1;
    ctx.fillStyle = '#6e4120';
    ctx.fillRect(b.x0, b.topY1, w, fh);
    ctx.fillStyle = '#8b552b';
    ctx.fillRect(b.x0, b.topY1 + 1, w, 4.5);
    ctx.fillStyle = '#4e2c14';
    ctx.fillRect(b.x0, b.topY1 + fh - 4, w, 4);
    ctx.fillStyle = '#334155';
    ctx.fillRect(b.x0, b.topY1 + 5, w, 2.5);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(b.x0, b.topY1 + 5.5, w, 1.1);
  }

  // Top dark oak beam
  const th = b.topY1 - b.topY0;
  ctx.fillStyle = '#8b552b';
  ctx.fillRect(b.x0, b.topY0, w, th);
  ctx.fillStyle = '#b4743e';
  ctx.fillRect(b.x0, b.topY0 + (b.hasN ? 0 : 1.5), w, Math.min(4, th));

  if (b.hasN || b.hasS) {
    const vx0 = 15;
    const vw = 18;
    ctx.fillStyle = '#7c4a24';
    ctx.fillRect(vx0, b.topY0, vw, b.frontY1 - b.topY0);
    ctx.fillStyle = '#a46635';
    ctx.fillRect(vx0 + 1.5, b.topY0, 4, b.frontY1 - b.topY0);
    if (!b.hasW) {
      ctx.fillStyle = outline;
      ctx.fillRect(vx0 - 1.5, b.topY0, 1.5, b.frontY1 - b.topY0);
    }
    if (!b.hasE) {
      ctx.fillStyle = outline;
      ctx.fillRect(vx0 + vw, b.topY0, 1.5, b.frontY1 - b.topY0);
    }
  }

  if (!b.hasS) {
    ctx.fillStyle = outline;
    ctx.fillRect(b.x0, b.topY1, w, 1.2);
  }

  // Gleaming cel-shaded silver spikes along the crest
  const drawSpike = (cx: number, baseY: number) => {
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.moveTo(cx - 3.6, baseY + 1);
    ctx.lineTo(cx, baseY - 7.5);
    ctx.lineTo(cx + 3.6, baseY + 1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(cx - 2.2, baseY);
    ctx.lineTo(cx, baseY - 5.8);
    ctx.lineTo(cx, baseY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(cx, baseY);
    ctx.lineTo(cx, baseY - 5.8);
    ctx.lineTo(cx + 2.2, baseY);
    ctx.closePath();
    ctx.fill();
  };

  if (b.hasE || b.hasW || (!b.hasN && !b.hasS)) {
    for (let sx = b.x0 + 5; sx <= b.x1 - 4; sx += 8) {
      drawSpike(sx, b.topY0 + 6);
    }
  }
  if (b.hasN || b.hasS) {
    for (let sy = b.topY0 + 5; sy <= b.frontY1 - 5; sy += 9) {
      drawSpike(24, sy);
    }
  }
}
