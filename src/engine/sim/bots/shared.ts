import type { BuildTag, RewardOption } from '../../../types';
import { getBranchSpec, isInCircularRange } from '../../rules';
import {
  chebyshevDist,
  coreDistance,
  tileCenterX,
  tileCenterY,
} from '../geometry';
import type { GridPoint } from '../../pathfinding';
import type { RunSim } from '../RunSim';
import { isValidUnitTile } from '../state';
import { getUnitRange } from '../stats';
import type { SimEnemy, SimUnit } from '../types';

/** What the bots share: small helpers and reading the board in combat. */

export interface Bot {
  /** The build it works towards. */
  readonly tag: BuildTag | null;
  draft(sim: RunSim): void;
  prep(sim: RunSim): void;
  /** Called before every combat step. */
  tick(sim: RunSim, dtMs: number): void;
  /** Takes one of the offered rewards and returns it. */
  pickReward(sim: RunSim): RewardOption | undefined;
}

/** How far from the Core bots place units and structures. */
export const BASE_RADIUS = 6;
/** Walls further out than this leave too much ground to close off. */
export const GATE_RADIUS = 4;

export const PLAN_INTERVAL_MS = 250;
export const THREAT_DISTANCE = 5;
/** A moved unit gets this long to walk and shoot before it moves again. */
export const REORDER_MS = 3000;
/** AP kept back on boss waves to answer a curse. */
export const CURSE_AP_RESERVE = 2;
/** AP a Blink team keeps for threats instead of spending it on attacks. */
export const BLINK_AP_RESERVE = 3;

export function pickRandom<T>(
  rng: () => number,
  list: readonly T[],
): T | undefined {
  return list[Math.floor(rng() * list.length)];
}

export function maxBy<T>(
  list: readonly T[],
  score: (item: T) => number,
): T | undefined {
  let best: T | undefined;
  let bestScore = -Infinity;
  for (const item of list) {
    const s = score(item);
    if (s > bestScore) {
      best = item;
      bestScore = s;
    }
  }
  return best;
}

/** Specialized for the tag. */
export function hasBranchFor(unit: SimUnit, tag: BuildTag): boolean {
  const { speciesId, branchId } = unit.data;
  return getBranchSpec(speciesId, branchId)?.tags?.includes(tag) ?? false;
}

export function* tilesAroundCore(): Generator<GridPoint> {
  for (let gy = 8 - BASE_RADIUS; gy <= 9 + BASE_RADIUS; gy++) {
    for (let gx = 13 - BASE_RADIUS; gx <= 14 + BASE_RADIUS; gx++) {
      yield { gx, gy };
    }
  }
}

// --- Combat ------------------------------------------------------------------

export function canFight(unit: SimUnit): boolean {
  return !unit.data.fainted && !unit.cursedByUid && unit.movePath.length === 0;
}

export function hasTarget(sim: RunSim, unit: SimUnit): boolean {
  const { gx, gy } = unit.data;
  const range = getUnitRange(sim, unit);
  return sim.state.enemies.some(
    (e) => e.hp > 0 && isInCircularRange(gx, gy, e.gx, e.gy, range),
  );
}

/** The enemy closest to the Core, once it is near enough to be worth AP. */
export function findLeader(sim: RunSim): SimEnemy | undefined {
  const near = sim.state.enemies.filter(
    (e) => e.hp > 0 && coreDistance(e.gx, e.gy) <= BASE_RADIUS,
  );
  return maxBy(near, (e) => -coreDistance(e.gx, e.gy));
}

/** The enemy closest to the Core that no unit can currently reach. */
export function findUncoveredThreat(sim: RunSim): SimEnemy | undefined {
  const guards = sim.state.units.filter(canFight).map((unit) => ({
    data: unit.data,
    range: getUnitRange(sim, unit),
  }));
  const threats = sim.state.enemies.filter(
    (e) =>
      e.hp > 0 &&
      coreDistance(e.gx, e.gy) <= THREAT_DISTANCE &&
      !guards.some(({ data, range }) =>
        isInCircularRange(data.gx, data.gy, e.gx, e.gy, range),
      ),
  );
  return maxBy(threats, (e) => -coreDistance(e.gx, e.gy));
}

/** Walks to the closest tile from which the unit reaches the enemy. */
export function moveIntoReach(
  sim: RunSim,
  unit: SimUnit,
  enemy: SimEnemy,
): boolean {
  const { uid, speciesId } = unit.data;
  const range = getUnitRange(sim, unit);
  const tiles = [...tilesAroundCore()].filter(
    (t) =>
      isInCircularRange(t.gx, t.gy, enemy.gx, enemy.gy, range) &&
      isValidUnitTile(sim.state, t.gx, t.gy, speciesId),
  );
  const best = maxBy(
    tiles,
    (t) =>
      -Math.hypot(tileCenterX(t.gx) - unit.x, tileCenterY(t.gy) - unit.y) -
      coreDistance(t.gx, t.gy),
  );
  return best !== undefined && sim.orderMove(uid, best.gx, best.gy);
}

/** Any step breaks a curse, so take one that keeps enemies in reach. */
export function escapeCurse(sim: RunSim, unit: SimUnit): void {
  const { gx, gy, uid, speciesId } = unit.data;
  const range = getUnitRange(sim, unit);
  const tiles = [...tilesAroundCore()].filter(
    (t) =>
      chebyshevDist(t.gx, t.gy, gx, gy) <= 2 &&
      isValidUnitTile(sim.state, t.gx, t.gy, speciesId),
  );
  const best = maxBy(
    tiles,
    (t) =>
      sim.state.enemies.filter((e) =>
        isInCircularRange(t.gx, t.gy, e.gx, e.gy, range),
      ).length - chebyshevDist(t.gx, t.gy, gx, gy),
  );
  if (best) sim.orderMove(uid, best.gx, best.gy);
}
