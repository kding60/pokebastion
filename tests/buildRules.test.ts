import { describe, expect, it } from 'vitest';
import { CLASS_MINOR_UPGRADES } from '../src/data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../src/data/items';
import { POKEMON_SPECIES } from '../src/data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../src/data/roster';
import {
  compileTeam,
  DEFAULT_BUILD_RULES,
  getUnitRules,
  isTriggered,
  type BuildRules,
} from '../src/engine/effects';
import type { BuildEffect } from '../src/engine/effectTypes';
import { getSpeciesKit } from '../src/engine/kits';
import {
  applyStatus,
  createStatusState,
  getStacks,
  makeStatusApplication,
  reactToHit,
} from '../src/engine/status';
import type { PokemonClass } from '../src/types';

type RuleKey = keyof BuildRules;

/** Something that changes a rule, and what it takes to have it in a run. */
interface Source {
  name: string;
  rules: Set<RuleKey>;
  slot: 'relic' | 'item' | 'upgrade' | 'branch' | 'kit';
  id: string;
  speciesId?: string;
  targetClass?: PokemonClass;
}

function rulesOf(effects: readonly BuildEffect[] | undefined): Set<RuleKey> {
  const keys = new Set<RuleKey>();
  for (const effect of effects ?? []) {
    if (!isTriggered(effect) && effect.mod === 'rule') keys.add(effect.rule);
  }
  return keys;
}

const SOURCES: Source[] = [
  ...Object.values(ARTIFACT_CATALOG).map((r): Source => ({
    name: r.name,
    rules: rulesOf(r.effects),
    slot: 'relic',
    id: r.id,
    targetClass: r.targetClass,
  })),
  ...Object.values(HELD_ITEM_CATALOG).map((i): Source => ({
    name: i.name,
    rules: rulesOf(i.effects),
    slot: 'item',
    id: i.id,
  })),
  ...CLASS_MINOR_UPGRADES.map((u): Source => ({
    name: u.name,
    rules: rulesOf(u.effects),
    slot: 'upgrade',
    id: u.id,
    targetClass: u.targetClass,
  })),
  ...[...ACTIVE_SPECIES_IDS].flatMap((speciesId): Source[] => [
    {
      name: `${speciesId} kit`,
      rules: rulesOf(getSpeciesKit(speciesId).effects),
      slot: 'kit',
      id: speciesId,
      speciesId,
    },
    ...POKEMON_SPECIES[speciesId].branches.map((b): Source => ({
      name: b.name,
      rules: rulesOf(b.effects),
      slot: 'branch',
      id: b.id,
      speciesId,
    })),
  ]),
].filter((s) => s.rules.size > 0);

/** A species both sources can apply to, or null if they never meet. */
function findHolder(a: Source, b: Source): string | null {
  if (a.slot === 'branch' && b.slot === 'branch') return null;
  if (a.speciesId && b.speciesId && a.speciesId !== b.speciesId) return null;
  const fits = (id: string): boolean => {
    const { pokeClass, secondaryClass } = POKEMON_SPECIES[id];
    return [a, b].every(
      ({ targetClass }) =>
        !targetClass || [pokeClass, secondaryClass].includes(targetClass),
    );
  };
  const candidates = a.speciesId ?? b.speciesId;
  const pool = candidates ? [candidates] : [...ACTIVE_SPECIES_IDS];
  return pool.find(fits) ?? null;
}

function rulesWith(speciesId: string, sources: readonly Source[]): BuildRules {
  const ids = (slot: Source['slot']): string[] =>
    sources.filter((s) => s.slot === slot).map((s) => s.id);
  const team = compileTeam({
    members: [
      {
        uid: 'u',
        speciesId,
        branchId: ids('branch')[0] ?? null,
        heldItems: ids('item'),
      },
    ],
    artifacts: ids('relic'),
    upgrades: ids('upgrade'),
  });
  return getUnitRules(team, 'u');
}

/** Rules where a smaller number is stronger. 0 switches `poisonIdleMs` off. */
function strength(key: RuleKey, rules: BuildRules): number {
  if (key === 'freezeStacks') return -rules[key];
  if (key === 'poisonIdleMs') return rules[key] > 0 ? 1 / rules[key] : 0;
  return rules[key];
}

const PAIRS = SOURCES.flatMap((a, i) =>
  SOURCES.slice(i + 1).flatMap((b) => {
    const speciesId = findHolder(a, b);
    return speciesId === null
      ? []
      : [...a.rules]
          .filter((key) => b.rules.has(key))
          .map((key) => ({ key, a, b, speciesId }));
  }),
);

describe('two sources of the same rule', () => {
  it('are found for the rules that have them', () => {
    const keys = new Set(PAIRS.map((p) => p.key));
    for (const key of [
      'combustKeep',
      'conductRadius',
      'conductShock',
      'poisonMaxStacks',
      'overflowPct',
      'statusDurationPct',
    ] as const) {
      expect(keys).toContain(key);
    }
  });

  it.each(
    PAIRS.map((p) => [`${p.key}: ${p.a.name} + ${p.b.name}`, p] as const),
  )('%s never weaken each other', (_name, { key, a, b, speciesId }) => {
    const both = rulesWith(speciesId, [a, b]);
    for (const source of [a, b]) {
      expect(strength(key, both)).toBeGreaterThanOrEqual(
        strength(key, rulesWith(speciesId, [source])),
      );
    }
    expect(Number.isFinite(both[key])).toBe(true);
    expect(both.freezeStacks).toBeGreaterThanOrEqual(1);
  });

  it.each(
    PAIRS.filter((p) => p.key === 'combustKeep').map(
      (p) => [`${p.a.name} + ${p.b.name}`, p] as const,
    ),
  )('%s still Combust, and keep more Poison', (_name, pair) => {
    const combust = (sources: Source[]): [number, number] => {
      const rules = rulesWith(pair.speciesId, sources);
      const state = createStatusState();
      applyStatus(state, makeStatusApplication('poison', 8, 'u', 100));
      const result = reactToHit(state, { element: 'Fire', damage: 100 }, rules);
      return [result.combust?.damage ?? 0, getStacks(state, 'poison')];
    };
    const [damage, kept] = combust([pair.a, pair.b]);
    expect(damage).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(combust([pair.a])[1]);
    expect(kept).toBeLessThan(8);
  });

  it('always consume at least one stack, whatever the rule says', () => {
    const state = createStatusState();
    applyStatus(state, makeStatusApplication('poison', 4, 'u', 100));
    const rules = { ...DEFAULT_BUILD_RULES, combustKeep: 1 };
    const { combust } = reactToHit(
      state,
      { element: 'Fire', damage: 100 },
      rules,
    );
    expect(combust?.stacks).toBe(1);
  });
});
