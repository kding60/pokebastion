import type Phaser from 'phaser';
import { GRID_COLS, GRID_ROWS, TILE_SIZE } from '../types';

const BOARD_W = GRID_COLS * TILE_SIZE;
const BOARD_H = GRID_ROWS * TILE_SIZE;
const MAX_FIT_ZOOM = 1.65;
/** Below this, tiles are too small to tap; let the player pan instead. */
const MIN_FIT_ZOOM = 0.7;

export interface BoardInsets {
  top: number;
  right: number;
  bottom: number;
}

interface View {
  zoom: number;
  scrollX: number;
  scrollY: number;
}

/**
 * Fits the board into the part of the canvas the HUD leaves free. Resizes fit
 * it again until the player pans or zooms; then the view is theirs.
 */
export class BoardCamera {
  private lastFit: View | null = null;
  private pending: number | null = null;
  private forced = false;

  constructor(
    private readonly game: Phaser.Game,
    private readonly getInsets: () => BoardInsets,
  ) {
    game.scale.on('resize', this.onResize);
  }

  public destroy(): void {
    this.game.scale.off('resize', this.onResize);
    if (this.pending !== null) cancelAnimationFrame(this.pending);
  }

  /** Fits the board again after the layout has settled. */
  public refit(): void {
    this.forced = true;
    this.schedule();
  }

  private readonly onResize = (): void => this.schedule();

  private schedule(): void {
    if (this.pending !== null) return;
    this.pending = requestAnimationFrame(() => {
      this.pending = requestAnimationFrame(() => {
        this.pending = null;
        this.apply();
      });
    });
  }

  private getCamera(): Phaser.Cameras.Scene2D.Camera | undefined {
    return this.game.scene.getScene('BattleScene')?.cameras?.main;
  }

  /**
   * Phaser's RESIZE mode can keep the parent size from before the side panel
   * docked, which leaves the canvas running under the panel.
   */
  private syncCanvasSize(): void {
    const { scale } = this.game;
    scale.getParentBounds();
    const { width, height } = scale.parentSize;
    if (width > 0 && height > 0) {
      if (scale.width !== width || scale.height !== height) scale.refresh();
    }
  }

  private apply(): void {
    this.syncCanvasSize();
    const cam = this.getCamera();
    if (!cam) return;
    const fit = this.lastFit;
    const untouched =
      !fit ||
      (Math.abs(cam.zoom - fit.zoom) < 0.001 &&
        Math.abs(cam.scrollX - fit.scrollX) < 1 &&
        Math.abs(cam.scrollY - fit.scrollY) < 1);
    const shouldFit = this.forced || untouched;
    this.forced = false;
    if (!shouldFit) return;

    const { top, right, bottom } = this.getInsets();
    const freeW = Math.max(1, cam.width - right);
    const freeH = Math.max(1, cam.height - top - bottom);
    const zoom = Math.min(
      MAX_FIT_ZOOM,
      Math.max(MIN_FIT_ZOOM, Math.min(freeW / BOARD_W, freeH / BOARD_H)),
    );
    cam.setZoom(zoom);
    cam.centerOn(
      BOARD_W / 2 + right / 2 / zoom,
      BOARD_H / 2 + (bottom - top) / 2 / zoom,
    );
    cam.preRender();
    this.lastFit = { zoom, scrollX: cam.scrollX, scrollY: cam.scrollY };
  }
}
