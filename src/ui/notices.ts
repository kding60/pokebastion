import { POKEMON_SPECIES } from '../data/pokemon';
import type { GameSnapshot } from '../types';

export type NoticeTone = 'info' | 'good' | 'warn';

export interface Notice {
  text: string;
  tone: NoticeTone;
}

const WARN_RE =
  /^(need |not enough|cannot|can't|no |maximum|out of |defeat)| (is locked|sold out|only (be|allowed)|already|not ready|is fainted)\b/i;
const GOOD_RE =
  /(cleared|victory|evolved into|specialized into|unlocked|hatched|reached potential)/i;

export function classifyStatus(message: string): NoticeTone {
  if (WARN_RE.test(message)) return 'warn';
  return GOOD_RE.test(message) ? 'good' : 'info';
}

const CORE_ALERTS = [0.5, 0.25];

/**
 * Things the player must not miss that no status message covers, worked out
 * by comparing two snapshots.
 */
export function deriveAlerts(
  prev: GameSnapshot | null,
  next: GameSnapshot,
): Notice[] {
  if (!prev) return [];
  if (prev.phase === 'REWARD' && next.phase === 'PREP') {
    return derivePortalAlerts(prev, next);
  }
  if (prev.phase !== 'COMBAT' || next.phase !== 'COMBAT') return [];
  const alerts: Notice[] = [];

  const before = prev.coreHp / Math.max(1, prev.coreMaxHp);
  const after = next.coreHp / Math.max(1, next.coreMaxHp);
  const crossed = CORE_ALERTS.filter((t) => before > t && after <= t);
  if (crossed.length > 0) {
    const lowest = Math.min(...crossed);
    alerts.push({
      text: `Core below ${lowest * 100}% (${next.coreHp} HP left)`,
      tone: 'warn',
    });
  }

  const wasUp = new Set(
    prev.activeUnits.filter((u) => !u.fainted).map((u) => u.uid),
  );
  for (const unit of next.activeUnits) {
    if (unit.fainted && wasUp.has(unit.uid)) {
      const name = POKEMON_SPECIES[unit.speciesId]?.name ?? unit.speciesId;
      alerts.push({ text: `${name} fainted`, tone: 'warn' });
    }
  }
  return alerts;
}

/** Enemies coming from a new side must not surprise the player. */
function derivePortalAlerts(prev: GameSnapshot, next: GameSnapshot): Notice[] {
  const before = new Set(prev.portals.map((p) => p.id));
  const after = new Set(next.portals.map((p) => p.id));
  const opened = next.portals.filter((p) => !before.has(p.id));
  const closed = prev.portals.filter((p) => !after.has(p.id));
  const parts = [
    opened.length > 0 ? `New portal: ${listSides(opened)}` : '',
    closed.length > 0 ? `Closed: ${listSides(closed)}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? [{ text: parts.join('. '), tone: 'info' }] : [];
}

export function listSides(portals: GameSnapshot['portals']): string {
  return [...new Set(portals.map((p) => p.side))].join(', ');
}
