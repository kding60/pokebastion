import { describe, expect, it } from 'vitest';
import { POKEMON_SPECIES } from '../src/data/pokemon';
import {
  BASE_AP_KILL_THRESHOLD,
  DRAFT_BUDGET,
  MAX_ACTIVE_UNITS,
  MAX_RESERVE_UNITS,
  TEMPORAL_GEAR_KILL_THRESHOLD,
  canDraftSpecies,
  canUnitEnterWater,
  chebyshevDist,
  computeProjectileLaunch,
  getApKillThreshold,
  getBountyGold,
  getBountyWaveMult,
  getBranchCost,
  getDraftCost,
  getEffectiveAtk,
  getEffectiveAttackIntervalMs,
  getEffectiveDef,
  getEffectiveMaxHp,
  getEffectiveRange,
  getEffectiveStructureMaxHp,
  getEnemyThreatSummary,
  getHealCost,
  getMovementCost,
  getPokemonReleaseRefund,
  getRepairCost,
  getReviveCost,
  getRewardRerollCost,
  getSellRefund,
  getStructureBuildCost,
  getUltChargeMult,
  isFlyingSpecies,
  isInCircularRange,
  isSpecialEnemy,
  isWaterSpecies,
} from '../src/engine/rules';
import type { EnemySpecies } from '../src/types';

describe('Game Rules, AP Movement & Economy', () => {
  it('computes 1 AP map-wide movement during COMBAT and 0 AP during PREP', () => {
    expect(chebyshevDist(2, 3, 4, 5)).toBe(2);
    // Same tile is invalid (null)
    expect(getMovementCost(2, 3, 2, 3, 2, 'COMBAT')).toBeNull();
    // Prep is free
    expect(getMovementCost(0, 0, 10, 8, 2, 'PREP')).toBe(0);
    // Any other tile during COMBAT costs 1 AP regardless of distance
    expect(getMovementCost(5, 5, 7, 6, 2, 'COMBAT')).toBe(1);
    expect(getMovementCost(5, 5, 25, 15, 1, 'COMBAT')).toBe(1);
  });

  it('applies upgrades and artifacts to unit & structure stats', () => {
    expect(getEffectiveMaxHp('0025', [])).toBe(140);

    expect(getEffectiveAtk('0025', [])).toBe(26);
    expect(getEffectiveAtk('0025', [], true)).toBe(Math.round(26 * 1.1));

    expect(getEffectiveAttackIntervalMs('0025', [])).toBe(900);
    expect(getEffectiveAttackIntervalMs('0025', ['arcane_conduit'])).toBe(
      Math.round(900 * 0.83),
    );

    expect(
      getEffectiveStructureMaxHp('wood_wall', ['fortification_core']),
    ).toBe(168);
    expect(getEffectiveStructureMaxHp('wood_wall', ['light_clay'])).toBe(144);
    expect(
      getEffectiveStructureMaxHp('berry_bush', ['fortification_core']),
    ).toBe(210);
  });

  it('applies all class, branch, economy, and reward artifacts', () => {
    const marksman = Object.values(POKEMON_SPECIES).find(
      (s) => s.pokeClass === 'Marksman',
    )!;

    // Macho Brace: +10% ATK for Brawlers (0068) & Defenders (0007), not Support (0001)
    expect(getEffectiveAtk('0068', [], false, null, [], ['macho_brace'])).toBe(
      Math.round(POKEMON_SPECIES['0068'].atk * 1.1),
    );
    expect(getEffectiveAtk('0007', [], false, null, [], ['macho_brace'])).toBe(
      Math.round(POKEMON_SPECIES['0007'].atk * 1.1),
    );
    expect(getEffectiveAtk('0001', [], false, null, [], ['macho_brace'])).toBe(
      POKEMON_SPECIES['0001'].atk,
    );

    // Wide Lens: +10% ATK for Marksmen
    expect(
      getEffectiveAtk(marksman.id, [], false, null, [], ['wide_lens']),
    ).toBe(Math.round(marksman.atk * 1.1));

    // Safety Goggles: +15% ATK and +10% Max HP for Blasters (0004)
    expect(
      getEffectiveAtk('0004', [], false, null, [], ['safety_goggles']),
    ).toBe(Math.round(POKEMON_SPECIES['0004'].atk * 1.15));
    expect(getEffectiveMaxHp('0004', [], null, [], ['safety_goggles'])).toBe(
      Math.round(POKEMON_SPECIES['0004'].maxHp * 1.1),
    );

    // Protective Pads: +10 DEF and +20% Max HP for Defenders (0007)
    expect(getEffectiveDef('0007', null, [], [], ['protective_pads'])).toBe(
      POKEMON_SPECIES['0007'].def + 10,
    );
    expect(getEffectiveMaxHp('0007', [], null, [], ['protective_pads'])).toBe(
      Math.round(POKEMON_SPECIES['0007'].maxHp * 1.2),
    );

    // Mega Bracelet: +20% ATK, +20% Max HP, +15% Attack Speed for specialized units
    const branch = POKEMON_SPECIES['0025'].branches[0];
    expect(
      getEffectiveAtk('0025', [], false, branch.id, [], ['mega_bracelet']),
    ).toBe(
      Math.round(POKEMON_SPECIES['0025'].atk * 1.2 * (branch.atkMult ?? 1)),
    );
    expect(
      getEffectiveMaxHp('0025', [], branch.id, [], ['mega_bracelet']),
    ).toBe(
      Math.round(POKEMON_SPECIES['0025'].maxHp * 1.2 * (branch.hpMult ?? 1)),
    );
    expect(
      getEffectiveAttackIntervalMs(
        '0025',
        ['mega_bracelet'],
        branch.id,
        [],
        [],
      ),
    ).toBe(
      Math.round(
        POKEMON_SPECIES['0025'].attackIntervalMs *
          (1 / 1.15) *
          (branch.attackIntervalMult ?? 1),
      ),
    );

    // Exp. Share (+20% all) & Terrain Extender (+15% Specialists: 0094)
    expect(getUltChargeMult('0004', [], ['exp_share'])).toBeCloseTo(1.2);
    expect(
      getUltChargeMult('0094', [], ['exp_share', 'terrain_extender']),
    ).toBeCloseTo(1.2 * 1.15);

    // Amulet Coin Relic: +15% structure sell refund (wood_wall 20 * 0.85 = 17)
    expect(getSellRefund('wood_wall', ['amulet_coin_relic'])).toBe(17);
  });

  it('calculates sell refunds, repair costs, and AP/bounty artifacts', () => {
    expect(getSellRefund('wood_wall')).toBe(14); // 70% of 20
    expect(getRepairCost('stone_wall')).toBe(25); // 50% of 50
    expect(getRepairCost('stone_wall', 150, 300)).toBe(13); // proportional 50% missing
    expect(getRepairCost('stone_wall', 300, 300)).toBe(0);
    expect(getApKillThreshold([])).toBe(BASE_AP_KILL_THRESHOLD);
    expect(getApKillThreshold(['temporal_gear'])).toBe(
      TEMPORAL_GEAR_KILL_THRESHOLD,
    );
    expect(getBountyGold(20, ['commanders_insignia'])).toBe(27);
    expect(getRewardRerollCost(0)).toBe(20);
    expect(getRewardRerollCost(1)).toBe(35);
    expect(getRewardRerollCost(3)).toBe(107);
    expect(getRewardRerollCost(-2)).toBe(20);
  });

  it('evaluates circular attack range (including range-1 diagonals, excluding square corners)', () => {
    // range = 1: cardinal and diagonal neighbors are inside radius 1.5
    expect(isInCircularRange(5, 5, 6, 5, 1)).toBe(true);
    expect(isInCircularRange(5, 5, 6, 6, 1)).toBe(true);
    expect(isInCircularRange(5, 5, 7, 5, 1)).toBe(false);

    // range = 2: (2,0) and (2,1) are inside radius 2.5, corner (2,2) is outside
    expect(isInCircularRange(5, 5, 7, 5, 2)).toBe(true);
    expect(isInCircularRange(5, 5, 7, 6, 2)).toBe(true);
    expect(isInCircularRange(5, 5, 7, 7, 2)).toBe(false);

    // range = 3: (2,2) is inside radius 3.5, (3,2) and (3,3) are outside
    expect(isInCircularRange(5, 5, 7, 7, 3)).toBe(true);
    expect(isInCircularRange(5, 5, 8, 7, 3)).toBe(false);
    expect(isInCircularRange(5, 5, 8, 8, 3)).toBe(false);

    expect(isInCircularRange(5, 5, 5, 5, -1)).toBe(false);
  });

  it('computes muzzle-offset projectile spawn and angle toward target', () => {
    // Shooting diagonally down-right (45 deg)
    const diag = computeProjectileLaunch(100, 100, 200, 200, 16);
    expect(diag.rotation).toBeCloseTo(Math.PI / 4, 6);
    expect(diag.startX).toBeCloseTo(100 + Math.SQRT1_2 * 16, 4);
    expect(diag.startY).toBeCloseTo(100 + Math.SQRT1_2 * 16, 4);

    // Shooting straight up (-90 deg)
    const up = computeProjectileLaunch(100, 100, 100, 20, 16);
    expect(up.rotation).toBeCloseTo(-Math.PI / 2, 6);
    expect(up.startX).toBeCloseTo(100, 6);
    expect(up.startY).toBeCloseTo(84, 6);

    // Clamps offset when target is very close so spawn doesn't overshoot target
    const close = computeProjectileLaunch(100, 100, 110, 100, 16);
    expect(close.startX).toBeCloseTo(105, 6);
    expect(close.startY).toBeCloseTo(100, 6);

    // Zero-distance edge case returns finite fallback without NaN
    const same = computeProjectileLaunch(50, 60, 50, 60, 16);
    expect(same).toEqual({ startX: 50, startY: 60, rotation: 0 });
  });

  it('handles repair cost floor, structure relics, and unknown species fallbacks', () => {
    // 5g minimum floor on tiny damage (1/300 missing on 50g stone_wall)
    expect(getRepairCost('stone_wall', 299, 300)).toBe(5);
    // Overhealed or invalid maxHp edge cases
    expect(getRepairCost('stone_wall', 320, 300)).toBe(0);
    expect(getRepairCost('stone_wall', 100, 0)).toBe(25);

    // Non-wall structures ignore fortification_core; ground-blocking walls get 1.4x
    expect(
      getEffectiveStructureMaxHp('stone_wall', ['fortification_core']),
    ).toBe(420);
    expect(
      getEffectiveStructureMaxHp('thorn_wall', ['fortification_core']),
    ).toBe(Math.round(180 * 1.4));
    expect(
      getEffectiveStructureMaxHp('flame_brazier', ['fortification_core']),
    ).toBe(Math.round(140 * 1.4));
    expect(
      getEffectiveStructureMaxHp('honey_trap', ['fortification_core']),
    ).toBe(Math.round(80 * 1.4));
    expect(
      getEffectiveStructureMaxHp('berry_bush', ['fortification_core']),
    ).toBe(Math.round(150 * 1.4));

    // Unknown speciesId fallbacks & unboosted bounty
    expect(getEffectiveMaxHp('9999', [])).toBe(100);
    expect(getEffectiveAtk('9999', [])).toBe(20);
    expect(getEffectiveAttackIntervalMs('9999', [])).toBe(1000);
    expect(getBountyGold(20, [])).toBe(20);
  });

  it('enforces 10-point starter draft budget and branch/held-item modifiers', () => {
    const starters = ['0007', '0004', '0025', '0016']; // 2 + 3 + 3 + 1 = 9 pts
    expect(getDraftCost(starters)).toBe(9);
    expect(canDraftSpecies(starters, '0007', DRAFT_BUDGET)).toBe(false); // duplicate
    expect(canDraftSpecies(starters, '0074', DRAFT_BUDGET)).toBe(false); // 9 + 2 > 10

    // Active branches add rules, so only the item changes these stats
    expect(
      getEffectiveAtk('0004', [], false, 'charmander_toxic_blaze', [
        'bloodthirsty_edge',
      ]),
    ).toBe(Math.round(24 * 1.15));
    expect(
      getEffectiveDef('0007', 'squirtle_shell_wall', ['guardian_charm']),
    ).toBe(18 + 6);
    expect(
      getEffectiveMaxHp('0007', [], 'squirtle_shell_wall', ['guardian_charm']),
    ).toBe(Math.round(220 * 1.18));

    // Dormant species keep stat branches, which stack with items
    const mewtwo = POKEMON_SPECIES['0150'];
    const branch = mewtwo.branches.find((b) => b.atkMult)!;
    expect(
      getEffectiveAtk('0150', [], false, branch.id, ['bloodthirsty_edge']),
    ).toBe(Math.round(mewtwo.atk * branch.atkMult! * 1.15));
  });

  it('covers attackInterval stacking, def/range fallbacks, draft limits, and roster caps', () => {
    // getEffectiveAttackIntervalMs with artifact + branch.attackIntervalMult + heldItems
    // Storm Conductor shortens the interval. Branches carry rules, not stats.
    expect(
      getEffectiveAttackIntervalMs('0448', [], 'lucario_extreme_speed', [
        'storm_conductor',
      ]),
    ).toBe(Math.round(850 * 0.91));

    // getEffectiveRange & getEffectiveDef stacking + unknown speciesId fallbacks
    expect(getEffectiveRange('9999')).toBe(1);
    expect(getEffectiveDef('9999')).toBe(0);
    expect(
      getEffectiveDef(
        '0007',
        'squirtle_shell_wall',
        ['guardian_charm'],
        ['defender_iron_plate'],
      ),
    ).toBe(18 + 6 + 5);
    expect(
      getEffectiveRange('0448', 'lucario_aura_link', ['marksman_eagle_eye']),
    ).toBe(1); // marksman_eagle_eye does not apply to Brawler Lucario

    // canDraftSpecies at MAX_ACTIVE_UNITS and unknown speciesId, plus getDraftCost unknown
    expect(
      canDraftSpecies(
        ['0007', '0004', '0001', '0025', '0074', '0143'],
        '0094',
        100,
        MAX_ACTIVE_UNITS,
      ),
    ).toBe(false);
    expect(canDraftSpecies([], '9999')).toBe(false);
    expect(getDraftCost(['9999', '0007'])).toBe(2);

    // getRepairCost negative HP clamping
    expect(getRepairCost('stone_wall', -50, 300)).toBe(25);

    // getPokemonReleaseRefund scales with draftCost and specialization branch
    expect(getPokemonReleaseRefund('0007')).toBe(20);
    expect(getPokemonReleaseRefund('0007', 'squirtle_rain_dance')).toBe(35);
    expect(getPokemonReleaseRefund('0448')).toBe(40);

    // 6 active, 3 reserve cap
    expect(MAX_ACTIVE_UNITS).toBe(6);
    expect(MAX_RESERVE_UNITS).toBe(3);
  });

  it('identifies water-capable species via Gen 1 IDs and canEnterWater override', () => {
    expect(isWaterSpecies('0007')).toBe(true); // Squirtle
    expect(isWaterSpecies('0131')).toBe(true); // Lapras
    expect(isWaterSpecies('0134')).toBe(true); // Vaporeon
    expect(isWaterSpecies('0025')).toBe(false); // Pikachu
    expect(isWaterSpecies('0004')).toBe(false); // Charmander

    expect(isWaterSpecies('0025', { canEnterWater: true })).toBe(true);
    expect(isWaterSpecies('0007', { canEnterWater: false })).toBe(false);
    expect(isWaterSpecies('0007', { canEnterWater: undefined })).toBe(true);
  });

  it('identifies flying species via Gen 1 IDs and canFly override', () => {
    for (const id of [
      '0006',
      '0012',
      '0016',
      '0017',
      '0018',
      '0021',
      '0022',
      '0041',
      '0042',
      '0083',
      '0084',
      '0085',
      '0123',
      '0130',
      '0142',
      '0144',
      '0145',
      '0146',
      '0149',
    ]) {
      expect(isFlyingSpecies(id)).toBe(true);
    }
    expect(isFlyingSpecies('0025')).toBe(false); // Pikachu
    expect(isFlyingSpecies('0007')).toBe(false); // Squirtle

    expect(isFlyingSpecies('0025', { canFly: true })).toBe(true);
    expect(isFlyingSpecies('0006', { canFly: false })).toBe(false);

    expect(canUnitEnterWater('0007')).toBe(true); // Squirtle (Water)
    expect(canUnitEnterWater('0016')).toBe(true); // Pidgey (Flying)
    expect(canUnitEnterWater('0006')).toBe(true); // Charizard (Flying)
    expect(canUnitEnterWater('0025')).toBe(false); // Pikachu (neither)
    expect(canUnitEnterWater('0025', { canFly: true })).toBe(true);
    expect(isFlyingSpecies('0006', { canFly: undefined })).toBe(true);
  });

  it('scales bounty taper, heal/revive costs, rerolls, and specialization costs by rarity', () => {
    expect(getBountyWaveMult(1)).toBeCloseTo(0.6, 5);
    expect(getBountyWaveMult(11)).toBeCloseTo(0.24, 5);
    expect(getBountyWaveMult(0)).toBe(getBountyWaveMult(1));

    expect(getHealCost(1)).toBe(15);
    expect(getHealCost(21)).toBeGreaterThan(getHealCost(1));
    expect(getReviveCost(1)).toBe(35);
    expect(getReviveCost(21)).toBeGreaterThan(getReviveCost(1));

    expect(getRewardRerollCost(0, 1)).toBe(20);
    expect(getRewardRerollCost(1, 1)).toBe(35);
    expect(getRewardRerollCost(0, 21)).toBe(80);
    expect(getRewardRerollCost(2, 21)).toBeGreaterThan(
      getRewardRerollCost(1, 21) * 1.5,
    );

    // Higher rarity species cost more. All three branches cost the same.
    expect(getBranchCost('0010')).toBeLessThan(getBranchCost('0007')); // Common < Uncommon
    expect(getBranchCost('0007')).toBeLessThan(getBranchCost('0150')); // Uncommon < Legendary
    for (const index of [0, 1, 2]) {
      expect(getBranchCost('0007', index)).toBe(70);
    }

    // Structure build cost: walls get 4-wall grace threshold; non-walls scale from 2nd copy
    expect(getStructureBuildCost('wood_wall', 0)).toBe(20);
    expect(getStructureBuildCost('wood_wall', 4)).toBe(20);
    expect(getStructureBuildCost('wood_wall', 6)).toBe(26);
    expect(getStructureBuildCost('tempo_shrine', 0)).toBe(80);
    expect(getStructureBuildCost('tempo_shrine', 1)).toBe(100);
    expect(getStructureBuildCost('tempo_shrine', 2)).toBe(120);
  });
});

describe('Special Enemy Threat Helpers', () => {
  const baseEnemy: EnemySpecies = {
    id: '0019',
    name: 'Rattata',
    color: '#A33EA1',
    maxHp: 90,
    atk: 12,
    speed: 1.85,
    movementType: 'ground',
    wallDmgMult: 1,
    bounty: 12,
    roleLabel: 'Basic Runner',
    hitVfx: 'melee/dagger-slash',
  };

  it('identifies special enemies from tactical traits', () => {
    expect(isSpecialEnemy(baseEnemy)).toBe(false);
    expect(isSpecialEnemy({ ...baseEnemy, range: 1 })).toBe(false);
    expect(isSpecialEnemy({ ...baseEnemy, ignoresUnits: true })).toBe(true);
    expect(isSpecialEnemy({ ...baseEnemy, range: 3 })).toBe(true);
    expect(isSpecialEnemy({ ...baseEnemy, movementType: 'fly' })).toBe(true);
    expect(isSpecialEnemy({ ...baseEnemy, movementType: 'burrow' })).toBe(true);
    expect(isSpecialEnemy({ ...baseEnemy, wallDmgMult: 2 })).toBe(true);
  });

  it('formats concise 1-line threat summaries in priority order', () => {
    expect(
      getEnemyThreatSummary({
        ...baseEnemy,
        ignoresUnits: true,
        range: 3,
      }),
    ).toBe('Ignores Pokémon — rushes Core');
    expect(
      getEnemyThreatSummary({
        ...baseEnemy,
        range: 4,
        movementType: 'fly',
      }),
    ).toBe('Ranged attacker (4 tiles)');
    expect(
      getEnemyThreatSummary({
        ...baseEnemy,
        movementType: 'fly',
        wallDmgMult: 2,
      }),
    ).toBe('Flying — bypasses walls & ground traps');
    expect(
      getEnemyThreatSummary({
        ...baseEnemy,
        movementType: 'burrow',
      }),
    ).toBe('Burrower — tunnels under walls');
    expect(
      getEnemyThreatSummary({
        ...baseEnemy,
        wallDmgMult: 3,
      }),
    ).toBe('Structure Breaker (3× wall dmg)');
    expect(getEnemyThreatSummary(baseEnemy)).toBe('Basic Runner');
  });

  it('applies fortification_core +40% Max HP to all structures, including non-walls', () => {
    const baseWall = getEffectiveStructureMaxHp('wood_wall', []);
    const baseShrine = getEffectiveStructureMaxHp('tempo_shrine', []);
    expect(
      getEffectiveStructureMaxHp('wood_wall', ['fortification_core']),
    ).toBe(Math.round(baseWall * 1.4));
    expect(
      getEffectiveStructureMaxHp('tempo_shrine', ['fortification_core']),
    ).toBe(Math.round(baseShrine * 1.4));
  });
});
