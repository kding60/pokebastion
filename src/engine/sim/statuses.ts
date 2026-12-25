import { POKEMON_SPECIES } from '../../data/pokemon';
import { computeSlowDurationMs, computeStatusDurationMs } from '../combat';
import type { PokemonElementType } from '../typeChart';
import { BOSS_SLOW_MULT, DOT_TICK_MS, SLOW_SPEED_MULT } from './constants';
import { dealDamage } from './damage';
import { findUnit, potentialOf } from './state';
import type { DotStatus, SimContext, SimEnemy } from './types';

/**
 * Enemy statuses. Everything that burns, poisons, slows or stuns an enemy goes
 * through here, with the uid of the unit (or structure) that applied it, so a
 * stackable status model can replace this module without touching its callers.
 */

export function createDot(): DotStatus {
  return { timerMs: 0, tickMs: 0, dps: 0, sourceUid: null };
}

export function hasAnyStatus(enemy: SimEnemy): boolean {
  return (
    enemy.burn.timerMs > 0 ||
    enemy.poison.timerMs > 0 ||
    enemy.slowTimerMs > 0 ||
    enemy.stunTimerMs > 0
  );
}

/** True while the enemy can neither move nor attack. */
export function isDisabled(enemy: SimEnemy): boolean {
  return enemy.stunTimerMs > 0;
}

/** Share of its speed the enemy keeps. */
export function getMoveFactor(enemy: SimEnemy): number {
  return enemy.slowTimerMs > 0 ? SLOW_SPEED_MULT : 1;
}

/** Applies the source unit's Status passive (+25% duration) if it has one. */
function statusDuration(
  sim: SimContext,
  durationMs: number,
  sourceUid: string | null,
): number {
  const source = findUnit(sim.state, sourceUid);
  if (!source) return durationMs;
  const { speciesId } = source.data;
  return computeStatusDurationMs(
    durationMs,
    potentialOf(sim, speciesId),
    POKEMON_SPECIES[speciesId]?.subclass,
  );
}

function applyDot(
  sim: SimContext,
  dot: DotStatus,
  dps: number,
  durationMs: number,
  sourceUid: string | null,
): void {
  const duration = statusDuration(sim, durationMs, sourceUid);
  if (dot.timerMs <= 0) {
    dot.dps = 0;
    dot.tickMs = 0;
  }
  // The strongest application owns the status and its credit.
  if (dps >= dot.dps) {
    dot.dps = dps;
    dot.sourceUid = sourceUid ?? dot.sourceUid;
  }
  dot.timerMs = Math.max(dot.timerMs, duration);
}

export function applyBurn(
  sim: SimContext,
  enemy: SimEnemy,
  dps: number,
  durationMs: number,
  sourceUid: string | null,
): void {
  if (enemy.hp <= 0) return;
  applyDot(sim, enemy.burn, dps, durationMs, sourceUid);
}

export function applyPoison(
  sim: SimContext,
  enemy: SimEnemy,
  dps: number,
  durationMs: number,
  sourceUid: string | null,
): void {
  if (enemy.hp <= 0) return;
  applyDot(sim, enemy.poison, dps, durationMs, sourceUid);
}

/** Bosses are slowed for half as long. */
export function applySlow(
  sim: SimContext,
  enemy: SimEnemy,
  durationMs: number,
  sourceUid: string | null,
): void {
  if (enemy.hp <= 0 || durationMs <= 0) return;
  const source = findUnit(sim.state, sourceUid);
  let duration = durationMs;
  if (source) {
    const { speciesId } = source.data;
    duration = computeSlowDurationMs(
      duration,
      potentialOf(sim, speciesId),
      POKEMON_SPECIES[speciesId]?.subclass,
    );
    duration = statusDuration(sim, duration, sourceUid);
  }
  if (enemy.isBoss) duration = Math.round(duration * BOSS_SLOW_MULT);
  enemy.slowTimerMs = Math.max(enemy.slowTimerMs, duration);
}

/** Bosses cannot be stunned. */
export function applyStun(
  sim: SimContext,
  enemy: SimEnemy,
  durationMs: number,
  sourceUid: string | null,
): void {
  if (enemy.hp <= 0 || enemy.isBoss) return;
  enemy.stunTimerMs = Math.max(
    enemy.stunTimerMs,
    statusDuration(sim, durationMs, sourceUid),
  );
}

function stepDot(
  sim: SimContext,
  enemy: SimEnemy,
  dot: DotStatus,
  element: PokemonElementType,
  dtMs: number,
): void {
  if (dot.timerMs <= 0) return;
  dot.timerMs = Math.max(0, dot.timerMs - dtMs);
  dot.tickMs += dtMs;
  if (dot.tickMs < DOT_TICK_MS) return;
  dot.tickMs -= DOT_TICK_MS;
  dealDamage(sim, enemy, {
    amount: Math.max(1, Math.round((dot.dps * DOT_TICK_MS) / 1000)),
    sourceUid: dot.sourceUid,
    element,
    kind: 'status',
  });
}

/** Advances timers and damage over time. The enemy may be dead afterwards. */
export function stepStatuses(
  sim: SimContext,
  enemy: SimEnemy,
  dtMs: number,
): void {
  enemy.slowTimerMs = Math.max(0, enemy.slowTimerMs - dtMs);
  enemy.stunTimerMs = Math.max(0, enemy.stunTimerMs - dtMs);
  stepDot(sim, enemy, enemy.burn, 'Fire', dtMs);
  if (enemy.hp > 0) stepDot(sim, enemy, enemy.poison, 'Poison', dtMs);
}
