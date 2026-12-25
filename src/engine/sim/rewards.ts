import { getEvolutionTargets } from '../../data/evolutions';
import type { BuildTag, RewardOption } from '../../types';
import { getUnlockShardCost, RECRUIT_SHARDS } from '../progression';
import {
  countTeamBuildTags,
  type EvolvableUnit,
  generateRewardChoices,
  getRewardRerollCost,
  MAX_ACTIVE_UNITS,
  MAX_RESERVE_UNITS,
} from '../rules';
import { addShardsToSpecies } from '../save';
import { evolveUnit, findDeployTile } from './squadCommands';
import { nextUid, setStatus, speciesName } from './state';
import { recalcAllMaxHp } from './stats';
import type { SimContext } from './types';
import { spawnUnit } from './units';
import { advanceToNextPrep } from './wave';

export function rollRewardChoices(
  sim: SimContext,
  excludeRewardIds?: ReadonlySet<string>,
): RewardOption[] {
  const { state, rng } = sim;
  const evolvableUnits: EvolvableUnit[] = [];
  for (const { data } of state.units) {
    const targets = getEvolutionTargets(data.speciesId);
    if (targets.length === 0) continue;
    evolvableUnits.push({
      uid: data.uid,
      speciesId: data.speciesId,
      targetSpeciesId: targets[Math.floor(rng() * targets.length)],
    });
  }
  return generateRewardChoices({
    ownedSpeciesIds: new Set([
      ...state.units.map((u) => u.data.speciesId),
      ...state.reserve.map((r) => r.speciesId),
    ]),
    ownedUpgrades: state.upgrades,
    ownedArtifacts: state.artifacts,
    rng,
    wave: state.wave,
    maxWaves: state.maxWaves,
    canRecruit:
      state.units.length < MAX_ACTIVE_UNITS ||
      state.reserve.length < MAX_RESERVE_UNITS,
    evolvableUnits,
    excludeRewardIds,
    teamTags: Object.keys(
      countTeamBuildTags({
        units: state.units.map((u) => u.data),
        artifacts: state.artifacts,
        upgrades: state.upgrades,
      }),
    ) as BuildTag[],
  });
}

export function rerollRewards(sim: SimContext): boolean {
  const { state } = sim;
  if (state.phase !== 'REWARD') return false;
  const cost = getRewardRerollCost(state.rewardRerollsUsed, state.wave);
  if (state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to reroll rewards.`);
    return false;
  }
  state.gold -= cost;
  state.rewardRerollsUsed += 1;
  const shown = new Set(state.rewardChoices.map((c) => c.id));
  state.rewardChoices = rollRewardChoices(sim, shown);
  setStatus(sim, `Rerolled wave rewards (-₽${cost}).`);
  return true;
}

export function pickReward(sim: SimContext, rewardId: string): boolean {
  const { state } = sim;
  if (state.phase !== 'REWARD') return false;
  const choice = state.rewardChoices.find((r) => r.id === rewardId);
  if (!choice) return false;

  let detail = '';
  if (choice.kind === 'upgrade') {
    state.upgrades.push(choice.id);
    recalcAllMaxHp(sim);
  } else if (choice.kind === 'artifact') {
    state.artifacts.push(choice.id);
    recalcAllMaxHp(sim);
  } else if (choice.kind === 'recruit' && choice.speciesId) {
    detail = recruit(sim, choice.speciesId);
  } else if (choice.kind === 'evolve') {
    if (choice.unitUid && choice.targetSpeciesId) {
      evolveUnit(sim, choice.unitUid, choice.targetSpeciesId);
    }
  } else if (choice.kind === 'item' && choice.itemId) {
    state.heldItemInventory.push(choice.itemId);
  }

  state.rewardChoices = [];
  advanceToNextPrep(sim, `Picked ${choice.title}${detail}.`);
  return true;
}

/** Deploys the recruit if there is room, else benches it. */
function recruit(sim: SimContext, speciesId: string): string {
  const { state } = sim;
  const tile =
    state.units.length < MAX_ACTIVE_UNITS
      ? findDeployTile(state, speciesId)
      : null;
  let detail = '';
  if (tile) {
    spawnUnit(sim, speciesId, tile.gx, tile.gy);
    detail = ' (auto-deployed)';
  } else if (
    !state.reserve.some((r) => r.speciesId === speciesId) &&
    state.reserve.length < MAX_RESERVE_UNITS
  ) {
    state.reserve.push({
      uid: nextUid(state, 'reserve'),
      speciesId,
      branchId: null,
      hpRatio: 1,
      fainted: false,
    });
  }
  return `${detail} (${awardRecruitShards(sim, speciesId)})`;
}

function awardRecruitShards(sim: SimContext, speciesId: string): string {
  const { save } = sim;
  const gain = addShardsToSpecies(save, speciesId, RECRUIT_SHARDS);
  sim.emit({ type: 'save-changed' });
  if (gain.universalShardsAdded > 0) {
    return `+${gain.universalShardsAdded} Universal Shards`;
  }
  const label = `+${gain.speciesShardsAdded} ${speciesName(speciesId)} Shards`;
  const entry = save.pokemon[speciesId];
  if (entry?.unlocked) return label;
  const total = entry?.shards ?? 0;
  const cost = getUnlockShardCost(speciesId);
  return total >= cost
    ? `${label} (${total}/${cost} — Ready to unlock in Pokédex!)`
    : `${label} (${total}/${cost})`;
}
