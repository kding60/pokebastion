import type { GameSnapshot } from '../types';

/** Damage each Pokémon dealt over the whole run, by unit uid. */
export type RunTally = ReadonlyMap<
  string,
  { speciesId: string; damage: number }
>;

type TallySnap = Pick<GameSnapshot, 'activeUnits'>;

/**
 * Adds what happened between two snapshots. The scene's own counters restart
 * every wave, so a value that went down means a new wave began.
 */
export function addToTally(
  tally: RunTally,
  prev: TallySnap | null,
  next: TallySnap,
): RunTally {
  const before = new Map(
    (prev?.activeUnits ?? []).map((u) => [u.uid, u.damageDealt ?? 0]),
  );
  let result = tally;
  for (const unit of next.activeUnits) {
    const now = unit.damageDealt ?? 0;
    const last = before.get(unit.uid) ?? 0;
    const gained = now >= last ? now - last : now;
    const known = tally.get(unit.uid);
    if (gained === 0 && known?.speciesId === unit.speciesId) continue;
    if (gained === 0 && !known) continue;
    if (result === tally) result = new Map(tally);
    (result as Map<string, { speciesId: string; damage: number }>).set(
      unit.uid,
      {
        speciesId: unit.speciesId,
        damage: (known?.damage ?? 0) + gained,
      },
    );
  }
  return result;
}
