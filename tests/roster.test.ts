import { describe, expect, it } from 'vitest';
import { getEvolutionTargets } from '../src/data/evolutions';
import {
  INITIAL_ACTIVE_IDS,
  POKEMON_SPECIES,
  STARTER_UNLOCKED_IDS,
} from '../src/data/pokemon';
import {
  ACTIVE_LINE_BASE_IDS,
  ACTIVE_SPECIES_IDS,
  isActiveSpecies,
} from '../src/data/roster';
import {
  DRAFT_BUDGET,
  MAX_ACTIVE_UNITS,
  canDraftSpecies,
  getDraftCost,
} from '../src/engine/rules';

/** Greedily drafts `order` the way the draft screen would allow. */
function draftTeam(order: readonly string[]): string[] {
  return order.reduce<string[]>(
    (team, id) => (canDraftSpecies(team, id) ? [...team, id] : team),
    [],
  );
}

describe('Active roster', () => {
  it('covers 30 lines, with evolved forms and rarities for all of them', () => {
    expect(ACTIVE_LINE_BASE_IDS).toHaveLength(30);
    for (const id of ACTIVE_SPECIES_IDS) {
      expect(POKEMON_SPECIES[id], id).toBeDefined();
      expect(POKEMON_SPECIES[id].rarity, id).toBeDefined();
    }
  });

  it('keeps base forms cheap and charges more for every evolution', () => {
    const baseCosts = ACTIVE_LINE_BASE_IDS.map(
      (id) => POKEMON_SPECIES[id].draftCost,
    );
    expect(Math.max(...baseCosts)).toBeLessThanOrEqual(4);
    expect(baseCosts.filter((c) => c <= 3).length).toBeGreaterThanOrEqual(24);
    for (const id of ACTIVE_SPECIES_IDS) {
      for (const targetId of getEvolutionTargets(id)) {
        expect(
          POKEMON_SPECIES[targetId].draftCost,
          `${id} -> ${targetId}`,
        ).toBeGreaterThan(POKEMON_SPECIES[id].draftCost);
      }
    }
  });

  it('rejects dormant species in the draft even when they fit the budget', () => {
    expect(isActiveSpecies('0019')).toBe(false);
    expect(POKEMON_SPECIES['0019'].draftCost).toBeLessThan(DRAFT_BUDGET);
    expect(canDraftSpecies([], '0019')).toBe(false);
    expect(canDraftSpecies([], '0025')).toBe(true);
  });
});

describe('Starting roster', () => {
  it('has 9 active base forms flagged as starters', () => {
    expect(STARTER_UNLOCKED_IDS).toHaveLength(9);
    const bases: readonly string[] = ACTIVE_LINE_BASE_IDS;
    for (const id of STARTER_UNLOCKED_IDS) expect(bases).toContain(id);
    const flagged = Object.values(POKEMON_SPECIES)
      .filter((sp) => sp.unlockedStarter)
      .map((sp) => sp.id);
    expect(flagged.sort()).toEqual([...STARTER_UNLOCKED_IDS].sort());
  });

  it('recommends a legal team that spends the whole budget', () => {
    expect(draftTeam(INITIAL_ACTIVE_IDS)).toEqual(INITIAL_ACTIVE_IDS);
    expect(getDraftCost(INITIAL_ACTIVE_IDS)).toBe(DRAFT_BUDGET);
    for (const id of INITIAL_ACTIVE_IDS) {
      expect(STARTER_UNLOCKED_IDS).toContain(id);
    }
  });

  it.each([
    ['storm', ['0007', '0025', '0035', '0074', '0016']],
    ['toxic', ['0092', '0001', '0004', '0074', '0016']],
    ['blink', ['0063', '0092', '0016', '0025', '0007']],
  ])('allows a five-unit %s team for exactly 10 points', (_, ids) => {
    expect(draftTeam(ids)).toEqual(ids);
    expect(getDraftCost(ids)).toBe(DRAFT_BUDGET);
  });

  it('forces a choice: no legal team holds more than 5 starters', () => {
    const cheapestFirst = [...STARTER_UNLOCKED_IDS].sort(
      (a, b) => POKEMON_SPECIES[a].draftCost - POKEMON_SPECIES[b].draftCost,
    );
    const team = draftTeam(cheapestFirst);
    expect(team).toHaveLength(5);
    expect(team.length).toBeLessThan(MAX_ACTIVE_UNITS);
  });
});
