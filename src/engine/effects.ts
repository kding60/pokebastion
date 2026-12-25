import { CLASS_MINOR_UPGRADE_MAP } from '../data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../data/items';
import { POKEMON_SPECIES } from '../data/pokemon';
import type { HazardKind, PokemonClass } from '../types';
import type {
  AllyPick,
  BuildEffect,
  BuildRules,
  EffectAction,
  EffectCondition,
  EffectTrigger,
  EnemyPick,
  ModEffect,
  ReactionEventKind,
  TriggeredEffect,
} from './effectTypes';
import { isTriggered, rule } from './effectTypes';
import { getSpeciesKit } from './kits';
import {
  DEFAULT_STATUS_RULES,
  REACTION_TUNING,
  STATUS_SPECS,
  StatusApplication,
  StatusState,
  addSteam,
  applyStatus,
  countStatusKinds,
  getStacks,
  getStatusPower,
  hasAnyStatus,
  makeStatusApplication,
  reactToHit,
  removeStacks,
} from './status';
import { PokemonElementType, getSpeciesAttackType } from './typeChart';

export * from './effectTypes';

/**
 * Resolver for the effect language in `effectTypes.ts`.
 *
 * The simulation compiles the team once per change (`compileTeam`), then calls
 * one function per hook and applies the returned requests through its own
 * damage, heal and charge paths. Nothing here keeps references: inputs are the
 * views passed in, the only state is the plain-data `EffectLedger`.
 *
 * Loop safety:
 * - Requests carry `depth`. The event caused by applying a request must reuse
 *   that depth, and events deeper than `MAX_EFFECT_DEPTH` do nothing.
 * - Only direct hits (`resolveHit`) cause reactions and on-attack effects.
 * - Effects fill at most `EFFECT_CHARGE_CAP` of an Ult bar between two casts,
 *   so Pokémon cannot charge each other forever.
 * - A move never refunds more AP than it cost, and all effects together refund
 *   at most `AP_REFUND_CAP` per wave.
 */
export const MAX_EFFECT_DEPTH = 2;
export const EFFECT_CHARGE_CAP = 0.5;
export const AP_REFUND_CAP = 8;
export const EMPOWER_CAP_PCT = 2;

// ---------------------------------------------------------------------------
// Views: any entity with these fields works, no copying needed.
// ---------------------------------------------------------------------------

export interface UnitView {
  uid: string;
  gx: number;
  gy: number;
  hp: number;
  maxHp: number;
  ult: number;
  ultMax: number;
  /** Live ATK, after auras and buffs. */
  atk: number;
  stationaryMs?: number;
  nearWater?: boolean;
}

export interface EnemyView {
  uid: string;
  gx: number;
  gy: number;
  hp: number;
  maxHp: number;
  isBoss?: boolean;
  statuses: StatusState;
}

export interface StructureView {
  uid: string;
  gx: number;
  gy: number;
  hp: number;
  maxHp: number;
  ruined?: boolean;
  blocksGround?: boolean;
}

/** Living units and enemies, plus structures (ruined ones may be included). */
export interface BoardView {
  units: readonly UnitView[];
  enemies: readonly EnemyView[];
  structures: readonly StructureView[];
}

// ---------------------------------------------------------------------------
// Compiled team
// ---------------------------------------------------------------------------

export interface TeamMember {
  uid: string;
  speciesId: string;
  branchId: string | null;
  heldItems: readonly string[];
  /** Longer statuses from the Pokémon's own passive. */
  statusDurationPct?: number;
}

interface BoundEffect {
  key: string;
  effect: TriggeredEffect;
}

type TriggerIndex = Partial<Record<EffectTrigger, BoundEffect[]>>;

export interface CompiledUnit {
  uid: string;
  element: PokemonElementType;
  triggers: TriggerIndex;
  mods: ModEffect[];
  rules: BuildRules;
}

export interface CompiledTeam {
  units: Record<string, CompiledUnit>;
  /** Relic triggers: fire once per event, owned by the acting Pokémon. */
  relicTriggers: Array<BoundEffect & { targetClass?: PokemonClass }>;
  /** Relic guard and thorns, which cover every structure. */
  relicMods: ModEffect[];
  /** Rules from relics alone, for enemy ticks and structures. */
  rules: BuildRules;
  classes: Record<string, readonly PokemonClass[]>;
  /** Whether any effect changes range. Few do, and range is asked for often. */
  hasRangeMods: boolean;
  trace?: EffectTrace;
}

/**
 * Told about every effect that did something, by the object that declares it.
 * Rules count as soon as they are in force. For coverage tests and debugging.
 */
export type EffectTrace = (effect: BuildEffect) => void;

export const DEFAULT_BUILD_RULES: BuildRules = {
  ...DEFAULT_STATUS_RULES,
  overflowPct: 0,
  overflowRadius: 2,
  chainPct: 0,
  poisonIdleMs: 0,
  structureShare: 0,
};

/** Rules that switch something on or set a limit. All others add up. */
const REPLACING_RULES: ReadonlySet<keyof BuildRules> = new Set([
  'freezeStacks',
  'conductAny',
  'conductShock',
  'steamKeepsSoaked',
  'poisonIdleMs',
]);

function applyRules(base: BuildRules, mods: readonly ModEffect[]): BuildRules {
  const rules = { ...base };
  for (const mod of mods) {
    if (mod.mod !== 'rule') continue;
    if (mod.rule === 'freezeStacks') {
      rules.freezeStacks = Math.min(rules.freezeStacks, mod.value);
    } else if (mod.rule === 'poisonIdleMs') {
      rules.poisonIdleMs =
        rules.poisonIdleMs > 0
          ? Math.min(rules.poisonIdleMs, mod.value)
          : mod.value;
    } else if (mod.rule === 'combustKeep') {
      // Two sources that keep half each keep three quarters, never all of it.
      rules.combustKeep = 1 - (1 - rules.combustKeep) * (1 - mod.value);
    } else if (REPLACING_RULES.has(mod.rule)) {
      rules[mod.rule] = Math.max(rules[mod.rule], mod.value);
    } else {
      rules[mod.rule] += mod.value;
    }
  }
  return rules;
}

export interface CompileTeamInput {
  members: readonly TeamMember[];
  upgrades?: readonly string[];
  artifacts?: readonly string[];
  trace?: EffectTrace;
}

/** Call again whenever the roster, a branch, an item or a relic changes. */
export function compileTeam(input: CompileTeamInput): CompiledTeam {
  const relicTriggers: CompiledTeam['relicTriggers'] = [];
  const relicMods: ModEffect[] = [];
  const relicUnitMods: Array<{ mod: ModEffect; targetClass?: PokemonClass }> =
    [];

  for (const id of input.artifacts ?? []) {
    const relic = ARTIFACT_CATALOG[id];
    relic?.effects?.forEach((effect, i) => {
      const targetClass = relic.targetClass;
      if (isTriggered(effect)) {
        relicTriggers.push({ key: `${id}:${i}`, effect, targetClass });
      } else if (effect.mod === 'guard' || effect.mod === 'thorns') {
        relicMods.push(effect);
      } else {
        relicUnitMods.push({ mod: effect, targetClass });
      }
    });
  }

  const team: CompiledTeam = {
    units: {},
    relicTriggers,
    relicMods,
    rules: applyRules(
      DEFAULT_BUILD_RULES,
      relicUnitMods.map((r) => r.mod),
    ),
    classes: {},
    hasRangeMods: false,
    trace: input.trace,
  };
  const traceRules = (mods: readonly ModEffect[]): void => {
    if (!input.trace) return;
    for (const mod of mods) if (mod.mod === 'rule') input.trace(mod);
  };
  traceRules(relicUnitMods.map((r) => r.mod));

  for (const member of input.members) {
    const species = POKEMON_SPECIES[member.speciesId];
    const classes: PokemonClass[] = species
      ? [
          species.pokeClass,
          ...(species.secondaryClass ? [species.secondaryClass] : []),
        ]
      : [];
    const triggers: TriggerIndex = {};
    const mods: ModEffect[] = relicUnitMods
      .filter((r) => !r.targetClass || classes.includes(r.targetClass))
      .map((r) => r.mod);

    const add = (
      sourceId: string,
      effects: readonly BuildEffect[] | undefined,
    ): void => {
      effects?.forEach((effect, i) => {
        if (isTriggered(effect)) {
          (triggers[effect.on] ??= []).push({
            key: `${sourceId}:${i}`,
            effect,
          });
        } else {
          mods.push(effect);
        }
      });
    };

    add('kit', getSpeciesKit(member.speciesId).effects);
    if (member.branchId) {
      add(
        member.branchId,
        species?.branches.find((b) => b.id === member.branchId)?.effects,
      );
    }
    member.heldItems.forEach((itemId, slot) =>
      add(`${itemId}#${slot}`, HELD_ITEM_CATALOG[itemId]?.effects),
    );
    for (const id of input.upgrades ?? []) {
      const upgrade = CLASS_MINOR_UPGRADE_MAP[id];
      if (upgrade && classes.includes(upgrade.targetClass)) {
        add(id, upgrade.effects);
      }
    }

    if (member.statusDurationPct) {
      mods.push(rule('statusDurationPct', member.statusDurationPct));
    }
    traceRules(mods);
    if (mods.some((m) => m.mod === 'stat' && m.stat === 'range')) {
      team.hasRangeMods = true;
    }
    team.classes[member.uid] = classes;
    team.units[member.uid] = {
      uid: member.uid,
      element: getSpeciesAttackType(member.speciesId),
      triggers,
      mods,
      rules: applyRules(DEFAULT_BUILD_RULES, mods),
    };
  }
  return team;
}

export function getUnitRules(team: CompiledTeam, uid: string): BuildRules {
  return team.units[uid]?.rules ?? team.rules;
}

// ---------------------------------------------------------------------------
// Ledger: counters, cooldowns and temporary buffs
// ---------------------------------------------------------------------------

interface ActiveBuff {
  key: string;
  stat: 'atk' | 'speed' | 'def';
  pct: number;
  stacks: number;
  untilMs: number;
}

export interface EffectLedger {
  nowMs: number;
  counters: Record<string, number>;
  readyAtMs: Record<string, number>;
  waveUses: Record<string, number>;
  apRefunded: number;
  /** Charge received from effects since the unit's last cast. */
  effectCharge: Record<string, number>;
  empower: Record<string, { hits: number; pct: number }>;
  buffs: Record<string, ActiveBuff[]>;
}

export function createEffectLedger(): EffectLedger {
  return {
    nowMs: 0,
    counters: {},
    readyAtMs: {},
    waveUses: {},
    apRefunded: 0,
    effectCharge: {},
    empower: {},
    buffs: {},
  };
}

function resetLedgerForWave(ledger: EffectLedger): void {
  Object.assign(ledger, {
    ...createEffectLedger(),
    effectCharge: ledger.effectCharge,
  });
}

// ---------------------------------------------------------------------------
// Events in, requests out
// ---------------------------------------------------------------------------

/**
 * Why damage happened. Only `basic` and `ult` damage may go through
 * `resolveHit`; everything else is applied as is.
 */
export type DamageKind =
  | 'basic'
  | 'ult'
  | 'splash'
  | 'chain'
  | 'status'
  | 'hazard'
  | 'thorns'
  | 'reaction'
  | 'effect';

export type EffectEvent = { depth?: number } & (
  | {
      type: 'kill';
      unitUid: string | null;
      /** The dead enemy, with the statuses it died with. */
      enemy: EnemyView;
      kind: DamageKind;
      empowered?: boolean;
    }
  | {
      type: 'moved';
      unitUid: string;
      apSpent: number;
      tiles: number;
      fromGx: number;
      fromGy: number;
    }
  /** Send before the Ult's own damage and healing, with `ult` already spent. */
  | { type: 'ultCast'; unitUid: string; gx: number; gy: number }
  | { type: 'ultOverflow'; unitUid: string; amount: number }
  | {
      type: 'damaged';
      unitUid: string;
      attacker: EnemyView | null;
      damage: number;
      isMelee: boolean;
    }
  | {
      type: 'statusDamage';
      unitUid: string | null;
      enemy: EnemyView;
      status: 'burn' | 'poison';
      damage: number;
    }
  | {
      type: 'reaction';
      unitUid: string | null;
      enemy: EnemyView;
      reaction: ReactionEventKind;
      targets: number;
    }
  | {
      type: 'structureHit';
      structure: StructureView;
      attacker: EnemyView | null;
      damage: number;
    }
  | { type: 'structureBroken'; structure: StructureView }
  /** Advances the ledger's clock and fires interval effects. */
  | { type: 'tick'; dtMs: number }
  /** Resets the per-wave ledger first. */
  | { type: 'waveStart' }
  | { type: 'waveEnd' }
  | { type: 'faint'; unit: UnitView }
);

export type EffectRequest =
  | {
      type: 'damage';
      enemyUid: string;
      amount: number;
      element: PokemonElementType | null;
      sourceUid: string | null;
      kind: DamageKind;
      depth: number;
    }
  | {
      type: 'status';
      enemyUid: string;
      application: StatusApplication;
      depth: number;
    }
  | {
      type: 'slow' | 'stun';
      enemyUid: string;
      ms: number;
      sourceUid: string | null;
    }
  /** Positive tiles: away from (gx, gy). Negative: towards it. */
  | {
      type: 'push';
      enemyUid: string;
      tiles: number;
      gx: number;
      gy: number;
    }
  | { type: 'heal'; unitUid: string; amount: number; sourceUid: string | null }
  | {
      type: 'shield';
      unitUid: string;
      amount: number;
      ms: number;
      sourceUid: string | null;
    }
  /** Raw charge: do not apply charge-rate multipliers to it. */
  | {
      type: 'charge';
      unitUid: string;
      amount: number;
      sourceUid: string | null;
      depth: number;
    }
  /** Cast without spending charge, at `power` times normal strength. */
  | { type: 'freeUlt'; unitUid: string; power: number; depth: number }
  | { type: 'ap'; amount: number; unitUid: string | null }
  | { type: 'gold'; amount: number }
  /** Already recorded in the ledger. For visuals and stat refreshes only. */
  | { type: 'buffed'; unitUid: string }
  /** Reset the attack cooldown. */
  | { type: 'readyAttack'; unitUid: string }
  | {
      type: 'hazard';
      kind: HazardKind;
      /** `path`: any free path tile within `radius` of (gx, gy). */
      place: 'exact' | 'path';
      gx: number;
      gy: number;
      radius: number;
      ownerUid: string | null;
      atk: number;
    }
  | {
      type: 'repair';
      structureUid: string;
      amount: number;
      sourceUid: string | null;
    }
  | { type: 'rebuild'; structureUid: string; hp: number };

function tiles(
  a: { gx: number; gy: number },
  b: { gx: number; gy: number },
): number {
  return Math.max(Math.abs(a.gx - b.gx), Math.abs(a.gy - b.gy));
}

/** Everything an effect can look at, whichever event it came from. */
interface Scene {
  team: CompiledTeam;
  board: BoardView;
  ledger: EffectLedger;
  depth: number;
  gx: number;
  gy: number;
  origin?: { gx: number; gy: number };
  actor: UnitView | null;
  enemy: EnemyView | null;
  structure: StructureView | null;
  damage: number;
  /** AP this event may still refund. */
  apLeft: number;
  tilesMoved: number;
  reaction?: ReactionEventKind;
  status?: 'burn' | 'poison';
  targets: number;
  isCrit: boolean;
  empowered: boolean;
  byUlt: boolean;
  byMelee: boolean;
  /** Set for free casts: they never charge or trigger further Ults. */
  freeCast?: boolean;
  out: EffectRequest[];
}

function meetsCondition(
  condition: EffectCondition,
  owner: UnitView | null,
  enemy: EnemyView | null,
  scene: Pick<
    Scene,
    'board' | 'isCrit' | 'empowered' | 'byUlt' | 'byMelee' | 'targets'
  >,
): boolean {
  switch (condition.if) {
    case 'targetHas':
      return (
        enemy !== null &&
        getStacks(enemy.statuses, condition.status) >= (condition.stacks ?? 1)
      );
    case 'targetAnyStatus':
      return enemy !== null && hasAnyStatus(enemy.statuses);
    case 'targetSlowed':
      return (
        enemy !== null &&
        (enemy.statuses.slowMs > 0 ||
          enemy.statuses.steamMs > 0 ||
          enemy.statuses.frozenMs > 0 ||
          getStacks(enemy.statuses, 'chill') > 0 ||
          getStacks(enemy.statuses, 'soaked') > 0)
      );
    case 'targetHpBelow':
      return enemy !== null && enemy.hp < enemy.maxHp * condition.pct;
    case 'targetFarther':
      return (
        owner !== null &&
        enemy !== null &&
        tiles(owner, enemy) >= condition.tiles
      );
    case 'selfHpBelow':
      return owner !== null && owner.hp < owner.maxHp * condition.pct;
    case 'selfHpFull':
      return owner !== null && owner.hp >= owner.maxHp;
    case 'nextTo':
      if (!owner) return false;
      return condition.what === 'water'
        ? owner.nearWater === true
        : countAdjacentWalls(owner, scene.board) > 0;
    case 'stationary':
      return owner !== null && (owner.stationaryMs ?? 0) >= condition.ms;
    case 'empowered':
      return scene.empowered;
    case 'crit':
      return scene.isCrit;
    case 'byUlt':
      return scene.byUlt;
    case 'byMelee':
      return scene.byMelee;
    case 'targetsHit':
      return scene.targets >= condition.min;
  }
}

function countAdjacentWalls(unit: UnitView, board: BoardView): number {
  let count = 0;
  for (const s of board.structures) {
    if (!s.ruined && s.blocksGround && tiles(s, unit) <= 1) count += 1;
  }
  return count;
}

function pickEnemies(
  pick: EnemyPick,
  owner: UnitView | null,
  scene: Scene,
): EnemyView[] {
  const alive = scene.board.enemies.filter((e) => e.hp > 0);
  const targetUid = scene.enemy?.uid;
  switch (pick.pick) {
    case 'target':
      return scene.enemy && scene.enemy.hp > 0 ? [scene.enemy] : [];
    case 'around':
      return alive.filter((e) => tiles(e, scene) <= pick.radius);
    case 'others':
      return alive.filter(
        (e) => e.uid !== targetUid && tiles(e, scene) <= pick.radius,
      );
    case 'aroundSelf':
      return owner ? alive.filter((e) => tiles(e, owner) <= pick.radius) : [];
    case 'chain':
      return alive
        .filter((e) => e.uid !== targetUid && tiles(e, scene) <= pick.radius)
        .sort((a, b) => tiles(a, scene) - tiles(b, scene))
        .slice(0, pick.count);
    case 'strongest': {
      if (!owner) return [];
      let best: EnemyView | null = null;
      for (const e of alive) {
        if (tiles(e, owner) > pick.radius) continue;
        if (!best || e.hp > best.hp) best = e;
      }
      return best ? [best] : [];
    }
  }
}

function pickAllies(
  pick: AllyPick,
  owner: UnitView | null,
  scene: Scene,
): UnitView[] {
  if (pick.pick === 'actor') return scene.actor ? [scene.actor] : [];
  if (!owner) return [];
  if (pick.pick === 'self') return [owner];
  const near = scene.board.units.filter(
    (u) =>
      u.hp > 0 &&
      tiles(u, owner) <= pick.radius &&
      (pick.pick === 'allies' ||
        pick.pick === 'lowestHp' ||
        u.uid !== owner.uid),
  );
  if (pick.pick === 'mostCharged') {
    const ready = near.filter((u) => u.ult < u.ultMax);
    const pool = ready.length > 0 ? ready : near;
    return pool.length > 0
      ? [pool.reduce((a, b) => (b.ult / b.ultMax > a.ult / a.ultMax ? b : a))]
      : [];
  }
  if (pick.pick === 'lowestHp') {
    return near.length > 0
      ? [near.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a))]
      : [];
  }
  return near;
}

function giveCharge(
  unit: UnitView,
  amount: number,
  sourceUid: string | null,
  scene: Scene,
): void {
  if (scene.freeCast) return;
  const used = scene.ledger.effectCharge[unit.uid] ?? 0;
  const granted = Math.min(amount, unit.ultMax * EFFECT_CHARGE_CAP - used);
  if (granted <= 0) return;
  scene.ledger.effectCharge[unit.uid] = used + granted;
  scene.out.push({
    type: 'charge',
    unitUid: unit.uid,
    amount: granted,
    sourceUid,
    depth: scene.depth + 1,
  });
}

function runAction(
  action: EffectAction,
  key: string,
  owner: UnitView | null,
  scene: Scene,
): void {
  const { out, ledger, board, team } = scene;
  const sourceUid = owner?.uid ?? null;
  const rules = sourceUid ? getUnitRules(team, sourceUid) : team.rules;
  const depth = scene.depth + 1;

  switch (action.do) {
    case 'damage': {
      const { amount } = action;
      const atkShare =
        (amount.atk ?? 0) +
        (amount.atkPerTile ?? 0) *
          Math.min(scene.tilesMoved, amount.perTileMax ?? Infinity);
      const chainMult = action.to.pick === 'chain' ? 1 + rules.chainPct : 1;
      const total = Math.round(
        ((owner?.atk ?? 0) * atkShare +
          scene.damage * (amount.damage ?? 0) +
          (scene.structure?.maxHp ?? 0) * (amount.structureHp ?? 0)) *
          chainMult,
      );
      if (total <= 0) return;
      const element =
        action.element ??
        (sourceUid ? (team.units[sourceUid]?.element ?? null) : null);
      for (const enemy of pickEnemies(action.to, owner, scene)) {
        out.push({
          type: 'damage',
          enemyUid: enemy.uid,
          amount: total,
          element,
          sourceUid,
          kind: action.to.pick === 'chain' ? 'chain' : 'effect',
          depth,
        });
      }
      return;
    }
    case 'status': {
      for (const enemy of pickEnemies(action.to, owner, scene)) {
        out.push({
          type: 'status',
          enemyUid: enemy.uid,
          application: makeStatusApplication(
            action.status,
            action.stacks,
            sourceUid,
            owner?.atk ?? 0,
            rules,
          ),
          depth,
        });
      }
      return;
    }
    case 'slow':
    case 'stun':
      for (const enemy of pickEnemies(action.to, owner, scene)) {
        out.push({
          type: action.do,
          enemyUid: enemy.uid,
          ms: action.ms,
          sourceUid,
        });
      }
      return;
    case 'push': {
      // A single target is pushed away from the attacker, groups from the event.
      const from =
        action.to.pick === 'target' && owner && action.tiles > 0
          ? owner
          : scene;
      for (const enemy of pickEnemies(action.to, owner, scene)) {
        out.push({
          type: 'push',
          enemyUid: enemy.uid,
          tiles: action.tiles,
          gx: from.gx,
          gy: from.gy,
        });
      }
      return;
    }
    case 'spread': {
      const entry = scene.enemy?.statuses.entries[action.status];
      if (!entry) return;
      const stacks = Math.ceil(entry.stacks * action.share);
      const best = entry.sources.reduce((a, b) => (b.power > a.power ? b : a));
      const spec = STATUS_SPECS[action.status];
      for (const enemy of pickEnemies(
        { pick: 'others', radius: action.radius },
        owner,
        scene,
      )) {
        out.push({
          type: 'status',
          enemyUid: enemy.uid,
          application: {
            kind: action.status,
            stacks,
            // Credit stays with whoever built the original pile.
            sourceUid: best.uid,
            power: best.power,
            maxStacks: Math.max(stacks, spec.maxStacks),
            durationMs: spec.durationMs,
          },
          depth,
        });
      }
      return;
    }
    case 'detonate': {
      if (!scene.enemy) return;
      const amount = Math.round(
        getStatusPower(scene.enemy.statuses, 'poison') * action.tiles,
      );
      removeStacks(
        scene.enemy.statuses,
        'poison',
        getStacks(scene.enemy.statuses, 'poison'),
      );
      if (amount <= 0) return;
      out.push({
        type: 'damage',
        enemyUid: scene.enemy.uid,
        amount,
        element: 'Poison',
        sourceUid,
        kind: 'effect',
        depth,
      });
      return;
    }
    case 'heal':
    case 'shield':
      for (const unit of pickAllies(action.to, owner, scene)) {
        const amount = Math.round(
          unit.maxHp * (action.maxHp ?? 0) +
            (action.do === 'heal' ? scene.damage * (action.damage ?? 0) : 0),
        );
        if (amount <= 0) continue;
        out.push(
          action.do === 'heal'
            ? { type: 'heal', unitUid: unit.uid, amount, sourceUid }
            : {
                type: 'shield',
                unitUid: unit.uid,
                amount,
                ms: action.ms,
                sourceUid,
              },
        );
      }
      return;
    case 'charge': {
      const times = action.per
        ? scene.enemy
          ? getStacks(scene.enemy.statuses, action.per)
          : 0
        : 1;
      if (times === 0) return;
      for (const unit of pickAllies(action.to, owner, scene)) {
        giveCharge(unit, action.amount * times, sourceUid, scene);
      }
      return;
    }
    case 'freeUlt': {
      if (scene.freeCast) return;
      const [unit] = pickAllies(
        { pick: 'mostCharged', radius: action.radius },
        owner,
        scene,
      );
      if (unit) {
        out.push({
          type: 'freeUlt',
          unitUid: unit.uid,
          power: action.power,
          depth,
        });
      }
      return;
    }
    case 'ap': {
      const amount = Math.min(
        action.amount,
        scene.apLeft,
        AP_REFUND_CAP - ledger.apRefunded,
      );
      if (amount <= 0) return;
      scene.apLeft -= amount;
      ledger.apRefunded += amount;
      out.push({ type: 'ap', amount, unitUid: sourceUid });
      return;
    }
    case 'gold':
      out.push({ type: 'gold', amount: action.amount });
      return;
    case 'empower':
      for (const unit of pickAllies(
        action.to ?? { pick: 'self' },
        owner,
        scene,
      )) {
        const current = ledger.empower[unit.uid];
        ledger.empower[unit.uid] = {
          hits: Math.max(current?.hits ?? 0, action.hits),
          pct: Math.min(EMPOWER_CAP_PCT, (current?.pct ?? 0) + action.pct),
        };
        out.push({ type: 'buffed', unitUid: unit.uid });
      }
      return;
    case 'buff':
      for (const unit of pickAllies(action.to, owner, scene)) {
        const buffs = (ledger.buffs[unit.uid] ??= []);
        const buffKey = `${key}:${action.stat}:${sourceUid ?? 'team'}`;
        const untilMs =
          action.ms === undefined ? Infinity : ledger.nowMs + action.ms;
        const existing = buffs.find((b) => b.key === buffKey);
        if (existing) {
          // An expired buff that has not been cleaned up starts over.
          const live = existing.untilMs > ledger.nowMs;
          existing.stacks = live
            ? Math.min(action.maxStacks ?? 1, existing.stacks + 1)
            : 1;
          existing.untilMs = untilMs;
        } else {
          buffs.push({
            key: buffKey,
            stat: action.stat,
            pct: action.pct,
            stacks: 1,
            untilMs,
          });
        }
        out.push({ type: 'buffed', unitUid: unit.uid });
      }
      return;
    case 'readyAttack':
      if (owner) out.push({ type: 'readyAttack', unitUid: owner.uid });
      return;
    case 'hazard': {
      const pos =
        action.at === 'origin'
          ? (scene.origin ?? scene)
          : action.at === 'path'
            ? (owner ?? scene)
            : scene;
      out.push({
        type: 'hazard',
        kind: action.kind,
        place: action.at === 'path' ? 'path' : 'exact',
        gx: pos.gx,
        gy: pos.gy,
        radius: action.radius ?? 0,
        ownerUid: sourceUid,
        atk: owner?.atk ?? 0,
      });
      return;
    }
    case 'repair': {
      const from = owner ?? scene;
      const damaged = board.structures.filter(
        (s) =>
          !s.ruined &&
          s.hp > 0 &&
          s.hp < s.maxHp &&
          tiles(s, from) <= action.radius,
      );
      if (damaged.length === 0) return;
      if (action.maxHp) {
        for (const s of damaged) {
          out.push({
            type: 'repair',
            structureUid: s.uid,
            amount: Math.max(1, Math.round(s.maxHp * action.maxHp)),
            sourceUid,
          });
        }
        return;
      }
      const amount = Math.round(scene.damage * (action.damage ?? 0));
      if (amount <= 0) return;
      const weakest = damaged.reduce((a, b) =>
        b.hp / b.maxHp < a.hp / a.maxHp ? b : a,
      );
      out.push({
        type: 'repair',
        structureUid: weakest.uid,
        amount,
        sourceUid,
      });
      return;
    }
    case 'rebuild':
      if (scene.structure) {
        out.push({
          type: 'rebuild',
          structureUid: scene.structure.uid,
          hp: Math.max(1, Math.round(scene.structure.maxHp * action.hp)),
        });
      }
      return;
  }
}

function fire(
  bound: BoundEffect,
  owner: UnitView | null,
  scene: Scene,
  isInReach = false,
): void {
  const { effect } = bound;
  const { ledger } = scene;

  if (effect.reaction && effect.reaction !== scene.reaction) return;
  if (effect.status && effect.status !== scene.status) return;
  if (
    !isInReach &&
    effect.within !== undefined &&
    (!owner || tiles(owner, scene) > effect.within)
  ) {
    return;
  }
  for (const condition of effect.when ?? []) {
    if (!meetsCondition(condition, owner, scene.enemy, scene)) return;
  }

  const slot = `${bound.key}@${effect.teamCount ? 'team' : (owner?.uid ?? 'team')}`;
  if (
    effect.cooldownMs !== undefined &&
    (ledger.readyAtMs[slot] ?? 0) > ledger.nowMs
  ) {
    return;
  }
  if (
    effect.perWave !== undefined &&
    (ledger.waveUses[slot] ?? 0) >= effect.perWave
  ) {
    return;
  }
  if (effect.everyN !== undefined) {
    const count = (ledger.counters[slot] ?? 0) + 1;
    ledger.counters[slot] = count % effect.everyN;
    if (count < effect.everyN) return;
  }
  if (effect.cooldownMs !== undefined) {
    ledger.readyAtMs[slot] = ledger.nowMs + effect.cooldownMs;
  }
  if (effect.perWave !== undefined) {
    ledger.waveUses[slot] = (ledger.waveUses[slot] ?? 0) + 1;
  }
  const before = scene.out.length;
  for (const action of effect.do) runAction(action, bound.key, owner, scene);
  if (scene.out.length > before) scene.team.trace?.(effect);
}

function dispatch(trigger: EffectTrigger, scene: Scene): void {
  const { team, board, actor } = scene;
  const hasActor =
    trigger !== 'structureHit' &&
    trigger !== 'structureBroken' &&
    trigger !== 'waveStart' &&
    trigger !== 'waveEnd';

  for (const unit of board.units) {
    if (unit.hp <= 0 && unit !== actor) continue;
    const bound = team.units[unit.uid]?.triggers[trigger];
    if (!bound) continue;
    const isActor = unit.uid === actor?.uid;
    for (const b of bound) {
      if (hasActor) {
        const who = b.effect.who ?? 'self';
        if (who === 'self' && !isActor) continue;
        if (who === 'ally' && (isActor || !actor)) continue;
      }
      fire(b, unit, scene);
    }
  }

  const actorClasses = actor ? team.classes[actor.uid] : undefined;
  for (const b of team.relicTriggers) {
    if (b.effect.on !== trigger) continue;
    if (b.targetClass && !actorClasses?.includes(b.targetClass)) continue;
    fire(b, hasActor ? actor : null, scene);
  }
}

function tickIntervals(scene: Scene): void {
  const { team, board, ledger } = scene;
  for (const unit of board.units) {
    if (unit.hp <= 0) continue;
    for (const b of team.units[unit.uid]?.triggers.interval ?? []) {
      const everyMs = b.effect.everyMs;
      if (!everyMs) continue;
      const slot = `every:${b.key}@${unit.uid}`;
      ledger.readyAtMs[slot] ??= ledger.nowMs + everyMs;
      while (ledger.readyAtMs[slot] <= ledger.nowMs) {
        ledger.readyAtMs[slot] += everyMs;
        fire(b, unit, { ...scene, actor: unit, gx: unit.gx, gy: unit.gy });
      }
    }
  }
}

function findUnit(board: BoardView, uid: string | null): UnitView | null {
  if (uid === null) return null;
  return board.units.find((u) => u.uid === uid) ?? null;
}

/** Resolves every effect that reacts to `event`. */
export function resolveEvent(
  team: CompiledTeam,
  event: EffectEvent,
  board: BoardView,
  ledger: EffectLedger,
): EffectRequest[] {
  const out: EffectRequest[] = [];
  const depth = event.depth ?? 0;
  if (event.type === 'waveStart') resetLedgerForWave(ledger);
  if (event.type === 'tick') ledger.nowMs += event.dtMs;
  if (depth > MAX_EFFECT_DEPTH) return out;

  const scene: Scene = {
    team,
    board,
    ledger,
    depth,
    gx: 0,
    gy: 0,
    actor: null,
    enemy: null,
    structure: null,
    damage: 0,
    apLeft: Infinity,
    tilesMoved: 0,
    targets: 0,
    isCrit: false,
    empowered: false,
    byUlt: false,
    byMelee: false,
    out,
  };
  const at = (pos: { gx: number; gy: number }): void => {
    scene.gx = pos.gx;
    scene.gy = pos.gy;
  };

  switch (event.type) {
    case 'tick':
      tickIntervals(scene);
      return out;
    case 'waveStart':
    case 'waveEnd':
      dispatch(event.type, scene);
      return out;
    case 'ultOverflow':
      shareOverflow(event.unitUid, event.amount, scene);
      return out;
    case 'kill':
      scene.actor = findUnit(board, event.unitUid);
      scene.enemy = event.enemy;
      scene.byUlt = event.kind === 'ult';
      scene.empowered = event.empowered ?? false;
      at(event.enemy);
      break;
    case 'moved': {
      const unit = findUnit(board, event.unitUid);
      if (!unit) return out;
      scene.actor = unit;
      scene.apLeft = event.apSpent;
      scene.tilesMoved = event.tiles;
      scene.origin = { gx: event.fromGx, gy: event.fromGy };
      at(unit);
      break;
    }
    case 'ultCast': {
      const unit = findUnit(board, event.unitUid);
      if (!unit) return out;
      scene.actor = unit;
      scene.freeCast = depth > 0;
      if (depth === 0) ledger.effectCharge[unit.uid] = 0;
      at(event);
      // Allies listen for the caster's position, areas use the Ult's target.
      dispatchUlt(scene);
      return out;
    }
    case 'damaged': {
      const unit = findUnit(board, event.unitUid);
      if (!unit) return out;
      scene.actor = unit;
      scene.enemy = event.attacker;
      scene.damage = event.damage;
      scene.byMelee = event.isMelee;
      at(unit);
      break;
    }
    case 'statusDamage':
      scene.actor = findUnit(board, event.unitUid);
      scene.enemy = event.enemy;
      scene.status = event.status;
      scene.damage = event.damage;
      at(event.enemy);
      break;
    case 'reaction':
      scene.actor = findUnit(board, event.unitUid);
      scene.enemy = event.enemy;
      scene.reaction = event.reaction;
      scene.targets = event.targets;
      at(event.enemy);
      break;
    case 'structureHit':
      scene.structure = event.structure;
      scene.enemy = event.attacker;
      scene.damage = event.damage;
      at(event.structure);
      break;
    case 'structureBroken':
      scene.structure = event.structure;
      at(event.structure);
      break;
    case 'faint':
      scene.actor = event.unit;
      at(event.unit);
      // The fainted unit may already be gone from the board.
      if (!board.units.some((u) => u.uid === event.unit.uid)) {
        scene.board = { ...board, units: [...board.units, event.unit] };
      }
      break;
  }
  dispatch(event.type, scene);
  return out;
}

/** `within` on Ult effects measures from the caster, not the Ult's target. */
function dispatchUlt(scene: Scene): void {
  const caster = scene.actor;
  if (!caster) return;
  const { team, board } = scene;
  for (const unit of board.units) {
    if (unit.hp <= 0) continue;
    for (const b of team.units[unit.uid]?.triggers.ultCast ?? []) {
      const who = b.effect.who ?? 'self';
      const isCaster = unit.uid === caster.uid;
      if (who === 'self' ? !isCaster : who === 'ally' && isCaster) continue;
      if (
        b.effect.within !== undefined &&
        tiles(unit, caster) > b.effect.within
      ) {
        continue;
      }
      fire(b, unit, scene, true);
    }
  }
  const classes = team.classes[caster.uid];
  for (const b of team.relicTriggers) {
    if (b.effect.on !== 'ultCast') continue;
    if (b.targetClass && !classes?.includes(b.targetClass)) continue;
    fire(b, caster, scene);
  }
}

function shareOverflow(uid: string, amount: number, scene: Scene): void {
  const unit = findUnit(scene.board, uid);
  const rules = getUnitRules(scene.team, uid);
  const share = Math.min(1, rules.overflowPct);
  if (!unit || share <= 0 || amount <= 0) return;
  const near = scene.board.units.filter(
    (u) =>
      u.uid !== uid &&
      u.hp > 0 &&
      u.ult < u.ultMax &&
      tiles(u, unit) <= rules.overflowRadius,
  );
  for (const ally of near) {
    giveCharge(ally, (amount * share) / near.length, uid, scene);
  }
}

// ---------------------------------------------------------------------------
// Direct hits
// ---------------------------------------------------------------------------

export interface HitInput {
  unitUid: string;
  target: EnemyView;
  /** Damage after stats, crits and type matchup, before effects. */
  damage: number;
  element: PokemonElementType;
  kind: 'basic' | 'ult';
  isCrit?: boolean;
  /** Above 0 for hits of an Ult that an effect cast for free. */
  depth?: number;
  /**
   * Pass one set per attack or Ult cast. An enemy is arced to at most once per
   * set, so an area Ult on a Soaked crowd does not arc from every victim.
   */
  arced?: Set<string>;
}

export interface HitResult {
  /** Final damage for the target. */
  damage: number;
  empowered: boolean;
  reactions: ReactionEventKind[];
  /** Apply after dealing `damage`. */
  requests: EffectRequest[];
}

function countFor(
  mod: Extract<ModEffect, { mod: 'stat' | 'damage' }>,
  owner: UnitView,
  enemy: EnemyView | null,
  board: BoardView,
): number {
  const { count } = mod;
  if (!count) return 1;
  switch (count.per) {
    case 'adjacentWalls':
      return countAdjacentWalls(owner, board);
    case 'enemiesWithin':
      return board.enemies.filter(
        (e) => e.hp > 0 && tiles(e, owner) <= count.radius,
      ).length;
    case 'targetStacks':
      return enemy ? getStacks(enemy.statuses, count.status) : 0;
    case 'targetStatuses':
      return enemy ? countStatusKinds(enemy.statuses) : 0;
    case 'targetDistance':
      return enemy ? tiles(owner, enemy) : 0;
  }
}

/** Damage multiplier from conditional bonuses, without empowered attacks. */
export function getDamageMult(
  team: CompiledTeam,
  hit: Pick<HitInput, 'unitUid' | 'target' | 'isCrit' | 'kind'>,
  board: BoardView,
  empoweredHit = false,
): number {
  const owner = findUnit(board, hit.unitUid);
  if (!owner) return 1;
  let bonus = 0;
  for (const mod of team.units[hit.unitUid]?.mods ?? []) {
    if (mod.mod !== 'damage') continue;
    const ok = (mod.when ?? []).every((c) =>
      meetsCondition(c, owner, hit.target, {
        board,
        isCrit: hit.isCrit ?? false,
        empowered: empoweredHit,
        byUlt: hit.kind === 'ult',
        byMelee: false,
        targets: 0,
      }),
    );
    if (!ok) continue;
    const total = mod.pct * countFor(mod, owner, hit.target, board);
    if (total !== 0) team.trace?.(mod);
    bonus += mod.max !== undefined ? Math.min(mod.max, total) : total;
  }
  return 1 + bonus;
}

/**
 * Resolves one direct hit: bonus damage, reactions, then on-attack effects.
 * Consumes one empowered attack for basic attacks.
 */
export function resolveHit(
  team: CompiledTeam,
  hit: HitInput,
  board: BoardView,
  ledger: EffectLedger,
): HitResult {
  const owner = findUnit(board, hit.unitUid);
  const rules = getUnitRules(team, hit.unitUid);
  const requests: EffectRequest[] = [];
  const reactions: ReactionEventKind[] = [];

  let mult = 1;
  let isEmpowered = false;
  const charges = ledger.empower[hit.unitUid];
  if (hit.kind === 'basic' && charges && charges.hits > 0) {
    isEmpowered = true;
    mult += charges.pct;
    charges.hits -= 1;
    if (charges.hits <= 0) delete ledger.empower[hit.unitUid];
  }
  mult *= getDamageMult(team, hit, board, isEmpowered);
  let damage = Math.max(1, Math.round(hit.damage * mult));

  const depth = hit.depth ?? 0;
  const events: Array<{ reaction: ReactionEventKind; targets: number }> = [];
  const reaction = reactToHit(
    hit.target.statuses,
    { element: hit.element, damage },
    rules,
  );
  damage += reaction.bonusDamage;
  if (reaction.shattered) events.push({ reaction: 'shatter', targets: 1 });

  if (reaction.conduct) {
    const { conduct } = reaction;
    const arcDamage = Math.max(
      1,
      Math.round(conduct.damage * (1 + rules.chainPct)),
    );
    const arced = hit.arced ?? new Set<string>();
    // The target itself is already hit by this attack.
    arced.add(hit.target.uid);
    let targets = 0;
    for (const enemy of board.enemies) {
      if (
        enemy.hp <= 0 ||
        arced.has(enemy.uid) ||
        getStacks(enemy.statuses, 'soaked') === 0 ||
        tiles(enemy, hit.target) > conduct.radius
      ) {
        continue;
      }
      arced.add(enemy.uid);
      targets += 1;
      requests.push({
        type: 'damage',
        enemyUid: enemy.uid,
        amount: arcDamage,
        element: 'Electric',
        sourceUid: hit.unitUid,
        kind: 'reaction',
        depth: depth + 1,
      });
      if (conduct.shock > 0) {
        requests.push({
          type: 'status',
          enemyUid: enemy.uid,
          application: makeStatusApplication(
            'shock',
            conduct.shock,
            hit.unitUid,
            owner?.atk ?? 0,
            rules,
          ),
          depth: depth + 1,
        });
      }
    }
    if (targets > 0) events.push({ reaction: 'conduct', targets });
  }

  if (reaction.combust) {
    let targets = 0;
    for (const enemy of board.enemies) {
      if (enemy.hp <= 0 || tiles(enemy, hit.target) > reaction.combust.radius) {
        continue;
      }
      targets += 1;
      requests.push({
        type: 'damage',
        enemyUid: enemy.uid,
        amount: reaction.combust.damage,
        element: 'Fire',
        sourceUid: hit.unitUid,
        kind: 'reaction',
        depth: depth + 1,
      });
    }
    events.push({ reaction: 'combust', targets });
  }

  if (hit.kind === 'basic' && owner) {
    dispatch('hit', {
      team,
      board,
      ledger,
      depth,
      gx: hit.target.gx,
      gy: hit.target.gy,
      actor: owner,
      enemy: hit.target,
      structure: null,
      damage,
      apLeft: Infinity,
      tilesMoved: 0,
      targets: 1,
      isCrit: hit.isCrit ?? false,
      empowered: isEmpowered,
      byUlt: false,
      byMelee: false,
      out: requests,
    });
  }

  for (const event of events) {
    reactions.push(event.reaction);
    requests.push(
      ...resolveEvent(
        team,
        {
          type: 'reaction',
          unitUid: hit.unitUid,
          enemy: hit.target,
          reaction: event.reaction,
          targets: event.targets,
          depth,
        },
        board,
        ledger,
      ),
    );
  }
  return { damage, empowered: isEmpowered, reactions, requests };
}

/**
 * Applies a `status` request to its enemy, spreads Steam to its neighbours and
 * resolves effects that react to Steam or a freeze.
 */
export function applyStatusRequest(
  team: CompiledTeam,
  request: Extract<EffectRequest, { type: 'status' }>,
  board: BoardView,
  ledger: EffectLedger,
): { reaction: 'steam' | 'freeze' | null; requests: EffectRequest[] } {
  const enemy = board.enemies.find((e) => e.uid === request.enemyUid);
  if (!enemy || enemy.hp <= 0) return { reaction: null, requests: [] };
  const { event } = applyStatus(enemy.statuses, request.application);
  if (!event) return { reaction: null, requests: [] };

  let targets = 1;
  if (event === 'steam') {
    const near = board.enemies.filter(
      (e) => e.hp > 0 && tiles(e, enemy) <= REACTION_TUNING.steamRadius,
    );
    for (const e of near) addSteam(e.statuses);
    targets = near.length;
  }
  return {
    reaction: event,
    requests: resolveEvent(
      team,
      {
        type: 'reaction',
        unitUid: request.application.sourceUid,
        enemy,
        reaction: event,
        targets,
        depth: request.depth,
      },
      board,
      ledger,
    ),
  };
}

// ---------------------------------------------------------------------------
// Passive queries
// ---------------------------------------------------------------------------

export interface StatMods {
  atkPct: number;
  defPct: number;
  defFlat: number;
  /** Attack speed: divide the interval by `1 + speedPct`. */
  speedPct: number;
  rangeFlat: number;
}

function createStatMods(): StatMods {
  return { atkPct: 0, defPct: 0, defFlat: 0, speedPct: 0, rangeFlat: 0 };
}

/** Conditional stats and temporary buffs, on top of `rules.ts` base stats. */
export function getStatMods(
  team: CompiledTeam,
  uid: string,
  board: BoardView,
  ledger: EffectLedger,
): StatMods {
  const mods = createStatMods();
  const unit = findUnit(board, uid);
  if (!unit) return mods;
  addStatMods(mods, team, unit, board);

  for (const buff of ledger.buffs[uid] ?? []) {
    if (buff.untilMs <= ledger.nowMs) continue;
    const pct = buff.pct * buff.stacks;
    if (buff.stat === 'atk') mods.atkPct += pct;
    else if (buff.stat === 'speed') mods.speedPct += pct;
    else mods.defPct += pct;
  }
  return mods;
}

/** The range part of `getStatMods`, for the many checks that need only that. */
export function getRangeBonus(
  team: CompiledTeam,
  uid: string,
  board: BoardView,
): number {
  const mods = createStatMods();
  const unit = findUnit(board, uid);
  if (unit) addStatMods(mods, team, unit, board, 'range');
  return mods.rangeFlat;
}

function addStatMods(
  mods: StatMods,
  team: CompiledTeam,
  unit: UnitView,
  board: BoardView,
  only?: 'range',
): void {
  const { uid } = unit;
  for (const owner of board.units) {
    if (owner.hp <= 0) continue;
    for (const mod of team.units[owner.uid]?.mods ?? []) {
      if (mod.mod !== 'stat' || (only && mod.stat !== only)) continue;
      const to = mod.to ?? { pick: 'self' };
      if (to.pick === 'self') {
        if (owner.uid !== uid) continue;
      } else if (to.pick === 'neighbours' || to.pick === 'allies') {
        if (to.pick === 'neighbours' && owner.uid === uid) continue;
        if (tiles(owner, unit) > to.radius) continue;
      } else {
        continue;
      }
      const ok = (mod.when ?? []).every((c) =>
        meetsCondition(c, owner, null, {
          board,
          isCrit: false,
          empowered: false,
          byUlt: false,
          byMelee: false,
          targets: 0,
        }),
      );
      if (!ok) continue;
      const times = countFor(mod, owner, null, board);
      const cap = (value: number): number =>
        mod.max !== undefined ? Math.min(mod.max, value) : value;
      const pct = mod.pct ? cap(mod.pct * times) : 0;
      const flat = mod.flat ? cap(mod.flat * times) : 0;
      if (pct !== 0 || flat !== 0) team.trace?.(mod);
      if (mod.stat === 'atk') mods.atkPct += pct;
      else if (mod.stat === 'speed') mods.speedPct += pct;
      else if (mod.stat === 'range') mods.rangeFlat += flat;
      else {
        mods.defPct += pct;
        mods.defFlat += flat;
      }
    }
  }
}

export interface GuardResult {
  /** Damage left for the original target. */
  damage: number;
  /** Damage a guardian takes instead. Apply it directly, never guard it. */
  redirect: { unitUid: string; amount: number } | null;
}

/** Best plain guard, then best redirecting guard. Guards do not stack. */
function applyGuards(
  team: CompiledTeam,
  covers: 'structures' | 'allies',
  pos: { gx: number; gy: number },
  amount: number,
  board: BoardView,
  exceptUid?: string,
): GuardResult {
  let plain = 0;
  let redirectPct = 0;
  let guardian: UnitView | null = null;
  const consider = (mod: ModEffect, owner: UnitView | null): void => {
    if (mod.mod !== 'guard' || mod.covers !== covers) return;
    if (
      mod.radius !== undefined &&
      (!owner || tiles(owner, pos) > mod.radius)
    ) {
      return;
    }
    team.trace?.(mod);
    if (mod.redirect && owner) {
      if (mod.pct > redirectPct) {
        redirectPct = mod.pct;
        guardian = owner;
      }
    } else {
      plain = Math.max(plain, mod.pct);
    }
  };
  for (const unit of board.units) {
    if (unit.hp <= 0 || unit.uid === exceptUid) continue;
    for (const mod of team.units[unit.uid]?.mods ?? []) consider(mod, unit);
  }
  for (const mod of team.relicMods) consider(mod, null);

  const guarded = amount * (1 - plain);
  const moved = guardian ? Math.round(guarded * redirectPct) : 0;
  return {
    damage: Math.max(amount > 0 ? 1 : 0, Math.round(guarded) - moved),
    redirect:
      guardian && moved > 0
        ? { unitUid: (guardian as UnitView).uid, amount: moved }
        : null,
  };
}

/** Enemy damage about to hit an ally: guards of the Pokémon next to it. */
export function resolveAllyDamage(
  team: CompiledTeam,
  unitUid: string,
  amount: number,
  board: BoardView,
): GuardResult {
  const unit = findUnit(board, unitUid);
  if (!unit) return { damage: amount, redirect: null };
  return applyGuards(team, 'allies', unit, amount, board, unitUid);
}

export interface StructureDamageResult {
  /** Damage per structure: the target first, then walls sharing the hit. */
  damage: Array<{ structureUid: string; amount: number }>;
  redirect: GuardResult['redirect'];
  /** Damage dealt back to the attacker, with the Pokémon credited for it. */
  reflected: number;
  reflectedBy: string | null;
}

/** Enemy damage about to hit a structure: guards, wall sharing and thorns. */
export function resolveStructureDamage(
  team: CompiledTeam,
  structure: StructureView,
  amount: number,
  board: BoardView,
): StructureDamageResult {
  const guard = applyGuards(team, 'structures', structure, amount, board);
  const damage = [{ structureUid: structure.uid, amount: guard.damage }];

  const share = Math.min(1, team.rules.structureShare);
  if (share > 0 && structure.blocksGround) {
    const linked = board.structures.filter(
      (s) =>
        s.uid !== structure.uid &&
        !s.ruined &&
        s.hp > 0 &&
        s.blocksGround &&
        tiles(s, structure) <= 1,
    );
    const each = Math.floor((guard.damage * share) / (linked.length || 1));
    if (linked.length > 0 && each > 0) {
      damage[0].amount -= each * linked.length;
      for (const s of linked)
        damage.push({ structureUid: s.uid, amount: each });
    }
  }

  let thorns = 0;
  let best = 0;
  let reflectedBy: string | null = null;
  for (const unit of board.units) {
    if (unit.hp <= 0) continue;
    for (const mod of team.units[unit.uid]?.mods ?? []) {
      if (mod.mod !== 'thorns') continue;
      if (tiles(unit, structure) > (mod.radius ?? 0)) continue;
      team.trace?.(mod);
      thorns += mod.pct;
      if (mod.pct > best) {
        best = mod.pct;
        reflectedBy = unit.uid;
      }
    }
  }
  for (const mod of team.relicMods) {
    if (mod.mod !== 'thorns') continue;
    team.trace?.(mod);
    thorns += mod.pct;
  }
  return {
    damage,
    redirect: guard.redirect,
    reflected: Math.round(amount * thorns),
    reflectedBy,
  };
}
