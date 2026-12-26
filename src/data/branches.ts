import { describeEffects, describeStats } from '../engine/effectText';
import type { StaticStats } from '../engine/effectText';
import {
  actor,
  allies,
  ap,
  around,
  aroundSelf,
  chainTo,
  charge,
  empower,
  empowered,
  lowestHp,
  mostCharged,
  neighbours,
  nextTo,
  on,
  onCrit,
  others,
  push,
  rule,
  self,
  status,
  strike,
  strongest,
  target,
  targetHas,
} from '../engine/effectTypes';
import type { BuildEffect } from '../engine/effectTypes';
import type { BuildTag, PokemonBranch } from '../types';
import { getBaseFamilyId } from './evolutions';

/**
 * The three specialisations of every active line. A branch belongs to the
 * whole line, so a pick survives evolution. Damage scales with the owner's ATK,
 * which already grows with each stage.
 *
 * Every branch changes how the Pokémon is placed, paired or timed. The plain
 * stat fields only appear as a small extra or a drawback.
 */

export type Branches = [PokemonBranch, PokemonBranch, PokemonBranch];

type BranchStats = Pick<
  StaticStats,
  'atkMult' | 'hpMult' | 'defBonus' | 'rangeBonus' | 'attackIntervalMult'
>;

function branch(
  id: string,
  name: string,
  tags: readonly BuildTag[],
  effects: readonly BuildEffect[],
  stats: BranchStats = {},
): PokemonBranch {
  return {
    id,
    name,
    desc: [describeStats(stats), describeEffects(effects)]
      .filter(Boolean)
      .join(' '),
    tags,
    effects,
    ...stats,
  };
}

/** What a Fortress is for: Pokémon fight better from behind their own walls. */
const braced: BuildEffect = {
  mod: 'stat',
  stat: 'atk',
  pct: 0.2,
  count: { per: 'adjacentWalls' },
  max: 0.6,
};

const LINE_BRANCHES: Record<string, Branches> = {
  // Bulbasaur: gardener that feeds the team
  '0001': [
    branch(
      'bulbasaur_leech_seed',
      'Leech Seed',
      ['toxic'],
      [
        on('statusDamage', [{ do: 'heal', damage: 0.6, to: lowestHp(3) }], {
          status: 'poison',
        }),
        rule('poisonMaxStacks', 2),
      ],
    ),
    branch(
      'bulbasaur_briar_walls',
      'Briar Walls',
      ['fortress', 'toxic'],
      [
        braced,
        on('structureHit', [status('poison', 2)], { within: 2 }),
        { mod: 'thorns', pct: 0.25, radius: 2 },
      ],
    ),
    branch(
      'bulbasaur_solar_sharing',
      'Solar Sharing',
      ['battery'],
      [on('ultCast', [charge(20, neighbours(2))])],
    ),
  ],
  // Charmander: burn and burst
  '0004': [
    branch(
      'charmander_toxic_blaze',
      'Toxic Blaze',
      ['toxic'],
      [rule('combustKeep', 0.5), rule('combustRadius', 1)],
    ),
    branch(
      'charmander_flame_charge',
      'Flame Charge',
      ['blink'],
      [on('moved', [empower(4, 1), status('burn', 2, around(1))])],
    ),
    branch(
      'charmander_inferno_engine',
      'Inferno Engine',
      ['battery'],
      [
        on('kill', [charge(8)], {
          who: 'any',
          within: 4,
          when: [targetHas('burn')],
        }),
        on('ultCast', [
          { do: 'buff', stat: 'speed', pct: 0.4, ms: 4000, to: self },
        ]),
      ],
    ),
  ],
  // Squirtle: soaks lanes and covers walls
  '0007': [
    branch(
      'squirtle_shell_wall',
      'Shell Wall',
      ['fortress'],
      [
        braced,
        { mod: 'guard', covers: 'structures', pct: 0.4, radius: 1 },
        on('structureHit', [status('soaked'), strike(0.5)], {
          within: 2,
          cooldownMs: 500,
        }),
      ],
    ),
    branch(
      'squirtle_rain_dance',
      'Rain Dance',
      ['storm'],
      [on('interval', [status('soaked', 1, aroundSelf(4))], { everyMs: 6000 })],
    ),
    branch(
      'squirtle_rapid_spin',
      'Rapid Spin',
      ['blink', 'storm'],
      [
        on('moved', [
          status('soaked', 1, around(2)),
          push(1, around(2)),
          empower(3, 0.8),
        ]),
        on('hit', [{ do: 'stun', ms: 400, to: target }], { when: [empowered] }),
      ],
    ),
  ],
  // Caterpie: webs, cocoons, powders
  '0010': [
    branch(
      'caterpie_poison_powder',
      'Poison Powder',
      ['toxic'],
      [
        on('hit', [status('poison', 1, around(1))], {
          when: [{ if: 'targetSlowed' }],
        }),
      ],
    ),
    branch(
      'caterpie_silk_cocoon',
      'Silk Cocoon',
      ['fortress'],
      [
        braced,
        on('interval', [{ do: 'repair', maxHp: 0.08, radius: 2 }], {
          everyMs: 5000,
        }),
        on('structureHit', [{ do: 'slow', ms: 2000, to: target }], {
          within: 3,
        }),
        on(
          'interval',
          [{ do: 'hazard', kind: 'sticky_web', at: 'path', radius: 3 }],
          { everyMs: 8000 },
        ),
      ],
    ),
    branch(
      'caterpie_quiver_dance',
      'Quiver Dance',
      ['battery'],
      [
        on('ultCast', [
          { do: 'buff', stat: 'speed', pct: 0.3, ms: 5000, to: allies(2) },
        ]),
        on('ultCast', [charge(10)], { who: 'ally', within: 2 }),
      ],
    ),
  ],
  // Pidgey: wind that moves friends and foes
  '0016': [
    branch(
      'pidgey_tailwind',
      'Tailwind',
      ['blink'],
      [
        on(
          'moved',
          [
            { do: 'buff', stat: 'speed', pct: 0.6, ms: 6000, to: actor },
            { do: 'buff', stat: 'speed', pct: 0.6, ms: 6000, to: self },
          ],
          { who: 'ally' },
        ),
      ],
    ),
    branch(
      'pidgey_headwind',
      'Headwind',
      ['toxic'],
      [on('hit', [push(1), status('poison', 1)], { everyN: 4 })],
    ),
    branch(
      'pidgey_storm_front',
      'Storm Front',
      ['storm'],
      [
        rule('conductAny', 1),
        on('hit', [status('soaked', 1, around(1))], { everyN: 3 }),
      ],
    ),
  ],
  // Pikachu: electric carry
  '0025': [
    branch(
      'pikachu_storm_caller',
      'Storm Caller',
      ['storm'],
      [rule('conductRadius', 2), rule('conductShock', 1)],
    ),
    branch(
      'pikachu_live_wire',
      'Live Wire',
      ['battery'],
      [
        rule('overflowPct', 1),
        on('hit', [charge(4, neighbours(2))], { everyN: 3 }),
      ],
    ),
    branch(
      'pikachu_volt_switch',
      'Volt Switch',
      ['blink', 'storm'],
      [
        on('moved', [empower(4, 0.6)]),
        on(
          'hit',
          [{ do: 'damage', amount: { damage: 0.5 }, to: chainTo(2, 3) }],
          { when: [empowered] },
        ),
      ],
    ),
  ],
  // Sandshrew: spikes on everything
  '0027': [
    branch(
      'sandshrew_spiked_bulwark',
      'Spiked Bulwark',
      ['fortress'],
      [braced, { mod: 'thorns', pct: 0.6, radius: 2 }],
    ),
    branch(
      'sandshrew_dig',
      'Dig',
      ['blink'],
      [
        on('moved', [
          { do: 'stun', ms: 800, to: around(1) },
          { do: 'hazard', kind: 'spikes', at: 'origin' },
          empower(4, 0.8),
        ]),
      ],
    ),
    branch(
      'sandshrew_venom_claws',
      'Venom Claws',
      ['toxic'],
      [
        {
          mod: 'damage',
          pct: 0.08,
          count: { per: 'targetStacks', status: 'poison' },
        },
        on('hit', [{ do: 'hazard', kind: 'toxic_spikes', at: 'event' }], {
          everyN: 6,
        }),
      ],
    ),
  ],
  // Nidoran: poison bruiser
  '0032': [
    branch(
      'nidoran_poison_point',
      'Poison Point',
      ['toxic', 'fortress'],
      [
        on('damaged', [status('poison', 2)]),
        {
          mod: 'stat',
          stat: 'def',
          flat: 4,
          count: { per: 'enemiesWithin', radius: 1 },
          max: 16,
        },
      ],
    ),
    branch(
      'nidoran_venoshock',
      'Venoshock',
      ['toxic'],
      [
        on('hit', [{ do: 'detonate', tiles: 10 }], {
          when: [targetHas('poison', 5)],
        }),
      ],
    ),
    branch(
      'nidoran_horn_charge',
      'Horn Charge',
      ['blink'],
      [
        on('moved', [empower(2, 1.5)]),
        on('hit', [push(1)], { when: [empowered] }),
        on('kill', [ap(1)], { when: [empowered] }),
      ],
    ),
  ],
  // Clefairy: moonlight and mischief
  '0035': [
    branch(
      'clefairy_metronome',
      'Metronome',
      ['battery'],
      [on('ultCast', [{ do: 'freeUlt', power: 0.75, radius: 3 }])],
    ),
    branch(
      'clefairy_moonlit_walls',
      'Moonlit Walls',
      ['fortress'],
      [
        braced,
        on('ultCast', [
          { do: 'repair', maxHp: 0.25, radius: 3 },
          { do: 'shield', maxHp: 0.12, ms: 6000, to: allies(2) },
        ]),
        on('structureHit', [charge(5)], { within: 3, cooldownMs: 500 }),
      ],
    ),
    branch(
      'clefairy_moon_step',
      'Moon Step',
      ['blink'],
      [
        on('moved', [
          { do: 'heal', maxHp: 0.12, to: allies(2) },
          empower(4, 0.8, neighbours(2)),
        ]),
      ],
    ),
  ],
  // Vulpix: curses
  '0037': [
    branch(
      'vulpix_hex_flame',
      'Hex Flame',
      ['toxic'],
      [
        on('hit', [status('poison', 1)], { when: [targetHas('burn')] }),
        on('reaction', [status('burn', 1, others(1))], { reaction: 'combust' }),
      ],
    ),
    branch(
      'vulpix_mirage_steam',
      'Mirage Steam',
      ['storm'],
      [
        rule('steamKeepsSoaked', 1),
        on('reaction', [status('shock', 1, around(1))], { reaction: 'steam' }),
      ],
    ),
    branch(
      'vulpix_nine_tails',
      'Nine-Tail Ritual',
      ['battery'],
      [on('hit', [charge(1.5, self, 'burn')], { when: [targetHas('burn')] })],
    ),
  ],
  // Zubat: hit and run
  '0041': [
    branch(
      'zubat_plague_carrier',
      'Plague Carrier',
      ['toxic'],
      [
        on('kill', [{ do: 'spread', status: 'poison', share: 1, radius: 2 }], {
          when: [targetHas('poison')],
        }),
      ],
    ),
    branch(
      'zubat_acrobatics',
      'Acrobatics',
      ['blink'],
      [
        on('moved', [empower(4, 0.9)]),
        on('kill', [ap(1)], { cooldownMs: 6000 }),
      ],
    ),
    branch(
      'zubat_blood_pact',
      'Blood Pact',
      ['battery'],
      [on('hit', [charge(3, neighbours(2))], { when: [{ if: 'selfHpFull' }] })],
    ),
  ],
  // Oddish: garden
  '0043': [
    branch(
      'oddish_spore_field',
      'Spore Field',
      ['toxic'],
      [on('hit', [status('poison', 2, around(1))], { everyN: 3 })],
    ),
    branch(
      'oddish_moss_walls',
      'Moss Walls',
      ['fortress', 'toxic'],
      [
        braced,
        on('statusDamage', [{ do: 'repair', damage: 0.5, radius: 3 }], {
          status: 'poison',
        }),
      ],
    ),
    branch(
      'oddish_chlorophyll',
      'Chlorophyll',
      ['battery', 'toxic'],
      [
        on('statusDamage', [charge(2)], { status: 'poison', cooldownMs: 500 }),
        on('ultCast', [charge(10, neighbours(2))]),
      ],
    ),
  ],
  // Growlithe: guard dog
  '0058': [
    branch(
      'growlithe_extreme_speed',
      'Extreme Speed',
      ['blink'],
      [on('moved', [ap(1)], { perWave: 2 }), on('moved', [empower(4, 0.6)])],
    ),
    branch(
      'growlithe_guard_dog',
      'Guard Dog',
      ['fortress'],
      [
        braced,
        { mod: 'guard', covers: 'structures', pct: 0.25, radius: 2 },
        on('structureHit', [status('burn', 1), strike(0.5)], {
          within: 2,
          cooldownMs: 500,
        }),
      ],
    ),
    branch(
      'growlithe_flash_fire',
      'Flash Fire',
      ['toxic'],
      [
        rule('combustPct', 0.5),
        on('reaction', [{ do: 'heal', maxHp: 0.08, to: self }], {
          reaction: 'combust',
        }),
      ],
    ),
  ],
  // Poliwag: whirlpools and drums
  '0060': [
    branch(
      'poliwag_whirlpool',
      'Whirlpool',
      ['storm'],
      [
        on('hit', [status('soaked', 1, around(2)), push(-1, others(2))], {
          everyN: 4,
        }),
      ],
    ),
    branch(
      'poliwag_surf_rider',
      'Surf Rider',
      ['blink'],
      [
        on('moved', [empower(4, 0.7)]),
        on(
          'moved',
          [
            { do: 'buff', stat: 'speed', pct: 0.5, ms: 4000, to: self },
            { do: 'heal', maxHp: 0.1, to: self },
          ],
          { when: [nextTo('water')] },
        ),
      ],
    ),
    branch(
      'poliwag_belly_drum',
      'Belly Drum',
      ['battery'],
      [
        on('ultCast', [
          { do: 'buff', stat: 'speed', pct: 0.6, ms: 5000, to: self },
        ]),
        on('ultCast', [empower(3, 0.8)], { who: 'ally', within: 3 }),
      ],
    ),
  ],
  // Abra: teleporter
  '0063': [
    branch(
      'abra_phase_echo',
      'Phase Echo',
      ['blink'],
      [
        on('moved', [strike(3.2, around(1))]),
        on('moved', [ap(1)], { perWave: 1 }),
      ],
    ),
    branch(
      'abra_synchronize',
      'Synchronize',
      ['battery'],
      [on('ultCast', [charge(40, mostCharged(3))])],
    ),
    branch(
      'abra_barrier_mind',
      'Barrier Mind',
      ['fortress', 'battery'],
      [
        braced,
        on('structureHit', [charge(5)], { within: 3 }),
        { mod: 'guard', covers: 'structures', pct: 0.2, radius: 3 },
      ],
    ),
  ],
  // Machop: throws and shatters
  '0066': [
    branch(
      'machop_brick_breaker',
      'Brick Breaker',
      ['fortress'],
      [
        braced,
        on('hit', [status('chill', 1)], { when: [nextTo('wall')] }),
        on('reaction', [strike(1.5, others(1))], { reaction: 'shatter' }),
      ],
    ),
    branch(
      'machop_vital_throw',
      'Vital Throw',
      ['blink', 'toxic'],
      [
        on('moved', [empower(2, 1.5)]),
        on('hit', [push(3), status('poison', 3)], { when: [empowered] }),
      ],
    ),
    branch(
      'machop_guts',
      'Guts',
      ['battery'],
      [
        on('hit', [charge(8)], { when: [{ if: 'selfHpBelow', pct: 0.5 }] }),
        on('ultCast', [{ do: 'heal', maxHp: 0.2, to: self }]),
      ],
    ),
  ],
  // Geodude: rubble and momentum
  '0074': [
    branch(
      'geodude_rubble_mine',
      'Rubble Mine',
      ['fortress'],
      [
        braced,
        on('structureHit', [strike(0.8, around(1))], {
          within: 3,
          cooldownMs: 1000,
        }),
        on('structureBroken', [strike(2.5, around(1))], { within: 3 }),
      ],
    ),
    branch(
      'geodude_rollout',
      'Rollout',
      ['blink'],
      [
        on('moved', [
          {
            do: 'damage',
            amount: { atk: 2.6, atkPerTile: 0.5, perTileMax: 8 },
            to: around(1),
          },
        ]),
      ],
    ),
    branch(
      'geodude_magnitude',
      'Magnitude',
      ['battery', 'fortress'],
      [
        on('damaged', [charge(8)]),
        on('structureHit', [charge(4, allies(2))], {
          within: 2,
          cooldownMs: 1000,
        }),
      ],
    ),
  ],
  // Magnemite: field generator
  '0081': [
    branch(
      'magnemite_supercell',
      'Supercell',
      ['storm', 'battery'],
      [
        on('reaction', [charge(15)], {
          reaction: 'conduct',
          when: [{ if: 'targetsHit', min: 2 }],
        }),
        rule('conductPct', 0.15),
      ],
    ),
    branch(
      'magnemite_magnetic_walls',
      'Magnetic Walls',
      ['fortress', 'storm'],
      [
        braced,
        on('structureHit', [status('shock', 1), status('soaked', 1)], {
          within: 3,
        }),
      ],
    ),
    branch(
      'magnemite_power_grid',
      'Power Grid',
      ['battery'],
      [
        on('ultCast', [strike(2, strongest(5)), charge(5)], {
          who: 'ally',
          within: 3,
        }),
      ],
    ),
  ],
  // Gastly: stalker
  '0092': [
    branch(
      'gastly_shadow_sneak',
      'Shadow Sneak',
      ['blink'],
      [
        on('moved', [empower(4, 0.5)]),
        {
          mod: 'damage',
          pct: 0.25,
          count: { per: 'targetStatuses' },
          max: 1,
          when: [empowered],
        },
      ],
    ),
    branch(
      'gastly_toxic_haunt',
      'Toxic Haunt',
      ['toxic'],
      [
        rule('poisonMaxStacks', 4),
        on('hit', [{ do: 'slow', ms: 1500, to: target }, push(1)], {
          everyN: 5,
          when: [targetHas('poison', 4)],
        }),
      ],
    ),
    branch(
      'gastly_dream_eater',
      'Dream Eater',
      ['battery', 'toxic'],
      [on('kill', [charge(7)], { who: 'any', when: [targetHas('poison')] })],
    ),
  ],
  // Onix: living rampart
  '0095': [
    branch(
      'onix_living_wall',
      'Living Wall',
      ['fortress'],
      [
        braced,
        {
          mod: 'guard',
          covers: 'structures',
          pct: 0.5,
          radius: 2,
          redirect: true,
        },
        {
          mod: 'stat',
          stat: 'def',
          flat: 4,
          count: { per: 'adjacentWalls' },
          max: 20,
        },
      ],
    ),
    branch(
      'onix_tunneler',
      'Tunneler',
      ['blink'],
      [
        on('moved', [
          { do: 'hazard', kind: 'stealth_rock', at: 'origin' },
          strike(2.5, around(1)),
          push(1, around(1)),
        ]),
      ],
    ),
    branch(
      'onix_venom_shards',
      'Venom Shards',
      ['toxic'],
      [
        on(
          'interval',
          [{ do: 'hazard', kind: 'toxic_spikes', at: 'path', radius: 3 }],
          { everyMs: 6000 },
        ),
        {
          mod: 'damage',
          pct: 0.05,
          count: { per: 'targetStacks', status: 'poison' },
        },
      ],
    ),
  ],
  // Koffing: gas and explosions
  '0109': [
    branch(
      'koffing_smog',
      'Smog',
      ['toxic'],
      [on('interval', [status('poison', 1, aroundSelf(2))], { everyMs: 1500 })],
    ),
    branch(
      'koffing_demolition',
      'Demolition',
      ['fortress', 'toxic'],
      [
        braced,
        on(
          'structureBroken',
          [strike(1.5, around(1)), status('poison', 4, around(1))],
          {
            within: 3,
          },
        ),
        on('faint', [strike(4, around(2)), status('poison', 4, around(2))]),
      ],
    ),
    branch(
      'koffing_gas_boiler',
      'Gas Boiler',
      ['battery', 'toxic'],
      [
        on('reaction', [charge(15)], {
          who: 'any',
          within: 5,
          reaction: 'combust',
        }),
        on('hit', [status('poison', 1, others(1))], { everyN: 2 }),
      ],
    ),
  ],
  // Chansey: medic
  '0113': [
    branch(
      'chansey_egg_battery',
      'Egg Battery',
      ['battery'],
      [on('damaged', [charge(6, neighbours(2))])],
    ),
    branch(
      'chansey_field_hospital',
      'Field Hospital',
      ['fortress'],
      [
        braced,
        on('interval', [{ do: 'repair', maxHp: 0.03, radius: 2 }], {
          everyMs: 2000,
        }),
        { mod: 'guard', covers: 'allies', pct: 0.15, radius: 1 },
      ],
    ),
    branch(
      'chansey_house_call',
      'House Call',
      ['blink'],
      [
        on('moved', [{ do: 'heal', maxHp: 0.15, to: actor }], {
          who: 'ally',
          within: 3,
        }),
        on('moved', [{ do: 'shield', maxHp: 0.15, ms: 6000, to: allies(1) }]),
      ],
    ),
  ],
  // Staryu: tide
  '0120': [
    branch(
      'staryu_spring_tide',
      'Spring Tide',
      ['storm'],
      [
        on('hit', [status('soaked', 1, others(1))], {
          when: [targetHas('soaked')],
        }),
        rule('soakDurationPct', 0.4),
      ],
    ),
    branch(
      'staryu_rapid_spin',
      'Hydro Spin',
      ['blink'],
      [
        on('moved', [
          { do: 'buff', stat: 'speed', pct: 0.6, ms: 4000, to: self },
        ]),
        on('kill', [ap(1)], { when: [targetHas('soaked')], cooldownMs: 8000 }),
      ],
    ),
    branch(
      'staryu_cosmic_power',
      'Cosmic Power',
      ['battery', 'storm'],
      [on('hit', [charge(2, neighbours(2))], { when: [targetHas('soaked')] })],
    ),
  ],
  // Mr. Mime: stage magic
  '0122': [
    branch(
      'mr_mime_invisible_walls',
      'Invisible Walls',
      ['fortress'],
      [
        braced,
        { mod: 'guard', covers: 'structures', pct: 0.25, radius: 3 },
        on('structureBroken', [{ do: 'rebuild', hp: 0.6 }], {
          within: 3,
          cooldownMs: 8000,
        }),
      ],
    ),
    branch(
      'mr_mime_encore',
      'Encore',
      ['battery'],
      [on('ultCast', [charge(25, actor)], { who: 'ally', within: 2 })],
    ),
    branch(
      'mr_mime_stage_shift',
      'Stage Shift',
      ['blink'],
      [
        on(
          'moved',
          [
            empower(4, 0.6, actor),
            { do: 'shield', maxHp: 0.1, ms: 5000, to: actor },
          ],
          { who: 'ally' },
        ),
      ],
    ),
  ],
  // Scyther: blades
  '0123': [
    branch(
      'scyther_u_turn',
      'U-turn',
      ['blink'],
      [
        on('moved', [empower(3, 1.2), { do: 'readyAttack' }]),
        on('kill', [ap(1)], { when: [empowered] }),
      ],
    ),
    branch(
      'scyther_cross_poison',
      'Cross Poison',
      ['toxic'],
      [on('hit', [status('poison', 3)], { when: [onCrit] })],
    ),
    branch(
      'scyther_blade_sentinel',
      'Blade Sentinel',
      ['fortress'],
      [
        braced,
        on('hit', [{ do: 'damage', amount: { damage: 0.5 }, to: others(1) }], {
          when: [nextTo('wall')],
        }),
      ],
    ),
  ],
  // Lapras: ice sea
  '0131': [
    branch(
      'lapras_frozen_moat',
      'Frozen Moat',
      ['fortress'],
      [
        braced,
        on('structureHit', [status('chill', 1)], { within: 3 }),
        rule('freezeStacks', 4),
      ],
    ),
    branch(
      'lapras_song_of_tides',
      'Song of Tides',
      ['battery'],
      [
        on('reaction', [charge(10, neighbours(3))], { reaction: 'freeze' }),
        on('ultCast', [charge(10, neighbours(3))]),
      ],
    ),
    branch(
      'lapras_ocean_current',
      'Ocean Current',
      ['storm'],
      [
        on('hit', [status('soaked', 1, around(1))]),
        on('kill', [status('soaked', 1, others(2))]),
      ],
    ),
  ],
  // Eevee: see EEVEE_FORM_BRANCHES for the evolutions
  '0133': eeveeBranches(
    [
      on('hit', [status('soaked', 1)]),
      on('hit', [status('shock', 1)], { everyN: 4 }),
    ],
    [],
    [],
  ),
  // Snorlax: immovable
  '0143': [
    branch(
      'snorlax_bodyguard',
      'Bodyguard',
      ['fortress'],
      [
        braced,
        { mod: 'guard', covers: 'allies', pct: 0.4, radius: 2, redirect: true },
        {
          mod: 'guard',
          covers: 'structures',
          pct: 0.3,
          radius: 1,
          redirect: true,
        },
      ],
    ),
    branch(
      'snorlax_sleep_talk',
      'Sleep Talk',
      ['battery'],
      [
        on('interval', [charge(3), { do: 'heal', maxHp: 0.01, to: self }], {
          everyMs: 1000,
          when: [{ if: 'stationary', ms: 5000 }],
        }),
        rule('overflowPct', 1),
      ],
    ),
    branch(
      'snorlax_heavy_landing',
      'Heavy Landing',
      ['blink'],
      [
        on('moved', [
          strike(3, around(1)),
          { do: 'stun', ms: 1000, to: around(1) },
        ]),
      ],
    ),
  ],
  // Dratini: dances and storms
  '0147': [
    branch(
      'dratini_dragon_dance',
      'Dragon Dance',
      ['blink'],
      [
        on('moved', [
          { do: 'buff', stat: 'speed', pct: 0.25, maxStacks: 4, to: self },
          { do: 'buff', stat: 'atk', pct: 0.25, maxStacks: 4, to: self },
        ]),
      ],
    ),
    branch(
      'dratini_thunder_twister',
      'Thunder Twister',
      ['storm'],
      [rule('conductAny', 1), on('ultCast', [status('soaked', 1, around(3))])],
    ),
    branch(
      'dratini_outrage',
      'Outrage',
      ['battery'],
      [
        on('ultCast', [empower(5, 0.6)]),
        on('hit', [charge(6)], { when: [empowered] }),
      ],
    ),
  ],
  // Lucario: aura
  '0448': [
    branch(
      'lucario_aura_link',
      'Aura Link',
      ['battery'],
      [
        on('hit', [charge(10, mostCharged(3))], { when: [onCrit] }),
        on('ultCast', [empower(2, 0.6)], { who: 'ally', within: 3 }),
      ],
    ),
    branch(
      'lucario_extreme_speed',
      'Extreme Speed',
      ['blink'],
      [
        on('moved', [empower(4, 0.9)]),
        on('kill', [ap(1)], { when: [empowered] }),
      ],
    ),
    branch(
      'lucario_iron_stance',
      'Iron Stance',
      ['fortress'],
      [
        on('structureHit', [strike(0.9)], { within: 2, cooldownMs: 600 }),
        { mod: 'damage', pct: 0.1, count: { per: 'adjacentWalls' }, max: 0.4 },
      ],
    ),
  ],
};

/**
 * Eevee's three paths keep their ids through evolution, but each form adds its
 * own element to them.
 */
function eeveeBranches(
  adaptability: BuildEffect[],
  runAway: BuildEffect[],
  helpingHand: BuildEffect[],
  adaptTag: BuildTag = 'storm',
): Branches {
  return [
    branch('eevee_adaptability', 'Adaptability', [adaptTag], adaptability),
    branch(
      'eevee_run_away',
      'Run Away',
      ['blink'],
      [
        on('moved', [ap(1)], { perWave: 1 }),
        on('moved', [empower(4, 0.7)]),
        ...runAway,
      ],
    ),
    branch(
      'eevee_helping_hand',
      'Helping Hand',
      ['battery'],
      [on('hit', [charge(5, neighbours(2))], { everyN: 4 }), ...helpingHand],
    ),
  ];
}

const EEVEE_FORM_BRANCHES: Record<string, Branches> = {
  // Vaporeon
  '0134': eeveeBranches(
    [on('hit', [status('soaked', 1, around(2))])],
    [on('moved', [{ do: 'heal', maxHp: 0.1, to: allies(2) }])],
    [on('ultCast', [charge(12, neighbours(2))])],
  ),
  // Jolteon
  '0135': eeveeBranches(
    [rule('conductRadius', 2), rule('conductPct', 0.2)],
    [on('moved', [status('shock', 2, around(2))])],
    [rule('overflowPct', 1)],
  ),
  // Flareon
  '0136': eeveeBranches(
    [rule('combustKeep', 0.5), rule('combustRadius', 1)],
    [on('moved', [status('burn', 2, around(1))])],
    [on('ultCast', [empower(3, 0.5)], { who: 'ally', within: 2 })],
    'toxic',
  ),
};

/** Branches of an active species, or undefined for dormant lines. */
export function getActiveBranches(speciesId: string): Branches | undefined {
  return (
    EEVEE_FORM_BRANCHES[speciesId] ?? LINE_BRANCHES[getBaseFamilyId(speciesId)]
  );
}
