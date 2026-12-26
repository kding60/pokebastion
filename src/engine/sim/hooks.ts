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

/** `from` is the tile the unit started on, `tiles` how far it travelled. */
export interface UnitMove {
  apSpent: number;
  tiles: number;
  from: { gx: number; gy: number };
}

/**
 * The one seam between the simulation and rule-changing effects
 * (specializations, relics, items, status reactions; see `../effects.ts`).
 * `effectHooks.ts` implements it with the effect engine and is what a run uses
 * unless told otherwise. Statuses themselves advance in `statuses.ts`.
 *
 * Contract:
 * - Hooks run synchronously inside the step or command that caused them, on
 *   live state. They may mutate the entities passed in and call the exported
 *   sim actions (`dealDamage`, `healUnit`, `addUlt`, `castUltimate`,
 *   `inflictStatus`, `placeHazard`, `shatterBarrier`...).
 * - All damage to enemies goes through `dealDamage`, so damage dealt from
 *   inside a hook calls the hooks again. Give it its own `kind` (`reaction`,
 *   `effect`...) and act only on direct hits (`basic`, `ult`) to avoid endless
 *   recursion. Every direct hit passes `modifyDamage`, then `onHit`.
 * - `hurtUnit` and `damageStructure` with `isFinal` skip the damage modifiers:
 *   use them for damage a modifier has already redirected or shared.
 * - Hooks outlive a run when the player restarts. State that belongs to one
 *   run goes into `RunState`, which is created anew each time.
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
  /**
   * The range `modifyUnitStats` would give, without the rest. Asked for every
   * idle unit in every step, so it must stay cheap.
   */
  modifyUnitRange(sim: SimContext, unit: SimUnit, range: number): number;
  /** Returns the damage a hit should deal, before boss mitigation. */
  modifyDamage(sim: SimContext, enemy: SimEnemy, hit: EnemyHit): number;
  /** Returns what an enemy attack should do to a unit, after its defences. */
  modifyUnitDamage(
    sim: SimContext,
    unit: SimUnit,
    amount: number,
    attacker: SimEnemy,
  ): number;
  /** Returns what an attack should do to a structure. */
  modifyStructureDamage(
    sim: SimContext,
    structure: SimStructure,
    amount: number,
    attacker: SimEnemy | null,
  ): number;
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
  /**
   * When a unit reaches the tile it was sent to, or was placed in PREP
   * (`apSpent` 0). Orders given during a walk count as one longer move.
   */
  onUnitMoved(sim: SimContext, unit: SimUnit, move: UnitMove): void;
  /** Once the charge is spent, before the ult's own damage and healing. */
  onUltCast(
    sim: SimContext,
    unit: SimUnit,
    target: { gx: number; gy: number; isFree: boolean },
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
  /** A unit lost HP and is still standing or about to faint. */
  onUnitDamaged(
    sim: SimContext,
    unit: SimUnit,
    amount: number,
    attacker: SimEnemy | null,
  ): void;
  onUnitFainted(sim: SimContext, unit: SimUnit): void;
  /** At the start of every combat step. */
  onTick(sim: SimContext, dtMs: number): void;
  onWaveStart(sim: SimContext): void;
  /** Before rewards are rolled, with the field already cleared of enemies. */
  onWaveEnd(sim: SimContext): void;
}

const noop = (): void => undefined;

export const NOOP_HOOKS: SimHooks = {
  modifyUnitStats: noop,
  modifyUnitRange: (_sim, _unit, range) => range,
  modifyDamage: (_sim, _enemy, hit) => hit.amount,
  modifyUnitDamage: (_sim, _unit, amount) => amount,
  modifyStructureDamage: (_sim, _structure, amount) => amount,
  onHit: noop,
  onKill: noop,
  onUnitMoved: noop,
  onUltCast: noop,
  onUltOverflow: noop,
  onEnemyMovedTile: noop,
  onStructureDamaged: noop,
  onStructureBroken: noop,
  onUnitDamaged: noop,
  onUnitFainted: noop,
  onTick: noop,
  onWaveStart: noop,
  onWaveEnd: noop,
};
