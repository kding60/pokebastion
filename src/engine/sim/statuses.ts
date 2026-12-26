import type { StatusKind } from '../../types';
import { computeSlowDurationMs, computeStatusDurationMs } from '../combat';
import { getUnitRules } from '../effects';
import {
  addSlow,
  addStun,
  makeStatusApplication,
  onEnemyTilesMoved,
  tickStatuses,
  type StatusApplication,
  type StatusDamage,
} from '../status';
import { dealDamage } from './damage';
import { applyStatusToEnemy } from './effectRequests';
import { getEffects } from './effectState';
import { findUnit, potentialOf, subclassOf } from './state';
import { computeLiveStats } from './stats';
import type { SimContext, SimEnemy } from './types';

/**
 * Enemy statuses on the board. The rules live in `../status.ts`; this module
 * adds who applied what, subclass passives, and the damage that results.
 */

/**
 * Puts stacks on an enemy, with any Steam or freeze that causes. Power comes
 * from the source unit's live ATK unless `atk` is given.
 */
export function inflictStatus(
  sim: SimContext,
  enemy: SimEnemy,
  kind: StatusKind,
  stacks: number,
  sourceUid: string | null,
  options: { atk?: number } & Partial<StatusApplication> = {},
): void {
  const { atk, ...overrides } = options;
  const unit = findUnit(sim.state, sourceUid);
  const { team } = getEffects(sim);
  const application = makeStatusApplication(
    kind,
    stacks,
    sourceUid,
    atk ?? (unit ? computeLiveStats(sim, unit).atk : 0),
    sourceUid ? getUnitRules(team, sourceUid) : team.rules,
  );
  applyStatusToEnemy(sim, enemy, { ...application, ...overrides });
}

/** Duration with the source unit's subclass passive applied. */
function withPassive(
  sim: SimContext,
  durationMs: number,
  sourceUid: string | null,
  isSlow: boolean,
): number {
  const source = findUnit(sim.state, sourceUid);
  if (!source) return durationMs;
  const { speciesId } = source.data;
  const potential = potentialOf(sim, speciesId);
  const subclass = subclassOf(speciesId);
  return computeStatusDurationMs(
    isSlow
      ? computeSlowDurationMs(durationMs, potential, subclass)
      : durationMs,
    potential,
    subclass,
  );
}

/** Webs, powders and wind. Bosses are slowed half as much. */
export function applySlow(
  sim: SimContext,
  enemy: SimEnemy,
  durationMs: number,
  sourceUid: string | null,
): void {
  if (enemy.hp <= 0 || durationMs <= 0) return;
  addSlow(enemy.statuses, withPassive(sim, durationMs, sourceUid, true));
}

/** Bosses are stunned for a quarter of the time. */
export function applyStun(
  sim: SimContext,
  enemy: SimEnemy,
  durationMs: number,
  sourceUid: string | null,
): void {
  if (enemy.hp <= 0 || durationMs <= 0) return;
  addStun(
    enemy.statuses,
    withPassive(sim, durationMs, sourceUid, false),
    enemy.isBoss,
  );
}

function dealStatusDamage(
  sim: SimContext,
  enemy: SimEnemy,
  damage: readonly StatusDamage[],
): void {
  for (const { kind, sourceUid, amount } of damage) {
    dealDamage(sim, enemy, {
      amount,
      sourceUid,
      element: kind === 'burn' ? 'Fire' : 'Poison',
      kind: 'status',
    });
  }
}

/** Advances timers and Burn. The enemy may be dead afterwards. */
export function stepStatuses(
  sim: SimContext,
  enemy: SimEnemy,
  dtMs: number,
): void {
  const damage = tickStatuses(enemy.statuses, dtMs, {
    isBoss: enemy.isBoss,
    poisonIdleMs: getEffects(sim).team.rules.poisonIdleMs,
  });
  dealStatusDamage(sim, enemy, damage);
}

/** Poison hurts for every tile travelled. The enemy may be dead afterwards. */
export function stepTileStatuses(
  sim: SimContext,
  enemy: SimEnemy,
  tiles: number,
): void {
  dealStatusDamage(sim, enemy, onEnemyTilesMoved(enemy.statuses, tiles));
}
