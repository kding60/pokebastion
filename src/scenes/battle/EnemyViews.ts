import Phaser from 'phaser';
import { ENEMY_SPECIES } from '../../data/pokemon';
import type { SimEnemy } from '../../engine/sim';
import {
  getStacks,
  isDisabled,
  STATUS_KINDS,
  STATUS_SPECS,
  type StatusState,
} from '../../engine/status';
import { TILE_SIZE } from '../../types';
import { GLOSSARY, type GlossaryId } from '../../ui/glossary';
import { is25dTheme } from '../artTheme';
import { ensureSpeciesSpritesLoaded } from '../assetLoading';
import { interpolate, playPmdAttack, playPmdLoop } from './spriteAnims';

const HIT_FLASH_MS = 90;
const NO_TINT = 0xffffff;
const HIT_TINT = 0xffaaaa;
const STUN_TINT = 0xfef08a;
const STEAM_TINT = 0x94a3b8;
const SLOW_TINT = 0x38bdf8;

const PIP_WIDTH = 5;
const PIP_HEIGHT = 7;
const PIP_GAP = 2;

const statusColor = (id: GlossaryId): number =>
  Phaser.Display.Color.HexStringToColor(GLOSSARY[id].color).color;

/** What the sprite is coloured by; the pips show everything else. */
function getStatusTint(statuses: StatusState, isBoss: boolean): number | null {
  if (statuses.frozenMs > 0) return statusColor('frozen');
  if (isDisabled(statuses, isBoss)) return STUN_TINT;
  if (statuses.steamMs > 0) return STEAM_TINT;
  for (const kind of STATUS_KINDS) {
    if (getStacks(statuses, kind) > 0) return statusColor(kind);
  }
  return statuses.slowMs > 0 ? SLOW_TINT : null;
}

class EnemyView {
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly shadow?: Phaser.GameObjects.Ellipse;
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
  private readonly pips: Phaser.GameObjects.Graphics;
  private pipKey = 0;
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
    if (is25dTheme()) {
      const sw = isBoss ? 38 : 22;
      const sh = isBoss ? 14 : 9;
      this.shadow = scene.add
        .ellipse(x, y + 10, sw, sh, 0x0a1322, this.isFlying ? 0.22 : 0.32)
        .setDepth(3.75);
    }
    this.sprite = scene.add
      .sprite(x, y, '__DEFAULT')
      .setVisible(false)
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
    this.pips = scene.add
      .graphics()
      .setDepth(7)
      .setScale(isBoss ? 1.4 : 1);
    // Hidden until its sheet is there, which it nearly always is by now.
    ensureSpeciesSpritesLoaded(scene, this.spriteId, () => {
      if (!this.sprite.active) return;
      this.sprite.setTexture(`pmd:${this.spriteId}:Walk`).setVisible(true);
    });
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
    const isTunneled =
      enemy.boss?.id === 'onix_tunneler' && enemy.boss.stage === 'tunnel';
    this.shadow
      ?.setPosition(x, y + (this.isFlying ? 18 : 10))
      .setVisible(!isTunneled);
    if (!this.isAttacking) {
      playPmdLoop(sprite, this.spriteId, 'Walk', enemy.facingDir);
    }
    this.renderTint();
    sprite.setAlpha(isTunneled ? 0.3 : 1);

    const barY = y - this.barOffsetY;
    this.hpBarBg.setPosition(x, barY);
    this.hpBarFill.setPosition(x - this.fillWidth / 2, barY);
    this.hpBarFill.width =
      this.fillWidth * Phaser.Math.Clamp(enemy.hp / enemy.maxHp, 0, 1);
    this.renderPips();
    this.pips.setPosition(x, barY - (enemy.isBoss ? 15 : 11));
  }

  destroy(): void {
    this.sprite.destroy();
    this.shadow?.destroy();
    this.hpBarBg.destroy();
    this.hpBarFill.destroy();
    this.pips.destroy();
  }

  /** One small gauge per status, filled up to its share of the stack limit. */
  private renderPips(): void {
    const { statuses } = this.enemy;
    let key = statuses.frozenMs > 0 ? 1 : 0;
    for (const kind of STATUS_KINDS) {
      key = key * 16 + Math.min(15, getStacks(statuses, kind));
    }
    if (key === this.pipKey) return;
    this.pipKey = key;
    this.pips.clear();

    const active = STATUS_KINDS.filter((kind) => getStacks(statuses, kind) > 0);
    const count = active.length + (statuses.frozenMs > 0 ? 1 : 0);
    let x = -(count * (PIP_WIDTH + PIP_GAP) - PIP_GAP) / 2;
    const draw = (id: GlossaryId, share: number): void => {
      const height = Math.max(2, Math.round(PIP_HEIGHT * Math.min(1, share)));
      this.pips
        .fillStyle(0x020617, 0.9)
        .fillRect(x - 1, -1, PIP_WIDTH + 2, PIP_HEIGHT + 2)
        .fillStyle(statusColor(id), 1)
        .fillRect(x, PIP_HEIGHT - height, PIP_WIDTH, height);
      x += PIP_WIDTH + PIP_GAP;
    };
    if (statuses.frozenMs > 0) draw('frozen', 1);
    for (const kind of active) {
      draw(kind, getStacks(statuses, kind) / STATUS_SPECS[kind].maxStacks);
    }
  }

  private renderTint(): void {
    const { enemy } = this;
    const tint =
      this.flashMs > 0
        ? HIT_TINT
        : (getStatusTint(enemy.statuses, enemy.isBoss) ?? this.baseTint);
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
