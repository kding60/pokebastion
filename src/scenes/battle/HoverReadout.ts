import Phaser from 'phaser';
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
import type { BoardSelection } from './selection';

/** One line in the corner naming whatever the pointer is over. */
export class HoverReadout {
  private readonly container: Phaser.GameObjects.Container;
  private readonly background: Phaser.GameObjects.Rectangle;
  private readonly text: Phaser.GameObjects.Text;
  private label = '';

  constructor(scene: Phaser.Scene) {
    this.background = scene.add
      .rectangle(0, 0, 120, 24, 0x020617, 0.86)
      .setOrigin(0, 1)
      .setStrokeStyle(1, 0x334155, 0.95);
    this.text = scene.add
      .text(8, -5, '', {
        fontFamily: 'monospace',
        fontSize: '12px',
        color: '#f8fafc',
      })
      .setOrigin(0, 1);
    this.container = scene.add
      .container(10, scene.scale.height - 10, [this.background, this.text])
      .setDepth(100)
      .setScrollFactor(0)
      .setVisible(false);
  }

  setBottom(screenHeight: number): void {
    this.container.setPosition(10, screenHeight - 10);
  }

  refresh(sim: RunSim, selection: BoardSelection): void {
    const isBusy =
      selection.tool ||
      selection.aimingUltUnitUid ||
      selection.movingStructureUid;
    const label = isBusy ? '' : describeHover(sim, selection);
    if (label === this.label) return;
    this.label = label;
    this.container.setVisible(label !== '');
    if (!label) return;
    this.text.setText(label);
    this.background.setSize(Math.max(120, Math.ceil(this.text.width) + 16), 24);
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
    const trait =
      spec.movementType === 'fly'
        ? 'Fly'
        : spec.movementType === 'burrow'
          ? 'Burrow'
          : spec.wallDmgMult > 1
            ? 'Wall-Breaker'
            : spec.roleLabel;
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
