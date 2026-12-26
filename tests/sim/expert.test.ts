import { describe, expect, it } from 'vitest';
import { getEvolutionTargets } from '../../src/data/evolutions';
import { POKEMON_SPECIES } from '../../src/data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../../src/data/roster';
import { simulateRun } from '../../src/engine/balanceSim';
import { DRAFT_BUDGET, isInCircularRange } from '../../src/engine/rules';
import { createDefaultSave } from '../../src/engine/save';
import {
  createSeededRng,
  inflictStatus,
  RunSim,
  SIM_STEP_MS,
  type SimUnit,
} from '../../src/engine/sim';
import {
  createExpertTactics,
  findBestAim,
} from '../../src/engine/sim/bots/expertCombat';
import {
  draftExpertTeam,
  pickExpertReward,
  pickPurchase,
  prepareExpert,
} from '../../src/engine/sim/bots/expertPrep';
import {
  AVERAGE_SKILL,
  EXPERT_SKILL,
  type Plan,
  type Skill,
} from '../../src/engine/sim/bots/skill';
import { getSpeciesAttackType } from '../../src/engine/typeChart';
import type { BuildTag, RewardOption } from '../../src/types';
import {
  addDummy,
  addUnit,
  createBattle,
  createPrepSim,
  eventsOf,
} from './helpers';

const PIKACHU = '0025';
const SQUIRTLE = '0007';
const GEODUDE = '0074';

function planFor(
  tag: BuildTag | null = null,
  skill: Skill = EXPERT_SKILL,
): Plan {
  return { tag, skill, rng: createSeededRng(2) };
}

/** Lets the bot and the simulation run side by side. */
function play(sim: RunSim, ms: number, plan = planFor()): void {
  const tick = createExpertTactics(plan);
  for (let t = 0; t < ms; t += SIM_STEP_MS) {
    tick(sim, SIM_STEP_MS);
    sim.step(SIM_STEP_MS);
  }
}

const fillUlt = ({ data }: SimUnit): void => {
  data.ult = data.ultMax;
};

describe('the expert drafts', () => {
  function draft(ids: string[] | undefined, tag: BuildTag | null): string[] {
    const sim = new RunSim({
      rng: createSeededRng(1),
      save: ids ? createDefaultSave(ids) : createDefaultSave(),
    });
    sim.openDifficultySelect();
    sim.selectDifficulty('normal');
    draftExpertTeam(sim, planFor(tag));
    return [...sim.state.draftIds];
  }
  const costOf = (ids: readonly string[]): number =>
    ids.reduce((sum, id) => sum + POKEMON_SPECIES[id].draftCost, 0);

  it('a legal team that uses the budget', () => {
    for (const tag of ['storm', 'toxic', 'fortress', null] as const) {
      const team = draft(undefined, tag);
      expect(costOf(team)).toBeLessThanOrEqual(DRAFT_BUDGET);
      expect(costOf(team)).toBeGreaterThanOrEqual(DRAFT_BUDGET - 1);
      const shooters = team.filter((id) => POKEMON_SPECIES[id].range >= 3);
      expect(shooters.length, String(tag)).toBeGreaterThanOrEqual(2);
    }
  });

  it('evolved species once the collection has them', () => {
    const isEvolved = (id: string): boolean =>
      Object.keys(POKEMON_SPECIES).some((other) =>
        getEvolutionTargets(other).includes(id),
      );
    const teams = (['storm', 'toxic', 'fortress', 'battery'] as const).map(
      (tag) => draft([...ACTIVE_SPECIES_IDS], tag),
    );
    expect(teams.flat().filter(isEvolved).length).toBeGreaterThan(teams.length);
  });

  it('both halves of a Storm team', () => {
    const types = draft(undefined, 'storm').map(getSpeciesAttackType);
    expect(types).toContain('Electric');
    expect(types).toContain('Water');
  });
});

describe('the expert spends', () => {
  const option = (
    cost: number,
    gain: number,
  ): { cost: number; gain: number } => ({ cost, gain });

  it('on the best value it can afford', () => {
    const good = option(50, 10);
    expect(pickPurchase([option(40, 4), good], 60, 0)).toBe(good);
    expect(pickPurchase([option(40, 0)], 60, 0)).toBeUndefined();
  });

  it('nothing while something much better is one wave away', () => {
    const goal = option(100, 40);
    const small = option(30, 5);
    expect(pickPurchase([small, goal], 60, 50)).toBeUndefined();
    // With enough income the small one does not delay the goal.
    expect(pickPurchase([small, goal], 60, 80)).toBe(small);
    // And without it, waiting is pointless.
    expect(pickPurchase([small, goal], 60, 10)).toBe(small);
  });

  it('and gives an item to who gains most from it', () => {
    const sim = createPrepSim();
    const weak = addUnit(sim, '0010', 12, 11);
    const strong = addUnit(sim, PIKACHU, 15, 11);
    sim.state.gold = 0;
    sim.state.heldItemInventory = ['choice_band'];
    prepareExpert(sim, planFor());
    expect(strong.data.heldItems).toEqual(['choice_band']);
    expect(weak.data.heldItems).toEqual([]);
  });

  it('takes the reward that helps its team', () => {
    const sim = createPrepSim();
    addUnit(sim, PIKACHU, 15, 11);
    const base = { title: '', desc: '', rarity: 'Common' } as const;
    const choices = [
      { ...base, id: 'brawler_finisher', kind: 'upgrade' },
      { ...base, id: 'band', kind: 'item', itemId: 'choice_band' },
    ];
    sim.state.phase = 'REWARD';
    sim.state.gold = 0;
    sim.state.rewardChoices = choices as RewardOption[];
    expect(pickExpertReward(sim, planFor('storm'))?.id).toBe('band');
  });
});

describe('the expert aims Ults', () => {
  it('at the largest group', () => {
    const sim = createBattle();
    const unit = addUnit(sim, SQUIRTLE, 12, 11);
    addDummy(sim, '0019', 16, 11);
    for (const [gx, gy] of [
      [10, 12],
      [11, 12],
      [10, 13],
    ]) {
      addDummy(sim, '0019', gx, gy);
    }
    const aim = findBestAim(sim, unit);
    expect(aim?.gx).toBeLessThan(12);
    expect(aim?.hits).toBeGreaterThan(2);
  });

  it('not at a tunneling Onix or an unbroken barrier', () => {
    const sim = createBattle();
    const unit = addUnit(sim, SQUIRTLE, 12, 11);
    const boss = addDummy(sim, '0095', 13, 12, { isBoss: true });
    const hitsAt = (state: object): number => {
      boss.boss = state as typeof boss.boss;
      return findBestAim(sim, unit)?.hits ?? 0;
    };
    const onix = { id: 'onix_tunneler', timerMs: 0 };
    const tunneling = hitsAt({ ...onix, stage: 'tunnel' });
    const exposed = hitsAt({ ...onix, stage: 'exposed' });
    expect(exposed).toBeGreaterThan(tunneling * 3);
    const mewtwo = { id: 'mewtwo_barrier', teleportTo: null };
    const guarded = hitsAt({ ...mewtwo, barrier: 100 });
    const open = hitsAt({ ...mewtwo, barrier: 0 });
    expect(open).toBeGreaterThan(guarded * 3);
  });

  it('and holds one briefly for a better moment', () => {
    const sim = createBattle();
    const unit = addUnit(sim, PIKACHU, 12, 11);
    fillUlt(unit);
    unit.data.ultMax = unit.data.ult;
    // Rock and Ground: not worth a Thunder right away.
    addDummy(sim, GEODUDE, 13, 12);
    play(sim, 1500);
    expect(eventsOf(sim, 'ult-cast')).toHaveLength(0);
    addDummy(sim, '0019', 13, 11);
    addDummy(sim, '0019', 13, 10);
    play(sim, 1000);
    expect(eventsOf(sim, 'ult-cast')).toHaveLength(1);
  });

  it('soaking first, so that the shock reacts', () => {
    const sim = createBattle();
    const units = [
      addUnit(sim, PIKACHU, 12, 11),
      addUnit(sim, SQUIRTLE, 12, 12),
    ];
    units.forEach(fillUlt);
    for (const gy of [10, 11, 12]) addDummy(sim, '0019', 14, gy);
    play(sim, 2000);
    const casters = eventsOf(sim, 'ult-cast').map((e) => e.speciesId);
    expect(casters.slice(0, 2)).toEqual([SQUIRTLE, PIKACHU]);
  });

  it('more eagerly at what it reacts with', () => {
    const sim = createBattle();
    const unit = addUnit(sim, PIKACHU, 12, 11);
    const enemy = addDummy(sim, '0019', 14, 11);
    const dry = findBestAim(sim, unit)?.hits ?? 0;
    inflictStatus(sim, enemy, 'soaked', 1, null);
    expect(findBestAim(sim, unit)?.hits).toBeGreaterThan(dry);
  });
});

describe('the expert moves', () => {
  it('whoever Gengar has marked', () => {
    const sim = createBattle({ bossId: 'gengar_curse' });
    const units = [
      addUnit(sim, PIKACHU, 12, 11),
      addUnit(sim, SQUIRTLE, 15, 11),
    ];
    addDummy(sim, '0094', 9, 11, {
      isBoss: true,
      boss: { id: 'gengar_curse', timerMs: 0, windupUnitUid: null },
    });
    play(sim, 4000);
    const boss = eventsOf(sim, 'boss').map((e) => e.action);
    expect(boss).toContain('curse_windup');
    expect(units.every((u) => u.cursedByUid === null)).toBe(true);
    expect(eventsOf(sim, 'unit-moved').length).toBeGreaterThan(0);
  });

  it('a unit that is about to faint out of the fight', () => {
    const sim = createBattle();
    const unit = addUnit(sim, SQUIRTLE, 12, 11);
    unit.data.hp = unit.data.maxHp * 0.2;
    const enemy = addDummy(sim, '0019', 12, 12);
    enemy.aggroUnitUid = unit.data.uid;
    play(sim, 500);
    expect(unit.data.gy).toBeLessThan(11);
  });

  it('only where a Blink unit keeps its cover', () => {
    const sim = createBattle();
    const unit = addUnit(sim, '0123', 12, 11);
    unit.data.branchId = POKEMON_SPECIES['0123'].branches.find((b) =>
      b.tags?.includes('blink'),
    )!.id;
    addDummy(sim, '0019', 13, 12);
    sim.state.ap = sim.state.maxAp;
    play(sim, 6000, planFor('blink'));
    const { range } = POKEMON_SPECIES['0123'];
    const moves = eventsOf(sim, 'unit-moved');
    expect(moves.length).toBeGreaterThan(0);
    const { gx, gy } = unit.data;
    expect(isInCircularRange(gx, gy, 13, 12, Math.max(2, range))).toBe(true);
    expect(Math.max(Math.abs(gx - 12), Math.abs(gy - 11))).toBeLessThan(3);
  });
});

describe('an average player', () => {
  it('leaves its Ults on automatic', () => {
    const sim = createPrepSim();
    const { data } = addUnit(sim, PIKACHU, 15, 11);
    prepareExpert(sim, planFor());
    expect(data.autoUlt).toBe(false);
    prepareExpert(sim, planFor(null, AVERAGE_SKILL));
    expect(data.autoUlt).toBe(true);
  });

  it('dodges a curse only once it has landed', () => {
    const sim = createBattle({ bossId: 'gengar_curse' });
    const unit = addUnit(sim, PIKACHU, 12, 11);
    addDummy(sim, '0094', 9, 11, {
      isBoss: true,
      boss: {
        id: 'gengar_curse',
        timerMs: 0,
        windupUnitUid: unit.data.uid,
      },
    });
    const look = createExpertTactics(planFor(null, AVERAGE_SKILL));
    look(sim, AVERAGE_SKILL.lookEveryMs);
    expect(unit.movePath).toHaveLength(0);
    createExpertTactics(planFor())(sim, EXPERT_SKILL.lookEveryMs);
    expect(unit.movePath.length).toBeGreaterThan(0);
  });
});

it('beats an average player on the same seeds', () => {
  const total = (bot: 'expert' | 'average'): number =>
    [1, 2, 3, 4, 5].reduce(
      (sum, seed) =>
        sum + simulateRun({ bot, difficulty: 'hard', seed }).wavesCleared,
      0,
    );
  expect(total('expert')).toBeGreaterThan(total('average') + 10);
});
