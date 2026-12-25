import type { BuildTag } from '../../../types';
import { createExpertTactics } from './expertCombat';
import {
  draftExpertTeam,
  type ExpertPlan,
  pickExpertReward,
  prepareExpert,
} from './expertPrep';
import type { Bot } from './shared';

/**
 * Plays to win with what a good player can see and do. It never reads the RNG
 * or tries things out in the simulation; only its draft has a little noise.
 */
export function createExpert(rng: () => number, tag: BuildTag | null): Bot {
  const plan: ExpertPlan = { tag };
  return {
    get tag() {
      return plan.tag;
    },
    draft: (sim) => draftExpertTeam(sim, rng, plan),
    prep: (sim) => prepareExpert(sim, plan),
    tick: createExpertTactics(plan),
    pickReward: (sim) => pickExpertReward(sim, plan),
  };
}
