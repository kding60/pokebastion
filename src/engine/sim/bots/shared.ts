import { ENEMY_SPECIES, type WaveSpawnGroup } from '../../../data/pokemon';
import type { BuildTag, RewardOption } from '../../../types';
import { BOSS_HP_MULT, isInCircularRange } from '../../rules';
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

export const THREAT_DISTANCE = 5;
/** A moved unit gets this long to walk and shoot before it moves again. */
export const REORDER_MS = 3000;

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

/** HP of a group before the multipliers its whole wave shares. */
export function getGroupHp({
  speciesId,
  count,
  isBoss,
}: WaveSpawnGroup): number {
  return ENEMY_SPECIES[speciesId].maxHp * count * (isBoss ? BOSS_HP_MULT : 1);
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

/**
 * The enemy closest to the Core that no unit can currently reach. One that is
 * busy with a wall can wait: going out to meet it wastes AP and the wall.
 */
export function findUncoveredThreat(sim: RunSim): SimEnemy | undefined {
  const guards = sim.state.units.filter(canFight).map((unit) => ({
    data: unit.data,
    range: getUnitRange(sim, unit),
  }));
  const threats = sim.state.enemies.filter(
    (e) =>
      e.hp > 0 &&
      !e.targetWallUid &&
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
