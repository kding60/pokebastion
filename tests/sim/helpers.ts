import { POKEMON_SPECIES } from '../../src/data/pokemon';
import type { WaveDefinition } from '../../src/data/waves';
import type { EffectTrace } from '../../src/engine/effects';
import { createDefaultSave } from '../../src/engine/save';
import {
  createSeededRng,
  RunSim,
  SIM_STEP_MS,
  type SimEnemy,
  type SimEvent,
  type SimHooks,
  type SimUnit,
} from '../../src/engine/sim';
import { spawnEnemy } from '../../src/engine/sim/spawning';
import { recalcAllMaxHp } from '../../src/engine/sim/stats';
import { spawnUnit } from '../../src/engine/sim/units';
import type { BossId, PokemonSubclass, RunDifficulty } from '../../src/types';

/** A wave whose only enemy spawns so late that tests control the field. */
export function quietWave(bossId?: BossId): WaveDefinition {
  return {
    wave: 1,
    act: 1,
    hpMult: 1,
    title: 'Test wave',
    desc: '',
    bossId,
    spawns: [
      {
        side: 'both',
        speciesId: '0019',
        count: 1,
        intervalMs: 0,
        delayMs: 3.6e6,
      },
    ],
  };
}

export interface TestSim extends RunSim {
  events: SimEvent[];
}

export interface TestSimOptions {
  waves?: WaveDefinition[];
  seed?: number;
  difficulty?: RunDifficulty;
  hooks?: Partial<SimHooks>;
  /** Potential stars on every species. */
  potential?: number;
  trace?: EffectTrace;
}

/** A run in its first PREP with an empty team. */
export function createPrepSim(options: TestSimOptions = {}): TestSim {
  const save = createDefaultSave(Object.keys(POKEMON_SPECIES));
  for (const entry of Object.values(save.pokemon)) {
    entry.mastery = options.potential ?? 0;
  }
  const events: SimEvent[] = [];
  const sim = new RunSim({
    rng: createSeededRng(options.seed ?? 1),
    save,
    waves: options.waves,
    hooks: options.hooks,
    trace: options.trace,
    onEvent: (event) => events.push(event),
  });
  sim.openDifficultySelect();
  sim.selectDifficulty(options.difficulty ?? 'normal');
  sim.clearDraft();
  sim.toggleDraft('0025');
  sim.confirmDraft();
  sim.state.units = [];
  return Object.assign(sim, { events });
}

/** A run in COMBAT on a quiet wave, with an empty team. */
export function createBattle(
  options: TestSimOptions & { bossId?: BossId } = {},
): TestSim {
  const { bossId, ...rest } = options;
  const waves = [quietWave(bossId), quietWave()];
  const sim = createPrepSim({ waves, ...rest });
  sim.startWave();
  return sim;
}

export function addUnit(
  sim: RunSim,
  speciesId: string,
  gx: number,
  gy: number,
  heldItems: string[] = [],
): SimUnit {
  const unit = spawnUnit(sim, speciesId, gx, gy);
  unit.data.heldItems = heldItems;
  unit.data.autoUlt = false;
  recalcAllMaxHp(sim);
  unit.data.hp = unit.data.maxHp;
  return unit;
}

export function addEnemy(
  sim: RunSim,
  speciesId: string,
  gx: number,
  gy: number,
  overrides: Partial<SimEnemy> = {},
): SimEnemy {
  const enemy = spawnEnemy(sim, speciesId, { gx, gy }, overrides.isBoss);
  if (!enemy) throw new Error(`Unknown enemy ${speciesId}`);
  return Object.assign(enemy, overrides);
}

/** Adds an enemy that stands still, does no harm and does not die. */
export function addDummy(
  sim: RunSim,
  speciesId: string,
  gx: number,
  gy: number,
  overrides: Partial<SimEnemy> = {},
): SimEnemy {
  const hp = 1e6;
  return addEnemy(sim, speciesId, gx, gy, {
    speed: 0,
    atk: 0,
    hp,
    maxHp: hp,
    // Every enemy hit does at least 1 damage, so harmless means not attacking.
    attackCooldownMs: overrides.atk ? 0 : Infinity,
    ...overrides,
  });
}

export function run(sim: RunSim, ms: number): void {
  for (let t = 0; t < ms; t += SIM_STEP_MS) sim.step(SIM_STEP_MS);
}

/** Steps until the condition holds and returns the time it took. */
export function runUntil(
  sim: RunSim,
  condition: () => boolean,
  maxMs = 60000,
): number {
  let elapsed = 0;
  while (!condition()) {
    if (elapsed >= maxMs) throw new Error(`Not reached within ${maxMs} ms`);
    sim.step(SIM_STEP_MS);
    elapsed += SIM_STEP_MS;
  }
  return elapsed;
}

/** Gives a species another subclass for the duration of a callback. */
export function withSubclass<T>(
  speciesId: string,
  subclass: PokemonSubclass | undefined,
  callback: () => T,
): T {
  const species = POKEMON_SPECIES[speciesId];
  const previous = species.subclass;
  species.subclass = subclass;
  try {
    return callback();
  } finally {
    species.subclass = previous;
  }
}

export function eventsOf<T extends SimEvent['type']>(
  sim: TestSim,
  type: T,
): Extract<SimEvent, { type: T }>[] {
  return sim.events.filter(
    (e): e is Extract<SimEvent, { type: T }> => e.type === type,
  );
}
