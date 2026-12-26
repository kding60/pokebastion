import type { BuildTag } from '../../../types';
import type { Funnel } from './funnel';

/** What sets a good player apart from an average one. */
export interface Skill {
  /** How far off it judges a species in the draft, as a share of its worth. */
  draftError: number;
  /** How far off it judges purchases and rewards. */
  priceError: number;
  /** Pays for new shop offers and rewards when the ones it sees are poor. */
  rerolls: boolean;
  /** How often it looks at the board in combat; 0 is never. */
  lookEveryMs: number;
  /** Aims its Ults by hand instead of leaving them on automatic. */
  aimsUlts: boolean;
  /** Dodges a curse during the wind-up, not only once it has landed. */
  dodgesEarly: boolean;
  /** Pulls Pokémon back that are about to faint. */
  savesWounded: boolean;
}

export const EXPERT_SKILL: Skill = {
  draftError: 0.1,
  priceError: 0,
  rerolls: true,
  lookEveryMs: 250,
  aimsUlts: true,
  dodgesEarly: true,
  savesWounded: true,
};

/** Knows the game and has a plan, but misjudges things and reacts late. */
export const AVERAGE_SKILL: Skill = {
  draftError: 0.4,
  priceError: 0.6,
  rerolls: false,
  lookEveryMs: 1500,
  aimsUlts: false,
  dodgesEarly: false,
  savesWounded: false,
};

/** What a bot works towards, and how well it plays. */
export interface Plan {
  /** The build. Chosen with the draft when it is not given. */
  tag: BuildTag | null;
  skill: Skill;
  rng: () => number;
  /** Free walls that reroute the enemies, when a test asks for them. */
  funnel?: Funnel;
}

/** What the bot takes something to be worth: off by up to `error` either way. */
export function misjudge(
  worth: number,
  error: number,
  rng: () => number,
): number {
  return error > 0 ? worth * (1 + (rng() * 2 - 1) * error) : worth;
}
