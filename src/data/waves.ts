import type { RunDifficulty } from '../types';
import type { WaveDefinition, WaveSpawnGroup } from './pokemon';

export type { WaveDefinition, WaveSpawnGroup };

function group(
  speciesId: string,
  count: number,
  intervalMs: number,
  delayMs = 0,
): WaveSpawnGroup {
  return { speciesId, count, side: 'both', intervalMs, delayMs };
}

function boss(speciesId: string, delayMs: number): WaveSpawnGroup {
  return { ...group(speciesId, 1, 1500, delayMs), isBoss: true };
}

/**
 * The run: 15 waves in 3 acts of 5, each built around one idea. New threats
 * arrive as a lone warning before the wave that tests them (Magnemite in 3
 * before the flock in 6, Crobat in 12 before 14). `hpMult` keeps total wave HP
 * climbing; see the curve rule in `tests/waves.test.ts`.
 */
export const WAVE_DEFINITIONS: readonly WaveDefinition[] = [
  // Act 1: learn the board.
  {
    wave: 1,
    act: 1,
    hpMult: 0.92,
    title: 'Wave 1: First Footprints',
    desc: 'Quick Rattata outrun slow Caterpie. Cover both portals and see where they walk.',
    spawns: [group('0019', 6, 1300), group('0010', 5, 1500, 2500)],
  },
  {
    wave: 2,
    act: 1,
    hpMult: 1.31,
    title: 'Wave 2: Wall Breakers',
    desc: 'Geodude and Machop tear through structures. Keep walls inside your attack range.',
    spawns: [group('0074', 3, 3000), group('0066', 3, 2600, 1500)],
  },
  {
    wave: 3,
    act: 1,
    hpMult: 1.75,
    title: 'Wave 3: First Spark',
    desc: 'Poison packs hold the ground while one Magnemite shoots from 3 tiles away. More will follow.',
    spawns: [
      group('0043', 6, 1400),
      group('0023', 6, 1500, 1500),
      group('0081', 1, 1500, 8000),
    ],
  },
  {
    wave: 4,
    act: 1,
    hpMult: 1.93,
    title: 'Wave 4: Under the Wall',
    desc: 'Diglett and Sandshrew tunnel below barricades while Poliwag rush above them.',
    spawns: [
      group('0060', 6, 1300),
      group('0050', 6, 1700, 1500),
      group('0027', 3, 2800, 3000),
    ],
  },
  {
    wave: 5,
    act: 1,
    bossId: 'onix_tunneler',
    hpMult: 1.77,
    title: 'Wave 5: Onix, the Tunneler',
    desc: 'Onix undermines your walls, then rests exposed. Diglett and Geodude open the way.',
    spawns: [
      group('0050', 4, 2000),
      group('0074', 2, 3500, 1500),
      boss('0095', 5000),
    ],
  },

  // Act 2: answer specific threats.
  {
    wave: 6,
    act: 2,
    hpMult: 2.58,
    title: 'Wave 6: The Flock',
    desc: 'Everything flies. Walls do nothing, and three Magnemite pick off anyone standing still.',
    spawns: [
      group('0041', 6, 1300),
      group('0021', 6, 1400, 1200),
      group('0017', 3, 2600, 3000),
      group('0081', 3, 3000, 5000),
    ],
  },
  {
    wave: 7,
    act: 2,
    hpMult: 3.13,
    title: 'Wave 7: Heavy Shells',
    desc: 'Slow, tough and hard on walls. A long route buys the time to grind them down.',
    spawns: [
      group('0011', 5, 1600),
      group('0111', 2, 4500, 1500),
      group('0075', 2, 5000, 4000),
    ],
  },
  {
    wave: 8,
    act: 2,
    hpMult: 3.54,
    title: 'Wave 8: The Swarm',
    desc: 'Dozens of small bugs and Voltorb arrive packed together. Area damage and reactions shine.',
    spawns: [
      group('0013', 14, 650),
      group('0046', 8, 1100, 1500),
      group('0100', 5, 1500, 4500),
    ],
  },
  {
    wave: 9,
    act: 2,
    hpMult: 3.22,
    title: 'Wave 9: Lights in the Fog',
    desc: 'Gastly and Magnemite fire over a Cubone screen while Haunter dive in. Spend AP to stay out of reach.',
    spawns: [
      group('0104', 5, 1800),
      group('0092', 8, 1600, 1500),
      group('0093', 4, 2600, 4000),
      group('0081', 4, 2800, 6000),
    ],
  },
  {
    wave: 10,
    act: 2,
    bossId: 'gengar_curse',
    hpMult: 2.76,
    title: 'Wave 10: Gengar, the Curse',
    desc: 'Gengar curses your strongest Pokémon until it moves. Save AP for it.',
    spawns: [
      group('0024', 2, 4000),
      group('0042', 3, 2800, 1500),
      group('0092', 4, 2400, 3000),
      boss('0094', 6000),
    ],
  },

  // Act 3: test the finished build.
  {
    wave: 11,
    act: 3,
    hpMult: 3.45,
    title: 'Wave 11: Wildfire Dash',
    desc: 'Fire runners sprint for the Core. Slow them or stop them early; Water attacks hit hardest.',
    spawns: [
      group('0077', 8, 1200),
      group('0058', 6, 1500, 1500),
      group('0078', 3, 2800, 4000),
      group('0126', 1, 1500, 7000),
    ],
  },
  {
    wave: 12,
    act: 3,
    hpMult: 3.08,
    title: 'Wave 12: Flood and Tunnel',
    desc: 'Water runners above, Dugtrio below, and one Crobat that ignores your team and dives at the Core.',
    spawns: [
      group('0061', 5, 1700),
      group('0051', 5, 2000, 1500),
      group('0028', 2, 4500, 3500),
      group('0055', 2, 4500, 5000),
      group('0169', 1, 1500, 9000),
    ],
  },
  {
    wave: 13,
    act: 3,
    hpMult: 2.71,
    title: 'Wave 13: Iron Column',
    desc: 'Rhydon, Graveler and Machoke break the front while Magneton shell it from 4 tiles.',
    spawns: [
      group('0067', 4, 2400),
      group('0075', 3, 3500, 1500),
      group('0082', 3, 3000, 4000),
      group('0112', 1, 1500, 6000),
    ],
  },
  {
    wave: 14,
    act: 3,
    hpMult: 2.67,
    title: 'Wave 14: Everything at Once',
    desc: 'Runners, tunnelers, casters and Crobat divers in one push. No single answer covers it.',
    spawns: [
      group('0020', 6, 1500),
      group('0064', 4, 2400, 1500),
      group('0051', 3, 3000, 2500),
      group('0093', 3, 3000, 4000),
      group('0059', 2, 5000, 5000),
      group('0169', 2, 4500, 7000),
    ],
  },
  {
    wave: 15,
    act: 3,
    bossId: 'mewtwo_barrier',
    hpMult: 2.44,
    title: 'Wave 15: Mewtwo, the Final Trial',
    desc: 'Break the barrier with reactions, and keep someone back for when Mewtwo changes sides.',
    spawns: [
      group('0064', 4, 2600),
      group('0121', 2, 4500, 2000),
      group('0082', 2, 5000, 4000),
      group('0148', 1, 1500, 6000),
      boss('0150', 8000),
    ],
  },
];

export const RUN_WAVE_COUNT = WAVE_DEFINITIONS.length;

const WAVES_PER_ACT = 5;
const ACT_COUNT = Math.ceil(RUN_WAVE_COUNT / WAVES_PER_ACT);

/** 0 for waves 1-5, 1 for 6-10, 2 from there. */
export function getActIndex(wave: number): number {
  const act = Math.floor((Math.max(1, wave) - 1) / WAVES_PER_ACT);
  return Math.min(act, ACT_COUNT - 1);
}

/** Whether an act starts with this wave, not counting the first. */
export function isNewAct(wave: number): boolean {
  return wave > 1 && getActIndex(wave) !== getActIndex(wave - 1);
}

export interface RunDifficultySpec {
  id: RunDifficulty;
  name: string;
  badge: string;
  subtitle: string;
  maxWaves: number;
  coreMaxHp: number;
  startingGold: number;
  /** Scales kill bounties and wave-clear gold. */
  bountyMult: number;
  enemyHpMult: number;
  enemyAtkMult: number;
  enemySpeedMult: number;
}

/** Every difficulty plays the same 15 waves; only these numbers change. */
export const RUN_DIFFICULTIES: readonly RunDifficultySpec[] = [
  {
    id: 'easy',
    name: 'Easy',
    badge: 'Beginner Friendly',
    subtitle:
      'Softer enemies and a sturdy Core. Learn the waves and the bosses.',
    maxWaves: RUN_WAVE_COUNT,
    coreMaxHp: 1200,
    startingGold: 180,
    bountyMult: 1.05,
    enemyHpMult: 0.82,
    enemyAtkMult: 0.9,
    enemySpeedMult: 0.97,
  },
  {
    id: 'normal',
    name: 'Normal',
    badge: 'Standard',
    subtitle: 'The intended challenge. The starting roster can win it.',
    maxWaves: RUN_WAVE_COUNT,
    coreMaxHp: 1000,
    startingGold: 160,
    bountyMult: 1,
    enemyHpMult: 1,
    enemyAtkMult: 1,
    enemySpeedMult: 1,
  },
  {
    id: 'hard',
    name: 'Hard',
    badge: 'Challenging',
    subtitle:
      'Tougher enemies and tighter gold. Bring a build that works together.',
    maxWaves: RUN_WAVE_COUNT,
    coreMaxHp: 900,
    startingGold: 150,
    bountyMult: 0.95,
    enemyHpMult: 1.22,
    enemyAtkMult: 1.1,
    enemySpeedMult: 1.03,
  },
  {
    id: 'expert',
    name: 'Expert',
    badge: 'Impoppable',
    subtitle:
      'For a grown collection and a sharp build. Mistakes reach the Core.',
    maxWaves: RUN_WAVE_COUNT,
    coreMaxHp: 800,
    startingGold: 140,
    bountyMult: 0.9,
    enemyHpMult: 1.36,
    enemyAtkMult: 1.2,
    enemySpeedMult: 1.06,
  },
];

export const RUN_DIFFICULTY_BY_ID: Record<RunDifficulty, RunDifficultySpec> =
  Object.fromEntries(RUN_DIFFICULTIES.map((d) => [d.id, d])) as Record<
    RunDifficulty,
    RunDifficultySpec
  >;

/**
 * Waves for a run. There is one map and difficulties only change multipliers,
 * so every combination currently shares `WAVE_DEFINITIONS`.
 */
export const getWavesForRun: (
  mapId: string,
  difficulty: RunDifficulty,
) => WaveDefinition[] = () => [...WAVE_DEFINITIONS];
