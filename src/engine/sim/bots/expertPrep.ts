import { getEvolutionTargets } from '../../../data/evolutions';
import {
  ENEMY_SPECIES,
  HELD_ITEMS,
  POKEMON_SPECIES,
} from '../../../data/pokemon';
import type {
  BuildTag,
  RewardOption,
  StatusKind,
  StructureKind,
} from '../../../types';
import { isTriggered } from '../../effectTypes';
import { getSpeciesKit } from '../../kits';
import {
  BUILD_TAGS,
  DRAFT_BUDGET,
  getBranchCost,
  getBranchSpec,
  getHealCost,
  getReviveCost,
  getRewardRerollCost,
  getShopRerollCost,
  getStructurePower,
  getWaveTotals,
  MAX_ACTIVE_UNITS,
  MAX_HELD_ITEMS,
  RARE_CANDY_COST,
} from '../../rules';
import { getUnlockedIds } from '../../save';
import { getSpeciesAttackType } from '../../typeChart';
import type { RunSim } from '../RunSim';
import { currentWaveDef, potentialOf } from '../state';
import { getBuildCost } from '../structureCommands';
import type { SimUnit } from '../types';
import {
  braceTeam,
  findBracingSpot,
  findStructureTile,
  placeTeam,
} from './placement';
import { maxBy } from './shared';
import { misjudge, type Plan } from './skill';
import {
  estimateMove,
  estimateUnit,
  getFoes,
  getStatusOdds,
  type Loadout,
  type Outlook,
} from './valuation';

/**
 * How the bots draft, spend their gold and pick rewards: they price every option
 * they can see with `estimateUnit` and take the best value for money. How well
 * they judge that depends on their skill.
 */

/** Options of its own build are worth more than they look: they add up. */
const BUILD_BONUS = 1.25;

type Odds = Partial<Record<StatusKind, number>>;

/** Status odds a finished team of each build has, for pricing the draft. */
const TYPICAL_ODDS: Record<BuildTag, Odds> = {
  storm: { soaked: 0.7, shock: 0.3 },
  toxic: { poison: 0.75, burn: 0.35 },
  fortress: { poison: 0.3, soaked: 0.2, burn: 0.2 },
  blink: { poison: 0.3, burn: 0.3 },
  battery: { soaked: 0.3, burn: 0.3, poison: 0.2 },
};

function getOutlook(
  sim: RunSim,
  tag: BuildTag | null,
  statusOdds: Odds,
  wave = sim.state.wave,
): Outlook {
  const { waves, upgrades, artifacts } = sim.state;
  return {
    foes: getFoes(waves, wave),
    density: 2.2,
    upgrades,
    artifacts,
    potentialOf: (id) => potentialOf(sim, id),
    tag,
    statusOdds,
  };
}

const bare = (speciesId: string, branchId: string | null = null): Loadout => ({
  speciesId,
  branchId,
  heldItems: [],
});

// --- Draft -------------------------------------------------------------------

interface Candidate {
  id: string;
  cost: number;
  value: number;
  isShooter: boolean;
  /** Bits of what a build cannot do without: Storm needs both halves. */
  brings: number;
}

const SOAKS = 1;
const CONDUCTS = 2;

/** A team as a linked list, so that combinations can share members. */
interface Team {
  value: number;
  count: number;
  cost: number;
  shooters: number;
  brings: number;
  last: Candidate | null;
  rest: Team | null;
}

function findBranch(speciesId: string, tag: BuildTag): string | null {
  const { branches } = POKEMON_SPECIES[speciesId];
  return branches.find((b) => b.tags?.includes(tag))?.id ?? null;
}

function getStormParts(speciesId: string, branchId: string | null): number {
  let parts = getSpeciesAttackType(speciesId) === 'Electric' ? CONDUCTS : 0;
  for (const effect of [
    ...(getSpeciesKit(speciesId).effects ?? []),
    ...(getBranchSpec(speciesId, branchId)?.effects ?? []),
  ]) {
    if (!isTriggered(effect)) {
      const isAny = effect.mod === 'rule' && effect.rule === 'conductAny';
      if (isAny) parts |= CONDUCTS;
    } else if (
      effect.do.some((a) => a.do === 'status' && a.status === 'soaked')
    ) {
      parts |= SOAKS;
    }
  }
  return parts;
}

/** What drafting a species is worth: now, specialized, and fully evolved. */
function rateSpecies(id: string, early: Outlook, late: Outlook): Candidate {
  const { draftCost, range } = POKEMON_SPECIES[id];
  const tag = early.tag as BuildTag;
  const branchId = findBranch(id, tag);
  const now = estimateUnit(bare(id), early);
  const specialized = estimateUnit(bare(id, branchId), early);
  let grown = estimateUnit(bare(id, branchId), late);
  let stage = getEvolutionTargets(id);
  while (stage.length > 0) {
    for (const next of stage) {
      const branch = findBranch(next, tag);
      grown = Math.max(grown, estimateUnit(bare(next, branch), late));
    }
    stage = stage.flatMap(getEvolutionTargets);
  }
  const fit = branchId ? BUILD_BONUS : 1;
  return {
    id,
    cost: draftCost,
    value: 0.4 * now + (0.4 * specialized + 0.2 * grown) * fit,
    isShooter: range >= 3,
    brings: tag === 'storm' ? getStormParts(id, branchId) : 0,
  };
}

const EMPTY_TEAM: Team = {
  value: 0,
  count: 0,
  cost: 0,
  shooters: 0,
  brings: 0,
  last: null,
  rest: null,
};

/** The best team the draft budget buys, over all combinations. */
function findBestTeam(candidates: readonly Candidate[], tag: BuildTag): Team {
  const keyOf = (t: Team): number =>
    ((t.count * (DRAFT_BUDGET + 1) + t.cost) * 3 + t.shooters) * 4 + t.brings;
  const teams = new Map<number, Team>([[keyOf(EMPTY_TEAM), EMPTY_TEAM]]);
  for (const candidate of candidates) {
    for (const team of [...teams.values()]) {
      if (
        team.count >= MAX_ACTIVE_UNITS ||
        team.cost + candidate.cost > DRAFT_BUDGET
      ) {
        continue;
      }
      const grown: Team = {
        value: team.value + candidate.value,
        count: team.count + 1,
        cost: team.cost + candidate.cost,
        shooters: Math.min(2, team.shooters + (candidate.isShooter ? 1 : 0)),
        brings: team.brings | candidate.brings,
        last: candidate,
        rest: team,
      };
      const key = keyOf(grown);
      if (grown.value > (teams.get(key)?.value ?? 0)) teams.set(key, grown);
    }
  }
  const rate = (team: Team): number =>
    team.value *
    (1 - 0.12 * (2 - team.shooters)) *
    (tag === 'storm' && team.brings !== (SOAKS | CONDUCTS) ? 0.75 : 1);
  const best = maxBy([...teams.values()], rate) ?? EMPTY_TEAM;
  return { ...best, value: rate(best) };
}

/** Drafts the strongest team it can find, for `plan.tag` or its best build. */
export function draftExpertTeam(sim: RunSim, plan: Plan): void {
  sim.clearDraft();
  const pool = getUnlockedIds(sim.save);
  const taste = pool.map(() => misjudge(1, plan.skill.draftError, plan.rng));
  const options = (plan.tag ? [plan.tag] : BUILD_TAGS).map((tag) => {
    const early = getOutlook(sim, tag, TYPICAL_ODDS[tag], 1);
    const late = getOutlook(sim, tag, TYPICAL_ODDS[tag], 8);
    const candidates = pool.map((id, i) => {
      const rated = rateSpecies(id, early, late);
      return { ...rated, value: rated.value * taste[i] };
    });
    return { tag, team: findBestTeam(candidates, tag) };
  });
  const best = maxBy(options, (o) => o.team.value);
  if (!best) return;
  plan.tag = best.tag;
  for (let t: Team | null = best.team; t?.last; t = t.rest) {
    sim.toggleDraft(t.last.id);
  }
}

// --- What the team is worth --------------------------------------------------

/** Prices changes to the team, and remembers the prices it worked out. */
class Appraiser {
  readonly outlook: Outlook;
  private readonly units: readonly SimUnit[];
  private readonly known = new Map<string, number>();

  constructor(sim: RunSim, tag: BuildTag | null) {
    const { units, artifacts } = sim.state;
    this.units = units;
    const odds = getStatusOdds(
      units.map((u) => u.data),
      artifacts,
    );
    this.outlook = getOutlook(sim, tag, odds);
  }

  rate({ speciesId, branchId, heldItems }: Loadout): number {
    const key = `${speciesId}|${branchId}|${heldItems.join()}`;
    let value = this.known.get(key);
    if (value === undefined) {
      value = estimateUnit({ speciesId, branchId, heldItems }, this.outlook);
      this.known.set(key, value);
    }
    return value;
  }

  gain({ data }: SimUnit, change: Partial<Loadout>): number {
    return this.rate({ ...data, ...change }) - this.rate(data);
  }

  /** Bonus for options that belong to the build. */
  fit(tags: readonly BuildTag[] | undefined): number {
    const { tag } = this.outlook;
    return tag && tags?.includes(tag) ? BUILD_BONUS : 1;
  }

  /** Who gains most from holding the item, if anyone has a free slot. */
  findHolder(itemId: string): { unit: SimUnit; gain: number } | undefined {
    const free = this.units.filter(
      ({ data: { heldItems } }) =>
        heldItems.length < MAX_HELD_ITEMS && !heldItems.includes(itemId),
    );
    const fit = this.fit(HELD_ITEMS[itemId]?.tags);
    return maxBy(
      free.map((unit) => {
        const heldItems = [...unit.data.heldItems, itemId];
        return { unit, gain: this.gain(unit, { heldItems }) * fit };
      }),
      (h) => h.gain,
    );
  }

  /** What a relic or class upgrade adds over the whole team. */
  rateForTeam(
    change: Partial<Pick<Outlook, 'upgrades' | 'artifacts'>>,
  ): number {
    const changed = { ...this.outlook, ...change };
    return this.units.reduce(
      (sum, { data }) => sum + estimateUnit(data, changed) - this.rate(data),
      0,
    );
  }

  rateTeam(): number {
    return this.units.reduce((sum, { data }) => sum + this.rate(data), 0);
  }
}

/** Damage a move in combat is worth to this unit, from its own effects. */
export function rateMove(
  sim: RunSim,
  { data }: SimUnit,
  { tag }: Plan,
): number {
  return estimateMove(data, getOutlook(sim, tag, {}));
}

// --- PREP --------------------------------------------------------------------

/** Something to spend gold on. `gain` is in `estimateUnit` points. */
interface Option {
  cost: number;
  gain: number;
  buy: () => boolean;
}

const HEAL_BELOW_RATIO = 0.75;
/** Something better has to be this much better to be worth the wait. */
const PATIENCE = 0.6;
/** Points per gold that are not worth it while better may still turn up. */
const POOR_VALUE = 0.04;
const MAX_SHOP_REROLLS = 3;

/** Specializing and evolving, for every unit and every path. */
function listUnitOptions(sim: RunSim, appraiser: Appraiser): Option[] {
  return sim.state.units.flatMap((unit) => {
    const { uid, speciesId, branchId } = unit.data;
    const branches = branchId ? [] : POKEMON_SPECIES[speciesId].branches;
    return [
      ...branches.map((branch) => ({
        cost: getBranchCost(speciesId),
        gain:
          appraiser.gain(unit, { branchId: branch.id }) *
          appraiser.fit(branch.tags),
        buy: () => sim.specializeUnit(uid, branch.id),
      })),
      ...getEvolutionTargets(speciesId).map((target) => ({
        cost: RARE_CANDY_COST,
        // Without this stage there is no next one.
        gain:
          appraiser.gain(unit, { speciesId: target }) *
          (getEvolutionTargets(target).length > 0 ? 1.15 : 1),
        buy: () => sim.buyRareCandy(uid, target),
      })),
    ];
  });
}

function listItemOptions(sim: RunSim, appraiser: Appraiser): Option[] {
  const { shopOfferItemIds, shopPurchasedItemIds } = sim.state;
  return shopOfferItemIds.flatMap((itemId) => {
    if (shopPurchasedItemIds.has(itemId)) return [];
    const holder = appraiser.findHolder(itemId);
    if (!holder) return [];
    const { uid } = holder.unit.data;
    return [
      {
        cost: HELD_ITEMS[itemId].cost,
        gain: holder.gain,
        buy: () => sim.buyHeldItem(itemId) && sim.equipItem(uid, itemId),
      },
    ];
  });
}

/** Structures that help any team, in the same points as Pokémon. */
function rateSupport(
  { state }: RunSim,
  kind: StructureKind,
  { outlook }: Appraiser,
): number {
  const owned = state.structures.filter((s) => s.data.kind === kind).length;
  const power = getStructurePower(state.wave);
  if (kind === 'lightning_rod') {
    const isFlyerWave = (currentWaveDef(state)?.spawns ?? []).some(
      (g) => ENEMY_SPECIES[g.speciesId].movementType === 'fly',
    );
    const flying = outlook.foes
      .filter((f) => f.movement === 'fly')
      .reduce((sum, f) => sum + f.share, 0);
    return isFlyerWave && owned < 3 ? 9 * power * Math.min(1, flying * 2) : 0;
  }
  if (owned > 0) return 0;
  if (kind === 'tempo_shrine') return outlook.tag === 'battery' ? 10 : 6;
  return kind === 'berry_bush' ? 4 * power : 0;
}

/** Share of a braced Pokémon's worth that each wall next to it adds. */
const WALL_GAIN = 0.13;

const SUPPORT_KINDS: readonly StructureKind[] = [
  'lightning_rod',
  'tempo_shrine',
  'berry_bush',
];

function listStructureOptions(sim: RunSim, appraiser: Appraiser): Option[] {
  const options: Option[] = SUPPORT_KINDS.map((kind) => ({
    cost: getBuildCost(sim, kind),
    gain: rateSupport(sim, kind, appraiser),
    buy: () => {
      const tile = findStructureTile(sim, kind);
      return tile !== null && sim.placeStructure(kind, tile.gx, tile.gy);
    },
  }));
  const spot = findBracingSpot(sim);
  if (spot) {
    options.push({
      cost: getBuildCost(sim, 'wood_wall'),
      gain: spot.units.reduce(
        (sum, u) => sum + appraiser.rate(u.data) * WALL_GAIN,
        0,
      ),
      buy: () => sim.placeStructure('wood_wall', spot.gx, spot.gy),
    });
  }
  return options;
}

/** Gold the next wave pays if everything goes well. */
function getExpectedIncome({ state }: RunSim): number {
  const wave = currentWaveDef(state);
  if (!wave || state.wave >= state.maxWaves) return 0;
  const { killGold, clearGold } = getWaveTotals(wave, state.difficulty);
  return killGold + clearGold;
}

const getWorth = (option: Option): number => option.gain / option.cost;

/**
 * The best value among affordable options. When something clearly better comes
 * into reach with the next wave's gold, only what does not delay that counts.
 */
export function pickPurchase<T extends Option>(
  options: readonly T[],
  gold: number,
  income: number,
): T | undefined {
  const useful = options.filter((o) => o.gain > 0);
  const goal = maxBy(
    useful.filter((o) => o.cost > gold && o.cost <= gold + income),
    getWorth,
  );
  const isFine = (o: T): boolean =>
    !goal ||
    getWorth(o) >= getWorth(goal) * PATIENCE ||
    gold + income - o.cost >= goal.cost;
  return maxBy(
    useful.filter((o) => o.cost <= gold && isFine(o)),
    getWorth,
  );
}

function spend(sim: RunSim, plan: Plan): void {
  const { state } = sim;
  const { skill, rng } = plan;
  const income = getExpectedIncome(sim);
  const isLastPrep = state.wave >= state.maxWaves;
  let rerolls = 0;
  for (let i = 0; i < 40; i++) {
    const appraiser = new Appraiser(sim, plan.tag);
    const best = pickPurchase(
      [
        ...listUnitOptions(sim, appraiser),
        ...listItemOptions(sim, appraiser),
        ...listStructureOptions(sim, appraiser),
      ].map((o) => ({ ...o, gain: misjudge(o.gain, skill.priceError, rng) })),
      state.gold,
      income,
    );
    if (best && getWorth(best) >= POOR_VALUE) {
      if (!best.buy()) return;
      continue;
    }
    const rerollCost = getShopRerollCost(state.shopRerollsUsed, state.wave);
    const isRich = state.gold > 80 + rerollCost * 2;
    if (
      skill.rerolls &&
      rerolls < MAX_SHOP_REROLLS &&
      isRich &&
      sim.rerollShop()
    ) {
      rerolls += 1;
      continue;
    }
    if (!best || !isLastPrep || !best.buy()) return;
  }
}

function recoverTeam(sim: RunSim, plan: Plan): void {
  const { state } = sim;
  const appraiser = new Appraiser(sim, plan.tag);
  const byWorth = [...state.units].sort(
    (a, b) => appraiser.rate(b.data) - appraiser.rate(a.data),
  );
  for (const { data } of byWorth) {
    if (data.fainted && state.gold >= getReviveCost(state.wave)) {
      sim.reviveUnit(data.uid);
    }
  }
  for (const { data } of byWorth) {
    const isHurt = !data.fainted && data.hp < data.maxHp * HEAL_BELOW_RATIO;
    if (isHurt && state.gold >= getHealCost(state.wave)) {
      sim.healUnit(data.uid);
    }
  }
  if (state.gold > 40) sim.repairAllStructures();
}

function equipBag(sim: RunSim, plan: Plan): void {
  for (const itemId of [...sim.state.heldItemInventory]) {
    const holder = new Appraiser(sim, plan.tag).findHolder(itemId);
    if (holder) sim.equipItem(holder.unit.data.uid, itemId);
  }
}

/** A benched Pokémon must be this much better to take someone's place. */
const SWAP_MARGIN = 1.15;

/** Fills free places from the bench, then swaps in whoever is clearly better. */
function manageBench(sim: RunSim, plan: Plan): void {
  const { state } = sim;
  if (state.reserve.length === 0) return;
  const appraiser = new Appraiser(sim, plan.tag);
  const byWorth = [...state.reserve].sort(
    (a, b) =>
      appraiser.rate(bare(b.speciesId, b.branchId)) -
      appraiser.rate(bare(a.speciesId, a.branchId)),
  );
  for (const { uid, speciesId, branchId } of byWorth) {
    if (sim.deployReserve(uid)) continue;
    const worst = maxBy(state.units, (u) => -appraiser.rate(u.data));
    if (!worst) continue;
    const change = { speciesId, branchId };
    const value = appraiser.rate(worst.data);
    if (value + appraiser.gain(worst, change) > value * SWAP_MARGIN) {
      sim.swapReserve(worst.data.uid, uid);
    }
  }
}

export function prepareExpert(sim: RunSim, plan: Plan): void {
  const { funnel } = plan;
  funnel?.remove(sim);
  manageBench(sim, plan);
  recoverTeam(sim, plan);
  equipBag(sim, plan);
  placeTeam(sim, plan.tag);
  braceTeam(sim);
  spend(sim, plan);
  for (const { data } of sim.state.units) {
    if (data.autoUlt === plan.skill.aimsUlts) sim.toggleAutoUlt(data.uid);
  }
  funnel?.build(sim);
  placeTeam(sim, plan.tag);
  braceTeam(sim, funnel?.uids);
}

// --- Rewards -----------------------------------------------------------------

/** What relics pay that is not in their effect data, for a run of 15 waves. */
const FLAT_RELIC_WORTH: Record<string, number> = {
  commanders_insignia: 24,
  amulet_coin_relic: 26,
  shiny_charm: 12,
  sacred_ash: 8,
  temporal_gear: 6,
  fortification_core: 4,
  exp_share: 4,
};

/** A reward in `estimateUnit` points, like everything gold buys. */
export function rateReward(
  sim: RunSim,
  reward: RewardOption,
  plan: Plan,
): number {
  const { state } = sim;
  const appraiser = new Appraiser(sim, plan.tag);
  const fit = appraiser.fit(reward.tags);
  switch (reward.kind) {
    case 'recruit': {
      const { speciesId } = reward;
      if (!speciesId) return 0;
      const now = appraiser.rate(bare(speciesId));
      const branchId = plan.tag && findBranch(speciesId, plan.tag);
      const later = appraiser.rate(bare(speciesId, branchId));
      const value = now + (later - now) * 0.5;
      if (state.units.length < MAX_ACTIVE_UNITS) return value;
      const worst = Math.min(...state.units.map((u) => appraiser.rate(u.data)));
      return Math.max(0, (now - worst) * 0.8);
    }
    case 'evolve': {
      const unit = state.units.find((u) => u.data.uid === reward.unitUid);
      const speciesId = reward.targetSpeciesId;
      return unit && speciesId ? appraiser.gain(unit, { speciesId }) : 0;
    }
    case 'artifact': {
      const wavesLeft = 1 - state.wave / state.maxWaves;
      const flat = (FLAT_RELIC_WORTH[reward.id] ?? 0) * (0.4 + wavesLeft);
      const artifacts = [...state.artifacts, reward.id];
      return appraiser.rateForTeam({ artifacts }) * fit + flat;
    }
    case 'upgrade': {
      const upgrades = [...state.upgrades, reward.id];
      return appraiser.rateForTeam({ upgrades }) * fit;
    }
    case 'item': {
      const { itemId } = reward;
      return (itemId && appraiser.findHolder(itemId)?.gain) || 0;
    }
  }
}

/** Gold it keeps for the next PREP when it thinks about a reroll. */
const REROLL_RESERVE = 60;
/** A reward should add at least this share of what the team is worth. */
const GOOD_REWARD_SHARE = 0.05;

export function pickExpertReward(
  sim: RunSim,
  plan: Plan,
): RewardOption | undefined {
  const { state } = sim;
  const findBest = (): { reward: RewardOption; worth: number } | undefined =>
    maxBy(
      state.rewardChoices.map((reward) => ({
        reward,
        worth: misjudge(
          rateReward(sim, reward, plan),
          plan.skill.priceError,
          plan.rng,
        ),
      })),
      (r) => r.worth,
    );
  let best = findBest();
  const isPoor =
    best &&
    best.worth < new Appraiser(sim, plan.tag).rateTeam() * GOOD_REWARD_SHARE;
  const cost = getRewardRerollCost(state.rewardRerollsUsed, state.wave);
  if (
    plan.skill.rerolls &&
    isPoor &&
    state.gold >= cost + REROLL_RESERVE &&
    sim.rerollRewards()
  ) {
    best = findBest();
  }
  if (best) sim.pickReward(best.reward.id);
  return best?.reward;
}
