import Phaser from 'phaser';
import { STRUCTURE_SPECS } from '../data/pokemon';
import { BOARD_ART_PATH } from './boardArt';

/**
 * Loads only what the first picture of the board needs. `BattleScene` fetches
 * sprites, effects and sound while the player is in the menus.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  preload(): void {
    const cx = this.cameras.main.centerX;
    const cy = this.cameras.main.centerY;
    const loadingText = this.add
      .text(cx, cy, 'Loading PokéBastion Assets...', {
        fontFamily: 'monospace',
        fontSize: '18px',
        color: '#e2e8f0',
      })
      .setOrigin(0.5);

    const onResize = (gameSize: Phaser.Structs.Size): void => {
      if (loadingText.active) {
        loadingText.setPosition(gameSize.width / 2, gameSize.height / 2);
      }
    };
    this.scale.on('resize', onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off('resize', onResize);
    });

    for (const ground of ['grass', 'dirt', 'water', 'stone']) {
      this.load.image(`ground:${ground}`, `${BOARD_ART_PATH}/${ground}.png`);
    }
    for (const name of [
      'core',
      'tree_oak',
      'tree_pine',
      ...Object.keys(STRUCTURE_SPECS),
    ]) {
      this.load.image(`tex:${name}`, `${BOARD_ART_PATH}/${name}.png`);
    }
    this.load.json('vfx-manifest', 'assets/vfx/manifest.json');
    this.load.json('poke-manifest', 'assets/pokemon/manifest.json');
  }

  create(): void {
    this.generateProceduralTextures();
    this.scene.start('BattleScene');
  }

  private generateProceduralTextures(): void {
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    this.drawRuinedTexture(g);

    g.destroy();
  }

  private drawRuinedTexture(g: Phaser.GameObjects.Graphics): void {
    g.clear();
    // Scorched / cracked dark rubble overlay
    g.fillStyle(0x0f172a, 0.45);
    g.fillRoundedRect(4, 6, 40, 38, 4);

    // Rubble chunks
    g.fillStyle(0x475569, 0.95);
    g.fillRect(8, 30, 10, 8);
    g.fillRect(21, 33, 12, 7);
    g.fillRect(32, 27, 8, 9);
    g.fillRect(14, 22, 9, 7);

    // Jagged fracture lines
    g.lineStyle(2, 0x020617, 0.95);
    g.beginPath();
    g.moveTo(10, 10);
    g.lineTo(22, 20);
    g.lineTo(18, 32);
    g.lineTo(28, 40);
    g.moveTo(22, 20);
    g.lineTo(36, 15);
    g.moveTo(30, 25);
    g.lineTo(40, 34);
    g.strokePath();

    // Subtle ash highlights
    g.lineStyle(1, 0x94a3b8, 0.65);
    g.strokeRect(9, 30, 9, 7);
    g.strokeRect(22, 33, 10, 6);

    g.generateTexture('tex:ruined', 48, 48);
  }
}
