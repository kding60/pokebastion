import { CLASS_MINOR_UPGRADE_MAP } from '../../../data/classes';
import { ARTIFACT_CATALOG } from '../../../data/items';
import {
  ENEMY_SPECIES,
  HELD_ITEMS,
  POKEMON_SPECIES,
} from '../../../data/pokemon';
import type { WaveDefinition } from '../../../data/waves';
import type {
  BuildTag,
  HeldItemSpec,
  MovementType,
  PokemonClass,
  StatusKind,
} from '../../../types';
import {
  computeUltPower,
  computeUnitAtk,
  computeUnitAttackIntervalMs,
  computeUnitDef,
  computeUnitMaxHp,
  computeUnitRange,
} from '../../combat';
import { DEFAULT_BUILD_RULES } from '../../effects';
import {
  type AllyPick,
  type BuildEffect,
  type BuildRules,
  type EffectAction,
  type EffectCondition,
  type EnemyPick,
  isTriggered,
  type ModEffect,
  type TriggeredEffect,
} from '../../effectTypes';
import { getSpeciesKit, type SpeciesKit } from '../../kits';
import { getBranchSpec, getUltChargeMult } from '../../rules';
import { REACTION_TUNING, STATUS_SPECS } from '../../status';
import {
  computeTypeEffectiveness,
  getSpeciesAttackType,
  getSpeciesTypes,
  type PokemonElementType,
} from '../../typeChart';
import { getGroupHp } from './shared';

/**
 * What a Pokémon is worth, as an estimate of the damage per second it adds to
 * the coming waves. The numbers come from the game's own data (stats, kits and
 * `BuildEffect`s) and from rough guesses of how often things happen, which any
 * experienced player has too. They only have to rank options, not be right.
 */

/** A Pokémon on the team, or one it could become. */
export interface Loadout {
  speciesId: string;
  branchId: string | null;
  heldItems: string[];
}

/** One kind of enemy of the coming waves. */
interface Foe {
  types: readonly PokemonElementType[];
  movement: MovementType;
  isBoss: boolean;
  /** Share of all HP to come. */
  share: number;
}

/** What estimates assume about the run around the Pokémon. */
export interface Outlook {
  foes: readonly Foe[];
  /** Enemies within a tile or so of each other. */
  density: number;
  upgrades: string[];
  artifacts: string[];
  potentialOf: (speciesId: string) => number;
  /** The build decides how often units move and enemies hit walls. */
  tag: BuildTag | null;
  /** How likely an enemy has each status, from everyone on the team. */
  statusOdds: Partial<Record<StatusKind, number>>;
}

/** Seconds of fighting in a wave. */
const WAVE_SEC = 45;
/** Damage per second and per Ult of a typical teammate. */
const ALLY_DPS = 32;
const ALLY_ULT = 140;
/** Damage that healing 1 HP or stopping an enemy for a second is worth. */
const DAMAGE_PER_HP = 0.3;
const DAMAGE_PER_STUN_SEC = 14;
/** How much of a wave a range covers. Melee units also hold enemies up. */
const REACH = [0.3, 0.4, 0.45, 1, 1.5, 1.7];
/** HP a wave takes off a unit, by range: how fragile it may be. */
const EXPOSURE = [260, 260, 170, 90, 70, 60];

const byRange = (table: readonly number[], range: number): number =>
  table[Math.min(table.length - 1, Math.max(0, Math.round(range)))];

/** Later waves count less: the plan may change until then. */
const FORESIGHT = [1, 0.8, 0.6, 0.45, 0.35];

export function getFoes(
  waves: readonly WaveDefinition[],
  fromWave: number,
): Foe[] {
  const foes: Foe[] = [];
  let total = 0;
  FORESIGHT.forEach((weight, i) => {
    for (const group of waves[fromWave - 1 + i]?.spawns ?? []) {
      const spec = ENEMY_SPECIES[group.speciesId];
      const share = weight * getGroupHp(group);
      total += share;
      foes.push({
        types: getSpeciesTypes(group.speciesId),
        movement: spec.movementType,
        isBoss: Boolean(group.isBoss),
        share,
      });
    }
  });
  return foes.map((foe) => ({ ...foe, share: foe.share / Math.max(1, total) }));
}

// --- Effects -----------------------------------------------------------------

/** Everything about one loadout that its effects are priced with. */
interface Profile {
  atk: number;
  /** Damage of an average basic attack to an average enemy. */
  hit: number;
  hitsPerSec: number;
  ultsPerSec: number;
  range: number;
  maxHp: number;
  element: PokemonElementType;
  classes: readonly PokemonClass[];
  rules: BuildRules;
  outlook: Outlook;
  /** Stacks per second it applies, filled in while pricing effects. */
  stacksPerSec: Partial<Record<StatusKind, number>>;
}

function countEnemies(to: EnemyPick, density: number): number {
  switch (to.pick) {
    case 'around':
      return 1 + (density - 1) * to.radius;
    case 'others':
      return (density - 1) * to.radius;
    case 'aroundSelf':
      return density * 0.5 * to.radius;
    case 'chain':
      return Math.min(to.count, density);
    default:
      return 1;
  }
}

function countAllies(to: AllyPick | undefined): number {
  switch (to?.pick) {
    case 'neighbours':
      return 1.8;
    case 'allies':
      return 2.6;
    default:
      return 1;
  }
}

function getOdds(when: readonly EffectCondition[], p: Profile): number {
  const { statusOdds, tag, density } = p.outlook;
  const anyStatus =
    1 - Object.values(statusOdds).reduce((q, x) => q * (1 - x), 1);
  let odds = 1;
  for (const c of when) {
    switch (c.if) {
      case 'targetHas':
        odds *= (statusOdds[c.status] ?? 0) * ((c.stacks ?? 1) > 3 ? 0.5 : 1);
        break;
      case 'targetAnyStatus':
        odds *= anyStatus;
        break;
      case 'targetSlowed':
        odds *= 0.5;
        break;
      case 'targetHpBelow':
        odds *= c.pct;
        break;
      case 'targetFarther':
        odds *= p.range > c.tiles ? 0.4 : p.range === c.tiles ? 0.2 : 0;
        break;
      case 'selfHpBelow':
        odds *= 0.3;
        break;
      case 'selfHpFull':
        odds *= p.range >= 3 ? 0.6 : 0.3;
        break;
      case 'nextTo':
        odds *= c.what === 'wall' ? (tag === 'fortress' ? 0.8 : 0.15) : 0.2;
        break;
      case 'stationary':
        odds *= tag === 'blink' ? 0.5 : 0.8;
        break;
      case 'empowered':
        odds *= tag === 'blink' ? 0.4 : 0.15;
        break;
      case 'crit':
        odds *= 0.25;
        break;
      case 'byUlt':
        odds *= 0.25;
        break;
      case 'byMelee':
        odds *= 0.6;
        break;
      case 'targetsHit':
        odds *= density >= c.min ? 0.7 : 0.35;
        break;
    }
  }
  return odds;
}

/** How often the trigger's event happens to this Pokémon each second. */
function getEventRate(effect: TriggeredEffect, p: Profile): number {
  const { tag, statusOdds } = p.outlook;
  const isShared = effect.who === 'ally' || effect.who === 'any';
  const moves = tag === 'blink' ? 0.09 : 0.03;
  switch (effect.on) {
    case 'hit':
      return isShared ? 4 : p.hitsPerSec;
    case 'kill':
      return isShared ? 0.45 : 0.1;
    case 'moved':
      return isShared ? moves * 2.5 : moves;
    case 'ultCast':
      return isShared ? 0.25 : p.ultsPerSec;
    case 'damaged':
      return p.range <= 2 ? 0.5 : 0.12;
    case 'statusDamage':
      return (statusOdds.poison ?? 0) + (statusOdds.burn ?? 0) > 0 ? 0.8 : 0;
    case 'reaction':
      return getReactionRate(effect, p);
    case 'structureHit':
      return tag === 'fortress' ? 0.7 : 0.12;
    case 'structureBroken':
      return tag === 'fortress' ? 0.08 : 0.02;
    case 'interval':
      return 1000 / Math.max(250, effect.everyMs ?? 5000);
    default:
      return 1 / WAVE_SEC;
  }
}

function getReactionRate(
  { reaction, who }: TriggeredEffect,
  p: Profile,
): number {
  const { burn = 0, poison = 0, soaked = 0, chill = 0 } = p.outlook.statusOdds;
  const team = who === 'ally' || who === 'any' ? 2 : 1;
  switch (reaction) {
    case 'conduct':
      return conducts(p) ? team * p.hitsPerSec * soaked * 0.8 : 0;
    case 'combust':
      return team * 0.25 * burn * poison;
    case 'steam':
      return team * 0.3 * burn * soaked;
    case 'freeze':
    case 'shatter':
      return team * 0.12 * chill;
    default:
      return 0.15 * (soaked + burn * poison + chill);
  }
}

function conducts(p: Profile): boolean {
  return p.element === 'Electric' || p.rules.conductAny > 0;
}

/** Damage one use of the action is worth. */
function priceAction(action: EffectAction, p: Profile): number {
  const { density } = p.outlook;
  switch (action.do) {
    case 'damage': {
      const {
        atk = 0,
        damage = 0,
        structureHp = 0,
        atkPerTile = 0,
      } = action.amount;
      const each =
        p.atk * (atk + atkPerTile * 3) + p.hit * damage + 80 * structureHp;
      return each * countEnemies(action.to, density) * 0.9;
    }
    case 'status':
      // Priced by `priceStatuses` from the rate, which knows the caps.
      return 0;
    case 'slow':
      return (
        (action.ms / 1000) *
        DAMAGE_PER_STUN_SEC *
        0.3 *
        countEnemies(action.to, density)
      );
    case 'stun':
      return (
        (action.ms / 1000) *
        DAMAGE_PER_STUN_SEC *
        countEnemies(action.to, density)
      );
    case 'push':
      return (
        Math.abs(action.tiles) * 6 * countEnemies(action.to, density) * 0.7
      );
    case 'spread':
      return p.atk * action.share * 3 * STATUS_SPECS.poison.powerRatio * 6;
    case 'detonate':
      return p.atk * STATUS_SPECS.poison.powerRatio * action.tiles * 6 * 0.7;
    case 'heal':
      return (
        ((action.maxHp ?? 0) * p.maxHp + (action.damage ?? 0) * p.hit) *
        DAMAGE_PER_HP *
        countAllies(action.to)
      );
    case 'shield':
      return action.maxHp * p.maxHp * DAMAGE_PER_HP * countAllies(action.to);
    case 'charge':
      return (
        (action.amount / 90) *
        ALLY_ULT *
        countAllies(action.to) *
        (action.per ? 2.5 : 1)
      );
    case 'freeUlt':
      return ALLY_ULT * action.power;
    case 'ap':
      return action.amount * (p.outlook.tag === 'blink' ? 45 : 15);
    case 'gold':
      return action.amount * 6;
    case 'empower':
      return (
        action.hits *
        action.pct *
        (action.to ? ALLY_DPS * countAllies(action.to) : p.hit) *
        0.85
      );
    case 'buff': {
      const sec = Math.min(WAVE_SEC / 2, (action.ms ?? 20000) / 1000);
      const share = action.stat === 'def' ? action.pct * 0.3 : action.pct;
      const dps =
        action.to.pick === 'self'
          ? p.hit * p.hitsPerSec
          : ALLY_DPS * countAllies(action.to);
      return share * sec * dps * 0.8;
    }
    case 'readyAttack':
      return p.hit * 0.8;
    case 'hazard':
      return p.atk * 2;
    case 'repair':
    case 'rebuild':
      return p.outlook.tag === 'fortress' ? 12 : 2;
  }
}

function priceTrigger(effect: TriggeredEffect, p: Profile): number {
  let rate = getEventRate(effect, p) * getOdds(effect.when ?? [], p);
  rate /= effect.everyN ?? 1;
  if (effect.cooldownMs) rate = Math.min(rate, 1000 / effect.cooldownMs);
  if (effect.perWave) rate = Math.min(rate, effect.perWave / WAVE_SEC);
  let value = 0;
  for (const action of effect.do) {
    value += priceAction(action, p);
    if (action.do === 'status') {
      const targets = Math.min(4, countEnemies(action.to, p.outlook.density));
      p.stacksPerSec[action.status] =
        (p.stacksPerSec[action.status] ?? 0) + rate * action.stacks * targets;
    }
  }
  return rate * value;
}

/** Statuses and the reactions they feed, in damage per second. */
function priceStatuses(p: Profile): number {
  const { rules, atk, stacksPerSec: rate, outlook } = p;
  const { statusOdds, density } = outlook;
  const longer = 1 + rules.statusDurationPct * 0.4;
  let dps = 0;
  if (rate.burn) {
    const cap = rules.burnMaxStacks * 0.1 * 1.5;
    dps +=
      atk * Math.min(cap, rate.burn * 0.35 * longer) * (1 + rules.burnPowerPct);
  }
  if (rate.poison) {
    const perTile = STATUS_SPECS.poison.powerRatio * (1 + rules.poisonPowerPct);
    const pace =
      rules.poisonIdleMs < DEFAULT_BUILD_RULES.poisonIdleMs ? 1.35 : 1;
    const cap = rules.poisonMaxStacks * 1.6;
    dps += atk * perTile * pace * Math.min(cap, rate.poison * 6.5 * longer);
  }
  const { burn = 0, poison = 0, soaked = 0, chill = 0 } = statusOdds;
  if ((rate.burn || rate.poison) && burn * poison > 0) {
    dps +=
      atk *
      0.09 *
      REACTION_TUNING.combustTiles *
      (5 + (rules.combustRadius - 1) * 2) *
      (1 + rules.combustPct) *
      (1 + rules.combustKeep * 0.4) *
      0.08;
  }
  // A soaker is worth what the team's Electric hits make of it.
  if (rate.soaked) dps += outlook.tag === 'storm' ? 7 : 2.5;
  if (conducts(p)) {
    const reach =
      1 + (rules.conductRadius - REACTION_TUNING.conductRadius) * 0.12;
    dps +=
      p.hit *
      p.hitsPerSec *
      soaked *
      (rules.conductPct +
        (rules.conductPct * (1 + rules.chainPct) * reach +
          rules.conductShock * 0.12) *
          (density - 1) *
          0.65);
  }
  if (rate.shock) dps += Math.min(1, rate.shock) * 3;
  if (rate.chill) {
    dps += Math.min(1.5, rate.chill) * (3 + (5 - rules.freezeStacks) * 1.5);
    dps +=
      (rules.shatterPct - REACTION_TUNING.shatterPct) * p.hit * 0.1 * chill;
  }
  return dps;
}

function sumRules(mods: readonly ModEffect[]): BuildRules {
  const rules = { ...DEFAULT_BUILD_RULES };
  for (const mod of mods) {
    if (mod.mod !== 'rule') continue;
    if (mod.rule === 'freezeStacks' || mod.rule === 'poisonIdleMs') {
      rules[mod.rule] = Math.min(rules[mod.rule], mod.value);
    } else {
      rules[mod.rule] += mod.value;
    }
  }
  return rules;
}

/** Average of a counted modifier such as "+7% per enemy within 1 tile". */
function getModPct(mod: ModEffect, p: Profile): number {
  if (mod.mod !== 'damage' && mod.mod !== 'stat') return 0;
  const each = mod.pct ?? 0;
  let count = 1;
  const { statusOdds, density, tag } = p.outlook;
  switch (mod.count?.per) {
    case 'adjacentWalls':
      count = tag === 'fortress' ? 2.5 : 0.2;
      break;
    case 'enemiesWithin':
      count = (p.range <= 1 ? density : density * 0.4) * mod.count.radius;
      break;
    case 'targetStacks':
      count = (statusOdds[mod.count.status] ?? 0) * 4;
      break;
    case 'targetStatuses':
      count = Object.values(statusOdds).reduce((sum, x) => sum + x, 0);
      break;
    case 'targetDistance':
      count = p.range * 0.7;
      break;
  }
  return (
    Math.min(mod.max ?? Infinity, each * count) * getOdds(mod.when ?? [], p)
  );
}

// --- Units -------------------------------------------------------------------

/** Items whose `special` is code: what it multiplies damage and staying power by. */
const SPECIAL_WORTH: Partial<
  Record<NonNullable<HeldItemSpec['special']>, readonly [number, number]>
> = {
  bloodthirsty: [1.1, 1],
  storm_conductor: [1.15, 1],
  guardian_charm: [1, 1.12],
  oran_emergency_heal: [1, 1.15],
  first_strike_haste: [1.02, 1],
  expert_belt: [1.1, 1],
  rocky_helmet_thorns: [1.04, 1],
  shell_bell_lifesteal: [1, 1.2],
  scope_lens_crit: [1.16, 1],
  leftovers_regen: [1, 1.2],
  life_orb_recoil: [1, 0.8],
  kings_rock_flinch: [1.06, 1.05],
  weakness_policy_surge: [1.12, 1],
  focus_sash_endure: [1, 1.35],
  adamant_boss_slayer: [1.14, 1],
  lustrous_bastion: [1.03, 1.1],
};

function collectEffects(
  { speciesId, branchId, heldItems }: Loadout,
  classes: readonly PokemonClass[],
  { upgrades, artifacts }: Outlook,
): BuildEffect[] {
  const effects: BuildEffect[] = [
    ...(getSpeciesKit(speciesId).effects ?? []),
    ...(getBranchSpec(speciesId, branchId)?.effects ?? []),
    ...heldItems.flatMap((id) => HELD_ITEMS[id]?.effects ?? []),
  ];
  for (const id of upgrades) {
    const upgrade = CLASS_MINOR_UPGRADE_MAP[id];
    if (upgrade && classes.includes(upgrade.targetClass)) {
      effects.push(...(upgrade.effects ?? []));
    }
  }
  for (const id of artifacts) {
    const relic = ARTIFACT_CATALOG[id];
    if (!relic?.targetClass || classes.includes(relic.targetClass)) {
      effects.push(...(relic?.effects ?? []));
    }
  }
  return effects;
}

/** Basic attack damage multiplier from the kit's own modifiers. */
function getKitDamageMult(kit: SpeciesKit, { foes, density }: Outlook): number {
  let mult = 1;
  if (kit.critEveryN) mult += ((kit.critMult ?? 1.75) - 1) / kit.critEveryN;
  mult *= 1 + (kit.statusBonusDmgPct ?? 0) * 0.6;
  mult *= 1 + (kit.executeBonusDmgPct ?? 0) * 0.5;
  mult *= 1 + (kit.armorPiercePct ?? 0) * 0.6;
  mult *= 1 + (kit.stationaryAtkPct ?? 0) * 0.8;
  mult *= 1 + (kit.packAtkPerAllyPct ?? 0) * 1.5;
  mult *= 1 + (kit.soloAtkPct ?? 0) * 0.2;
  const flying = foes
    .filter((f) => f.movement === 'fly')
    .reduce((sum, f) => sum + f.share, 0);
  mult *= 1 + (kit.antiAirBonusPct ?? 0) * flying;
  if (kit.onHitChain) {
    const { dmgRatio, targets } = kit.onHitChain;
    mult += dmgRatio * Math.min(targets, density) * 0.75;
  }
  if (kit.onHitSplash) mult += kit.onHitSplash.dmgRatio * (density - 1);
  return mult;
}

/** Damage of one Ult, over everyone it hits. */
function getUltWorth(
  { speciesId }: Loadout,
  kit: SpeciesKit,
  atk: number,
  typeMult: number,
  outlook: Outlook,
): number {
  const { density } = outlook;
  const spec = POKEMON_SPECIES[speciesId];
  const isHeal = kit.ultMode === 'heal_aoe';
  const powerMult =
    kit.ultPowerMult ??
    (kit.ultMode === 'sniper' ? 2.3 : kit.ultMode === 'chain_storm' ? 1.15 : 1);
  const power = computeUltPower(
    atk,
    1,
    isHeal,
    outlook.potentialOf(speciesId),
    spec.subclass,
    powerMult,
  );
  const area = ((kit.ultRadius ?? 1.5) / 1.5) ** 1.3;
  let worth: number;
  if (isHeal) worth = power * 1.6 * DAMAGE_PER_HP;
  else if (kit.ultMode === 'sniper') worth = power * typeMult * 0.75;
  else if (kit.ultMode === 'chain_storm') {
    worth = power * typeMult * (1 + 0.65 * Math.min(4, density * 1.3));
  } else if (kit.ultMode === 'hazard') {
    worth = power * typeMult * density * 0.65 + atk * 5;
  } else worth = power * typeMult * density * 1.2 * area;
  const control = (kit.ultStunMs ?? 0) + (kit.ultSlowMs ?? 0) * 0.3;
  worth += (control / 1000) * DAMAGE_PER_STUN_SEC * density;
  if (kit.ultKnockback) worth += 12 * density;
  return worth;
}

interface Study {
  profile: Profile;
  effects: BuildEffect[];
  mods: ModEffect[];
  typeMult: number;
  /** Staying power from items, as a multiplier. */
  staying: number;
}

/** Stats and effects of a loadout, before anything is added up. */
function study(loadout: Loadout, outlook: Outlook): Study {
  const { speciesId, branchId } = loadout;
  const { upgrades, artifacts, foes } = outlook;
  const heldItems = loadout.heldItems;
  const spec = POKEMON_SPECIES[speciesId];
  const kit = getSpeciesKit(speciesId);
  const potential = outlook.potentialOf(speciesId);
  const classes = spec.secondaryClass
    ? [spec.pokeClass, spec.secondaryClass]
    : [spec.pokeClass];
  const element = getSpeciesAttackType(speciesId);
  const effects = collectEffects(loadout, classes, outlook);
  const mods = effects.filter((e): e is ModEffect => !isTriggered(e));

  let typeMult = 0;
  for (const { types, share } of foes) {
    typeMult += share * computeTypeEffectiveness(element, types).multiplier;
  }
  let damageMult = getKitDamageMult(kit, outlook);
  let staying = 1;
  for (const id of heldItems) {
    const special = HELD_ITEMS[id]?.special;
    const [damage, life] = (special && SPECIAL_WORTH[special]) || [1, 1];
    damageMult *= damage;
    staying *= life;
  }
  const atk = computeUnitAtk(
    speciesId,
    upgrades,
    false,
    branchId,
    heldItems,
    potential,
  );
  const intervalMs = computeUnitAttackIntervalMs(
    speciesId,
    branchId,
    heldItems,
    upgrades,
    potential,
  );
  const range = computeUnitRange(
    speciesId,
    branchId,
    upgrades,
    potential,
    undefined,
    heldItems,
  );
  const hitsPerSec =
    (1000 / intervalMs) * (1 + (kit.atkSpdBonusPct ?? 0)) * 0.8;
  const chargePerSec =
    (hitsPerSec * 15 + 2) *
    (1 + (kit.ultChargeBonusPct ?? 0)) *
    getUltChargeMult(speciesId, upgrades, artifacts, heldItems);
  const profile: Profile = {
    atk,
    hit: atk * typeMult * damageMult,
    hitsPerSec,
    ultsPerSec: chargePerSec / spec.ultMax,
    range,
    maxHp: computeUnitMaxHp(
      speciesId,
      upgrades,
      branchId,
      heldItems,
      potential,
    ),
    element,
    classes,
    rules: sumRules(mods),
    outlook,
    stacksPerSec: {},
  };
  return { profile, effects, mods, typeMult, staying };
}

/** Estimated worth of a Pokémon in damage per second, with this loadout. */
export function estimateUnit(loadout: Loadout, outlook: Outlook): number {
  const { speciesId, branchId, heldItems } = loadout;
  const { upgrades } = outlook;
  const kit = getSpeciesKit(speciesId);
  const potential = outlook.potentialOf(speciesId);
  const { profile, effects, mods, typeMult, ...rest } = study(loadout, outlook);
  const { atk, range, hitsPerSec } = profile;
  let { staying } = rest;

  let defPct = 0;
  let boost = 1;
  for (const mod of mods) {
    if (mod.mod === 'guard' || mod.mod === 'thorns') {
      staying *= outlook.tag === 'fortress' ? 1.12 : 1.02;
    } else if (mod.mod === 'damage') {
      boost += getModPct(mod, profile);
    } else if (mod.mod === 'stat') {
      const pct = getModPct(mod, profile);
      if (mod.stat === 'def') defPct += pct + (mod.flat ?? 0) * 0.02;
      else boost += pct;
    }
  }
  profile.hit *= boost;

  const basic = profile.hit * hitsPerSec;
  const ult =
    getUltWorth(loadout, kit, atk, typeMult, outlook) * profile.ultsPerSec;
  let dps = basic + ult * boost;
  for (const effect of effects) {
    if (isTriggered(effect)) dps += priceTrigger(effect, profile);
  }
  dps += priceStatuses(profile);
  dps += ((kit.onHitSlowMs ?? 0) / 1000) * 1.2;
  if (kit.passiveHazardKind) dps += (atk * 2) / 9;

  const def = computeUnitDef(
    speciesId,
    branchId,
    heldItems,
    upgrades,
    potential,
  );
  const life =
    profile.maxHp *
    (1 + def * 0.04) *
    (1 + defPct) *
    (1 + (kit.stationaryDrPct ?? 0)) *
    staying *
    (1 + (kit.onHitLifestealPct ?? 0) * 2);
  const uptime = life / (life + byRange(EXPOSURE, range));
  const auras =
    ((kit.auraAtkPct ?? 0) +
      (kit.auraSpdPct ?? 0) +
      (kit.auraDefPct ?? 0) * 0.3) *
      ALLY_DPS *
      2.2 +
    (kit.auraRegenPerSec ?? 0) * 2.5 * DAMAGE_PER_HP * 2;
  const holding = range <= 1 ? life * 0.012 : 0;
  return dps * byRange(REACH, range) * uptime + auras + holding;
}

/** Damage one combat move is worth through the Pokémon's own effects. */
export function estimateMove(loadout: Loadout, outlook: Outlook): number {
  const { profile, effects } = study(loadout, outlook);
  let worth = 0;
  for (const effect of effects) {
    if (!isTriggered(effect) || effect.on !== 'moved') continue;
    if (effect.who === 'ally') continue;
    for (const action of effect.do) worth += priceAction(action, profile);
  }
  return worth;
}

/** How likely enemies have each status with this team, for its other members. */
export function getStatusOdds(
  loadouts: readonly Loadout[],
  artifacts: readonly string[] = [],
): Partial<Record<StatusKind, number>> {
  const missing: Partial<Record<StatusKind, number>> = {};
  const addAll = (effects: readonly BuildEffect[], share: number): void => {
    for (const effect of effects) {
      if (!isTriggered(effect)) continue;
      const rarity =
        effect.on === 'hit' ? 1 / Math.sqrt(effect.everyN ?? 1) : 0.4;
      for (const action of effect.do) {
        if (action.do !== 'status') continue;
        missing[action.status] =
          (missing[action.status] ?? 1) * (1 - share * rarity);
      }
    }
  };
  for (const { speciesId, branchId, heldItems } of loadouts) {
    addAll(getSpeciesKit(speciesId).effects ?? [], 0.45);
    addAll(getBranchSpec(speciesId, branchId)?.effects ?? [], 0.45);
    for (const id of heldItems) addAll(HELD_ITEMS[id]?.effects ?? [], 0.3);
  }
  for (const id of artifacts) {
    addAll(ARTIFACT_CATALOG[id]?.effects ?? [], 0.3);
  }
  const odds: Partial<Record<StatusKind, number>> = {};
  for (const [kind, q] of Object.entries(missing)) {
    odds[kind as StatusKind] = 1 - q;
  }
  return odds;
}
