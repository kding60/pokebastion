import {
  allies,
  around,
  charge,
  neighbours,
  on,
  others,
  self,
  status,
} from '../engine/effectTypes';
import { describeKitPassive, describeKitUlt } from '../engine/kitText';
import type { SpeciesKit } from '../engine/kits';
import type { PokemonSpecies, PokemonSubclass } from '../types';
import { getActiveBranches } from './branches';

/**
 * Kits of the 68 active species: a passive (what every attack or position
 * does) and Ult mechanics. `ultCast` effects belong to the Ult and are
 * described with it; everything else is the passive.
 *
 * Plain fields are read by the simulation directly, `effects` go through
 * `src/engine/effects.ts`.
 */

const BURN = on('hit', [status('burn', 1)]);
const POISON = on('hit', [status('poison', 1)]);
const SOAK = on('hit', [status('soaked', 1)]);
const ultBurn = (stacks: number, radius = 1) =>
  on('ultCast', [status('burn', stacks, around(radius))]);
const ultPoison = (stacks: number, radius = 1) =>
  on('ultCast', [status('poison', stacks, around(radius))]);
const ultSoak = (radius = 1) =>
  on('ultCast', [status('soaked', 1, around(radius))]);
const ultShock = (stacks: number, radius = 1) =>
  on('ultCast', [status('shock', stacks, around(radius))]);

export const ACTIVE_KITS: Record<string, SpeciesKit> = {
  // Bulbasaur, Ivysaur, Venusaur
  '0001': {
    auraAtkPct: 0.1,
    auraRadius: 2,
    ultMode: 'heal_aoe',
    effects: [POISON, ultPoison(2, 2)],
  },
  '0002': {
    auraAtkPct: 0.12,
    auraRadius: 2,
    ultMode: 'heal_aoe',
    effects: [POISON, ultPoison(3, 2)],
  },
  '0003': {
    auraAtkPct: 0.15,
    auraRadius: 2,
    stationaryDrPct: 0.12,
    ultMode: 'heal_aoe',
    effects: [POISON, ultPoison(4, 2)],
  },
  // Charmander, Charmeleon, Charizard
  '0004': { effects: [BURN, ultBurn(2)] },
  '0005': { critEveryN: 5, effects: [BURN, ultBurn(3)] },
  '0006': {
    onHitSplash: { dmgRatio: 0.35, radius: 1.5 },
    ultPowerMult: 1.15,
    effects: [BURN, ultBurn(4)],
  },
  // Squirtle, Wartortle, Blastoise
  '0007': {
    nearWallOrWaterDefPct: 0.25,
    ultMode: 'knockback_aoe',
    ultKnockback: true,
    effects: [SOAK, ultSoak()],
  },
  '0008': {
    nearWallOrWaterDefPct: 0.28,
    ultMode: 'knockback_aoe',
    ultKnockback: true,
    effects: [SOAK, ultSoak()],
  },
  '0009': {
    nearWallOrWaterDefPct: 0.3,
    auraDefPct: 0.15,
    auraRadius: 2,
    onHitSplash: { dmgRatio: 0.35, radius: 1.4 },
    ultMode: 'knockback_aoe',
    ultKnockback: true,
    effects: [SOAK, ultSoak(2)],
  },
  // Caterpie, Metapod, Butterfree
  '0010': {
    onHitSlowMs: 2200,
    ultMode: 'hazard',
    ultHazardKind: 'sticky_web',
  },
  '0011': { stationaryDrPct: 0.25, thornsPct: 0.25, ultHealSelfRatio: 0.2 },
  '0012': { onHitSlowMs: 3000, ultSlowMs: 3500, ultStunMs: 1500 },
  // Pidgey, Pidgeotto, Pidgeot
  '0016': { antiAirBonusPct: 0.2, atkSpdBonusPct: 0.1, ultSlowMs: 2000 },
  '0017': { antiAirBonusPct: 0.25, atkSpdBonusPct: 0.12, ultSlowMs: 2500 },
  '0018': {
    antiAirBonusPct: 0.3,
    stationaryAtkPct: 0.15,
    ultMode: 'sniper',
    ultRange: 14,
    ultRadius: 1.2,
    ultPowerMult: 2.3,
  },
  // Pikachu, Raichu
  '0025': {
    ultChargeBonusPct: 0.1,
    onHitChain: { dmgRatio: 0.35, targets: 1 },
    effects: [ultShock(2)],
  },
  '0026': {
    ultChargeBonusPct: 0.2,
    onHitChain: { dmgRatio: 0.45, targets: 2 },
    ultMode: 'chain_storm',
    effects: [on('hit', [status('shock', 1)], { everyN: 5 }), ultShock(2, 2)],
  },
  // Sandshrew, Sandslash
  '0027': { nearWallOnlyDefPct: 0.2, thornsPct: 0.2, ultSlowMs: 2500 },
  '0028': {
    thornsPct: 0.25,
    passiveHazardKind: 'spikes',
    ultMode: 'hazard',
    ultHazardKind: 'spikes',
  },
  // Nidoran♂, Nidorino, Nidoking
  '0032': { effects: [POISON, ultPoison(2)] },
  '0033': { critEveryN: 4, effects: [POISON, ultPoison(3)] },
  '0034': {
    onHitSplash: { dmgRatio: 0.3, radius: 1.5 },
    ultPowerMult: 1.2,
    effects: [POISON, ultPoison(4)],
  },
  // Clefairy, Clefable
  '0035': { auraRegenPerSec: 3, auraRadius: 2, ultMode: 'heal_aoe' },
  '0036': {
    auraDefPct: 0.15,
    auraRegenPerSec: 4,
    auraRadius: 2,
    ultChargeOnHitTaken: 18,
    ultMode: 'heal_aoe',
    effects: [
      on('ultCast', [{ do: 'shield', maxHp: 0.1, ms: 6000, to: allies(2) }]),
    ],
  },
  // Vulpix, Ninetales
  '0037': { effects: [BURN, ultBurn(3)] },
  '0038': {
    ultPowerMult: 1.1,
    effects: [
      BURN,
      {
        mod: 'damage',
        pct: 0.06,
        count: { per: 'targetStacks', status: 'burn' },
        max: 0.3,
      },
      ultBurn(5),
    ],
  },
  // Zubat, Golbat
  '0041': { onHitLifestealPct: 0.18, ultSlowMs: 2500, effects: [POISON] },
  '0042': {
    onHitLifestealPct: 0.22,
    ultHealSelfRatio: 0.2,
    effects: [POISON, ultPoison(3)],
  },
  // Oddish, Gloom, Vileplume
  '0043': { ultHealSelfRatio: 0.15, effects: [POISON, ultPoison(2)] },
  '0044': { ultSlowMs: 3000, effects: [POISON, ultPoison(3)] },
  '0045': {
    effects: [
      POISON,
      on('hit', [status('poison', 1, others(1))], { everyN: 4 }),
      ultPoison(4, 2),
    ],
  },
  // Growlithe, Arcanine
  '0058': { effects: [BURN, ultBurn(2)] },
  '0059': {
    atkSpdBonusPct: 0.1,
    ultPowerMult: 1.15,
    effects: [BURN, ultBurn(4)],
  },
  // Poliwag, Poliwhirl, Poliwrath
  '0060': { ultHealSelfRatio: 0.15, effects: [SOAK, ultSoak()] },
  '0061': {
    ultHealSelfRatio: 0.2,
    ultSlowMs: 3000,
    effects: [SOAK, ultSoak()],
  },
  '0062': {
    critEveryN: 3,
    critMult: 1.4,
    ultHealSelfRatio: 0.25,
    ultMode: 'knockback_aoe',
    ultKnockback: true,
    effects: [SOAK, ultSoak()],
  },
  // Abra, Kadabra, Alakazam
  '0063': { canTeleport: true, onHitChain: { dmgRatio: 0.3, targets: 1 } },
  '0064': { canTeleport: true, onHitChain: { dmgRatio: 0.35, targets: 1 } },
  '0065': {
    canTeleport: true,
    onHitChain: { dmgRatio: 0.35, targets: 1 },
    ultMode: 'sniper',
    ultRange: 14,
    ultRadius: 1.2,
    ultPowerMult: 2.4,
    effects: [
      {
        mod: 'damage',
        pct: 0.05,
        count: { per: 'targetDistance' },
        max: 0.2,
      },
    ],
  },
  // Machop, Machoke, Machamp
  '0066': {
    critEveryN: 5,
    effects: [
      {
        mod: 'stat',
        stat: 'atk',
        pct: 0.2,
        when: [{ if: 'selfHpBelow', pct: 0.6 }],
      },
    ],
  },
  '0067': {
    critEveryN: 4,
    ultPowerMult: 1.1,
    effects: [
      {
        mod: 'stat',
        stat: 'atk',
        pct: 0.25,
        when: [{ if: 'selfHpBelow', pct: 0.6 }],
      },
    ],
  },
  '0068': { critEveryN: 3, critMult: 2, ultPowerMult: 1.3, ultStunMs: 1000 },
  // Geodude, Graveler, Golem
  '0074': { nearWallOnlyDefPct: 0.3, ultSlowMs: 2000 },
  '0075': {
    nearWallOnlyDefPct: 0.3,
    stationaryDrPct: 0.12,
    ultSlowMs: 2500,
  },
  '0076': {
    nearWallOnlyDefPct: 0.35,
    stationaryDrPct: 0.18,
    thornsPct: 0.15,
    ultMode: 'knockback_aoe',
    ultKnockback: true,
    ultStunMs: 1200,
  },
  // Magnemite, Magneton
  '0081': {
    effects: [on('hit', [status('shock', 1)], { everyN: 4 }), ultShock(2)],
  },
  '0082': {
    ultChargeBonusPct: 0.1,
    onHitChain: { dmgRatio: 0.4, targets: 1 },
    effects: [on('hit', [status('shock', 1)], { everyN: 3 }), ultShock(3)],
  },
  // Gastly, Haunter, Gengar
  '0092': { statusBonusDmgPct: 0.2, effects: [POISON, ultPoison(2)] },
  '0093': {
    canTeleport: true,
    statusBonusDmgPct: 0.3,
    effects: [POISON, ultPoison(3)],
  },
  '0094': {
    canTeleport: true,
    statusBonusDmgPct: 0.35,
    effects: [POISON, ultPoison(4)],
  },
  // Onix
  '0095': {
    nearWallOnlyDefPct: 0.25,
    passiveHazardKind: 'stealth_rock',
    ultMode: 'hazard',
    ultHazardKind: 'stealth_rock',
  },
  // Koffing, Weezing
  '0109': {
    thornsPct: 0.2,
    ultMode: 'hazard',
    ultHazardKind: 'toxic_spikes',
    effects: [POISON],
  },
  '0110': {
    onHitSplash: { dmgRatio: 0.35, radius: 1.4 },
    passiveHazardKind: 'toxic_spikes',
    ultMode: 'hazard',
    ultHazardKind: 'toxic_spikes',
    effects: [on('hit', [status('poison', 1, around(1))])],
  },
  // Chansey
  '0113': {
    auraRegenPerSec: 6,
    auraRadius: 2,
    ultChargeOnHitTaken: 22,
    ultMode: 'heal_aoe',
  },
  // Staryu, Starmie
  '0120': { effects: [SOAK, ultSoak()] },
  '0121': {
    atkSpdBonusPct: 0.15,
    ultChargeBonusPct: 0.1,
    ultSlowMs: 2500,
    effects: [SOAK, ultSoak(2)],
  },
  // Mr. Mime
  '0122': {
    auraDefPct: 0.18,
    auraRadius: 2,
    ultMode: 'heal_aoe',
    ultPowerMult: 0.7,
    effects: [
      on('ultCast', [{ do: 'shield', maxHp: 0.15, ms: 6000, to: allies(2) }]),
    ],
  },
  // Scyther
  '0123': { atkSpdBonusPct: 0.2, critEveryN: 4, soloAtkPct: 0.15 },
  // Lapras
  '0131': {
    auraDefPct: 0.15,
    auraRadius: 2,
    ultHealSelfRatio: 0.2,
    effects: [
      on('hit', [status('chill', 1)]),
      on('ultCast', [status('chill', 3, around(2))]),
    ],
  },
  // Eevee, Vaporeon, Jolteon, Flareon
  '0133': { atkSpdBonusPct: 0.2, packAtkPerAllyPct: 0.05 },
  '0134': {
    nearWallOrWaterDefPct: 0.25,
    ultHealSelfRatio: 0.25,
    ultMode: 'heal_aoe',
    effects: [SOAK, ultSoak(2)],
  },
  '0135': {
    auraSpdPct: 0.15,
    auraRadius: 2,
    onHitChain: { dmgRatio: 0.4, targets: 2 },
    effects: [ultShock(3)],
  },
  '0136': {
    onHitSplash: { dmgRatio: 0.35, radius: 1.4 },
    effects: [
      BURN,
      { mod: 'damage', pct: 0.2, when: [{ if: 'targetHas', status: 'burn' }] },
      ultBurn(4),
    ],
  },
  // Snorlax
  '0143': {
    stationaryDrPct: 0.25,
    ultChargeOnHitTaken: 20,
    ultMode: 'knockback_aoe',
    ultKnockback: true,
    ultStunMs: 1500,
  },
  // Dratini, Dragonair, Dragonite
  '0147': {
    atkSpdBonusPct: 0.1,
    effects: [
      on('ultCast', [
        { do: 'buff', stat: 'speed', pct: 0.25, ms: 6000, to: self },
      ]),
    ],
  },
  '0148': {
    onHitSplash: { dmgRatio: 0.25, radius: 1.2 },
    ultMode: 'heal_aoe',
    ultSlowMs: 2500,
    effects: [on('interval', [charge(2, neighbours(2))], { everyMs: 2000 })],
  },
  '0149': {
    stationaryDrPct: 0.2,
    onHitSplash: { dmgRatio: 0.35, radius: 1.5 },
    ultPowerMult: 1.2,
  },
  // Lucario
  '0448': { critEveryN: 4, critMult: 1.75, ultPowerMult: 1.15 },
};

/**
 * Subclass of every active species. Rank 5 Potential grants its passive.
 * Stable through a line unless evolution changes the class.
 */
export const ACTIVE_SUBCLASSES: Record<string, PokemonSubclass> = {
  '0001': 'Buffer',
  '0002': 'Buffer',
  '0003': 'Buffer',
  '0004': 'Elemental AoE',
  '0005': 'Elemental AoE',
  '0006': 'Elemental AoE',
  '0007': 'Bastion',
  '0008': 'Bastion',
  '0009': 'Bastion',
  '0010': 'Tactician',
  '0011': 'Bastion',
  '0012': 'Tactician',
  '0016': 'Sniper',
  '0017': 'Sniper',
  '0018': 'Sniper',
  '0025': 'Chain',
  '0026': 'Chain',
  '0027': 'Juggernaut',
  '0028': 'Cleave',
  '0032': 'Cleave',
  '0033': 'Cleave',
  '0034': 'Cleave',
  '0035': 'Healer',
  '0036': 'Healer',
  '0037': 'Status',
  '0038': 'Status',
  '0041': 'Ambusher',
  '0042': 'Ambusher',
  '0043': 'Status',
  '0044': 'Displacer',
  '0045': 'Status',
  '0058': 'Interceptor',
  '0059': 'Interceptor',
  '0060': 'Rapid-Fire',
  '0061': 'Duelist',
  '0062': 'Duelist',
  '0063': 'Ambusher',
  '0064': 'Chain',
  '0065': 'Chain',
  '0066': 'Duelist',
  '0067': 'Duelist',
  '0068': 'Duelist',
  '0074': 'Wallguard',
  '0075': 'Wallguard',
  '0076': 'Wallguard',
  '0081': 'Rapid-Fire',
  '0082': 'Chain',
  '0092': 'Ambusher',
  '0093': 'Ambusher',
  '0094': 'Ambusher',
  '0095': 'Wallguard',
  '0109': 'Hazard Setter',
  '0110': 'Hazard Setter',
  '0113': 'Healer',
  '0120': 'Rapid-Fire',
  '0121': 'Elemental AoE',
  '0122': 'Buffer',
  '0123': 'Duelist',
  '0131': 'Buffer',
  '0133': 'Interceptor',
  '0134': 'Healer',
  '0135': 'Rapid-Fire',
  '0136': 'Cleave',
  '0143': 'Bastion',
  '0147': 'Artillery',
  '0148': 'Tactician',
  '0149': 'Cleave',
  '0448': 'Duelist',
};

export type ActiveSpeciesFields = Pick<
  PokemonSpecies,
  'branches' | 'subclass' | 'passiveDesc' | 'ultDesc'
>;

/** Branches, subclass and generated kit text of an active species. */
export function getActiveSpeciesFields(id: string): ActiveSpeciesFields {
  const kit = ACTIVE_KITS[id];
  const branches = getActiveBranches(id);
  if (!kit || !branches) throw new Error(`Species ${id} has no active kit`);
  return {
    branches,
    subclass: ACTIVE_SUBCLASSES[id],
    passiveDesc: describeKitPassive(kit),
    ultDesc: describeKitUlt(kit),
  };
}
