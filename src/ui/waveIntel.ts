import { BOSS_SPECS } from '../data/bosses';
import { ENEMY_SPECIES, POKEMON_SPECIES } from '../data/pokemon';
import { getWavesForRun, type WaveDefinition } from '../data/waves';
import { getEnemySpawnStats } from '../engine/rules';
import {
  computeTypeEffectiveness,
  getSpeciesAttackType,
  getSpeciesTypes,
  type PokemonElementType,
} from '../engine/typeChart';
import type {
  BossSpec,
  EnemySpecies,
  MovementType,
  RunDifficulty,
} from '../types';

export type EnemyTraitId = MovementType | 'ranged' | 'breaker' | 'rusher';

export interface EnemyTrait {
  id: EnemyTraitId;
  label: string;
  desc: string;
}

export interface Matchup {
  speciesId: string;
  name: string;
  multiplier: number;
}

export interface EnemyIntel {
  speciesId: string;
  spriteId: string;
  name: string;
  count: number;
  isBoss: boolean;
  types: readonly PokemonElementType[];
  traits: EnemyTrait[];
  hp: number;
  atk: number;
  speed: number;
  bounty: number;
  /** Team members whose attacks are super effective, best first. */
  strong: Matchup[];
  weak: Matchup[];
}

export interface WaveIntel {
  wave: number;
  /** The wave's name without its "Wave 6:" prefix. */
  title: string;
  desc: string;
  boss: BossSpec | null;
  enemies: EnemyIntel[];
  total: number;
}

const MOVE_TRAITS: Record<MovementType, EnemyTrait> = {
  ground: {
    id: 'ground',
    label: 'Ground',
    desc: 'Walks, so walls and traps reroute it.',
  },
  fly: {
    id: 'fly',
    label: 'Flies',
    desc: 'Flies straight over walls and ground traps.',
  },
  burrow: {
    id: 'burrow',
    label: 'Burrows',
    desc: 'Tunnels under walls.',
  },
};

export function getEnemyTraits(spec: EnemySpecies): EnemyTrait[] {
  const traits = [MOVE_TRAITS[spec.movementType]];
  if (spec.ignoresUnits) {
    traits.push({
      id: 'rusher',
      label: 'Rusher',
      desc: 'Ignores your Pokémon and runs at the Core.',
    });
  }
  if ((spec.range ?? 1) > 1) {
    traits.push({
      id: 'ranged',
      label: `Range ${spec.range}`,
      desc: spec.holdsRange
        ? `Stops ${spec.range} tiles away and keeps shooting.`
        : `Shoots from ${spec.range} tiles away and closes in between shots.`,
    });
  }
  if (spec.wallDmgMult >= 2) {
    traits.push({
      id: 'breaker',
      label: 'Wall breaker',
      desc: `Deals ${spec.wallDmgMult}× damage to structures.`,
    });
  }
  return traits;
}

const waveCache = new Map<string, WaveDefinition[]>();

/** The run's wave list, cached because the HUD asks for it on every render. */
export function getRunWaves(
  mapId: string,
  difficulty: RunDifficulty,
): WaveDefinition[] {
  const key = `${mapId}:${difficulty}`;
  let waves = waveCache.get(key);
  if (!waves) {
    waves = getWavesForRun(mapId, difficulty);
    waveCache.set(key, waves);
  }
  return waves;
}

export function getMatchups(
  enemyTypes: readonly PokemonElementType[],
  teamSpeciesIds: readonly string[],
): { strong: Matchup[]; weak: Matchup[] } {
  const all = [...new Set(teamSpeciesIds)].map((speciesId) => ({
    speciesId,
    name: POKEMON_SPECIES[speciesId]?.name ?? speciesId,
    multiplier: computeTypeEffectiveness(
      getSpeciesAttackType(speciesId),
      enemyTypes,
    ).multiplier,
  }));
  return {
    strong: all
      .filter((m) => m.multiplier > 1)
      .sort((a, b) => b.multiplier - a.multiplier),
    weak: all.filter((m) => m.multiplier < 1),
  };
}

export function buildWaveIntel(
  def: WaveDefinition,
  difficulty: RunDifficulty,
  teamSpeciesIds: readonly string[],
): WaveIntel {
  const boss = def.bossId ? BOSS_SPECS[def.bossId] : null;

  const merged = new Map<string, { count: number; isBoss: boolean }>();
  for (const group of def.spawns) {
    const isBoss = Boolean(group.isBoss);
    const key = `${group.speciesId}:${isBoss}`;
    const entry = merged.get(key) ?? { count: 0, isBoss };
    entry.count += group.count;
    merged.set(key, entry);
  }

  const enemies: EnemyIntel[] = [];
  for (const [key, { count, isBoss }] of merged) {
    const speciesId = key.split(':')[0];
    const spec = ENEMY_SPECIES[speciesId];
    const stats = getEnemySpawnStats({ speciesId, isBoss }, def, difficulty);
    if (!spec || !stats) continue;
    const types = getSpeciesTypes(speciesId);
    enemies.push({
      speciesId,
      spriteId: spec.spriteId ?? spec.id,
      name: spec.name,
      count,
      isBoss,
      types,
      traits: getEnemyTraits(spec),
      hp: stats.maxHp,
      atk: stats.atk,
      speed: stats.speed,
      bounty: stats.bounty,
      ...getMatchups(types, teamSpeciesIds),
    });
  }
  enemies.sort(
    (a, b) => Number(b.isBoss) - Number(a.isBoss) || b.count - a.count,
  );

  return {
    wave: def.wave,
    title: def.title.replace(/^Wave \d+:\s*/, ''),
    desc: def.desc,
    boss,
    enemies,
    total: enemies.reduce((sum, e) => sum + e.count, 0),
  };
}

export function isBossWave(def: WaveDefinition): boolean {
  return Boolean(def.bossId) || def.spawns.some((s) => s.isBoss);
}

/** The next boss wave after `wave`, so the player can plan a few waves ahead. */
export function findNextBossWave(
  waves: readonly WaveDefinition[],
  wave: number,
): WaveDefinition | null {
  return waves.find((w) => w.wave > wave && isBossWave(w)) ?? null;
}

export function getBossName(def: WaveDefinition): string {
  if (def.bossId) return BOSS_SPECS[def.bossId].name;
  const group = def.spawns.find((s) => s.isBoss);
  return group ? (ENEMY_SPECIES[group.speciesId]?.name ?? 'Boss') : 'Boss';
}

export function getBossSpriteId(def: WaveDefinition): string | null {
  if (def.bossId) return BOSS_SPECS[def.bossId].speciesId;
  const group = def.spawns.find((s) => s.isBoss);
  if (!group) return null;
  return ENEMY_SPECIES[group.speciesId]?.spriteId ?? group.speciesId;
}

export interface WaveStage {
  label: string;
  waves: WaveDefinition[];
}

/** Groups waves into acts, or into runs of five when they carry no act. */
export function groupWaveStages(waves: readonly WaveDefinition[]): WaveStage[] {
  const stages: WaveStage[] = [];
  for (const def of waves) {
    const index = def.act ? def.act - 1 : Math.floor((def.wave - 1) / 5);
    stages[index] ??= { label: '', waves: [] };
    stages[index].waves.push(def);
  }
  return stages.filter(Boolean).map((stage) => {
    const first = stage.waves[0];
    const last = stage.waves[stage.waves.length - 1];
    return {
      ...stage,
      label: first.act
        ? `Act ${first.act}`
        : `Waves ${first.wave}–${last.wave}`,
    };
  });
}
