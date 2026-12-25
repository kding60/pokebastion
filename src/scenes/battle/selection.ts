import type { GridPoint } from '../../engine/pathfinding';
import type { StructureKind } from '../../types';

/** What the player is pointing at or has picked up. Never part of the run. */
export interface BoardSelection {
  tool: StructureKind | null;
  unitUid: string | null;
  structureUid: string | null;
  movingStructureUid: string | null;
  aimingUltUnitUid: string | null;
  hoverTile: GridPoint | null;
  hoveredUnitUid: string | null;
  hoveredEnemyUid: string | null;
  hoveredStructureUid: string | null;
}

export function createSelection(): BoardSelection {
  return {
    tool: null,
    unitUid: null,
    structureUid: null,
    movingStructureUid: null,
    aimingUltUnitUid: null,
    hoverTile: null,
    hoveredUnitUid: null,
    hoveredEnemyUid: null,
    hoveredStructureUid: null,
  };
}

/** Drops every pick but keeps the hover, which follows the pointer. */
export function clearPicks(selection: BoardSelection): void {
  selection.tool = null;
  selection.unitUid = null;
  selection.structureUid = null;
  selection.movingStructureUid = null;
  selection.aimingUltUnitUid = null;
}

export function clearHover(selection: BoardSelection): void {
  selection.hoverTile = null;
  selection.hoveredUnitUid = null;
  selection.hoveredEnemyUid = null;
  selection.hoveredStructureUid = null;
}
