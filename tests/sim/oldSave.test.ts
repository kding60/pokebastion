import { expect, it } from 'vitest';
import { STARTER_UNLOCKED_IDS } from '../../src/data/pokemon';
import { isActiveSpecies } from '../../src/data/roster';
import {
  loadPlayerSave,
  persistPlayerSave,
  type PlayerSave,
} from '../../src/engine/save';
import { createSeededRng, RunSim } from '../../src/engine/sim';
import { quietWave } from './helpers';

/** Written by the game at commit e69e96c after 8 wins on 3 of the 4 old maps. */
const OLD_SAVE_JSON =
  '{"version":1,"pokemon":{"0007":{"unlocked":true,"shards":35},"0004":{"unlocked":true,"shards":35},"0001":{"unlocked":true,"shards":25,"mastery":1},"0019":{"unlocked":true,"shards":25,"mastery":1},"0133":{"unlocked":true},"0150":{"unlocked":true,"shards":15,"mastery":1},"0448":{"unlocked":true,"shards":5},"0053":{"unlocked":true},"0014":{"unlocked":true},"0149":{"unlocked":true},"0063":{"unlocked":true},"0099":{"unlocked":true}},"universalShards":0,"eggs":{"common":0,"rare":4,"master":3},"pityWins":0,"clearedMaps":["viridian_outpost","cerulean_creek","victory_road"],"achievements":["first_victory","perfect_core","budget_squad","veteran_5","expert_clear"],"wins":8}';
const OLD_SAVE = JSON.parse(OLD_SAVE_JSON) as Required<PlayerSave>;

const TEAM = ['0001', '0004', '0007'];

function reload(save: PlayerSave): PlayerSave {
  let stored = '';
  persistPlayerSave(save, { setItem: (_key, value) => (stored = value) });
  return loadPlayerSave({ getItem: () => stored });
}

it('plays on from a pre-overhaul save without losing anything', () => {
  const save = loadPlayerSave({ getItem: () => OLD_SAVE_JSON });
  for (const [id, entry] of Object.entries(OLD_SAVE.pokemon)) {
    expect(save.pokemon[id], id).toEqual(entry);
  }
  for (const id of STARTER_UNLOCKED_IDS) {
    expect(save.pokemon[id].unlocked, id).toBe(true);
  }

  const sim = new RunSim({
    rng: createSeededRng(1),
    save,
    waves: [{ ...quietWave(), spawns: [] }],
  });
  const play = (endRun: () => void): void => {
    sim.openMapSelect();
    sim.selectMap('viridian_outpost');
    sim.selectDifficulty('normal');
    sim.clearDraft();
    expect(TEAM.map(sim.toggleDraft)).toEqual([true, true, true]);
    expect(sim.confirmDraft()).toBe(true);
    sim.startWave();
    endRun();
    sim.step();
  };

  play(() => (sim.state.coreHp = 0));
  expect(sim.state.phase).toBe('DEFEAT');
  sim.restart(reload(sim.save));
  play(() => undefined);
  expect(sim.state.phase).toBe('VICTORY');
  const after = reload(sim.save);
  expect(after).toEqual(sim.save);

  for (const [id, entry] of Object.entries(OLD_SAVE.pokemon)) {
    const now = after.pokemon[id];
    if (!isActiveSpecies(id)) expect(now, id).toEqual(entry);
    expect(now.unlocked, id).toBe(true);
    expect(now.mastery, id).toBe(entry.mastery);
    expect(now.shards ?? 0, id).toBeGreaterThanOrEqual(entry.shards ?? 0);
  }
  for (const id of TEAM) {
    expect(after.pokemon[id].shards, id).toBeGreaterThan(
      OLD_SAVE.pokemon[id].shards ?? 0,
    );
  }
  expect(after.wins).toBe(OLD_SAVE.wins + 1);
  expect(after.clearedMaps).toEqual(OLD_SAVE.clearedMaps);
  expect(after.achievements).toEqual(
    expect.arrayContaining(OLD_SAVE.achievements),
  );
  expect(after.universalShards).toBeGreaterThan(OLD_SAVE.universalShards);
  for (const tier of ['common', 'rare', 'master'] as const) {
    expect(after.eggs?.[tier]).toBeGreaterThanOrEqual(OLD_SAVE.eggs[tier]);
  }
});
