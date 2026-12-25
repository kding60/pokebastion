import { describe, expect, it } from 'vitest';
import {
  CLASS_DEFINITIONS,
  CLASS_MINOR_UPGRADE_MAP,
  CLASS_MINOR_UPGRADES,
  SUBCLASS_DEFINITIONS,
} from '../src/data/classes';
import { POKEMON_SPECIES, REWARD_POOL } from '../src/data/pokemon';
import {
  doesMinorUpgradeMatchSpecies,
  generateRewardChoices,
  getEffectiveDef,
  getEffectiveMaxHp,
  getEffectiveRange,
  getEligibleMinorUpgrades,
} from '../src/engine/rules';
import { PokemonClass } from '../src/types';

describe('Classes, Subclasses, and Minor Upgrades', () => {
  it('defines all 6 classes with 3 unique subclasses each (18 total)', () => {
    const classes = Object.keys(CLASS_DEFINITIONS) as PokemonClass[];
    expect(classes).toHaveLength(6);

    const seenSubclasses = new Set<string>();
    for (const cls of classes) {
      const def = CLASS_DEFINITIONS[cls];
      expect(def.subclasses).toHaveLength(3);
      for (const sub of def.subclasses) {
        expect(seenSubclasses.has(sub)).toBe(false);
        seenSubclasses.add(sub);
        expect(SUBCLASS_DEFINITIONS[sub]).toBeDefined();
        expect(SUBCLASS_DEFINITIONS[sub].parentClass).toBe(cls);
      }
    }
    expect(seenSubclasses.size).toBe(18);
    expect(Object.keys(SUBCLASS_DEFINITIONS)).toHaveLength(18);
  });

  it('defines 18 unique minor upgrades (3 per class) that each add a rule', () => {
    expect(CLASS_MINOR_UPGRADES).toHaveLength(18);
    const ids = new Set<string>();

    for (const u of CLASS_MINOR_UPGRADES) {
      expect(ids.has(u.id)).toBe(false);
      ids.add(u.id);
      expect(CLASS_DEFINITIONS[u.targetClass]).toBeDefined();
      expect(u.effects?.length ?? 0, u.id).toBeGreaterThan(0);
    }
    for (const cls of Object.keys(CLASS_DEFINITIONS)) {
      expect(
        CLASS_MINOR_UPGRADES.filter((u) => u.targetClass === cls),
        cls,
      ).toHaveLength(3);
    }
  });

  it('matches single-class and dual-class minor upgrades', () => {
    const dualBlasterSupport = {
      pokeClass: 'Blaster' as const,
      secondaryClass: 'Support' as const,
      subclass: 'Chain' as const,
    };
    const eligible = getEligibleMinorUpgrades(dualBlasterSupport);
    const eligibleIds = eligible.map((u) => u.id);

    // Draws class-wide upgrades from BOTH Blaster and Support, nothing else
    expect(eligibleIds).toContain('blaster_volatile_spark');
    expect(eligibleIds).toContain('support_field_presence');
    expect(eligibleIds).toHaveLength(6);

    // Excludes already-owned upgrades
    const afterOwned = getEligibleMinorUpgrades(dualBlasterSupport, [
      'blaster_volatile_spark',
    ]);
    expect(afterOwned.map((u) => u.id)).not.toContain('blaster_volatile_spark');

    expect(
      doesMinorUpgradeMatchSpecies(
        CLASS_MINOR_UPGRADES.find((u) => u.id === 'defender_iron_plate')!,
        dualBlasterSupport,
      ),
    ).toBe(false);
  });

  it('applies matching class minor upgrades in effective stat calculators', () => {
    // 0007 Squirtle is Defender (maxHp 220, atk 20, def 18, range 2, interval 1050, moveRange 2)
    // 0004 Charmander is Blaster (maxHp 150, atk 24, def 9, range 3, interval 1000, moveRange 2)
    const upgrades = [
      'defender_iron_plate', // Defender: +5 DEF
      'marksman_eagle_eye', // Marksman: +1 range (should NOT apply to Squirtle)
    ];

    expect(getEffectiveMaxHp('0007', upgrades)).toBe(220);
    expect(getEffectiveDef('0007', null, [], upgrades)).toBe(18 + 5);
    expect(getEffectiveRange('0007', null, upgrades)).toBe(2);

    const marksman = Object.values(POKEMON_SPECIES).find(
      (s) => s.pokeClass === 'Marksman' && !s.secondaryClass,
    )!;
    expect(getEffectiveRange(marksman.id, null, upgrades)).toBe(
      getEffectiveRange(marksman.id, null, []) + 1,
    );
  });

  it('offers class upgrades that fit the team in the relic slot', () => {
    // Owning every relic leaves only class upgrades for the relic slot.
    const blasterUpgrades = getEligibleMinorUpgrades(POKEMON_SPECIES['0004']);
    const [card] = generateRewardChoices({
      ownedSpeciesIds: new Set(['0004']),
      ownedUpgrades: [],
      ownedArtifacts: REWARD_POOL.map((r) => r.id),
      rng: () => 0.25,
    });
    expect(card).toMatchObject({ kind: 'upgrade', targetClass: 'Blaster' });
    expect(blasterUpgrades.map((u) => u.id)).toContain(card.id);
  });

  it('maintains 1:1 lookup integrity in CLASS_MINOR_UPGRADE_MAP', () => {
    expect(Object.keys(CLASS_MINOR_UPGRADE_MAP)).toHaveLength(
      CLASS_MINOR_UPGRADES.length,
    );
    for (const u of CLASS_MINOR_UPGRADES) {
      expect(CLASS_MINOR_UPGRADE_MAP[u.id]).toBe(u);
    }
  });
});
