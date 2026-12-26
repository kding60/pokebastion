import { ENEMY_SPECIES } from '../../../data/pokemon';
import type { GridStructure } from '../../../types';
import {
  isWallbreaker,
  planGroundRoute,
  type GridPoint,
} from '../../pathfinding';
import { getEffectiveStructureMaxHp } from '../../rules';
import { chebyshevDist, coreDistance } from '../geometry';
import type { RunSim } from '../RunSim';
import {
  currentWaveDef,
  getStructureAt,
  getUnitAt,
  isBlockingWall,
  isValidBuildTile,
} from '../state';
import { getBuildCost } from '../structureCommands';
import { BASE_RADIUS, getGroupHp, maxBy, tilesAroundCore } from './shared';

/**
 * Sends every ground enemy through one gate, for measuring what rerouting is
 * worth. The walls are free, so a poor result is not about their price. They
 * only go up for waves they can stop.
 */

/** A row of tiles between water or trees that ground enemies have to cross. */
type Gate = GridPoint[];

const MAX_GATE_WIDTH = 3;
/** A second layer sends enemies on a detour that one is not worth. */
const MAX_LAYERS = 2;
const WALL = 'wood_wall';

const isSame = (a: GridPoint, b: GridPoint): boolean =>
  a.gx === b.gx && a.gy === b.gy;

const crosses = (route: readonly GridPoint[], gate: Gate): boolean =>
  route.some((p) => gate.some((g) => isSame(p, g)));

/** The gate a route goes through last before the Core, with its layers. */
function findGate(
  { state }: RunSim,
  route: readonly GridPoint[],
  layers: number,
): { gate: Gate; walls: GridPoint[] } | undefined {
  const isOpen = (gx: number, gy: number): boolean => {
    const tile = state.tiles[gy]?.[gx];
    return tile !== undefined && tile !== 'water' && tile !== 'tree';
  };
  for (const p of [...route].reverse()) {
    if (coreDistance(p.gx, p.gy) < 2) continue;
    if (coreDistance(p.gx, p.gy) > BASE_RADIUS) return undefined;
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
    ]) {
      const gate: Gate = [p];
      for (const side of [-1, 1]) {
        let gx = p.gx + dx * side;
        let gy = p.gy + dy * side;
        while (isOpen(gx, gy) && gate.length <= MAX_GATE_WIDTH) {
          gate.push({ gx, gy });
          gx += dx * side;
          gy += dy * side;
        }
      }
      if (gate.length > MAX_GATE_WIDTH) continue;
      // Further layers go on the far side, so the team keeps its room.
      const isFarther =
        coreDistance(p.gx + dy, p.gy + dx) > coreDistance(p.gx, p.gy);
      const out = isFarther ? 1 : -1;
      const walls = Array.from({ length: layers }, (_, i) =>
        gate.map(({ gx, gy }) => ({
          gx: gx + dy * out * i,
          gy: gy + dx * out * i,
        })),
      ).flat();
      return { gate, walls };
    }
  }
  return undefined;
}

/**
 * The fewest walls that leave one gate open and have every ground route use it.
 * Undefined when the map or the walls on it do not allow that.
 */
export function planFunnel(sim: RunSim): GridPoint[] | undefined {
  const { state } = sim;
  const standing = state.structures.filter(isBlockingWall).map((s) => s.data);
  const hp = getEffectiveStructureMaxHp(WALL, state.artifacts, state.wave);
  const getRoutes = (
    walls: readonly GridPoint[],
  ): { path: GridPoint[]; isBlocked: boolean }[] => {
    const planned = walls.map((w, i): GridStructure => ({
      ...w,
      uid: `plan_${i}`,
      kind: WALL,
      hp,
      maxHp: hp,
      ruined: false,
    }));
    return state.portals.map(({ cells }) => {
      const start = cells[Math.floor(cells.length / 2)];
      const all = [...standing, ...planned];
      const route = planGroundRoute(start, state.tiles, all, false);
      return {
        path: route?.path ?? [],
        isBlocked: !route || !!route.targetWall,
      };
    });
  };

  /** Closing one gate can send a route to another that has to close as well. */
  const closeOthers = (open: Gate, layers: number): GridPoint[] | undefined => {
    const walls: GridPoint[] = [];
    for (;;) {
      const routes = getRoutes(walls);
      if (routes.some((r) => r.isBlocked)) return undefined;
      const stray = routes.find((r) => !crosses(r.path, open));
      if (!stray) return walls;
      const next = findGate(sim, stray.path, layers)?.walls.filter(
        (w) =>
          !walls.some((other) => isSame(w, other)) &&
          !standing.some((s) => isSame(w, s)),
      );
      if (!next?.length) return undefined;
      walls.push(...next);
    }
  };

  let best: GridPoint[] | undefined;
  const routes = getRoutes([]);
  for (let layers = 1; layers <= MAX_LAYERS; layers++) {
    for (const { path } of routes) {
      const open = findGate(sim, path, layers)?.gate;
      const walls = open && closeOthers(open, layers);
      if (walls && (!best || walls.length < best.length)) best = walls;
    }
  }
  return best;
}

/** Share of a wave's HP that has to walk around walls to make them worth it. */
const WALKING_SHARE = 2 / 3;

/** Whether the next wave mostly walks around walls. */
export function isWalkingWave({ state }: RunSim): boolean {
  let walking = 0;
  let total = 0;
  for (const group of currentWaveDef(state)?.spawns ?? []) {
    const spec = ENEMY_SPECIES[group.speciesId];
    const hp = getGroupHp(group);
    total += hp;
    if (spec.movementType === 'ground' && !isWallbreaker(spec)) walking += hp;
  }
  return walking >= total * WALKING_SHARE;
}

/** Puts up a funnel for each walking wave and takes it down again, both for free. */
export class Funnel {
  /** Its walls, which are not there to brace the team. */
  readonly uids = new Set<string>();

  remove(sim: RunSim): void {
    const { gold } = sim.state;
    for (const uid of this.uids) sim.sellStructure(uid);
    sim.state.gold = gold;
    this.uids.clear();
  }

  build(sim: RunSim): void {
    this.remove(sim);
    if (!isWalkingWave(sim)) return;
    const { state } = sim;
    const { gold } = state;
    const walls = planFunnel(sim) ?? [];
    for (const tile of walls) {
      clearTile(sim, tile, walls);
      state.gold = getBuildCost(sim, WALL);
      if (!sim.placeStructure(WALL, tile.gx, tile.gy)) continue;
      this.uids.add(state.structures[state.structures.length - 1].data.uid);
    }
    state.gold = gold;
  }
}

/** Moves whatever stands there to the closest tile without a planned wall. */
function clearTile(
  sim: RunSim,
  tile: GridPoint,
  walls: readonly GridPoint[],
): void {
  const { state } = sim;
  const unit = getUnitAt(state, tile.gx, tile.gy);
  const structure = getStructureAt(state, tile.gx, tile.gy);
  if (!unit && !structure) return;
  const free = maxBy(
    [...tilesAroundCore()].filter(
      (t) =>
        isValidBuildTile(state, t.gx, t.gy) && !walls.some((w) => isSame(w, t)),
    ),
    (t) => -chebyshevDist(t.gx, t.gy, tile.gx, tile.gy),
  );
  if (!free) return;
  if (unit) sim.moveUnitInPrep(unit.data.uid, free.gx, free.gy);
  else if (structure) sim.moveStructure(structure.data.uid, free.gx, free.gy);
}
