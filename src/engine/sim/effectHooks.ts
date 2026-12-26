import { STRUCTURE_SPECS } from '../../data/pokemon';
import type { UnitStatusBadge } from '../../types';
import {
  getRangeBonus,
  getStatMods,
  resolveAllyDamage,
  resolveEvent,
  resolveHit,
  resolveStructureDamage,
  type EffectEvent,
  type StatMods,
} from '../effects';
import { shatterBarrier } from './bosses';
import { dealDamage, hurtUnit } from './damage';
import { reportReaction, runRequests } from './effectRequests';
import {
  getEffects,
  viewBoard,
  viewStructure,
  viewUnit,
  type EffectRuntime,
} from './effectState';
import type { LiveStats, SimHooks } from './hooks';
import { enemySpec, findStructure, findUnit } from './state';
import { damageStructure } from './structures';
import type { EnemyHit, SimContext, SimEnemy, SimUnit } from './types';

/**
 * Connects the effect engine (`../effects.ts`) to the simulation: kits,
 * specialisations, relics, held items, class upgrades and status reactions all
 * act through these hooks. They are the default hooks of every run.
 */

function send(sim: SimContext, event: EffectEvent): void {
  const { team, ledger, depth } = getEffects(sim);
  runRequests(
    sim,
    resolveEvent(team, { depth, ...event }, viewBoard(sim), ledger),
  );
}

function modifyDamage(sim: SimContext, enemy: SimEnemy, hit: EnemyHit): number {
  // An arc or burst is part of a reaction, so it breaks barriers as well.
  if (hit.kind === 'reaction') shatterBarrier(sim, enemy);
  const isDirect = hit.kind === 'basic' || hit.kind === 'ult';
  if (!isDirect || !hit.element || !hit.sourceUid) return hit.amount;
  if (!findUnit(sim.state, hit.sourceUid)) return hit.amount;

  const { team, ledger, depth } = getEffects(sim);
  const outcome = resolveHit(
    team,
    {
      unitUid: hit.sourceUid,
      target: enemy,
      damage: hit.amount,
      element: hit.element,
      kind: hit.kind === 'ult' ? 'ult' : 'basic',
      isCrit: hit.isCrit,
      depth,
      arced: hit.arced,
    },
    viewBoard(sim),
    ledger,
  );
  hit.outcome = outcome;
  for (const reaction of outcome.reactions) {
    const arcs =
      reaction === 'conduct'
        ? outcome.requests.flatMap((r) =>
            r.type === 'damage' &&
            r.kind === 'reaction' &&
            r.element === 'Electric'
              ? [r.enemyUid]
              : [],
          )
        : [];
    reportReaction(sim, enemy, reaction, arcs, hit.sourceUid);
  }
  return outcome.damage;
}

/** Follow-ups of a direct hit, and effects that feed on Burn and Poison. */
function onHit(
  sim: SimContext,
  enemy: SimEnemy,
  hit: EnemyHit,
  dealt: number,
): void {
  if (hit.outcome) runRequests(sim, hit.outcome.requests);
  if (hit.kind !== 'status') return;
  send(sim, {
    type: 'statusDamage',
    unitUid: hit.sourceUid,
    enemy,
    status: hit.element === 'Fire' ? 'burn' : 'poison',
    damage: dealt,
  });
}

function guardUnit(
  sim: SimContext,
  unit: SimUnit,
  amount: number,
  attacker: SimEnemy,
): number {
  const { damage, redirect } = resolveAllyDamage(
    getEffects(sim).team,
    unit.data.uid,
    amount,
    viewBoard(sim),
  );
  const guardian = redirect && findUnit(sim.state, redirect.unitUid);
  if (guardian) hurtUnit(sim, guardian, redirect.amount, attacker);
  return damage;
}

const guardStructure: SimHooks['modifyStructureDamage'] = (
  sim,
  structure,
  amount,
  attacker,
) => {
  const result = resolveStructureDamage(
    getEffects(sim).team,
    viewStructure(structure),
    amount,
    viewBoard(sim),
  );
  const [own, ...shared] = result.damage;
  for (const { structureUid, amount: share } of shared) {
    // No attacker: walls that only share a hit do not count as hit themselves.
    const wall = findStructure(sim.state, structureUid);
    if (wall) damageStructure(sim, wall, share, null, true);
  }
  if (result.redirect) {
    const guardian = findUnit(sim.state, result.redirect.unitUid);
    if (guardian) hurtUnit(sim, guardian, result.redirect.amount, attacker);
  }
  if (attacker && result.reflected > 0) {
    dealDamage(sim, attacker, {
      amount: result.reflected,
      sourceUid: result.reflectedBy,
      element: null,
      kind: 'thorns',
    });
  }
  return own.amount;
};

const pct = (value: number): string =>
  `${value < 0 ? '-' : '+'}${Math.round(Math.abs(value) * 100)}%`;

function pushStatBadges(
  mods: StatMods,
  { ledger }: EffectRuntime,
  unit: SimUnit,
  badges: UnitStatusBadge[],
): void {
  const add = (id: string, label: string, desc: string, icon: string): void => {
    badges.push({ id, label, desc, icon, kind: 'buff' });
  };
  const empower = ledger.empower[unit.data.uid];
  if (empower) {
    const attacks =
      empower.hits === 1 ? 'next attack' : `next ${empower.hits} attacks`;
    add(
      'empowered',
      `Empowered ×${empower.hits}`,
      `${pct(empower.pct)} damage on its ${attacks}`,
      '✦',
    );
  }
  if (unit.shield.hp > 0) {
    const hp = Math.round(unit.shield.hp);
    add('shield', `Shield ${hp}`, `Absorbs the next ${hp} damage`, '⛨');
  }
  if (mods.atkPct > 0) {
    const text = pct(mods.atkPct);
    add('build_atk', `${text} ATK`, `${text} ATK from its build`, '⚔');
  }
  if (mods.speedPct > 0) {
    const text = pct(mods.speedPct);
    const desc = `${text} attack speed from its build`;
    add('build_speed', `${text} SPD`, desc, '»');
  }
  if (mods.defPct > 0 || mods.defFlat > 0) {
    const text = [
      mods.defFlat > 0 ? `+${Math.round(mods.defFlat)}` : '',
      mods.defPct > 0 ? pct(mods.defPct) : '',
    ]
      .filter(Boolean)
      .join(' ');
    add('build_def', `${text} DEF`, `${text} DEF from its build`, '◈');
  }
}

function modifyUnitStats(
  sim: SimContext,
  unit: SimUnit,
  stats: LiveStats,
  badges?: UnitStatusBadge[],
): void {
  const effects = getEffects(sim);
  const { team, ledger } = effects;
  const mods = getStatMods(team, unit.data.uid, viewBoard(sim), ledger);
  stats.atk = Math.round(stats.atk * (1 + mods.atkPct));
  stats.def = Math.round((stats.def + mods.defFlat) * (1 + mods.defPct));
  stats.range += mods.rangeFlat;
  if (mods.speedPct !== 0) {
    stats.attackIntervalMs = Math.round(
      stats.attackIntervalMs / Math.max(0.1, 1 + mods.speedPct),
    );
  }
  if (badges) pushStatBadges(mods, effects, unit, badges);
}

export const EFFECT_HOOKS: SimHooks = {
  modifyUnitStats,
  modifyUnitRange: (sim, unit, range) => {
    const { team } = getEffects(sim);
    if (!team.hasRangeMods) return range;
    return range + getRangeBonus(team, unit.data.uid, viewBoard(sim));
  },
  modifyDamage,
  modifyUnitDamage: guardUnit,
  modifyStructureDamage: guardStructure,
  onHit,
  onKill: (sim, enemy, hit) =>
    send(sim, {
      type: 'kill',
      unitUid: hit.sourceUid,
      enemy,
      kind: hit.kind === 'structure' ? 'effect' : hit.kind,
      empowered: hit.outcome?.empowered,
    }),
  onUnitMoved: (sim, unit, { apSpent, tiles, from }) => {
    // Only combat moves cost AP. Placing the team in PREP triggers nothing.
    if (apSpent <= 0) return;
    send(sim, {
      type: 'moved',
      unitUid: unit.data.uid,
      apSpent,
      tiles,
      fromGx: from.gx,
      fromGy: from.gy,
    });
  },
  onUltCast: (sim, unit, { gx, gy }) =>
    send(sim, { type: 'ultCast', unitUid: unit.data.uid, gx, gy }),
  onUltOverflow: (sim, unit, amount) =>
    send(sim, { type: 'ultOverflow', unitUid: unit.data.uid, amount }),
  onEnemyMovedTile: () => undefined,
  onStructureDamaged: (sim, structure, damage, attacker) => {
    if (!attacker) return;
    send(sim, {
      type: 'structureHit',
      structure: viewStructure(structure),
      attacker,
      damage,
    });
  },
  onStructureBroken: (sim, structure) => {
    // Barrels are meant to go off: they are used up, not broken.
    if (STRUCTURE_SPECS[structure.data.kind].consumable) return;
    send(sim, {
      type: 'structureBroken',
      structure: viewStructure(structure),
    });
  },
  onUnitDamaged: (sim, unit, damage, attacker) =>
    send(sim, {
      type: 'damaged',
      unitUid: unit.data.uid,
      attacker,
      damage,
      isMelee: attacker !== null && (enemySpec(attacker).range ?? 1) <= 1,
    }),
  onUnitFainted: (sim, unit) =>
    send(sim, { type: 'faint', unit: viewUnit(sim, unit) }),
  onTick: (sim, dtMs) => send(sim, { type: 'tick', dtMs }),
  onWaveStart: (sim) => send(sim, { type: 'waveStart' }),
  onWaveEnd: (sim) => {
    send(sim, { type: 'waveEnd' });
    // Buffs "until the wave ends" must not show up in PREP.
    const { ledger } = getEffects(sim);
    ledger.buffs = {};
    ledger.empower = {};
  },
};
