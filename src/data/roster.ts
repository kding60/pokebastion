import { getEvolutionTargets } from './evolutions';

/**
 * Evolution lines that are playable right now, by base species id.
 * Species outside these lines keep their data and assets so they can return
 * later, but must not appear in the draft, rewards, eggs or Pokédex.
 */
export const ACTIVE_LINE_BASE_IDS = [
  '0001', // Bulbasaur
  '0004', // Charmander
  '0007', // Squirtle
  '0010', // Caterpie
  '0016', // Pidgey
  '0025', // Pikachu
  '0027', // Sandshrew
  '0032', // Nidoran♂
  '0035', // Clefairy
  '0037', // Vulpix
  '0041', // Zubat
  '0043', // Oddish
  '0058', // Growlithe
  '0060', // Poliwag
  '0063', // Abra
  '0066', // Machop
  '0074', // Geodude
  '0081', // Magnemite
  '0092', // Gastly
  '0095', // Onix
  '0109', // Koffing
  '0113', // Chansey
  '0120', // Staryu
  '0122', // Mr. Mime
  '0123', // Scyther
  '0131', // Lapras
  '0133', // Eevee
  '0143', // Snorlax
  '0147', // Dratini
  '0448', // Lucario
] as const;

function collectLineIds(): Set<string> {
  const ids = new Set<string>();
  const queue: string[] = [...ACTIVE_LINE_BASE_IDS];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (ids.has(id)) continue;
    ids.add(id);
    queue.push(...getEvolutionTargets(id));
  }
  return ids;
}

/** Every playable species id, including evolved forms of the active lines. */
export const ACTIVE_SPECIES_IDS: ReadonlySet<string> = collectLineIds();

export function isActiveSpecies(speciesId: string): boolean {
  return ACTIVE_SPECIES_IDS.has(speciesId);
}
