import { CORE_CELLS, createBaseGrid, inBounds } from '../engine/pathfinding';
import { GRID_COLS, GRID_ROWS, MapDifficulty, TileKind } from '../types';

export interface MapSpec {
  id: string;
  name: string;
  difficulty: MapDifficulty;
  desc: string;
  previewImage?: string;
  comingSoon?: boolean;
  waterTiles?: Array<[number, number]>;
  treeTiles?: Array<[number, number]>;
  useDefaultLayout?: boolean;
}

export const MAP_CATALOG: MapSpec[] = [
  {
    id: 'viridian_outpost',
    name: 'Viridian Outpost',
    difficulty: 'Beginner',
    desc: 'Balanced forest clearing with twin moats and wide building lanes around the Pokémon Center.',
    previewImage: 'assets/maps/viridian_outpost.jpg',
    useDefaultLayout: true,
  },
];

export const MAP_BY_ID: Record<string, MapSpec> = Object.fromEntries(
  MAP_CATALOG.map((m) => [m.id, m]),
);

export function createGridForMap(mapId: string): TileKind[][] {
  const spec = MAP_BY_ID[mapId];
  if (!spec || spec.useDefaultLayout) {
    return createBaseGrid();
  }

  const grid: TileKind[][] = Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLS }, (): TileKind => 'grass'),
  );

  for (const [gx, gy] of spec.waterTiles ?? []) {
    if (inBounds(gx, gy)) {
      grid[gy][gx] = 'water';
    }
  }
  for (const [gx, gy] of spec.treeTiles ?? []) {
    if (inBounds(gx, gy)) {
      grid[gy][gx] = 'tree';
    }
  }
  for (const c of CORE_CELLS) {
    grid[c.gy][c.gx] = 'core';
  }

  return grid;
}
