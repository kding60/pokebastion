import { ENEMY_SPECIES } from '../../../data/pokemon';
import type { BuildTag, EnemySpecies, StructureKind } from '../../../types';
import { isEnemyInAttackRange } from '../../combat';
import {
  findPath,
  isStructureTarget,
  isWallbreaker,
  planGroundRoute,
  type GridPoint,
} from '../../pathfinding';
import { getBranchSpec, isInCircularRange } from '../../rules';
import { chebyshevDist, coreDistance, keyOf } from '../geometry';
import type { RunSim } from '../RunSim';
import {
  currentWaveDef,
  isBlockingWall,
  isStanding,
  isValidBuildTile,
  isValidUnitTile,
} from '../state';
import { computeLiveStats, getUnitRange } from '../stats';
import type { SimUnit } from '../types';
import { BASE_RADIUS, getGroupHp, maxBy, tilesAroundCore } from './shared';

/** Where bots put units and structures, from the routes of the next wave. */

/** The end of a route that part of the next wave takes. */
export interface Approach {
  tiles: GridPoint[];
  /** Share of the wave's HP that moves this way. */
  weight: number;
}

/** The tile where enemies stop to hit a structure counts this often more. */
export const WALL_DWELL = 4;

/** Enemies that take the same way and stop at the same things. */
type Walker = Pick<
  EnemySpecies,
  'movementType' | 'wallDmgMult' | 'range' | 'holdsRange'
>;

/** Every route of the next wave, by portal and by how the enemies move. */
export function getApproaches(sim: RunSim): Approach[] {
  const { state } = sim;
  const groups = new Map<string, { walker: Walker; hp: number }>();
  let totalHp = 0;
  for (const group of currentWaveDef(state)?.spawns ?? []) {
    const walker = ENEMY_SPECIES[group.speciesId];
    const { movementType, range = 1, holdsRange = false } = walker;
    const key = `${movementType}|${isWallbreaker(walker)}|${range}|${holdsRange}`;
    const hp = getGroupHp(group);
    const known = groups.get(key);
    if (known) known.hp += hp;
    else groups.set(key, { walker, hp });
    totalHp += hp;
  }
  return state.portals.flatMap(({ cells }) =>
    [...groups.values()].map(({ walker, hp }) => ({
      tiles: getApproach(sim, cells[Math.floor(cells.length / 2)], walker),
      weight: hp / totalHp,
    })),
  );
}

/**
 * The way in from a portal, close to the Core. It ends where the enemy stops
 * to break a wall, or to shell the first structure it has in range.
 */
function getApproach(
  { state }: RunSim,
  start: GridPoint,
  walker: Walker,
): GridPoint[] {
  const { movementType, range = 1, holdsRange } = walker;
  const structures = state.structures.map((s) => s.data);
  const route =
    movementType === 'ground'
      ? planGroundRoute(start, state.tiles, structures, isWallbreaker(walker))
      : {
          path: findPath(start, state.tiles, new Set(), movementType) ?? [],
          targetWall: null,
        };
  if (!route) return [];
  let { path } = route;
  let stop = route.targetWall ? path[Math.max(0, path.length - 2)] : null;
  if (holdsRange) {
    const targets = structures.filter(isStructureTarget);
    const end = path.findIndex((p) =>
      targets.some((t) => isEnemyInAttackRange(p.gx, p.gy, t.gx, t.gy, range)),
    );
    if (end >= 0) {
      path = path.slice(0, end + 1);
      stop = path[end];
    }
  }
  const dwell = stop ? new Array<GridPoint>(WALL_DWELL).fill(stop) : [];
  return [...path, ...dwell].filter(
    (p) => coreDistance(p.gx, p.gy) <= BASE_RADIUS,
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

/** Walls next to a Pokémon count up to this many times. */
const MAX_BRACING_WALLS = 3;

/** Specialized for having walls right next to it. */
function needsWalls({ data }: SimUnit): boolean {
  const effects = getBranchSpec(data.speciesId, data.branchId)?.effects ?? [];
  return effects.some(
    (e) => 'mod' in e && 'count' in e && e.count?.per === 'adjacentWalls',
  );
}

/** Units that still gain from another wall next to them. */
function findUnbraced(
  { state }: RunSim,
  ignoredUids: ReadonlySet<string>,
): SimUnit[] {
  const walls = state.structures.filter(
    (s) => isBlockingWall(s) && !ignoredUids.has(s.data.uid),
  );
  return state.units.filter(
    (u) =>
      needsWalls(u) &&
      walls.filter(
        ({ data: w }) => chebyshevDist(w.gx, w.gy, u.data.gx, u.data.gy) <= 1,
      ).length < MAX_BRACING_WALLS,
  );
}

export interface BracingSpot extends GridPoint {
  /** Units that get their next wall here. */
  units: SimUnit[];
}

/** Where a wall stands next to the most Pokémon that fight better beside one. */
export function findBracingSpot(
  sim: RunSim,
  ignoredUids: ReadonlySet<string> = new Set(),
): BracingSpot | undefined {
  const units = findUnbraced(sim, ignoredUids);
  if (units.length === 0) return undefined;
  const onRoute = new Set(
    getApproaches(sim).flatMap(({ tiles }) =>
      tiles.map((t) => keyOf(t.gx, t.gy)),
    ),
  );
  const spots = [...tilesAroundCore()]
    .filter((t) => isValidBuildTile(sim.state, t.gx, t.gy))
    .map((t) => ({
      ...t,
      units: units.filter(
        ({ data }) => chebyshevDist(t.gx, t.gy, data.gx, data.gy) <= 1,
      ),
    }))
    .filter((spot) => spot.units.length > 0);
  // In the enemies' way it would send them round, past the team's cover, so
  // that is the last resort.
  return maxBy(
    spots,
    (s) => s.units.length - (onRoute.has(keyOf(s.gx, s.gy)) ? units.length : 0),
  );
}

/**
 * Moves every wall next to the team, which is free between waves. Those in
 * `keptUids` have another job.
 */
export function braceTeam(
  sim: RunSim,
  keptUids: ReadonlySet<string> = new Set(),
): void {
  const left = new Set(
    sim.state.structures
      .filter((s) => isBlockingWall(s) && !keptUids.has(s.data.uid))
      .map((s) => s.data.uid),
  );
  for (const uid of [...left]) {
    const spot = findBracingSpot(sim, left);
    if (!spot) return;
    sim.moveStructure(uid, spot.gx, spot.gy);
    left.delete(uid);
  }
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
