import { ENEMY_SPECIES } from '../../../data/pokemon';
import type { BuildTag, MovementType, StructureKind } from '../../../types';
import { findPath, planGroundRoute, type GridPoint } from '../../pathfinding';
import { isInCircularRange } from '../../rules';
import { chebyshevDist, coreDistance, keyOf } from '../geometry';
import type { RunSim } from '../RunSim';
import {
  currentWaveDef,
  getBlockedWallKeys,
  isStanding,
  isValidBuildTile,
  isValidUnitTile,
} from '../state';
import { computeLiveStats, getUnitRange } from '../stats';
import { BASE_RADIUS, GATE_RADIUS, maxBy, tilesAroundCore } from './shared';

/** Where bots put units and structures, from the routes of the next wave. */

/** The end of a route that part of the next wave takes. */
export interface Approach {
  tiles: GridPoint[];
  /** Share of the wave's HP that moves this way. */
  weight: number;
}

/** Tiles in front of a wall count this often: enemies stop there to break it. */
export const WALL_DWELL = 4;

/** Every route of the next wave, by portal and by how the enemies move. */
export function getApproaches(sim: RunSim): Approach[] {
  const { state } = sim;
  const hpByMovement = new Map<MovementType, number>();
  let totalHp = 0;
  for (const { speciesId, count } of currentWaveDef(state)?.spawns ?? []) {
    const { movementType, maxHp } = ENEMY_SPECIES[speciesId];
    const hp = count * maxHp;
    hpByMovement.set(movementType, (hpByMovement.get(movementType) ?? 0) + hp);
    totalHp += hp;
  }
  return state.portals.flatMap(({ cells }) =>
    [...hpByMovement].map(([movement, hp]) => ({
      tiles: getApproach(sim, cells[Math.floor(cells.length / 2)], movement),
      weight: hp / totalHp,
    })),
  );
}

export function getApproach(
  { state }: RunSim,
  start: GridPoint,
  movement: MovementType,
): GridPoint[] {
  const isNear = (p: GridPoint): boolean =>
    coreDistance(p.gx, p.gy) <= BASE_RADIUS;
  if (movement !== 'ground') {
    const route = findPath(start, state.tiles, new Set(), movement);
    return (route ?? []).filter(isNear);
  }
  const structures = state.structures.map((s) => s.data);
  const route = planGroundRoute(start, state.tiles, structures, false);
  if (!route) return [];
  const { path, targetWall } = route;
  if (!targetWall) return path.filter(isNear);
  const stop = path[Math.max(0, path.length - 2)];
  return [...path, ...new Array<GridPoint>(WALL_DWELL).fill(stop)].filter(
    isNear,
  );
}

/**
 * Puts each unit, strongest first, where it reaches the most of the approach
 * with the least firepower on it so far. Melee units stand in the way. A
 * Battery team stays close enough together to share charge.
 */
export function placeTeam(sim: RunSim, tag: BuildTag | null): void {
  const approaches = getApproaches(sim);
  const firepower = approaches.map(() => 0);
  const team = sim.state.units
    .filter((u) => !u.data.fainted)
    .map((unit) => {
      const { atk, range, attackIntervalMs } = computeLiveStats(sim, unit);
      return { unit, range, dps: (atk * 1000) / attackIntervalMs };
    })
    .sort((a, b) => b.dps - a.dps);

  const isNextToWall = ({ gx, gy }: GridPoint): boolean =>
    sim.state.structures.some(
      (s) => isStanding(s) && chebyshevDist(s.data.gx, s.data.gy, gx, gy) <= 1,
    );
  const placed: GridPoint[] = [];
  for (const { unit, range, dps } of team) {
    const covers = (tile: GridPoint, route: readonly GridPoint[]): number =>
      Math.min(
        6,
        route.filter((p) =>
          isInCircularRange(tile.gx, tile.gy, p.gx, p.gy, range),
        ).length,
      );
    const score = (tile: GridPoint): number => {
      let total = 0;
      let nearest = Infinity;
      approaches.forEach(({ tiles, weight }, i) => {
        total += (weight * covers(tile, tiles)) / (20 + firepower[i]);
        for (const p of tiles) {
          nearest = Math.min(
            nearest,
            chebyshevDist(tile.gx, tile.gy, p.gx, p.gy),
          );
        }
      });
      if (tag === 'battery') {
        const near = placed.filter(
          (p) => chebyshevDist(p.gx, p.gy, tile.gx, tile.gy) <= 2,
        ).length;
        total *= 1 + 0.15 * near;
      }
      if (tag === 'fortress' && isNextToWall(tile)) total *= 1.25;
      const isExposed = nearest <= 1;
      return total * (isExposed && range > 2 ? 0.7 : 1);
    };
    const { gx, gy, speciesId, uid } = unit.data;
    const tiles = [...tilesAroundCore()].filter(
      (t) =>
        (t.gx === gx && t.gy === gy) ||
        isValidUnitTile(sim.state, t.gx, t.gy, speciesId),
    );
    const best = maxBy(tiles, score);
    if (!best) continue;
    placed.push(best);
    if (best.gx !== gx || best.gy !== gy) {
      sim.moveUnitInPrep(uid, best.gx, best.gy);
    }
    approaches.forEach(({ tiles: route }, i) => {
      if (covers(best, route) > 0) firepower[i] += dps;
    });
  }
}

/**
 * Where a Fortress team walls up next: the narrowest spot of a route that is
 * still open, until enemies from every portal have to break a wall.
 */
export function findGateTile({ state }: RunSim): GridPoint | null {
  const structures = state.structures.map((s) => s.data);
  const blocked = getBlockedWallKeys(state);
  const isOpen = (gx: number, gy: number): boolean =>
    !blocked.has(keyOf(gx, gy)) &&
    !['water', 'tree', undefined].includes(state.tiles[gy]?.[gx]);
  const gapWidth = (p: GridPoint, dx: number, dy: number): number => {
    let width = 1;
    for (const sign of [1, -1]) {
      for (let i = sign; isOpen(p.gx + i * dx, p.gy + i * dy); i += sign) {
        width += 1;
      }
    }
    return width;
  };
  for (const { cells } of state.portals) {
    const route = planGroundRoute(cells[0], state.tiles, structures, false);
    if (!route || route.targetWall) continue;
    const spots = route.path.filter(
      ({ gx, gy }) =>
        coreDistance(gx, gy) >= 2 &&
        coreDistance(gx, gy) <= GATE_RADIUS &&
        isValidBuildTile(state, gx, gy),
    );
    const gate = maxBy(
      spots,
      (p) => -Math.min(gapWidth(p, 1, 0), gapWidth(p, 0, 1)),
    );
    if (gate) return gate;
  }
  return null;
}

/** Support next to the team; walls and traps on the best-covered approach. */
export function findStructureTile(
  sim: RunSim,
  kind: StructureKind,
): GridPoint | null {
  const { state } = sim;
  const isSupport = kind === 'berry_bush' || kind === 'tempo_shrine';
  const candidates = isSupport
    ? [...tilesAroundCore()]
    : getApproaches(sim)
        .flatMap(({ tiles }) => tiles)
        .filter((p) => coreDistance(p.gx, p.gy) >= 3);
  const reach = state.units.map((unit) => ({
    data: unit.data,
    range: isSupport ? 1 : getUnitRange(sim, unit),
  }));
  return (
    maxBy(
      candidates.filter((p) => isValidBuildTile(state, p.gx, p.gy)),
      (p) =>
        reach.filter(({ data, range }) =>
          isSupport
            ? chebyshevDist(data.gx, data.gy, p.gx, p.gy) <= range
            : isInCircularRange(data.gx, data.gy, p.gx, p.gy, range),
        ).length,
    ) ?? null
  );
}
