import {
  describeEffects,
  describeStats,
  pluralizeClass,
} from '../engine/effectText';
import {
  ap,
  around,
  chainTo,
  charge,
  empower,
  neighbours,
  on,
  others,
  rule,
  self,
  status,
  target,
} from '../engine/effectTypes';
import { MinorUpgradeSpec, PokemonClass, PokemonSubclass } from '../types';

export interface ClassDefinition {
  id: PokemonClass;
  name: string;
  purpose: string;
  subclasses: [PokemonSubclass, PokemonSubclass, PokemonSubclass];
}

export interface SubclassDefinition {
  id: PokemonSubclass;
  parentClass: PokemonClass;
  desc: string;
}

export const CLASS_DEFINITIONS: Record<PokemonClass, ClassDefinition> = {
  Defender: {
    id: 'Defender',
    name: 'Defender',
    purpose: 'Frontline tanking, blocking, and wall/core protection.',
    subclasses: ['Bastion', 'Wallguard', 'Juggernaut'],
  },
  Brawler: {
    id: 'Brawler',
    name: 'Brawler',
    purpose: 'Close-range melee dueling and frontline damage.',
    subclasses: ['Duelist', 'Cleave', 'Interceptor'],
  },
  Marksman: {
    id: 'Marksman',
    name: 'Marksman',
    purpose: 'Long-range attacks and priority targeting.',
    subclasses: ['Sniper', 'Rapid-Fire', 'Artillery'],
  },
  Blaster: {
    id: 'Blaster',
    name: 'Blaster',
    purpose: 'Elemental AoE damage and crowd clearing.',
    subclasses: ['Elemental AoE', 'Chain', 'Status'],
  },
  Support: {
    id: 'Support',
    name: 'Support',
    purpose: 'Healing, buffs, shields, and AP/cooldown aid.',
    subclasses: ['Healer', 'Buffer', 'Tactician'],
  },
  Specialist: {
    id: 'Specialist',
    name: 'Specialist',
    purpose: 'Entry hazards, terrain control, mobility, and debuffs.',
    subclasses: ['Hazard Setter', 'Displacer', 'Ambusher'],
  },
};

export const SUBCLASS_DEFINITIONS: Record<PokemonSubclass, SubclassDefinition> =
  {
    Bastion: {
      id: 'Bastion',
      parentClass: 'Defender',
      desc: 'High HP and armor anchor built to hold chokepoints.',
    },
    Wallguard: {
      id: 'Wallguard',
      parentClass: 'Defender',
      desc: 'Fortifies and shields adjacent walls and structures.',
    },
    Juggernaut: {
      id: 'Juggernaut',
      parentClass: 'Defender',
      desc: 'Punishes attackers with counterattacks and self-sustain.',
    },
    Duelist: {
      id: 'Duelist',
      parentClass: 'Brawler',
      desc: 'High single-target melee DPS against priority threats.',
    },
    Cleave: {
      id: 'Cleave',
      parentClass: 'Brawler',
      desc: 'Sweeping melee strikes that hit multiple adjacent foes.',
    },
    Interceptor: {
      id: 'Interceptor',
      parentClass: 'Brawler',
      desc: 'High-mobility melee fighter that chases down leaks.',
    },
    Sniper: {
      id: 'Sniper',
      parentClass: 'Marksman',
      desc: 'Extreme-range precision shots and anti-flyer focus.',
    },
    'Rapid-Fire': {
      id: 'Rapid-Fire',
      parentClass: 'Marksman',
      desc: 'Relentless high-attack-speed ranged barrages.',
    },
    Artillery: {
      id: 'Artillery',
      parentClass: 'Marksman',
      desc: 'Long-range splash projectiles for clustered waves.',
    },
    'Elemental AoE': {
      id: 'Elemental AoE',
      parentClass: 'Blaster',
      desc: 'Wide elemental bursts that clear dense enemy packs.',
    },
    Chain: {
      id: 'Chain',
      parentClass: 'Blaster',
      desc: 'Bouncing elemental arcs that hit multiple nearby targets.',
    },
    Status: {
      id: 'Status',
      parentClass: 'Blaster',
      desc: 'Applies group Burn, Paralyze, Freeze, or Poison.',
    },
    Healer: {
      id: 'Healer',
      parentClass: 'Support',
      desc: 'Restores allied Pokémon HP and clears debuffs.',
    },
    Buffer: {
      id: 'Buffer',
      parentClass: 'Support',
      desc: 'Projects attack, speed, and defensive auras to allies.',
    },
    Tactician: {
      id: 'Tactician',
      parentClass: 'Support',
      desc: 'Accelerates AP recovery and ultimate charge rates.',
    },
    'Hazard Setter': {
      id: 'Hazard Setter',
      parentClass: 'Specialist',
      desc: 'Deploys Spikes, Toxic Spikes, Sticky Web, or Stealth Rock.',
    },
    Displacer: {
      id: 'Displacer',
      parentClass: 'Specialist',
      desc: 'Controls enemy advance with knockback, pulls, and slows.',
    },
    Ambusher: {
      id: 'Ambusher',
      parentClass: 'Specialist',
      desc: 'Cheap repositioning, stealth, or teleportation across lanes.',
    },
  };

type UpgradeData = Omit<MinorUpgradeSpec, 'desc'>;

/**
 * Class upgrades: three per class, each one a rule for every Pokémon of that
 * class. Dual-class Pokémon draw from both pools.
 */
const UPGRADE_DATA: UpgradeData[] = [
  // Defender
  {
    id: 'defender_iron_plate',
    tags: ['fortress'],
    title: 'Iron Plating',
    targetClass: 'Defender',
    defBonus: 5,
    effects: [
      on('damaged', [{ do: 'damage', amount: { damage: 0.5 }, to: target }], {
        when: [{ if: 'byMelee' }],
      }),
    ],
  },
  {
    id: 'defender_wallguard_mortar',
    tags: ['fortress'],
    title: 'Reinforced Mortar',
    targetClass: 'Defender',
    effects: [{ mod: 'guard', covers: 'structures', pct: 0.3, radius: 1 }],
  },
  {
    id: 'defender_hold_the_line',
    tags: ['battery'],
    title: 'Hold the Line',
    targetClass: 'Defender',
    effects: [
      on('damaged', [charge(4)], { when: [{ if: 'stationary', ms: 3000 }] }),
    ],
  },

  // Brawler
  {
    id: 'brawler_combat_tempo',
    tags: ['blink'],
    title: 'Combat Tempo',
    targetClass: 'Brawler',
    effects: [on('moved', [empower(2, 0.5)])],
  },
  {
    id: 'brawler_cleave_reach',
    title: 'Sweeping Arc',
    targetClass: 'Brawler',
    effects: [
      on('hit', [{ do: 'damage', amount: { damage: 0.6 }, to: others(1) }], {
        everyN: 3,
      }),
    ],
  },
  {
    id: 'brawler_finisher',
    tags: ['blink'],
    title: 'Finisher',
    targetClass: 'Brawler',
    effects: [
      on('kill', [{ do: 'heal', maxHp: 0.06, to: self }, empower(1, 0.4)]),
    ],
  },

  // Marksman
  {
    id: 'marksman_eagle_eye',
    title: 'Eagle Eye',
    targetClass: 'Marksman',
    rangeBonus: 1,
    effects: [
      { mod: 'damage', pct: 0.1, when: [{ if: 'targetFarther', tiles: 4 }] },
    ],
  },
  {
    id: 'marksman_rapid_volley',
    title: 'Rapid Volley',
    targetClass: 'Marksman',
    effects: [
      on(
        'hit',
        [{ do: 'damage', amount: { damage: 0.7 }, to: chainTo(2, 3) }],
        {
          everyN: 4,
        },
      ),
    ],
  },
  {
    id: 'marksman_rain_marker',
    tags: ['storm'],
    title: 'Rain Marker',
    targetClass: 'Marksman',
    effects: [on('hit', [status('soaked', 1, around(1))], { everyN: 4 })],
  },

  // Blaster
  {
    id: 'blaster_volatile_spark',
    tags: ['battery'],
    title: 'Volatile Spark',
    targetClass: 'Blaster',
    effects: [on('kill', [charge(10)], { when: [{ if: 'byUlt' }] })],
  },
  {
    id: 'blaster_status_potency',
    tags: ['toxic'],
    title: 'Lingering Affliction',
    targetClass: 'Blaster',
    effects: [
      rule('statusDurationPct', 0.3),
      rule('burnMaxStacks', 2),
      rule('poisonMaxStacks', 2),
    ],
  },
  {
    id: 'blaster_conductive_arc',
    tags: ['storm'],
    title: 'Conductive Arc',
    targetClass: 'Blaster',
    effects: [rule('conductRadius', 1), rule('conductPct', 0.15)],
  },

  // Support
  {
    id: 'support_field_presence',
    tags: ['fortress'],
    title: 'Field Presence',
    targetClass: 'Support',
    effects: [on('ultCast', [{ do: 'repair', maxHp: 0.2, radius: 3 }])],
  },
  {
    id: 'support_buffer_banner',
    title: 'Rallying Banner',
    targetClass: 'Support',
    effects: [
      on('ultCast', [
        {
          do: 'buff',
          stat: 'speed',
          pct: 0.25,
          ms: 5000,
          to: neighbours(2),
        },
      ]),
    ],
  },
  {
    id: 'support_tactician_mind',
    tags: ['battery'],
    title: 'Tactician Insight',
    targetClass: 'Support',
    effects: [on('ultCast', [charge(10)], { who: 'ally', within: 2 })],
  },

  // Specialist
  {
    id: 'specialist_nimble_step',
    tags: ['blink'],
    title: 'Nimble Step',
    targetClass: 'Specialist',
    effects: [
      on('moved', [ap(1)], { perWave: 1 }),
      on('moved', [
        { do: 'buff', stat: 'speed', pct: 0.3, ms: 4000, to: self },
      ]),
    ],
  },
  {
    id: 'specialist_trapper_craft',
    tags: ['toxic'],
    title: "Trapper's Craft",
    targetClass: 'Specialist',
    effects: [
      on('hit', [{ do: 'hazard', kind: 'toxic_spikes', at: 'event' }], {
        everyN: 6,
      }),
    ],
  },
  {
    id: 'specialist_opportunist',
    title: 'Opportunist',
    targetClass: 'Specialist',
    effects: [
      {
        mod: 'damage',
        pct: 0.1,
        count: { per: 'targetStatuses' },
        max: 0.4,
      },
    ],
  },
];

export const CLASS_MINOR_UPGRADES: MinorUpgradeSpec[] = UPGRADE_DATA.map(
  (upgrade) => ({
    ...upgrade,
    desc: [
      upgrade.defBonus || upgrade.rangeBonus
        ? `${pluralizeClass(upgrade.targetClass)} get ${describeStats(upgrade)}`
        : '',
      describeEffects(upgrade.effects ?? [], {
        ownerClass: upgrade.targetClass,
      }),
    ]
      .filter(Boolean)
      .join(' '),
  }),
);

export const CLASS_MINOR_UPGRADE_MAP: Record<string, MinorUpgradeSpec> =
  Object.fromEntries(CLASS_MINOR_UPGRADES.map((u) => [u.id, u]));
