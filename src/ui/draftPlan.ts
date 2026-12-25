import { getBaseFamilyId } from '../data/evolutions';
import { POKEMON_SPECIES } from '../data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../data/roster';
import {
  DRAFT_BUDGET,
  canDraftSpecies,
  getDraftCost,
  getSpeciesBuildTags,
} from '../engine/rules';
import {
  computeTypeEffectiveness,
  getSpeciesAttackType,
  getSpeciesTypes,
  type PokemonElementType,
} from '../engine/typeChart';
import type { BuildTag, PokemonClass, PokemonSpecies } from '../types';
import { BUILD_TAGS } from './glossary';

export const CLASS_ORDER: readonly PokemonClass[] = [
  'Defender',
  'Brawler',
  'Marksman',
  'Blaster',
  'Support',
  'Specialist',
];

export const ACTIVE_SPECIES: readonly PokemonSpecies[] = [...ACTIVE_SPECIES_IDS]
  .map((id) => POKEMON_SPECIES[id])
  .filter((sp): sp is PokemonSpecies => Boolean(sp))
  .sort((a, b) => Number(a.id) - Number(b.id));

export interface DraftRoster {
  owned: PokemonSpecies[];
  locked: PokemonSpecies[];
}

/** Playable species, owned first; base forms come before evolved ones. */
export function getDraftRoster(unlockedIds: readonly string[]): DraftRoster {
  const unlocked = new Set(unlockedIds);
  const stage = (sp: PokemonSpecies): number =>
    getBaseFamilyId(sp.id) === sp.id ? 0 : 1;
  const sorted = [...ACTIVE_SPECIES].sort(
    (a, b) => stage(a) - stage(b) || Number(a.id) - Number(b.id),
  );
  return {
    owned: sorted.filter((sp) => unlocked.has(sp.id)),
    locked: sorted.filter((sp) => !unlocked.has(sp.id)),
  };
}

export interface DraftCoverage {
  classes: Array<{ id: PokemonClass; count: number }>;
  attackTypes: PokemonElementType[];
  buildTags: Array<{ tag: BuildTag; count: number }>;
  melee: number;
  ranged: number;
  /** Which of the given enemies someone on the team is strong against. */
  threats: Array<{ speciesId: string; answered: boolean }>;
}

export function getDraftCoverage(
  draftIds: readonly string[],
  enemyIds: readonly string[],
): DraftCoverage {
  const team = draftIds
    .map((id) => POKEMON_SPECIES[id])
    .filter((sp): sp is PokemonSpecies => Boolean(sp));
  const attackTypes = [
    ...new Set(team.map((sp) => getSpeciesAttackType(sp.id))),
  ];
  const teamTags = team.map((sp) => getSpeciesBuildTags(sp.id));
  return {
    classes: CLASS_ORDER.map((id) => ({
      id,
      count: team.filter(
        (sp) => sp.pokeClass === id || sp.secondaryClass === id,
      ).length,
    })),
    attackTypes,
    buildTags: BUILD_TAGS.map((tag) => ({
      tag,
      count: teamTags.filter((tags) => tags.includes(tag)).length,
    })).filter((t) => t.count > 0),
    melee: team.filter((sp) => sp.range <= 1).length,
    ranged: team.filter((sp) => sp.range > 1).length,
    threats: enemyIds.map((speciesId) => ({
      speciesId,
      answered: attackTypes.some(
        (t) =>
          computeTypeEffectiveness(t, getSpeciesTypes(speciesId)).multiplier >
          1,
      ),
    })),
  };
}

/** A random legal team that spends as much of the budget as it can. */
export function suggestTeam(
  ownedIds: readonly string[],
  rng: () => number,
  budget = DRAFT_BUDGET,
): string[] {
  const pool = ownedIds.filter((id) => ACTIVE_SPECIES_IDS.has(id));
  let best: string[] = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const team: string[] = [];
    for (const id of shuffled) {
      if (canDraftSpecies(team, id, budget)) team.push(id);
    }
    if (getDraftCost(team) > getDraftCost(best)) best = team;
    if (getDraftCost(best) === budget) break;
  }
  return best;
}
