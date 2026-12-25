import Phaser from 'phaser';
import { ENEMY_SPECIES } from '../../data/pokemon';
import type { SimEnemy } from '../../engine/sim';
import { TILE_SIZE } from '../../types';
import { ensureSpeciesSpritesLoaded } from '../BootScene';
import { interpolate, playPmdAttack, playPmdLoop } from './spriteAnims';

const HIT_FLASH_MS = 90;
const NO_TINT = 0xffffff;
const HIT_TINT = 0xffaaaa;
const STUN_TINT = 0xfef08a;
const BURN_TINT = 0xfb923c;
const POISON_TINT = 0xc084fc;
const SLOW_TINT = 0x38bdf8;

class EnemyView {
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly hpBarBg: Phaser.GameObjects.Rectangle;
  private readonly hpBarFill: Phaser.GameObjects.Rectangle;
  private readonly spriteId: string;
  private readonly baseTint: number;
  private readonly isFlying: boolean;
  private readonly fillWidth: number;
  private readonly barOffsetY: number;
  private isAttacking = false;
  private flashMs = 0;
  private tint = NO_TINT;
  private fromX: number;
  private fromY: number;

  constructor(
    scene: Phaser.Scene,
    readonly enemy: SimEnemy,
  ) {
    const { x, y, isBoss, speciesId } = enemy;
    const spec = ENEMY_SPECIES[speciesId];
    this.fromX = x;
    this.fromY = y;
    this.spriteId = spec.spriteId ?? speciesId;
    this.baseTint = spec.spriteTint ?? NO_TINT;
    this.isFlying = spec.movementType === 'fly';
    this.fillWidth = isBoss ? 50 : 30;
    this.barOffsetY = isBoss ? 26 : 20;
    this.sprite = scene.add
      .sprite(x, y, `pmd:${this.spriteId}:Walk`)
      .setScale((spec.spriteScale ?? 1) * (isBoss ? 1.45 : 1))
      .setDepth(6.2);
    this.hpBarBg = scene.add
      .rectangle(x, y, this.fillWidth + 2, isBoss ? 6 : 4, 0x0f172a, 0.9)
      .setDepth(7);
    this.hpBarFill = scene.add
      .rectangle(
        x,
        y,
        this.fillWidth,
        isBoss ? 4 : 2,
        isBoss ? 0xf59e0b : 0xf43f5e,
        1,
      )
      .setOrigin(0, 0.5)
      .setDepth(7);
    ensureSpeciesSpritesLoaded(scene, this.spriteId);
  }

  beginStep(): void {
    this.fromX = this.enemy.x;
    this.fromY = this.enemy.y;
  }

  attack(): void {
    this.isAttacking = playPmdAttack(
      this.sprite,
      this.spriteId,
      this.enemy.facingDir,
      () => {
        this.isAttacking = false;
      },
    );
  }

  flash(): void {
    this.flashMs = HIT_FLASH_MS;
  }

  render(alpha: number, simDeltaMs: number): void {
    const { enemy, sprite } = this;
    this.flashMs = Math.max(0, this.flashMs - simDeltaMs);
    const x = interpolate(this.fromX, enemy.x, alpha);
    const y = interpolate(this.fromY, enemy.y, alpha);
    sprite.setPosition(x, y);
    if (!this.isFlying) sprite.setDepth(4 + (y / TILE_SIZE) * 0.1 + 0.04);
    if (!this.isAttacking) {
      playPmdLoop(sprite, this.spriteId, 'Walk', enemy.facingDir);
    }
    this.renderTint();
    sprite.setAlpha(
      enemy.boss?.id === 'onix_tunneler' && enemy.boss.stage === 'tunnel'
        ? 0.3
        : 1,
    );

    const barY = y - this.barOffsetY;
    this.hpBarBg.setPosition(x, barY);
    this.hpBarFill.setPosition(x - this.fillWidth / 2, barY);
    this.hpBarFill.width =
      this.fillWidth * Phaser.Math.Clamp(enemy.hp / enemy.maxHp, 0, 1);
  }

  destroy(): void {
    this.sprite.destroy();
    this.hpBarBg.destroy();
    this.hpBarFill.destroy();
  }

  private renderTint(): void {
    const { enemy } = this;
    const tint =
      this.flashMs > 0
        ? HIT_TINT
        : enemy.stunTimerMs > 0
          ? STUN_TINT
          : enemy.burn.timerMs > 0
            ? BURN_TINT
            : enemy.poison.timerMs > 0
              ? POISON_TINT
              : enemy.slowTimerMs > 0
                ? SLOW_TINT
                : this.baseTint;
    if (tint === this.tint) return;
    this.tint = tint;
    if (tint === NO_TINT) this.sprite.clearTint();
    else this.sprite.setTint(tint);
  }
}

/** Keeps one sprite with an HP bar per living enemy. */
export class EnemyViews {
  private readonly views = new Map<SimEnemy, EnemyView>();

  constructor(private readonly scene: Phaser.Scene) {}

  beginStep(): void {
    for (const view of this.views.values()) view.beginStep();
  }

  render(
    enemies: readonly SimEnemy[],
    alpha: number,
    simDeltaMs: number,
  ): void {
    for (const [enemy, view] of this.views) {
      if (enemies.includes(enemy)) continue;
      view.destroy();
      this.views.delete(enemy);
    }
    for (const enemy of enemies) {
      let view = this.views.get(enemy);
      if (!view) {
        view = new EnemyView(this.scene, enemy);
        this.views.set(enemy, view);
      }
      view.render(alpha, simDeltaMs);
    }
  }

  attack(enemyUid: string): void {
    this.find(enemyUid)?.attack();
  }

  flash(enemyUid: string): void {
    this.find(enemyUid)?.flash();
  }

  private find(enemyUid: string): EnemyView | undefined {
    for (const view of this.views.values()) {
      if (view.enemy.uid === enemyUid) return view;
    }
    return undefined;
  }
}
