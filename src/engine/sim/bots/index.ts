import type { BuildTag } from '../../../types';
import { canDraftSpecies } from '../../rules';
import { getUnlockedIds } from '../../save';
import type { RunSim } from '../RunSim';
import { createExpertTactics } from './expertCombat';
import { draftExpertTeam, pickExpertReward, prepareExpert } from './expertPrep';
import { Funnel } from './funnel';
import { type Bot, pickRandom } from './shared';
import { AVERAGE_SKILL, EXPERT_SKILL, type Plan, type Skill } from './skill';

/**
 * Players for balance testing. They only read state and call the same commands
 * the game's UI calls, and roll with an RNG of their own so that their choices
 * do not disturb the run's.
 *
 * - `passive` drafts a random team and never does anything again except take
 *   rewards.
 * - `static` prepares like `average`, but never acts in combat.
 * - `average` has a plan and prices its choices, but often misjudges them,
 *   leaves its Ults on automatic and reacts late.
 * - `expert` plays to win: it judges well, aims its Ults and uses all its AP.
 *
 * The last three share one brain and differ only in `Skill`, so what lies
 * between their results is what playing better is worth. None of them reads the
 * run's RNG or tries things out in the simulation.
 */
export const BOT_KINDS = ['passive', 'static', 'average', 'expert'] as const;

export type BotKind = (typeof BOT_KINDS)[number];

const SKILLS: Record<Exclude<BotKind, 'passive'>, Skill> = {
  static: { ...AVERAGE_SKILL, lookEveryMs: 0 },
  average: AVERAGE_SKILL,
  expert: EXPERT_SKILL,
};

/** A random legal team that spends the whole budget when it can. */
function draftRandomTeam(sim: RunSim, rng: () => number): void {
  sim.clearDraft();
  const pool = getUnlockedIds(sim.save);
  for (;;) {
    const id = pickRandom(
      rng,
      pool.filter((p) => canDraftSpecies(sim.state.draftIds, p)),
    );
    if (!id || !sim.toggleDraft(id)) return;
  }
}

function createPassive(rng: () => number): Bot {
  return {
    tag: null,
    draft: (sim) => draftRandomTeam(sim, rng),
    prep: () => undefined,
    tick: () => undefined,
    pickReward: (sim) => {
      const choice = pickRandom(rng, sim.state.rewardChoices);
      if (choice) sim.pickReward(choice.id);
      return choice;
    },
  };
}

/**
 * `tag` is the build to go for; without one a bot picks its own. `hasFunnel`
 * gives it free walls that send all ground enemies through one gate.
 */
export function createBot(
  kind: BotKind,
  rng: () => number,
  tag: BuildTag | null = null,
  hasFunnel = false,
): Bot {
  if (kind === 'passive') return createPassive(rng);
  const plan: Plan = { tag, skill: SKILLS[kind], rng };
  if (hasFunnel) plan.funnel = new Funnel();
  return {
    get tag() {
      return plan.tag;
    },
    draft: (sim) => draftExpertTeam(sim, plan),
    prep: (sim) => prepareExpert(sim, plan),
    tick: createExpertTactics(plan),
    pickReward: (sim) => pickExpertReward(sim, plan),
  };
}
