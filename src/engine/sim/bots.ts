import { getEvolutionTargets } from '../../data/evolutions';
import {
  HELD_ITEMS,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../../data/pokemon';
import type { RewardOption, StructureKind } from '../../types';
import { findPath, type GridPoint } from '../pathfinding';
import {
  canDraftSpecies,
  getBranchCost,
  getHealCost,
  getReviveCost,
  isInCircularRange,
  MAX_ACTIVE_UNITS,
  MAX_HELD_ITEMS,
  RARE_CANDY_COST,
} from '../rules';
import { getUnlockedIds } from '../save';
import {
  chebyshevDist,
  coreDistance,
  tileCenterX,
  tileCenterY,
} from './geometry';
import type { RunSim } from './RunSim';
import { getBlockedWallKeys, isValidBuildTile, isValidUnitTile } from './state';
import { computeLiveStats } from './stats';
import { getBuildCost } from './structureCommands';
import type { SimEnemy, SimUnit } from './types';

/**
 * Players for balance testing. They only read state and call the same commands
 * the game's UI calls, and roll with an RNG of their own so that their choices
 * do not disturb the run's.
 *
 * - `passive` drafts a team and never does anything again except take rewards.
 * - `static` places its team sensibly and spends its gold, but never acts in
 *   combat.
 * - `tactician` is `static` plus AP: it moves units onto threats nobody covers
 *   and out of Gengar's curse.
 *
 * Purchases and rewards are deliberately somewhat random, so that every option
 * is tried often enough to be compared.
 */
export type BotKind = 'passive' | 'static' | 'tactician';

export const BOT_KINDS: readonly BotKind[] = ['passive', 'static', 'tactician'];

export interface Bot {
  prep(sim: RunSim): void;
  /** Called before every combat step. */
  tick(sim: RunSim, dtMs: number): void;
  /** Takes one of the offered rewards and returns it. */
  pickReward(sim: RunSim): RewardOption | undefined;
}

/** How far from the Core bots place units and structures. */
const BASE_RADIUS = 6;
const HEAL_BELOW_RATIO = 0.7;
const MAX_STRUCTURES = 12;

const PLAN_INTERVAL_MS = 250;
const THREAT_DISTANCE = 5;
/** A moved unit gets this long to walk and shoot before it moves again. */
const REORDER_MS = 3000;
/** AP kept back on boss waves to answer a curse. */
const CURSE_AP_RESERVE = 2;

function pickRandom<T>(rng: () => number, list: readonly T[]): T | undefined {
  return list[Math.floor(rng() * list.length)];
}

function maxBy<T>(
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

/** Drafts a random legal team that spends the whole budget when it can. */
export function draftTeam(sim: RunSim, rng: () => number): void {
  sim.clearDraft();
  const pool = getUnlockedIds(sim.save);
  for (;;) {
    const id = pickRandom(
      rng,
      pool.filter((p) => canDraftSpecies(sim.state.draftIds, p)),
    );
    if (!id || !sim.toggleDraft(id)) return;
  }
}

export function createBot(kind: BotKind, rng: () => number): Bot {
  if (kind === 'passive') {
    return {
      prep: () => undefined,
      tick: () => undefined,
      pickReward: (sim) => {
        const choice = pickRandom(rng, sim.state.rewardChoices);
        if (choice) sim.pickReward(choice.id);
        return choice;
      },
    };
  }
  const prep = createPrepPlan(rng);
  const tick = kind === 'tactician' ? createTactics() : () => undefined;
  return { prep, tick, pickReward: (sim) => pickGoodReward(sim, rng) };
}

// --- Rewards -----------------------------------------------------------------

function scoreReward(sim: RunSim, reward: RewardOption): number {
  const hasRoom = sim.state.units.length < MAX_ACTIVE_UNITS;
  switch (reward.kind) {
    case 'recruit':
      return hasRoom ? 3 : 0;
    case 'evolve':
      return 2.5;
    case 'artifact':
      return 2;
    case 'upgrade':
      return 1.75;
    default:
      return 1.5;
  }
}

function pickGoodReward(
  sim: RunSim,
  rng: () => number,
): RewardOption | undefined {
  const choice = maxBy(
    sim.state.rewardChoices,
    (r) => scoreReward(sim, r) + rng() * 2,
  );
  if (choice) sim.pickReward(choice.id);
  return choice;
}

// --- PREP --------------------------------------------------------------------

interface Goal {
  cost: number;
  buy: () => boolean;
}

/** Recovers the team, sets it up, then saves for one random goal at a time. */
function createPrepPlan(rng: () => number): (sim: RunSim) => void {
  return (sim) => {
    for (const { data } of sim.state.units) {
      if (!data.autoUlt) sim.toggleAutoUlt(data.uid);
    }
    for (const id of [...sim.state.reserveIds]) sim.deployReserve(id);
    recoverTeam(sim);
    equipBag(sim, rng);
    for (let i = 0; i < 40; i++) {
      const goal = chooseGoal(sim, rng);
      if (!goal || sim.state.gold < goal.cost || !goal.buy()) break;
    }
    equipBag(sim, rng);
    placeTeam(sim);
  };
}

function recoverTeam(sim: RunSim): void {
  const { state } = sim;
  const byStrength = [...state.units].sort(
    (a, b) => computeLiveStats(sim, b).atk - computeLiveStats(sim, a).atk,
  );
  for (const { data } of byStrength) {
    if (data.fainted && state.gold >= getReviveCost(state.wave)) {
      sim.reviveUnit(data.uid);
    }
  }
  for (const { data } of byStrength) {
    if (
      !data.fainted &&
      data.hp < data.maxHp * HEAL_BELOW_RATIO &&
      state.gold >= getHealCost(state.wave)
    ) {
      sim.healUnit(data.uid);
    }
  }
  if (state.gold > 40) sim.repairAllStructures();
}

function equipBag(sim: RunSim, rng: () => number): void {
  for (const itemId of [...sim.state.heldItemInventory]) {
    const holder = pickRandom(
      rng,
      sim.state.units.filter(
        ({ data }) =>
          data.heldItems.length < MAX_HELD_ITEMS &&
          !data.heldItems.includes(itemId),
      ),
    );
    if (holder) sim.equipItem(holder.data.uid, itemId);
  }
}

function chooseGoal(sim: RunSim, rng: () => number): Goal | undefined {
  const makers = [specializeGoal, evolveGoal, itemGoal, structureGoal];
  const goals = makers.flatMap((make) => make(sim, rng) ?? []);
  return pickRandom(rng, goals);
}

function specializeGoal(sim: RunSim, rng: () => number): Goal | null {
  const unit = pickRandom(
    rng,
    sim.state.units.filter((u) => !u.data.branchId),
  );
  if (!unit) return null;
  const { uid, speciesId } = unit.data;
  const { branches } = POKEMON_SPECIES[speciesId];
  const index = Math.floor(rng() * branches.length);
  return {
    cost: getBranchCost(speciesId, index),
    buy: () => sim.specializeUnit(uid, branches[index].id),
  };
}

function evolveGoal(sim: RunSim, rng: () => number): Goal | null {
  const unit = pickRandom(
    rng,
    sim.state.units.filter(
      (u) => getEvolutionTargets(u.data.speciesId).length > 0,
    ),
  );
  if (!unit) return null;
  const { uid, speciesId } = unit.data;
  const target = pickRandom(rng, getEvolutionTargets(speciesId));
  if (!target) return null;
  return {
    cost: RARE_CANDY_COST,
    buy: () => sim.buyRareCandy(uid, target),
  };
}

function itemGoal(sim: RunSim, rng: () => number): Goal | null {
  const { shopOfferItemIds, shopPurchasedItemIds, units } = sim.state;
  const hasSlot = units.some((u) => u.data.heldItems.length < MAX_HELD_ITEMS);
  const itemId = pickRandom(
    rng,
    shopOfferItemIds.filter((id) => !shopPurchasedItemIds.has(id)),
  );
  if (!hasSlot || !itemId) return null;
  return {
    cost: HELD_ITEMS[itemId].cost,
    buy: () => {
      const didBuy = sim.buyHeldItem(itemId);
      equipBag(sim, rng);
      return didBuy;
    },
  };
}

function structureGoal(sim: RunSim, rng: () => number): Goal | null {
  if (sim.state.structures.length >= MAX_STRUCTURES) return null;
  const kinds = Object.keys(STRUCTURE_SPECS) as StructureKind[];
  const kind = pickRandom(rng, kinds);
  if (!kind) return null;
  return {
    cost: getBuildCost(sim, kind),
    buy: () => {
      const tile = findStructureTile(sim, kind);
      return tile !== null && sim.placeStructure(kind, tile.gx, tile.gy);
    },
  };
}

// --- Placement ---------------------------------------------------------------

/** The last stretch before the Core of every route the open portals feed. */
function getApproaches(sim: RunSim): GridPoint[][] {
  const { state } = sim;
  const blocked = getBlockedWallKeys(state);
  return state.portals.map((portal) => {
    const start = portal.cells[0];
    const route =
      findPath(start, state.tiles, blocked, 'ground') ??
      findPath(start, state.tiles, new Set(), 'burrow') ??
      [];
    return route.filter((p) => coreDistance(p.gx, p.gy) <= BASE_RADIUS);
  });
}

function* tilesAroundCore(): Generator<GridPoint> {
  for (let gy = 8 - BASE_RADIUS; gy <= 9 + BASE_RADIUS; gy++) {
    for (let gx = 13 - BASE_RADIUS; gx <= 14 + BASE_RADIUS; gx++) {
      yield { gx, gy };
    }
  }
}

/**
 * Puts each unit, strongest first, where it reaches the most of the approach
 * with the least firepower on it so far. Melee units stand in the way.
 */
function placeTeam(sim: RunSim): void {
  const approaches = getApproaches(sim);
  const firepower = approaches.map(() => 0);
  const team = sim.state.units
    .filter((u) => !u.data.fainted)
    .map((unit) => {
      const { atk, range, attackIntervalMs } = computeLiveStats(sim, unit);
      return { unit, range, dps: (atk * 1000) / attackIntervalMs };
    })
    .sort((a, b) => b.dps - a.dps);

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
      approaches.forEach((route, i) => {
        total += covers(tile, route) / (20 + firepower[i]);
        for (const p of route) {
          nearest = Math.min(
            nearest,
            chebyshevDist(tile.gx, tile.gy, p.gx, p.gy),
          );
        }
      });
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
    if (best.gx !== gx || best.gy !== gy) {
      sim.moveUnitInPrep(uid, best.gx, best.gy);
    }
    approaches.forEach((route, i) => {
      if (covers(best, route) > 0) firepower[i] += dps;
    });
  }
}

/** Support next to the team; walls and traps on the best-covered approach. */
function findStructureTile(sim: RunSim, kind: StructureKind): GridPoint | null {
  const { state } = sim;
  const isSupport = kind === 'berry_bush' || kind === 'tempo_shrine';
  const candidates = isSupport
    ? [...tilesAroundCore()]
    : getApproaches(sim)
        .flat()
        .filter((p) => coreDistance(p.gx, p.gy) >= 3);
  const reach = state.units.map((unit) => ({
    data: unit.data,
    range: isSupport ? 1 : computeLiveStats(sim, unit).range,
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

// --- Combat ------------------------------------------------------------------

function canFight(unit: SimUnit): boolean {
  return !unit.data.fainted && !unit.cursedByUid && unit.movePath.length === 0;
}

/** Reacts four times a second: curses first, then threats nobody covers. */
function createTactics(): (sim: RunSim, dtMs: number) => void {
  let sincePlanMs = 0;
  const lastOrderAt = new Map<string, number>();

  return (sim, dtMs) => {
    const { state } = sim;
    if (state.waveElapsedMs === 0) lastOrderAt.clear();
    sincePlanMs += dtMs;
    if (sincePlanMs < PLAN_INTERVAL_MS) return;
    sincePlanMs = 0;
    if (state.ap < 1 || state.enemies.length === 0) return;

    const gengar = state.enemies.find((e) => e.boss?.id === 'gengar_curse');
    for (const unit of state.units) {
      if (unit.cursedByUid && !unit.data.fainted) escapeCurse(sim, unit);
    }

    const reserve = gengar ? CURSE_AP_RESERVE : 0;
    if (state.ap <= reserve) return;
    const threat = findUncoveredThreat(sim);
    if (!threat) return;
    const now = state.waveElapsedMs;
    const helpers = state.units.filter(
      (u) =>
        canFight(u) &&
        now - (lastOrderAt.get(u.data.uid) ?? -Infinity) >= REORDER_MS &&
        !hasTarget(sim, u),
    );
    const helper = maxBy(
      helpers,
      (u) => -chebyshevDist(u.data.gx, u.data.gy, threat.gx, threat.gy),
    );
    if (helper && moveIntoReach(sim, helper, threat)) {
      lastOrderAt.set(helper.data.uid, now);
    }
  };
}

function hasTarget(sim: RunSim, unit: SimUnit): boolean {
  const { gx, gy } = unit.data;
  const { range } = computeLiveStats(sim, unit);
  return sim.state.enemies.some(
    (e) => e.hp > 0 && isInCircularRange(gx, gy, e.gx, e.gy, range),
  );
}

/** The enemy closest to the Core that no unit can currently reach. */
function findUncoveredThreat(sim: RunSim): SimEnemy | undefined {
  const guards = sim.state.units.filter(canFight).map((unit) => ({
    data: unit.data,
    range: computeLiveStats(sim, unit).range,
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
function moveIntoReach(sim: RunSim, unit: SimUnit, enemy: SimEnemy): boolean {
  const { uid, speciesId } = unit.data;
  const { range } = computeLiveStats(sim, unit);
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
function escapeCurse(sim: RunSim, unit: SimUnit): void {
  const { gx, gy, uid, speciesId } = unit.data;
  const { range } = computeLiveStats(sim, unit);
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
