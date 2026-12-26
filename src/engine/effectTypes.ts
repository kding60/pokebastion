import type { HazardKind, StatusKind } from '../types';
import type { PokemonElementType } from './typeChart';
import type { ReactionKind, StatusRules } from './status';

/**
 * The effect language. Kits, branches, relics, held items and class upgrades
 * declare `BuildEffect` data; `effects.ts` resolves it and `effectText.ts`
 * writes its card text. This file has no runtime dependencies on game data, so
 * data files can import the builders without a cycle.
 *
 * Distances count tiles including diagonals (1 tile = the 3x3 square).
 */

export type EffectTrigger =
  | 'hit' // a basic attack lands
  | 'kill'
  | 'moved' // moved in combat
  | 'ultCast'
  | 'damaged' // hit by an enemy
  | 'statusDamage' // one of its Burn or Poison ticks deals damage
  | 'reaction' // Conduct, Combust, Steam, Shatter, or a freeze
  | 'structureHit'
  | 'structureBroken'
  | 'interval'
  | 'waveStart'
  | 'waveEnd'
  | 'faint';

export type ReactionEventKind = ReactionKind | 'freeze';

export type EffectCondition =
  | { if: 'targetHas'; status: StatusKind; stacks?: number }
  | { if: 'targetAnyStatus' }
  | { if: 'targetSlowed' }
  | { if: 'targetHpBelow'; pct: number }
  | { if: 'targetFarther'; tiles: number }
  | { if: 'selfHpBelow'; pct: number }
  | { if: 'selfHpFull' }
  | { if: 'nextTo'; what: 'wall' | 'water' }
  | { if: 'stationary'; ms: number }
  | { if: 'empowered' }
  | { if: 'crit' }
  | { if: 'byUlt' }
  | { if: 'byMelee' }
  | { if: 'targetsHit'; min: number };

export type EnemyPick =
  | { pick: 'target' }
  /** Everyone within `radius` of the event, its target included. */
  | { pick: 'around'; radius: number }
  /** Like `around`, without the event's target. */
  | { pick: 'others'; radius: number }
  | { pick: 'aroundSelf'; radius: number }
  | { pick: 'chain'; count: number; radius: number }
  | { pick: 'strongest'; radius: number };

export type AllyPick =
  | { pick: 'self' }
  /** The ally that caused the event. */
  | { pick: 'actor' }
  | { pick: 'neighbours'; radius: number }
  | { pick: 'allies'; radius: number }
  | { pick: 'mostCharged'; radius: number }
  | { pick: 'lowestHp'; radius: number };

/** Terms are added together. */
export interface EffectAmount {
  atk?: number;
  /** Share of the damage in the event. */
  damage?: number;
  /** Share of the structure's max HP. */
  structureHp?: number;
  /** Extra ATK share for each tile travelled, up to `perTileMax` tiles. */
  atkPerTile?: number;
  perTileMax?: number;
}

export type EffectAction =
  | {
      do: 'damage';
      amount: EffectAmount;
      to: EnemyPick;
      element?: PokemonElementType;
    }
  | { do: 'status'; status: StatusKind; stacks: number; to: EnemyPick }
  | { do: 'slow'; ms: number; to: EnemyPick }
  | { do: 'stun'; ms: number; to: EnemyPick }
  /** Moves enemies away from (`tiles` > 0) or towards the event position. */
  | { do: 'push'; tiles: number; to: EnemyPick }
  /** Copies the target's stacks to the other enemies nearby. */
  | { do: 'spread'; status: StatusKind; share: number; radius: number }
  /** Consumes the target's Poison and deals `tiles` of it at once. */
  | { do: 'detonate'; tiles: number }
  | { do: 'heal'; maxHp?: number; damage?: number; to: AllyPick }
  | { do: 'shield'; maxHp: number; ms: number; to: AllyPick }
  | {
      do: 'charge';
      amount: number;
      per?: StatusKind;
      to: AllyPick;
    }
  | { do: 'freeUlt'; power: number; radius: number }
  | { do: 'ap'; amount: number }
  | { do: 'gold'; amount: number }
  | { do: 'empower'; hits: number; pct: number; to?: AllyPick }
  | {
      do: 'buff';
      stat: 'atk' | 'speed' | 'def';
      pct: number;
      /** Omitted: until the wave ends. */
      ms?: number;
      maxStacks?: number;
      to: AllyPick;
    }
  | { do: 'readyAttack' }
  | {
      do: 'hazard';
      kind: HazardKind;
      at: 'event' | 'origin' | 'path';
      radius?: number;
    }
  | { do: 'repair'; maxHp?: number; damage?: number; radius: number }
  | { do: 'rebuild'; hp: number };

export interface TriggeredEffect {
  on: EffectTrigger;
  /**
   * Whose event counts. `self` (default): its own. `ally`: another ally's.
   * `any`: anyone's. Structure and interval events ignore this.
   */
  who?: 'self' | 'ally' | 'any';
  /** The event must happen within this many tiles of the owner. */
  within?: number;
  reaction?: ReactionEventKind;
  status?: 'burn' | 'poison';
  when?: readonly EffectCondition[];
  everyN?: number;
  /** For `interval`. */
  everyMs?: number;
  cooldownMs?: number;
  perWave?: number;
  /** Relics only: count `everyN` and `perWave` across the whole team. */
  teamCount?: boolean;
  do: readonly EffectAction[];
}

export type StatCounter =
  | { per: 'adjacentWalls' }
  | { per: 'enemiesWithin'; radius: number }
  | { per: 'targetStacks'; status: StatusKind }
  | { per: 'targetStatuses' }
  | { per: 'targetDistance' };

/** Numbers of the simulation that builds may change. */
export interface BuildRules extends StatusRules {
  /** Share of overflowing Ult charge passed to allies nearby. */
  overflowPct: number;
  overflowRadius: number;
  /** Bonus for chain and arc damage. */
  chainPct: number;
  /** How often Poison ticks on enemies that stand still. Relics only. */
  poisonIdleMs: number;
  /** Share of structure damage split with connected walls. Relics only. */
  structureShare: number;
}

export type ModEffect =
  | {
      mod: 'stat';
      stat: 'atk' | 'def' | 'speed' | 'range';
      pct?: number;
      flat?: number;
      count?: StatCounter;
      /** Cap on the counted total. */
      max?: number;
      when?: readonly EffectCondition[];
      to?: AllyPick;
    }
  | {
      mod: 'damage';
      pct: number;
      count?: StatCounter;
      max?: number;
      when?: readonly EffectCondition[];
    }
  | {
      mod: 'guard';
      covers: 'structures' | 'allies';
      pct: number;
      /** Omitted on relics: everywhere. */
      radius?: number;
      /** The owner takes the prevented damage. */
      redirect?: boolean;
    }
  | { mod: 'thorns'; pct: number; radius?: number }
  | { mod: 'rule'; rule: keyof BuildRules; value: number };

export type BuildEffect = TriggeredEffect | ModEffect;

export function isTriggered(effect: BuildEffect): effect is TriggeredEffect {
  return 'on' in effect;
}

// ---------------------------------------------------------------------------
// Builders: keep the data files short.
// ---------------------------------------------------------------------------

export const target: EnemyPick = { pick: 'target' };
export const self: AllyPick = { pick: 'self' };
export const actor: AllyPick = { pick: 'actor' };
export const around = (radius: number): EnemyPick => ({
  pick: 'around',
  radius,
});
export const others = (radius: number): EnemyPick => ({
  pick: 'others',
  radius,
});
export const aroundSelf = (radius: number): EnemyPick => ({
  pick: 'aroundSelf',
  radius,
});
export const chainTo = (count: number, radius: number): EnemyPick => ({
  pick: 'chain',
  count,
  radius,
});
export const strongest = (radius: number): EnemyPick => ({
  pick: 'strongest',
  radius,
});
export const neighbours = (radius: number): AllyPick => ({
  pick: 'neighbours',
  radius,
});
export const allies = (radius: number): AllyPick => ({
  pick: 'allies',
  radius,
});
export const mostCharged = (radius: number): AllyPick => ({
  pick: 'mostCharged',
  radius,
});
export const lowestHp = (radius: number): AllyPick => ({
  pick: 'lowestHp',
  radius,
});

export const status = (
  kind: StatusKind,
  stacks = 1,
  to: EnemyPick = target,
): EffectAction => ({ do: 'status', status: kind, stacks, to });
export const strike = (
  atk: number,
  to: EnemyPick = target,
  element?: PokemonElementType,
): EffectAction => ({
  do: 'damage',
  amount: { atk },
  to,
  ...(element ? { element } : {}),
});
export const charge = (
  amount: number,
  to: AllyPick = self,
  per?: StatusKind,
): EffectAction => ({
  do: 'charge',
  amount,
  to,
  ...(per ? { per } : {}),
});
export const empower = (
  hits: number,
  pct: number,
  to?: AllyPick,
): EffectAction => ({ do: 'empower', hits, pct, ...(to ? { to } : {}) });
export const push = (tiles: number, to: EnemyPick = target): EffectAction => ({
  do: 'push',
  tiles,
  to,
});
export const ap = (amount: number): EffectAction => ({ do: 'ap', amount });

export const on = (
  trigger: EffectTrigger,
  actions: readonly EffectAction[],
  options: Omit<TriggeredEffect, 'on' | 'do'> = {},
): TriggeredEffect => ({ on: trigger, ...options, do: actions });

export const rule = (key: keyof BuildRules, value: number): ModEffect => ({
  mod: 'rule',
  rule: key,
  value,
});

export const targetHas = (
  kind: StatusKind,
  stacks?: number,
): EffectCondition => ({
  if: 'targetHas',
  status: kind,
  ...(stacks ? { stacks } : {}),
});
export const nextTo = (what: 'wall' | 'water'): EffectCondition => ({
  if: 'nextTo',
  what,
});
export const empowered: EffectCondition = { if: 'empowered' };
export const onCrit: EffectCondition = { if: 'crit' };
