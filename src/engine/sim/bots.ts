import { getEvolutionTargets } from '../../data/evolutions';
import {
  ENEMY_SPECIES,
  HELD_ITEMS,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../../data/pokemon';
import type {
  BuildTag,
  MovementType,
  RewardOption,
  StructureKind,
} from '../../types';
import { findPath, planGroundRoute, type GridPoint } from '../pathfinding';
import {
  canDraftSpecies,
  getBranchCost,
  getHealCost,
  getBranchSpec,
  getReviveCost,
  getSpeciesBuildTags,
  isInCircularRange,
  MAX_ACTIVE_UNITS,
  MAX_HELD_ITEMS,
  RARE_CANDY_COST,
} from '../rules';
import { getUnlockedIds } from '../save';
import {
  chebyshevDist,
  coreDistance,
  keyOf,
  tileCenterX,
  tileCenterY,
} from './geometry';
import type { RunSim } from './RunSim';
import {
  currentWaveDef,
  getBlockedWallKeys,
  isStanding,
  isValidBuildTile,
  isValidUnitTile,
} from './state';
import { computeLiveStats, getUnitRange } from './stats';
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
 * - `tactician` is `static` plus AP and a plan: it moves units onto threats
 *   nobody covers and out of Gengar's curse, and commits to one build tag whose
 *   specializations, relics, items, walls or moves it prefers.
 *
 * Purchases and rewards are deliberately somewhat random, so that every option
 * is tried often enough to be compared.
 */
export type BotKind = 'passive' | 'static' | 'tactician';

export const BOT_KINDS: readonly BotKind[] = ['passive', 'static', 'tactician'];

export interface Bot {
  /** The build it works towards. */
  readonly tag: BuildTag | null;
  prep(sim: RunSim): void;
  /** Called before every combat step. */
  tick(sim: RunSim, dtMs: number): void;
  /** Takes one of the offered rewards and returns it. */
  pickReward(sim: RunSim): RewardOption | undefined;
}

/** How far from the Core bots place units and structures. */
const BASE_RADIUS = 6;
/** Walls further out than this leave too much ground to close off. */
const GATE_RADIUS = 4;
const HEAL_BELOW_RATIO = 0.7;
const MAX_STRUCTURES = 12;

const PLAN_INTERVAL_MS = 250;
const THREAT_DISTANCE = 5;
/** A moved unit gets this long to walk and shoot before it moves again. */
const REORDER_MS = 3000;
/** AP kept back on boss waves to answer a curse. */
const CURSE_AP_RESERVE = 2;
/** AP a Blink team keeps for threats instead of spending it on attacks. */
const BLINK_AP_RESERVE = 3;
/** How often a tactician takes the option that fits its build. */
const FOLLOW_BUILD_CHANCE = 0.8;
const MAX_FORTRESS_STRUCTURES = 18;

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

/** A team wants this many Pokémon that can hit flyers from a distance. */
const DRAFT_SHOOTERS = 2;

/**
 * Drafts a random legal team that spends the whole budget when it can. With a
 * `tag` it prefers species that can specialize in it, and starts with a few
 * that have reach.
 */
export function draftTeam(
  sim: RunSim,
  rng: () => number,
  tag: BuildTag | null = null,
): void {
  sim.clearDraft();
  const pool = getUnlockedIds(sim.save);
  for (;;) {
    let options = pool.filter((p) => canDraftSpecies(sim.state.draftIds, p));
    const prefer = (isLiked: (id: string) => boolean): void => {
      const liked = options.filter(isLiked);
      if (liked.length > 0) options = liked;
    };
    if (tag) {
      prefer((p) => getSpeciesBuildTags(p).includes(tag));
      const shooters = sim.state.draftIds.filter(isShooter);
      if (shooters.length < DRAFT_SHOOTERS) prefer(isShooter);
    }
    const id = pickRandom(rng, options);
    if (!id || !sim.toggleDraft(id)) return;
  }
}

function isShooter(speciesId: string): boolean {
  return POKEMON_SPECIES[speciesId].range >= 3;
}

/** What a bot is building towards. Shared by its purchases, picks and moves. */
interface Plan {
  tag: BuildTag | null;
  /** What it could not afford last time, to buy first next time. */
  saving: GoalMaker | null;
}

/** `tag` is the build a tactician works towards; the others have none. */
export function createBot(
  kind: BotKind,
  rng: () => number,
  tag: BuildTag | null = null,
): Bot {
  if (kind === 'passive') {
    return {
      tag: null,
      prep: () => undefined,
      tick: () => undefined,
      pickReward: (sim) => {
        const choice = pickRandom(rng, sim.state.rewardChoices);
        if (choice) sim.pickReward(choice.id);
        return choice;
      },
    };
  }
  const isTactician = kind === 'tactician';
  const plan: Plan = { tag: isTactician ? tag : null, saving: null };
  return {
    tag: plan.tag,
    prep: createPrepPlan(rng, plan),
    tick: isTactician ? createTactics(plan) : () => undefined,
    pickReward: (sim) => pickGoodReward(sim, rng, plan),
  };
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
  { tag }: Plan,
): RewardOption | undefined {
  const fits = (r: RewardOption): boolean =>
    tag !== null && (r.tags?.includes(tag) ?? false);
  const choice = maxBy(
    sim.state.rewardChoices,
    (r) => scoreReward(sim, r) + (fits(r) ? 1 : 0) + rng() * 2,
  );
  if (choice) sim.pickReward(choice.id);
  return choice;
}

// --- PREP --------------------------------------------------------------------

interface Goal {
  cost: number;
  buy: () => boolean;
}

type GoalMaker = (sim: RunSim, rng: () => number, plan: Plan) => Goal | null;

/** Recovers the team, sets it up, then saves for one random goal at a time. */
function createPrepPlan(rng: () => number, plan: Plan): (sim: RunSim) => void {
  return (sim) => {
    for (const { data } of sim.state.units) {
      if (!data.autoUlt) sim.toggleAutoUlt(data.uid);
    }
    for (const id of [...sim.state.reserveIds]) sim.deployReserve(id);
    recoverTeam(sim);
    equipBag(sim, rng, plan);
    for (let i = 0; i < 40; i++) {
      const make = plan.saving ?? pickGoalMaker(sim, rng, plan);
      plan.saving = null;
      const goal = make?.(sim, rng, plan);
      if (!goal) continue;
      if (sim.state.gold < goal.cost) {
        plan.saving = make ?? null;
        break;
      }
      if (!goal.buy()) break;
    }
    equipBag(sim, rng, plan);
    placeTeam(sim, plan);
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

/** Specialized for the tag. */
function hasBranchFor(unit: SimUnit, tag: BuildTag): boolean {
  const { speciesId, branchId } = unit.data;
  return getBranchSpec(speciesId, branchId)?.tags?.includes(tag) ?? false;
}

function equipBag(sim: RunSim, rng: () => number, { tag }: Plan): void {
  for (const itemId of [...sim.state.heldItemInventory]) {
    const free = sim.state.units.filter(
      ({ data }) =>
        data.heldItems.length < MAX_HELD_ITEMS &&
        !data.heldItems.includes(itemId),
    );
    const fitting =
      tag && HELD_ITEMS[itemId]?.tags?.includes(tag)
        ? free.filter((unit) => hasBranchFor(unit, tag))
        : [];
    const holder = pickRandom(rng, fitting.length > 0 ? fitting : free);
    if (holder) sim.equipItem(holder.data.uid, itemId);
  }
}

/** Specializations first, then evolutions; the rest fills the gaps. */
function pickGoalMaker(
  sim: RunSim,
  rng: () => number,
  plan: Plan,
): GoalMaker | undefined {
  const { units } = sim.state;
  const isFortress = plan.tag === 'fortress';
  // Walls come first: the whole build waits for something to hit them.
  if (isFortress && findGateTile(sim)) return structureGoal;
  const weights: [GoalMaker, number][] = [
    [specializeGoal, units.some((u) => !u.data.branchId) ? 4 : 0],
    [evolveGoal, units.some(canEvolve) ? 2 : 0],
    [itemGoal, 2],
    [structureGoal, isFortress ? 2 : 1],
  ];
  return pickRandom(
    rng,
    weights.flatMap(([make, weight]) =>
      new Array<GoalMaker>(weight).fill(make),
    ),
  );
}

function canEvolve({ data }: SimUnit): boolean {
  return getEvolutionTargets(data.speciesId).length > 0;
}

function specializeGoal(
  sim: RunSim,
  rng: () => number,
  { tag }: Plan,
): Goal | null {
  const open = sim.state.units.filter((u) => !u.data.branchId);
  const isFollowing = tag !== null && rng() < FOLLOW_BUILD_CHANCE;
  const fitting = isFollowing
    ? open.filter((u) => getSpeciesBuildTags(u.data.speciesId).includes(tag))
    : [];
  const unit = pickRandom(rng, fitting.length > 0 ? fitting : open);
  if (!unit) return null;
  const { uid, speciesId } = unit.data;
  const { branches } = POKEMON_SPECIES[speciesId];
  const own = isFollowing
    ? branches.findIndex((b) => b.tags?.includes(tag))
    : -1;
  const index = own >= 0 ? own : Math.floor(rng() * branches.length);
  return {
    cost: getBranchCost(speciesId, index),
    buy: () => sim.specializeUnit(uid, branches[index].id),
  };
}

function evolveGoal(sim: RunSim, rng: () => number): Goal | null {
  const unit = pickRandom(rng, sim.state.units.filter(canEvolve));
  if (!unit) return null;
  const { uid, speciesId } = unit.data;
  const target = pickRandom(rng, getEvolutionTargets(speciesId));
  if (!target) return null;
  return {
    cost: RARE_CANDY_COST,
    buy: () => sim.buyRareCandy(uid, target),
  };
}

function itemGoal(sim: RunSim, rng: () => number, plan: Plan): Goal | null {
  const { shopOfferItemIds, shopPurchasedItemIds, units } = sim.state;
  const hasSlot = units.some((u) => u.data.heldItems.length < MAX_HELD_ITEMS);
  const { tag } = plan;
  const offers = shopOfferItemIds.filter((id) => !shopPurchasedItemIds.has(id));
  const fitting = tag
    ? offers.filter((id) => HELD_ITEMS[id].tags?.includes(tag))
    : [];
  const itemId = pickRandom(rng, fitting.length > 0 ? fitting : offers);
  if (!hasSlot || !itemId) return null;
  return {
    cost: HELD_ITEMS[itemId].cost,
    buy: () => {
      const didBuy = sim.buyHeldItem(itemId);
      equipBag(sim, rng, plan);
      return didBuy;
    },
  };
}

/** Walls do nothing against flyers, so a Fortress team needs rods for them. */
function needsLightningRod(sim: RunSim, tag: BuildTag | null): boolean {
  if (tag !== 'fortress') return false;
  const rods = sim.state.structures.filter(
    (s) => s.data.kind === 'lightning_rod',
  );
  return (
    rods.length < 2 &&
    (currentWaveDef(sim.state)?.spawns ?? []).some(
      (g) => ENEMY_SPECIES[g.speciesId].movementType === 'fly',
    )
  );
}

function structureGoal(
  sim: RunSim,
  rng: () => number,
  { tag }: Plan,
): Goal | null {
  const gate = tag === 'fortress' ? findGateTile(sim) : null;
  const limit = tag === 'fortress' ? MAX_FORTRESS_STRUCTURES : MAX_STRUCTURES;
  if (sim.state.structures.length >= limit) return null;
  const kinds = (Object.keys(STRUCTURE_SPECS) as StructureKind[]).filter(
    (k) => !gate || STRUCTURE_SPECS[k].blocksGround,
  );
  // The first gates are cheap ones, to have gold left for a specialization.
  const isEarly = sim.state.wave <= 2;
  const kind =
    gate && isEarly
      ? 'wood_wall'
      : needsLightningRod(sim, tag)
        ? 'lightning_rod'
        : pickRandom(rng, kinds);
  if (!kind) return null;
  return {
    cost: getBuildCost(sim, kind),
    buy: () => {
      const tile = gate ?? findStructureTile(sim, kind);
      return tile !== null && sim.placeStructure(kind, tile.gx, tile.gy);
    },
  };
}

// --- Placement ---------------------------------------------------------------

/** The end of a route that part of the next wave takes. */
interface Approach {
  tiles: GridPoint[];
  /** Share of the wave's HP that moves this way. */
  weight: number;
}

/** Tiles in front of a wall count this often: enemies stop there to break it. */
const WALL_DWELL = 4;

/** Every route of the next wave, by portal and by how the enemies move. */
function getApproaches(sim: RunSim): Approach[] {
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

function getApproach(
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

function* tilesAroundCore(): Generator<GridPoint> {
  for (let gy = 8 - BASE_RADIUS; gy <= 9 + BASE_RADIUS; gy++) {
    for (let gx = 13 - BASE_RADIUS; gx <= 14 + BASE_RADIUS; gx++) {
      yield { gx, gy };
    }
  }
}

/**
 * Puts each unit, strongest first, where it reaches the most of the approach
 * with the least firepower on it so far. Melee units stand in the way. A
 * Battery team stays close enough together to share charge.
 */
function placeTeam(sim: RunSim, { tag }: Plan): void {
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
function findGateTile({ state }: RunSim): GridPoint | null {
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
function findStructureTile(sim: RunSim, kind: StructureKind): GridPoint | null {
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

// --- Combat ------------------------------------------------------------------

function canFight(unit: SimUnit): boolean {
  return !unit.data.fainted && !unit.cursedByUid && unit.movePath.length === 0;
}

/**
 * Reacts four times a second: curses first, then threats nobody covers. A
 * Blink team spends spare AP on jumping at whatever is closest to the Core.
 */
function createTactics(plan: Plan): (sim: RunSim, dtMs: number) => void {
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
    const now = state.waveElapsedMs;
    const isFree = (u: SimUnit): boolean =>
      canFight(u) &&
      now - (lastOrderAt.get(u.data.uid) ?? -Infinity) >= REORDER_MS;
    const uncovered = findUncoveredThreat(sim);
    const isAttack =
      !uncovered &&
      plan.tag === 'blink' &&
      state.ap > reserve + BLINK_AP_RESERVE;
    const threat = isAttack ? findLeader(sim) : uncovered;
    if (!threat) return;
    const helpers = state.units.filter(
      (u) =>
        isFree(u) && (isAttack ? hasBranchFor(u, 'blink') : !hasTarget(sim, u)),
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
  const range = getUnitRange(sim, unit);
  return sim.state.enemies.some(
    (e) => e.hp > 0 && isInCircularRange(gx, gy, e.gx, e.gy, range),
  );
}

/** The enemy closest to the Core, once it is near enough to be worth AP. */
function findLeader(sim: RunSim): SimEnemy | undefined {
  const near = sim.state.enemies.filter(
    (e) => e.hp > 0 && coreDistance(e.gx, e.gy) <= BASE_RADIUS,
  );
  return maxBy(near, (e) => -coreDistance(e.gx, e.gy));
}

/** The enemy closest to the Core that no unit can currently reach. */
function findUncoveredThreat(sim: RunSim): SimEnemy | undefined {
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
function moveIntoReach(sim: RunSim, unit: SimUnit, enemy: SimEnemy): boolean {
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
function escapeCurse(sim: RunSim, unit: SimUnit): void {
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
