import { ENEMY_SPECIES, POKEMON_SPECIES } from '../../../data/pokemon';
import type { StatusKind } from '../../../types';
import { computeUltPower } from '../../combat';
import { isTriggered } from '../../effectTypes';
import { getSpeciesKit, type SpeciesKit } from '../../kits';
import type { GridPoint } from '../../pathfinding';
import { getBranchSpec, isInCircularRange } from '../../rules';
import { getStacks, hasStatus } from '../../status';
import {
  computeTypeEffectiveness,
  getSpeciesAttackType,
  getSpeciesTypes,
  type PokemonElementType,
} from '../../typeChart';
import { MOVE_AP_COST, ULT_RADIUS } from '../constants';
import { chebyshevDist, coreDistance, keyOf } from '../geometry';
import type { RunSim } from '../RunSim';
import { isValidUnitTile, potentialOf } from '../state';
import { computeLiveStats, getUnitRange } from '../stats';
import type { SimEnemy, SimUnit } from '../types';
import { rateMove } from './expertPrep';
import {
  canFight,
  escapeCurse,
  findUncoveredThreat,
  hasTarget,
  maxBy,
  moveIntoReach,
  REORDER_MS,
  tilesAroundCore,
} from './shared';
import type { Plan } from './skill';

/** How the bots fight: they aim Ults, dodge, retreat and reposition. */

/** A full Ult waits this long for a good target before any will do. */
const HOLD_MS = 3000;
/** Enemies a good Ult hits, and how little is enough after the wait. */
const GOOD_HITS = 1.2;
const ENOUGH_HITS = 0.45;
/** Units below this share of their HP leave the front. */
const RETREAT_BELOW = 0.3;
/** AP kept back: for curses, and for threats nobody covers. */
const CURSE_RESERVE = 2;
const THREAT_RESERVE = 2;
/** AP does not pile up over waves, so at this much it is there to be used. */
const PLENTY_OF_AP = 7;
/** Damage a move has to be worth before AP goes into it. */
const GOOD_MOVE = 25;
/** Enemy HP in range that makes the bonus attacks after a move count. */
const GOOD_FIGHT_HP = 400;
/** Hops stay this close to where the unit was placed. */
const HOP_TILES = 2;

// --- Ults --------------------------------------------------------------------

/** What damage to a boss is worth in the state its mechanic is in. */
function getBossWorth(enemy: SimEnemy, setsOffReaction: boolean): number {
  const { boss } = enemy;
  if (boss?.id === 'onix_tunneler') {
    if (boss.stage === 'tunnel') return 0.25;
    return boss.stage === 'exposed' ? 1.8 : 0.9;
  }
  if (boss?.id === 'mewtwo_barrier') {
    if (boss.teleportTo) return 0.2;
    if (boss.barrier > 0) return setsOffReaction ? 1.6 : 0.35;
    return 1.5;
  }
  return enemy.isBoss ? 1.3 : 1;
}

/** Statuses the Ult itself applies, from the kit and the specialization. */
function getUltStatuses({ data }: SimUnit): Set<StatusKind> {
  const statuses = new Set<StatusKind>();
  for (const effect of [
    ...(getSpeciesKit(data.speciesId).effects ?? []),
    ...(getBranchSpec(data.speciesId, data.branchId)?.effects ?? []),
  ]) {
    if (!isTriggered(effect) || effect.on !== 'ultCast') continue;
    for (const action of effect.do) {
      if (action.do === 'status') statuses.add(action.status);
    }
  }
  return statuses;
}

/** Whether a hit of this kind reacts with what is already on the enemy. */
function causesReaction(
  { statuses }: SimEnemy,
  element: PokemonElementType,
  applies: ReadonlySet<StatusKind>,
): boolean {
  if (statuses.frozenMs > 0) return true;
  if (hasStatus(statuses, 'soaked')) {
    if (element === 'Electric' || applies.has('burn')) return true;
  }
  if (hasStatus(statuses, 'burn') && applies.has('soaked')) return true;
  return getStacks(statuses, 'poison') >= 3 && element === 'Fire';
}

interface Aim extends GridPoint {
  /** Damage and healing it does, in units of one plain hit of the Ult. */
  hits: number;
}

const CHAIN_RADIUS = 3.5;
const CHAIN_SHARE = 0.65;

/** The best tile for the Ult right now. */
export function findBestAim(sim: RunSim, unit: SimUnit): Aim | undefined {
  const { data } = unit;
  const kit = getSpeciesKit(data.speciesId);
  const spec = POKEMON_SPECIES[data.speciesId];
  const isHeal = kit.ultMode === 'heal_aoe';
  const isSniper = kit.ultMode === 'sniper';
  const element = getSpeciesAttackType(data.speciesId);
  const applies = getUltStatuses(unit);
  const power = computeUltPower(
    computeLiveStats(sim, unit).atk,
    1,
    isHeal,
    potentialOf(sim, data.speciesId),
    spec.subclass,
    kit.ultPowerMult ?? (isSniper ? 2.3 : 1),
    sim.state.artifacts,
    spec.pokeClass,
  );
  const living = sim.state.enemies.filter((e) => e.hp > 0);
  const worthOf = new Map<SimEnemy, number>();
  for (const enemy of living) {
    const types = getSpeciesTypes(enemy.speciesId);
    const reacts = causesReaction(enemy, element, applies);
    const typed = isHeal
      ? 0
      : power * computeTypeEffectiveness(element, types).multiplier;
    // Finishing an enemy is worth more than wounding it, overkill is not.
    const dealt = typed >= enemy.hp ? Math.min(typed, enemy.hp * 1.4) : typed;
    const control = getControlWorth(kit, applies);
    const isClose = coreDistance(enemy.gx, enemy.gy) <= 3;
    worthOf.set(
      enemy,
      (dealt / power + control + (reacts ? 0.35 : 0)) *
        getBossWorth(enemy, reacts) *
        (isClose ? 1.3 : 1),
    );
  }

  const radius = kit.ultRadius ?? ULT_RADIUS;
  const rate = ({ gx, gy }: GridPoint): number => {
    let total = 0;
    if (isHeal) {
      for (const ally of sim.state.units) {
        const { data: a } = ally;
        if (a.fainted || Math.hypot(a.gx - gx, a.gy - gy) > radius) continue;
        const missing = a.maxHp - a.hp;
        const isHurt = a.hp < a.maxHp * 0.45;
        total += (Math.min(missing, power) / power) * (isHurt ? 1.6 : 1);
      }
    }
    const isChain = kit.ultMode === 'chain_storm';
    const near: number[] = [];
    for (const enemy of living) {
      const dist = Math.hypot(enemy.gx - gx, enemy.gy - gy);
      const worth = worthOf.get(enemy) ?? 0;
      if (dist <= radius) near.push(worth);
      else if (isChain && dist <= CHAIN_RADIUS) near.push(worth * CHAIN_SHARE);
    }
    if (isSniper) return total + Math.max(0, ...near);
    if (isChain) near.sort((a, b) => b - a).splice(5);
    return near.reduce((sum, w) => sum + w, total);
  };

  const centers = new Map<string, GridPoint>();
  const addCenter = ({ gx, gy }: GridPoint): void => {
    const isInReach =
      kit.ultRange === undefined ||
      isInCircularRange(data.gx, data.gy, gx, gy, kit.ultRange);
    if (isInReach) centers.set(keyOf(gx, gy), { gx, gy });
  };
  living.forEach(addCenter);
  if (isHeal) {
    for (const ally of sim.state.units) {
      if (!ally.data.fainted) addCenter(ally.data);
    }
  }
  const aims = [...centers.values()].map((p) => ({ ...p, hits: rate(p) }));
  return maxBy(aims, (a) => a.hits);
}

/** What stopping or marking one enemy is worth, in hits of the Ult. */
function getControlWorth(
  kit: SpeciesKit,
  applies: ReadonlySet<StatusKind>,
): number {
  const stopMs = (kit.ultStunMs ?? 0) + (kit.ultSlowMs ?? 0) * 0.3;
  return stopMs / 8000 + applies.size * 0.12 + (kit.ultKnockback ? 0.1 : 0);
}

/**
 * Casts one Ult per look, so that the next one sees what this one did. Those
 * that soak or poison go first: the others react with it.
 */
function castUlts(sim: RunSim, readySince: Map<string, number>): void {
  const now = sim.state.waveElapsedMs;
  const ready = sim.state.units.filter(
    (u) => canFight(u) && u.data.ult >= u.data.ultMax,
  );
  for (const { data } of ready) {
    if (!readySince.has(data.uid)) readySince.set(data.uid, now);
  }
  const sets = (unit: SimUnit): number => {
    const applies = getUltStatuses(unit);
    return applies.has('soaked') || applies.has('poison') ? 1 : 0;
  };
  ready.sort((a, b) => sets(b) - sets(a));
  for (const unit of ready) {
    const { uid, speciesId } = unit.data;
    const aim = findBestAim(sim, unit);
    if (!aim) continue;
    const waited = (now - (readySince.get(uid) ?? now)) / HOLD_MS;
    // A sniper only ever hits one.
    const good =
      getSpeciesKit(speciesId).ultMode === 'sniper' ? 0.9 : GOOD_HITS;
    const needed = Math.max(ENOUGH_HITS, good * (1 - waited));
    if (aim.hits < needed) continue;
    if (sim.castUlt(uid, aim.gx, aim.gy)) {
      readySince.delete(uid);
      return;
    }
  }
}

// --- Moves -------------------------------------------------------------------

/** The boss marks someone before it curses: moving in time dodges it. */
function dodgeCurses(sim: RunSim, dodgesEarly: boolean): void {
  const { state } = sim;
  for (const { boss } of dodgesEarly ? state.enemies : []) {
    if (boss?.id !== 'gengar_curse' || !boss.windupUnitUid) continue;
    const marked = state.units.find((u) => u.data.uid === boss.windupUnitUid);
    if (marked && marked.movePath.length === 0) escapeCurse(sim, marked);
  }
  for (const unit of state.units) {
    if (unit.cursedByUid && !unit.data.fainted) escapeCurse(sim, unit);
  }
}

interface MoveOptions {
  /** Points for each enemy in range, up to `maxTargets`. */
  maxTargets: number;
  /** Points for each enemy within a tile of where it lands. */
  landing: number;
  /** Points for each tile between it and the closest enemy, up to 4. */
  distance: number;
  /** Stays within `leash` tiles of this one, where its cover is planned. */
  home: GridPoint;
  leash: number;
  /** Points the new tile may be worse by than staying. */
  slack: number;
}

/** Walks to the tile with the best score; staying put is not an option. */
function reposition(
  sim: RunSim,
  unit: SimUnit,
  { maxTargets, landing, distance, home, leash, slack }: MoveOptions,
): boolean {
  const { uid, gx, gy, speciesId } = unit.data;
  const range = getUnitRange(sim, unit);
  const enemies = sim.state.enemies.filter((e) => e.hp > 0);
  const score = (t: GridPoint): number => {
    let targets = 0;
    let near = 0;
    let closest = 4;
    for (const e of enemies) {
      if (isInCircularRange(t.gx, t.gy, e.gx, e.gy, range)) targets += 1;
      const dist = chebyshevDist(t.gx, t.gy, e.gx, e.gy);
      if (dist <= 1) near += 1;
      closest = Math.min(closest, dist);
    }
    return (
      Math.min(maxTargets, targets) +
      landing * near +
      distance * closest -
      0.12 * chebyshevDist(t.gx, t.gy, gx, gy) -
      0.05 * coreDistance(t.gx, t.gy)
    );
  };
  const tiles = [...tilesAroundCore()].filter(
    (t) =>
      chebyshevDist(t.gx, t.gy, home.gx, home.gy) <= leash &&
      isValidUnitTile(sim.state, t.gx, t.gy, speciesId),
  );
  const best = maxBy(tiles, score);
  if (!best || score(best) < score({ gx, gy }) - slack) return false;
  return sim.orderMove(uid, best.gx, best.gy);
}

/** Pulls back the first unit that is about to faint with an enemy on it. */
function saveWounded(
  sim: RunSim,
  isFree: (u: SimUnit) => boolean,
): SimUnit | undefined {
  const wounded = sim.state.units.find(
    (u) =>
      isFree(u) &&
      u.data.hp < u.data.maxHp * RETREAT_BELOW &&
      sim.state.enemies.some(
        (e) =>
          e.aggroUnitUid === u.data.uid &&
          !ENEMY_SPECIES[e.speciesId].ignoresUnits,
      ),
  );
  if (!wounded) return undefined;
  const options = {
    maxTargets: 2,
    landing: 0,
    distance: 1.2,
    home: wounded.data,
    leash: 6,
    slack: Infinity,
  };
  return reposition(sim, wounded, options) ? wounded : undefined;
}

function getHpInRange(sim: RunSim, unit: SimUnit): number {
  const { gx, gy } = unit.data;
  const range = getUnitRange(sim, unit);
  return sim.state.enemies.reduce(
    (sum, e) =>
      isInCircularRange(gx, gy, e.gx, e.gy, range) ? sum + e.hp : sum,
    0,
  );
}

/** Spends AP nobody needs on whoever gets the most out of moving. */
function attackByMoving(
  sim: RunSim,
  plan: Plan,
  isFree: (u: SimUnit) => boolean,
  homes: ReadonlyMap<string, GridPoint>,
): SimUnit | undefined {
  const movers = sim.state.units
    .filter((u) => isFree(u) && getHpInRange(sim, u) >= GOOD_FIGHT_HP)
    .map((unit) => ({ unit, worth: rateMove(sim, unit, plan) }));
  const best = maxBy(movers, (m) => m.worth);
  if (!best || best.worth < GOOD_MOVE) return undefined;
  const { isMelee } = POKEMON_SPECIES[best.unit.data.speciesId];
  const options = {
    maxTargets: 3,
    landing: isMelee ? 0.6 : 0.2,
    distance: isMelee ? 0 : 0.3,
    home: homes.get(best.unit.data.uid) ?? best.unit.data,
    leash: HOP_TILES,
    slack: 0.3,
  };
  return reposition(sim, best.unit, options) ? best.unit : undefined;
}

/** Looks at the board every so often: Ults first, then AP. */
export function createExpertTactics(
  plan: Plan,
): (sim: RunSim, dtMs: number) => void {
  const { skill } = plan;
  let sincePlanMs = 0;
  const lastOrderAt = new Map<string, number>();
  const readySince = new Map<string, number>();
  const homes = new Map<string, GridPoint>();

  return (sim, dtMs) => {
    const { state } = sim;
    if (state.waveElapsedMs === 0) {
      lastOrderAt.clear();
      readySince.clear();
      homes.clear();
      for (const { data } of state.units) {
        homes.set(data.uid, { gx: data.gx, gy: data.gy });
      }
    }
    sincePlanMs += dtMs;
    if (skill.lookEveryMs === 0 || sincePlanMs < skill.lookEveryMs) return;
    sincePlanMs = 0;
    if (state.enemies.length === 0) return;
    if (skill.aimsUlts) castUlts(sim, readySince);
    if (state.ap < MOVE_AP_COST) return;
    dodgeCurses(sim, skill.dodgesEarly);

    const isGengarHere = state.enemies.some(
      (e) => e.boss?.id === 'gengar_curse',
    );
    const reserve = isGengarHere ? CURSE_RESERVE : 0;
    if (state.ap <= reserve) return;
    const now = state.waveElapsedMs;
    const isFree = (u: SimUnit): boolean =>
      canFight(u) &&
      now - (lastOrderAt.get(u.data.uid) ?? -Infinity) >= REORDER_MS;
    const note = (unit: SimUnit | undefined): boolean => {
      if (unit) lastOrderAt.set(unit.data.uid, now);
      return unit !== undefined;
    };

    const threat = findUncoveredThreat(sim);
    if (threat) {
      const helper = maxBy(
        state.units.filter((u) => isFree(u) && !hasTarget(sim, u)),
        (u) => -chebyshevDist(u.data.gx, u.data.gy, threat.gx, threat.gy),
      );
      if (helper && moveIntoReach(sim, helper, threat)) note(helper);
      return;
    }
    if (skill.savesWounded && note(saveWounded(sim, isFree))) return;
    const needed =
      state.ap >= PLENTY_OF_AP || plan.tag === 'blink'
        ? THREAT_RESERVE
        : THREAT_RESERVE + 2;
    if (state.ap > reserve + needed)
      note(attackByMoving(sim, plan, isFree, homes));
  };
}
