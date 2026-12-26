import type { PokemonElementType } from './typeChart';
import type { StatusKind } from '../types';

/**
 * Enemy statuses and the reactions between them.
 *
 * Functions here mutate only the `StatusState` they are given and return what
 * the simulation has to apply (damage with credit, arcs, bursts). They hold no
 * globals and use no randomness.
 */

export const STATUS_KINDS: readonly StatusKind[] = [
  'burn',
  'poison',
  'soaked',
  'chill',
  'shock',
];

export interface StatusSpec {
  name: string;
  /** How a victim is described in card text, e.g. "Burning enemies". */
  adjective: string;
  maxStacks: number;
  durationMs: number;
  /** Damage per stack as a share of the applier's ATK (per second or per tile). */
  powerRatio: number;
  /** Movement slow per stack. */
  slowPerStack: number;
}

/** Tuning table: every per-status number lives here. */
export const STATUS_SPECS: Record<StatusKind, StatusSpec> = {
  burn: {
    name: 'Burn',
    adjective: 'Burning',
    maxStacks: 5,
    durationMs: 4000,
    powerRatio: 0.1,
    slowPerStack: 0,
  },
  poison: {
    name: 'Poison',
    adjective: 'Poisoned',
    maxStacks: 8,
    durationMs: 10000,
    powerRatio: 0.09,
    slowPerStack: 0,
  },
  soaked: {
    name: 'Soaked',
    adjective: 'Soaked',
    maxStacks: 1,
    durationMs: 5000,
    powerRatio: 0,
    slowPerStack: 0.12,
  },
  chill: {
    name: 'Chill',
    adjective: 'Chilled',
    maxStacks: 5,
    durationMs: 4000,
    powerRatio: 0,
    slowPerStack: 0.08,
  },
  shock: {
    name: 'Shock',
    adjective: 'Shocked',
    maxStacks: 3,
    durationMs: 5000,
    powerRatio: 0,
    slowPerStack: 0,
  },
};

export const STATUS_TUNING = {
  burnTickMs: 500,
  /** An enemy standing still takes one tile of Poison this often. */
  poisonIdleMs: 1500,
  /** Shock stuns once per interval, longer with more stacks. */
  shockIntervalMs: 1500,
  shockStunMsPerStack: 150,
  freezeStacks: 5,
  freezeMs: 1800,
  /** After a thaw the enemy cannot be frozen again for this long. */
  freezeImmuneMs: 3000,
  /** Movement factor of a generic slow (webs, honey, powders). */
  genericSlow: 0.4,
  /** Enemies never drop below this share of their speed from slows. */
  minMoveFactor: 0.35,
  bossSlowEffect: 0.5,
  bossStunDuration: 0.25,
  /** A frozen boss keeps moving, slowed by this much, and can be Shattered. */
  bossFrozenSlow: 0.4,
} as const;

export const REACTION_TUNING = {
  conductRadius: 3,
  conductPct: 0.4,
  /** Combust needs this many Poison stacks, so small doses are not wasted. */
  combustMinStacks: 3,
  combustRadius: 1,
  /** Each consumed stack deals this many tiles of poison damage. */
  combustTiles: 8,
  steamRadius: 1,
  steamMs: 3000,
  steamSlow: 0.25,
  steamMissChance: 0.4,
  shatterPct: 1.5,
} as const;

export type ReactionKind = 'conduct' | 'combust' | 'steam' | 'shatter';

/** Rule numbers that builds can change. Resolved per attacker in `effects.ts`. */
export interface StatusRules {
  burnMaxStacks: number;
  poisonMaxStacks: number;
  burnPowerPct: number;
  poisonPowerPct: number;
  statusDurationPct: number;
  soakDurationPct: number;
  freezeStacks: number;
  conductRadius: number;
  conductPct: number;
  /** Shock stacks put on every enemy an arc hits. */
  conductShock: number;
  /** 1 when this Pokémon's hits Conduct whatever their type. */
  conductAny: number;
  combustRadius: number;
  combustPct: number;
  /** Share of Poison stacks left after Combust. */
  combustKeep: number;
  /** 1 when Steam leaves Soaked in place. */
  steamKeepsSoaked: number;
  shatterPct: number;
}

export const DEFAULT_STATUS_RULES: StatusRules = {
  burnMaxStacks: STATUS_SPECS.burn.maxStacks,
  poisonMaxStacks: STATUS_SPECS.poison.maxStacks,
  burnPowerPct: 0,
  poisonPowerPct: 0,
  statusDurationPct: 0,
  soakDurationPct: 0,
  freezeStacks: STATUS_TUNING.freezeStacks,
  conductRadius: REACTION_TUNING.conductRadius,
  conductPct: REACTION_TUNING.conductPct,
  conductShock: 0,
  conductAny: 0,
  combustRadius: REACTION_TUNING.combustRadius,
  combustPct: 0,
  combustKeep: 0,
  steamKeepsSoaked: 0,
  shatterPct: REACTION_TUNING.shatterPct,
};

/** One contributor to a pile of stacks. */
export interface StatusSource {
  uid: string | null;
  stacks: number;
  /** Damage per stack, per second (Burn) or per tile (Poison). */
  power: number;
  /** Fractional damage carried to the next tick so totals stay exact. */
  carry: number;
}

export interface StatusEntry {
  stacks: number;
  remainingMs: number;
  tickMs: number;
  sources: StatusSource[];
}

export interface StatusState {
  entries: Partial<Record<StatusKind, StatusEntry>>;
  frozenMs: number;
  freezeImmuneMs: number;
  /** Generic slow and stun timers from webs, powders and knock effects. */
  slowMs: number;
  stunMs: number;
  steamMs: number;
  /** Time since the enemy last entered a new tile. */
  idleMs: number;
}

export function createStatusState(): StatusState {
  return {
    entries: {},
    frozenMs: 0,
    freezeImmuneMs: 0,
    slowMs: 0,
    stunMs: 0,
    steamMs: 0,
    idleMs: 0,
  };
}

export interface StatusApplication {
  kind: StatusKind;
  stacks: number;
  sourceUid: string | null;
  power: number;
  maxStacks: number;
  durationMs: number;
  freezeStacks?: number;
  steamKeepsSoaked?: boolean;
}

/** Builds an application from the applier's ATK and resolved rules. */
export function makeStatusApplication(
  kind: StatusKind,
  stacks: number,
  sourceUid: string | null,
  atk: number,
  rules: StatusRules = DEFAULT_STATUS_RULES,
): StatusApplication {
  const spec = STATUS_SPECS[kind];
  const powerPct =
    kind === 'burn'
      ? rules.burnPowerPct
      : kind === 'poison'
        ? rules.poisonPowerPct
        : 0;
  const durationPct =
    rules.statusDurationPct + (kind === 'soaked' ? rules.soakDurationPct : 0);
  return {
    kind,
    stacks,
    sourceUid,
    power: atk * spec.powerRatio * (1 + powerPct),
    maxStacks:
      kind === 'burn'
        ? rules.burnMaxStacks
        : kind === 'poison'
          ? rules.poisonMaxStacks
          : spec.maxStacks,
    durationMs: Math.round(spec.durationMs * (1 + durationPct)),
    freezeStacks: rules.freezeStacks,
    steamKeepsSoaked: rules.steamKeepsSoaked > 0,
  };
}

export function getStacks(state: StatusState, kind: StatusKind): number {
  return state.entries[kind]?.stacks ?? 0;
}

export function hasStatus(state: StatusState, kind: StatusKind): boolean {
  return getStacks(state, kind) > 0;
}

/** Number of different statuses on the enemy. Frozen counts as Chill. */
export function countStatusKinds(state: StatusState): number {
  let count = 0;
  for (const kind of STATUS_KINDS) {
    if (hasStatus(state, kind)) count += 1;
  }
  if (state.frozenMs > 0 && !hasStatus(state, 'chill')) count += 1;
  return count;
}

export function hasAnyStatus(state: StatusState): boolean {
  return (
    countStatusKinds(state) > 0 ||
    state.slowMs > 0 ||
    state.stunMs > 0 ||
    state.steamMs > 0
  );
}

export interface ApplyStatusResult {
  /** Stacks actually added (0 when only the duration was refreshed). */
  added: number;
  /** Set when the application caused Steam or froze the enemy. */
  event: 'steam' | 'freeze' | null;
}

/**
 * Adds stacks to an enemy. At the cap the pile is refreshed and its weakest
 * stacks take the new source's power, so a stronger Pokémon always matters.
 */
export function applyStatus(
  state: StatusState,
  app: StatusApplication,
): ApplyStatusResult {
  if (app.stacks <= 0) return { added: 0, event: null };
  // A frozen or freshly thawed enemy cannot build Chill towards another freeze.
  if (
    app.kind === 'chill' &&
    (state.frozenMs > 0 || state.freezeImmuneMs > 0)
  ) {
    return { added: 0, event: null };
  }

  let entry = state.entries[app.kind];
  if (!entry) {
    entry = { stacks: 0, remainingMs: 0, tickMs: 0, sources: [] };
    state.entries[app.kind] = entry;
  }
  entry.remainingMs = Math.max(entry.remainingMs, app.durationMs);

  const added = Math.max(0, Math.min(app.stacks, app.maxStacks - entry.stacks));
  if (added > 0) {
    addSourceStacks(entry, app.sourceUid, added, app.power);
  }
  const overflow = app.stacks - added;
  if (overflow > 0) replaceWeakestStacks(entry, app, overflow);

  if (
    (app.kind === 'burn' && hasStatus(state, 'soaked')) ||
    (app.kind === 'soaked' && hasStatus(state, 'burn'))
  ) {
    delete state.entries.burn;
    if (!app.steamKeepsSoaked) delete state.entries.soaked;
    return { added, event: 'steam' };
  }

  if (
    app.kind === 'chill' &&
    entry.stacks >= (app.freezeStacks ?? STATUS_TUNING.freezeStacks)
  ) {
    delete state.entries.chill;
    state.frozenMs = STATUS_TUNING.freezeMs;
    return { added, event: 'freeze' };
  }
  return { added, event: null };
}

function addSourceStacks(
  entry: StatusEntry,
  uid: string | null,
  stacks: number,
  power: number,
): void {
  entry.stacks += stacks;
  const existing = entry.sources.find((s) => s.uid === uid);
  if (existing) {
    // One Pokémon's stacks share a blended power, so its total is preserved.
    existing.power =
      (existing.power * existing.stacks + power * stacks) /
      (existing.stacks + stacks);
    existing.stacks += stacks;
  } else {
    entry.sources.push({ uid, stacks, power, carry: 0 });
  }
}

function replaceWeakestStacks(
  entry: StatusEntry,
  app: StatusApplication,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    let weakest: StatusSource | null = null;
    for (const source of entry.sources) {
      if (!weakest || source.power < weakest.power) weakest = source;
    }
    if (!weakest || weakest.power >= app.power - 1e-9) return;
    weakest.stacks -= 1;
    entry.stacks -= 1;
    if (weakest.stacks <= 0) {
      entry.sources.splice(entry.sources.indexOf(weakest), 1);
    }
    addSourceStacks(entry, app.sourceUid, 1, app.power);
  }
}

/** Removes stacks evenly from the pile's sources, newest first. */
export function removeStacks(
  state: StatusState,
  kind: StatusKind,
  count: number,
): number {
  const entry = state.entries[kind];
  if (!entry) return 0;
  let left = Math.min(count, entry.stacks);
  const removed = left;
  for (let i = entry.sources.length - 1; i >= 0 && left > 0; i--) {
    const source = entry.sources[i];
    const take = Math.min(left, source.stacks);
    source.stacks -= take;
    left -= take;
    if (source.stacks <= 0) entry.sources.splice(i, 1);
  }
  entry.stacks -= removed;
  if (entry.stacks <= 0) delete state.entries[kind];
  return removed;
}

/** Damage of the whole pile for one second (Burn) or one tile (Poison). */
export function getStatusPower(state: StatusState, kind: StatusKind): number {
  const entry = state.entries[kind];
  if (!entry) return 0;
  let total = 0;
  for (const source of entry.sources) total += source.stacks * source.power;
  return total;
}

export interface StatusDamage {
  kind: 'burn' | 'poison';
  sourceUid: string | null;
  amount: number;
}

const NO_DAMAGE: readonly StatusDamage[] = Object.freeze([]);

function collectDamage(
  entry: StatusEntry,
  kind: 'burn' | 'poison',
  units: number,
): StatusDamage[] {
  const out: StatusDamage[] = [];
  for (const source of entry.sources) {
    const exact = source.stacks * source.power * units + source.carry;
    const amount = Math.floor(exact + 1e-9);
    source.carry = Math.max(0, exact - amount);
    if (amount > 0) out.push({ kind, sourceUid: source.uid, amount });
  }
  return out;
}

export interface TickOptions {
  isBoss?: boolean;
  /** When set, an enemy standing still takes one tile of Poison this often. */
  poisonIdleMs?: number;
}

/** Advances every timer and returns the damage dealt over `dtMs`. */
export function tickStatuses(
  state: StatusState,
  dtMs: number,
  options: TickOptions = {},
): readonly StatusDamage[] {
  state.slowMs = Math.max(0, state.slowMs - dtMs);
  state.stunMs = Math.max(0, state.stunMs - dtMs);
  state.steamMs = Math.max(0, state.steamMs - dtMs);
  state.freezeImmuneMs = Math.max(0, state.freezeImmuneMs - dtMs);
  if (state.frozenMs > 0) {
    state.frozenMs = Math.max(0, state.frozenMs - dtMs);
    if (state.frozenMs === 0) {
      state.freezeImmuneMs = STATUS_TUNING.freezeImmuneMs;
    }
  }

  let damage: StatusDamage[] | null = null;
  const { burn, poison, shock } = state.entries;

  if (burn) {
    burn.tickMs += Math.min(dtMs, burn.remainingMs);
    const ticks = Math.floor(burn.tickMs / STATUS_TUNING.burnTickMs);
    if (ticks > 0) {
      burn.tickMs -= ticks * STATUS_TUNING.burnTickMs;
      damage = collectDamage(
        burn,
        'burn',
        (ticks * STATUS_TUNING.burnTickMs) / 1000,
      );
    }
  }

  if (poison && options.poisonIdleMs) {
    state.idleMs += dtMs;
    const tiles = Math.floor(state.idleMs / options.poisonIdleMs);
    if (tiles > 0) {
      state.idleMs -= tiles * options.poisonIdleMs;
      const idle = collectDamage(poison, 'poison', tiles);
      damage = damage ? damage.concat(idle) : idle;
    }
  } else {
    state.idleMs = 0;
  }

  if (shock) {
    shock.tickMs += Math.min(dtMs, shock.remainingMs);
    if (shock.tickMs >= STATUS_TUNING.shockIntervalMs) {
      shock.tickMs %= STATUS_TUNING.shockIntervalMs;
      addStun(
        state,
        shock.stacks * STATUS_TUNING.shockStunMsPerStack,
        options.isBoss,
      );
    }
  }

  for (const kind of STATUS_KINDS) {
    const entry = state.entries[kind];
    if (!entry) continue;
    entry.remainingMs -= dtMs;
    if (entry.remainingMs <= 0) delete state.entries[kind];
  }
  return damage ?? NO_DAMAGE;
}

/** Poison pays for distance: call with the number of tiles just entered. */
export function onEnemyTilesMoved(
  state: StatusState,
  tiles: number,
): readonly StatusDamage[] {
  state.idleMs = 0;
  const poison = state.entries.poison;
  if (!poison || tiles <= 0) return NO_DAMAGE;
  return collectDamage(poison, 'poison', tiles);
}

export function addSlow(state: StatusState, ms: number): void {
  state.slowMs = Math.max(state.slowMs, ms);
}

export function addStun(state: StatusState, ms: number, isBoss = false): void {
  state.stunMs = Math.max(
    state.stunMs,
    Math.round(ms * (isBoss ? STATUS_TUNING.bossStunDuration : 1)),
  );
}

export function addSteam(state: StatusState): void {
  state.steamMs = Math.max(state.steamMs, REACTION_TUNING.steamMs);
}

/** True while the enemy can neither move nor attack. Bosses ignore freezes. */
export function isDisabled(state: StatusState, isBoss = false): boolean {
  return state.stunMs > 0 || (state.frozenMs > 0 && !isBoss);
}

/** Share of its speed the enemy keeps (0 while disabled). */
export function getMoveFactor(state: StatusState, isBoss = false): number {
  if (isDisabled(state, isBoss)) return 0;
  let slow = 0;
  for (const kind of STATUS_KINDS) {
    slow += getStacks(state, kind) * STATUS_SPECS[kind].slowPerStack;
  }
  if (state.slowMs > 0) slow += STATUS_TUNING.genericSlow;
  if (state.steamMs > 0) slow += REACTION_TUNING.steamSlow;
  if (state.frozenMs > 0) slow += STATUS_TUNING.bossFrozenSlow;
  if (isBoss) slow *= STATUS_TUNING.bossSlowEffect;
  return Math.max(STATUS_TUNING.minMoveFactor, 1 - slow);
}

/** Chance that the enemy's next attack misses. Roll it with the run's RNG. */
export function getMissChance(state: StatusState): number {
  return state.steamMs > 0 ? REACTION_TUNING.steamMissChance : 0;
}

const SHATTER_ELEMENTS: ReadonlySet<PokemonElementType> = new Set([
  'Rock',
  'Ground',
  'Fighting',
]);

export interface HitReactions {
  /** Extra damage added to the hit itself (Shatter and Conduct). */
  bonusDamage: number;
  /** Electric arc to every other Soaked enemy in `radius`. */
  conduct: { damage: number; radius: number; shock: number } | null;
  /** Burst around the target, target included. */
  combust: { damage: number; radius: number; stacks: number } | null;
  shattered: boolean;
}

/**
 * Resolves the reactions caused by a direct hit (basic attack or Ult).
 * Splash, arcs, bursts and damage over time must never be passed in here:
 * that is what keeps reactions from feeding themselves.
 */
export function reactToHit(
  state: StatusState,
  hit: { element: PokemonElementType; damage: number },
  rules: StatusRules = DEFAULT_STATUS_RULES,
): HitReactions {
  const result: HitReactions = {
    bonusDamage: 0,
    conduct: null,
    combust: null,
    shattered: false,
  };

  if (state.frozenMs > 0 && SHATTER_ELEMENTS.has(hit.element)) {
    state.frozenMs = 0;
    state.freezeImmuneMs = STATUS_TUNING.freezeImmuneMs;
    result.shattered = true;
    result.bonusDamage = Math.round(hit.damage * rules.shatterPct);
  }

  if (
    hasStatus(state, 'soaked') &&
    (hit.element === 'Electric' || rules.conductAny > 0)
  ) {
    result.bonusDamage += Math.round(hit.damage * rules.conductPct);
    result.conduct = {
      damage: Math.max(1, Math.round(hit.damage * rules.conductPct)),
      radius: rules.conductRadius,
      shock: rules.conductShock,
    };
  }

  const poisonStacks = getStacks(state, 'poison');
  if (
    hit.element === 'Fire' &&
    poisonStacks >= REACTION_TUNING.combustMinStacks
  ) {
    const kept = Math.floor(poisonStacks * Math.min(1, rules.combustKeep));
    const consumed = Math.max(1, poisonStacks - kept);
    const perStack = getStatusPower(state, 'poison') / poisonStacks;
    removeStacks(state, 'poison', consumed);
    result.combust = {
      damage: Math.max(
        1,
        Math.round(
          perStack *
            consumed *
            REACTION_TUNING.combustTiles *
            (1 + rules.combustPct),
        ),
      ),
      radius: rules.combustRadius,
      stacks: consumed,
    };
  }
  return result;
}

const pct = (value: number): string => `${Math.round(value * 100)}%`;
const sec = (ms: number): string => `${Number((ms / 1000).toFixed(2))}s`;

/** Tooltip text for each status, built from the tuning table. */
export const STATUS_GLOSSARY: Record<StatusKind, string> = {
  burn: `Each stack deals ${pct(STATUS_SPECS.burn.powerRatio)} of the applier's ATK per second. Lasts ${sec(STATUS_SPECS.burn.durationMs)}, up to ${STATUS_SPECS.burn.maxStacks} stacks.`,
  poison: `Each stack deals ${pct(STATUS_SPECS.poison.powerRatio)} of the applier's ATK for every tile the enemy travels, or every ${sec(STATUS_TUNING.poisonIdleMs)} it stands still. Lasts ${sec(STATUS_SPECS.poison.durationMs)}, up to ${STATUS_SPECS.poison.maxStacks} stacks.`,
  soaked: `Slows by ${pct(STATUS_SPECS.soaked.slowPerStack)} and conducts Electric hits. Lasts ${sec(STATUS_SPECS.soaked.durationMs)}.`,
  chill: `Slows by ${pct(STATUS_SPECS.chill.slowPerStack)} per stack. ${STATUS_TUNING.freezeStacks} stacks freeze the enemy for ${sec(STATUS_TUNING.freezeMs)}. Bosses are slowed instead of stopped.`,
  shock: `Stuns for ${sec(STATUS_TUNING.shockStunMsPerStack)} per stack every ${sec(STATUS_TUNING.shockIntervalMs)}. Up to ${STATUS_SPECS.shock.maxStacks} stacks. Bosses are stunned for ${pct(STATUS_TUNING.bossStunDuration)} of that time.`,
};

/** Tooltip text for each reaction, built from the tuning table. */
export const REACTION_GLOSSARY: Record<ReactionKind, string> = {
  conduct: `An Electric hit on a Soaked enemy deals ${pct(REACTION_TUNING.conductPct)} more damage and arcs the same to every Soaked enemy within ${REACTION_TUNING.conductRadius} tiles.`,
  combust: `A Fire hit on an enemy with ${REACTION_TUNING.combustMinStacks}+ Poison consumes the stacks. Each one deals ${REACTION_TUNING.combustTiles} tiles of its poison damage to every enemy within ${REACTION_TUNING.combustRadius} tile.`,
  steam: `Burn and Soaked consume each other. Enemies within ${REACTION_TUNING.steamRadius} tile are slowed by ${pct(REACTION_TUNING.steamSlow)} and miss ${pct(REACTION_TUNING.steamMissChance)} of attacks for ${sec(REACTION_TUNING.steamMs)}.`,
  shatter: `A Rock, Ground or Fighting hit on a Frozen enemy deals +${pct(REACTION_TUNING.shatterPct)} damage and ends the freeze.`,
};
