import type { UnitStatusBadge } from '../../types';
import type {
  EnemyHit,
  SimContext,
  SimEnemy,
  SimStructure,
  SimUnit,
} from './types';

export interface LiveStats {
  atk: number;
  def: number;
  range: number;
  attackIntervalMs: number;
}

/**
 * The one seam between the simulation and rule-changing effects
 * (specializations, relics, items, status reactions).
 *
 * Contract:
 * - Hooks run synchronously inside the step or command that caused them, on
 *   live state. They may mutate the entities passed in and call the exported
 *   sim actions (`dealDamage`, `healUnit`, `addUlt`, `castUltimate`,
 *   `applyBurn`, `placeHazard`, `shatterBarrier`...).
 * - All damage to enemies goes through `dealDamage`, so damage dealt from
 *   inside a hook calls the hooks again. Give it its own `kind` (usually
 *   `reaction`) and return early on that kind to avoid endless recursion.
 * - Dead enemies stay in `state.enemies` with `hp <= 0` until the end of the
 *   step: skip them when looping.
 * - Never use `Math.random`; use `sim.rng`.
 */
export interface SimHooks {
  /** Last word on a unit's live stats. Mutate `stats`; add badges if given. */
  modifyUnitStats(
    sim: SimContext,
    unit: SimUnit,
    stats: LiveStats,
    badges?: UnitStatusBadge[],
  ): void;
  /** Returns the damage a hit should deal, before boss mitigation. */
  modifyDamage(sim: SimContext, enemy: SimEnemy, hit: EnemyHit): number;
  /** After damage landed, before a lethal hit is resolved. `dealt` is HP and barrier lost. */
  onHit(
    sim: SimContext,
    enemy: SimEnemy,
    hit: EnemyHit,
    dealt: number,
    source: SimUnit | null,
  ): void;
  /** After bounty, AP and ult charge were paid out. */
  onKill(
    sim: SimContext,
    enemy: SimEnemy,
    hit: EnemyHit,
    killer: SimUnit | null,
  ): void;
  /** When a move is ordered (or a unit is placed in PREP, with `apSpent` 0). */
  onUnitMoved(
    sim: SimContext,
    unit: SimUnit,
    move: { apSpent: number; tiles: number },
  ): void;
  onUltCast(
    sim: SimContext,
    unit: SimUnit,
    target: { gx: number; gy: number },
  ): void;
  /** Charge gained by a unit whose ult was already full. */
  onUltOverflow(sim: SimContext, unit: SimUnit, overflow: number): void;
  /** Each time an enemy enters a new tile on foot, by tunnel or by knockback. */
  onEnemyMovedTile(
    sim: SimContext,
    enemy: SimEnemy,
    from: { gx: number; gy: number },
  ): void;
  /** `attacker` is null when no enemy is responsible. */
  onStructureDamaged(
    sim: SimContext,
    structure: SimStructure,
    amount: number,
    attacker: SimEnemy | null,
  ): void;
  onStructureBroken(
    sim: SimContext,
    structure: SimStructure,
    attacker: SimEnemy | null,
  ): void;
  onWaveStart(sim: SimContext): void;
  /** Before rewards are rolled, with the field already cleared of enemies. */
  onWaveEnd(sim: SimContext): void;
}

const noop = (): void => undefined;

export const NOOP_HOOKS: SimHooks = {
  modifyUnitStats: noop,
  modifyDamage: (_sim, _enemy, hit) => hit.amount,
  onHit: noop,
  onKill: noop,
  onUnitMoved: noop,
  onUltCast: noop,
  onUltOverflow: noop,
  onEnemyMovedTile: noop,
  onStructureDamaged: noop,
  onStructureBroken: noop,
  onWaveStart: noop,
  onWaveEnd: noop,
};
