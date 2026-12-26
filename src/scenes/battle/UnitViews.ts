import Phaser from 'phaser';
import type { EffectLedger } from '../../engine/effects';
import type { SimUnit } from '../../engine/sim';
import { tileCenterX, tileCenterY } from '../../engine/sim/geometry';
import { TILE_SIZE } from '../../types';
import { is25dTheme } from '../artTheme';
import { ensureSpeciesSpritesLoaded } from '../assetLoading';
import { interpolate, playPmdAttack, playPmdLoop } from './spriteAnims';

const BAR_WIDTH = 34;
const FAINTED_TINT = 0x64748b;
const SPECIALIZED_SCALE = 1.12;
const EMPOWER_COLOR = 0xfde047;
const SHIELD_COLOR = 0x7dd3fc;
const MAX_EMPOWER_PIPS = 4;

class UnitView {
  readonly sprite: Phaser.GameObjects.Sprite;
  private readonly shadow?: Phaser.GameObjects.Ellipse;
  private readonly hpBarBg: Phaser.GameObjects.Rectangle;
  private readonly hpBarFill: Phaser.GameObjects.Rectangle;
  private readonly ultBarFill: Phaser.GameObjects.Rectangle;
  private readonly shieldBar: Phaser.GameObjects.Rectangle;
  /** Gold ring and one diamond per empowered attack left. */
  private readonly empowerRing: Phaser.GameObjects.Ellipse;
  private readonly empowerPips: Phaser.GameObjects.Rectangle[];
  private speciesId = '';
  private isFainted = false;
  private isAttacking = false;
  private fromX: number;
  private fromY: number;

  constructor(
    private readonly scene: Phaser.Scene,
    readonly unit: SimUnit,
  ) {
    const { x, y } = unit;
    this.fromX = x;
    this.fromY = y;
    // Hidden until its sheet is there; `changeSpecies` loads and shows it.
    if (is25dTheme()) {
      this.shadow = scene.add
        .ellipse(x, y + 10, 24, 10, 0x0a1322, 0.32)
        .setDepth(3.8)
        .setVisible(false);
    }
    this.sprite = scene.add.sprite(x, y, '__DEFAULT').setVisible(false);
    this.hpBarBg = scene.add
      .rectangle(x, y - 22, 36, 6, 0x0f172a, 0.85)
      .setDepth(7);
    this.hpBarFill = scene.add
      .rectangle(x, y, BAR_WIDTH, 3, 0x4ade80, 1)
      .setOrigin(0, 0.5)
      .setDepth(7);
    this.ultBarFill = scene.add
      .rectangle(x, y, 0, 2, 0xbc8cff, 1)
      .setOrigin(0, 0.5)
      .setDepth(7);
    this.shieldBar = scene.add
      .rectangle(x, y, 0, 2, SHIELD_COLOR, 1)
      .setOrigin(0, 0.5)
      .setDepth(7);
    this.empowerRing = scene.add
      .ellipse(x, y, 30, 14, EMPOWER_COLOR, 0.25)
      .setStrokeStyle(2, EMPOWER_COLOR, 0.9)
      .setDepth(3.9)
      .setVisible(false);
    this.empowerPips = Array.from({ length: MAX_EMPOWER_PIPS }, () =>
      scene.add
        .rectangle(x, y, 5, 5, EMPOWER_COLOR, 1)
        .setStrokeStyle(1, 0x020617, 1)
        .setAngle(45)
        .setDepth(7)
        .setVisible(false),
    );
  }

  beginStep(): void {
    this.fromX = this.unit.x;
    this.fromY = this.unit.y;
  }

  attack(): void {
    const { data } = this.unit;
    this.isAttacking = playPmdAttack(
      this.sprite,
      data.speciesId,
      data.facingDir,
      () => {
        this.isAttacking = false;
      },
    );
  }

  render(alpha: number, empoweredHits: number): void {
    const { data, movePath } = this.unit;
    if (this.speciesId !== data.speciesId) this.changeSpecies();
    if (this.isFainted !== data.fainted) this.setFainted(data.fainted);

    const x = interpolate(this.fromX, this.unit.x, alpha);
    const y = interpolate(this.fromY, this.unit.y, alpha);
    const depthRow = movePath.length > 0 ? y / TILE_SIZE : data.gy;
    this.sprite
      .setPosition(x, y)
      .setScale(data.branchId ? SPECIALIZED_SCALE : 1)
      .setDepth(4 + depthRow * 0.1 + 0.04);
    this.shadow
      ?.setPosition(x, y + 10)
      .setVisible(this.sprite.visible)
      .setAlpha(data.fainted ? 0.15 : 0.32);

    const isWalking = movePath.length > 0;
    if (!data.fainted && (isWalking || !this.isAttacking)) {
      this.isAttacking = false;
      playPmdLoop(
        this.sprite,
        data.speciesId,
        isWalking ? 'Walk' : 'Idle',
        data.facingDir,
      );
    }

    const hpRatio = Phaser.Math.Clamp(data.hp / data.maxHp, 0, 1);
    this.hpBarBg.setPosition(x, y - 22);
    this.hpBarFill
      .setPosition(x - 17, y - 23)
      .setFillStyle(
        hpRatio > 0.5 ? 0x4ade80 : hpRatio > 0.25 ? 0xfacc15 : 0xef4444,
      );
    this.hpBarFill.width = BAR_WIDTH * hpRatio;
    this.ultBarFill.setPosition(x - 17, y - 20);
    this.ultBarFill.width =
      BAR_WIDTH * Phaser.Math.Clamp(data.ult / data.ultMax, 0, 1);

    const { shield } = this.unit;
    this.shieldBar.setPosition(x - 17, y - 26);
    this.shieldBar.width =
      BAR_WIDTH * Phaser.Math.Clamp(shield.hp / data.maxHp, 0, 1);
    this.empowerRing.setPosition(x, y + 9).setVisible(empoweredHits > 0);
    this.empowerPips.forEach((pip, i) => {
      pip.setPosition(x + 23, y - 20 + i * 8).setVisible(i < empoweredHits);
    });
  }

  destroy(): void {
    this.sprite.destroy();
    this.shadow?.destroy();
    this.hpBarBg.destroy();
    this.hpBarFill.destroy();
    this.ultBarFill.destroy();
    this.shieldBar.destroy();
    this.empowerRing.destroy();
    for (const pip of this.empowerPips) pip.destroy();
  }

  private changeSpecies(): void {
    const { speciesId } = this.unit.data;
    this.speciesId = speciesId;
    this.isAttacking = false;
    ensureSpeciesSpritesLoaded(this.scene, speciesId, () => {
      if (this.sprite.active && this.speciesId === speciesId) {
        this.sprite.setTexture(`pmd:${speciesId}:Idle`).setVisible(true);
      }
    });
  }

  private setFainted(isFainted: boolean): void {
    this.isFainted = isFainted;
    this.isAttacking = false;
    if (isFainted) {
      this.sprite.setAlpha(0.35).setTint(FAINTED_TINT);
      this.sprite.anims.stop();
    } else {
      this.sprite.setAlpha(1).clearTint();
    }
  }
}

/** Keeps one sprite with bars per squad member on the board. */
export class UnitViews {
  private readonly views = new Map<SimUnit, UnitView>();

  constructor(private readonly scene: Phaser.Scene) {}

  /** Remembers positions so rendering can blend across the coming step. */
  beginStep(): void {
    for (const view of this.views.values()) view.beginStep();
  }

  render(
    units: readonly SimUnit[],
    alpha: number,
    { empower }: Pick<EffectLedger, 'empower'>,
  ): void {
    for (const [unit, view] of this.views) {
      if (units.includes(unit)) continue;
      view.destroy();
      this.views.delete(unit);
    }
    for (const unit of units) {
      let view = this.views.get(unit);
      if (!view) {
        view = new UnitView(this.scene, unit);
        this.views.set(unit, view);
      }
      const { uid, fainted } = unit.data;
      view.render(alpha, fainted ? 0 : (empower[uid]?.hits ?? 0));
    }
  }

  attack(unitUid: string): void {
    for (const view of this.views.values()) {
      if (view.unit.data.uid === unitUid) view.attack();
    }
  }

  /** Where the unit is drawn right now, for effects that follow it. */
  getPosition(unit: SimUnit): { x: number; y: number } {
    return (
      this.views.get(unit)?.sprite ?? {
        x: tileCenterX(unit.data.gx),
        y: tileCenterY(unit.data.gy),
      }
    );
  }
}
