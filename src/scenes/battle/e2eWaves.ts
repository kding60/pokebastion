import type { WaveDefinition } from '../../data/waves';

/** Two tiny waves for `?e2eMap=1`, so browser tests can finish a run. */
export const E2E_FAST_WAVES: WaveDefinition[] = [
  {
    wave: 1,
    title: 'E2E Skirmish I',
    desc: 'Fast deterministic wave for E2E verification.',
    spawns: [{ speciesId: '0019', count: 2, side: 'west', intervalMs: 200 }],
  },
  {
    wave: 2,
    title: 'E2E Skirmish II',
    desc: 'Fast deterministic wave for E2E verification.',
    spawns: [{ speciesId: '0019', count: 2, side: 'east', intervalMs: 200 }],
  },
];
