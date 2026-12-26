import type { BossId, BossSpec } from '../types';

export const BOSS_SPECS: Record<BossId, BossSpec> = {
  onix_tunneler: {
    id: 'onix_tunneler',
    speciesId: '0095',
    name: 'Onix, the Tunneler',
    mechanicName: 'Undermine',
    mechanicDesc:
      'Burrows under your walls every few seconds, wrecks the structures where it surfaces, then rests exposed.',
    counterplay:
      'Hold damage for the rest after it surfaces. Spread walls out so one tunnel cannot wreck them all.',
  },
  gengar_curse: {
    id: 'gengar_curse',
    speciesId: '0094',
    name: 'Gengar, the Curse',
    mechanicName: 'Curse',
    mechanicDesc:
      'Curses your highest-damage Pokémon, which stops attacking until it is moved.',
    counterplay: 'Keep AP in reserve: moving the cursed Pokémon breaks it.',
  },
  mewtwo_barrier: {
    id: 'mewtwo_barrier',
    speciesId: '0150',
    name: 'Mewtwo, the Final Trial',
    mechanicName: 'Barrier',
    mechanicDesc:
      'Raises a barrier that absorbs most damage, and teleports to another portal at half HP.',
    counterplay:
      'Status reactions shatter the barrier. Keep someone free to cover the far side.',
  },
};
