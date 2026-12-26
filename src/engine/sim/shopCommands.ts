import { getEvolutionTargets } from '../../data/evolutions';
import { HELD_ITEMS } from '../../data/pokemon';
import { getShopRerollCost, MAX_HELD_ITEMS, RARE_CANDY_COST } from '../rules';
import { evolveUnit } from './squadCommands';
import { findUnit, setStatus, speciesName } from './state';
import { recalcUnitMaxHp } from './stats';
import type { SimContext } from './types';
import { rollShopOffers } from './wave';

function requirePrep(sim: SimContext): boolean {
  if (sim.state.phase === 'PREP') return true;
  setStatus(sim, 'The shop and held items are only available during Prep.');
  return false;
}

export function buyHeldItem(sim: SimContext, itemId: string): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const item = HELD_ITEMS[itemId];
  if (!item || !state.shopOfferItemIds.includes(itemId)) return false;
  if (state.shopPurchasedItemIds.has(itemId)) {
    setStatus(sim, `${item.name} is sold out in this shop.`);
    return false;
  }
  if (state.gold < item.cost) {
    setStatus(sim, `Need ₽${item.cost} to buy ${item.name}.`);
    return false;
  }
  state.gold -= item.cost;
  state.heldItemInventory.push(itemId);
  state.shopPurchasedItemIds.add(itemId);
  setStatus(sim, `Purchased ${item.name} for ₽${item.cost}.`);
  return true;
}

export function rerollShop(sim: SimContext): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const cost = getShopRerollCost(state.shopRerollsUsed, state.wave);
  if (state.gold < cost) {
    setStatus(sim, `Need ₽${cost} to restock the shop.`);
    return false;
  }
  state.gold -= cost;
  state.shopRerollsUsed += 1;
  rollShopOffers(sim, state.shopOfferItemIds);
  setStatus(sim, `Restocked the shop (-₽${cost}).`);
  return true;
}

export function buyRareCandy(
  sim: SimContext,
  unitUid: string,
  targetSpeciesId: string,
): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const unit = findUnit(state, unitUid);
  if (!unit) return false;
  if (!getEvolutionTargets(unit.data.speciesId).includes(targetSpeciesId)) {
    return false;
  }
  if (state.gold < RARE_CANDY_COST) {
    setStatus(sim, `Need ₽${RARE_CANDY_COST} to buy Rare Candy.`);
    return false;
  }
  const fromName = speciesName(unit.data.speciesId);
  if (!evolveUnit(sim, unitUid, targetSpeciesId)) return false;
  state.gold -= RARE_CANDY_COST;
  setStatus(
    sim,
    `${fromName} evolved into ${speciesName(targetSpeciesId)} using Rare Candy (-₽${RARE_CANDY_COST})!`,
  );
  return true;
}

export function equipItem(
  sim: SimContext,
  unitUid: string,
  itemId: string,
): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const unit = findUnit(state, unitUid);
  if (!unit || unit.data.heldItems.length >= MAX_HELD_ITEMS) return false;
  const itemName = HELD_ITEMS[itemId]?.name ?? itemId;
  const unitName = speciesName(unit.data.speciesId);
  if (unit.data.heldItems.includes(itemId)) {
    setStatus(sim, `${unitName} already holds ${itemName}.`);
    return false;
  }
  const idx = state.heldItemInventory.indexOf(itemId);
  if (idx === -1) return false;
  state.heldItemInventory.splice(idx, 1);
  unit.data.heldItems.push(itemId);
  recalcUnitMaxHp(sim, unit, { isLasting: false });
  setStatus(sim, `Equipped ${itemName} on ${unitName}.`);
  return true;
}

export function unequipItem(
  sim: SimContext,
  unitUid: string,
  index: number,
): boolean {
  if (!requirePrep(sim)) return false;
  const { state } = sim;
  const unit = findUnit(state, unitUid);
  if (!unit || index < 0 || index >= unit.data.heldItems.length) return false;
  const [removed] = unit.data.heldItems.splice(index, 1);
  state.heldItemInventory.push(removed);
  recalcUnitMaxHp(sim, unit, { isLasting: false });
  setStatus(sim, `Unequipped ${HELD_ITEMS[removed]?.name ?? removed}.`);
  return true;
}
