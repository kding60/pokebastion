import {
  applyStatusRequest,
  getUnitRules,
  type EffectRequest,
  type ReactionEventKind,
} from '../effects';
import { TILE_SIZE } from '../../types';
import { REACTION_TUNING, type StatusApplication } from '../status';
import { shatterBarrier } from './bosses';
import { KNOCKBACK_PX } from './constants';
import { addUlt, dealDamage, gainAp, healUnit } from './damage';
import { getEffects, viewBoard } from './effectState';
import { invalidateEnemyPaths, knockbackEnemy, pullEnemy } from './enemies';
import type { GridPoint } from '../pathfinding';
import { tileCenterX, tileCenterY } from './geometry';
import { findFreePathTile, placeHazard } from './hazards';
import { findStructure, findUnit, getUnitAt } from './state';
import { applySlow, applyStun } from './statuses';
import type { SimContext, SimEnemy, SimUnit } from './types';
import { castUltimate, findAutoUltTarget, isHealUltSpecies } from './ults';

/** Carries out what the effect engine asked for, in order. */
export function runRequests(
  sim: SimContext,
  requests: readonly EffectRequest[],
): void {
  if (requests.length === 0) return;
  const { effects } = sim.state;
  const outer = effects.depth;
  for (const request of requests) {
    // Everything a request sets off reports itself at the request's depth.
    effects.depth = 'depth' in request ? request.depth : outer + 1;
    runRequest(sim, request);
  }
  effects.depth = outer;
}

function findEnemy(sim: SimContext, uid: string): SimEnemy | undefined {
  return sim.state.enemies.find((e) => e.uid === uid && e.hp > 0);
}

/** A unit effects can still help: one at 0 HP is about to faint. */
function findLiving(sim: SimContext, uid: string | null): SimUnit | undefined {
  const unit = findUnit(sim.state, uid);
  return unit && !unit.data.fainted && unit.data.hp > 0 ? unit : undefined;
}

function runRequest(sim: SimContext, request: EffectRequest): void {
  const { state } = sim;
  switch (request.type) {
    case 'damage': {
      const enemy = findEnemy(sim, request.enemyUid);
      if (!enemy) return;
      dealDamage(sim, enemy, {
        amount: request.amount,
        sourceUid: request.sourceUid,
        element: request.element,
        kind: request.kind,
      });
      return;
    }
    case 'status': {
      const enemy = findEnemy(sim, request.enemyUid);
      if (enemy) applyStatusToEnemy(sim, enemy, request.application);
      return;
    }
    case 'slow':
    case 'stun': {
      const enemy = findEnemy(sim, request.enemyUid);
      if (!enemy) return;
      const apply = request.type === 'slow' ? applySlow : applyStun;
      apply(sim, enemy, request.ms, request.sourceUid);
      return;
    }
    case 'push': {
      const enemy = findEnemy(sim, request.enemyUid);
      if (!enemy) return;
      const x = tileCenterX(request.gx);
      const y = tileCenterY(request.gy);
      const px = Math.abs(request.tiles) * TILE_SIZE;
      if (request.tiles < 0) pullEnemy(sim, enemy, x, y, px);
      else knockbackEnemy(sim, enemy, x, y, px / KNOCKBACK_PX);
      return;
    }
    case 'heal': {
      const unit = findLiving(sim, request.unitUid);
      if (!unit) return;
      const healer = findUnit(state, request.sourceUid) ?? null;
      healUnit(sim, unit, request.amount, healer, 'effect');
      return;
    }
    case 'shield': {
      const unit = findLiving(sim, request.unitUid);
      if (!unit) return;
      // The strongest shield counts; a weaker one only keeps it up longer.
      unit.shield = {
        hp: Math.max(unit.shield.hp, request.amount),
        remainingMs: Math.max(unit.shield.remainingMs, request.ms),
      };
      sim.emit({ type: 'unit-shielded', unitUid: request.unitUid });
      return;
    }
    case 'charge': {
      const unit = findLiving(sim, request.unitUid);
      if (unit) addUlt(sim, unit, request.amount, true);
      return;
    }
    case 'freeUlt': {
      const unit = findLiving(sim, request.unitUid);
      if (!unit || unit.cursedByUid) return;
      const target = findFreeUltTarget(sim, unit);
      if (!target) return;
      castUltimate(sim, unit, target.gx, target.gy, {
        isFree: true,
        power: request.power,
      });
      return;
    }
    case 'ap': {
      const amount = gainAp(sim, request.amount);
      const unit = findUnit(state, request.unitUid);
      if (amount > 0) {
        sim.emit({
          type: 'ap-refunded',
          amount,
          x: unit?.x ?? null,
          y: unit?.y ?? null,
        });
      }
      return;
    }
    case 'gold':
      state.gold += request.amount;
      sim.emit({ type: 'gold-gained', amount: request.amount });
      return;
    case 'buffed':
      sim.emit({ type: 'unit-buffed', unitUid: request.unitUid });
      return;
    case 'readyAttack': {
      const unit = findLiving(sim, request.unitUid);
      if (unit) unit.data.attackCooldownMs = 0;
      return;
    }
    case 'hazard': {
      const tile =
        request.place === 'path'
          ? findFreePathTile(state, request, request.radius)
          : request;
      if (!tile) return;
      const { kind, ownerUid, atk } = request;
      placeHazard(sim, kind, tile.gx, tile.gy, ownerUid, atk);
      return;
    }
    case 'repair':
      repair(sim, request.structureUid, request.amount);
      return;
    case 'rebuild':
      rebuild(sim, request.structureUid, request.hp);
      return;
  }
}

/** A free heal with nobody hurt still lands on its caster, statuses included. */
function findFreeUltTarget(sim: SimContext, unit: SimUnit): GridPoint | null {
  const target = findAutoUltTarget(sim, unit);
  if (target || !isHealUltSpecies(unit.data.speciesId)) return target;
  return { gx: unit.data.gx, gy: unit.data.gy };
}

function repair(sim: SimContext, uid: string, amount: number): void {
  const structure = findStructure(sim.state, uid);
  if (!structure || structure.data.ruined) return;
  const { data } = structure;
  const repaired = Math.min(amount, data.maxHp - data.hp);
  if (repaired <= 0) return;
  data.hp += repaired;
  sim.emit({
    type: 'structure-mended',
    structureUid: uid,
    x: tileCenterX(data.gx),
    y: tileCenterY(data.gy),
    amount: repaired,
    isRebuilt: false,
  });
}

function rebuild(sim: SimContext, uid: string, hp: number): void {
  const structure = findStructure(sim.state, uid);
  if (!structure?.data.ruined) return;
  const { data } = structure;
  if (getUnitAt(sim.state, data.gx, data.gy)) return;
  data.ruined = false;
  data.hp = Math.min(data.maxHp, hp);
  invalidateEnemyPaths(sim.state);
  sim.emit({
    type: 'structure-mended',
    structureUid: uid,
    x: tileCenterX(data.gx),
    y: tileCenterY(data.gy),
    amount: data.hp,
    isRebuilt: true,
  });
}

/** Applies stacks and everything a resulting Steam or freeze sets off. */
export function applyStatusToEnemy(
  sim: SimContext,
  enemy: SimEnemy,
  application: StatusApplication,
): void {
  if (enemy.hp <= 0) return;
  const { team, ledger, depth } = getEffects(sim);
  const { reaction, requests } = applyStatusRequest(
    team,
    { type: 'status', enemyUid: enemy.uid, application, depth },
    viewBoard(sim),
    ledger,
  );
  if (reaction) reportReaction(sim, enemy, reaction);
  runRequests(sim, requests);
}

/** Tells the renderer, and brings down the barrier of a boss that has one. */
export function reportReaction(
  sim: SimContext,
  enemy: SimEnemy,
  reaction: ReactionEventKind,
  arcedUids: readonly string[] = [],
  sourceUid: string | null = null,
): void {
  sim.emit({
    type: 'reaction',
    reaction,
    enemyUid: enemy.uid,
    x: enemy.x,
    y: enemy.y,
    radius:
      reaction === 'combust'
        ? getUnitRules(getEffects(sim).team, sourceUid ?? '').combustRadius
        : REACTION_TUNING.steamRadius,
    arcs: arcedUids.flatMap((uid) => {
      const other = sim.state.enemies.find((e) => e.uid === uid);
      return other ? [{ x: other.x, y: other.y }] : [];
    }),
  });
  if (reaction !== 'freeze') shatterBarrier(sim, enemy);
}
