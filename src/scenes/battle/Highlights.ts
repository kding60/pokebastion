import Phaser from 'phaser';
import { POKEMON_SPECIES } from '../../data/pokemon';
import { getSpeciesKit } from '../../engine/kits';
import {
  findSniperTargetAt,
  getUnitRange,
  isHealUltSpecies,
  type RunSim,
  type SimUnit,
} from '../../engine/sim';
import {
  BARREL_RADIUS,
  LIGHTNING_ROD_RANGE,
  MOVE_AP_COST,
  ULT_RADIUS,
} from '../../engine/sim/constants';
import {
  tileCenterX,
  tileCenterY,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../../engine/sim/geometry';
import {
  findStructure,
  findUnit,
  isValidBuildTile,
  isValidUnitTile,
} from '../../engine/sim/state';
import {
  GRID_COLS,
  GRID_ROWS,
  type StructureKind,
  TILE_SIZE,
} from '../../types';
import type { BoardSelection } from './selection';

const VALID_COLOR = 0x4ade80;
const INVALID_COLOR = 0xef4444;
const MOVE_COLOR = 0x22d3ee;
const PICK_COLOR = 0xfbbf24;

/** Tile outlines, ranges, reticles and build ghosts for the current selection. */
export class Highlights {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly ghost: Phaser.GameObjects.Image;
  private readonly apBadge: Phaser.GameObjects.Text;
  private readonly casterRing: Phaser.GameObjects.Arc;

  constructor(
    scene: Phaser.Scene,
    private readonly getUnitPosition: (unit: SimUnit) => {
      x: number;
      y: number;
    },
  ) {
    this.g = scene.add.graphics().setDepth(2);
    this.ghost = scene.add
      .image(0, 0, 'tex:wood_wall')
      .setDisplaySize(TILE_SIZE, TILE_SIZE)
      .setDepth(4)
      .setAlpha(0.55)
      .setVisible(false);
    this.casterRing = scene.add
      .circle(0, 0, TILE_SIZE * 0.56, PICK_COLOR, 0.1)
      .setStrokeStyle(2.5, PICK_COLOR, 0.95)
      .setDepth(6)
      .setVisible(false);
    this.apBadge = scene.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#22d3ee',
        backgroundColor: '#020617cc',
        padding: { left: 5, right: 5, top: 2, bottom: 2 },
      })
      .setDepth(10)
      .setVisible(false);
  }

  /** Pulses a ring around the unit whose ult is being aimed. */
  updateCasterRing(caster: SimUnit | undefined, timeMs: number): void {
    if (!caster || caster.data.fainted) {
      this.casterRing.setVisible(false);
      return;
    }
    const pulse = 0.5 + 0.5 * Math.sin(timeMs * 0.008);
    const { x, y } = this.getUnitPosition(caster);
    this.casterRing
      .setPosition(x, y)
      .setScale(0.92 + pulse * 0.18)
      .setAlpha(0.6 + pulse * 0.4)
      .setVisible(true);
  }

  refresh(sim: RunSim, selection: BoardSelection): void {
    const { state } = sim;
    this.g.clear();
    this.ghost.setVisible(false);
    this.apBadge.setVisible(false);

    const picked = findStructure(state, selection.structureUid);
    if (picked) this.outlineTile(picked.data, PICK_COLOR, 0.95);
    const moving = findStructure(state, selection.movingStructureUid);
    if (moving) this.fillTile(moving.data, PICK_COLOR, 0.25);

    const unit = findUnit(state, selection.unitUid);
    if (unit && !unit.data.fainted) this.drawUnitMoves(sim, selection, unit);

    const hovered = findUnit(state, selection.hoveredUnitUid);
    if (hovered && hovered !== unit && !selection.aimingUltUnitUid) {
      const { gx, gy } = hovered.data;
      this.drawRange(gx, gy, getUnitRange(sim, hovered), 0.8, 1.8);
    }

    const buildKind = selection.tool ?? moving?.data.kind ?? null;
    if (state.phase === 'PREP' && buildKind) {
      this.drawBuildTiles(sim, selection, buildKind);
    }
    if (selection.aimingUltUnitUid) this.drawUltAim(sim, selection);
  }

  // --- Moving units ----------------------------------------------------------

  private drawUnitMoves(
    sim: RunSim,
    selection: BoardSelection,
    unit: SimUnit,
  ): void {
    const { state } = sim;
    const { gx: ux, gy: uy, speciesId } = unit.data;
    this.outlineTile(unit.data, MOVE_COLOR, 1);
    forEachTile((gx, gy) => {
      if (gx === ux && gy === uy) return;
      if (isValidUnitTile(state, gx, gy, speciesId)) {
        this.fillTile({ gx, gy }, MOVE_COLOR, 0.12);
      } else {
        this.crossTile(gx, gy);
      }
    });
    const range = getUnitRange(sim, unit);
    this.drawRange(ux, uy, range, 0.95, 2.2);

    const hover = selection.hoverTile;
    if (!hover || selection.tool || selection.aimingUltUnitUid) return;
    const { gx, gy } = hover;
    if (
      (gx === ux && gy === uy) ||
      !isValidUnitTile(state, gx, gy, speciesId)
    ) {
      return;
    }
    const isFree = state.phase === 'PREP';
    const canAfford = isFree || state.ap >= MOVE_AP_COST;
    this.g.lineStyle(2, canAfford ? 0x67e8f9 : INVALID_COLOR, 0.9);
    this.g.strokeRect(
      gx * TILE_SIZE + 3,
      gy * TILE_SIZE + 3,
      TILE_SIZE - 6,
      TILE_SIZE - 6,
    );
    this.drawRange(gx, gy, range, canAfford ? 0.65 : 0.35, 1.6);
    this.apBadge
      .setText(`${isFree ? 0 : MOVE_AP_COST} AP`)
      .setColor(!canAfford ? '#fca5a5' : isFree ? '#67e8f9' : '#22d3ee')
      .setPosition(
        Phaser.Math.Clamp((gx + 1) * TILE_SIZE - 4, 4, WORLD_WIDTH - 42),
        Phaser.Math.Clamp(gy * TILE_SIZE - 6, 4, WORLD_HEIGHT - 22),
      )
      .setVisible(true);
  }

  // --- Building --------------------------------------------------------------

  private drawBuildTiles(
    sim: RunSim,
    { hoverTile }: BoardSelection,
    kind: StructureKind,
  ): void {
    const { state } = sim;
    forEachTile((gx, gy) => {
      if (!isValidBuildTile(state, gx, gy)) this.crossTile(gx, gy);
    });
    if (!hoverTile) return;
    const { gx, gy } = hoverTile;
    const canPlace = isValidBuildTile(state, gx, gy);
    this.outlineTile(hoverTile, canPlace ? VALID_COLOR : INVALID_COLOR, 0.9);
    this.ghost
      .setTexture(`tex:${kind}`)
      .setDisplaySize(TILE_SIZE, TILE_SIZE)
      .setPosition(tileCenterX(gx), tileCenterY(gy))
      .setTint(canPlace ? 0xffffff : 0xf87171)
      .setVisible(true);
    this.drawStructureReach(kind, gx, gy);
  }

  private drawStructureReach(
    kind: StructureKind,
    gx: number,
    gy: number,
  ): void {
    switch (kind) {
      case 'berry_bush':
        this.zone(gx, gy, 1, 0x4ade80, 0.14, 0.6);
        break;
      case 'tempo_shrine':
        this.zone(gx, gy, 1, 0xa855f7, 0.14, 0.6);
        break;
      case 'flame_brazier':
        this.zone(gx, gy, 1, 0xef4444, 0.14, 0.6);
        break;
      case 'honey_trap':
        this.zone(gx, gy, 0, 0xf59e0b, 0.18, 0.75);
        break;
      case 'lightning_rod':
        this.disc(gx, gy, LIGHTNING_ROD_RANGE, 0x22d3ee, 0.12, 0.72, 1.8);
        break;
      case 'barrel':
        this.disc(gx, gy, BARREL_RADIUS, 0xf97316, 0.16, 0.78, 1.8);
        break;
      default:
        break;
    }
  }

  // --- Aiming ----------------------------------------------------------------

  private drawUltAim(sim: RunSim, selection: BoardSelection): void {
    const { state } = sim;
    const hover = selection.hoverTile;
    const caster = findUnit(state, selection.aimingUltUnitUid);
    if (!hover || !caster) return;
    const { speciesId } = caster.data;
    if (!POKEMON_SPECIES[speciesId]) return;
    const kit = getSpeciesKit(speciesId);
    const radius = kit.ultRadius ?? ULT_RADIUS;
    const isInBlast = (gx: number, gy: number): boolean =>
      Math.hypot(gx - hover.gx, gy - hover.gy) <= radius;

    if (isHealUltSpecies(speciesId)) {
      this.disc(hover.gx, hover.gy, radius, VALID_COLOR, 0.2, 0.9, 2);
      for (const ally of state.units) {
        if (ally.data.fainted || !isInBlast(ally.data.gx, ally.data.gy))
          continue;
        const { x, y } = this.getUnitPosition(ally);
        this.reticle(x, y, VALID_COLOR);
      }
    } else if (kit.ultMode === 'sniper') {
      this.disc(hover.gx, hover.gy, radius, 0xf43f5e, 0.2, 0.9, 2);
      const target = findSniperTargetAt(sim, hover.gx, hover.gy, radius);
      if (target) this.reticle(target.x, target.y, 0xf43f5e);
    } else {
      this.disc(hover.gx, hover.gy, radius, PICK_COLOR, 0.2, 0.9, 2);
      for (const enemy of state.enemies) {
        if (enemy.hp > 0 && isInBlast(enemy.gx, enemy.gy)) {
          this.reticle(enemy.x, enemy.y, 0xfde047);
        }
      }
    }
  }

  private reticle(cx: number, cy: number, color: number): void {
    const r = 18;
    const arm = 6;
    this.g.lineStyle(2, color, 0.95);
    this.g.strokeCircle(cx, cy, r);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        const px = cx + sx * (r + 3);
        const py = cy + sy * (r + 3);
        this.g.lineBetween(px, py, px - sx * arm, py);
        this.g.lineBetween(px, py, px, py - sy * arm);
      }
    }
  }

  // --- Shapes ----------------------------------------------------------------

  private outlineTile(
    { gx, gy }: { gx: number; gy: number },
    color: number,
    alpha: number,
  ): void {
    this.g.lineStyle(2, color, alpha);
    this.g.strokeRect(
      gx * TILE_SIZE + 2,
      gy * TILE_SIZE + 2,
      TILE_SIZE - 4,
      TILE_SIZE - 4,
    );
  }

  private fillTile(
    { gx, gy }: { gx: number; gy: number },
    color: number,
    alpha: number,
  ): void {
    this.g.fillStyle(color, alpha);
    this.g.fillRect(
      gx * TILE_SIZE + 2,
      gy * TILE_SIZE + 2,
      TILE_SIZE - 4,
      TILE_SIZE - 4,
    );
  }

  /** Greys out a tile that cannot be used, with a light cross. */
  private crossTile(gx: number, gy: number): void {
    this.fillTile({ gx, gy }, 0x0f172a, 0.36);
    const pad = 7;
    const left = gx * TILE_SIZE + pad;
    const right = (gx + 1) * TILE_SIZE - pad;
    const top = gy * TILE_SIZE + pad;
    const bottom = (gy + 1) * TILE_SIZE - pad;
    this.g.lineStyle(1.4, 0x94a3b8, 0.35);
    this.g.lineBetween(left, top, right, bottom);
    this.g.lineBetween(right, top, left, bottom);
  }

  /** Square of tiles reaching `reach` tiles out from the centre one. */
  private zone(
    gx: number,
    gy: number,
    reach: number,
    color: number,
    fillAlpha: number,
    lineAlpha: number,
  ): void {
    const x = (gx - reach) * TILE_SIZE;
    const y = (gy - reach) * TILE_SIZE;
    const size = (2 * reach + 1) * TILE_SIZE;
    this.g.fillStyle(color, fillAlpha);
    this.g.fillRect(x, y, size, size);
    this.g.lineStyle(1.5, color, lineAlpha);
    this.g.strokeRect(x + 1, y + 1, size - 2, size - 2);
  }

  private disc(
    gx: number,
    gy: number,
    radiusTiles: number,
    color: number,
    fillAlpha: number,
    lineAlpha: number,
    lineWidth: number,
  ): void {
    const cx = tileCenterX(gx);
    const cy = tileCenterY(gy);
    this.g.fillStyle(color, fillAlpha);
    this.g.fillCircle(cx, cy, radiusTiles * TILE_SIZE);
    this.g.lineStyle(lineWidth, color, lineAlpha);
    this.g.strokeCircle(cx, cy, radiusTiles * TILE_SIZE);
  }

  /** Dashed circle around the tiles an attacker standing here can reach. */
  private drawRange(
    gx: number,
    gy: number,
    range: number,
    alpha: number,
    lineWidth: number,
  ): void {
    const radius = (range + 0.5) * TILE_SIZE - 1;
    if (radius <= 0) return;
    const dashes = Math.max(8, Math.round((2 * Math.PI * radius) / 13));
    const step = (2 * Math.PI) / dashes;
    for (let i = 0; i < dashes; i++) {
      this.g.lineStyle(lineWidth, i % 2 === 1 ? 0xffffff : 0xfb7185, alpha);
      this.g.beginPath();
      this.g.arc(
        tileCenterX(gx),
        tileCenterY(gy),
        radius,
        i * step,
        i * step + (step * 8) / 13,
      );
      this.g.strokePath();
    }
  }
}

function forEachTile(visit: (gx: number, gy: number) => void): void {
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) visit(gx, gy);
  }
}
