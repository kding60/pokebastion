import Phaser from 'phaser';
import type { SimHazard, SimProjectile, SimStructure } from '../../engine/sim';
import { tileCenterX, tileCenterY } from '../../engine/sim/geometry';
import { TILE_SIZE } from '../../types';

const BAR_WIDTH = 34;

class StructureView {
  private readonly sprite: Phaser.GameObjects.Image;
  private readonly hpBarBg: Phaser.GameObjects.Rectangle;
  private readonly hpBarFill: Phaser.GameObjects.Rectangle;

  constructor(
    scene: Phaser.Scene,
    private readonly structure: SimStructure,
  ) {
    this.sprite = scene.add
      .image(0, 0, `tex:${structure.data.kind}`)
      .setDisplaySize(TILE_SIZE, TILE_SIZE);
    this.hpBarBg = scene.add.rectangle(0, 0, 36, 4, 0x0f172a, 0.85).setDepth(7);
    this.hpBarFill = scene.add
      .rectangle(0, 0, BAR_WIDTH, 2, 0x38bdf8, 1)
      .setOrigin(0, 0.5)
      .setDepth(7);
  }

  render(): void {
    const { kind, gx, gy, hp, maxHp, ruined } = this.structure.data;
    const x = tileCenterX(gx);
    const y = tileCenterY(gy);
    const texture = ruined ? 'tex:ruined' : `tex:${kind}`;
    if (this.sprite.texture.key !== texture) {
      this.sprite.setTexture(texture).setDisplaySize(TILE_SIZE, TILE_SIZE);
    }
    this.sprite.setPosition(x, y).setDepth(4 + gy * 0.1);
    this.hpBarBg.setPosition(x, y + 20);
    this.hpBarFill.setPosition(x - 17, y + 20).setVisible(!ruined);
    this.hpBarFill.width = BAR_WIDTH * Phaser.Math.Clamp(hp / maxHp, 0, 1);
  }

  destroy(): void {
    this.sprite.destroy();
    this.hpBarBg.destroy();
    this.hpBarFill.destroy();
  }
}

export class StructureViews {
  private readonly views = new Map<SimStructure, StructureView>();

  constructor(private readonly scene: Phaser.Scene) {}

  render(structures: readonly SimStructure[]): void {
    for (const [structure, view] of this.views) {
      if (structures.includes(structure)) continue;
      view.destroy();
      this.views.delete(structure);
    }
    for (const structure of structures) {
      let view = this.views.get(structure);
      if (!view) {
        view = new StructureView(this.scene, structure);
        this.views.set(structure, view);
      }
      view.render();
    }
  }
}

function drawHazard(g: Phaser.GameObjects.Graphics, hazard: SimHazard): void {
  const cx = tileCenterX(hazard.gx);
  const cy = tileCenterY(hazard.gy);
  const spikes = (): void => {
    g.fillTriangle(cx - 8, cy + 6, cx - 4, cy - 4, cx, cy + 6);
    g.fillTriangle(cx + 1, cy + 6, cx + 5, cy - 4, cx + 9, cy + 6);
  };
  switch (hazard.kind) {
    case 'stealth_rock':
      g.fillStyle(0xb45309, 0.85);
      g.fillTriangle(cx - 9, cy + 7, cx - 4, cy - 8, cx + 1, cy + 7);
      g.fillTriangle(cx + 1, cy + 8, cx + 6, cy - 6, cx + 11, cy + 8);
      g.lineStyle(1, 0xfbbf24, 0.75);
      g.strokeRect(cx - 13, cy - 13, TILE_SIZE - 6, TILE_SIZE - 6);
      break;
    case 'spikes':
      g.fillStyle(0x94a3b8, 0.9);
      spikes();
      g.fillTriangle(cx - 3, cy - 2, cx, cy - 10, cx + 4, cy - 2);
      break;
    case 'toxic_spikes':
      g.fillStyle(0xa855f7, 0.85);
      spikes();
      g.fillCircle(cx, cy - 4, 3);
      break;
    case 'sticky_web':
      g.lineStyle(1.5, 0xe2e8f0, 0.85);
      g.strokeCircle(cx, cy, 10);
      g.lineBetween(cx - 11, cy - 11, cx + 11, cy + 11);
      g.lineBetween(cx + 11, cy - 11, cx - 11, cy + 11);
      break;
  }
}

/** Hazards rarely change, so one graphics object is redrawn when they do. */
export class HazardViews {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private drawn: readonly SimHazard[] = [];

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(2.2);
  }

  render(hazards: readonly SimHazard[]): void {
    const isUnchanged =
      hazards.length === this.drawn.length &&
      hazards.every((h, i) => h === this.drawn[i]);
    if (isUnchanged) return;
    this.drawn = [...hazards];
    this.graphics.clear();
    for (const hazard of hazards) drawHazard(this.graphics, hazard);
  }
}

/** Shots in flight, placed from their simulated travel time. */
export class ProjectileViews {
  private readonly views = new Map<
    SimProjectile,
    Phaser.GameObjects.Sprite | null
  >();

  constructor(private readonly scene: Phaser.Scene) {}

  /** `lagMs` is how far the drawn moment trails the simulated one. */
  render(shots: readonly SimProjectile[], lagMs: number): void {
    for (const [shot, sprite] of this.views) {
      if (shots.includes(shot)) continue;
      sprite?.destroy();
      this.views.delete(shot);
    }
    for (const shot of shots) {
      let sprite = this.views.get(shot);
      if (sprite === undefined) {
        sprite = this.createSprite(shot);
        this.views.set(shot, sprite);
      }
      if (!sprite) continue;
      const t = (shot.elapsedMs - lagMs) / shot.durationMs;
      const progress = Phaser.Math.Clamp(t, 0, 1);
      sprite
        .setVisible(shot.elapsedMs >= 0)
        .setPosition(
          shot.startX + (shot.tx - shot.startX) * progress,
          shot.startY + (shot.ty - shot.startY) * progress,
        );
    }
  }

  private createSprite(shot: SimProjectile): Phaser.GameObjects.Sprite | null {
    const animKey = `anim:vfx:${shot.vfxKey}`;
    if (!this.scene.anims.exists(animKey)) return null;
    return this.scene.add
      .sprite(shot.startX, shot.startY, `vfx:${shot.vfxKey}`)
      .setDepth(8)
      .setOrigin(0.25, 0.5)
      .setScale(0.75)
      .setRotation(shot.rotation)
      .play(animKey);
  }
}
