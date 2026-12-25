import {
  HAZARD_NAMES,
  describeEffects,
  ordinal,
  pct,
  sec,
  tiles,
} from './effectText';
import type { BuildEffect } from './effectTypes';
import { isTriggered } from './effectTypes';
import type { SpeciesKit } from './kits';

/** Ult numbers that are the same for every Pokémon. */
export const ULT_TUNING = {
  damageAtkRatio: 2.2,
  healAtkRatio: 2.5,
  radius: 1.5,
  sniperPowerMult: 2.3,
  chainStormPowerMult: 1.15,
  chainStormTargets: 4,
  chainStormRatio: 0.65,
  chainStormStunMs: 900,
  hazardPowerRatio: 0.65,
  defaultCritMult: 1.75,
} as const;

function isUltEffect(effect: BuildEffect): boolean {
  return (
    isTriggered(effect) &&
    effect.on === 'ultCast' &&
    (effect.who ?? 'self') === 'self'
  );
}

/** Everything the kit does outside its Ult, with numbers. */
export function describeKitPassive(kit: SpeciesKit): string {
  const out: string[] = [];
  const effects = (kit.effects ?? []).filter((e) => !isUltEffect(e));
  if (kit.canTeleport) out.push('Teleports to any free tile in combat.');
  if (effects.length > 0) out.push(describeEffects(effects));

  const auras: string[] = [];
  if (kit.auraAtkPct) auras.push(`+${pct(kit.auraAtkPct)} ATK`);
  if (kit.auraDefPct) auras.push(`+${pct(kit.auraDefPct)} DEF`);
  if (kit.auraSpdPct) auras.push(`+${pct(kit.auraSpdPct)} attack speed`);
  const near = tiles(kit.auraRadius ?? 2);
  if (auras.length > 0) {
    out.push(`Allies within ${near} get ${auras.join(' and ')}.`);
  }
  if (kit.auraRegenPerSec) {
    out.push(
      `Heals itself and allies within ${near} for ${kit.auraRegenPerSec} HP per second.`,
    );
  }

  if (kit.nearWallOrWaterDefPct) {
    out.push(
      `+${pct(kit.nearWallOrWaterDefPct)} DEF next to water or a structure.`,
    );
  }
  if (kit.nearWallOnlyDefPct) {
    out.push(`+${pct(kit.nearWallOnlyDefPct)} DEF next to a wall.`);
  }
  if (kit.stationaryDrPct) {
    out.push(
      `Takes ${pct(kit.stationaryDrPct)} less damage while standing still.`,
    );
  }
  if (kit.stationaryAtkPct) {
    out.push(`+${pct(kit.stationaryAtkPct)} ATK while standing still.`);
  }
  if (kit.atkSpdBonusPct) {
    out.push(`+${pct(kit.atkSpdBonusPct)} attack speed.`);
  }
  if (kit.soloAtkPct) {
    out.push(`+${pct(kit.soloAtkPct)} ATK with no ally within 2 tiles.`);
  }
  if (kit.packAtkPerAllyPct) {
    out.push(
      `+${pct(kit.packAtkPerAllyPct)} ATK per ally within 2 tiles (max +30%).`,
    );
  }

  if (kit.critEveryN) {
    out.push(
      `Every ${ordinal(kit.critEveryN)} attack crits for ${pct(kit.critMult ?? ULT_TUNING.defaultCritMult)} damage.`,
    );
  }
  if (kit.antiAirBonusPct) {
    out.push(`+${pct(kit.antiAirBonusPct)} damage to flying enemies.`);
  }
  if (kit.statusBonusDmgPct) {
    out.push(
      `+${pct(kit.statusBonusDmgPct)} damage to enemies with any status.`,
    );
  }
  if (kit.onHitSlowMs) {
    out.push(
      `Each attack slows the target by 40% for ${sec(kit.onHitSlowMs)}.`,
    );
  }
  if (kit.onHitChain) {
    const { targets, dmgRatio } = kit.onHitChain;
    out.push(
      `Each attack arcs to ${targets} more ${targets === 1 ? 'enemy' : 'enemies'} for ${pct(dmgRatio)} damage.`,
    );
  }
  if (kit.onHitSplash) {
    out.push(
      `Each attack splashes ${pct(kit.onHitSplash.dmgRatio)} damage to enemies within ${tiles(kit.onHitSplash.radius)}.`,
    );
  }
  if (kit.onHitLifestealPct) {
    out.push(`Heals for ${pct(kit.onHitLifestealPct)} of its attack damage.`);
  }
  if (kit.thornsPct) {
    out.push(`Reflects ${pct(kit.thornsPct)} of the damage it takes.`);
  }
  if (kit.passiveHazardKind) {
    out.push(
      `Every 9s, leaves ${HAZARD_NAMES[kit.passiveHazardKind]} on a tile nearby.`,
    );
  }
  if (kit.ultChargeOnHitTaken) {
    out.push(
      `Gains ${kit.ultChargeOnHitTaken} Ult charge when hit, and none from attacking.`,
    );
  }
  if (kit.ultChargeBonusPct) {
    out.push(`+${pct(kit.ultChargeBonusPct)} Ult charge from attacks.`);
  }
  return out.join(' ');
}

/** What the Ult does, with numbers. */
export function describeKitUlt(kit: SpeciesKit): string {
  const out: string[] = [];
  const power = (fallback: number): string =>
    pct(ULT_TUNING.damageAtkRatio * (kit.ultPowerMult ?? fallback));
  const area = `within ${tiles(kit.ultRadius ?? ULT_TUNING.radius)}`;

  switch (kit.ultMode) {
    case 'heal_aoe':
      out.push(
        `Heals allies ${area} of the target for ${pct(ULT_TUNING.healAtkRatio * (kit.ultPowerMult ?? 1))} ATK.`,
      );
      break;
    case 'sniper':
      out.push(
        `Hits one enemy up to ${kit.ultRange ?? 0} tiles away for ${power(ULT_TUNING.sniperPowerMult)} ATK.`,
      );
      break;
    case 'chain_storm':
      out.push(
        `Hits an enemy for ${power(ULT_TUNING.chainStormPowerMult)} ATK, stuns it for ${sec(ULT_TUNING.chainStormStunMs)} and arcs to ${ULT_TUNING.chainStormTargets} more for ${pct(ULT_TUNING.chainStormRatio)} of that.`,
      );
      break;
    case 'hazard':
      out.push(
        `Leaves ${HAZARD_NAMES[kit.ultHazardKind ?? 'spikes']} on 5 tiles and deals ${pct(ULT_TUNING.damageAtkRatio * ULT_TUNING.hazardPowerRatio * (kit.ultPowerMult ?? 1))} ATK to enemies ${area}.`,
      );
      break;
    default:
      out.push(
        `Deals ${power(1)} ATK to enemies ${area}${kit.ultKnockback ? ' and knocks them back' : ''}.`,
      );
  }
  if (kit.ultStunMs) out.push(`Stuns enemies hit for ${sec(kit.ultStunMs)}.`);
  if (kit.ultSlowMs) {
    out.push(`Slows enemies hit by 40% for ${sec(kit.ultSlowMs)}.`);
  }
  if (kit.ultHealSelfRatio) {
    out.push(`Heals itself for ${pct(kit.ultHealSelfRatio)} max HP.`);
  }
  if (kit.ultExecuteBonusPct) {
    out.push(`+${pct(kit.ultExecuteBonusPct)} damage to enemies below 50% HP.`);
  }
  if (kit.ultKillRefundRatio) {
    out.push(`A kill refunds ${pct(kit.ultKillRefundRatio)} of the charge.`);
  }
  const effects = (kit.effects ?? []).filter(isUltEffect);
  if (effects.length > 0) out.push(describeUltEffects(effects));
  return out.join(' ');
}

/** The trigger is implied on an Ult card, so only the actions are listed. */
function describeUltEffects(effects: readonly BuildEffect[]): string {
  return effects
    .map((effect) =>
      describeEffects([effect]).replace('When it casts its Ult, ', ''),
    )
    .map((text) => text.charAt(0).toUpperCase() + text.slice(1))
    .join(' ');
}
