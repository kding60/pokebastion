import { computeProjectileLaunch } from '../rules';
import { PROJECTILE_MIN_MS, PROJECTILE_PX_PER_SEC } from './constants';
import { nextUid } from './state';
import type { SimContext } from './types';

export interface ProjectileShot {
  vfxKey: string;
  impactKey: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** Holds the shot back; it is invisible until it leaves the muzzle. */
  delayMs?: number;
  onArrive: () => void;
}

/** Fires a shot that lands after its travel time in simulated milliseconds. */
export function launchProjectile(sim: SimContext, shot: ProjectileShot): void {
  const { startX, startY, rotation } = computeProjectileLaunch(
    shot.fromX,
    shot.fromY,
    shot.toX,
    shot.toY,
  );
  const dist = Math.hypot(shot.toX - startX, shot.toY - startY);
  const uid = nextUid(sim.state, 'shot');
  sim.state.projectiles.push({
    uid,
    vfxKey: shot.vfxKey,
    impactKey: shot.impactKey,
    startX,
    startY,
    tx: shot.toX,
    ty: shot.toY,
    rotation,
    elapsedMs: -(shot.delayMs ?? 0),
    durationMs: Math.max(
      PROJECTILE_MIN_MS,
      Math.round((dist / PROJECTILE_PX_PER_SEC) * 1000),
    ),
    onArrive: shot.onArrive,
  });
  sim.emit({ type: 'projectile-launched', projectileUid: uid });
}

export function stepProjectiles(sim: SimContext, dtMs: number): void {
  const { state } = sim;
  if (state.projectiles.length === 0) return;
  // Shots fired by an arriving shot start travelling on the next step.
  const inFlight = state.projectiles;
  state.projectiles = [];
  const remaining: typeof inFlight = [];
  for (const shot of inFlight) {
    shot.elapsedMs += dtMs;
    if (shot.elapsedMs < shot.durationMs) {
      remaining.push(shot);
      continue;
    }
    sim.emit({
      type: 'projectile-landed',
      projectileUid: shot.uid,
      impactKey: shot.impactKey,
      x: shot.tx,
      y: shot.ty,
      rotation: shot.rotation,
    });
    shot.onArrive();
  }
  state.projectiles = [...remaining, ...state.projectiles];
}
