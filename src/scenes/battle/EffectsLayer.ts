import Phaser from 'phaser';

const MAX_FLOATING_TEXTS = 28;
const MAX_TRANSIENT_VFX = 60;
const MAX_SHAPES = 48;
const FLOAT_MS = 650;
const FLOAT_RISE = 22;
/** Damage to the same target within this time adds up in one number. */
const MERGE_WINDOW_MS = 380;
/** The same callout is not repeated this close and this soon. */
const CALLOUT_QUIET_MS = 700;
const CALLOUT_QUIET_PX = 80;
/** Numbers of targets standing together are stacked up to this many rows. */
const MAX_NUMBER_ROWS = 4;
const NUMBER_ROW_PX = 13;

export interface NumberStyle {
  color: string;
  prefix?: string;
  suffix?: string;
  fontSize?: number;
}

interface RunningNumber {
  label: Phaser.GameObjects.Text;
  total: number;
  startedAtMs: number;
  /** Where it was asked for, and how many rows above it went. */
  x: number;
  y: number;
  row: number;
}

/** Short-lived visuals that never affect play: impacts, numbers and shakes. */
export class EffectsLayer {
  private transientVfx: Phaser.GameObjects.Sprite[] = [];
  private floatingTexts: Phaser.GameObjects.Text[] = [];
  private shapes: Phaser.GameObjects.Shape[] = [];
  private readonly running = new Map<string, RunningNumber>();
  private callouts: Array<{ text: string; x: number; y: number; at: number }> =
    [];
  shakeEnabled = true;

  constructor(private readonly scene: Phaser.Scene) {}

  playVfx(
    vfxKey: string,
    x: number,
    y: number,
    scale = 0.9,
    rotation = 0,
  ): void {
    const animKey = `anim:vfx:${vfxKey}`;
    if (!this.scene.anims.exists(animKey)) return;
    while (this.transientVfx.length >= MAX_TRANSIENT_VFX) {
      this.transientVfx.shift()?.destroy();
    }
    const fx = this.scene.add
      .sprite(x, y, `vfx:${vfxKey}`)
      .setDepth(8)
      .setScale(scale)
      .setRotation(rotation);
    this.transientVfx.push(fx);
    fx.play({ key: animKey, repeat: 0 });
    fx.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      this.transientVfx = this.transientVfx.filter((v) => v !== fx);
      fx.destroy();
    });
  }

  // --- Text --------------------------------------------------------------------

  floatText(
    x: number,
    y: number,
    text: string,
    color: string,
    fontSize = 13,
    durationMs = FLOAT_MS,
  ): Phaser.GameObjects.Text {
    while (this.floatingTexts.length >= MAX_FLOATING_TEXTS) {
      const oldest = this.floatingTexts.shift();
      if (oldest) this.destroyText(oldest);
    }
    const label = this.scene.add
      .text(x, y, text, {
        fontFamily: 'monospace',
        fontSize: `${fontSize}px`,
        fontStyle: 'bold',
        color,
        stroke: '#020617',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(9);
    this.floatingTexts.push(label);
    this.riseAndFade(label, y, durationMs);
    return label;
  }

  /**
   * A number that keeps counting while hits with the same `key` follow each
   * other, so a crowd under fire shows one total each instead of a pile.
   */
  floatNumber(
    key: string,
    x: number,
    y: number,
    amount: number,
    { color, prefix = '', suffix = '', fontSize = 13 }: NumberStyle,
  ): void {
    const now = this.scene.time.now;
    const current = this.running.get(key);
    if (current?.label.active && now - current.startedAtMs < MERGE_WINDOW_MS) {
      current.total += amount;
      current.x = x;
      current.y = y;
      const top = y - current.row * NUMBER_ROW_PX;
      current.label
        .setText(`${prefix}${Math.round(current.total)}${suffix}`)
        .setColor(color)
        .setPosition(x, top);
      this.scene.tweens.killTweensOf(current.label);
      this.riseAndFade(current.label.setAlpha(1), top, FLOAT_MS);
      return;
    }
    const text = `${prefix}${Math.round(amount)}${suffix}`;
    const row = this.findFreeRow(x, y, now);
    const label = this.floatText(
      x,
      y - row * NUMBER_ROW_PX,
      text,
      color,
      fontSize,
    );
    this.running.set(key, {
      label,
      total: amount,
      startedAtMs: now,
      x,
      y,
      row,
    });
  }

  /** The lowest row above a spot that no fresh number nearby is using. */
  private findFreeRow(x: number, y: number, now: number): number {
    const taken = new Set<number>();
    for (const n of this.running.values()) {
      const isFresh = now - n.startedAtMs < MERGE_WINDOW_MS;
      if (isFresh && Math.abs(n.x - x) < 26 && Math.abs(n.y - y) < 12) {
        taken.add(n.row);
      }
    }
    for (let row = 0; row < MAX_NUMBER_ROWS; row++) {
      if (!taken.has(row)) return row;
    }
    return 0;
  }

  /** A bigger word for something worth learning, like a reaction. */
  callout(x: number, y: number, text: string, color: string): void {
    const now = this.scene.time.now;
    this.callouts = this.callouts.filter((c) => now - c.at < CALLOUT_QUIET_MS);
    const isRepeat = this.callouts.some(
      (c) => c.text === text && Math.hypot(c.x - x, c.y - y) < CALLOUT_QUIET_PX,
    );
    if (isRepeat) return;
    // Step aside for a different callout already in the same spot.
    const lift = this.callouts.filter(
      (c) => Math.abs(c.x - x) < 60 && Math.abs(c.y - y) < 24,
    ).length;
    this.callouts.push({ text, x, y, at: now });
    this.floatText(x, y - lift * 18, text, color, 16, 950);
  }

  private riseAndFade(
    label: Phaser.GameObjects.Text,
    y: number,
    duration: number,
  ): void {
    this.scene.tweens.add({
      targets: label,
      y: y - FLOAT_RISE,
      alpha: { from: 1, to: 0, ease: 'Cubic.easeIn' },
      duration,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.floatingTexts = this.floatingTexts.filter((t) => t !== label);
        for (const [key, { label: other }] of this.running) {
          if (other === label) this.running.delete(key);
        }
        label.destroy();
      },
    });
  }

  // --- Shapes ------------------------------------------------------------------

  /** A jagged bolt from one point to another. */
  arc(x1: number, y1: number, x2: number, y2: number): void {
    const length = Math.hypot(x2 - x1, y2 - y1) || 1;
    const nx = -(y2 - y1) / length;
    const ny = (x2 - x1) / length;
    const segments = Math.max(3, Math.round(length / 14));
    const points: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const isEnd = i === 0 || i === segments;
      const offset = isEnd ? 0 : (i % 2 ? 1 : -1) * Phaser.Math.Between(3, 8);
      points.push(x1 + (x2 - x1) * t + nx * offset);
      points.push(y1 + (y2 - y1) * t + ny * offset);
    }
    for (const [width, color] of [
      [6, 0x38bdf8],
      [2.5, 0xfef9c3],
    ]) {
      const bolt = this.scene.add
        .polygon(0, 0, points)
        .setOrigin(0)
        .setClosePath(false)
        .setStrokeStyle(width, color, width > 3 ? 0.55 : 1);
      bolt.isFilled = false;
      this.fadeShape(bolt, 340);
    }
  }

  /** A ring that opens up to `radius`. */
  ring(
    x: number,
    y: number,
    radius: number,
    color: number,
    durationMs = 420,
  ): void {
    const ring = this.scene.add
      .circle(x, y, radius, color, 0.22)
      .setStrokeStyle(4, color, 0.95)
      .setScale(0.25);
    this.fadeShape(ring, durationMs, { scale: 1 });
  }

  /** Soft puffs that hang around for a moment. */
  cloud(x: number, y: number, radius: number): void {
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const dx = Math.cos(angle) * radius * 0.55;
      const dy = Math.sin(angle) * radius * 0.4;
      const puff = this.scene.add
        .circle(x + dx, y + dy, radius * 0.5, 0xf1f5f9, 0.5)
        .setScale(0.5);
      this.fadeShape(puff, 1300, { scale: 1.15, y: y + dy - 14 });
    }
  }

  /** Splinters of ice flying apart. */
  shards(x: number, y: number): void {
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + 0.2;
      const shard = this.scene.add
        .triangle(x, y, 0, 12, 4, 0, 8, 12, i % 2 ? 0xe0f7ff : 0x7dd3fc, 1)
        .setRotation(angle + Math.PI / 2);
      this.fadeShape(shard, 520, {
        x: x + Math.cos(angle) * 38,
        y: y + Math.sin(angle) * 38,
      });
    }
  }

  private fadeShape(
    shape: Phaser.GameObjects.Shape,
    duration: number,
    to: Record<string, number> = {},
  ): void {
    while (this.shapes.length >= MAX_SHAPES) {
      const oldest = this.shapes.shift();
      if (oldest) this.destroyShape(oldest);
    }
    shape.setDepth(8.5);
    this.shapes.push(shape);
    this.scene.tweens.add({
      targets: shape,
      ...to,
      alpha: { from: 1, to: 0, ease: 'Cubic.easeIn' },
      duration,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.shapes = this.shapes.filter((s) => s !== shape);
        shape.destroy();
      },
    });
  }

  // -----------------------------------------------------------------------------

  shake(durationMs: number, intensity: number): void {
    if (!this.shakeEnabled) return;
    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (!prefersReducedMotion) {
      this.scene.cameras.main.shake(durationMs, intensity);
    }
  }

  clear(): void {
    for (const fx of this.transientVfx) fx.destroy();
    for (const label of this.floatingTexts) this.destroyText(label);
    for (const shape of this.shapes) this.destroyShape(shape);
    this.transientVfx = [];
    this.floatingTexts = [];
    this.shapes = [];
    this.callouts = [];
    this.running.clear();
  }

  private destroyText(label: Phaser.GameObjects.Text): void {
    this.scene.tweens.killTweensOf(label);
    label.destroy();
  }

  private destroyShape(shape: Phaser.GameObjects.Shape): void {
    this.scene.tweens.killTweensOf(shape);
    shape.destroy();
  }
}
