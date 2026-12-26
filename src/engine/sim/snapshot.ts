import type { ActiveUnit, GameSnapshot, UnitStatusBadge } from '../../types';
import { DRAFT_BUDGET, getShopRerollCost } from '../rules';
import { buildPokemonProgressMap, getUnlockedIds } from '../save';
import { computeLiveStats } from './stats';
import type { RunState, SimContext, SimUnit } from './types';
import { getClosingPortal } from '../pathfinding';

/** Snapshot fields that belong to the UI session rather than to the run. */
export type UiSnapshotKeys =
  | 'speedMult'
  | 'paused'
  | 'slowMo'
  | 'muted'
  | 'screenShakeEnabled'
  | 'selectedTool'
  | 'movingStructureUid'
  | 'selectedUnitUid'
  | 'selectedStructureUid'
  | 'aimingUltUnitUid';

export type RunSnapshot = Omit<GameSnapshot, UiSnapshotKeys>;

function snapshotUnit(sim: SimContext, unit: SimUnit): ActiveUnit {
  const badges: UnitStatusBadge[] = [];
  const live = computeLiveStats(sim, unit, badges);
  return {
    ...unit.data,
    heldItems: [...unit.data.heldItems],
    effectiveAtk: live.atk,
    effectiveDef: live.def,
    effectiveRange: live.range,
    effectiveAttackIntervalMs: live.attackIntervalMs,
    statusBadges: badges,
  };
}

/** Enemies of the running wave still to spawn, in order of appearance. */
function countPendingSpawns(state: RunState): GameSnapshot['pendingSpawns'] {
  if (state.phase !== 'COMBAT') return undefined;
  const counts = new Map<string, number>();
  for (let i = state.spawnQueueIndex; i < state.spawnQueue.length; i++) {
    const { speciesId } = state.spawnQueue[i];
    counts.set(speciesId, (counts.get(speciesId) ?? 0) + 1);
  }
  return Array.from(counts, ([speciesId, count]) => ({ speciesId, count }));
}

export function buildRunSnapshot(sim: SimContext): RunSnapshot {
  const { state, save } = sim;
  const closingId = getClosingPortal(state.wave, state.portals)?.id;
  return {
    phase: state.phase,
    wave: state.wave,
    maxWaves: state.maxWaves,
    waveElapsedMs: state.waveElapsedMs,
    coreHp: Math.max(0, Math.round(state.coreHp)),
    coreMaxHp: state.coreMaxHp,
    gold: state.gold,
    ap: state.ap,
    maxAp: state.maxAp,
    kills: state.kills,
    activeUnits: state.units.map((u) => snapshotUnit(sim, u)),
    reserve: state.reserve.map((r) => ({ ...r })),
    draftIds: [...state.draftIds],
    unlockedIds: getUnlockedIds(save),
    selectedMapId: state.mapId,
    selectedDifficulty: state.difficulty,
    draftBudget: DRAFT_BUDGET,
    heldItemInventory: [...state.heldItemInventory],
    shopOfferItemIds: [...state.shopOfferItemIds],
    shopPurchasedItemIds: [...state.shopPurchasedItemIds],
    shopRerollCost: getShopRerollCost(state.shopRerollsUsed, state.wave),
    lastRunReward: state.lastRunReward,
    pendingSpawns: countPendingSpawns(state),
    portals: state.portals.map(({ id, side }) => ({
      id,
      side,
      closing: id === closingId,
    })),
    structures: state.structures.map((s) => ({ ...s.data })),
    artifacts: [...state.artifacts],
    upgrades: [...state.upgrades],
    rewardChoices: state.rewardChoices.map((r) => ({ ...r })),
    rewardRerollsUsed: state.rewardRerollsUsed,
    statusMessage: state.statusMessage,
    statusSeq: state.statusSeq,
    pokemonProgress: buildPokemonProgressMap(save),
    universalShards: save.universalShards ?? 0,
    eggs: {
      common: save.eggs?.common ?? 0,
      rare: save.eggs?.rare ?? 0,
      master: save.eggs?.master ?? 0,
    },
    pityWins: save.pityWins ?? 0,
    achievements: [...(save.achievements ?? [])],
    clearedMaps: [...(save.clearedMaps ?? [])],
    clearedDifficulties: [...(save.clearedDifficulties ?? [])],
    eggProgress: save.eggProgress ?? 0,
  };
}
