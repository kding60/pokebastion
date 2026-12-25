import { describe, expect, it } from 'vitest';
import { CLASS_MINOR_UPGRADE_MAP } from '../../src/data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../../src/data/items';
import { getEvolutionTargets } from '../../src/data/evolutions';
import { POKEMON_SPECIES } from '../../src/data/pokemon';
import {
  ACTIVE_LINE_BASE_IDS,
  ACTIVE_SPECIES_IDS,
} from '../../src/data/roster';
import { getWavesForRun } from '../../src/data/waves';
import type { BuildEffect } from '../../src/engine/effects';
import { getSpeciesKit } from '../../src/engine/kits';
import { createSeededRng, SIM_STEP_MS } from '../../src/engine/sim';
import { createBot } from '../../src/engine/sim/bots';
import { addUnit, createPrepSim } from './helpers';

/**
 * Bots play prepared teams that between them have every active branch, kit,
 * relic, item and class upgrade. An effect that never does anything in all
 * those fights is dead weight on a card, or not connected to the simulation.
 */

const TEAM_SIZE = 6;
/** The waves fought in turn, each time by freshly mixed teams. */
const WAVES = [6, 9, 12];
/** Later rounds only play teams that have something nobody has seen yet. */
const FULL_ROUNDS = 3;
/** Rounds stop as soon as every effect has been seen. */
const MAX_ROUNDS = 24;
const ENEMY_HP_MULT = 3;
const MAX_WAVE_MS = 40_000;

/** Closes every way to the Core, so that ground enemies must break walls. */
const GATES = [
  [9, 8],
  [9, 9],
  [18, 8],
  [18, 9],
  [13, 5],
  [14, 5],
  [13, 12],
  [14, 12],
] as const;

/** Where the team starts: right behind the gates. */
const POSTS = [
  [10, 8],
  [17, 9],
  [13, 6],
  [14, 11],
  [10, 9],
  [17, 8],
  [14, 6],
  [13, 11],
] as const;

/** Cards whose text `rules.ts`, `combat.ts` or the simulation implements. */
const RULE_ONLY_RELICS = [
  'temporal_gear',
  'sacred_ash',
  'commanders_insignia',
  'amulet_coin_relic',
  'shiny_charm',
];

interface Build {
  speciesId: string;
  branchId: string;
}

/** Every branch once, spread over the stages of its line. */
function listBuilds(): Build[] {
  return ACTIVE_LINE_BASE_IDS.flatMap((baseId) => {
    const line = [baseId as string];
    for (const id of line) line.push(...getEvolutionTargets(id));
    const forms = baseId === '0133' ? line.flatMap((id) => [id, id, id]) : line;
    return Array.from({ length: Math.max(3, forms.length) }, (_, i) => {
      const speciesId = forms[i % forms.length];
      return {
        speciesId,
        branchId: POKEMON_SPECIES[speciesId].branches[i % 3].id,
      };
    });
  });
}

/**
 * One fight, cut short. Enemies are tough enough to show every effect, and the
 * Core never falls. In odd rounds the team is hurt and its walls keep breaking.
 */
function playWave(
  team: readonly Build[],
  round: number,
  seed: number,
  trace: (effect: BuildEffect) => void,
): void {
  const [wave] = getWavesForRun('viridian_outpost', 'easy').slice(
    WAVES[round % WAVES.length] - 1,
  );
  const sim = createPrepSim({
    seed,
    trace,
    difficulty: 'easy',
    waves: [{ ...wave, hpMult: (wave.hpMult ?? 1) * ENEMY_HP_MULT }],
  });
  const { state } = sim;
  const isRough = round % 2 === 1;
  state.gold = 1e5;
  for (const [gx, gy] of GATES) {
    sim.placeStructure(isRough ? 'wood_wall' : 'thorn_wall', gx, gy);
  }
  state.gold = 0;
  state.coreHp = state.coreMaxHp = 1e6;
  state.artifacts = Object.keys(ARTIFACT_CATALOG);
  state.upgrades = Object.keys(CLASS_MINOR_UPGRADE_MAP);

  const bot = createBot('tactician', createSeededRng(seed), 'blink');
  bot.prep(sim);
  const items = Object.keys(HELD_ITEM_CATALOG);
  team.forEach(({ speciesId, branchId }, i) => {
    const slot = (seed + i) * 2;
    const held = [slot, slot + 1].map((n) => items[n % items.length]);
    const [gx, gy] = POSTS[(i + round) % POSTS.length];
    const { data } = addUnit(sim, speciesId, gx, gy, held);
    data.branchId = branchId;
    data.autoUlt = true;
    if (isRough) data.hp *= 0.45;
  });

  sim.startWave();
  for (let ms = 0; ms < MAX_WAVE_MS; ms += SIM_STEP_MS) {
    if (sim.snapshot().phase !== 'COMBAT') return;
    if (isRough && ms % 3000 === 0) {
      for (const { data } of state.structures) {
        data.hp = 50;
        data.ruined = false;
      }
    }
    if (!isRough) bot.tick(sim, SIM_STEP_MS);
    sim.step();
  }
}

function shuffle<T>(list: readonly T[], seed: number): T[] {
  const rng = createSeededRng(seed);
  return list
    .map((item) => ({ item, order: rng() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}

describe('Coverage', () => {
  it('sees every build effect do something in real fights', () => {
    const species = [...ACTIVE_SPECIES_IDS];
    const cards: Array<{ id: string; effects?: readonly BuildEffect[] }> = [
      ...species.map((id) => ({ id, effects: getSpeciesKit(id).effects })),
      ...species.flatMap((id) => POKEMON_SPECIES[id].branches),
      ...Object.values(ARTIFACT_CATALOG),
      ...Object.values(HELD_ITEM_CATALOG),
      ...Object.values(CLASS_MINOR_UPGRADE_MAP),
    ];
    const seen = new Set<BuildEffect>();
    const listUnused = (): string[] => [
      ...new Set(
        cards.flatMap(({ id, effects }) =>
          effects?.some((effect) => !seen.has(effect)) ? [id] : [],
        ),
      ),
    ];

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const missing = new Set(listUnused());
      if (missing.size === 0) break;
      const builds = shuffle(listBuilds(), round + 1);
      for (let i = 0; i < builds.length; i += TEAM_SIZE) {
        const team = builds.slice(i, i + TEAM_SIZE);
        const isNeeded = team.some(
          (b) => missing.has(b.branchId) || missing.has(b.speciesId),
        );
        if (round >= FULL_ROUNDS && !isNeeded) continue;
        playWave(team, round, round * 100 + i, (e) => seen.add(e));
      }
    }
    expect(listUnused()).toEqual([]);
  }, 120_000);

  it('knows which relics have no effects of their own', () => {
    const relics = Object.values(ARTIFACT_CATALOG);
    expect(relics.filter((r) => !r.effects?.length).map((r) => r.id)).toEqual(
      RULE_ONLY_RELICS,
    );
  });
});
