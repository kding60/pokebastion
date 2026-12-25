import { ENEMY_SPECIES } from '../../data/pokemon';
import { GRID_COLS, GRID_ROWS } from '../../types';
import type { GridPoint } from '../pathfinding';
import { getEnemySpawnStats, isSpecialEnemy } from '../rules';
import { initBoss } from './bosses';
import { FINAL_RUSH_AFTER_MS } from './constants';
import { computeEnemyPath, invalidateEnemyPaths } from './enemies';
import { tileCenterX, tileCenterY } from './geometry';
import { currentWaveDef, nextUid, setStatus } from './state';
import { createDot } from './statuses';
import type { SimContext, SimEnemy, SpawnEntry } from './types';

/**
 * Schedules the wave. Groups run on their own delays and overlap; within a
 * group, enemies alternate between the open portals.
 */
export function buildSpawnQueue(sim: SimContext): void {
  const { state } = sim;
  const { portals } = state;
  const queue: SpawnEntry[] = [];
  const cellCounters = new Array<number>(Math.max(1, portals.length)).fill(0);

  (currentWaveDef(state)?.spawns ?? []).forEach((group, groupIdx) => {
    for (let i = 0; i < group.count; i++) {
      const portalIdx = (groupIdx + i) % Math.max(1, portals.length);
      const portal = portals[portalIdx];
      const cellIdx = cellCounters[portalIdx]++;
      queue.push({
        spawnAtMs: (group.delayMs ?? 0) + i * group.intervalMs,
        speciesId: group.speciesId,
        point: portal
          ? portal.cells[cellIdx % portal.cells.length]
          : { gx: 0, gy: Math.floor(GRID_ROWS / 2) },
        isBoss: Boolean(group.isBoss),
      });
    }
  });

  state.spawnQueue = queue.sort((a, b) => a.spawnAtMs - b.spawnAtMs);
  state.spawnQueueIndex = 0;
  state.isFinalRush = false;
}

/** Ends stalemates: see `FINAL_RUSH_AFTER_MS`. */
export function updateFinalRush(sim: SimContext): void {
  const { state } = sim;
  const lastSpawn = state.spawnQueue[state.spawnQueue.length - 1];
  if (
    state.isFinalRush ||
    !lastSpawn ||
    state.waveElapsedMs < lastSpawn.spawnAtMs + FINAL_RUSH_AFTER_MS
  ) {
    return;
  }
  state.isFinalRush = true;
  invalidateEnemyPaths(state);
  setStatus(sim, 'The last enemies ignore your team and rush the Core!');
}

export function processSpawnQueue(sim: SimContext): void {
  const { state } = sim;
  while (state.spawnQueueIndex < state.spawnQueue.length) {
    const next = state.spawnQueue[state.spawnQueueIndex];
    if (next.spawnAtMs > state.waveElapsedMs) return;
    state.spawnQueueIndex += 1;
    spawnEnemy(sim, next.speciesId, next.point, next.isBoss);
  }
}

export function spawnEnemy(
  sim: SimContext,
  speciesId: string,
  point: GridPoint,
  isBoss = false,
): SimEnemy | null {
  const { state } = sim;
  const wave = currentWaveDef(state);
  const stats = getEnemySpawnStats(
    { speciesId, isBoss },
    wave ?? { wave: state.wave },
    state.difficulty,
  );
  if (!stats) return null;
  const enemy: SimEnemy = {
    uid: nextUid(state, 'enemy'),
    speciesId,
    isBoss,
    x: tileCenterX(point.gx),
    y: tileCenterY(point.gy),
    gx: point.gx,
    gy: point.gy,
    ...stats,
    hp: stats.maxHp,
    facingDir: point.gx < GRID_COLS / 2 ? 2 : 6,
    attackCooldownMs: 0,
    burn: createDot(),
    poison: createDot(),
    slowTimerMs: 0,
    stunTimerMs: 0,
    path: [],
    targetWallUid: null,
    aggroUnitUid: null,
    repathTimerMs: 0,
    boss: null,
  };
  state.enemies.push(enemy);
  if (isBoss && wave?.bossId) initBoss(sim, enemy, wave.bossId);
  computeEnemyPath(sim, enemy);

  if (
    isSpecialEnemy(ENEMY_SPECIES[speciesId]) &&
    !state.seenSpecialEnemies.has(speciesId)
  ) {
    state.seenSpecialEnemies.add(speciesId);
    sim.emit({ type: 'enemy-introduced', speciesId });
  }
  return enemy;
}
