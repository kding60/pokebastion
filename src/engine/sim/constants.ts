import type { GridPoint } from '../pathfinding';

/** Fixed simulation step. Every timer in the sim is a multiple of it in practice. */
export const SIM_STEP_MS = 25;

export const INITIAL_AP = 8;
export const MAX_AP = 10;
export const MOVE_AP_COST = 1;

export const BERRY_HEAL_PER_SEC = 3;
export const TEMPO_ULT_PER_SEC = 3;
export const BARREL_DAMAGE = 85;
export const BARREL_RADIUS = 1.8;
export const BRAZIER_BURN_DPS = 6;
export const LIGHTNING_ROD_DAMAGE = 24;
export const LIGHTNING_ROD_INTERVAL_MS = 2200;
export const LIGHTNING_ROD_RANGE = 3;

export const ULT_RADIUS = 1.5;
export const ULT_CHARGE_PER_KILL = 15;
export const KNOCKBACK_PX = 28;

export const PROJECTILE_PX_PER_SEC = 380;
export const PROJECTILE_MIN_MS = 90;
/** Delay before the Rapid-Fire passive's extra bolt follows the first one. */
export const EXTRA_BOLT_DELAY_MS = 100;

export const PASSIVE_HAZARD_INTERVAL_MS = 9000;
export const STATIONARY_MS = 500;
export const ENEMY_REPATH_MS = 400;
/**
 * Share of its attack interval a shooter stands still after a shot. For the
 * rest it walks on, so it does not stay out of the team's reach.
 */
export const SHOOTER_STAND_RATIO = 0.5;
/**
 * This long after the last spawn, the enemies left ignore units and run for
 * the Core. Otherwise a ranged enemy and a healed or immune unit could trade
 * shots forever.
 */
export const FINAL_RUSH_AFTER_MS = 45000;

/** An enemy this close to the Core (Chebyshev tiles) counts as leaking. */
export const LEAK_DISTANCE = 3;

export const PREP_INITIAL_POSITIONS: readonly GridPoint[] = [
  { gx: 12, gy: 7 },
  { gx: 15, gy: 7 },
  { gx: 12, gy: 10 },
  { gx: 15, gy: 10 },
  { gx: 11, gy: 8 },
  { gx: 16, gy: 9 },
];

/** Enemies turn on a Pokémon this close, so that fighters hold a lane. */
export const AGGRO_RADIUS = 2;
