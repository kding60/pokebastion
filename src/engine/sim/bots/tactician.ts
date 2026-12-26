import { getEvolutionTargets } from '../../../data/evolutions';
import {
  ENEMY_SPECIES,
  HELD_ITEMS,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../../../data/pokemon';
import type { BuildTag, RewardOption, StructureKind } from '../../../types';
import {
  getBranchCost,
  getHealCost,
  getReviveCost,
  getSpeciesBuildTags,
  MAX_ACTIVE_UNITS,
  MAX_HELD_ITEMS,
  RARE_CANDY_COST,
} from '../../rules';
import { chebyshevDist } from '../geometry';
import type { RunSim } from '../RunSim';
import { currentWaveDef } from '../state';
import { computeLiveStats } from '../stats';
import { getBuildCost } from '../structureCommands';
import type { SimUnit } from '../types';
import { findGateTile, findStructureTile, placeTeam } from './placement';
import {
  BLINK_AP_RESERVE,
  type Bot,
  canFight,
  CURSE_AP_RESERVE,
  escapeCurse,
  findLeader,
  findUncoveredThreat,
  hasBranchFor,
  hasTarget,
  maxBy,
  moveIntoReach,
  pickRandom,
  PLAN_INTERVAL_MS,
  REORDER_MS,
} from './shared';

const HEAL_BELOW_RATIO = 0.7;
const MAX_STRUCTURES = 12;
/** How often a tactician takes the option that fits its build. */
const FOLLOW_BUILD_CHANCE = 0.8;
const MAX_FORTRESS_STRUCTURES = 18;

/** What a bot is building towards. Shared by its purchases, picks and moves. */
interface Plan {
  tag: BuildTag | null;
  /** What it could not afford last time, to buy first next time. */
  saving: GoalMaker | null;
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
    for (const { uid } of [...sim.state.reserve]) sim.deployReserve(uid);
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
    placeTeam(sim, plan.tag);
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

/** Shares the spending of a tactician; without `tag` and AP it is `static`. */
export function createTactician(
  rng: () => number,
  tag: BuildTag | null,
  usesAp: boolean,
): Omit<Bot, 'draft'> {
  const plan: Plan = { tag, saving: null };
  return {
    tag,
    prep: createPrepPlan(rng, plan),
    tick: usesAp ? createTactics(plan) : () => undefined,
    pickReward: (sim) => pickGoodReward(sim, rng, plan),
  };
}
