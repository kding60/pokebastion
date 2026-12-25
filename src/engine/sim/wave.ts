import { isNewAct } from '../../data/waves';
import { applyRunDefeatRewards, applyRunVictoryRewards } from '../save';
import {
  getBossCoreRepair,
  getWaveClearGold,
  pickShopItemIds,
  SHOP_OFFER_COUNT,
  WAVE_AP_RECOVERY,
} from '../rules';
import { computeStartingUlt } from '../combat';
import {
  getClosingPortal,
  rollWavePortals,
  rotateWavePortals,
} from '../pathfinding';
import { gainAp, healUnit } from './damage';
import { endWaveHazards } from './hazards';
import { rollRewardChoices } from './rewards';
import { buildSpawnQueue } from './spawning';
import { currentWaveDef, potentialOf, setStatus } from './state';
import { recalcAllMaxHp } from './stats';
import type { RunState, SimContext } from './types';
import { settleUnits } from './units';

export function startWave(sim: SimContext): boolean {
  const { state } = sim;
  if (state.phase !== 'PREP') return false;
  state.phase = 'COMBAT';
  state.waveElapsedMs = 0;
  state.supportTimerMs = 0;
  state.projectiles = [];
  for (const unit of state.units) {
    const { data } = unit;
    data.damageDealt = 0;
    data.damageTaken = 0;
    data.healingDone = 0;
    unit.movedSinceAttack = false;
    unit.cursedByUid = null;
    unit.oranUsedThisWave = false;
    unit.focusSashUsedThisWave = false;
    unit.invulnTimerMs = 0;
    unit.weaknessPolicyTimerMs = 0;
    unit.leftoversTimerMs = 0;
    unit.shield.hp = 0;
    if (data.heldItems.includes('quick_claw')) data.attackCooldownMs = 0;
    data.ult = Math.max(
      data.ult,
      computeStartingUlt(data.ultMax, potentialOf(sim, data.speciesId)),
    );
  }
  buildSpawnQueue(sim);
  sim.emit({ type: 'wave-started', wave: state.wave });
  setStatus(
    sim,
    `${currentWaveDef(state)?.title ?? `Wave ${state.wave}`} begun!`,
  );
  sim.hooks.onWaveStart(sim);
  return true;
}

export function isWaveCleared(state: RunState): boolean {
  return (
    state.spawnQueueIndex >= state.spawnQueue.length &&
    state.enemies.length === 0
  );
}

export function completeWave(sim: SimContext): void {
  const { state } = sim;
  settleField(sim);
  endWaveHazards(sim);
  const hasAsh = state.artifacts.includes('sacred_ash');
  for (const unit of state.units) {
    const { data } = unit;
    unit.invulnTimerMs = 0;
    unit.weaknessPolicyTimerMs = 0;
    unit.leftoversTimerMs = 0;
    unit.shield.hp = 0;
    if (data.fainted && hasAsh) {
      data.fainted = false;
      data.hp = Math.max(1, Math.round(data.maxHp * 0.5));
    }
    if (data.heldItems.includes('leftovers')) {
      const amount = Math.max(1, Math.round(data.maxHp * 0.15));
      healUnit(sim, unit, amount, unit, 'regen');
    }
  }
  const clearGold =
    getWaveClearGold(state.wave, state.difficulty) +
    (state.artifacts.includes('amulet_coin_relic') ? 50 : 0);
  state.gold += clearGold;
  gainAp(sim, WAVE_AP_RECOVERY);
  sim.hooks.onWaveEnd(sim);
  sim.emit({ type: 'wave-cleared', wave: state.wave });

  if (state.wave >= state.maxWaves) {
    winRun(sim);
    return;
  }
  const repaired = currentWaveDef(state)?.bossId
    ? getBossCoreRepair(state.coreHp, state.coreMaxHp)
    : 0;
  state.coreHp += repaired;
  state.rewardRerollsUsed = 0;
  state.rewardChoices = rollRewardChoices(sim);
  state.phase = 'REWARD';
  setStatus(
    sim,
    `Wave ${state.wave} cleared! +₽${clearGold}, +${WAVE_AP_RECOVERY} AP.` +
      (repaired > 0 ? ` The Core recovers ${repaired} HP.` : '') +
      ' Choose a reward.',
  );
}

/** Stops walks, shots and curses when combat ends either way. */
function settleField(sim: SimContext): void {
  settleUnits(sim);
  sim.state.projectiles = [];
  for (const unit of sim.state.units) unit.cursedByUid = null;
}

function squadSpeciesIds(state: RunState): string[] {
  return Array.from(
    new Set([
      ...state.draftIds,
      ...state.units.map((u) => u.data.speciesId),
      ...state.reserve.map((r) => r.speciesId),
    ]),
  );
}

function winRun(sim: SimContext): void {
  const { state } = sim;
  state.phase = 'VICTORY';
  const reward = applyRunVictoryRewards(sim.save, {
    mapId: state.mapId,
    difficulty: state.difficulty,
    squadSpeciesIds: squadSpeciesIds(state),
    units: state.units.map((u) => u.data),
    coreHp: Math.max(0, Math.round(state.coreHp)),
    coreMaxHp: state.coreMaxHp,
    rng: sim.rng,
  });
  state.lastRunReward = reward;
  sim.emit({ type: 'save-changed' });
  sim.emit({ type: 'victory' });
  const { common, rare, master } = reward.eggsEarned;
  const eggs = common + rare + master;
  setStatus(
    sim,
    `Victory! The Bastion Core survived all ${state.maxWaves} waves.` +
      (eggs > 0 ? ` Earned ${eggs} egg${eggs > 1 ? 's' : ''}!` : ''),
  );
}

export function loseRun(
  sim: SimContext,
  message = 'Defeat! The Bastion Core was destroyed.',
): void {
  const { state } = sim;
  settleField(sim);
  state.phase = 'DEFEAT';
  state.lastRunReward = applyRunDefeatRewards(sim.save, {
    waveReached: state.wave,
    maxWaves: state.maxWaves,
    difficulty: state.difficulty,
    squadSpeciesIds: squadSpeciesIds(state),
  });
  sim.emit({ type: 'save-changed' });
  sim.emit({ type: 'defeat', wave: state.wave });
  setStatus(sim, message);
}

/** The player gives up. Pays the same as losing on this wave. */
export function abandonRun(sim: SimContext): boolean {
  const { phase, wave } = sim.state;
  if (phase !== 'PREP' && phase !== 'COMBAT' && phase !== 'REWARD') {
    return false;
  }
  loseRun(sim, `Run abandoned on wave ${wave}.`);
  return true;
}

/** Opens PREP for the current wave: fresh portals and a restocked shop. */
export function enterFirstPrep(sim: SimContext, message: string): void {
  const { state } = sim;
  state.phase = 'PREP';
  state.portals = rollWavePortals(state.wave, state.tiles, [], sim.rng);
  restockShop(sim);
  setStatus(sim, message);
}

export function advanceToNextPrep(sim: SimContext, prefix: string): void {
  const { state } = sim;
  const prevIds = new Set(state.portals.map((p) => p.id));
  state.wave += 1;
  state.phase = 'PREP';
  state.portals = rotateWavePortals(
    state.wave,
    state.portals,
    state.tiles,
    state.structures.map((s) => s.data),
    sim.rng,
  );
  // Structures grow with the act, see `getStructurePower`.
  if (isNewAct(state.wave)) recalcAllMaxHp(sim);
  restockShop(sim);

  const added = state.portals.find((p) => !prevIds.has(p.id));
  const fading = getClosingPortal(state.wave, state.portals);
  const hint = added
    ? ` New ${added.side} portal opened!`
    : fading
      ? ` The ${fading.side} portal closes after this wave.`
      : isNewAct(state.wave + 1)
        ? ' Another portal opens after this wave.'
        : '';
  setStatus(sim, `${prefix} Prepare for Wave ${state.wave}!${hint}`);
}

export function restockShop(sim: SimContext): void {
  sim.state.shopRerollsUsed = 0;
  rollShopOffers(sim);
}

/** Rolls new offers. A reroll passes the current ones to change every slot. */
export function rollShopOffers(
  sim: SimContext,
  excludeIds: readonly string[] = [],
): void {
  const { state } = sim;
  state.shopPurchasedItemIds.clear();
  state.shopOfferItemIds = pickShopItemIds(
    sim.rng,
    SHOP_OFFER_COUNT,
    state.wave,
    state.maxWaves,
    excludeIds,
  );
}
