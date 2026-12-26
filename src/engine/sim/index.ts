/**
 * Headless game simulation. The scene and the bots only need `RunSim`; the
 * other exports are the actions and queries effects and renderers build on.
 */
export { RunSim, type RunSimOptions } from './RunSim';
export { createSeededRng } from './rng';
export { SIM_STEP_MS } from './constants';
export {
  NOOP_HOOKS,
  type LiveStats,
  type SimHooks,
  type UnitMove,
} from './hooks';
export type * from './events';
export type * from './types';
export { shatterBarrier } from './bosses';
export { addUlt, dealDamage, gainAp, healUnit, hurtUnit } from './damage';
export { getUltBlocker } from './combatCommands';
export { EFFECT_HOOKS } from './effectHooks';
export { knockbackEnemy } from './enemies';
export { placeHazard } from './hazards';
export { applySlow, applyStun, inflictStatus } from './statuses';
export { breakStructure, damageStructure } from './structures';
export { computeLiveStats, getUnitRange } from './stats';
export {
  castUltimate,
  findAutoUltTarget,
  findSniperTargetAt,
  isHealUltSpecies,
} from './ults';
