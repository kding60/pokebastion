import { CLASS_MINOR_UPGRADE_MAP } from '../data/classes';
import { ARTIFACT_CATALOG } from '../data/items';
import { HELD_ITEMS, POKEMON_SPECIES } from '../data/pokemon';
import { getBranchSpec } from '../engine/rules';
import type { BuildTag, GameSnapshot } from '../types';
import { BUILD_TAGS } from './glossary';

export interface BuildTagCount {
  tag: BuildTag;
  count: number;
  /** What contributes, e.g. "Pikachu (Overcharge)", "Leftovers". */
  sources: string[];
}

type TeamState = Pick<GameSnapshot, 'activeUnits' | 'artifacts' | 'upgrades'>;

/** Counts each build tag across specialisations, held items and relics. */
export function countBuildTags(snap: TeamState): BuildTagCount[] {
  const counts = new Map<BuildTag, string[]>();
  const add = (tags: readonly BuildTag[] | undefined, source: string): void => {
    for (const tag of tags ?? []) {
      counts.set(tag, [...(counts.get(tag) ?? []), source]);
    }
  };

  for (const unit of snap.activeUnits) {
    const name = POKEMON_SPECIES[unit.speciesId]?.name ?? unit.speciesId;
    const branch = getBranchSpec(unit.speciesId, unit.branchId);
    if (branch) add(branch.tags, `${name} (${branch.name})`);
    for (const itemId of unit.heldItems) {
      const item = HELD_ITEMS[itemId];
      if (item) add(item.tags, `${item.name} on ${name}`);
    }
  }
  for (const id of snap.artifacts) {
    const relic = ARTIFACT_CATALOG[id];
    if (relic) add(relic.tags, relic.name);
  }
  for (const id of snap.upgrades) {
    const upgrade = CLASS_MINOR_UPGRADE_MAP[id];
    if (upgrade) add(upgrade.tags, upgrade.title);
  }

  return BUILD_TAGS.flatMap((tag) => {
    const sources = counts.get(tag);
    return sources ? [{ tag, count: sources.length, sources }] : [];
  }).sort((a, b) => b.count - a.count);
}
