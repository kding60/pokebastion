import type { HazardKind, PokemonClass, StatusKind } from '../types';
import type {
  AllyPick,
  BuildEffect,
  BuildRules,
  EffectAction,
  EffectCondition,
  EnemyPick,
  ModEffect,
  StatCounter,
  TriggeredEffect,
} from './effectTypes';
import { isTriggered } from './effectTypes';
import { STATUS_SPECS, STATUS_TUNING } from './status';

/**
 * Writes card text from effect data. Because every description is generated,
 * the text on a card is always what the resolver does.
 */

export const pct = (value: number): string =>
  `${Number((value * 100).toFixed(1))}%`;
export const sec = (ms: number): string => `${Number((ms / 1000).toFixed(2))}s`;
export const tiles = (n: number): string =>
  `${n} ${n === 1 ? 'tile' : 'tiles'}`;
export const ordinal = (n: number): string =>
  n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
export const HAZARD_NAMES: Record<HazardKind, string> = {
  stealth_rock: 'Stealth Rock',
  spikes: 'Spikes',
  toxic_spikes: 'Toxic Spikes',
  sticky_web: 'a Sticky Web',
};

const statusName = (kind: StatusKind): string => STATUS_SPECS[kind].name;
const adjective = (kind: StatusKind): string => STATUS_SPECS[kind].adjective;
const upperFirst = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);
const lowerFirst = (text: string): string =>
  text.charAt(0).toLowerCase() + text.slice(1);
const joinAnd = (parts: string[]): string =>
  parts.length <= 1
    ? (parts[0] ?? '')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;

interface TextContext {
  /** Sentence subject: "it", "a Pokémon", "a Brawler". */
  subject: string;
  /** Plural owner for class upgrades: "Brawlers". */
  owner: string | null;
  relic: boolean;
}

function conditionOnTarget(c: EffectCondition): string | null {
  switch (c.if) {
    case 'targetHas':
      return c.stacks && c.stacks > 1
        ? `with ${c.stacks}+ ${statusName(c.status)}`
        : `that is ${adjective(c.status)}`;
    case 'targetAnyStatus':
      return 'with any status';
    case 'targetSlowed':
      return 'that is slowed';
    case 'targetHpBelow':
      return `below ${pct(c.pct)} HP`;
    case 'targetFarther':
      return `at least ${tiles(c.tiles)} away`;
    default:
      return null;
  }
}

function conditionOnSelf(c: EffectCondition): string | null {
  switch (c.if) {
    case 'selfHpBelow':
      return `below ${pct(c.pct)} HP`;
    case 'selfHpFull':
      return 'at full HP';
    case 'nextTo':
      return `next to ${c.what === 'wall' ? 'a wall' : 'water'}`;
    case 'stationary':
      return `standing still for ${sec(c.ms)}`;
    default:
      return null;
  }
}

function describeWhere(conditions: readonly EffectCondition[]): string {
  const parts = conditions
    .map(conditionOnTarget)
    .filter((p): p is string => p !== null);
  return parts.length > 0 ? ` ${parts.join(' and ')}` : '';
}

function whilePrefix(conditions: readonly EffectCondition[]): string {
  const parts = conditions
    .map(conditionOnSelf)
    .filter((p): p is string => p !== null);
  if (parts.length === 0) return '';
  const word = conditions.some((c) => c.if === 'stationary')
    ? 'After'
    : 'While';
  return `${word} ${parts.join(' and ')}`;
}

function eventPlace(effect: TriggeredEffect): string {
  switch (effect.on) {
    case 'hit':
      return 'the target';
    case 'kill':
      return 'the kill';
    case 'moved':
      return 'where it lands';
    case 'ultCast':
      return "the Ult's target";
    case 'structureHit':
    case 'structureBroken':
      return 'the structure';
    case 'reaction':
    case 'statusDamage':
      return 'that enemy';
    default:
      return 'it';
  }
}

function describeEnemies(pick: EnemyPick, effect: TriggeredEffect): string {
  const place = eventPlace(effect);
  switch (pick.pick) {
    case 'target':
      return effect.on === 'damaged' || effect.on === 'structureHit'
        ? 'the attacker'
        : effect.on === 'hit'
          ? 'the target'
          : 'that enemy';
    case 'around':
      return `every enemy within ${tiles(pick.radius)} of ${place}`;
    case 'others':
      return effect.on === 'kill'
        ? `every enemy within ${tiles(pick.radius)} of ${place}`
        : `every other enemy within ${tiles(pick.radius)} of ${place}`;
    case 'aroundSelf':
      return `every enemy within ${tiles(pick.radius)} of it`;
    case 'chain':
      return `${pick.count} more ${pick.count === 1 ? 'enemy' : 'enemies'} within ${tiles(pick.radius)}`;
    case 'strongest':
      return `the strongest enemy within ${tiles(pick.radius)}`;
  }
}

function describeAllies(pick: AllyPick): string {
  switch (pick.pick) {
    case 'self':
      return 'it';
    case 'actor':
      return 'that ally';
    case 'neighbours':
      return `every ally within ${tiles(pick.radius)}`;
    case 'allies':
      return `itself and every ally within ${tiles(pick.radius)}`;
    case 'mostCharged':
      return `the ally within ${tiles(pick.radius)} closest to a full Ult`;
    case 'lowestHp':
      return `the weakest ally within ${tiles(pick.radius)}`;
  }
}

const reflexive = (pick: AllyPick): string =>
  pick.pick === 'self' ? 'itself' : describeAllies(pick);

/**
 * Joins actions into one clause list. Consecutive statuses on the same target
 * share one verb, and a repeated group of enemies becomes "them".
 */
function describeActions(effect: TriggeredEffect): string {
  const parts: string[] = [];
  let lastTarget = '';
  let lastWasStatus = false;
  for (const action of effect.do) {
    const target = isEnemyAction(action)
      ? describeEnemies(action.to, effect)
      : '';
    let text = describeAction(action, effect);
    if (target && target === lastTarget) {
      if (action.do === 'status' && lastWasStatus) {
        const added = `${action.stacks} ${statusName(action.status)}`;
        const previous = parts[parts.length - 1];
        parts[parts.length - 1] = previous.replace(/ to /, ` and ${added} to `);
        continue;
      }
      if (target.startsWith('every')) text = text.replace(target, 'them');
    }
    parts.push(text);
    lastTarget = target;
    lastWasStatus = action.do === 'status';
  }
  return joinAnd(parts);
}

type EnemyAction = Extract<
  EffectAction,
  { do: 'damage' | 'status' | 'slow' | 'stun' | 'push' }
>;
function isEnemyAction(action: EffectAction): action is EnemyAction {
  return ['damage', 'status', 'slow', 'stun', 'push'].includes(action.do);
}

function describeAction(action: EffectAction, effect: TriggeredEffect): string {
  const that = effect.on === 'hit' ? 'the' : 'that';
  switch (action.do) {
    case 'damage': {
      const { atk, damage, structureHp, atkPerTile, perTileMax } =
        action.amount;
      const amounts: string[] = [];
      if (atk) amounts.push(`${pct(atk)} ATK`);
      if (atkPerTile) {
        const max = perTileMax ? ` (max ${pct(atkPerTile * perTileMax)})` : '';
        amounts.push(`${pct(atkPerTile)} ATK per tile travelled${max}`);
      }
      if (damage) amounts.push(`${pct(damage)} of ${that} damage`);
      if (structureHp) amounts.push(`${pct(structureHp)} of its max HP`);
      return `deals ${amounts.join(' plus ')} to ${describeEnemies(action.to, effect)}`;
    }
    case 'status':
      return `applies ${action.stacks} ${statusName(action.status)} to ${describeEnemies(action.to, effect)}`;
    case 'slow':
      return `slows ${describeEnemies(action.to, effect)} by 40% for ${sec(action.ms)}`;
    case 'stun':
      return `stuns ${describeEnemies(action.to, effect)} for ${sec(action.ms)}`;
    case 'push':
      return action.tiles > 0
        ? `knocks ${describeEnemies(action.to, effect)} back ${tiles(action.tiles)}`
        : `pulls ${describeEnemies(action.to, effect)} ${tiles(-action.tiles)} closer`;
    case 'spread':
      return `copies ${action.share >= 1 ? 'its' : `${pct(action.share)} of its`} ${statusName(action.status)} to every enemy within ${tiles(action.radius)}`;
    case 'detonate':
      return `consumes the Poison to deal ${tiles(action.tiles)} of its damage at once`;
    case 'heal': {
      const amount = action.maxHp
        ? `${pct(action.maxHp)} max HP`
        : `${pct(action.damage ?? 0)} of ${that} damage`;
      return `heals ${reflexive(action.to)} for ${amount}`;
    }
    case 'shield':
      return `shields ${reflexive(action.to)} for ${pct(action.maxHp)} max HP (lasts ${sec(action.ms)})`;
    case 'charge': {
      const per = action.per ? ` per ${statusName(action.per)} stack` : '';
      const amount = `${action.amount} Ult charge${per}`;
      return action.to.pick === 'self'
        ? `gains ${amount}`
        : `gives ${describeAllies(action.to)} ${amount}`;
    }
    case 'freeUlt':
      return `makes ${describeAllies({ pick: 'mostCharged', radius: action.radius })} cast its Ult for free at ${pct(action.power)} power`;
    case 'ap':
      return `refunds ${action.amount} AP`;
    case 'gold':
      return `pays ₽${action.amount}`;
    case 'empower': {
      const who = action.to ?? { pick: 'self' };
      const hits =
        action.hits === 1 ? 'next attack' : `next ${action.hits} attacks`;
      const bonus = `(+${pct(action.pct)} damage)`;
      return who.pick === 'self'
        ? `empowers its ${hits} ${bonus}`
        : `empowers the ${hits} of ${describeAllies(who)} ${bonus}`;
    }
    case 'buff': {
      const stat = { speed: 'attack speed', atk: 'ATK', def: 'DEF' }[
        action.stat
      ];
      const time = action.ms ? `for ${sec(action.ms)}` : 'until the wave ends';
      const stacks = action.maxStacks
        ? ` (stacks ${action.maxStacks} times)`
        : '';
      const verb =
        action.to.pick === 'self'
          ? 'gains'
          : `gives ${describeAllies(action.to)}`;
      return `${verb} +${pct(action.pct)} ${stat} ${time}${stacks}`;
    }
    case 'readyAttack':
      return 'attacks again at once';
    case 'hazard': {
      const place =
        action.at === 'path'
          ? `on a path tile within ${tiles(action.radius ?? 1)}`
          : action.at === 'origin'
            ? 'on the tile it left'
            : effect.on === 'hit'
              ? 'under the target'
              : 'on its tile';
      return `leaves ${HAZARD_NAMES[action.kind]} ${place}`;
    }
    case 'repair':
      return action.maxHp
        ? `repairs structures within ${tiles(action.radius)} by ${pct(action.maxHp)} max HP`
        : `repairs the weakest structure within ${tiles(action.radius)} by ${pct(action.damage ?? 0)} of that damage`;
    case 'rebuild':
      return `rebuilds it at ${pct(action.hp)} HP`;
  }
}

function describeTrigger(effect: TriggeredEffect, ctx: TextContext): string {
  const { subject: s, relic } = ctx;
  const when = effect.when ?? [];
  const where = describeWhere(when);
  const isSelf = (effect.who ?? 'self') === 'self';
  const near =
    effect.within !== undefined ? ` within ${tiles(effect.within)}` : '';
  const n = effect.everyN;
  const has = (kind: EffectCondition['if']): boolean =>
    when.some((c) => c.if === kind);

  switch (effect.on) {
    case 'hit': {
      const kind = has('empowered')
        ? 'empowered attack'
        : has('crit')
          ? 'critical hit'
          : 'attack';
      const by = s === 'it' ? '' : ` by ${s}`;
      const against = where ? ` on an enemy${where}` : '';
      return `${n ? `Every ${ordinal(n)}` : 'Each'} ${kind}${by}${against}`;
    }
    case 'kill': {
      const forKiller = effect.do.some(
        (a) => 'to' in a && a.to?.pick === 'self',
      );
      if (isSelf && (!relic || forKiller || has('byUlt') || has('empowered'))) {
        const how = has('byUlt')
          ? ' with its Ult'
          : has('empowered')
            ? ' with an empowered attack'
            : '';
        return `When ${s} kills an enemy${where}${how}`;
      }
      return `When an enemy${where} dies${near || (relic ? '' : ' anywhere')}`;
    }
    case 'moved':
      return isSelf
        ? `When ${s} moves in combat`
        : `When an ally moves in combat${near ? ` to a tile${near}` : ''}`;
    case 'ultCast':
      if (n && relic) return `Every ${ordinal(n)} Ult your team casts`;
      return isSelf
        ? `When ${s} casts its Ult`
        : `When an ally${near} casts its Ult`;
    case 'damaged':
      return `When ${isSelf ? s : `an ally${near}`} is hit${has('byMelee') ? ' in melee' : ''}`;
    case 'statusDamage': {
      const whose = s === 'it' ? 'its' : `${s}'s`;
      const kind = effect.status ? statusName(effect.status) : 'Burn or Poison';
      return `When ${whose} ${kind} deals damage`;
    }
    case 'reaction': {
      if (effect.reaction === 'freeze') {
        return isSelf
          ? `When ${s} freezes an enemy`
          : `When an enemy${near} is frozen`;
      }
      const min = when.find((c) => c.if === 'targetsHit');
      const count = min ? ` that hits ${min.min}+ enemies` : '';
      const what = effect.reaction ? upperFirst(effect.reaction) : 'a reaction';
      return isSelf
        ? `When ${s} causes ${what}${count}`
        : `When any ally causes ${what}${near}${count}`;
    }
    case 'structureHit':
      return `When an enemy hits a structure${near}`;
    case 'structureBroken':
      return `When a structure${near} breaks`;
    case 'interval':
      return `Every ${sec(effect.everyMs ?? 0)}`;
    case 'waveStart':
      return 'At the start of each wave';
    case 'waveEnd':
      return 'At the end of each wave';
    case 'faint':
      return `When ${s} faints`;
  }
}

function describeTriggered(effect: TriggeredEffect, ctx: TextContext): string {
  const trigger = describeTrigger(effect, ctx);
  const lead = whilePrefix(effect.when ?? []);
  const actions = describeActions(effect);
  // "Each attack applies ..." is one clause. Everything else uses a comma.
  const isHit = effect.on === 'hit';
  const joiner = isHit ? ' ' : ', ';
  const opening = !lead
    ? trigger
    : isHit
      ? `${lead}, ${lowerFirst(trigger)}`
      : `${trigger} ${lowerFirst(lead)}`;
  const each = ctx.relic && !effect.teamCount ? ' per Pokémon' : '';
  let text = `${opening}${joiner}${actions}.`;
  if (effect.perWave) {
    text +=
      effect.perWave === 1
        ? ` Once per wave${each}.`
        : ` Up to ${effect.perWave} times per wave${each}.`;
  }
  if (effect.cooldownMs) {
    text += ` At most once every ${sec(effect.cooldownMs)}.`;
  }
  return text;
}

function describeCount(count: StatCounter | undefined): string {
  if (!count) return '';
  switch (count.per) {
    case 'adjacentWalls':
      return ' per wall next to it';
    case 'enemiesWithin':
      return ` per enemy within ${tiles(count.radius)}`;
    case 'targetStacks':
      return ` per ${statusName(count.status)} stack on the target`;
    case 'targetStatuses':
      return ' per different status on the target';
    case 'targetDistance':
      return ' per tile between it and the target';
  }
}

/** `{Its}` becomes "Its", "Blasters'" or nothing for a whole team. */
const RULE_TEXT: Record<keyof BuildRules, (value: number) => string> = {
  burnMaxStacks: (v) => `{Its} Burn can stack ${v} higher.`,
  poisonMaxStacks: (v) => `{Its} Poison can stack ${v} higher.`,
  burnPowerPct: (v) => `{Its} Burn deals +${pct(v)} damage.`,
  poisonPowerPct: (v) => `{Its} Poison deals +${pct(v)} damage.`,
  statusDurationPct: (v) => `{Its} statuses last ${pct(v)} longer.`,
  soakDurationPct: (v) => `{Its} Soaked lasts ${pct(v)} longer.`,
  freezeStacks: (v) => `{Its} Chill freezes at ${v} stacks.`,
  conductRadius: (v) => `{Its} Conduct reaches ${tiles(v)} farther.`,
  conductPct: (v) =>
    `{Its} Conduct arcs deal another ${pct(v)} of the hit's damage.`,
  conductShock: (v) => `{Its} Conduct arcs apply ${v} Shock.`,
  conductAny: () => '{Its} hits Conduct as if they were Electric.',
  combustRadius: (v) => `{Its} Combust reaches ${tiles(v)} farther.`,
  combustPct: (v) => `{Its} Combust deals +${pct(v)} damage.`,
  combustKeep: (v) => `{Its} Combust leaves ${pct(v)} of the Poison in place.`,
  steamKeepsSoaked: () => '{Its} Steam leaves Soaked in place.',
  shatterPct: (v) =>
    `{Its} Shatter deals another ${pct(v)} of the hit's damage.`,
  overflowPct: (v) =>
    `When {its} Ult is full, ${pct(v)} of any extra charge is split between allies within 2 tiles.`,
  overflowRadius: (v) => `{Its} overflow reaches ${tiles(v)} farther.`,
  chainPct: (v) => `{Its} chains and Conduct arcs deal +${pct(v)} damage.`,
  poisonIdleMs: (v) =>
    `Poison hurts enemies that stand still every ${sec(v)} instead of every ${sec(STATUS_TUNING.poisonIdleMs)}.`,
  structureShare: (v) =>
    `${pct(v)} of the damage to a wall is split between the walls touching it.`,
};

function describeMod(mod: ModEffect, ctx: TextContext): string {
  const { owner, relic, subject } = ctx;
  switch (mod.mod) {
    case 'rule': {
      const text = RULE_TEXT[mod.rule](mod.value);
      const whose = owner ? `${owner}'` : 'Its';
      return upperFirst(
        relic && !owner
          ? text.replace('{Its} ', '').replace('{its} Ult', "a Pokémon's Ult")
          : text
              .replace('{Its}', whose)
              .replace('{its}', owner ? `${subject}'s` : 'its'),
      );
    }
    case 'guard': {
      const near =
        mod.radius !== undefined
          ? ` within ${tiles(mod.radius)}${owner ? ` of ${owner}` : ''}`
          : '';
      return mod.redirect
        ? `Takes ${pct(mod.pct)} of the damage dealt to ${mod.covers}${near} in their place.`
        : `${upperFirst(mod.covers)}${near} take ${pct(mod.pct)} less damage.`;
    }
    case 'thorns': {
      const near =
        mod.radius !== undefined ? ` within ${tiles(mod.radius)}` : '';
      return `Structures${near} deal ${pct(mod.pct)} of every hit back to the attacker.`;
    }
  }

  const when = mod.when ?? [];
  const flat = mod.mod === 'stat' ? mod.flat : undefined;
  const value = flat ?? mod.pct ?? 0;
  const show = (v: number): string =>
    `${v < 0 ? '-' : '+'}${flat !== undefined ? Math.abs(v) : pct(Math.abs(v))}`;
  const stat =
    mod.mod === 'damage'
      ? 'damage'
      : { atk: 'ATK', def: 'DEF', speed: 'attack speed', range: 'range' }[
          mod.stat
        ];
  const where = describeWhere(when);
  const against = where ? ` against an enemy${where}` : '';
  const kind = when.some((c) => c.if === 'empowered')
    ? ' on empowered attacks'
    : when.some((c) => c.if === 'crit')
      ? ' on critical hits'
      : '';
  const to =
    mod.mod === 'stat' && mod.to && mod.to.pick !== 'self'
      ? ` for ${describeAllies(mod.to)}`
      : '';
  const cap = mod.max !== undefined ? ` (max ${show(mod.max)})` : '';
  const lead = whilePrefix(when);
  const who = owner ? `${owner} get ` : '';
  return `${lead ? `${lead}, ` : ''}${lead ? lowerFirst(who) : who}${show(value)} ${stat}${describeCount(mod.count)}${against}${kind}${to}${cap}.`;
}

export interface DescribeOptions {
  /** Relics: effects belong to the whole team. */
  relic?: boolean;
  /** For class relics and upgrades. */
  ownerClass?: PokemonClass;
}

export function pluralizeClass(name: PokemonClass): string {
  return name === 'Marksman' ? 'Marksmen' : `${name}s`;
}

/** Plain sentences for a list of effects, in order. */
export function describeEffects(
  effects: readonly BuildEffect[],
  options: DescribeOptions = {},
): string {
  const { relic = false, ownerClass } = options;
  const ctx: TextContext = {
    relic,
    subject: ownerClass ? `a ${ownerClass}` : relic ? 'a Pokémon' : 'it',
    owner: ownerClass ? pluralizeClass(ownerClass) : null,
  };
  return effects
    .map((e) =>
      isTriggered(e) ? describeTriggered(e, ctx) : describeMod(e, ctx),
    )
    .join(' ');
}

export interface StaticStats {
  atkMult?: number;
  hpMult?: number;
  defBonus?: number;
  rangeBonus?: number;
  attackIntervalMult?: number;
  ultChargeMult?: number;
}

/** Text for the plain stat fields shared by branches, items and upgrades. */
export function describeStats(stats: StaticStats): string {
  const signedPct = (value: number): string =>
    `${value < 0 ? '-' : '+'}${pct(Math.abs(value))}`;
  const signed = (value: number): string => `${value < 0 ? '' : '+'}${value}`;
  const parts: string[] = [];
  if (stats.atkMult) parts.push(`${signedPct(stats.atkMult - 1)} ATK`);
  if (stats.hpMult) parts.push(`${signedPct(stats.hpMult - 1)} max HP`);
  if (stats.defBonus) parts.push(`${signed(stats.defBonus)} DEF`);
  if (stats.rangeBonus) parts.push(`${signed(stats.rangeBonus)} range`);
  if (stats.attackIntervalMult) {
    const speed = Math.round((1 / stats.attackIntervalMult - 1) * 100) / 100;
    parts.push(`${signedPct(speed)} attack speed`);
  }
  if (stats.ultChargeMult) {
    parts.push(`${signedPct(stats.ultChargeMult - 1)} Ult charge rate`);
  }
  return parts.length > 0 ? `${parts.join(', ')}.` : '';
}
