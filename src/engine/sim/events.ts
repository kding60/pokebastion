import type { BossId, StructureKind } from '../../types';
import type { EffectivenessTier, PokemonElementType } from '../typeChart';
import type { ReactionEventKind } from '../effects';
import type { DamageKind } from './types';

export type HealSource =
  'ult' | 'item' | 'berry' | 'regen' | 'lifesteal' | 'effect' | 'purchase';

export type BossAction =
  | 'spawned'
  | 'burrowed'
  | 'surfaced'
  | 'recovered'
  | 'curse_windup'
  | 'cursed'
  | 'curse_broken'
  | 'barrier_raised'
  | 'barrier_broken'
  | 'teleport_windup'
  | 'teleported';

/**
 * Everything a renderer or a bot may want to react to. Events describe things
 * that have just happened; positions are world pixels. Handlers run inside the
 * step that emitted them, so they must not call sim commands.
 */
export type SimEvent =
  | { type: 'status'; message: string }
  | { type: 'save-changed' }
  | { type: 'run-reset' }
  | { type: 'wave-started'; wave: number }
  | { type: 'wave-cleared'; wave: number }
  | { type: 'victory' }
  | { type: 'defeat'; wave: number }
  | { type: 'enemy-introduced'; speciesId: string }
  | {
      type: 'enemy-damaged';
      enemyUid: string;
      sourceUid: string | null;
      x: number;
      y: number;
      amount: number;
      kind: DamageKind;
      element: PokemonElementType | null;
      isCrit: boolean;
      isEmpowered: boolean;
      tier?: EffectivenessTier;
    }
  | {
      type: 'enemy-killed';
      enemyUid: string;
      speciesId: string;
      sourceUid: string | null;
      x: number;
      y: number;
      bounty: number;
      apGained: number;
    }
  | {
      type: 'enemy-attacked';
      enemyUid: string;
      target: 'unit' | 'structure' | 'core';
    }
  /** Blinded by Steam. */
  | { type: 'enemy-missed'; enemyUid: string; x: number; y: number }
  | {
      type: 'reaction';
      reaction: ReactionEventKind;
      enemyUid: string;
      x: number;
      y: number;
      /** Tiles around the enemy that Combust or Steam covers. */
      radius: number;
      /** Where Conduct arcs to. */
      arcs: Array<{ x: number; y: number }>;
    }
  | { type: 'unit-attacked'; unitUid: string; speciesId: string }
  | {
      type: 'unit-damaged';
      unitUid: string;
      x: number;
      y: number;
      amount: number;
      /** Part of the hit a shield took. */
      absorbed: number;
      tier?: EffectivenessTier;
    }
  | { type: 'unit-shielded'; unitUid: string }
  /** Gained empowered attacks or a temporary stat bonus. */
  | { type: 'unit-buffed'; unitUid: string }
  | {
      type: 'unit-healed';
      unitUid: string;
      x: number;
      y: number;
      amount: number;
      source: HealSource;
    }
  | { type: 'unit-endured'; unitUid: string; x: number; y: number }
  | { type: 'unit-fainted'; unitUid: string; x: number; y: number }
  | { type: 'unit-revived'; unitUid: string; x: number; y: number }
  | {
      type: 'unit-moved';
      unitUid: string;
      speciesId: string;
      apSpent: number;
      teleported: boolean;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    }
  | {
      type: 'unit-evolved';
      unitUid: string;
      speciesId: string;
      x: number;
      y: number;
    }
  | { type: 'unit-specialized'; unitUid: string; branchId: string }
  | {
      type: 'ult-cast';
      unitUid: string;
      speciesId: string;
      x: number;
      y: number;
      /** Cast by an effect rather than by its own charge. */
      isFree: boolean;
    }
  /** AP given back by an effect, at the Pokémon responsible for it. */
  | { type: 'ap-refunded'; amount: number; x: number | null; y: number | null }
  | { type: 'gold-gained'; amount: number }
  | { type: 'ult-refunded'; unitUid: string; x: number; y: number }
  | { type: 'projectile-launched'; projectileUid: string }
  | {
      type: 'projectile-landed';
      projectileUid: string;
      impactKey: string;
      x: number;
      y: number;
      rotation: number;
    }
  | { type: 'impact'; vfxKey: string; x: number; y: number; scale: number }
  | { type: 'structure-built'; structureUid: string; kind: StructureKind }
  | { type: 'structure-sold'; structureUid: string; kind: StructureKind }
  | { type: 'structure-repaired'; count: number }
  | {
      type: 'structure-damaged';
      structureUid: string;
      x: number;
      y: number;
      amount: number;
    }
  | {
      type: 'structure-mended';
      structureUid: string;
      x: number;
      y: number;
      amount: number;
      /** True when a broken structure stood up again. */
      isRebuilt: boolean;
    }
  | {
      type: 'structure-destroyed';
      structureUid: string;
      kind: StructureKind;
      x: number;
      y: number;
    }
  | { type: 'barrel-exploded'; x: number; y: number }
  | { type: 'core-hit'; amount: number; coreHp: number }
  | {
      type: 'boss';
      bossId: BossId;
      action: BossAction;
      enemyUid: string;
      x: number;
      y: number;
      unitUid?: string;
      /** Why a barrier broke, or how long a windup lasts. */
      cause?: 'damage' | 'reaction';
      durationMs?: number;
    };

export type SimEventType = SimEvent['type'];
