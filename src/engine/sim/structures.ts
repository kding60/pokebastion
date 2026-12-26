import { STRUCTURE_SPECS } from '../../data/pokemon';
import { getStructurePower, isInCircularRange } from '../rules';
import { computeTypeEffectiveness, getSpeciesTypes } from '../typeChart';
import {
  BARREL_DAMAGE,
  BARREL_RADIUS,
  BERRY_HEAL_PER_SEC,
  BRAZIER_BURN_DPS,
  LIGHTNING_ROD_DAMAGE,
  LIGHTNING_ROD_INTERVAL_MS,
  LIGHTNING_ROD_RANGE,
  TEMPO_ULT_PER_SEC,
} from './constants';
import { addUlt, dealDamage, healUnit } from './damage';
import { invalidateEnemyPaths } from './enemies';
import { chebyshevDist, tileCenterX, tileCenterY } from './geometry';
import { enemySpec, isStanding } from './state';
import { hasPassiveNearby } from './stats';
import { applySlow, inflictStatus } from './statuses';
import type { SimContext, SimEnemy, SimStructure } from './types';

/** A brazier keeps one stack burning, and any Burn already there alight. */
function singe(sim: SimContext, enemy: SimEnemy, { data }: SimStructure): void {
  inflictStatus(sim, enemy, 'burn', 1, data.uid, {
    power: BRAZIER_BURN_DPS * getStructurePower(sim.state.wave),
    maxStacks: 1,
    durationMs: 3000,
  });
}

/** An enemy's melee swing at a structure: mitigation, retaliation, collapse. */
export function enemyHitsStructure(
  sim: SimContext,
  enemy: SimEnemy,
  struct: SimStructure,
): void {
  const { gx, gy } = struct.data;
  let damage = Math.max(
    1,
    Math.round(enemy.atk * enemySpec(enemy).wallDmgMult),
  );
  const isShielded = sim.state.units.some(
    (u) =>
      !u.data.fainted &&
      u.data.heldItems.includes('lustrous_aegis') &&
      chebyshevDist(u.data.gx, u.data.gy, gx, gy) <= 1,
  );
  if (isShielded) damage = Math.max(1, Math.round(damage * 0.8));

  damageStructure(sim, struct, damage, enemy);

  if (struct.data.kind === 'thorn_wall') {
    sim.emit({
      type: 'impact',
      vfxKey: 'melee/dagger-slash',
      x: enemy.x,
      y: enemy.y,
      scale: 0.75,
    });
    dealDamage(sim, enemy, {
      amount: Math.max(2, Math.round(damage * 0.5)),
      sourceUid: struct.data.uid,
      element: 'Grass',
      kind: 'structure',
    });
  } else if (struct.data.kind === 'flame_brazier') {
    singe(sim, enemy, struct);
  }
}

/**
 * The only way structures lose HP. Breaks the structure at 0. `isFinal` skips
 * every damage modifier.
 */
export function damageStructure(
  sim: SimContext,
  struct: SimStructure,
  amount: number,
  attacker: SimEnemy | null,
  isFinal = false,
): void {
  if (!isStanding(struct)) return;
  const { data } = struct;
  let damage = amount;
  if (!isFinal) {
    // Wallguard passive: structures next to it take 20% less damage.
    if (hasPassiveNearby(sim, 'Wallguard', data.gx, data.gy, 1)) {
      damage = Math.max(1, Math.round(damage * 0.8));
    }
    damage = sim.hooks.modifyStructureDamage(sim, struct, damage, attacker);
  }
  if (damage <= 0) return;
  data.hp = Math.max(0, data.hp - damage);
  sim.emit({
    type: 'structure-damaged',
    structureUid: data.uid,
    x: tileCenterX(data.gx),
    y: tileCenterY(data.gy),
    amount: damage,
  });
  sim.hooks.onStructureDamaged(sim, struct, damage, attacker);
  if (data.hp <= 0) breakStructure(sim, struct, attacker);
}

/** Turns a structure into rubble; barrels go off instead. */
export function breakStructure(
  sim: SimContext,
  struct: SimStructure,
  attacker: SimEnemy | null,
): void {
  const { data } = struct;
  if (data.ruined) return;
  data.hp = 0;
  if (data.kind === 'barrel') {
    explodeBarrel(sim, struct);
  } else {
    data.ruined = true;
    invalidateEnemyPaths(sim.state);
    sim.emit({
      type: 'structure-destroyed',
      structureUid: data.uid,
      kind: data.kind,
      x: tileCenterX(data.gx),
      y: tileCenterY(data.gy),
    });
  }
  sim.hooks.onStructureBroken(sim, struct, attacker);
}

export function removeStructure(sim: SimContext, struct: SimStructure): void {
  sim.state.structures = sim.state.structures.filter((s) => s !== struct);
  if (STRUCTURE_SPECS[struct.data.kind].blocksGround) {
    invalidateEnemyPaths(sim.state);
  }
}

export function explodeBarrel(sim: SimContext, barrel: SimStructure): void {
  const { uid, gx, gy } = barrel.data;
  if (!sim.state.structures.includes(barrel)) return;
  removeStructure(sim, barrel);
  sim.emit({
    type: 'barrel-exploded',
    x: tileCenterX(gx),
    y: tileCenterY(gy),
  });
  for (const enemy of [...sim.state.enemies]) {
    if (Math.hypot(enemy.gx - gx, enemy.gy - gy) > BARREL_RADIUS) continue;
    dealDamage(sim, enemy, {
      amount: Math.round(BARREL_DAMAGE * getStructurePower(sim.state.wave)),
      sourceUid: uid,
      element: 'Fire',
      kind: 'structure',
      isCrit: true,
    });
  }
}

/** Once a second: berry healing, shrine charge and brazier burns. */
export function stepSupportStructures(sim: SimContext, dtMs: number): void {
  const { state } = sim;
  state.supportTimerMs += dtMs;
  if (state.supportTimerMs < 1000) return;
  state.supportTimerMs -= 1000;

  const berryHeal = Math.round(
    BERRY_HEAL_PER_SEC * getStructurePower(state.wave),
  );
  const healed = new Set<string>();
  const charged = new Set<string>();
  for (const struct of state.structures) {
    if (!isStanding(struct)) continue;
    const { kind, gx, gy } = struct.data;
    const isNear = (x: number, y: number): boolean =>
      chebyshevDist(x, y, gx, gy) <= 1;

    if (kind === 'berry_bush') {
      for (const unit of state.units) {
        if (healed.has(unit.data.uid)) continue;
        if (!isNear(unit.data.gx, unit.data.gy)) continue;
        healed.add(unit.data.uid);
        healUnit(sim, unit, berryHeal, null, 'berry');
      }
    } else if (kind === 'tempo_shrine') {
      for (const unit of state.units) {
        if (unit.data.fainted || charged.has(unit.data.uid)) continue;
        if (!isNear(unit.data.gx, unit.data.gy)) continue;
        charged.add(unit.data.uid);
        addUlt(sim, unit, TEMPO_ULT_PER_SEC, true);
      }
    } else if (kind === 'flame_brazier') {
      for (const enemy of state.enemies) {
        if (enemy.hp <= 0 || enemySpec(enemy).movementType === 'fly') continue;
        if (isNear(enemy.gx, enemy.gy)) singe(sim, enemy, struct);
      }
    }
  }
}

export function stepLightningRods(sim: SimContext, dtMs: number): void {
  for (const struct of [...sim.state.structures]) {
    if (struct.data.kind !== 'lightning_rod' || !isStanding(struct)) continue;
    struct.zapTimerMs += dtMs;
    if (struct.zapTimerMs < LIGHTNING_ROD_INTERVAL_MS) continue;

    const target = findRodTarget(sim, struct);
    if (!target) {
      struct.zapTimerMs = LIGHTNING_ROD_INTERVAL_MS;
      continue;
    }
    struct.zapTimerMs -= LIGHTNING_ROD_INTERVAL_MS;
    const eff = computeTypeEffectiveness(
      'Electric',
      getSpeciesTypes(target.speciesId),
    );
    applySlow(sim, target, 1800, struct.data.uid);
    sim.emit({
      type: 'impact',
      vfxKey: 'lightning/lightning-strike',
      x: target.x,
      y: target.y,
      scale: 0.9,
    });
    dealDamage(sim, target, {
      amount: Math.max(
        1,
        Math.round(
          LIGHTNING_ROD_DAMAGE *
            getStructurePower(sim.state.wave) *
            eff.multiplier,
        ),
      ),
      sourceUid: struct.data.uid,
      element: 'Electric',
      kind: 'structure',
      tier: eff.tier,
    });
  }
}

/** Nearest flying enemy in reach of the rod. */
function findRodTarget(
  sim: SimContext,
  { data: { gx, gy } }: SimStructure,
): SimEnemy | null {
  let nearest: SimEnemy | null = null;
  let nearestDist = Infinity;
  for (const enemy of sim.state.enemies) {
    if (enemy.hp <= 0 || enemySpec(enemy).movementType !== 'fly') continue;
    if (!isInCircularRange(gx, gy, enemy.gx, enemy.gy, LIGHTNING_ROD_RANGE)) {
      continue;
    }
    const dist = Math.hypot(enemy.gx - gx, enemy.gy - gy);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = enemy;
    }
  }
  return nearest;
}
