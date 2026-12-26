import { POKEMON_SPECIES } from '../../../data/pokemon';
import type { BuildTag } from '../../../types';
import { canDraftSpecies, getSpeciesBuildTags } from '../../rules';
import { getUnlockedIds } from '../../save';
import type { RunSim } from '../RunSim';
import { createExpert } from './expert';
import { type Bot, pickRandom } from './shared';
import { createTactician } from './tactician';

/**
 * Players for balance testing. They only read state and call the same commands
 * the game's UI calls, and roll with an RNG of their own so that their choices
 * do not disturb the run's.
 *
 * - `passive` drafts a team and never does anything again except take rewards.
 * - `static` places its team sensibly and spends its gold, but never acts in
 *   combat.
 * - `tactician` is `static` plus AP and a plan: it moves units onto threats
 *   nobody covers and out of Gengar's curse, and commits to one build tag whose
 *   specializations, relics, items, walls or moves it prefers.
 * - `expert` plays to win: it prices every draft, purchase and reward, aims its
 *   Ults and uses all of its AP. See `expert.ts`.
 *
 * The first three buy and pick somewhat at random, so that every option is tried
 * often enough to be compared.
 */
export type BotKind = 'passive' | 'static' | 'tactician' | 'expert';

export const BOT_KINDS: readonly BotKind[] = [
  'passive',
  'static',
  'tactician',
  'expert',
];

/** A team wants this many Pokémon that can hit flyers from a distance. */
const DRAFT_SHOOTERS = 2;

/**
 * Drafts a random legal team that spends the whole budget when it can. With a
 * `tag` it prefers species that can specialize in it, and starts with a few
 * that have reach.
 */
function draftTeam(
  sim: RunSim,
  rng: () => number,
  tag: BuildTag | null = null,
): void {
  sim.clearDraft();
  const pool = getUnlockedIds(sim.save);
  for (;;) {
    let options = pool.filter((p) => canDraftSpecies(sim.state.draftIds, p));
    const prefer = (isLiked: (id: string) => boolean): void => {
      const liked = options.filter(isLiked);
      if (liked.length > 0) options = liked;
    };
    if (tag) {
      prefer((p) => getSpeciesBuildTags(p).includes(tag));
      const shooters = sim.state.draftIds.filter(isShooter);
      if (shooters.length < DRAFT_SHOOTERS) prefer(isShooter);
    }
    const id = pickRandom(rng, options);
    if (!id || !sim.toggleDraft(id)) return;
  }
}

function isShooter(speciesId: string): boolean {
  return POKEMON_SPECIES[speciesId].range >= 3;
}

/**
 * `tag` is the build to go for. A tactician without one has no plan, an expert
 * picks its own; the others ignore it.
 */
export function createBot(
  kind: BotKind,
  rng: () => number,
  tag: BuildTag | null = null,
): Bot {
  if (kind === 'expert') return createExpert(rng, tag);
  if (kind !== 'passive') {
    const isTactician = kind === 'tactician';
    const ownTag = isTactician ? tag : null;
    return {
      draft: (sim) => draftTeam(sim, rng, ownTag),
      ...createTactician(rng, ownTag, isTactician),
    };
  }
  return {
    tag: null,
    draft: (sim) => draftTeam(sim, rng),
    prep: () => undefined,
    tick: () => undefined,
    pickReward: (sim) => {
      const choice = pickRandom(rng, sim.state.rewardChoices);
      if (choice) sim.pickReward(choice.id);
      return choice;
    },
  };
}
