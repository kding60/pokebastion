import { POKEMON_SPECIES, STRUCTURE_SPECS } from '../data/pokemon';
import {
  getBranchSpec,
  getHealCost,
  getPokemonReleaseRefund,
  getReviveCost,
} from '../engine/rules';
import type { ActiveUnit, GameSnapshot, GridStructure } from '../types';
import { renderBadgeIcon } from './hudBottomBar';
import { renderStructureActions } from './hudModeBar';
import {
  TOOL_SHORT_NAME,
  escapeHtml,
  pct,
  renderPokeIcon,
  renderRuleText,
  renderSpeciesTypeBadges,
  renderTargetPriorityControl,
} from './hudShared';
import {
  STAT_LABELS,
  computeStats,
  formatStat,
  type StatKey,
  type UnitStats,
} from './rewardInsight';

const CLOSE =
  '<button type="button" class="popover-close" data-action="close-popover" aria-label="Close">×</button>';

export function renderStructurePopoverHtml(
  snap: GameSnapshot,
  struct: GridStructure,
): string {
  const spec = STRUCTURE_SPECS[struct.kind];
  if (!spec) return '';
  return `
    <div class="popover-head"><strong>${TOOL_SHORT_NAME[struct.kind]}</strong>${CLOSE}</div>
    <p class="muted">${struct.ruined ? 'Ruined' : `${Math.max(0, Math.ceil(struct.hp))} / ${struct.maxHp} HP`}</p>
    <p>${renderRuleText(spec.desc)}</p>
    <div class="btn-row">${renderStructureActions(snap, struct)}</div>
  `;
}

/** Live numbers of a unit next to what it has without board effects. */
export function getLiveStats(
  snap: GameSnapshot,
  unit: ActiveUnit,
): { base: UnitStats; live: UnitStats } {
  const base = computeStats(snap, {
    speciesId: unit.speciesId,
    branchId: unit.branchId,
    heldItems: unit.heldItems,
    artifacts: snap.artifacts,
    upgrades: snap.upgrades,
  });
  return {
    base,
    live: {
      hp: unit.maxHp,
      atk: unit.effectiveAtk ?? base.atk,
      def: unit.effectiveDef ?? base.def,
      range: unit.effectiveRange ?? base.range,
      aps: unit.effectiveAttackIntervalMs
        ? Math.round(100000 / unit.effectiveAttackIntervalMs) / 100
        : base.aps,
    },
  };
}

export function renderStatGrid(snap: GameSnapshot, unit: ActiveUnit): string {
  const { base, live } = getLiveStats(snap, unit);
  const cell = (key: StatKey): string => {
    const boosted = key !== 'hp' && live[key] > base[key];
    const value =
      key === 'hp'
        ? `${Math.max(0, Math.ceil(unit.hp))}/${unit.maxHp}`
        : formatStat(key, live[key]);
    return `<div><dt>${STAT_LABELS[key]}</dt><dd class="${boosted ? 'is-boosted' : ''}" ${boosted ? `title="${base[key]} before board effects"` : ''}>${value}</dd></div>`;
  };
  return `<dl class="stat-grid">${cell('hp')}${cell('atk')}${cell('def')}${cell('range')}${cell('aps')}</dl>`;
}

export function renderUnitPopoverHtml(
  snap: GameSnapshot,
  unit: ActiveUnit,
): string {
  const sp = POKEMON_SPECIES[unit.speciesId];
  if (!sp) return '';
  const branch = getBranchSpec(unit.speciesId, unit.branchId);
  const buttons: string[] = [];

  if (snap.phase === 'COMBAT') {
    const ready = !unit.fainted && unit.ult >= unit.ultMax;
    const label = unit.fainted
      ? 'Fainted'
      : snap.aimingUltUnitUid === unit.uid
        ? 'Aiming'
        : ready
          ? 'Use ultimate'
          : `Ult ${Math.floor(pct(unit.ult, unit.ultMax))}%`;
    buttons.push(
      `<button type="button" class="btn btn-ult btn-xs" data-action="cast-ult" data-id="${unit.uid}" ${ready ? '' : 'disabled'}>${label}</button>`,
    );
  } else if (snap.phase === 'PREP') {
    if (unit.fainted || unit.hp < unit.maxHp) {
      const cost = unit.fainted
        ? getReviveCost(snap.wave)
        : getHealCost(snap.wave);
      buttons.push(
        `<button type="button" class="btn btn-accent btn-xs" data-action="${unit.fainted ? 'revive-unit' : 'heal-unit'}" data-id="${unit.uid}" ${snap.gold >= cost ? '' : 'disabled'}>${unit.fainted ? 'Revive' : 'Heal'} ₽${cost}</button>`,
      );
    }
    if (snap.activeUnits.length > 1) {
      buttons.push(
        `<button type="button" class="btn btn-danger btn-xs" data-action="release-unit" data-id="${unit.uid}">Release for ₽${getPokemonReleaseRefund(unit.speciesId, unit.branchId)}</button>`,
      );
    }
  }
  buttons.push(
    `<button type="button" class="btn btn-xs ${snap.phase === 'PREP' && !branch ? 'btn-accent' : ''}" data-action="expand-unit" data-id="${unit.uid}">${snap.phase === 'PREP' && !branch ? 'Specialise' : 'Details'}</button>`,
  );

  const badges = unit.statusBadges ?? [];
  return `
    <div class="popover-head">
      ${renderPokeIcon(unit.speciesId)}
      <div class="grow"><strong>${escapeHtml(sp.name)}</strong><span class="muted">${escapeHtml(branch?.name ?? sp.pokeClass)}</span></div>
      ${CLOSE}
    </div>
    <div class="chip-row">${renderSpeciesTypeBadges(unit.speciesId)}</div>
    ${renderStatGrid(snap, unit)}
    ${badges.length ? `<ul class="badge-list">${badges.map((b) => `<li class="${b.kind}">${renderBadgeIcon(b)} ${escapeHtml(b.desc)}</li>`).join('')}</ul>` : ''}
    ${renderTargetPriorityControl(unit)}
    <div class="btn-row">${buttons.join('')}</div>
  `;
}
