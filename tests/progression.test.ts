import { describe, expect, it } from 'vitest';
import { SUBCLASS_DEFINITIONS } from '../src/data/classes';
import { ACTIVE_SPECIES_IDS } from '../src/data/roster';
import {
  ACHIEVEMENTS,
  DEFEAT_SQUAD_SHARDS_MAX,
  EGG_DUPLICATE_SHARDS,
  EGG_HATCH_RATES,
  MAX_POTENTIAL,
  PITY_WIN_THRESHOLD,
  POTENTIAL_TIER_DESCRIPTIONS,
  POTENTIAL_UPGRADE_COSTS,
  RECRUIT_SHARDS,
  SUBCLASS_PASSIVE_DESCS,
  UNLOCK_SHARD_COST,
  VICTORY_SQUAD_SHARDS,
  getPotentialBonuses,
  getPotentialUpgradeCost,
  getSpeciesRarity,
  getUnlockShardCost,
  pickSpeciesForEgg,
  resolveHatchRarity,
  rollEggRarity,
} from '../src/engine/progression';
import { createDefaultSave, unlockPokemon } from '../src/engine/save';
import type { EggTier, PokemonSubclass } from '../src/types';

describe('Progression Constants & Helpers', () => {
  it('defines unlock costs by rarity and defaults undefined rarity (e.g. Lucario 0448) to Rare', () => {
    expect(UNLOCK_SHARD_COST).toEqual({
      Common: 15,
      Uncommon: 25,
      Rare: 40,
      Epic: 60,
      Legendary: 100,
    });
    expect(getSpeciesRarity('0448')).toBe('Rare');
    expect(getUnlockShardCost('0448')).toBe(40);
    expect(getSpeciesRarity('0019')).toBe('Common');
    expect(getUnlockShardCost('0019')).toBe(15);
    expect(getSpeciesRarity('0150')).toBe('Legendary');
    expect(getUnlockShardCost('0150')).toBe(100);
  });

  it('defines 5 potential tiers, upgrade costs, and all 18 subclass passives', () => {
    expect(MAX_POTENTIAL).toBe(5);
    expect(POTENTIAL_UPGRADE_COSTS).toEqual([15, 30, 50, 75, 100]);
    expect(POTENTIAL_TIER_DESCRIPTIONS).toHaveLength(5);

    expect(getPotentialUpgradeCost(0)).toBe(15);
    expect(getPotentialUpgradeCost(4)).toBe(100);
    expect(getPotentialUpgradeCost(5)).toBeNull();
    expect(getPotentialUpgradeCost(-1)).toBeNull();

    const allSubclasses = Object.keys(
      SUBCLASS_DEFINITIONS,
    ) as PokemonSubclass[];
    expect(allSubclasses).toHaveLength(18);
    for (const sc of allSubclasses) {
      expect(typeof SUBCLASS_PASSIVE_DESCS[sc]).toBe('string');
      expect(SUBCLASS_PASSIVE_DESCS[sc].length).toBeGreaterThan(0);
    }
  });

  it('computes structured potential bonuses for tiers 0..5', () => {
    expect(getPotentialBonuses(0, 'Bastion')).toEqual({
      hpMult: 1,
      atkMult: 1,
      attackIntervalMult: 1,
      killGoldMult: 1,
      startingUltRatio: 0,
      subclassPassive: null,
    });

    const p3 = getPotentialBonuses(3, 'Sniper');
    expect(p3.hpMult).toBe(1.04);
    expect(p3.atkMult).toBe(1.04);
    expect(p3.attackIntervalMult).toBe(1);
    expect(p3.killGoldMult).toBe(1.1);
    expect(p3.startingUltRatio).toBe(0.25);
    expect(p3.subclassPassive).toBeNull();

    const p5 = getPotentialBonuses(5, 'Sniper');
    expect(p5.startingUltRatio).toBe(0.5);
    expect(p5.subclassPassive).toBe('Sniper');
  });

  it('keeps maxed Potential to a small edge: under 10% more DPS and HP', () => {
    const maxed = getPotentialBonuses(MAX_POTENTIAL);
    expect(maxed.atkMult / maxed.attackIntervalMult).toBeLessThan(1.1);
    expect(maxed.hpMult).toBeLessThan(1.1);
  });

  it('has egg hatch rates summing to 100% for every egg tier', () => {
    for (const tier of ['common', 'rare', 'master'] as EggTier[]) {
      const rates = EGG_HATCH_RATES[tier];
      const total = Object.values(rates).reduce((sum, n) => sum + n, 0);
      expect(total).toBeCloseTo(100, 6);
    }
  });

  it('rolls egg rarities deterministically with custom rng', () => {
    expect(rollEggRarity('common', () => 0)).toBe('Common');
    expect(rollEggRarity('common', () => 0.65)).toBe('Uncommon');
    expect(rollEggRarity('common', () => 0.999)).toBe('Epic');

    expect(rollEggRarity('rare', () => 0)).toBe('Uncommon');
    expect(rollEggRarity('rare', () => 0.45)).toBe('Rare');
    expect(rollEggRarity('rare', () => 0.98)).toBe('Epic');

    expect(rollEggRarity('master', () => 0.5)).toBe('Epic');
    expect(rollEggRarity('master', () => 0.8)).toBe('Epic');
  });

  it.each(['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'] as const)(
    'hatches only active species for a %s roll, unowned first',
    (rolled) => {
      const paid = resolveHatchRarity(rolled);
      const bucket = [...ACTIVE_SPECIES_IDS].filter(
        (id) => getSpeciesRarity(id) === paid,
      );
      expect(bucket.length).toBeGreaterThan(1);

      const save = createDefaultSave([]);
      const last = bucket[bucket.length - 1];
      for (const id of bucket) if (id !== last) unlockPokemon(save, id);
      expect(pickSpeciesForEgg(rolled, save, () => 0)).toBe(last);
      expect(pickSpeciesForEgg(rolled, save, () => 0.999)).toBe(last);

      unlockPokemon(save, last);
      expect(bucket).toContain(pickSpeciesForEgg(rolled, save, () => 0.5));
    },
  );

  it('pays an empty rarity as the next one down, and shows it in the hatch rates', () => {
    const hasLegendary = [...ACTIVE_SPECIES_IDS].some(
      (id) => getSpeciesRarity(id) === 'Legendary',
    );
    expect(hasLegendary).toBe(false);
    expect(resolveHatchRarity('Legendary')).toBe('Epic');
    expect(resolveHatchRarity('Rare')).toBe('Rare');
    for (const rates of Object.values(EGG_HATCH_RATES)) {
      expect(rates.Legendary).toBe(0);
    }
    expect(EGG_HATCH_RATES.master.Epic).toBe(100);
  });

  it('defines shard rewards, pity threshold, and one build achievement per tag', () => {
    expect(RECRUIT_SHARDS).toBe(5);
    expect(VICTORY_SQUAD_SHARDS).toBeGreaterThan(DEFEAT_SQUAD_SHARDS_MAX);
    expect(PITY_WIN_THRESHOLD).toBe(4);
    expect(EGG_DUPLICATE_SHARDS.Common).toBe(10);
    expect(EGG_DUPLICATE_SHARDS.Legendary).toBe(40);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(
      ACHIEVEMENTS.length,
    );
    expect(ACHIEVEMENTS.flatMap((a) => a.build?.tag ?? []).sort()).toEqual([
      'battery',
      'blink',
      'fortress',
      'storm',
      'toxic',
    ]);
  });
});
