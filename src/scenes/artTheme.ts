export type ArtTheme = 'classic' | 'hd2d' | 'diorama' | 'cel25d';

export const THEMED_STRUCTURE_KINDS = new Set<string>([
  'wood_wall',
  'stone_wall',
  'flame_brazier',
  'berry_bush',
  'lightning_rod',
  'tempo_shrine',
  'thorn_wall',
  'honey_trap',
]);

const VALID_THEMES: ReadonlySet<string> = new Set<ArtTheme>([
  'classic',
  'hd2d',
  'diorama',
  'cel25d',
]);

export function getActiveArtTheme(): ArtTheme {
  if (typeof window === 'undefined') return 'cel25d';
  const raw = new URLSearchParams(window.location.search).get('art');
  if (raw && VALID_THEMES.has(raw)) {
    return raw as ArtTheme;
  }
  return 'cel25d';
}

export function is25dTheme(theme: ArtTheme = getActiveArtTheme()): boolean {
  return theme !== 'classic';
}
