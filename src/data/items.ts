import { describeEffects, describeStats } from '../engine/effectText';
import {
  ap,
  charge,
  empower,
  empowered,
  neighbours,
  nextTo,
  on,
  others,
  rule,
  self,
  status,
  targetHas,
} from '../engine/effectTypes';
import { ArtifactSpec, HeldItemSpec, PokemonRarity } from '../types';

export type CatalogHeldItemSpec = HeldItemSpec & {
  rarity: PokemonRarity;
  spriteSlug: string;
};

type ItemData = Omit<CatalogHeldItemSpec, 'id' | 'desc'> & {
  /** Text for `special`, which `combat.ts` and the simulation implement. */
  specialDesc?: string;
};

const HELD_ITEM_DATA: Record<string, ItemData> = {
  // Common
  muscle_band: {
    name: 'Muscle Band',
    rarity: 'Common',
    spriteSlug: 'muscle-band',
    cost: 45,
    effects: [
      {
        mod: 'damage',
        pct: 0.07,
        count: { per: 'enemiesWithin', radius: 1 },
        max: 0.28,
      },
    ],
  },
  wise_glasses: {
    name: 'Wise Glasses',
    tags: ['battery'],
    rarity: 'Common',
    spriteSlug: 'wise-glasses',
    cost: 45,
    ultChargeMult: 1.15,
    effects: [on('ultCast', [charge(15)])],
  },
  iron_plate_vest: {
    name: 'Metal Coat',
    tags: ['fortress'],
    rarity: 'Common',
    spriteSlug: 'metal-coat',
    cost: 45,
    defBonus: 4,
    effects: [
      {
        mod: 'stat',
        stat: 'def',
        flat: 4,
        count: { per: 'adjacentWalls' },
        max: 12,
      },
    ],
  },
  oran_charm: {
    name: 'Oran Berry',
    rarity: 'Common',
    spriteSlug: 'oran-berry',
    cost: 40,
    hpMult: 1.12,
    special: 'oran_emergency_heal',
    specialDesc:
      'Heals 20% max HP the first time it drops below 35% HP each wave.',
  },
  quick_claw: {
    name: 'Quick Claw',
    tags: ['blink'],
    rarity: 'Common',
    spriteSlug: 'quick-claw',
    cost: 50,
    attackIntervalMult: 0.9,
    special: 'first_strike_haste',
    specialDesc: 'Attacks at once when a wave starts.',
    effects: [on('moved', [{ do: 'readyAttack' }])],
  },

  // Uncommon
  bloodthirsty_edge: {
    name: 'Bloodthirsty Edge',
    tags: ['toxic'],
    rarity: 'Uncommon',
    spriteSlug: 'razor-fang',
    cost: 80,
    atkMult: 1.15,
    special: 'bloodthirsty',
    specialDesc: '+25% damage to enemies below 50% HP.',
    effects: [on('kill', [status('poison', 2, others(1))])],
  },
  storm_conductor: {
    name: 'Storm Conductor',
    tags: ['storm'],
    rarity: 'Uncommon',
    spriteSlug: 'magnet',
    cost: 90,
    attackIntervalMult: 0.91,
    special: 'storm_conductor',
    specialDesc: 'Each attack arcs to 1 more enemy for 25% damage.',
    effects: [rule('conductRadius', 1)],
  },
  guardian_charm: {
    name: 'Guardian Charm',
    tags: ['fortress'],
    rarity: 'Uncommon',
    spriteSlug: 'focus-band',
    cost: 75,
    hpMult: 1.18,
    defBonus: 6,
    special: 'guardian_charm',
    specialDesc: 'Takes 18% less damage next to a structure.',
  },
  expert_belt: {
    name: 'Expert Belt',
    rarity: 'Uncommon',
    spriteSlug: 'expert-belt',
    cost: 80,
    atkMult: 1.12,
    special: 'expert_belt',
    specialDesc: '+20% damage on super effective hits and against bosses.',
  },
  rocky_helmet: {
    name: 'Rocky Helmet',
    tags: ['fortress'],
    rarity: 'Uncommon',
    spriteSlug: 'rocky-helmet',
    cost: 80,
    defBonus: 8,
    hpMult: 1.1,
    special: 'rocky_helmet_thorns',
    specialDesc: 'Reflects 25% of the damage it takes.',
  },
  shell_bell: {
    name: 'Shell Bell',
    rarity: 'Uncommon',
    spriteSlug: 'shell-bell',
    cost: 80,
    hpMult: 1.1,
    attackIntervalMult: 0.93,
    special: 'shell_bell_lifesteal',
    specialDesc: 'Heals for 12% of its attack damage.',
  },

  // Rare
  choice_band: {
    name: 'Choice Band',
    rarity: 'Rare',
    spriteSlug: 'choice-band',
    cost: 140,
    attackIntervalMult: 1.1,
    effects: [
      { mod: 'damage', pct: 0.45, when: [{ if: 'stationary', ms: 4000 }] },
    ],
  },
  choice_scarf: {
    name: 'Choice Scarf',
    tags: ['blink'],
    rarity: 'Rare',
    spriteSlug: 'choice-scarf',
    cost: 140,
    atkMult: 0.9,
    effects: [
      on('moved', [
        { do: 'buff', stat: 'speed', pct: 0.6, ms: 5000, to: self },
      ]),
    ],
  },
  zoom_lens: {
    name: 'Zoom Lens',
    rarity: 'Rare',
    spriteSlug: 'zoom-lens',
    cost: 150,
    rangeBonus: 1,
    effects: [
      {
        mod: 'damage',
        pct: 0.04,
        count: { per: 'targetDistance' },
        max: 0.2,
      },
    ],
  },
  scope_lens: {
    name: 'Scope Lens',
    rarity: 'Rare',
    spriteSlug: 'scope-lens',
    cost: 130,
    atkMult: 1.12,
    special: 'scope_lens_crit',
    specialDesc: 'Every 4th attack crits for 165% damage.',
  },
  eviolite: {
    name: 'Eviolite',
    rarity: 'Rare',
    spriteSlug: 'eviolite',
    cost: 110,
    hpMult: 1.15,
    defBonus: 8,
    special: 'eviolite_unevolved',
    specialDesc: 'Doubled if the holder can still evolve.',
  },
  leftovers: {
    name: 'Leftovers',
    rarity: 'Rare',
    spriteSlug: 'leftovers',
    cost: 155,
    hpMult: 1.25,
    special: 'leftovers_regen',
    specialDesc: 'Heals 2% max HP every 4s and 15% when a wave is cleared.',
  },

  // Epic
  life_orb: {
    name: 'Life Orb',
    rarity: 'Epic',
    spriteSlug: 'life-orb',
    cost: 260,
    atkMult: 1.32,
    attackIntervalMult: 0.91,
    special: 'life_orb_recoil',
    specialDesc: 'Each attack costs 4% max HP.',
  },
  kings_rock: {
    name: "King's Rock",
    tags: ['battery'],
    rarity: 'Epic',
    spriteSlug: 'kings-rock',
    cost: 220,
    atkMult: 1.15,
    ultChargeMult: 1.25,
    special: 'kings_rock_flinch',
    specialDesc: 'Every 3rd attack slows the target by 40% for 1.5s.',
  },
  weakness_policy: {
    name: 'Weakness Policy',
    rarity: 'Epic',
    spriteSlug: 'weakness-policy',
    cost: 245,
    atkMult: 1.2,
    hpMult: 1.18,
    special: 'weakness_policy_surge',
    specialDesc:
      '+25% damage on super effective hits. +20% ATK for 4s after being hit.',
  },
  focus_sash: {
    name: 'Focus Sash',
    rarity: 'Epic',
    spriteSlug: 'focus-sash',
    cost: 235,
    hpMult: 1.2,
    defBonus: 10,
    special: 'focus_sash_endure',
    specialDesc: 'Survives a fatal hit with 1 HP once per wave.',
  },

  // Legendary
  sacred_crown: {
    name: 'Adamant Orb',
    rarity: 'Legendary',
    spriteSlug: 'adamant-orb',
    cost: 360,
    atkMult: 1.35,
    attackIntervalMult: 0.83,
    special: 'adamant_boss_slayer',
    specialDesc: '+25% damage to bosses and enemies with a status.',
  },
  lustrous_aegis: {
    name: 'Lustrous Orb',
    tags: ['fortress'],
    rarity: 'Legendary',
    spriteSlug: 'lustrous-orb',
    cost: 360,
    hpMult: 1.4,
    defBonus: 16,
    special: 'lustrous_bastion',
    specialDesc:
      'Reflects 25% of the damage it takes. Structures next to it take 20% less damage.',
  },
  griseous_core: {
    name: 'Griseous Core',
    tags: ['storm'],
    rarity: 'Legendary',
    spriteSlug: 'griseous-orb',
    cost: 400,
    atkMult: 1.3,
    attackIntervalMult: 0.8,
    special: 'griseous_chain_burn',
    specialDesc:
      'Each attack arcs to 2 more enemies for 35% damage and burns the target.',
  },
};

function buildHeldItem(id: string, data: ItemData): CatalogHeldItemSpec {
  const { specialDesc, ...spec } = data;
  return {
    id,
    ...spec,
    desc: [
      describeStats(spec),
      specialDesc,
      describeEffects(spec.effects ?? []),
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * Held item catalog (24 items across Common -> Legendary).
 * `spriteSlug` is the file name in `public/assets/items/`.
 */
export const HELD_ITEM_CATALOG: Record<string, CatalogHeldItemSpec> =
  Object.fromEntries(
    Object.entries(HELD_ITEM_DATA).map(([id, data]) => [
      id,
      buildHeldItem(id, data),
    ]),
  );

type RelicData = Omit<ArtifactSpec, 'id' | 'desc'> & {
  /** Text for behaviour keyed on the relic's id in `rules.ts` or `combat.ts`. */
  ruleDesc?: string;
};

const RELIC_DATA: Record<string, RelicData> = {
  // Storm
  damp_rock: {
    tags: ['storm'],
    name: 'Damp Rock',
    rarity: 'Common',
    spriteSlug: 'damp-rock',
    effects: [
      on('kill', [status('soaked', 1, others(2))], {
        when: [targetHas('soaked')],
      }),
      rule('soakDurationPct', 0.4),
    ],
  },
  cell_battery: {
    tags: ['storm', 'battery'],
    name: 'Cell Battery',
    rarity: 'Uncommon',
    spriteSlug: 'cell-battery',
    effects: [on('reaction', [charge(5)], { reaction: 'conduct' })],
  },
  thunder_stone: {
    tags: ['storm'],
    name: 'Thunder Stone',
    rarity: 'Rare',
    spriteSlug: 'thunder-stone',
    effects: [rule('conductShock', 1), rule('conductRadius', 1)],
  },
  loaded_dice: {
    tags: ['storm'],
    name: 'Loaded Dice',
    rarity: 'Epic',
    spriteSlug: 'loaded-dice',
    effects: [rule('chainPct', 0.3)],
  },

  // Toxic
  black_sludge: {
    tags: ['toxic'],
    name: 'Black Sludge',
    rarity: 'Uncommon',
    spriteSlug: 'black-sludge',
    effects: [
      on('kill', [{ do: 'spread', status: 'poison', share: 0.5, radius: 2 }], {
        when: [targetHas('poison')],
      }),
    ],
  },
  smoke_ball: {
    tags: ['toxic', 'fortress'],
    name: 'Smoke Ball',
    rarity: 'Uncommon',
    spriteSlug: 'smoke-ball',
    effects: [rule('poisonIdleMs', 600)],
  },
  toxic_orb: {
    tags: ['toxic'],
    name: 'Toxic Orb',
    rarity: 'Rare',
    spriteSlug: 'toxic-orb',
    effects: [rule('poisonMaxStacks', 4)],
  },
  flame_orb: {
    tags: ['toxic'],
    name: 'Flame Orb',
    rarity: 'Rare',
    spriteSlug: 'flame-orb',
    effects: [rule('combustKeep', 0.5), rule('combustPct', 0.3)],
  },

  // Fortress
  fortification_core: {
    tags: ['fortress'],
    name: 'Fortification Core',
    rarity: 'Uncommon',
    spriteSlug: 'hard-stone',
    ruleDesc: 'Structures have +40% max HP.',
    effects: [
      rule('structureShare', 0.5),
      { mod: 'stat', stat: 'atk', pct: 0.12, when: [nextTo('wall')] },
    ],
  },
  sticky_barb: {
    tags: ['fortress'],
    name: 'Sticky Barb',
    rarity: 'Common',
    spriteSlug: 'sticky-barb',
    effects: [{ mod: 'thorns', pct: 0.35 }],
  },
  never_melt_ice: {
    tags: ['fortress'],
    name: 'Never-Melt Ice',
    rarity: 'Rare',
    spriteSlug: 'never-melt-ice',
    effects: [on('structureHit', [status('chill', 1)])],
  },
  iron_ball: {
    tags: ['fortress'],
    name: 'Iron Ball',
    rarity: 'Epic',
    spriteSlug: 'iron-ball',
    effects: [
      on('structureBroken', [
        {
          do: 'damage',
          amount: { structureHp: 1 },
          to: { pick: 'around', radius: 1 },
        },
      ]),
    ],
  },

  // Blink
  float_stone: {
    tags: ['blink'],
    name: 'Float Stone',
    rarity: 'Common',
    spriteSlug: 'float-stone',
    effects: [on('moved', [empower(2, 0.4)])],
  },
  temporal_gear: {
    tags: ['blink'],
    name: 'Temporal Gear',
    rarity: 'Rare',
    spriteSlug: 'timer-ball',
    ruleDesc: 'Every 4 kills give 1 AP instead of every 6.',
  },
  shed_shell: {
    tags: ['blink'],
    name: 'Shed Shell',
    rarity: 'Rare',
    spriteSlug: 'shed-shell',
    effects: [on('moved', [ap(1)], { perWave: 1 })],
  },
  power_herb: {
    tags: ['blink'],
    name: 'Power Herb',
    rarity: 'Epic',
    spriteSlug: 'power-herb',
    effects: [on('kill', [ap(1)], { when: [empowered], perWave: 1 })],
  },

  // Battery
  soothe_bell: {
    tags: ['battery'],
    name: 'Soothe Bell',
    rarity: 'Common',
    spriteSlug: 'soothe-bell',
    targetClass: 'Support',
    ruleDesc: 'Ults of Supports heal 15% more.',
    effects: [on('ultCast', [charge(10, neighbours(2))])],
  },
  white_herb: {
    tags: ['battery'],
    name: 'White Herb',
    rarity: 'Uncommon',
    spriteSlug: 'white-herb',
    effects: [on('ultCast', [charge(15)])],
  },
  exp_share: {
    tags: ['battery'],
    name: 'Exp. Share',
    rarity: 'Rare',
    spriteSlug: 'exp-share',
    ruleDesc: '+20% Ult charge rate.',
    effects: [rule('overflowPct', 0.5)],
  },
  metronome: {
    tags: ['battery'],
    name: 'Metronome',
    rarity: 'Legendary',
    spriteSlug: 'metronome',
    effects: [
      on('ultCast', [{ do: 'freeUlt', power: 0.6, radius: 4 }], {
        everyN: 3,
        teamCount: true,
      }),
    ],
  },

  // Any build
  big_root: {
    name: 'Big Root',
    rarity: 'Common',
    spriteSlug: 'big-root',
    effects: [on('kill', [{ do: 'heal', maxHp: 0.08, to: self }])],
  },
  mental_herb: {
    name: 'Mental Herb',
    rarity: 'Uncommon',
    spriteSlug: 'mental-herb',
    effects: [rule('statusDurationPct', 0.3)],
  },
  sacred_ash: {
    name: 'Sacred Ash',
    rarity: 'Legendary',
    spriteSlug: 'sacred-ash',
    ruleDesc: 'Fainted Pokémon revive with 50% HP when a wave is cleared.',
  },

  // Economy
  commanders_insignia: {
    name: "Commander's Insignia",
    rarity: 'Uncommon',
    spriteSlug: 'amulet-coin',
    ruleDesc: '+35% gold from kills.',
  },
  lucky_egg: {
    name: 'Lucky Egg',
    rarity: 'Uncommon',
    spriteSlug: 'lucky-egg',
    effects: [
      on('reaction', [{ do: 'gold', amount: 2 }], {
        perWave: 20,
        teamCount: true,
      }),
    ],
  },
  amulet_coin_relic: {
    name: 'Golden Nugget',
    rarity: 'Epic',
    spriteSlug: 'big-nugget',
    ruleDesc:
      '+₽50 when a wave is cleared. Structures sell for 85% of their cost instead of 70%.',
  },
  shiny_charm: {
    name: 'Shiny Charm',
    rarity: 'Epic',
    spriteSlug: 'shiny-charm',
    ruleDesc: 'Adds a 4th reward card after each wave.',
  },
};

function buildRelic(id: string, data: RelicData): ArtifactSpec {
  const { ruleDesc, ...spec } = data;
  return {
    id,
    ...spec,
    desc: [
      ruleDesc,
      describeEffects(spec.effects ?? [], {
        relic: true,
        ownerClass: spec.targetClass,
      }),
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * Relic catalog (27 team-wide relics). Every build tag has at least three.
 * `spriteSlug` is the file name in `public/assets/items/`.
 */
export const ARTIFACT_CATALOG: Record<string, ArtifactSpec> =
  Object.fromEntries(
    Object.entries(RELIC_DATA).map(([id, data]) => [id, buildRelic(id, data)]),
  );
