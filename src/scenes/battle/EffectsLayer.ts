import Phaser from 'phaser';

const MAX_FLOATING_TEXTS = 28;
const MAX_TRANSIENT_VFX = 60;

/** Short-lived visuals that never affect play: impacts, numbers and shakes. */
export class EffectsLayer {
  private transientVfx: Phaser.GameObjects.Sprite[] = [];
  private floatingTexts: Phaser.GameObjects.Text[] = [];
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

  floatText(x: number, y: number, text: string, color: string): void {
    while (this.floatingTexts.length >= MAX_FLOATING_TEXTS) {
      const oldest = this.floatingTexts.shift();
      if (oldest) this.destroyText(oldest);
    }
    const label = this.scene.add
      .text(x, y, text, {
        fontFamily: 'monospace',
        fontSize: '13px',
        fontStyle: 'bold',
        color,
        stroke: '#020617',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(9);
    this.floatingTexts.push(label);
    this.scene.tweens.add({
      targets: label,
      y: y - 22,
      alpha: 0,
      duration: 650,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.floatingTexts = this.floatingTexts.filter((t) => t !== label);
        label.destroy();
      },
    });
  }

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
    this.transientVfx = [];
    this.floatingTexts = [];
  }

  private destroyText(label: Phaser.GameObjects.Text): void {
    this.scene.tweens.killTweensOf(label);
    label.destroy();
  }
}
