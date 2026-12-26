import { CLASS_MINOR_UPGRADE_MAP } from '../data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../data/items';
import { POKEMON_SPECIES, REWARD_POOL } from '../data/pokemon';
import type { RewardOption } from '../types';
import type {
  BalanceSummary,
  ChoiceImpact,
  ChoiceKind,
  GroupSummary,
  RewardKindCounts,
  TagSummary,
} from './balanceSim';

/** Plain-text tables for `npm run balance`. */

const KIND_TITLES: Record<ChoiceKind, string> = {
  species: 'Species',
  branch: 'Specializations',
  relic: 'Relics',
  upgrade: 'Upgrades',
  item: 'Held items',
};

const REWARD_KINDS: readonly RewardOption['kind'][] = [
  'recruit',
  'evolve',
  'item',
  'upgrade',
  'artifact',
];

const DIFFICULTY_ORDER = ['easy', 'normal', 'hard', 'expert'];

/** Evolutions share their line's branches; the last entry wins, so go backwards. */
const BRANCH_NAMES = new Map(
  Object.values(POKEMON_SPECIES)
    .reverse()
    .flatMap((species) =>
      species.branches.map(
        (b) => [b.id, `${species.name}: ${b.name}`] as const,
      ),
    ),
);

function choiceName(kind: ChoiceKind, id: string): string {
  switch (kind) {
    case 'species':
      return POKEMON_SPECIES[id]?.name ?? id;
    case 'branch':
      return BRANCH_NAMES.get(id) ?? id;
    case 'relic':
      return ARTIFACT_CATALOG[id]?.name ?? id;
    case 'item':
      return HELD_ITEM_CATALOG[id]?.name ?? id;
    case 'upgrade':
      return (
        CLASS_MINOR_UPGRADE_MAP[id]?.title ??
        REWARD_POOL.find((r) => r.id === id)?.title ??
        id
      );
  }
}

/** Left-aligns the first `textColumns` columns and right-aligns the rest. */
export function formatTable(
  rows: readonly string[][],
  textColumns: number,
): string {
  const widths = rows[0].map((_, col) =>
    Math.max(...rows.map((row) => row[col].length)),
  );
  return rows
    .map((row) =>
      row
        .map((cell, col) =>
          col < textColumns
            ? cell.padEnd(widths[col])
            : cell.padStart(widths[col]),
        )
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

function signed(value: number, digits: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;
}

function formatResults(groups: readonly GroupSummary[]): string {
  return formatTable(
    [
      [
        'Difficulty',
        'Bot',
        'Runs',
        'Won',
        'Waves cleared',
        'Core HP on win',
        'Gold left',
        'AP spent',
        'Stuck',
      ],
      ...groups.map((g) => [
        g.difficulty,
        g.bot,
        String(g.runs),
        percent(g.winRate),
        g.meanWavesCleared.toFixed(1),
        g.winRate > 0 ? percent(g.coreHpRatioOnWin) : '-',
        String(g.medianGoldLeft),
        g.meanApSpent.toFixed(1),
        String(g.stuckRuns),
      ]),
    ],
    2,
  );
}

function formatTags(tags: readonly TagSummary[]): string {
  return formatTable(
    [
      ['Difficulty', 'Bot', 'Build', 'Runs', 'Won', 'Waves cleared', '+/-'],
      ...tags.map((t) => [
        t.difficulty,
        t.bot,
        t.tag,
        String(t.runs),
        percent(t.winRate),
        t.meanWavesCleared.toFixed(1),
        t.waveError.toFixed(1),
      ]),
    ],
    3,
  );
}

function formatDeaths(groups: readonly GroupSummary[]): string {
  const waveCount = Math.max(...groups.map((g) => g.deathsByWave.length));
  const waves = Array.from({ length: waveCount }, (_, i) => i);
  return formatTable(
    [
      ['Difficulty', 'Bot', ...waves.map((i) => String(i + 1))],
      ...groups.map((g) => [
        g.difficulty,
        g.bot,
        ...waves.map((i) =>
          g.deathsByWave[i]
            ? String(Math.round((g.deathsByWave[i] / g.runs) * 100))
            : '.',
        ),
      ]),
    ],
    2,
  );
}

function formatRewards(groups: readonly GroupSummary[]): string {
  const cell = (counts: RewardKindCounts, kind: RewardOption['kind']): string =>
    String(counts[kind] ?? 0);
  return formatTable(
    [
      ['Difficulty', 'Bot', ...REWARD_KINDS],
      ...groups.map((g) => [
        g.difficulty,
        g.bot,
        ...REWARD_KINDS.map(
          (kind) => `${cell(g.picked, kind)}/${cell(g.offered, kind)}`,
        ),
      ]),
    ],
    2,
  );
}

function formatImpacts(impacts: readonly ChoiceImpact[]): string {
  return formatTable(
    [
      ['Name', 'Id', 'Runs', 'Waves', '+/-', 'Win rate'],
      ...impacts.map((i) => [
        choiceName(i.kind, i.id),
        i.id,
        String(i.runs),
        signed(i.waveDelta, 2),
        i.waveError.toFixed(2),
        `${signed(i.winDelta, 1)} pts`,
      ]),
    ],
    2,
  );
}

/** `minRuns` hides choices seen in fewer runs than that. */
export function formatBalanceReport(
  { groups, tags, impacts }: BalanceSummary,
  minRuns = 10,
): string {
  const byDifficulty = (
    a: { difficulty: string },
    b: { difficulty: string },
  ): number =>
    DIFFICULTY_ORDER.indexOf(a.difficulty) -
    DIFFICULTY_ORDER.indexOf(b.difficulty);
  const ordered = [...groups].sort(byDifficulty);
  const orderedTags = [...tags].sort(
    (a, b) =>
      byDifficulty(a, b) ||
      a.bot.localeCompare(b.bot) ||
      b.meanWavesCleared - a.meanWavesCleared,
  );
  const sections = [
    `RESULTS\n${formatResults(ordered)}`,
    ...(tags.length > 0 ? [`BUILDS\n${formatTags(orderedTags)}`] : []),
    `RUNS LOST ON EACH WAVE (% of runs)\n${formatDeaths(ordered)}`,
    `REWARDS PICKED / OFFERED\n${formatRewards(ordered)}`,
    [
      'CHOICES',
      'Waves cleared and win rate against runs of the same bot and difficulty that',
      'were still alive when the choice was made. +/- is one standard error.',
      `Passive runs are left out. Hidden: anything seen in fewer than ${minRuns} runs.`,
    ].join('\n'),
  ];
  for (const kind of Object.keys(KIND_TITLES) as ChoiceKind[]) {
    const shown = impacts.filter((i) => i.kind === kind && i.runs >= minRuns);
    if (shown.length > 0) {
      sections.push(`${KIND_TITLES[kind]}\n${formatImpacts(shown)}`);
    }
  }
  return sections.join('\n\n');
}
