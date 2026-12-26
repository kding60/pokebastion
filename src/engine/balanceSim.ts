import { ENEMY_SPECIES, POKEMON_SPECIES } from '../data/pokemon';
import { ACTIVE_SPECIES_IDS } from '../data/roster';
import { getWavesForRun } from '../data/waves';
import type {
  BuildTag,
  PokemonRarity,
  RewardOption,
  RunDifficulty,
} from '../types';
import {
  computeUnitAtk,
  computeUnitAttackIntervalMs,
  computeUnitDef,
  computeUnitMaxHp,
} from './combat';
import type { EffectTrace } from './effects';
import { BUILD_TAGS, getEnemySpawnStats, getWaveTotals } from './rules';
import { createDefaultSave, type PlayerSave } from './save';
import { createSeededRng, RunSim, SIM_STEP_MS, type SimHooks } from './sim';
import { type BotKind, createBot } from './sim/bots';

/**
 * Balance testing. Bots play whole runs on the same simulation the game uses,
 * through the same commands; `summarizeRuns` turns the records into win rates
 * and into what each choice was worth. `npm run balance` prints the report.
 */

// --- Static audits -----------------------------------------------------------

export interface SpeciesEfficiencyMetric {
  id: string;
  name: string;
  rarity: PokemonRarity;
  draftCost: number;
  dps: number;
  ehp: number;
  dpsPerCost: number;
  ehpPerCost: number;
}

/** Baseline DPS, effective HP and what they cost, for every active species. */
export function computeSpeciesEfficiency(): SpeciesEfficiencyMetric[] {
  return [...ACTIVE_SPECIES_IDS].map((id) => {
    const spec = POKEMON_SPECIES[id];
    const dps =
      (computeUnitAtk(id, []) * 1000) /
      Math.max(1, computeUnitAttackIntervalMs(id));
    const ehp = computeUnitMaxHp(id, []) * (1 + computeUnitDef(id) * 0.04);
    const cost = Math.max(1, spec.draftCost);
    return {
      id,
      name: spec.name,
      rarity: spec.rarity ?? 'Common',
      draftCost: spec.draftCost,
      dps,
      ehp,
      dpsPerCost: dps / cost,
      ehpPerCost: ehp / cost,
    };
  });
}

export interface WaveCurveMetric {
  wave: number;
  isBoss: boolean;
  enemyCount: number;
  totalEnemyHp: number;
  totalEnemyDps: number;
  totalBounty: number;
}

/** What each wave of a map and difficulty throws at the player. */
export function computeWaveCurveMetrics(
  mapId: string,
  difficulty: RunDifficulty,
): WaveCurveMetric[] {
  return getWavesForRun(mapId, difficulty).map((wave) => {
    const totals = getWaveTotals(wave, difficulty);
    let totalEnemyDps = 0;
    for (const group of wave.spawns) {
      const stats = getEnemySpawnStats(group, wave, difficulty);
      if (!stats) continue;
      const interval = ENEMY_SPECIES[group.speciesId].attackIntervalMs ?? 1000;
      totalEnemyDps +=
        ((stats.atk * 1000) / Math.max(1, interval)) * group.count;
    }
    return {
      wave: wave.wave,
      isBoss: wave.spawns.some((g) => g.isBoss),
      enemyCount: totals.enemyCount,
      totalEnemyHp: totals.totalHp,
      totalEnemyDps,
      totalBounty: totals.killGold,
    };
  });
}

// --- One run -----------------------------------------------------------------

/** A wave that takes longer than this counts as stuck. */
const MAX_WAVE_MS = 10 * 60 * 1000;

/** Species to draft from: those of a new save, or the whole active roster. */
export type Collection = 'starter' | 'full';

export interface RunOptions {
  bot: BotKind;
  difficulty: RunDifficulty;
  seed: number;
  /**
   * The build to follow. When left out, experts choose with their draft and the
   * others take turns by seed.
   */
  tag?: BuildTag | null;
  collection?: Collection;
  /** Potential stars on every unlocked species. */
  potential?: number;
  /** Free walls that send all ground enemies through one gate. */
  funnel?: boolean;
  hooks?: Partial<SimHooks>;
  /** Told about every build effect that does something. */
  trace?: EffectTrace;
}

export type ChoiceKind = 'species' | 'branch' | 'relic' | 'upgrade' | 'item';

/** Something the run gained, and the first wave it was there for. */
export interface Acquisition {
  kind: ChoiceKind;
  id: string;
  wave: number;
}

export type RewardKindCounts = Partial<Record<RewardOption['kind'], number>>;

export interface RunRecord {
  bot: BotKind;
  difficulty: RunDifficulty;
  seed: number;
  /** The build the bot went for. */
  tag: BuildTag | null;
  didWin: boolean;
  /** Set when a wave never finished. */
  isStuck: boolean;
  /** The wave the run ended on. */
  wave: number;
  maxWaves: number;
  wavesCleared: number;
  goldLeft: number;
  coreHpRatio: number;
  kills: number;
  apSpent: number;
  damageBySpecies: Record<string, number>;
  offered: RewardKindCounts;
  picked: RewardKindCounts;
  acquired: Acquisition[];
}

function createSave({ collection, potential }: RunOptions): PlayerSave {
  const save =
    collection === 'full'
      ? createDefaultSave([...ACTIVE_SPECIES_IDS])
      : createDefaultSave();
  if (potential) {
    for (const entry of Object.values(save.pokemon)) entry.mastery = potential;
  }
  return save;
}

function countKind(counts: RewardKindCounts, { kind }: RewardOption): void {
  counts[kind] = (counts[kind] ?? 0) + 1;
}

/** Notes what the run has now that it did not have before. */
function logAcquisitions({ state }: RunSim, log: Acquisition[]): void {
  const note = (kind: ChoiceKind, id: string): void => {
    if (!log.some((a) => a.kind === kind && a.id === id)) {
      log.push({ kind, id, wave: state.wave });
    }
  };
  for (const { data } of state.units) {
    note('species', data.speciesId);
    if (data.branchId) note('branch', data.branchId);
    for (const id of data.heldItems) note('item', id);
  }
  for (const id of state.artifacts) note('relic', id);
  for (const id of state.upgrades) note('upgrade', id);
}

/** Plays one run from the draft to victory or defeat. */
export function simulateRun(options: RunOptions): RunRecord {
  const { difficulty, seed } = options;
  const botRng = createSeededRng(seed ^ 0x5bd1e995);
  const record: RunRecord = {
    bot: options.bot,
    difficulty,
    seed,
    tag: null,
    didWin: false,
    isStuck: false,
    wave: 1,
    maxWaves: 0,
    wavesCleared: 0,
    goldLeft: 0,
    coreHpRatio: 0,
    kills: 0,
    apSpent: 0,
    damageBySpecies: {},
    offered: {},
    picked: {},
    acquired: [],
  };
  const sim = new RunSim({
    rng: createSeededRng(seed),
    save: createSave(options),
    hooks: options.hooks,
    trace: options.trace,
    onEvent: (event) => {
      if (event.type === 'unit-moved') record.apSpent += event.apSpent;
      if (event.type === 'wave-cleared') record.wavesCleared += 1;
    },
  });
  sim.openDifficultySelect();
  sim.selectDifficulty(difficulty);
  const tag =
    options.tag ??
    (options.bot === 'expert' ? null : BUILD_TAGS[seed % BUILD_TAGS.length]);
  const bot = createBot(options.bot, botRng, tag, options.funnel);
  bot.draft(sim);
  sim.confirmDraft();

  // Re-read on every use: commands and steps change it behind TypeScript's back.
  const phase = (): string => sim.state.phase;
  while (phase() === 'PREP') {
    bot.prep(sim);
    logAcquisitions(sim, record.acquired);
    sim.startWave();
    while (phase() === 'COMBAT' && sim.state.waveElapsedMs <= MAX_WAVE_MS) {
      bot.tick(sim, SIM_STEP_MS);
      sim.step(SIM_STEP_MS);
    }
    for (const { data } of sim.state.units) {
      record.damageBySpecies[data.speciesId] =
        (record.damageBySpecies[data.speciesId] ?? 0) + (data.damageDealt ?? 0);
    }
    if (phase() === 'REWARD') {
      for (const choice of sim.state.rewardChoices) {
        countKind(record.offered, choice);
      }
      const taken = bot.pickReward(sim);
      if (taken) countKind(record.picked, taken);
    }
  }

  const { state } = sim;
  record.tag = bot.tag;
  record.didWin = phase() === 'VICTORY';
  record.isStuck = phase() !== 'VICTORY' && phase() !== 'DEFEAT';
  record.wave = state.wave;
  record.maxWaves = state.maxWaves;
  record.goldLeft = state.gold;
  record.coreHpRatio = Math.max(0, state.coreHp / state.coreMaxHp);
  record.kills = state.kills;
  return record;
}

// --- Many runs ---------------------------------------------------------------

/** How runs that had something compare with runs that could have had it. */
export interface ChoiceImpact {
  kind: ChoiceKind;
  id: string;
  /** Runs that had it. */
  runs: number;
  /** Percentage points of win rate above comparable runs. */
  winDelta: number;
  /** Waves cleared above comparable runs. */
  waveDelta: number;
  /** Standard error of `waveDelta`: ignore deltas below about twice this. */
  waveError: number;
}

export interface GroupSummary {
  bot: BotKind;
  difficulty: RunDifficulty;
  runs: number;
  winRate: number;
  stuckRuns: number;
  meanWavesCleared: number;
  /** Runs lost on each wave; index 0 is wave 1. */
  deathsByWave: number[];
  medianGoldLeft: number;
  /** Mean Core HP left over the runs that were won. */
  coreHpRatioOnWin: number;
  meanApSpent: number;
  offered: RewardKindCounts;
  picked: RewardKindCounts;
}

/** How runs that went for one build did. */
export interface TagSummary {
  bot: BotKind;
  difficulty: RunDifficulty;
  tag: BuildTag;
  runs: number;
  winRate: number;
  meanWavesCleared: number;
  /** Standard error of `meanWavesCleared`. */
  waveError: number;
}

export interface BalanceSummary {
  tags: TagSummary[];
  groups: GroupSummary[];
  impacts: ChoiceImpact[];
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}

function groupRuns(
  runs: readonly RunRecord[],
  keyOf: (run: RunRecord) => string,
): RunRecord[][] {
  const groups = new Map<string, RunRecord[]>();
  for (const run of runs) {
    const key = keyOf(run);
    const group = groups.get(key);
    if (group) group.push(run);
    else groups.set(key, [run]);
  }
  return [...groups.values()];
}

function sumKinds(all: readonly RewardKindCounts[]): RewardKindCounts {
  const total: RewardKindCounts = {};
  for (const counts of all) {
    for (const kind of Object.keys(counts) as RewardOption['kind'][]) {
      total[kind] = (total[kind] ?? 0) + (counts[kind] ?? 0);
    }
  }
  return total;
}

function summarizeGroup(runs: readonly RunRecord[]): GroupSummary {
  const [{ bot, difficulty, maxWaves }] = runs;
  const wins = runs.filter((r) => r.didWin);
  const deathsByWave = Array.from({ length: maxWaves }, () => 0);
  for (const run of runs) {
    if (!run.didWin && !run.isStuck) deathsByWave[run.wave - 1] += 1;
  }
  return {
    bot,
    difficulty,
    runs: runs.length,
    winRate: wins.length / runs.length,
    stuckRuns: runs.filter((r) => r.isStuck).length,
    meanWavesCleared: mean(runs.map((r) => r.wavesCleared)),
    deathsByWave,
    medianGoldLeft: median(runs.map((r) => r.goldLeft)),
    coreHpRatioOnWin: mean(wins.map((r) => r.coreHpRatio)),
    meanApSpent: mean(runs.map((r) => r.apSpent)),
    offered: sumKinds(runs.map((r) => r.offered)),
    picked: sumKinds(runs.map((r) => r.picked)),
  };
}

function standardError(values: readonly number[]): number {
  const average = mean(values);
  const variance = mean(values.map((v) => (v - average) ** 2));
  return Math.sqrt(variance / Math.max(1, values.length));
}

function summarizeTags(runs: readonly RunRecord[]): TagSummary[] {
  const groups = groupRuns(runs, (r) => `${r.difficulty}:${r.bot}:${r.tag}`);
  return groups.flatMap((group) => {
    const [{ bot, difficulty, tag }] = group;
    if (!tag) return [];
    const waves = group.map((r) => r.wavesCleared);
    return [
      {
        bot,
        difficulty,
        tag,
        runs: group.length,
        winRate: mean(group.map((r) => Number(r.didWin))),
        meanWavesCleared: mean(waves),
        waveError: standardError(waves),
      },
    ];
  });
}

/**
 * Compares each run with the average run of its group that was still alive at
 * the wave the thing was gained. Without that, everything found late would
 * look strong merely because only good runs get that far.
 */
function computeImpacts(groups: readonly RunRecord[][]): ChoiceImpact[] {
  const samples = new Map<
    string,
    { kind: ChoiceKind; id: string; wins: number[]; waves: number[] }
  >();
  for (const runs of groups) {
    const baselines = new Map<number, { wins: number; waves: number }>();
    const baselineAt = (wave: number): { wins: number; waves: number } => {
      const known = baselines.get(wave);
      if (known) return known;
      const alive = runs.filter((r) => r.wave >= wave);
      const baseline = {
        wins: mean(alive.map((r) => Number(r.didWin))),
        waves: mean(alive.map((r) => r.wavesCleared)),
      };
      baselines.set(wave, baseline);
      return baseline;
    };
    for (const run of runs) {
      for (const { kind, id, wave } of run.acquired) {
        const key = `${kind}:${id}`;
        const sample = samples.get(key) ?? { kind, id, wins: [], waves: [] };
        const baseline = baselineAt(wave);
        sample.wins.push(Number(run.didWin) - baseline.wins);
        sample.waves.push(run.wavesCleared - baseline.waves);
        samples.set(key, sample);
      }
    }
  }
  return [...samples.values()]
    .map(({ kind, id, wins, waves }) => {
      return {
        kind,
        id,
        runs: waves.length,
        winDelta: mean(wins) * 100,
        waveDelta: mean(waves),
        waveError: standardError(waves),
      };
    })
    .sort((a, b) => b.waveDelta - a.waveDelta);
}

export function summarizeRuns(runs: readonly RunRecord[]): BalanceSummary {
  const groups = groupRuns(runs, (r) => `${r.difficulty}:${r.bot}`);
  // The passive bot loses whatever it owns, so it says nothing about choices.
  const players = groups.filter(([first]) => first.bot !== 'passive');
  return {
    groups: groups.map(summarizeGroup),
    tags: summarizeTags(runs),
    impacts: computeImpacts(players),
  };
}
