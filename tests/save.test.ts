import { describe, expect, it } from 'vitest';
import { POKEMON_SPECIES, STARTER_UNLOCKED_IDS } from '../src/data/pokemon';
import { ACTIVE_SPECIES_IDS, isActiveSpecies } from '../src/data/roster';
import { RUN_DIFFICULTIES, RUN_WAVE_COUNT } from '../src/data/waves';
import {
  ACHIEVEMENTS,
  EGG_DUPLICATE_SHARDS,
  EGG_PROGRESS_PER_EGG,
  FIRST_CLEAR_EGGS,
  PITY_WIN_THRESHOLD,
  REPEAT_WIN_BONUS_EGG,
  VICTORY_SQUAD_SHARDS,
  VICTORY_UNIVERSAL_SHARDS,
  getSpeciesRarity,
} from '../src/engine/progression';
import {
  type PlayerSave,
  type RunVictoryParams,
  SAVE_STORAGE_KEY,
  addShardsToSpecies,
  applyRunDefeatRewards,
  applyRunVictoryRewards,
  buildPokemonProgressMap,
  createDefaultSave,
  getUnlockedIds,
  hatchEggFromSave,
  isPokemonUnlocked,
  loadPlayerSave,
  persistPlayerSave,
  unlockPokemon,
  unlockSpeciesWithShards,
  upgradeSpeciesPotential,
} from '../src/engine/save';

describe('PlayerSave & Unlock State', () => {
  it('unlocks exactly the 9 starters by default', () => {
    const save = createDefaultSave();
    expect(isPokemonUnlocked(save, '0001')).toBe(true);
    expect(isPokemonUnlocked(save, '0037')).toBe(false);
    expect(getUnlockedIds(save).sort()).toEqual(STARTER_UNLOCKED_IDS);
  });

  it('unlocks new species and preserves future shiny/mastery fields across save/load', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };

    const save = loadPlayerSave(mockStorage);
    expect(unlockPokemon(save, '0133')).toBe(true);
    expect(unlockPokemon(save, '0133')).toBe(false);
    save.pokemon['0133'].shiny = true;
    save.pokemon['0133'].mastery = 4;
    persistPlayerSave(save, mockStorage);

    const reloaded = loadPlayerSave(mockStorage);
    expect(isPokemonUnlocked(reloaded, '0133')).toBe(true);
    expect(reloaded.pokemon['0133'].shiny).toBe(true);
    expect(reloaded.pokemon['0133'].mastery).toBe(4);
    expect(isPokemonUnlocked(reloaded, '0001')).toBe(true);
  });

  it('falls back safely on corrupt storage', () => {
    const corruptStorage = {
      getItem: (k: string) => (k === SAVE_STORAGE_KEY ? '{bad json' : null),
    };
    const save = loadPlayerSave(corruptStorage);
    expect(getUnlockedIds(save).sort()).toEqual(STARTER_UNLOCKED_IDS);
  });

  it('handles null/missing storage, invalid schemas, starter protection, throwing setItem, and custom starters', () => {
    // null storage and missing key
    expect(getUnlockedIds(loadPlayerSave(null)).sort()).toEqual(
      STARTER_UNLOCKED_IDS,
    );
    expect(
      getUnlockedIds(loadPlayerSave({ getItem: () => null })).sort(),
    ).toEqual(STARTER_UNLOCKED_IDS);

    // wrong version & non-object pokemon
    expect(
      getUnlockedIds(
        loadPlayerSave({
          getItem: () => JSON.stringify({ version: 2, pokemon: {} }),
        }),
      ).sort(),
    ).toEqual(STARTER_UNLOCKED_IDS);
    expect(
      getUnlockedIds(
        loadPlayerSave({
          getItem: () => JSON.stringify({ version: 1, pokemon: 'bad' }),
        }),
      ).sort(),
    ).toEqual(STARTER_UNLOCKED_IDS);

    // invalid entry ignored & starter unlocked: false cannot lock a starter
    const withInvalid = loadPlayerSave({
      getItem: () =>
        JSON.stringify({
          version: 1,
          pokemon: {
            '0001': { unlocked: false },
            '0133': 'invalid_entry',
            '0150': { unlocked: true, shiny: true },
          },
        }),
    });
    expect(isPokemonUnlocked(withInvalid, '0001')).toBe(true);
    expect(isPokemonUnlocked(withInvalid, '0133')).toBe(false);
    expect(isPokemonUnlocked(withInvalid, '0150')).toBe(true);

    // persistPlayerSave with null storage or throwing setItem
    expect(() => persistPlayerSave(withInvalid, null)).not.toThrow();
    expect(() =>
      persistPlayerSave(withInvalid, {
        setItem: () => {
          throw new Error('QuotaExceededError');
        },
      }),
    ).not.toThrow();

    // createDefaultSave with custom starters
    const custom = createDefaultSave(['0025', '0133']);
    expect(getUnlockedIds(custom).sort()).toEqual(['0025', '0133']);
  });
});

describe('Shards, Potential, Eggs, Pity & Run Victory Rewards', () => {
  it('adds shards to species and overflows to universalShards when unlocked and at ★5 potential', () => {
    const save = createDefaultSave();
    // Locked species accumulates species shards
    expect(addShardsToSpecies(save, '0133', 10)).toEqual({
      speciesShardsAdded: 10,
      universalShardsAdded: 0,
    });
    expect(save.pokemon['0133'].shards).toBe(10);
    expect(save.universalShards).toBe(0);

    // Unlocked species below ★5 accumulates species shards
    expect(addShardsToSpecies(save, '0001', 12)).toEqual({
      speciesShardsAdded: 12,
      universalShardsAdded: 0,
    });
    expect(save.pokemon['0001'].shards).toBe(12);

    // Unlocked species at ★5 overflows to universalShards
    save.pokemon['0001'].mastery = 5;
    expect(addShardsToSpecies(save, '0001', 8)).toEqual({
      speciesShardsAdded: 0,
      universalShardsAdded: 8,
    });
    expect(save.pokemon['0001'].shards).toBe(12);
    expect(save.universalShards).toBe(8);
  });

  it('unlocks species with species shards + universal shards and upgrades potential ★0..★5', () => {
    const save = createDefaultSave();
    // '0133' (Eevee) is Uncommon -> unlock cost 25
    addShardsToSpecies(save, '0133', 20);
    save.universalShards = 10;

    // Without universal shards, 20 < 25 -> fails
    expect(unlockSpeciesWithShards(save, '0133', false)).toBe(false);
    // With universal shards, 20 + 5 -> succeeds
    expect(unlockSpeciesWithShards(save, '0133', true)).toBe(true);
    expect(isPokemonUnlocked(save, '0133')).toBe(true);
    expect(save.pokemon['0133'].shards).toBe(0);
    expect(save.universalShards).toBe(5);
    // Cannot unlock again
    expect(unlockSpeciesWithShards(save, '0133', true)).toBe(false);

    // Upgrade potential ★0 -> ★1 costs 15
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(false);
    addShardsToSpecies(save, '0133', 12); // 12 species + 5 universal = 17 >= 15
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(true);
    expect(save.pokemon['0133'].mastery).toBe(1);
    expect(save.pokemon['0133'].shards).toBe(0);
    expect(save.universalShards).toBe(2);

    // Upgrade ★1 -> ★5
    save.universalShards = 15 + 30 + 50 + 75 + 100;
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(true); // ★2 (30)
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(true); // ★3 (50)
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(true); // ★4 (75)
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(true); // ★5 (100)
    expect(save.pokemon['0133'].mastery).toBe(5);
    // Cannot upgrade past ★5
    expect(upgradeSpeciesPotential(save, '0133', true)).toBe(false);

    const progress = buildPokemonProgressMap(save);
    expect(progress['0133']).toEqual({
      unlocked: true,
      shards: 0,
      potential: 5,
    });
  });

  it('hatches eggs unowned-first and converts duplicates to shards (or universal overflow)', () => {
    const save = createDefaultSave([]);
    expect(hatchEggFromSave(save, 'master')).toBeNull();

    save.eggs = { common: 0, rare: 0, master: 2 };
    // rng() = 0.8 lands in the Legendary band, which pays an Epic for now.
    const first = hatchEggFromSave(save, 'master', () => 0.8);
    expect(first!.rarity).toBe('Epic');
    expect(getSpeciesRarity(first!.speciesId)).toBe('Epic');
    expect(first!.wasNewUnlock).toBe(true);
    expect(first!.shardsAwarded).toBe(0);
    expect(save.eggs.master).toBe(1);
    expect(isPokemonUnlocked(save, first!.speciesId)).toBe(true);

    // Max out every active Epic to verify duplicate + overflow
    for (const id of ACTIVE_SPECIES_IDS) {
      if (getSpeciesRarity(id) !== 'Epic') continue;
      unlockPokemon(save, id);
      save.pokemon[id].mastery = 5;
    }
    const dup = hatchEggFromSave(save, 'master', () => 0.8);
    expect(dup!.wasNewUnlock).toBe(false);
    expect(dup!.shardsAwarded).toBe(0);
    expect(dup!.universalShardsAwarded).toBe(EGG_DUPLICATE_SHARDS.Epic);
    expect(save.universalShards).toBe(EGG_DUPLICATE_SHARDS.Epic);
  });

  it('converts leftover species shards into universalShards when reaching ★5', () => {
    const save = createDefaultSave(['0001']);
    save.pokemon['0001'] = { unlocked: true, mastery: 4, shards: 125 };
    save.universalShards = 5;

    expect(upgradeSpeciesPotential(save, '0001')).toBe(true);
    expect(save.pokemon['0001'].mastery).toBe(5);
    expect(save.pokemon['0001'].shards).toBe(0);
    // ★4 -> ★5 costs 100 shards; 25 leftover converted to universalShards
    expect(save.universalShards).toBe(30);
  });

  it('validates, floors, and clamps mastery and shards in loadPlayerSave', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    store.set(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        pokemon: {
          '0001': { unlocked: true, mastery: 99.7, shards: 14.9 },
          '0004': { unlocked: true, mastery: -2, shards: -5 },
          '0007': { unlocked: true, mastery: null, shards: null },
        },
      }),
    );

    const loaded = loadPlayerSave(mockStorage);
    expect(loaded.pokemon['0001'].mastery).toBe(5);
    expect(loaded.pokemon['0001'].shards).toBe(14);
    expect(loaded.pokemon['0004'].mastery).toBeUndefined();
    expect(loaded.pokemon['0004'].shards).toBeUndefined();
    expect(loaded.pokemon['0007'].mastery).toBeUndefined();
    expect(loaded.pokemon['0007'].shards).toBeUndefined();
  });
});

describe('Dormant species in saves', () => {
  const OLD_SAVE = {
    version: 1,
    pokemon: {
      '0001': { unlocked: true, mastery: 2, shards: 7 },
      '0004': { unlocked: true },
      '0007': { unlocked: true },
      '0019': { unlocked: true, shiny: true, mastery: 3, shards: 11 },
      '0150': { unlocked: false, shards: 40 },
    },
    universalShards: 500,
    eggs: { common: 1, rare: 2, master: 0 },
    pityWins: 2,
    clearedMaps: ['viridian_outpost'],
    achievements: ['first_victory'],
    wins: 1,
  };
  const loadOld = () =>
    loadPlayerSave({ getItem: () => JSON.stringify(OLD_SAVE) });

  it('gains the new starters and keeps everything the old save had', () => {
    const save = loadOld();
    expect(getUnlockedIds(save).sort()).toEqual(
      [...STARTER_UNLOCKED_IDS].sort(),
    );
    expect(save).toMatchObject({
      ...OLD_SAVE,
      eggProgress: 0,
      clearedDifficulties: [],
    });
  });

  it('keeps dormant entries through load and save, but never lists them', () => {
    const save = loadOld();
    let stored = '';
    persistPlayerSave(save, {
      setItem: (_key, value) => {
        stored = value;
      },
    });
    const reloaded = loadPlayerSave({ getItem: () => stored });
    expect(reloaded).toEqual(save);
    expect(reloaded.pokemon['0019']).toEqual(OLD_SAVE.pokemon['0019']);
    expect(reloaded.pokemon['0150']).toEqual(OLD_SAVE.pokemon['0150']);

    expect(getUnlockedIds(reloaded)).not.toContain('0019');
    const progress = buildPokemonProgressMap(reloaded);
    expect(Object.keys(progress).sort()).toEqual(
      [...ACTIVE_SPECIES_IDS].sort(),
    );
  });

  it('refuses to spend shards on dormant species', () => {
    const save = loadOld();
    expect(unlockSpeciesWithShards(save, '0150')).toBe(false);
    expect(upgradeSpeciesPotential(save, '0019')).toBe(false);
    expect(save.universalShards).toBe(OLD_SAVE.universalShards);
  });

  it('reads the new fields back and drops unknown difficulties', () => {
    const save = loadPlayerSave({
      getItem: () =>
        JSON.stringify({
          ...OLD_SAVE,
          eggProgress: 9.8,
          clearedDifficulties: ['easy', 'nightmare', 3],
        }),
    });
    expect(save.eggProgress).toBe(9);
    expect(save.clearedDifficulties).toEqual(['easy']);
  });
});

describe('Run rewards', () => {
  const SQUAD = ['0001', '0004', '0007'];
  const MISS = () => 0.99;

  function win(
    save: PlayerSave,
    params: Partial<RunVictoryParams> = {},
  ): ReturnType<typeof applyRunVictoryRewards> {
    return applyRunVictoryRewards(save, {
      mapId: 'viridian_outpost',
      difficulty: 'normal',
      squadSpeciesIds: SQUAD,
      units: [],
      coreHp: 10,
      coreMaxHp: 1000,
      rng: MISS,
      ...params,
    });
  }

  /** A save where nothing one-off is left to earn. */
  function veteranSave(): PlayerSave {
    const save = createDefaultSave();
    save.wins = 50;
    save.achievements = ACHIEVEMENTS.map((a) => a.id);
    save.clearedDifficulties = RUN_DIFFICULTIES.map((d) => d.id);
    return save;
  }

  it('pays squad shards, eggs and achievements on the first clear', () => {
    const save = createDefaultSave();
    const reward = win(save, {
      difficulty: 'easy',
      squadSpeciesIds: [...SQUAD, '0019'], // a dormant species earns nothing
      coreHp: 1200,
      coreMaxHp: 1200,
    });
    expect(reward.firstClear).toBe(true);
    expect(reward.shardsBySpecies).toEqual(
      Object.fromEntries(SQUAD.map((id) => [id, VICTORY_SQUAD_SHARDS])),
    );
    expect(reward.universalShardsAwarded).toBe(VICTORY_UNIVERSAL_SHARDS.easy);
    expect(save.universalShards).toBe(VICTORY_UNIVERSAL_SHARDS.easy);
    expect(reward.newAchievements).toEqual([
      'first_victory',
      'perfect_core',
      'budget_squad',
    ]);
    // Common: full egg bar + first_victory. Rare: first clear + 2 achievements.
    expect(reward.eggsEarned).toEqual({ common: 2, rare: 3, master: 0 });
    expect(save.eggs).toEqual(reward.eggsEarned);
    expect(save.clearedMaps).toEqual(['viridian_outpost']);
    expect(save.clearedDifficulties).toEqual(['easy']);
  });

  it.each(RUN_DIFFICULTIES.map((d) => d.id))(
    'pays the %s first-clear eggs once, then a drop or pity bonus',
    (difficulty) => {
      const save = veteranSave();
      save.clearedDifficulties = [];
      const first = win(save, { difficulty });
      expect(first.firstClear).toBe(true);
      expect(first.eggsEarned).toEqual({
        rare: 0,
        master: 0,
        ...FIRST_CLEAR_EGGS[difficulty],
        common: 1,
      });

      const bonus = REPEAT_WIN_BONUS_EGG[difficulty];
      const plain = { common: 1, rare: 0, master: 0 };
      for (let i = 1; i < PITY_WIN_THRESHOLD; i++) {
        const repeat = win(save, { difficulty });
        expect(repeat.firstClear).toBe(false);
        expect(repeat.eggsEarned).toEqual(plain);
        expect(save.pityWins).toBe(i);
      }
      const pity = win(save, { difficulty });
      expect(pity.pityTriggered).toBe(true);
      expect(pity.eggsEarned).toEqual({ ...plain, [bonus]: plain[bonus] + 1 });
      expect(save.pityWins).toBe(0);

      const drop = win(save, { difficulty, rng: () => 0 });
      expect(drop.pityTriggered).toBe(false);
      expect(drop.eggsEarned[bonus]).toBe(plain[bonus] + 1);
    },
  );

  it('tracks first clears per difficulty', () => {
    const save = createDefaultSave();
    expect(win(save, { difficulty: 'easy' }).firstClear).toBe(true);
    expect(win(save, { difficulty: 'hard' }).firstClear).toBe(true);
    expect(win(save, { difficulty: 'easy' }).firstClear).toBe(false);
  });

  it.each([
    ['veteran_5', { wins: 4 }, {}],
    ['expert_clear', {}, { difficulty: 'expert' }],
    [
      'defender_bastion',
      {},
      { squadSpeciesIds: ['0007', '0074', '0095', '0143'] },
    ],
  ] as [string, Partial<PlayerSave>, Partial<RunVictoryParams>][])(
    'unlocks %s',
    (id, saveFields, params) => {
      const earned = win({ ...createDefaultSave(), ...saveFields }, params);
      expect(earned.newAchievements).toContain(id);
      const missed = win(createDefaultSave(), { difficulty: 'hard' });
      expect(missed.newAchievements).not.toContain(id);
    },
  );

  it('counts one line once for Iron Bastion, however often it evolved', () => {
    const { newAchievements } = win(createDefaultSave(), {
      squadSpeciesIds: ['0007', '0008', '0009', '0074'],
    });
    expect(newAchievements).not.toContain('defender_bastion');
  });

  it.each(ACHIEVEMENTS.filter((a) => a.build).map((a) => [a.id, a.build!]))(
    'unlocks %s with 3 specialized units, not 2',
    (id, build) => {
      const branch = POKEMON_SPECIES['0025'].branches[0];
      const previous = branch.tags;
      branch.tags = [build.tag];
      try {
        const unit = { speciesId: '0025', branchId: branch.id };
        const unspecialized = { speciesId: '0025', branchId: null };
        const two = win(createDefaultSave(), {
          units: [unit, unit, unspecialized],
        });
        expect(two.newAchievements).not.toContain(id);
        const three = win(createDefaultSave(), { units: [unit, unit, unit] });
        expect(three.newAchievements).toContain(id);
      } finally {
        branch.tags = previous;
      }
    },
  );

  function lose(
    save: PlayerSave,
    waveReached: number,
    difficulty: RunVictoryParams['difficulty'] = 'normal',
  ): ReturnType<typeof applyRunDefeatRewards> {
    return applyRunDefeatRewards(save, {
      waveReached,
      maxWaves: RUN_WAVE_COUNT,
      difficulty,
      squadSpeciesIds: SQUAD,
    });
  }

  it.each([
    // wave, squad shards, universal shards on normal
    [0, 0, 0],
    [1, 0, 0],
    [3, 1, 0],
    [6, 2, 2],
    [11, 4, 4],
    [15, 6, 4],
    [99, 6, 4],
  ])('scales a loss on wave %i: %i shards, %i universal', (w, each, uni) => {
    const reward = lose(createDefaultSave(), w);
    expect(reward.shardsBySpecies).toEqual(
      each > 0 ? Object.fromEntries(SQUAD.map((id) => [id, each])) : {},
    );
    expect(reward.universalShardsAwarded).toBe(uni);
    expect(reward.newAchievements).toEqual([]);
    expect(reward.firstClear).toBe(false);
  });

  it('hatches someone new after three losses to the first boss', () => {
    const save = createDefaultSave();
    const eggs = [5, 5, 5].map((w) => lose(save, w).eggsEarned.common);
    expect(eggs).toEqual([0, 0, 1]);
    expect(save.eggProgress).toBe(0);
    const hatch = hatchEggFromSave(save, 'common', () => 0);
    expect(hatch!.wasNewUnlock).toBe(true);
    expect(isActiveSpecies(hatch!.speciesId)).toBe(true);
  });

  it('carries the egg bar over and leaves it untouched on a win', () => {
    const save = createDefaultSave();
    save.eggProgress = EGG_PROGRESS_PER_EGG - 1;
    expect(lose(save, 4)).toMatchObject({
      eggProgressGained: 4,
      eggProgress: 3,
      eggsEarned: { common: 1, rare: 0, master: 0 },
    });
    win(save);
    expect(save.eggProgress).toBe(3);
  });

  it('never pays more for the best possible loss than for the worst win', () => {
    const worstWin = win(veteranSave(), { difficulty: 'easy' });
    for (const { id } of RUN_DIFFICULTIES) {
      const save = veteranSave();
      save.eggProgress = EGG_PROGRESS_PER_EGG - 1;
      const loss = lose(save, RUN_WAVE_COUNT, id);
      expect(loss.universalShardsAwarded).toBeLessThan(
        worstWin.universalShardsAwarded,
      );
      expect(loss.shardsBySpecies['0001']).toBeLessThan(
        worstWin.shardsBySpecies['0001'],
      );
      expect(loss.eggsEarned.common).toBeLessThanOrEqual(
        worstWin.eggsEarned.common,
      );
      expect(loss.eggsEarned.rare + loss.eggsEarned.master).toBe(0);
    }
  });
});
