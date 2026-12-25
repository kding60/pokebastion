import type { BuildTag, StatusKind } from '../types';

export type ReactionId = 'conduct' | 'combust' | 'steam' | 'shatter';
export type GlossaryId = StatusKind | 'frozen' | ReactionId;

export interface GlossaryEntry {
  id: GlossaryId;
  kind: 'status' | 'reaction';
  name: string;
  color: string;
  icon: string;
  /** One line for tooltips and the guide. */
  effect: string;
  /** What sets it off (reactions) or how it goes away (statuses). */
  detail: string;
}

const svg = (body: string): string =>
  `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;

/** Pixel icon from rows of text: each letter in `palette` paints one 2×2 block. */
function pixelIcon(rows: string[], palette: Record<string, string>): string {
  const rects: string[] = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const fill = palette[row[x]];
      if (!fill) continue;
      let run = 1;
      while (row[x + run] === row[x]) run++;
      rects.push(
        `<rect x="${x * 2}" y="${y * 2}" width="${run * 2}" height="2" fill="${fill}"/>`,
      );
      x += run - 1;
    }
  });
  return svg(rects.join(''));
}

export const GLOSSARY: Record<GlossaryId, GlossaryEntry> = {
  burn: {
    id: 'burn',
    kind: 'status',
    name: 'Burn',
    color: '#ff8f4d',
    icon: pixelIcon(
      [
        '...a....',
        '..aa....',
        '..aba.a.',
        '.abba.aa',
        '.abbbaba',
        '.abcbbba',
        '..accba.',
        '...aaa..',
      ],
      { a: '#f05a28', b: '#ff9d4d', c: '#ffe08a' },
    ),
    effect: 'Takes damage over time. Every stack adds more.',
    detail: 'Burn plus Soaked makes Steam and uses both up.',
  },
  poison: {
    id: 'poison',
    kind: 'status',
    name: 'Poison',
    color: '#cf8bff',
    icon: pixelIcon(
      [
        '...aa...',
        '...aa...',
        '..abba..',
        '.abbbba.',
        'abcbbbba',
        'abbbbbba',
        '.abbbba.',
        '..aaaa..',
      ],
      { a: '#7e3fb0', b: '#b565e8', c: '#ecccff' },
    ),
    effect: 'Takes damage per stack for every tile it walks.',
    detail: 'Longer routes hurt more. Fire sets it off as Combust.',
  },
  soaked: {
    id: 'soaked',
    kind: 'status',
    name: 'Soaked',
    color: '#5cc4ff',
    icon: pixelIcon(
      [
        '...a....',
        '..aba...',
        '..aba...',
        '.abbba..',
        'abcbbba.',
        'abcbbba.',
        '.abbba..',
        '..aaa...',
      ],
      { a: '#1f6fd1', b: '#4cb4ff', c: '#d8f1ff' },
    ),
    effect: 'Slightly slower, and carries Electric attacks.',
    detail: 'An Electric hit on a Soaked enemy triggers Conduct.',
  },
  chill: {
    id: 'chill',
    kind: 'status',
    name: 'Chill',
    color: '#a8e6ff',
    icon: pixelIcon(
      [
        '...aa...',
        '.a.aa.a.',
        '..abba..',
        'aabbbbaa',
        'aabbbbaa',
        '..abba..',
        '.a.aa.a.',
        '...aa...',
      ],
      { a: '#7fd4f5', b: '#e6faff' },
    ),
    effect: 'Moves slower for every stack.',
    detail: 'At 5 stacks the enemy is Frozen.',
  },
  frozen: {
    id: 'frozen',
    kind: 'status',
    name: 'Frozen',
    color: '#d3f4ff',
    icon: pixelIcon(
      [
        '.aaaaaa.',
        'abbbbbba',
        'abcbbbba',
        'abcbbbba',
        'abbbbbba',
        'abbbbcba',
        'abbbbbba',
        '.aaaaaa.',
      ],
      { a: '#4fa9d6', b: '#a8e3fb', c: '#ffffff' },
    ),
    effect: 'Cannot move or attack until it thaws.',
    detail: 'Rock, Ground and Fighting hits Shatter it. Bosses resist.',
  },
  shock: {
    id: 'shock',
    kind: 'status',
    name: 'Shock',
    color: '#ffdc52',
    icon: pixelIcon(
      [
        '....aab.',
        '...aab..',
        '..aab...',
        '.aabbbb.',
        '...aab..',
        '..aab...',
        '..ab....',
        '..a.....',
      ],
      { a: '#f5b915', b: '#ffe98a' },
    ),
    effect: 'Stunned for a moment every so often.',
    detail: 'Bosses shrug off most of the stun.',
  },
  conduct: {
    id: 'conduct',
    kind: 'reaction',
    name: 'Conduct',
    color: '#7fdcff',
    icon: pixelIcon(
      [
        '.....bb.',
        '....bb..',
        'a..bbb..',
        'aa..bb.a',
        'aca.b.aa',
        'acca.aca',
        'aaaaacca',
        '.aaaaaa.',
      ],
      { a: '#2f8fe8', b: '#ffdc52', c: '#c8ecff' },
    ),
    effect: 'The hit arcs to every Soaked enemy nearby.',
    detail: 'Electric hits a Soaked enemy.',
  },
  combust: {
    id: 'combust',
    kind: 'reaction',
    name: 'Combust',
    color: '#ff7a8a',
    icon: pixelIcon(
      [
        'a..aa..a',
        '.a.bb.a.',
        '..bccb..',
        'abccccba',
        'abccccba',
        '..bccb..',
        '.a.bb.a.',
        'a..aa..a',
      ],
      { a: '#b565e8', b: '#f05a28', c: '#ffe08a' },
    ),
    effect: 'All its poison bursts at once in an area.',
    detail: 'Fire hits a Poisoned enemy.',
  },
  steam: {
    id: 'steam',
    kind: 'reaction',
    name: 'Steam',
    color: '#cfd8e3',
    icon: pixelIcon(
      [
        '..aa....',
        '.abba.a.',
        'abbbbaba',
        'abbbbbba',
        '.aaaaaa.',
        '.c..c..c',
        'c..c..c.',
        '.c..c..c',
      ],
      { a: '#9fb0c3', b: '#eef4fa', c: '#4cb4ff' },
    ),
    effect: 'Enemies nearby are slowed and miss attacks.',
    detail: 'Burn and Soaked meet on one enemy. Uses up both.',
  },
  shatter: {
    id: 'shatter',
    kind: 'reaction',
    name: 'Shatter',
    color: '#8fd8ff',
    icon: pixelIcon(
      [
        'aa...aa.',
        'aba.aba.',
        '.aba.aba',
        '...a..aa',
        'a..aa...',
        'aba.aba.',
        '.aba.aba',
        '..aa..aa',
      ],
      { a: '#4fa9d6', b: '#e6faff' },
    ),
    effect: 'Heavy bonus damage, and the freeze ends.',
    detail: 'Rock, Ground or Fighting hits a Frozen enemy.',
  },
};

export const STATUS_IDS: readonly GlossaryId[] = [
  'burn',
  'poison',
  'soaked',
  'chill',
  'frozen',
  'shock',
];
export const REACTION_IDS: readonly ReactionId[] = [
  'conduct',
  'combust',
  'steam',
  'shatter',
];

export interface BuildTagInfo {
  id: BuildTag;
  name: string;
  color: string;
  icon: string;
  desc: string;
}

export const BUILD_TAG_INFO: Record<BuildTag, BuildTagInfo> = {
  storm: {
    id: 'storm',
    name: 'Storm',
    color: '#7fdcff',
    icon: GLOSSARY.conduct.icon,
    desc: 'Soak a crowd, then chain Electric through all of them.',
  },
  toxic: {
    id: 'toxic',
    name: 'Toxic',
    color: '#cf8bff',
    icon: GLOSSARY.poison.icon,
    desc: 'Poison pays per tile walked, so long wall routes do the damage.',
  },
  fortress: {
    id: 'fortress',
    name: 'Fortress',
    color: '#e6b87a',
    icon: pixelIcon(
      [
        'a.aa.aa.',
        'aaaaaaaa',
        'abbabbba',
        'aaaaaaaa',
        'bbabbabb',
        'aaaaaaaa',
        'abbabbba',
        'aaaaaaaa',
      ],
      { a: '#8a6238', b: '#dba968' },
    ),
    desc: 'Walls share thorns and guard, and explode when they break.',
  },
  blink: {
    id: 'blink',
    name: 'Blink',
    color: '#ff9ed2',
    icon: pixelIcon(
      [
        '...a....',
        '...a....',
        '..aba...',
        'aabcbaa.',
        '..aba...',
        '...a..a.',
        '...a.aba',
        '......a.',
      ],
      { a: '#e85aa8', b: '#ffb3dc', c: '#ffffff' },
    ),
    desc: 'Moving empowers the next hits, and kills give the AP back.',
  },
  battery: {
    id: 'battery',
    name: 'Battery',
    color: '#8ff0a4',
    icon: pixelIcon(
      [
        '...aa...',
        '.aaaaaa.',
        '.acccca.',
        '.abbbba.',
        '.abbbba.',
        '.abbbba.',
        '.abbbba.',
        '.aaaaaa.',
      ],
      { a: '#3a8f52', b: '#7be495', c: '#20382a' },
    ),
    desc: 'Spare ult charge flows to neighbours, and ults set off ults.',
  },
};

export const BUILD_TAGS: readonly BuildTag[] = [
  'storm',
  'toxic',
  'fortress',
  'blink',
  'battery',
];

export function isGlossaryId(id: string): id is GlossaryId {
  return Object.prototype.hasOwnProperty.call(GLOSSARY, id);
}

const KEYWORDS: ReadonlyArray<[GlossaryId, string]> = [
  ['burn', 'burn(?:s|ed|ing)?'],
  ['poison', 'poison(?:s|ed|ing)?'],
  ['soaked', 'soak(?:s|ed|ing)?'],
  ['chill', 'chill(?:s|ed|ing)?'],
  ['frozen', 'freez(?:e|es|ing)|frozen'],
  ['shock', 'shock(?:s|ed|ing)?'],
  ['conduct', 'conduct(?:s|ed|ing)?'],
  ['combust', 'combust(?:s|ed|ing|ion)?'],
  ['steam', 'steam'],
  ['shatter', 'shatter(?:s|ed|ing)?'],
];

// "Poison-type" and "Poison Pokémon" name an element, not the status.
const KEYWORD_RE = new RegExp(
  `\\b(?:${KEYWORDS.map(([, src]) => `(${src})`).join('|')})\\b(?!-type| type| Pok| attack)`,
  'gi',
);

export interface RuleTextPart {
  text: string;
  term?: GlossaryId;
}

/** Splits rules text so glossary words can be linked to their tooltip. */
export function splitRuleText(text: string): RuleTextPart[] {
  const parts: RuleTextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(KEYWORD_RE)) {
    const at = match.index ?? 0;
    const group = match.slice(1).findIndex((g) => g !== undefined);
    if (group < 0) continue;
    if (at > last) parts.push({ text: text.slice(last, at) });
    parts.push({ text: match[0], term: KEYWORDS[group][0] });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
