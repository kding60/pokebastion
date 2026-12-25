import Phaser from 'phaser';
import { ENEMY_SPECIES, STRUCTURE_SPECS } from '../../data/pokemon';
import {
  findNearestBlockingWall,
  findPathToWall,
  findWallbreakerPath,
  type GridPoint,
} from '../../engine/pathfinding';
import type { RunState } from '../../engine/sim';
import { keyOf, tileCenterX, tileCenterY } from '../../engine/sim/geometry';
import {
  currentWaveDef,
  findStructure,
  isValidBuildTile,
} from '../../engine/sim/state';
import { type GridStructure, TILE_SIZE } from '../../types';
import type { BoardSelection } from './selection';

const ROUTE_COLOR = 0xffffff;
const WALLBREAKER_COLOR = 0xf97316;
const OUTLINE_COLOR = 0x0f172a;
const DASH_LENGTH = 8;
const DASH_PERIOD = 14;

interface PreviewRoute {
  points: GridPoint[];
  color: number;
}

interface DashSegment {
  color: number;
  x1: number;
  y1: number;
  ux: number;
  uy: number;
  dist: number;
}

/** Marching dashes along the routes the next wave will walk, shown in PREP. */
export class PathPreview {
  private readonly dashGraphics: Phaser.GameObjects.Graphics;
  private readonly markerGraphics: Phaser.GameObjects.Graphics;
  private segments: DashSegment[] = [];
  private dashOffset = 0;
  private sinceDrawMs = 0;
  /** True while the drawn routes include a wall that is not placed yet. */
  hasHoverWall = false;

  constructor(scene: Phaser.Scene) {
    this.dashGraphics = scene.add.graphics().setDepth(3);
    this.markerGraphics = scene.add.graphics().setDepth(3);
  }

  update(deltaMs: number): void {
    if (this.segments.length === 0) return;
    this.dashOffset = (this.dashOffset + deltaMs * 0.028) % DASH_PERIOD;
    this.sinceDrawMs += deltaMs;
    if (this.sinceDrawMs < 75) return;
    this.sinceDrawMs %= 75;
    this.drawDashes();
  }

  clear(): void {
    this.segments = [];
    this.hasHoverWall = false;
    this.dashGraphics.clear();
    this.markerGraphics.clear();
  }

  refresh(state: RunState, selection: BoardSelection): void {
    this.clear();
    if (state.phase !== 'PREP') return;

    const spawns = currentWaveDef(state)?.spawns ?? [];
    const walkers = spawns
      .map((group) => ENEMY_SPECIES[group.speciesId])
      .filter((spec) => (spec?.movementType ?? 'ground') === 'ground');
    if (spawns.length > 0 && walkers.length === 0) return;

    const structures = this.previewStructures(state, selection);
    const routes: PreviewRoute[] = [];
    const targetWalls: GridPoint[] = [];
    const hasWallbreaker = walkers.some((spec) => spec?.wallDmgMult >= 2);
    for (const start of state.portals.flatMap((p) => p.cells)) {
      collectRoutes(
        state,
        start,
        structures,
        hasWallbreaker,
        routes,
        targetWalls,
      );
    }

    this.addSegments(routes);
    this.drawArrows(routes);
    this.markerGraphics.lineStyle(2.5, 0xef4444, 0.95);
    for (const { gx, gy } of targetWalls) {
      this.markerGraphics.strokeRect(
        gx * TILE_SIZE + 4,
        gy * TILE_SIZE + 4,
        TILE_SIZE - 8,
        TILE_SIZE - 8,
      );
    }
    this.sinceDrawMs = 0;
    this.drawDashes();
  }

  /** The board as it would be if the wall under the cursor were placed. */
  private previewStructures(
    state: RunState,
    selection: BoardSelection,
  ): GridStructure[] {
    const structures = state.structures.map((s) => s.data);
    const hoverWall = getHoverWall(state, selection);
    if (!hoverWall) return structures;
    this.hasHoverWall = true;
    return [
      ...structures.filter((s) => s.uid !== selection.movingStructureUid),
      hoverWall,
    ];
  }

  private addSegments(routes: readonly PreviewRoute[]): void {
    const seen = new Set<string>();
    for (const { points, color } of routes) {
      for (let i = 0; i < points.length - 1; i++) {
        if (!markSeen(seen, points[i], points[i + 1])) continue;
        const x1 = tileCenterX(points[i].gx);
        const y1 = tileCenterY(points[i].gy);
        const dx = tileCenterX(points[i + 1].gx) - x1;
        const dy = tileCenterY(points[i + 1].gy) - y1;
        const dist = Math.hypot(dx, dy);
        if (dist <= 0) continue;
        this.segments.push({
          color,
          x1,
          y1,
          ux: dx / dist,
          uy: dy / dist,
          dist,
        });
      }
    }
  }

  /** A chevron at the portal and every three tiles along each route. */
  private drawArrows(routes: readonly PreviewRoute[]): void {
    const seen = new Set<string>();
    for (const { points, color } of routes) {
      for (let i = 0; i < points.length - 1; i += 3) {
        const from = points[i];
        const to = points[i + 1];
        if (!markSeen(seen, from, to)) continue;
        const mx = (tileCenterX(from.gx) + tileCenterX(to.gx)) / 2;
        const my = (tileCenterY(from.gy) + tileCenterY(to.gy)) / 2;
        const len = Math.hypot(to.gx - from.gx, to.gy - from.gy) || 1;
        const dx = (to.gx - from.gx) / len;
        const dy = (to.gy - from.gy) / len;
        this.drawChevron(mx, my, dx, dy, 4, OUTLINE_COLOR, 0.85);
        this.drawChevron(mx, my, dx, dy, 2, color, 1);
      }
    }
  }

  private drawChevron(
    mx: number,
    my: number,
    dx: number,
    dy: number,
    width: number,
    color: number,
    alpha: number,
  ): void {
    this.markerGraphics.lineStyle(width, color, alpha);
    for (const side of [1, -1]) {
      this.markerGraphics.lineBetween(
        mx - dx * 4 - dy * 4 * side,
        my - dy * 4 + dx * 4 * side,
        mx + dx * 3,
        my + dy * 3,
      );
    }
  }

  private drawDashes(): void {
    this.dashGraphics.clear();
    // A dark outline first keeps the dashes readable on grass and sand.
    this.drawDashPass(5, 0.75, OUTLINE_COLOR);
    this.drawDashPass(2.5, 0.95);
  }

  private drawDashPass(
    width: number,
    alpha: number,
    fixedColor?: number,
  ): void {
    const start = this.dashOffset - DASH_PERIOD;
    for (const seg of this.segments) {
      this.dashGraphics.lineStyle(width, fixedColor ?? seg.color, alpha);
      for (let d = start; d < seg.dist; d += DASH_PERIOD) {
        const from = Math.max(0, d);
        const to = Math.min(d + DASH_LENGTH, seg.dist);
        if (to <= from) continue;
        this.dashGraphics.lineBetween(
          seg.x1 + seg.ux * from,
          seg.y1 + seg.uy * from,
          seg.x1 + seg.ux * to,
          seg.y1 + seg.uy * to,
        );
      }
    }
  }
}

function markSeen(seen: Set<string>, a: GridPoint, b: GridPoint): boolean {
  const key = `${keyOf(a.gx, a.gy)}->${keyOf(b.gx, b.gy)}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

/** The wall that a click on the hovered tile would place or move there. */
export function getHoverWall(
  state: RunState,
  { hoverTile, tool, movingStructureUid }: BoardSelection,
): GridStructure | null {
  if (state.phase !== 'PREP' || !hoverTile) return null;
  const { gx, gy } = hoverTile;
  if (!isValidBuildTile(state, gx, gy)) return null;
  if (tool) {
    if (!STRUCTURE_SPECS[tool].blocksGround) return null;
    const uid = '__preview__';
    return { uid, kind: tool, gx, gy, hp: 100, maxHp: 100, ruined: false };
  }
  const moving = findStructure(state, movingStructureUid)?.data;
  if (!moving || moving.ruined || !STRUCTURE_SPECS[moving.kind].blocksGround) {
    return null;
  }
  return { ...moving, gx, gy };
}

/** Adds the routes from one portal cell, and the wall they end at if blocked. */
function collectRoutes(
  state: RunState,
  start: GridPoint,
  structures: GridStructure[],
  hasWallbreaker: boolean,
  routes: PreviewRoute[],
  targetWalls: GridPoint[],
): void {
  const addWallRoute = (points: GridPoint[], wall: GridPoint): void => {
    if (points.length > 1) routes.push({ points, color: WALLBREAKER_COLOR });
    targetWalls.push(wall);
  };

  const regular = findWallbreakerPath(start, state.tiles, structures, false);
  if (regular?.targetWall) {
    addWallRoute(regular.path, regular.targetWall);
    return;
  }
  if (regular && regular.path.length > 1) {
    routes.push({ points: regular.path, color: ROUTE_COLOR });
    if (!hasWallbreaker) return;
    const breaker = findWallbreakerPath(start, state.tiles, structures, true);
    if (breaker?.targetWall && breaker.path.length > 1) {
      addWallRoute(breaker.path, breaker.targetWall);
    }
    return;
  }
  const wall = findNearestBlockingWall(start, state.tiles, structures);
  if (!wall) return;
  const blocked = new Set(
    structures
      .filter(
        (s) => !s.ruined && s.hp > 0 && STRUCTURE_SPECS[s.kind].blocksGround,
      )
      .map((s) => keyOf(s.gx, s.gy)),
  );
  addWallRoute(findPathToWall(start, wall, state.tiles, blocked), wall);
}
