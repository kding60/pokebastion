import {
  ENEMY_SPECIES,
  POKEMON_SPECIES,
  STRUCTURE_SPECS,
} from '../../data/pokemon';
import { getUnitRange, type RunSim } from '../../engine/sim';
import {
  getStacks,
  STATUS_KINDS,
  STATUS_SPECS,
  type StatusState,
} from '../../engine/status';
import { findStructure, findUnit } from '../../engine/sim/state';
import { getEnemyTraits } from '../../ui/waveIntel';
import type { BoardSelection } from './selection';

/** One line naming whatever the pointer is over; the HUD shows it. */
export class HoverReadout {
  private label = '';

  constructor(private readonly show: (label: string) => void) {}

  refresh(sim: RunSim, selection: BoardSelection): void {
    const isBusy =
      selection.tool ||
      selection.aimingUltUnitUid ||
      selection.movingStructureUid;
    const label = isBusy ? '' : describeHover(sim, selection);
    if (label === this.label) return;
    this.label = label;
    this.show(label);
  }
}

/** For example "Poison 4, Soaked". */
function describeStatuses(statuses: StatusState): string {
  const parts = STATUS_KINDS.flatMap((kind) => {
    const stacks = getStacks(statuses, kind);
    if (stacks === 0) return [];
    const { name, maxStacks } = STATUS_SPECS[kind];
    return [maxStacks > 1 ? `${name} ${stacks}` : name];
  });
  if (statuses.frozenMs > 0) parts.unshift('Frozen');
  if (statuses.steamMs > 0) parts.push('Steamed');
  return parts.length > 0 ? `  ${parts.join(', ')}` : '';
}

function describeHover(sim: RunSim, selection: BoardSelection): string {
  const { state } = sim;
  const enemy = state.enemies.find(
    (e) => e.uid === selection.hoveredEnemyUid && e.hp > 0,
  );
  if (enemy) {
    const spec = ENEMY_SPECIES[enemy.speciesId];
    const traits = getEnemyTraits(spec)
      .filter((t) => t.id !== 'ground')
      .map((t) => t.label);
    const trait = traits.join(', ') || spec.roleLabel;
    return `${spec.name}  HP ${Math.ceil(enemy.hp)}/${enemy.maxHp}  [${trait}]${describeStatuses(enemy.statuses)}`;
  }

  const unit = findUnit(state, selection.hoveredUnitUid);
  if (unit) {
    const { data } = unit;
    const spec = POKEMON_SPECIES[data.speciesId];
    const trait = data.fainted
      ? 'Fainted'
      : `${spec.pokeClass} · Range ${getUnitRange(sim, unit)}`;
    return `${spec.name}  HP ${Math.ceil(data.hp)}/${data.maxHp}  [${trait}]`;
  }

  const structure = findStructure(state, selection.hoveredStructureUid);
  if (!structure) return '';
  const { data } = structure;
  const spec = STRUCTURE_SPECS[data.kind];
  const trait = data.ruined
    ? '  [Ruined]'
    : spec.blocksGround
      ? ''
      : spec.consumable
        ? '  [Trap]'
        : '  [Support]';
  return `${spec.name}  HP ${Math.ceil(data.hp)}/${data.maxHp}${trait}`;
}
