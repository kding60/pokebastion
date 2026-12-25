import { GRID_COLS, GRID_ROWS, TILE_SIZE } from '../../types';
import { CORE_CELLS, type GridPoint } from '../pathfinding';

export const WORLD_WIDTH = GRID_COLS * TILE_SIZE;
export const WORLD_HEIGHT = GRID_ROWS * TILE_SIZE;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function tileCenterX(gx: number): number {
  return gx * TILE_SIZE + TILE_SIZE / 2;
}

export function tileCenterY(gy: number): number {
  return gy * TILE_SIZE + TILE_SIZE / 2;
}

export function worldToGrid(x: number, y: number): GridPoint {
  return {
    gx: clamp(Math.floor(x / TILE_SIZE), 0, GRID_COLS - 1),
    gy: clamp(Math.floor(y / TILE_SIZE), 0, GRID_ROWS - 1),
  };
}

export function keyOf(gx: number, gy: number): string {
  return `${gx},${gy}`;
}

export function manhattanDist(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function chebyshevDist(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

/** Chebyshev distance in tiles from a tile to the nearest Core cell. */
export function coreDistance(gx: number, gy: number): number {
  let best = Infinity;
  for (const c of CORE_CELLS) {
    best = Math.min(best, chebyshevDist(gx, gy, c.gx, c.gy));
  }
  return best;
}

/**
 * Maps vector `(dx, dy)` in screen coordinates (+x East, +y South) to PMD 8-direction row:
 * 0=S, 1=SE, 2=E, 3=NE, 4=N, 5=NW, 6=W, 7=SW.
 */
export function vectorToPmdDir(dx: number, dy: number, fallback = 0): number {
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return fallback;
  const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return (((2 - octant) % 8) + 8) % 8;
}
