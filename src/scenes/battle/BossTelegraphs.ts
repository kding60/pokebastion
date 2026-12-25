import Phaser from 'phaser';
import type { BossState, RunState, SimEnemy } from '../../engine/sim';
import { BOSS_TUNING } from '../../engine/sim/bosses';
import { tileCenterX, tileCenterY } from '../../engine/sim/geometry';
import { findUnit } from '../../engine/sim/state';
import { TILE_SIZE } from '../../types';

const DIG_COLOR = 0xf59e0b;
const EXPOSED_COLOR = 0xfacc15;
const CURSE_COLOR = 0xc026d3;
const BARRIER_COLOR = 0xf472b6;

/**
 * Warnings for boss mechanics, drawn from the boss's current state: what is
 * about to happen, where, and when the boss is open to attack.
 */
export class BossTelegraphs {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly labels: Phaser.GameObjects.Text[] = [];
  private labelCount = 0;
  private isBlank = true;

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(7.5);
  }

  render(state: RunState, timeMs: number): void {
    const bosses = state.enemies.filter((e) => e.boss && e.hp > 0);
    if (bosses.length === 0 && this.isBlank) return;
    this.isBlank = bosses.length === 0;
    this.g.clear();
    this.labelCount = 0;
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.01);
    for (const enemy of bosses) {
      if (enemy.boss) this.renderBoss(state, enemy, enemy.boss, pulse);
    }
    for (let i = this.labelCount; i < this.labels.length; i++) {
      this.labels[i].setVisible(false);
    }
  }

  private renderBoss(
    state: RunState,
    enemy: SimEnemy,
    boss: BossState,
    pulse: number,
  ): void {
    switch (boss.id) {
      case 'onix_tunneler':
        if (boss.stage === 'tunnel' && boss.surface) {
          const { gx, gy } = boss.surface;
          const x = tileCenterX(gx);
          const y = tileCenterY(gy);
          const size = (2 * BOSS_TUNING.onix.wreckRadius + 1) * TILE_SIZE;
          this.g.lineStyle(3, 0x78350f, 0.6);
          this.g.lineBetween(enemy.x, enemy.y, x, y);
          this.g.fillStyle(DIG_COLOR, 0.14 + pulse * 0.16);
          this.g.fillRect(x - size / 2, y - size / 2, size, size);
          this.g.lineStyle(2.5, DIG_COLOR, 0.95);
          this.g.strokeRect(x - size / 2, y - size / 2, size, size);
          this.label(x, y - size / 2 - 9, 'SURFACING HERE', '#fcd34d');
        } else if (boss.stage === 'exposed') {
          this.ring(enemy.x, enemy.y, 28 + pulse * 5, EXPOSED_COLOR, 0.95);
          this.label(enemy.x, enemy.y - 44, 'EXPOSED +50% DMG', '#fde047');
        }
        break;
      case 'gengar_curse': {
        const target = findUnit(state, boss.windupUnitUid);
        if (target) {
          const left = boss.timerMs / BOSS_TUNING.gengar.windupMs;
          this.g.lineStyle(2, CURSE_COLOR, 0.8);
          this.g.lineBetween(enemy.x, enemy.y, target.x, target.y);
          this.ring(target.x, target.y, 18 + left * 26, CURSE_COLOR, 0.95);
          this.label(target.x, target.y - 38, 'CURSE INCOMING', '#f0abfc');
        }
        for (const unit of state.units) {
          if (unit.cursedByUid !== enemy.uid || unit.data.fainted) continue;
          this.g.fillStyle(CURSE_COLOR, 0.2 + pulse * 0.15);
          this.g.fillCircle(unit.x, unit.y, 18);
          this.ring(unit.x, unit.y, 18, CURSE_COLOR, 0.95);
          this.label(unit.x, unit.y - 38, 'CURSED: MOVE IT', '#f0abfc');
        }
        break;
      }
      case 'mewtwo_barrier':
        this.renderMewtwo(enemy, boss, pulse);
        break;
    }
  }

  private renderMewtwo(
    enemy: SimEnemy,
    boss: Extract<BossState, { id: 'mewtwo_barrier' }>,
    pulse: number,
  ): void {
    const { x, y } = enemy;
    if (boss.barrier > 0) {
      this.g.fillStyle(BARRIER_COLOR, 0.16);
      this.g.fillCircle(x, y, 30);
      this.ring(x, y, 30, BARRIER_COLOR, 0.35);
      // The bright arc empties as the barrier wears down.
      const start = -Math.PI / 2;
      const sweep = (boss.barrier / boss.barrierMax) * Math.PI * 2;
      this.g.lineStyle(4, BARRIER_COLOR, 1);
      this.g.beginPath();
      this.g.arc(x, y, 30, start, start + sweep);
      this.g.strokePath();
    }
    if (boss.teleportTo) {
      const px = tileCenterX(boss.teleportTo.gx);
      const py = tileCenterY(boss.teleportTo.gy);
      this.ring(px, py, 20 + pulse * 14, BARRIER_COLOR, 0.95);
      this.ring(px, py, 12, BARRIER_COLOR, 0.95);
      this.label(px, py - 34, 'TELEPORTING HERE', '#f9a8d4');
      this.label(x, y - 46, 'TELEPORTING', '#f9a8d4');
    } else if (boss.staggerMs > 0) {
      this.label(x, y - 46, 'STAGGERED', '#fde047');
    } else if (boss.barrier > 0) {
      this.label(x, y - 46, 'BARRIER', '#f9a8d4');
    }
  }

  private ring(
    x: number,
    y: number,
    radius: number,
    color: number,
    alpha: number,
  ): void {
    this.g.lineStyle(2.5, color, alpha);
    this.g.strokeCircle(x, y, radius);
  }

  private label(x: number, y: number, text: string, color: string): void {
    let label = this.labels[this.labelCount];
    if (!label) {
      label = this.scene.add
        .text(0, 0, '', {
          fontFamily: 'monospace',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#020617',
          strokeThickness: 4,
        })
        .setOrigin(0.5)
        .setDepth(9.5);
      this.labels.push(label);
    }
    this.labelCount += 1;
    if (label.text !== text) label.setText(text).setColor(color);
    label.setPosition(x, Math.max(10, y)).setVisible(true);
  }
}
