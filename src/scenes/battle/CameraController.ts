import Phaser from 'phaser';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../../engine/sim/geometry';
import { TILE_SIZE } from '../../types';

const BORDER_PX = 14 * TILE_SIZE;
const WORLD_WITH_BORDER_WIDTH = WORLD_WIDTH + BORDER_PX * 2;
const WORLD_WITH_BORDER_HEIGHT = WORLD_HEIGHT + BORDER_PX * 2;
const START_ZOOM = 1.65;
const MAX_ZOOM = 2.5;
const PAN_PX_PER_SEC = 360;
const DRAG_THRESHOLD_PX = 6;

type PanDirection = 'left' | 'right' | 'up' | 'down';

/** Pan by keys or drag, and zoom towards the pointer. */
export class CameraController {
  private readonly camera: Phaser.Cameras.Scene2D.Camera;
  private readonly panKeys: Partial<
    Record<PanDirection, Phaser.Input.Keyboard.Key[]>
  > = {};
  private dragOrigin: {
    x: number;
    y: number;
    scrollX: number;
    scrollY: number;
  } | null = null;
  private isDragging = false;
  private last = { x: Number.NaN, y: Number.NaN, zoom: Number.NaN };

  constructor(
    private readonly scene: Phaser.Scene,
    /** False while a modal or a text field owns the input. */
    private readonly isInputAllowed: () => boolean,
  ) {
    this.camera = scene.cameras.main;
    this.camera.setBounds(
      -BORDER_PX,
      -BORDER_PX,
      WORLD_WITH_BORDER_WIDTH,
      WORLD_WITH_BORDER_HEIGHT,
    );
    this.camera.setZoom(Math.max(this.minZoom(), START_ZOOM));
    this.camera.centerOn(WORLD_WIDTH / 2, WORLD_HEIGHT / 2);

    const { keyboard } = scene.input;
    if (keyboard) {
      const { W, A, S, D, UP, LEFT, DOWN, RIGHT } =
        Phaser.Input.Keyboard.KeyCodes;
      const keys = (...codes: number[]): Phaser.Input.Keyboard.Key[] =>
        codes.map((code) => keyboard.addKey(code, false));
      this.panKeys = {
        up: keys(W, UP),
        left: keys(A, LEFT),
        down: keys(S, DOWN),
        right: keys(D, RIGHT),
      };
    }
    scene.input.on('wheel', this.handleWheel, this);
  }

  update(deltaMs: number): void {
    if (!this.isInputAllowed()) return;
    const step = (PAN_PX_PER_SEC / this.camera.zoom) * (deltaMs / 1000);
    if (this.isHeld('left')) this.camera.scrollX -= step;
    if (this.isHeld('right')) this.camera.scrollX += step;
    if (this.isHeld('up')) this.camera.scrollY -= step;
    if (this.isHeld('down')) this.camera.scrollY += step;
  }

  handleResize(): void {
    const minZoom = this.minZoom();
    if (this.camera.zoom < minZoom) this.camera.setZoom(minZoom);
  }

  /** Whether the view moved since the last call. */
  consumeMoved(): boolean {
    const { scrollX: x, scrollY: y, zoom } = this.camera;
    const { last } = this;
    if (last.x === x && last.y === y && last.zoom === zoom) return false;
    this.last = { x, y, zoom };
    return true;
  }

  beginDrag(pointer: Phaser.Input.Pointer): void {
    this.isDragging = false;
    this.dragOrigin =
      this.isInputAllowed() && !hasModifier(pointer)
        ? {
            x: pointer.x,
            y: pointer.y,
            scrollX: this.camera.scrollX,
            scrollY: this.camera.scrollY,
          }
        : null;
  }

  /** Returns true while the pointer is dragging the view. */
  drag(pointer: Phaser.Input.Pointer): boolean {
    const origin = this.dragOrigin;
    if (
      !origin ||
      !pointer.isDown ||
      pointer.rightButtonDown() ||
      hasModifier(pointer) ||
      !this.isInputAllowed()
    ) {
      return false;
    }
    const dx = pointer.x - origin.x;
    const dy = pointer.y - origin.y;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) this.isDragging = true;
    if (!this.isDragging) return false;
    this.camera.scrollX = origin.scrollX - dx / this.camera.zoom;
    this.camera.scrollY = origin.scrollY - dy / this.camera.zoom;
    return true;
  }

  /** Ends the gesture. Returns true if it was a drag rather than a click. */
  endDrag(): boolean {
    const wasDragging = this.isDragging;
    this.isDragging = false;
    this.dragOrigin = null;
    return wasDragging;
  }

  private isHeld(direction: PanDirection): boolean {
    return (this.panKeys[direction] ?? []).some(
      (key) => key.isDown && !key.ctrlKey && !key.metaKey,
    );
  }

  private minZoom(): number {
    const { width, height } = this.scene.scale;
    return Math.max(
      width / WORLD_WITH_BORDER_WIDTH,
      height / WORLD_WITH_BORDER_HEIGHT,
      0.95,
    );
  }

  private handleWheel(
    pointer: Phaser.Input.Pointer,
    _objects: unknown,
    _deltaX: number,
    deltaY: number,
  ): void {
    if (!this.isInputAllowed()) return;
    const cam = this.camera;
    const oldZoom = cam.zoom;
    const zoom = Phaser.Math.Clamp(
      oldZoom - deltaY * 0.001,
      this.minZoom(),
      MAX_ZOOM,
    );
    if (zoom === oldZoom) return;
    cam.setZoom(zoom);
    // Keep the point under the pointer in place.
    const shift = 1 / oldZoom - 1 / zoom;
    cam.scrollX += (pointer.x - cam.x - cam.width * cam.originX) * shift;
    cam.scrollY += (pointer.y - cam.y - cam.height * cam.originY) * shift;
  }
}

function hasModifier(pointer: Phaser.Input.Pointer): boolean {
  const event = pointer.event as MouseEvent | undefined;
  return Boolean(event?.ctrlKey || event?.metaKey);
}
