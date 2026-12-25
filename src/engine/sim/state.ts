import { createGridForMap } from '../../data/maps';
import {
  ENEMY_SPECIES,
  POKEMON_SPECIES,
  INITIAL_ACTIVE_IDS,
  STARTER_UNLOCKED_IDS,
  STRUCTURE_SPECS,
} from '../../data/pokemon';
import {
  getWavesForRun,
  RUN_DIFFICULTY_BY_ID,
  type RunDifficultySpec,
  type WaveDefinition,
} from '../../data/waves';
import type {
  EnemySpecies,
  PokemonSubclass,
  RunDifficulty,
  TileKind,
} from '../../types';
import { isNoBuildTile } from '../pathfinding';
import { getPotentialBonuses } from '../progression';
import { canUnitEnterWater, isFlyingSpecies } from '../rules';
import { getUnlockedIds, type PlayerSave } from '../save';
import { INITIAL_AP, MAX_AP } from './constants';
import { createEffectRuntime } from './effectState';
import { chebyshevDist, keyOf } from './geometry';
import type {
  RunState,
  SimContext,
  SimEnemy,
  SimStructure,
  SimUnit,
} from './types';

/** New players start from the recommended team; anyone else picks their own. */
function defaultDraft(save: PlayerSave): string[] {
  const unlocked = getUnlockedIds(save);
  const hasOnlyStarters = unlocked.every((id) =>
    STARTER_UNLOCKED_IDS.includes(id),
  );
  return hasOnlyStarters
    ? INITIAL_ACTIVE_IDS.filter((id) => unlocked.includes(id))
    : [];
}

export function createRunState(
  mapId: string,
  difficulty: RunDifficulty,
  save: PlayerSave,
  tiles: TileKind[][] = createGridForMap(mapId),
): RunState {
  return {
    phase: 'HOME',
    mapId,
    difficulty,
    tiles,
    waves: [],
    wave: 1,
    maxWaves: 0,
    waveElapsedMs: 0,
    coreHp: 0,
    coreMaxHp: 0,
    gold: 0,
    ap: INITIAL_AP,
    maxAp: MAX_AP,
    kills: 0,
    portals: [],
    units: [],
    reserveIds: [],
    draftIds: defaultDraft(save),
    structures: [],
    enemies: [],
    hazards: [],
    projectiles: [],
    spawnQueue: [],
    spawnQueueIndex: 0,
    isFinalRush: false,
    passiveHazardTimerMs: 0,
    auraRegenTimerMs: 0,
    supportTimerMs: 0,
    artifacts: [],
    upgrades: [],
    heldItemInventory: [],
    rewardChoices: [],
    rewardRerollsUsed: 0,
    shopOfferItemIds: [],
    shopPurchasedItemIds: new Set(),
    shopRerollsUsed: 0,
    lastRunReward: null,
    effects: createEffectRuntime(),
    statusMessage: '',
    statusSeq: 0,
    seenSpecialEnemies: new Set(),
    nextUid: 1,
    revision: 0,
  };
}

/** Loads wave list, Core HP and starting gold for the selected difficulty. */
export function applyDifficulty(
  state: RunState,
  wavesOverride?: WaveDefinition[],
): void {
  const diff = RUN_DIFFICULTY_BY_ID[state.difficulty];
  state.waves = wavesOverride ?? getWavesForRun(state.mapId, state.difficulty);
  state.maxWaves = state.waves.length;
  state.coreMaxHp = diff.coreMaxHp;
  state.coreHp = diff.coreMaxHp;
  state.gold = diff.startingGold;
}

export function setStatus(sim: SimContext, message: string): void {
  sim.state.statusMessage = message;
  sim.state.statusSeq += 1;
  sim.emit({ type: 'status', message });
}

export function nextUid(state: RunState, prefix: string): string {
  return `${prefix}_${state.nextUid++}`;
}

export function difficultyOf(state: RunState): RunDifficultySpec {
  return RUN_DIFFICULTY_BY_ID[state.difficulty];
}

export function currentWaveDef(state: RunState): WaveDefinition | undefined {
  return state.waves[state.wave - 1];
}

export function enemySpec(enemy: SimEnemy): EnemySpecies {
  return ENEMY_SPECIES[enemy.speciesId];
}

export function speciesName(speciesId: string): string {
  return POKEMON_SPECIES[speciesId]?.name ?? speciesId;
}

export function potentialOf(sim: SimContext, speciesId: string): number {
  return sim.save.pokemon[speciesId]?.mastery ?? 0;
}

export function subclassOf(speciesId: string): PokemonSubclass | undefined {
  return POKEMON_SPECIES[speciesId]?.subclass;
}

/** The unit's active 5-star subclass passive, if it has one. */
export function passiveOf(
  sim: SimContext,
  unit: SimUnit,
): PokemonSubclass | null {
  const potential = potentialOf(sim, unit.data.speciesId);
  if (potential < 5) return null;
  return getPotentialBonuses(potential, subclassOf(unit.data.speciesId))
    .subclassPassive;
}

export function findUnit(
  state: RunState,
  uid: string | null | undefined,
): SimUnit | undefined {
  return uid ? state.units.find((u) => u.data.uid === uid) : undefined;
}

export function findStructure(
  state: RunState,
  uid: string | null | undefined,
): SimStructure | undefined {
  return uid ? state.structures.find((s) => s.data.uid === uid) : undefined;
}

export function getUnitAt(
  state: RunState,
  gx: number,
  gy: number,
): SimUnit | undefined {
  return state.units.find((u) => u.data.gx === gx && u.data.gy === gy);
}

export function getStructureAt(
  state: RunState,
  gx: number,
  gy: number,
): SimStructure | undefined {
  return state.structures.find((s) => s.data.gx === gx && s.data.gy === gy);
}

export function isStanding(structure: SimStructure): boolean {
  return !structure.data.ruined && structure.data.hp > 0;
}

export function isBlockingWall(structure: SimStructure): boolean {
  return (
    isStanding(structure) && STRUCTURE_SPECS[structure.data.kind].blocksGround
  );
}

export function getBlockedWallKeys(state: RunState): Set<string> {
  const blocked = new Set<string>();
  for (const s of state.structures) {
    if (isBlockingWall(s)) blocked.add(keyOf(s.data.gx, s.data.gy));
  }
  return blocked;
}

export function getFlyingUnitKeys(state: RunState): Set<string> {
  const keys = new Set<string>();
  for (const { data } of state.units) {
    if (data.fainted || data.hp <= 0) continue;
    if (isFlyingSpecies(data.speciesId, POKEMON_SPECIES[data.speciesId])) {
      keys.add(keyOf(data.gx, data.gy));
    }
  }
  return keys;
}

export function isAdjacentToAnyStructure(
  state: RunState,
  gx: number,
  gy: number,
): boolean {
  return state.structures.some(
    (s) => !s.data.ruined && chebyshevDist(s.data.gx, s.data.gy, gx, gy) <= 1,
  );
}

export function isValidBuildTile(
  state: RunState,
  gx: number,
  gy: number,
): boolean {
  return (
    !isNoBuildTile(gx, gy, state.tiles, state.portals) &&
    !getStructureAt(state, gx, gy) &&
    !getUnitAt(state, gx, gy)
  );
}

export function isValidUnitTile(
  state: RunState,
  gx: number,
  gy: number,
  speciesId?: string,
): boolean {
  const allowWater = speciesId
    ? canUnitEnterWater(speciesId, POKEMON_SPECIES[speciesId])
    : false;
  if (isNoBuildTile(gx, gy, state.tiles, state.portals, allowWater)) {
    return false;
  }
  if (getUnitAt(state, gx, gy)) return false;
  if (
    state.units.some(
      (u) =>
        !u.data.fainted && u.moveTarget?.gx === gx && u.moveTarget?.gy === gy,
    )
  ) {
    return false;
  }
  const struct = getStructureAt(state, gx, gy);
  return (
    !struct ||
    struct.data.ruined ||
    struct.data.kind === 'honey_trap' ||
    struct.data.kind === 'barrel'
  );
}
