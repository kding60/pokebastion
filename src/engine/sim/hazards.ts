import { GRID_COLS, GRID_ROWS, type HazardKind } from '../../types';
import { computeHazardDamage, getSpeciesKit, HAZARD_SPECS } from '../kits';
import type { GridPoint } from '../pathfinding';
import type { PokemonElementType } from '../typeChart';
import { PASSIVE_HAZARD_INTERVAL_MS } from './constants';
import { dealDamage, healUnit } from './damage';
import { movementTypeOf } from './enemies';
import { chebyshevDist } from './geometry';
import { findUnit, nextUid, passiveOf } from './state';
import { computeLiveStats, getUnitRange } from './stats';
import { applyPoison, applySlow } from './statuses';
import type { SimContext, SimEnemy, SimUnit } from './types';

const HAZARD_ELEMENTS: Record<HazardKind, PokemonElementType> = {
  stealth_rock: 'Rock',
  spikes: 'Ground',
  toxic_spikes: 'Poison',
  sticky_web: 'Bug',
};

/** Hazard Setter passive: +20% damage, and the hazard outlives the wave. */
const HAZARD_SETTER_DAMAGE_MULT = 1.2;
const HAZARD_SETTER_EXTRA_WAVES = 1;

export function placeHazard(
  sim: SimContext,
  kind: HazardKind,
  gx: number,
  gy: number,
  ownerUid: string,
  casterAtk: number,
): void {
  if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) return;
  const { state } = sim;
  const tile = state.tiles[gy][gx];
  if (tile === 'tree' || tile === 'water' || tile === 'core') return;

  const existing = state.hazards.find((h) => h.gx === gx && h.gy === gy);
  if (existing) {
    if (existing.kind === kind && existing.charges >= 2) return;
    state.hazards = state.hazards.filter((h) => h !== existing);
  }

  const spec = HAZARD_SPECS[kind];
  const owner = findUnit(state, ownerUid);
  const isSetter =
    owner !== undefined && passiveOf(sim, owner) === 'Hazard Setter';
  state.hazards.push({
    uid: nextUid(state, 'hazard'),
    kind,
    gx,
    gy,
    ownerUid,
    casterAtk,
    damageMult: isSetter ? HAZARD_SETTER_DAMAGE_MULT : 1,
    charges: spec.charges,
    ttlMs: spec.ttlMs,
    extraWaves: isSetter ? HAZARD_SETTER_EXTRA_WAVES : 0,
    triggeredEnemyUids: new Set(),
  });
}

/** Triggers the hazards on the enemy's tile, once per hazard and enemy. */
export function triggerHazardsAt(sim: SimContext, enemy: SimEnemy): void {
  const { state } = sim;
  const movementType = movementTypeOf(enemy);
  for (const hazard of [...state.hazards]) {
    if (hazard.gx !== enemy.gx || hazard.gy !== enemy.gy) continue;
    if (hazard.triggeredEnemyUids.has(enemy.uid)) continue;
    const spec = HAZARD_SPECS[hazard.kind];
    if (!spec.hitsFlying && movementType === 'fly') continue;

    hazard.triggeredEnemyUids.add(enemy.uid);
    hazard.charges -= 1;
    if (hazard.charges <= 0) {
      state.hazards = state.hazards.filter((h) => h !== hazard);
    }

    applySlow(sim, enemy, spec.slowMs, hazard.ownerUid);
    if (spec.poisonDps > 0) {
      applyPoison(sim, enemy, spec.poisonDps, spec.poisonMs, hazard.ownerUid);
    }
    const base = computeHazardDamage(
      hazard.kind,
      enemy.maxHp,
      movementType,
      hazard.casterAtk,
    );
    if (base > 0) {
      dealDamage(sim, enemy, {
        amount: Math.round(base * hazard.damageMult),
        sourceUid: hazard.ownerUid,
        element: HAZARD_ELEMENTS[hazard.kind],
        kind: 'hazard',
      });
    }
    if (enemy.hp <= 0) return;
  }
}

/** Hazard expiry and the periodic hazards some species scatter around them. */
export function stepHazards(sim: SimContext, dtMs: number): void {
  const { state } = sim;
  for (const hazard of state.hazards) {
    if (hazard.extraWaves <= 0) hazard.ttlMs -= dtMs;
  }
  if (state.hazards.some((h) => h.ttlMs <= 0)) {
    state.hazards = state.hazards.filter((h) => h.ttlMs > 0);
  }

  state.passiveHazardTimerMs += dtMs;
  if (state.passiveHazardTimerMs < PASSIVE_HAZARD_INTERVAL_MS) return;
  state.passiveHazardTimerMs -= PASSIVE_HAZARD_INTERVAL_MS;
  for (const unit of state.units) {
    const kind = getSpeciesKit(unit.data.speciesId).passiveHazardKind;
    if (unit.data.fainted || !kind) continue;
    const tile = findPassiveHazardTile(sim, unit);
    if (!tile) continue;
    placeHazard(
      sim,
      kind,
      tile.gx,
      tile.gy,
      unit.data.uid,
      computeLiveStats(sim, unit).atk,
    );
  }
}

/** Nearest free tile in reach, preferring the dirt paths enemies walk on. */
function findPassiveHazardTile(
  sim: SimContext,
  unit: SimUnit,
): GridPoint | null {
  const { state } = sim;
  const range = getUnitRange(sim, unit) + 1;
  let best: GridPoint | null = null;
  let bestDist = Infinity;
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const tile = state.tiles[gy][gx];
      if (tile !== 'dirt' && tile !== 'grass') continue;
      const dist = chebyshevDist(unit.data.gx, unit.data.gy, gx, gy);
      const weighted = dist + (tile === 'grass' ? 10 : 0);
      if (dist > range || weighted >= bestDist) continue;
      if (state.hazards.some((h) => h.gx === gx && h.gy === gy)) continue;
      best = { gx, gy };
      bestDist = weighted;
    }
  }
  return best;
}

/** Clears the field between waves, keeping hazards that last longer. */
export function endWaveHazards(sim: SimContext): void {
  const { state } = sim;
  state.hazards = state.hazards.filter((h) => h.extraWaves > 0);
  for (const hazard of state.hazards) {
    hazard.extraWaves -= 1;
    hazard.triggeredEnemyUids.clear();
  }
  state.passiveHazardTimerMs = 0;
  state.auraRegenTimerMs = 0;
}

/** Once a second, regen auras heal the allies around their source. */
export function stepRegenAuras(sim: SimContext, dtMs: number): void {
  const { state } = sim;
  state.auraRegenTimerMs += dtMs;
  if (state.auraRegenTimerMs < 1000) return;
  state.auraRegenTimerMs -= 1000;
  for (const source of state.units) {
    const kit = getSpeciesKit(source.data.speciesId);
    if (source.data.fainted || !kit.auraRegenPerSec) continue;
    const radius = kit.auraRadius ?? 2;
    for (const ally of state.units) {
      const dist = chebyshevDist(
        source.data.gx,
        source.data.gy,
        ally.data.gx,
        ally.data.gy,
      );
      if (dist <= radius) {
        healUnit(sim, ally, kit.auraRegenPerSec, source, 'regen');
      }
    }
  }
}
