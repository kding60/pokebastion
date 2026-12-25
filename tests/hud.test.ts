import { describe, expect, it } from 'vitest';
import { BOSS_SPECS } from '../src/data/bosses';
import { STARTER_UNLOCKED_IDS } from '../src/data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../src/data/roster';
import { RUN_DIFFICULTIES } from '../src/data/waves';
import { DRAFT_BUDGET, getDraftCost } from '../src/engine/rules';
import type { ActiveUnit, GameSnapshot, RewardOption } from '../src/types';
import {
  getDraftCoverage,
  getDraftRoster,
  suggestTeam,
} from '../src/ui/draftPlan';
import { splitRuleText } from '../src/ui/glossary';
import { classifyStatus, deriveAlerts } from '../src/ui/notices';
import { describeReward, getItemBeneficiaries } from '../src/ui/rewardInsight';
import { addToTally } from '../src/ui/runTally';
import {
  buildWaveIntel,
  findNextBossWave,
  getRunWaves,
  groupWaveStages,
  isBossWave,
} from '../src/ui/waveIntel';

function unit(uid: string, speciesId: string, over = {}): ActiveUnit {
  return {
    uid,
    speciesId,
    branchId: null,
    heldItems: [],
    gx: 0,
    gy: 0,
    hp: 100,
    maxHp: 100,
    ult: 0,
    ultMax: 100,
    autoUlt: true,
    fainted: false,
    facingDir: 0,
    attackCooldownMs: 0,
    hitCount: 0,
    ...over,
  };
}

function snapshot(over: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    phase: 'COMBAT',
    coreHp: 1000,
    coreMaxHp: 1000,
    activeUnits: [],
    reserveIds: [],
    artifacts: [],
    upgrades: [],
    heldItemInventory: [],
    pokemonProgress: {},
    ...over,
  } as GameSnapshot;
}

describe('reward insight', () => {
  const team = snapshot({
    activeUnits: [unit('a', '0007'), unit('b', '0025')],
  });
  const reward = (over: Partial<RewardOption>): RewardOption => ({
    id: 'r',
    kind: 'item',
    title: '',
    desc: '',
    ...over,
  });

  it('compares the unit before and after evolving', () => {
    const { evolution, kit } = describeReward(
      team,
      reward({ kind: 'evolve', unitUid: 'a', targetSpeciesId: '0008' }),
    );
    const hp = evolution!.stats.find((s) => s.key === 'hp')!;
    expect(hp.after).toBeGreaterThan(hp.before);
    expect(evolution!.warning).toBeNull();
    expect(kit!.ultName).not.toBe('');
  });

  it('flags a recruit that brings a new attack type', () => {
    const fresh = describeReward(
      team,
      reward({ kind: 'recruit', speciesId: '0004' }),
    );
    expect(fresh.recruit).toMatchObject({
      isNewAttackType: true,
      destination: 'Joins the board',
    });
    const known = describeReward(
      team,
      reward({ kind: 'recruit', speciesId: '0008' }),
    );
    expect(known.recruit!.isNewAttackType).toBe(false);
  });

  it('sends a recruit to the reserve when the board is full', () => {
    const full = snapshot({
      activeUnits: ['a', 'b', 'c', 'd', 'e', 'f'].map((u) => unit(u, '0007')),
    });
    expect(
      describeReward(full, reward({ kind: 'recruit', speciesId: '0004' }))
        .recruit!.destination,
    ).toBe('Goes to your reserve');
  });

  it('skips team members that hold the item or have no free slot', () => {
    const busy = snapshot({
      activeUnits: [
        unit('holds', '0007', { heldItems: ['leftovers'] }),
        unit('full', '0025', { heldItems: ['x', 'y', 'z'] }),
        unit('free', '0001'),
      ],
    });
    expect(getItemBeneficiaries(busy, 'leftovers').map((b) => b.uid)).toEqual([
      'free',
    ]);
  });
});

describe('wave intel', () => {
  const waves = getRunWaves('viridian_outpost', 'normal');

  it('counts every spawned enemy and says who is strong against it', () => {
    for (const def of waves) {
      const intel = buildWaveIntel(def, 'normal', ['0007', '0025']);
      expect(intel.total).toBe(def.spawns.reduce((n, s) => n + s.count, 0));
      for (const enemy of intel.enemies) {
        expect(enemy.strong.every((m) => m.multiplier > 1)).toBe(true);
        expect(enemy.hp).toBeGreaterThan(0);
      }
    }
  });

  it('attaches the boss card and finds the next boss', () => {
    const bossWaves = waves.filter(isBossWave);
    expect(bossWaves.length).toBeGreaterThan(0);
    const first = bossWaves[0];
    expect(findNextBossWave(waves, first.wave - 1)).toBe(first);
    expect(findNextBossWave(waves, waves[waves.length - 1].wave)).toBeNull();
    if (first.bossId) {
      const intel = buildWaveIntel(first, 'normal', []);
      expect(intel.boss).toBe(BOSS_SPECS[first.bossId]);
      expect(intel.enemies[0].isBoss).toBe(true);
    }
  });

  it('scales enemies with the difficulty', () => {
    const hp = RUN_DIFFICULTIES.map(
      (d) => buildWaveIntel(waves[0], d.id, []).enemies[0].hp,
    );
    expect(hp).toEqual([...hp].sort((a, b) => a - b));
  });

  it('groups waves by act, or by five when a wave has no act', () => {
    const plain = waves.slice(0, 7).map((w) => ({ ...w, act: undefined }));
    expect(groupWaveStages(plain).map((s) => s.label)).toEqual([
      'Waves 1–5',
      'Waves 6–7',
    ]);
    const acts = groupWaveStages(waves);
    expect(acts.flatMap((s) => s.waves)).toHaveLength(waves.length);
  });
});

describe('draft plan', () => {
  it('lists owned base forms first and only active species', () => {
    const { owned, locked } = getDraftRoster(['0002', '0025', '0001', '0151']);
    expect(owned.map((s) => s.id)).toEqual(['0001', '0025', '0002']);
    for (const sp of [...owned, ...locked]) {
      expect(ACTIVE_SPECIES_IDS.has(sp.id)).toBe(true);
    }
  });

  it('reports class, attack type and threat coverage', () => {
    const cov = getDraftCoverage(['0007'], ['0074', '0019']);
    expect(cov.classes.find((c) => c.id === 'Defender')!.count).toBe(1);
    expect(cov.attackTypes).toEqual(['Water']);
    expect(cov.threats).toEqual([
      { speciesId: '0074', answered: true },
      { speciesId: '0019', answered: false },
    ]);
  });

  it('suggests a legal team that uses the budget', () => {
    let seed = 7;
    const rng = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 20; i++) {
      const team = suggestTeam(STARTER_UNLOCKED_IDS, rng);
      expect(new Set(team).size).toBe(team.length);
      expect(getDraftCost(team)).toBeLessThanOrEqual(DRAFT_BUDGET);
      expect(getDraftCost(team)).toBeGreaterThanOrEqual(DRAFT_BUDGET - 1);
    }
  });
});

describe('rules text', () => {
  it('links statuses and reactions but not element names', () => {
    const terms = (text: string): Array<string | undefined> =>
      splitRuleText(text)
        .filter((p) => p.term)
        .map((p) => p.term);
    expect(terms('Attacks Soak enemies; frozen ones Shatter.')).toEqual([
      'soaked',
      'frozen',
      'shatter',
    ]);
    expect(terms('Poison-type allies gain ATK.')).toEqual([]);
  });

  it('keeps the text intact', () => {
    const text = 'Burning enemies spread burn when they die.';
    expect(
      splitRuleText(text)
        .map((p) => p.text)
        .join(''),
    ).toBe(text);
  });
});

describe('notices', () => {
  it.each([
    ['Need ₽40 to build Barricade.', 'warn'],
    ['Tile is already occupied.', 'warn'],
    ['Pikachu is fainted.', 'warn'],
    ['Squirtle evolved into Wartortle using Rare Candy (-₽150)!', 'good'],
    ['Built Barricade (-₽20).', 'info'],
  ])('sorts "%s" as %s', (text, tone) => {
    expect(classifyStatus(text)).toBe(tone);
  });

  it('warns once when the Core drops past a threshold or a unit faints', () => {
    const before = snapshot({ activeUnits: [unit('a', '0007')] });
    const after = snapshot({
      coreHp: 200,
      activeUnits: [unit('a', '0007', { fainted: true })],
    });
    expect(deriveAlerts(before, after).map((n) => n.text)).toEqual([
      'Core below 25% (200 HP left)',
      'Squirtle fainted',
    ]);
    expect(deriveAlerts(after, after)).toEqual([]);
  });
});

describe('run tally', () => {
  it('adds damage across waves and follows evolutions', () => {
    const steps = [
      [unit('a', '0007', { damageDealt: 0 })],
      [unit('a', '0007', { damageDealt: 50 })],
      [unit('a', '0008', { damageDealt: 50 })], // evolved between waves
      [unit('a', '0008', { damageDealt: 0 })], // counters restart
      [unit('a', '0008', { damageDealt: 30 })],
    ].map((activeUnits) => ({ activeUnits }));
    let tally = addToTally(new Map(), null, steps[0]);
    for (let i = 1; i < steps.length; i++) {
      tally = addToTally(tally, steps[i - 1], steps[i]);
    }
    expect(tally.get('a')).toEqual({ speciesId: '0008', damage: 80 });
  });
});
