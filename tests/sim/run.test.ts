import { describe, expect, it } from 'vitest';
import { getEvolutionTargets } from '../../src/data/evolutions';
import { HELD_ITEMS } from '../../src/data/pokemon';
import {
  DRAFT_BUDGET,
  getDraftCost,
  getEffectiveStructureMaxHp,
  getShopRerollCost,
  RARE_CANDY_COST,
} from '../../src/engine/rules';
import { getClosingPortal } from '../../src/engine/pathfinding';
import {
  addUnit,
  createBattle,
  createPrepSim,
  quietWave,
  type TestSim,
} from './helpers';

const EMPTY_WAVE = { ...quietWave(), spawns: [] };

function clearWave(sim: TestSim): void {
  sim.startWave();
  sim.step(25);
}

describe('seeding', () => {
  it('rolls the same portals, shop and rewards for the same seed', () => {
    const play = (seed: number): unknown[] => {
      const sim = createPrepSim({
        seed,
        waves: Array.from({ length: 6 }, () => EMPTY_WAVE),
      });
      const log: unknown[] = [];
      while (sim.state.phase === 'PREP') {
        const { portals, shopOfferItemIds } = sim.state;
        log.push(
          portals.map((p) => p.id),
          [...shopOfferItemIds],
        );
        clearWave(sim);
        log.push(sim.state.rewardChoices.map((r) => r.id));
        if (sim.state.rewardChoices.length > 0) {
          sim.pickReward(sim.state.rewardChoices[0].id);
        }
      }
      return log;
    };
    expect(play(7)).toEqual(play(7));
    expect(play(7)).not.toEqual(play(8));
  });
});

describe('shop', () => {
  it('is open in PREP and closed in combat', () => {
    const sim = createPrepSim({ waves: [quietWave()] });
    sim.state.gold = 1e4;
    const [first, second] = sim.state.shopOfferItemIds;
    expect(sim.buyHeldItem(first)).toBe(true);
    expect(sim.buyHeldItem(first)).toBe(false);
    expect(sim.state.gold).toBe(1e4 - HELD_ITEMS[first].cost);
    expect(sim.state.heldItemInventory).toEqual([first]);
    const notOffered = Object.keys(HELD_ITEMS).find(
      (id) => !sim.state.shopOfferItemIds.includes(id),
    );
    expect(sim.buyHeldItem(notOffered ?? '')).toBe(false);
    sim.startWave();
    expect(sim.buyHeldItem(second)).toBe(false);
    expect(sim.rerollShop()).toBe(false);
  });

  it('rerolls for a price that climbs and resets each wave', () => {
    const sim = createPrepSim({ waves: [EMPTY_WAVE, quietWave()] });
    sim.state.gold = 1e4;
    const before = [...sim.state.shopOfferItemIds];
    expect(sim.snapshot().shopRerollCost).toBe(getShopRerollCost(0, 1));
    expect(sim.rerollShop()).toBe(true);
    expect(sim.state.gold).toBe(1e4 - getShopRerollCost(0, 1));
    expect(sim.state.shopOfferItemIds).not.toEqual(before);
    expect(sim.snapshot().shopRerollCost).toBe(getShopRerollCost(1, 1));

    const rerolled = [...sim.state.shopOfferItemIds];
    clearWave(sim);
    sim.pickReward(sim.state.rewardChoices[0].id);
    expect(sim.state.phase).toBe('PREP');
    expect(sim.state.shopOfferItemIds).not.toEqual(rerolled);
    expect(sim.snapshot().shopRerollCost).toBe(getShopRerollCost(0, 2));
    sim.state.gold = 0;
    expect(sim.rerollShop()).toBe(false);
  });

  it('sells Rare Candy in PREP', () => {
    const sim = createPrepSim({ waves: [quietWave()] });
    const { uid } = addUnit(sim, '0004', 11, 6).data;
    const [target] = getEvolutionTargets('0004');
    sim.state.gold = RARE_CANDY_COST - 1;
    expect(sim.buyRareCandy(uid, target)).toBe(false);
    sim.state.gold = RARE_CANDY_COST;
    expect(sim.buyRareCandy(uid, target)).toBe(true);
    expect(sim.state.gold).toBe(0);
    expect(sim.state.units[0].data.speciesId).toBe(target);
  });
});

describe('rewards', () => {
  it('refresh max HP when a relic or upgrade changes it', () => {
    const sim = createPrepSim({ waves: [EMPTY_WAVE, quietWave()] });
    sim.state.gold = 1e4;
    sim.placeStructure('wood_wall', 9, 9);
    clearWave(sim);
    sim.state.rewardChoices = [
      {
        id: 'fortification_core',
        kind: 'artifact',
        title: 'Fortification Core',
        desc: '',
      },
    ];
    sim.pickReward('fortification_core');
    const [{ data }] = sim.state.structures;
    expect(data.maxHp).toBe(
      getEffectiveStructureMaxHp('wood_wall', ['fortification_core']),
    );
    expect(data.hp).toBe(data.maxHp);
  });
});

describe('end of a run', () => {
  it('reports the earnings of a victory', () => {
    const sim = createPrepSim({ waves: [EMPTY_WAVE] });
    clearWave(sim);
    expect(sim.state.phase).toBe('VICTORY');
    expect(sim.snapshot().lastRunReward).not.toBeNull();
    expect(sim.save.clearedMaps).toContain('viridian_outpost');
  });

  it('reports the earnings of a defeat, and a restart clears them', () => {
    const sim = createBattle();
    sim.state.coreHp = 0;
    sim.step(25);
    expect(sim.state.phase).toBe('DEFEAT');
    expect(sim.snapshot().lastRunReward).not.toBeNull();
    sim.restart();
    expect(sim.state.phase).toBe('HOME');
    expect(sim.snapshot().lastRunReward ?? null).toBeNull();
  });

  it.each(['PREP', 'COMBAT', 'REWARD'] as const)(
    'pays the same for giving up in %s as for losing',
    (phase) => {
      const reward = (end: (sim: TestSim) => void): unknown => {
        const sim = createPrepSim();
        sim.state.wave = 7;
        sim.state.phase = phase;
        end(sim);
        expect(sim.state.phase).toBe('DEFEAT');
        return sim.snapshot().lastRunReward;
      };
      const lost = reward((sim) => {
        sim.state.phase = 'COMBAT';
        sim.state.coreHp = 0;
        sim.step(25);
      });
      expect(reward((sim) => sim.abandonRun())).toEqual(lost);
      expect(lost).not.toBeNull();
    },
  );

  it('has nothing to give up in the menus or after the end', () => {
    const sim = createPrepSim();
    sim.abandonRun();
    expect(sim.abandonRun()).toBe(false);
    sim.restart();
    expect(sim.abandonRun()).toBe(false);
  });
});

describe('drafting', () => {
  it('says whether the points or the slots ran out', () => {
    const sim = createPrepSim();
    sim.state.phase = 'DRAFT';
    const draft = (...ids: string[]): string => {
      sim.state.draftIds = ids.slice(0, -1);
      sim.toggleDraft(ids[ids.length - 1]);
      return sim.state.statusMessage;
    };
    const cost = getDraftCost(['0004']);
    const left = DRAFT_BUDGET - getDraftCost(['0006', '0009']);
    expect(left).toBeLessThan(cost);
    expect(draft('0006', '0009', '0004')).toContain(
      `it costs ${cost} and you have ${left} left`,
    );
    expect(draft('0001', '0007', '0016', '0025', '0035', '0063', '0004')).toBe(
      'Cannot draft Charmander: the team is full (6).',
    );
  });
});

describe('portals in the snapshot', () => {
  it('marks the one that closes after this wave', () => {
    const sim = createPrepSim();
    for (const wave of [1, 6, 10]) {
      sim.state.wave = wave;
      const { portals } = sim.snapshot();
      expect(portals.map((p) => p.id)).toEqual(
        sim.state.portals.map((p) => p.id),
      );
      expect(portals.filter((p) => p.closing).map((p) => p.id)).toEqual(
        [getClosingPortal(sim.state.wave, sim.state.portals)?.id].filter(
          Boolean,
        ),
      );
    }
  });
});
