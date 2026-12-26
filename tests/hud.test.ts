import { describe, expect, it } from 'vitest';
import { BOSS_SPECS } from '../src/data/bosses';
import { ARTIFACT_CATALOG } from '../src/data/items';
import { POKEMON_SPECIES, STARTER_UNLOCKED_IDS } from '../src/data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../src/data/roster';
import { RUN_DIFFICULTIES } from '../src/data/waves';
import { DRAFT_BUDGET, getDraftCost, getSellRefund } from '../src/engine/rules';
import type {
  ActiveUnit,
  GameSnapshot,
  GameSpeed,
  RewardOption,
} from '../src/types';
import {
  getDraftCoverage,
  getDraftRoster,
  suggestTeam,
} from '../src/ui/draftPlan';
import { splitRuleText } from '../src/ui/glossary';
import { renderModeBarHtml } from '../src/ui/hudModeBar';
import { renderSidePanelHtml } from '../src/ui/hudSidePanel';
import { renderTip } from '../src/ui/hudTips';
import { renderTopBarHtml } from '../src/ui/hudTopBar';
import { askReleaseReserve, askReleaseUnit } from '../src/ui/modals/confirm';
import { getFinalTeam, renderEndgameModal } from '../src/ui/modals/endgame';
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
    reserve: [],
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
      toReserve: false,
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
        .recruit!.toReserve,
    ).toBe(true);
  });

  it('suggests the Pokémon that gains the most damage, not the weakest', () => {
    const [best] = getItemBeneficiaries(
      snapshot({ activeUnits: [unit('weak', '0011'), unit('strong', '0006')] }),
      'life_orb',
    );
    expect(best.uid).toBe('strong');
    const atk = best.deltas.find((d) => d.key === 'atk')!;
    expect(atk.after).toBeGreaterThan(atk.before);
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

describe('melee and ranged', () => {
  it('goes by how a Pokémon attacks, not by how far it reaches', () => {
    const { melee, ranged } = getDraftCoverage(['0074', '0007'], []);
    expect(POKEMON_SPECIES['0074'].range).toBe(POKEMON_SPECIES['0007'].range);
    expect([melee, ranged]).toEqual([1, 1]);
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

describe('portal alerts', () => {
  const portal = (side: 'north' | 'east' | 'west') => ({
    id: `p-${side}`,
    side,
    closing: false,
  });
  const reward = snapshot({
    phase: 'REWARD',
    portals: [portal('north'), portal('east')],
  });

  it('says which side opened and which one closed', () => {
    const prep = snapshot({
      phase: 'PREP',
      portals: [portal('east'), portal('west')],
    });
    expect(deriveAlerts(reward, prep)).toEqual([
      { text: 'New portal: west. Closed: north', tone: 'info' },
    ]);
  });

  it('stays quiet while the portals stay', () => {
    expect(deriveAlerts(reward, { ...reward, phase: 'PREP' })).toEqual([]);
  });
});

describe('mode bar', () => {
  const wall = {
    uid: 's1',
    kind: 'stone_wall' as const,
    gx: 0,
    gy: 0,
    hp: 100,
    maxHp: 100,
    ruined: false,
  };
  const moving = (over = {}): string =>
    renderModeBarHtml(
      snapshot({
        phase: 'PREP',
        gold: 99,
        selectedTool: null,
        aimingUltUnitUid: null,
        movingStructureUid: 's1',
        structures: [{ ...wall, ...over }] as GameSnapshot['structures'],
      }),
    );

  it('quotes the price the structure really sells for', () => {
    for (const [over, ratio] of [
      [{}, 1],
      [{ hp: 50 }, 0.5],
      [{ hp: 0, ruined: true }, 0],
    ] as const) {
      expect(moving(over)).toContain(
        `Sell for ₽${getSellRefund('stone_wall', [], ratio)}<`,
      );
    }
  });

  it('explains the structure being placed, for players without a pointer', () => {
    const html = renderModeBarHtml(
      snapshot({
        phase: 'PREP',
        selectedTool: 'honey_trap',
        aimingUltUnitUid: null,
      }),
    );
    expect(html).toContain('pick a free tile');
    expect(html).toContain('Slows non-flying enemies');
  });
});

describe('top bar', () => {
  it('shows slow motion on the speed button', () => {
    const bar = (slowMo: boolean, speedMult: GameSpeed = 2): string =>
      renderTopBarHtml(
        snapshot({
          wave: 1,
          maxWaves: 15,
          selectedMapId: 'viridian_outpost',
          selectedDifficulty: 'normal',
          speedMult,
          slowMo,
        }),
        false,
      );
    expect(bar(true)).toContain('>Slow</button>');
    expect(bar(false)).toContain('>2×</button>');
    expect(bar(false, 0.5)).toContain('>0.5×</button>');
  });
});

describe('combat panel', () => {
  const panel = (over: Partial<GameSnapshot>): string =>
    renderSidePanelHtml(
      snapshot({
        wave: 3,
        maxWaves: 15,
        selectedMapId: 'viridian_outpost',
        selectedDifficulty: 'normal',
        portals: [],
        statusMessage: '',
        selectedUnitUid: null,
        ...over,
      }),
      {
        combatStatTab: 'dealt',
        prepTab: 'build',
        drawer: null,
        equipItemId: null,
      },
    );
  const bulbasaur = unit('a', '0001', {
    branchId: POKEMON_SPECIES['0001'].branches[0].id,
  });

  it('lists the specialisations and relics at work', () => {
    const html = panel({ activeUnits: [bulbasaur], artifacts: ['toxic_orb'] });
    expect(html).toContain('Working for you');
    expect(html).toContain(POKEMON_SPECIES['0001'].branches[0].name);
    expect(html).toContain(ARTIFACT_CATALOG.toxic_orb.name);
  });

  it('shows the selected Pokémon instead', () => {
    const html = panel({ activeUnits: [bulbasaur], selectedUnitUid: 'a' });
    expect(html).toContain('stat-grid');
    expect(html).not.toContain('Working for you');
  });

  it('leaves the list out while there is nothing to list', () => {
    const html = panel({ activeUnits: [unit('a', '0001')] });
    expect(html).not.toContain('sec-team');
  });
});

describe('structure tips', () => {
  it('claims a stronger effect only for structures that have one', () => {
    const tip = (kind: string, wave: number): string =>
      renderTip(snapshot({ wave, gold: 500, structures: [] }), `tool:${kind}`);
    expect(tip('berry_bush', 6)).toContain('+50% HP and effect this act');
    expect(tip('tempo_shrine', 6)).toContain('+50% HP this act');
    expect(tip('berry_bush', 1)).not.toContain('this act');
  });
});

describe('release questions', () => {
  const snap = snapshot({
    activeUnits: [unit('a', '0007', { heldItems: ['leftovers'] })],
    reserve: [
      {
        uid: 'r',
        speciesId: '0025',
        branchId: null,
        hpRatio: 1,
        fainted: false,
      },
    ],
  });

  it('name the Pokémon, the refund and where the items go', () => {
    const active = askReleaseUnit(snap, 'a')!;
    expect(active.title).toBe('Release Squirtle?');
    expect(active.text).toContain('items go to your bag');
    expect(askReleaseReserve(snap, 'r')!.text).toContain('₽');
  });

  it('are not asked about a Pokémon that is gone', () => {
    expect(askReleaseUnit(snap, 'r')).toBeNull();
    expect(askReleaseReserve(snap, 'a')).toBeNull();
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

describe('end of a run', () => {
  const tally = new Map([
    ['a', { speciesId: '0007', damage: 100 }],
    ['r', { speciesId: '0025', damage: 300 }],
    ['gone', { speciesId: '0074', damage: 200 }],
  ]);
  const snap = snapshot({
    phase: 'DEFEAT',
    coreHp: 0,
    wave: 6,
    maxWaves: 15,
    kills: 56,
    selectedDifficulty: 'normal',
    unlockedIds: ['0007'],
    universalShards: 2,
    activeUnits: [unit('a', '0007'), unit('b', '0001')],
    reserve: [
      {
        uid: 'r',
        speciesId: '0025',
        branchId: null,
        hpRatio: 1,
        fainted: false,
      },
    ],
    lastRunReward: {
      shardsBySpecies: { '0007': 2, '0008': 2 },
      universalShardsAwarded: 2,
      eggsEarned: { common: 0, rare: 0, master: 0 },
      newAchievements: [],
      firstClear: false,
      pityTriggered: false,
    },
  });

  it('lists everyone who fought, the strongest first', () => {
    const team = getFinalTeam(snap, tally);
    expect(team.map((u) => [u.speciesId, u.damage, u.note])).toEqual([
      ['0025', 300, 'In reserve'],
      ['0074', 200, 'Left the team'],
      ['0007', 100, ''],
      ['0001', 0, ''],
    ]);
  });

  it('shows how far the run came and what the shards are for', () => {
    const html = renderEndgameModal(snap, tally);
    expect(html).toContain('5 of 15 waves cleared, 1 of 3 bosses beaten');
    expect(html.match(/track-step is-done/g)).toHaveLength(5);
    expect(html.match(/track-step is-end/g)).toHaveLength(1);
    expect(html).toMatch(/0 of \d+ to ★1/);
    expect(html).toMatch(/0 of \d+ to unlock/);
    const won = renderEndgameModal(
      { ...snap, phase: 'VICTORY', wave: 15, coreHp: 500 },
      tally,
    );
    expect(won).toContain('15 of 15 waves cleared, 3 of 3 bosses beaten');
  });
});
