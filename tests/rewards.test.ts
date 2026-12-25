import { afterEach, describe, expect, it } from 'vitest';
import { CLASS_MINOR_UPGRADES } from '../src/data/classes';
import { getBaseFamilyId } from '../src/data/evolutions';
import { HELD_ITEMS, POKEMON_SPECIES, REWARD_POOL } from '../src/data/pokemon';
import { isActiveSpecies } from '../src/data/roster';
import { RUN_WAVE_COUNT, WAVE_DEFINITIONS } from '../src/data/waves';
import {
  type EvolvableUnit,
  RARE_CANDY_COST,
  type RewardChoiceOptions,
  SHOP_OFFER_COUNT,
  countTeamBuildTags,
  doesMinorUpgradeMatchSpecies,
  generateRewardChoices,
  getShopRerollCost,
  getSpeciesBuildTags,
  getWaveClearGold,
  getWaveTotals,
  pickShopItemIds,
} from '../src/engine/rules';
import type { BuildTag, RewardOption } from '../src/types';

function seededRng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const STARTING_TEAM = new Set(['0007', '0025', '0074', '0001', '0016']);
const EVOLVABLE: EvolvableUnit[] = [
  { uid: 'u1', speciesId: '0007', targetSpeciesId: '0008' },
  { uid: 'u2', speciesId: '0025', targetSpeciesId: '0026' },
];

const isRelic = (r: RewardOption) =>
  r.kind === 'artifact' || r.kind === 'upgrade';

function rollMany(
  count: number,
  options: Partial<RewardChoiceOptions> = {},
): RewardOption[][] {
  const rng = seededRng(42);
  return Array.from({ length: count }, (_, i) =>
    generateRewardChoices({
      ownedSpeciesIds: STARTING_TEAM,
      ownedUpgrades: [],
      ownedArtifacts: [],
      evolvableUnits: EVOLVABLE,
      wave: 1 + (i % RUN_WAVE_COUNT),
      rng,
      ...options,
    }),
  );
}

const ALL_RELIC_IDS = REWARD_POOL.map((r) => r.id);
const ALL_TEAM_UPGRADE_IDS = [...STARTING_TEAM].flatMap((id) =>
  CLASS_MINOR_UPGRADES.filter((u) =>
    doesMinorUpgradeMatchSpecies(u, POKEMON_SPECIES[id]),
  ).map((u) => u.id),
);

describe('generateRewardChoices', () => {
  it('always offers exactly one relic or class upgrade beside two team rewards', () => {
    const rolls = rollMany(500);
    for (const cards of rolls) {
      expect(cards).toHaveLength(3);
      expect(new Set(cards.map((c) => c.id)).size).toBe(3);
      expect(cards.filter(isRelic)).toHaveLength(1);
      expect(new Set(cards.map((c) => c.kind)).size).toBe(3);
    }
    const kinds = new Set(rolls.flat().map((c) => c.kind));
    expect(kinds).toEqual(
      new Set(['artifact', 'upgrade', 'evolve', 'recruit', 'item']),
    );
  });

  it.each(['evolve', 'recruit', 'item'] as const)(
    'offers %s often but not every wave',
    (kind) => {
      const share =
        rollMany(600).filter((cards) => cards.some((c) => c.kind === kind))
          .length / 600;
      expect(share).toBeGreaterThan(0.5);
      expect(share).toBeLessThan(0.85);
    },
  );

  it('adds a fourth card with the Shiny Charm, covering every kind', () => {
    for (const cards of rollMany(50, { ownedArtifacts: ['shiny_charm'] })) {
      expect(cards).toHaveLength(4);
      expect(cards.filter(isRelic)).toHaveLength(1);
      expect(cards.some((c) => c.id === 'shiny_charm')).toBe(false);
    }
  });

  it('never repeats owned relics and still fills the row when they run out', () => {
    const [last, ...owned] = ALL_RELIC_IDS;
    for (const cards of rollMany(20, {
      ownedArtifacts: owned.filter((id) => id !== 'shiny_charm'),
      ownedUpgrades: ALL_TEAM_UPGRADE_IDS,
    })) {
      const relics = cards.filter(isRelic).map((c) => c.id);
      expect(relics).toHaveLength(1);
      expect([last, 'shiny_charm']).toContain(relics[0]);
    }

    for (const cards of rollMany(20, {
      ownedArtifacts: ALL_RELIC_IDS.filter((id) => id !== 'shiny_charm'),
      ownedUpgrades: [...ALL_TEAM_UPGRADE_IDS, 'shiny_charm'],
      canRecruit: false,
      evolvableUnits: [],
    })) {
      expect(cards).toHaveLength(3);
      expect(cards.every((c) => c.kind === 'item')).toBe(true);
    }
  });

  it('recruits only active species from lines the team does not have', () => {
    const recruits = rollMany(600)
      .flat()
      .filter((c) => c.kind === 'recruit');
    expect(recruits.length).toBeGreaterThan(0);
    const teamLines = new Set([...STARTING_TEAM].map(getBaseFamilyId));
    for (const { speciesId } of recruits) {
      expect(isActiveSpecies(speciesId!)).toBe(true);
      expect(teamLines.has(getBaseFamilyId(speciesId!))).toBe(false);
    }
    expect(
      rollMany(50, { canRecruit: false })
        .flat()
        .some((c) => c.kind === 'recruit'),
    ).toBe(false);
  });

  it('describes evolve cards for the unit they belong to', () => {
    const evolve = rollMany(20)
      .flat()
      .find((c) => c.kind === 'evolve' && c.unitUid === 'u1');
    expect(evolve).toMatchObject({
      id: 'evolve_u1_0008',
      speciesId: '0007',
      targetSpeciesId: '0008',
    });
  });

  it('replaces every card on a reroll, and reuses old ones only as a last resort', () => {
    const first = rollMany(1)[0];
    const exclude = new Set(first.map((c) => c.id));
    for (const cards of rollMany(50, { excludeRewardIds: exclude })) {
      expect(cards).toHaveLength(3);
      expect(cards.some((c) => exclude.has(c.id))).toBe(false);
    }

    const everything = {
      has: () => true,
    } as unknown as ReadonlySet<string>;
    const cards = rollMany(1, { excludeRewardIds: everything })[0];
    expect(cards).toHaveLength(3);
    expect(cards.filter(isRelic)).toHaveLength(1);
  });

  it('shifts recruits from Common to rarer species as the run goes on', () => {
    const rarePlusShare = (wave: number): number => {
      const recruits = rollMany(600, { wave })
        .flat()
        .filter((c) => c.kind === 'recruit');
      const rare = recruits.filter(
        (c) => c.rarity !== 'Common' && c.rarity !== 'Uncommon',
      );
      return rare.length / recruits.length;
    };
    expect(rarePlusShare(1)).toBeLessThan(0.3);
    expect(rarePlusShare(RUN_WAVE_COUNT)).toBeGreaterThan(rarePlusShare(1) * 2);
  });
});

describe('Build tags in rewards', () => {
  // Tag a few entries for the test only, so it holds for any catalog.
  const restore: (() => void)[] = [];
  function tagEntry(
    entry: { tags?: readonly BuildTag[] },
    tags: readonly BuildTag[] | undefined,
  ): void {
    const previous = entry.tags;
    restore.push(() => {
      entry.tags = previous;
    });
    entry.tags = tags;
  }
  afterEach(() => {
    for (const undo of restore.splice(0).reverse()) undo();
  });

  it('carries tags to relic, item, recruit and evolve cards', () => {
    for (const relic of REWARD_POOL) tagEntry(relic, ['storm']);
    for (const item of Object.values(HELD_ITEMS)) tagEntry(item, ['toxic']);
    for (const sp of Object.values(POKEMON_SPECIES)) {
      sp.branches.forEach((b, i) =>
        tagEntry(b, i === 0 ? ['blink', 'storm'] : ['blink']),
      );
    }
    expect(getSpeciesBuildTags('0025')).toEqual(['blink', 'storm']);
    const cards = rollMany(50).flat();
    const expected: Partial<Record<RewardOption['kind'], BuildTag[]>> = {
      artifact: ['storm'],
      item: ['toxic'],
      recruit: ['blink', 'storm'],
      evolve: ['blink', 'storm'],
    };
    for (const card of cards) {
      if (card.kind !== 'upgrade') {
        expect(card.tags, card.id).toEqual(expected[card.kind]);
      }
    }
  });

  it('leans the relic slot towards team tags without locking it', () => {
    const favoured = REWARD_POOL[0];
    for (const relic of REWARD_POOL) tagEntry(relic, ['fortress']);
    tagEntry(favoured, ['storm']);
    const countFavoured = (teamTags: BuildTag[]): number =>
      rollMany(1000, { teamTags })
        .flat()
        .filter((c) => c.id === favoured.id).length;
    const neutral = countFavoured([]);
    const biased = countFavoured(['storm']);
    expect(biased).toBeGreaterThan(neutral * 1.4);
    expect(biased).toBeLessThan(700);
  });

  it('counts tags from branches, held items, relics and class upgrades', () => {
    const [branch, other] = POKEMON_SPECIES['0025'].branches;
    const item = Object.values(HELD_ITEMS)[0];
    const relic = REWARD_POOL[0];
    tagEntry(branch, ['storm', 'battery']);
    tagEntry(other, ['toxic']);
    tagEntry(item, ['storm']);
    tagEntry(relic, ['storm']);
    expect(
      countTeamBuildTags({
        units: [
          { speciesId: '0025', branchId: branch.id, heldItems: [item.id] },
          { speciesId: '0025', branchId: null },
        ],
        artifacts: [relic.id, 'unknown'],
        upgrades: ['unknown'],
      }),
    ).toEqual({ storm: 3, battery: 1 });
  });
});

describe('Shop and income', () => {
  it('restocks 4 distinct items every wave and swaps all of them on a reroll', () => {
    const rng = seededRng(7);
    for (let wave = 1; wave <= RUN_WAVE_COUNT; wave++) {
      const offers = pickShopItemIds(rng, SHOP_OFFER_COUNT, wave);
      expect(offers).toHaveLength(4);
      expect(new Set(offers).size).toBe(4);
      const rerolled = pickShopItemIds(
        rng,
        SHOP_OFFER_COUNT,
        wave,
        RUN_WAVE_COUNT,
        offers,
      );
      expect(rerolled).toHaveLength(4);
      expect(rerolled.some((id) => offers.includes(id))).toBe(false);
    }
  });

  it('stocks rarer items later in the run', () => {
    const rarePlus = (wave: number): number => {
      const rng = seededRng(1337);
      return Array.from({ length: 200 }, () =>
        pickShopItemIds(rng, SHOP_OFFER_COUNT, wave),
      )
        .flat()
        .filter((id) =>
          ['Rare', 'Epic', 'Legendary'].includes(HELD_ITEMS[id].rarity!),
        ).length;
    };
    expect(rarePlus(RUN_WAVE_COUNT)).toBeGreaterThan(rarePlus(1) * 1.5);
  });

  it.each([
    [0, 1, 10],
    [1, 1, 15],
    [2, 1, 23],
    [0, 11, 20],
    [1, 11, 30],
    [-1, 0, 10],
  ])('charges for shop reroll %i on wave %i: %i', (used, wave, cost) => {
    expect(getShopRerollCost(used, wave)).toBe(cost);
  });

  it.each([
    [1, 'normal', 45],
    [14, 'normal', 110],
    [1, 'easy', 50],
    [14, 'expert', 94],
  ] as const)('pays wave %i on %s: %i', (wave, difficulty, gold) => {
    expect(getWaveClearGold(wave, difficulty)).toBe(gold);
  });

  it('pays for about one meaningful purchase per wave, never two of the big ones', () => {
    const income = WAVE_DEFINITIONS.slice(0, -1).map((w) => {
      const { killGold, clearGold } = getWaveTotals(w, 'normal');
      return killGold + clearGold;
    });
    for (const gold of income) {
      expect(gold).toBeGreaterThan(100);
      expect(gold).toBeLessThan(RARE_CANDY_COST * 2);
    }
    const average = income.reduce((a, b) => a + b, 0) / income.length;
    expect(average).toBeGreaterThan(RARE_CANDY_COST);
    expect(average).toBeLessThan(RARE_CANDY_COST * 1.5);
    expect(income.at(-1)!).toBeGreaterThan(income[0]);
  });
});
