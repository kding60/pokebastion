import { describe, expect, it } from 'vitest';
import { CLASS_MINOR_UPGRADES } from '../src/data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../src/data/items';
import { POKEMON_SPECIES } from '../src/data/pokemon';
import { ACTIVE_LINE_BASE_IDS, ACTIVE_SPECIES_IDS } from '../src/data/roster';
import {
  AP_REFUND_CAP,
  DEFAULT_BUILD_RULES,
  EFFECT_CHARGE_CAP,
  EMPOWER_CAP_PCT,
  MAX_EFFECT_DEPTH,
  allies,
  applyStatusRequest,
  compileTeam,
  createEffectLedger,
  getDamageMult,
  getStatMods,
  isTriggered,
  resolveAllyDamage,
  resolveEvent,
  resolveHit,
  resolveStructureDamage,
} from '../src/engine/effects';
import type {
  BoardView,
  BuildEffect,
  CompiledTeam,
  EffectEvent,
  EffectLedger,
  EffectRequest,
  EnemyView,
  HitInput,
  ModEffect,
  StructureView,
  TeamMember,
  TriggeredEffect,
  UnitView,
} from '../src/engine/effects';
import {
  STATUS_KINDS,
  applyStatus,
  createStatusState,
  getStacks,
  makeStatusApplication,
  onEnemyTilesMoved,
  tickStatuses,
} from '../src/engine/status';
import type { StatusKind } from '../src/types';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function unit(
  uid: string,
  gx: number,
  gy: number,
  extra: Partial<UnitView> = {},
): UnitView {
  return {
    uid,
    gx,
    gy,
    hp: 100,
    maxHp: 100,
    ult: 0,
    ultMax: 100,
    atk: 100,
    ...extra,
  };
}

function enemy(
  uid: string,
  gx: number,
  gy: number,
  piles: Partial<Record<StatusKind, number>> = {},
  extra: Partial<EnemyView> = {},
): EnemyView {
  const statuses = createStatusState();
  for (const kind of STATUS_KINDS) {
    if (piles[kind]) {
      applyStatus(statuses, makeStatusApplication(kind, piles[kind], 'a', 100));
    }
  }
  return { uid, gx, gy, hp: 1000, maxHp: 1000, statuses, ...extra };
}

function wall(
  uid: string,
  gx: number,
  gy: number,
  extra: Partial<StructureView> = {},
): StructureView {
  return { uid, gx, gy, hp: 150, maxHp: 300, blocksGround: true, ...extra };
}

const board = (
  units: UnitView[],
  enemies: EnemyView[] = [],
  structures: StructureView[] = [],
): BoardView => ({ units, enemies, structures });

const member = (
  uid: string,
  speciesId: string,
  branchId: string | null = null,
  heldItems: string[] = [],
): TeamMember => ({ uid, speciesId, branchId, heldItems });

/** A team whose Pokémon `a` owns exactly these effects and nothing else. */
function teamWith(...effects: BuildEffect[]): CompiledTeam {
  const team = compileTeam({
    members: [member('a', 'none'), member('b', 'none')],
  });
  for (const [i, effect] of effects.entries()) {
    if (isTriggered(effect)) {
      (team.units.a.triggers[effect.on] ??= []).push({ key: `t${i}`, effect });
    } else {
      team.units.a.mods.push(effect);
    }
  }
  return team;
}

const basic = (target: EnemyView, extra: Partial<HitInput> = {}): HitInput => ({
  unitUid: 'a',
  target,
  damage: 50,
  element: 'Normal',
  kind: 'basic',
  ...extra,
});

const ofType = <T extends EffectRequest['type']>(
  requests: readonly EffectRequest[],
  type: T,
): Array<Extract<EffectRequest, { type: T }>> =>
  requests.filter(
    (r): r is Extract<EffectRequest, { type: T }> => r.type === type,
  );

// ---------------------------------------------------------------------------
// Every effect in the game does something
// ---------------------------------------------------------------------------

interface Owned {
  id: string;
  effect: BuildEffect;
}

const owned = (id: string, effects?: readonly BuildEffect[]): Owned[] =>
  (effects ?? []).map((effect, i) => ({ id: `${id}:${i}`, effect }));

const CATALOG: Owned[] = [
  ...[...ACTIVE_SPECIES_IDS].flatMap((id) => [
    ...owned(`${POKEMON_SPECIES[id].name} kit`, kitOf(id)),
    ...POKEMON_SPECIES[id].branches.flatMap((b) =>
      owned(`${POKEMON_SPECIES[id].name} ${b.id}`, b.effects),
    ),
  ]),
  ...Object.values(ARTIFACT_CATALOG).flatMap((r) => owned(r.id, r.effects)),
  ...Object.values(HELD_ITEM_CATALOG).flatMap((r) => owned(r.id, r.effects)),
  ...CLASS_MINOR_UPGRADES.flatMap((r) => owned(r.id, r.effects)),
];

function kitOf(speciesId: string): BuildEffect[] {
  const team = compileTeam({ members: [member('a', speciesId)] });
  const { triggers, mods } = team.units.a;
  return [
    ...Object.values(triggers).flatMap((list) => list.map((b) => b.effect)),
    ...mods,
  ];
}

/** A busy board on which every condition of `effect` holds. */
function favourableBoard(effect: BuildEffect) {
  const when = ('when' in effect && effect.when) || [];
  const has = (kind: string): boolean => when.some((c) => c.if === kind);
  const piles = { poison: 8, shock: 2, chill: 4 };
  const statuses = (): EnemyView['statuses'] => {
    const state = createStatusState();
    for (const kind of STATUS_KINDS) {
      // Written directly: Burn and Soaked would cancel each other.
      state.entries[kind] = {
        stacks: kind in piles ? piles[kind as keyof typeof piles] : 1,
        remainingMs: 5000,
        tickMs: 0,
        sources: [{ uid: 'a', stacks: 8, power: 5, carry: 0 }],
      };
    }
    return state;
  };
  const far = has('targetFarther') ? 5 : 1;
  const target = enemy('t', 5, 5 + far, {}, { hp: 100, statuses: statuses() });
  const near = enemy('n', 6, 5 + far, {}, { statuses: statuses() });
  const close = enemy('c', 4, 6, {}, { statuses: statuses() });
  const w = wall('w', 4, 5);
  return {
    target,
    wall: w,
    board: board(
      [
        unit('a', 5, 5, {
          hp: has('selfHpBelow') ? 10 : 100,
          stationaryMs: 60000,
          nearWater: true,
        }),
        unit('b', 6, 5, { hp: 50, ult: 10 }),
      ],
      [target, near, close],
      [w],
    ),
  };
}

function fireOnce(
  team: CompiledTeam,
  effect: TriggeredEffect,
  ledger: EffectLedger,
): EffectRequest[] {
  const scene = favourableBoard(effect);
  const when = effect.when ?? [];
  const has = (kind: string): boolean => when.some((c) => c.if === kind);
  const actor = effect.who === 'ally' ? 'b' : 'a';
  const run = (event: EffectEvent): EffectRequest[] =>
    resolveEvent(team, event, scene.board, ledger);
  switch (effect.on) {
    case 'hit': {
      if (has('empowered')) ledger.empower.a = { hits: 1, pct: 0.1 };
      return resolveHit(
        team,
        basic(scene.target, { isCrit: has('crit') }),
        scene.board,
        ledger,
      ).requests.filter((r) => !('kind' in r && r.kind === 'reaction'));
    }
    case 'kill':
      return run({
        type: 'kill',
        unitUid: actor,
        enemy: { ...scene.target, hp: 0 },
        kind: has('byUlt') ? 'ult' : 'basic',
        empowered: has('empowered'),
      });
    case 'moved':
      return run({
        type: 'moved',
        unitUid: actor,
        apSpent: 2,
        tiles: 3,
        fromGx: 2,
        fromGy: 5,
      });
    case 'ultCast':
      return run({ type: 'ultCast', unitUid: actor, gx: 5, gy: 6 });
    case 'damaged':
      return run({
        type: 'damaged',
        unitUid: actor,
        attacker: scene.target,
        damage: 40,
        isMelee: true,
      });
    case 'statusDamage':
      return run({
        type: 'statusDamage',
        unitUid: actor,
        enemy: scene.target,
        status: effect.status ?? 'poison',
        damage: 40,
      });
    case 'reaction':
      return run({
        type: 'reaction',
        unitUid: actor,
        enemy: scene.target,
        reaction: effect.reaction ?? 'conduct',
        targets: 3,
      });
    case 'structureHit':
      return run({
        type: 'structureHit',
        structure: scene.wall,
        attacker: scene.target,
        damage: 40,
      });
    case 'structureBroken':
      return run({
        type: 'structureBroken',
        structure: { ...scene.wall, hp: 0, ruined: true },
      });
    case 'interval':
      // The first tick starts the timer, the second completes it.
      run({ type: 'tick', dtMs: 0 });
      return run({ type: 'tick', dtMs: effect.everyMs ?? 0 });
    case 'waveStart':
    case 'waveEnd':
      return run({ type: effect.on });
    case 'faint':
      return run({ type: 'faint', unit: unit('a', 5, 5, { hp: 0 }) });
  }
}

const REQUEST_OF: Record<string, EffectRequest['type']> = {
  spread: 'status',
  detonate: 'damage',
  empower: 'buffed',
  buff: 'buffed',
};

describe('Every effect on an active card', () => {
  const triggered = CATALOG.filter((o) => isTriggered(o.effect));

  it.each(triggered.map((o) => [o.id, o.effect as TriggeredEffect] as const))(
    '%s resolves every action it promises',
    (_id, effect) => {
      const team = teamWith(effect);
      const ledger = createEffectLedger();
      const times = effect.everyN ?? 1;
      for (let i = 1; i < times; i++) {
        expect(fireOnce(team, effect, ledger)).toEqual([]);
      }
      const types = fireOnce(team, effect, ledger).map((r) => r.type);
      for (const action of effect.do) {
        expect(types).toContain(REQUEST_OF[action.do] ?? action.do);
      }
    },
  );

  const mods = CATALOG.filter((o) => !isTriggered(o.effect));
  it.each(mods.map((o) => [o.id, o.effect as ModEffect] as const))(
    '%s changes its number',
    (_id, mod) => {
      const team = teamWith(mod);
      const scene = favourableBoard(mod);
      const ledger = createEffectLedger();
      switch (mod.mod) {
        case 'rule': {
          const value =
            mod.rule in DEFAULT_BUILD_RULES
              ? DEFAULT_BUILD_RULES[mod.rule]
              : NaN;
          expect(Number.isFinite(value)).toBe(true);
          expect(mod.value).toBeGreaterThan(0);
          return;
        }
        case 'damage':
          expect(
            getDamageMult(team, basic(scene.target), scene.board, true),
          ).not.toBe(1);
          return;
        case 'stat': {
          const stats = getStatMods(team, 'a', scene.board, ledger);
          expect(Object.values(stats).some((v) => v !== 0)).toBe(true);
          return;
        }
        case 'guard': {
          const result =
            mod.covers === 'structures'
              ? resolveStructureDamage(team, scene.wall, 100, scene.board)
                  .damage[0].amount
              : resolveAllyDamage(team, 'b', 100, scene.board).damage;
          expect(result).toBe(Math.round(100 * (1 - mod.pct)));
          return;
        }
        case 'thorns':
          // Without a radius it is a relic, which covers every structure.
          if (mod.radius === undefined) team.relicMods.push(mod);
          expect(
            resolveStructureDamage(team, scene.wall, 100, scene.board)
              .reflected,
          ).toBe(Math.round(100 * mod.pct));
      }
    },
  );
});

// ---------------------------------------------------------------------------
// Triggers, conditions and limits
// ---------------------------------------------------------------------------

describe('Trigger limits', () => {
  const spark: TriggeredEffect = {
    on: 'hit',
    do: [{ do: 'gold', amount: 1 }],
  };
  const hits = (effect: TriggeredEffect, count: number, gapMs = 0): number => {
    const team = teamWith(effect);
    const ledger = createEffectLedger();
    const target = enemy('t', 5, 6);
    const b = board([unit('a', 5, 5)], [target]);
    let fired = 0;
    for (let i = 0; i < count; i++) {
      const { requests } = resolveHit(team, basic(target), b, ledger);
      fired += ofType(requests, 'gold').length;
      resolveEvent(team, { type: 'tick', dtMs: gapMs }, b, ledger);
    }
    return fired;
  };

  it('counts every Nth, per-wave uses and cooldowns', () => {
    expect(hits(spark, 6)).toBe(6);
    expect(hits({ ...spark, everyN: 3 }, 7)).toBe(2);
    expect(hits({ ...spark, perWave: 2 }, 9)).toBe(2);
    expect(hits({ ...spark, cooldownMs: 1000 }, 10, 250)).toBe(3);
  });

  it('resets per-wave uses and buffs at the start of a wave', () => {
    const team = teamWith({ ...spark, perWave: 1 });
    const ledger = createEffectLedger();
    const target = enemy('t', 5, 6);
    const b = board([unit('a', 5, 5)], [target]);
    const fire = (): number =>
      resolveHit(team, basic(target), b, ledger).requests.length;
    expect([fire(), fire()]).toEqual([1, 0]);
    resolveEvent(team, { type: 'waveStart' }, b, ledger);
    expect(fire()).toBe(1);
  });

  it('respects who caused the event and how far away it was', () => {
    const effect: TriggeredEffect = {
      on: 'ultCast',
      who: 'ally',
      within: 2,
      do: [{ do: 'gold', amount: 1 }],
    };
    const team = teamWith(effect);
    const cast = (casterUid: string, gx: number): number =>
      resolveEvent(
        team,
        // The Ult lands far away: only the caster's distance counts.
        { type: 'ultCast', unitUid: casterUid, gx: 20, gy: 5 },
        board([unit('a', 5, 5), unit('b', gx, 5)]),
        createEffectLedger(),
      ).length;
    expect(cast('b', 7)).toBe(1);
    expect(cast('b', 8)).toBe(0);
    expect(cast('a', 7)).toBe(0);
  });

  it.each([
    ['targetHas', { if: 'targetHas', status: 'poison', stacks: 4 }, 'poison'],
    ['targetAnyStatus', { if: 'targetAnyStatus' }, 'shock'],
    ['targetSlowed', { if: 'targetSlowed' }, 'soaked'],
  ] as const)('checks %s', (_name, condition, kind) => {
    const team = teamWith({ ...spark, when: [condition] });
    const fire = (stacks: number): number => {
      const target = enemy('t', 5, 6, { [kind]: stacks });
      return resolveHit(
        team,
        basic(target),
        board([unit('a', 5, 5)], [target]),
        createEffectLedger(),
      ).requests.length;
    };
    expect(fire(0)).toBe(0);
    expect(fire(4)).toBe(1);
  });

  it.each([
    ['selfHpBelow', { if: 'selfHpBelow', pct: 0.5 }, { hp: 49 }, { hp: 50 }],
    ['selfHpFull', { if: 'selfHpFull' }, { hp: 100 }, { hp: 99 }],
    [
      'stationary',
      { if: 'stationary', ms: 3000 },
      { stationaryMs: 3000 },
      { stationaryMs: 2999 },
    ],
    [
      'nextTo water',
      { if: 'nextTo', what: 'water' },
      { nearWater: true },
      { nearWater: false },
    ],
    ['nextTo wall', { if: 'nextTo', what: 'wall' }, { gx: 5 }, { gx: 7 }],
  ] as const)('checks %s', (_name, condition, yes, no) => {
    const team = teamWith({ ...spark, when: [condition] });
    const fire = (state: Partial<UnitView>): number => {
      const target = enemy('t', 6, 6);
      return resolveHit(
        team,
        basic(target),
        board([unit('a', 5, 5, state)], [target], [wall('w', 4, 5)]),
        createEffectLedger(),
      ).requests.length;
    };
    expect(fire(yes)).toBe(1);
    expect(fire(no)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

describe('Actions', () => {
  it('scales damage with ATK, event damage, structure HP and distance', () => {
    const ledger = createEffectLedger();
    const target = enemy('t', 5, 6);
    const w = wall('w', 5, 7);
    const b = board([unit('a', 5, 5)], [target], [w]);
    const rollout = compileTeam({
      members: [member('a', '0074', 'geodude_rollout')],
    });
    const move = (tiles: number): number =>
      ofType(
        resolveEvent(
          rollout,
          {
            type: 'moved',
            unitUid: 'a',
            apSpent: 1,
            tiles,
            fromGx: 5,
            fromGy: 5 - tiles,
          },
          b,
          ledger,
        ),
        'damage',
      )[0].amount;
    expect(move(2)).toBe(360); // 260% + 2 x 50%
    expect(move(20)).toBe(660); // 260% + the 400% cap

    const ironBall = compileTeam({ members: [], artifacts: ['iron_ball'] });
    const [burst] = resolveEvent(
      ironBall,
      { type: 'structureBroken', structure: { ...w, hp: 0, ruined: true } },
      b,
      ledger,
    );
    expect(burst).toMatchObject({ type: 'damage', amount: 300, depth: 1 });
  });

  it('spreads statuses with the credit of whoever built them', () => {
    const team = compileTeam({
      members: [member('a', '0041', 'zubat_plague_carrier')],
    });
    const dead = enemy('t', 5, 6, { poison: 6 }, { hp: 0 });
    const next = enemy('n', 6, 6);
    const [request] = ofType(
      resolveEvent(
        team,
        { type: 'kill', unitUid: 'a', enemy: dead, kind: 'basic' },
        board([unit('a', 5, 5)], [dead, next]),
        createEffectLedger(),
      ),
      'status',
    );
    expect(request).toMatchObject({
      enemyUid: 'n',
      application: { kind: 'poison', stacks: 6, sourceUid: 'a' },
    });
  });

  it('empowers the next attacks, then runs out', () => {
    const team = compileTeam({
      members: [member('a', '0123', 'scyther_u_turn')],
    });
    const ledger = createEffectLedger();
    const target = enemy('t', 5, 6);
    const b = board([unit('a', 5, 5)], [target]);
    const requests = resolveEvent(
      team,
      {
        type: 'moved',
        unitUid: 'a',
        apSpent: 1,
        tiles: 1,
        fromGx: 5,
        fromGy: 4,
      },
      b,
      ledger,
    );
    expect(ofType(requests, 'readyAttack')).toHaveLength(1);
    const damages = [1, 2, 3, 4].map(
      () => resolveHit(team, basic(target), b, ledger).damage,
    );
    expect(damages).toEqual([110, 110, 110, 50]);
  });

  it('caps stacked empowerment', () => {
    const team = teamWith({
      on: 'moved',
      do: [{ do: 'empower', hits: 1, pct: 0.9 }],
    });
    const ledger = createEffectLedger();
    const b = board([unit('a', 5, 5)]);
    for (let i = 0; i < 9; i++) {
      resolveEvent(
        team,
        {
          type: 'moved',
          unitUid: 'a',
          apSpent: 1,
          tiles: 1,
          fromGx: 4,
          fromGy: 5,
        },
        b,
        ledger,
      );
    }
    expect(ledger.empower.a).toEqual({ hits: 1, pct: EMPOWER_CAP_PCT });
  });

  it('stacks and expires buffs', () => {
    const team = compileTeam({
      members: [member('a', '0147', 'dratini_dragon_dance')],
    });
    const base = compileTeam({ members: [member('a', '0147')] });
    const ledger = createEffectLedger();
    const b = board([unit('a', 5, 5)]);
    const move: EffectEvent = {
      type: 'moved',
      unitUid: 'a',
      apSpent: 1,
      tiles: 1,
      fromGx: 4,
      fromGy: 5,
    };
    for (let i = 0; i < 6; i++) resolveEvent(team, move, b, ledger);
    const none = getStatMods(base, 'a', b, createEffectLedger());
    const mods = getStatMods(team, 'a', b, ledger);
    expect(mods.speedPct - none.speedPct).toBeCloseTo(1, 5);
    expect(mods.atkPct - none.atkPct).toBeCloseTo(1, 5);

    const timed = teamWith({
      on: 'moved',
      do: [
        { do: 'buff', stat: 'def', pct: 0.5, ms: 2000, to: { pick: 'self' } },
      ],
    });
    const clock = createEffectLedger();
    resolveEvent(timed, move, b, clock);
    expect(getStatMods(timed, 'a', b, clock).defPct).toBe(0.5);
    resolveEvent(timed, { type: 'tick', dtMs: 2000 }, b, clock);
    expect(getStatMods(timed, 'a', b, clock).defPct).toBe(0);
  });

  it('applies auras to allies in range only', () => {
    const team = teamWith({
      mod: 'stat',
      stat: 'speed',
      pct: 0.2,
      to: allies(2),
    });
    const at = (gx: number): number =>
      getStatMods(
        team,
        'b',
        board([unit('a', 5, 5), unit('b', gx, 5)]),
        createEffectLedger(),
      ).speedPct;
    expect(at(7)).toBe(0.2);
    expect(at(8)).toBe(0);
  });

  it('makes the most charged ally cast for free', () => {
    const team = compileTeam({
      members: [
        member('a', '0035', 'clefairy_metronome'),
        member('b', '0004'),
        member('c', '0004'),
      ],
    });
    const requests = resolveEvent(
      team,
      { type: 'ultCast', unitUid: 'a', gx: 5, gy: 6 },
      board([
        unit('a', 5, 5),
        unit('b', 6, 5, { ult: 40 }),
        unit('c', 4, 5, { ult: 80 }),
      ]),
      createEffectLedger(),
    );
    expect(ofType(requests, 'freeUlt')).toEqual([
      { type: 'freeUlt', unitUid: 'c', power: 0.75, depth: 1 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Reactions through the resolver
// ---------------------------------------------------------------------------

describe('Direct hits', () => {
  it('arcs once to every Soaked enemy in reach', () => {
    const team = compileTeam({ members: [member('a', '0025')] });
    const t = enemy('t', 5, 6, { soaked: 1 });
    const near = enemy('n', 7, 6, { soaked: 1 });
    const dry = enemy('d', 6, 6);
    const far = enemy('f', 9, 6, { soaked: 1 });
    const b = board([unit('a', 5, 5)], [t, near, dry, far]);
    const arced = new Set<string>();
    const hit = { element: 'Electric' as const, kind: 'ult' as const, arced };
    const first = resolveHit(team, basic(t, hit), b, createEffectLedger());
    expect(first.reactions).toEqual(['conduct']);
    expect(ofType(first.requests, 'damage')).toEqual([
      expect.objectContaining({ enemyUid: 'n', amount: 20, kind: 'reaction' }),
    ]);
    // The same Ult hitting the neighbour does not arc back.
    const second = resolveHit(team, basic(near, hit), b, createEffectLedger());
    expect(ofType(second.requests, 'damage').map((r) => r.enemyUid)).toEqual([
      'f',
    ]);
  });

  it('adds Thunder Stone and Loaded Dice to every arc', () => {
    const team = compileTeam({
      members: [member('a', '0025')],
      artifacts: ['thunder_stone', 'loaded_dice'],
    });
    const t = enemy('t', 5, 6, { soaked: 1 });
    const far = enemy('f', 9, 6, { soaked: 1 });
    const { requests } = resolveHit(
      team,
      basic(t, { element: 'Electric' }),
      board([unit('a', 5, 5)], [t, far]),
      createEffectLedger(),
    );
    expect(ofType(requests, 'damage')[0]).toMatchObject({
      enemyUid: 'f',
      amount: 26,
    });
    expect(
      ofType(requests, 'status').find((r) => r.enemyUid === 'f')?.application,
    ).toMatchObject({ kind: 'shock', stacks: 1 });
  });

  it('bursts Poison around the target on Combust', () => {
    const team = compileTeam({ members: [member('a', '0004')] });
    const t = enemy('t', 5, 6, { poison: 5 });
    const near = enemy('n', 6, 7);
    const far = enemy('f', 7, 6);
    const { reactions, requests } = resolveHit(
      team,
      basic(t, { element: 'Fire' }),
      board([unit('a', 5, 5)], [t, near, far]),
      createEffectLedger(),
    );
    expect(reactions).toEqual(['combust']);
    expect(
      ofType(requests, 'damage').map((r) => [r.enemyUid, r.amount]),
    ).toEqual([
      ['t', 360],
      ['n', 360],
    ]);
  });

  it('adds conditional damage and Shatter to the hit itself', () => {
    const team = compileTeam({
      members: [member('a', '0027', 'sandshrew_venom_claws')],
    });
    const poisoned = enemy('t', 5, 6, { poison: 5 });
    const frozen = enemy('f', 5, 6, { chill: 5 });
    const b = board([unit('a', 5, 5)], [poisoned, frozen]);
    expect(
      resolveHit(team, basic(poisoned), b, createEffectLedger()).damage,
    ).toBe(70); // +8% per stack
    const shatter = resolveHit(
      team,
      basic(frozen, { element: 'Ground' }),
      b,
      createEffectLedger(),
    );
    expect(shatter).toMatchObject({ damage: 125, reactions: ['shatter'] });
  });

  it('spreads Steam to neighbours', () => {
    const team = compileTeam({ members: [member('a', '0037')] });
    const t = enemy('t', 5, 6, { soaked: 1 });
    const near = enemy('n', 6, 6);
    const b = board([unit('a', 5, 5)], [t, near]);
    const result = applyStatusRequest(
      team,
      {
        type: 'status',
        enemyUid: 't',
        application: makeStatusApplication('burn', 1, 'a', 100),
        depth: 1,
      },
      b,
      createEffectLedger(),
    );
    expect(result.reaction).toBe('steam');
    expect(near.statuses.steamMs).toBeGreaterThan(0);
  });

  it('fires no on-attack effects from Ult hits', () => {
    const team = compileTeam({ members: [member('a', '0001')] });
    const t = enemy('t', 5, 6);
    const b = board([unit('a', 5, 5)], [t]);
    expect(
      resolveHit(team, basic(t, { kind: 'ult' }), b, createEffectLedger())
        .requests,
    ).toEqual([]);
    expect(
      ofType(
        resolveHit(team, basic(t), b, createEffectLedger()).requests,
        'status',
      ),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Guards, walls and relics
// ---------------------------------------------------------------------------

describe('Guards and walls', () => {
  it('redirects structure damage to Living Wall', () => {
    const team = compileTeam({
      members: [member('a', '0095', 'onix_living_wall')],
    });
    const w = wall('w', 6, 5);
    const result = resolveStructureDamage(
      team,
      w,
      100,
      board([unit('a', 5, 5)], [], [w]),
    );
    expect(result.damage).toEqual([{ structureUid: 'w', amount: 50 }]);
    expect(result.redirect).toEqual({ unitUid: 'a', amount: 50 });
  });

  it('uses the best guard instead of adding them up', () => {
    const guard: ModEffect = {
      mod: 'guard',
      covers: 'structures',
      pct: 0.4,
      radius: 3,
    };
    const team = teamWith(guard, { ...guard, pct: 0.25 });
    const w = wall('w', 6, 5);
    const b = board([unit('a', 5, 5)], [], [w]);
    expect(resolveStructureDamage(team, w, 100, b).damage[0].amount).toBe(60);
  });

  it('shares damage between connected walls without losing any', () => {
    const team = compileTeam({
      members: [],
      artifacts: ['fortification_core', 'sticky_barb'],
    });
    const walls = [wall('w', 6, 5), wall('x', 6, 6), wall('y', 6, 4)];
    const result = resolveStructureDamage(
      team,
      walls[0],
      101,
      board([], [], [...walls, wall('far', 9, 5)]),
    );
    expect(result.damage.map((d) => d.structureUid)).toEqual(['w', 'x', 'y']);
    expect(result.damage.reduce((n, d) => n + d.amount, 0)).toBe(101);
    expect(result.reflected).toBe(35);
  });

  it('applies relics to the whole team and class upgrades to one class', () => {
    const team = compileTeam({
      members: [member('a', '0025'), member('b', '0007')],
      artifacts: ['toxic_orb', 'smoke_ball'],
      upgrades: ['defender_iron_plate'],
    });
    expect(team.units.a.rules.poisonMaxStacks).toBe(12);
    expect(team.units.b.rules.poisonMaxStacks).toBe(12);
    expect(team.rules.poisonIdleMs).toBe(600);
    expect(team.units.b.triggers.damaged?.length ?? 0).toBeGreaterThan(
      team.units.a.triggers.damaged?.length ?? 0,
    );
  });
});

// ---------------------------------------------------------------------------
// Loop safety
// ---------------------------------------------------------------------------

/** Applies requests the way the simulation does, following every chain. */
class MiniSim {
  readonly ledger = createEffectLedger();
  steps = 0;
  ap = 0;
  casts = 0;
  freeCasts = 0;

  constructor(
    readonly team: CompiledTeam,
    readonly board: BoardView,
  ) {
    this.emit({ type: 'waveStart' });
  }

  emit(event: EffectEvent): void {
    this.apply(resolveEvent(this.team, event, this.board, this.ledger));
  }

  attack(uid: string, target: EnemyView): void {
    const hit = resolveHit(
      this.team,
      {
        unitUid: uid,
        target,
        damage: 50,
        element: this.team.units[uid].element,
        kind: 'basic',
      },
      this.board,
      this.ledger,
    );
    this.apply(hit.requests);
  }

  cast(uid: string, depth = 0): void {
    const caster = this.board.units.find((u) => u.uid === uid)!;
    if (depth === 0) {
      caster.ult = 0;
      this.casts += 1;
    } else {
      this.freeCasts += 1;
    }
    const [target] = this.board.enemies;
    this.emit({
      type: 'ultCast',
      unitUid: uid,
      gx: target.gx,
      gy: target.gy,
      depth,
    });
    for (const e of this.board.enemies) {
      this.apply(
        resolveHit(
          this.team,
          {
            unitUid: uid,
            target: e,
            damage: 100,
            element: this.team.units[uid].element,
            kind: 'ult',
          },
          this.board,
          this.ledger,
        ).requests,
      );
    }
  }

  private apply(requests: readonly EffectRequest[]): void {
    for (const r of requests) {
      this.steps += 1;
      if (this.steps > 200_000) throw new Error('Effects never settle');
      if (r.type === 'damage') {
        // Worst case: every bit of effect damage counts as a kill, and the
        // enemy respawns at once.
        const target = this.board.enemies.find((e) => e.uid === r.enemyUid)!;
        this.emit({
          type: 'kill',
          unitUid: r.sourceUid,
          enemy: { ...target, hp: 0 },
          kind: r.kind,
          empowered: true,
          depth: r.depth,
        });
      } else if (r.type === 'status') {
        this.apply(
          applyStatusRequest(this.team, r, this.board, this.ledger).requests,
        );
      } else if (r.type === 'charge') {
        const u = this.board.units.find((x) => x.uid === r.unitUid)!;
        const extra = Math.max(0, u.ult + r.amount - u.ultMax);
        u.ult = Math.min(u.ultMax, u.ult + r.amount);
        if (extra > 0) {
          this.emit({
            type: 'ultOverflow',
            unitUid: u.uid,
            amount: extra,
            depth: r.depth,
          });
        }
      } else if (r.type === 'freeUlt') {
        this.cast(r.unitUid, r.depth);
      } else if (r.type === 'ap') {
        this.ap += r.amount;
      } else if (r.type === 'rebuild') {
        const s = this.board.structures.find((x) => x.uid === r.structureUid)!;
        this.emit({ type: 'structureBroken', structure: s, depth: 1 });
      }
    }
  }
}

function crowd(): EnemyView[] {
  return [0, 1, 2, 3, 4, 5].map((i) =>
    enemy(`e${i}`, 5 + (i % 3), 6 + Math.floor(i / 3), {
      poison: 8,
      soaked: 1,
      shock: 2,
    }),
  );
}

describe('Loop safety', () => {
  const everything = {
    artifacts: Object.keys(ARTIFACT_CATALOG),
    upgrades: CLASS_MINOR_UPGRADES.map((u) => u.id),
  };
  const sixth = <T>(list: readonly T[], from: number): T[] =>
    [0, 1, 2, 3, 4, 5].map((i) => list[(from + i) % list.length]);
  const itemIds = Object.keys(HELD_ITEM_CATALOG);
  const spots = [
    [4, 5],
    [5, 5],
    [6, 5],
    [4, 4],
    [5, 4],
    [6, 4],
  ];

  function simFor(lines: readonly string[], branchIndex: number): MiniSim {
    const members = lines.map((id, i) =>
      member(`u${i}`, id, POKEMON_SPECIES[id].branches[branchIndex].id, [
        itemIds[(i * 3) % itemIds.length],
        itemIds[(i * 3 + 1) % itemIds.length],
      ]),
    );
    return new MiniSim(
      compileTeam({ members, ...everything }),
      board(
        spots.map(([gx, gy], i) => unit(`u${i}`, gx, gy, { ult: 99 })),
        crowd(),
        [wall('w', 3, 5), wall('x', 7, 5)],
      ),
    );
  }

  const cases = ACTIVE_LINE_BASE_IDS.flatMap((_, i) =>
    i % 5 === 0 ? [0, 1, 2].map((b) => [i, b] as const) : [],
  );

  it.each(cases)(
    'settles with every relic and upgrade (lines from %i, branch %i)',
    (from, branchIndex) => {
      const sim = simFor(sixth(ACTIVE_LINE_BASE_IDS, from), branchIndex);
      for (let round = 0; round < 5; round++) {
        for (let i = 0; i < 6; i++) {
          const uid = `u${i}`;
          const target = sim.board.enemies[(round + i) % 6];
          sim.attack(uid, target);
          sim.cast(uid);
          sim.emit({
            type: 'moved',
            unitUid: uid,
            apSpent: 1,
            tiles: 2,
            fromGx: 5,
            fromGy: 3,
          });
          sim.emit({
            type: 'structureHit',
            structure: sim.board.structures[0],
            attacker: target,
            damage: 40,
          });
          sim.emit({
            type: 'structureBroken',
            structure: sim.board.structures[1],
          });
        }
        sim.emit({ type: 'tick', dtMs: 1000 });
      }
      expect(sim.ap).toBeLessThanOrEqual(AP_REFUND_CAP);
      // Free casts come from real casts only, never from other free casts.
      expect(sim.freeCasts).toBeLessThanOrEqual(sim.casts * 3);
      expect(sim.steps).toBeLessThan(200_000);
    },
  );

  it('never lets effects refill a whole Ult bar between casts', () => {
    // Six Supports that all charge each other on every cast.
    const members = spots.map((_, i) =>
      member(`u${i}`, '0122', 'mr_mime_encore', ['kings_rock']),
    );
    const sim = new MiniSim(
      compileTeam({ members, ...everything }),
      board(
        spots.map(([gx, gy], i) => unit(`u${i}`, gx, gy, { ult: 100 })),
        crowd(),
      ),
    );
    let casts = 0;
    for (let round = 0; round < 50; round++) {
      for (const u of sim.board.units) {
        if (u.ult >= u.ultMax) {
          sim.cast(u.uid);
          casts += 1;
        }
      }
    }
    expect(casts).toBe(6);
    for (const u of sim.board.units) {
      expect(u.ult).toBeLessThanOrEqual(u.ultMax * EFFECT_CHARGE_CAP);
    }
  });

  it('never refunds more AP than a move cost', () => {
    const team = compileTeam({
      members: [member('a', '0058', 'growlithe_extreme_speed')],
      artifacts: ['shed_shell'],
      upgrades: everything.upgrades,
    });
    const ledger = createEffectLedger();
    const b = board([unit('a', 5, 5)]);
    let refunded = 0;
    for (let i = 0; i < 20; i++) {
      const now = ofType(
        resolveEvent(
          team,
          {
            type: 'moved',
            unitUid: 'a',
            apSpent: 1,
            tiles: 1,
            fromGx: 4,
            fromGy: 5,
          },
          b,
          ledger,
        ),
        'ap',
      ).reduce((n, r) => n + r.amount, 0);
      expect(now).toBeLessThanOrEqual(1);
      refunded += now;
    }
    expect(refunded).toBeLessThanOrEqual(3);
  });

  it('caps AP refunds of the whole team per wave', () => {
    const team = teamWith({ on: 'kill', do: [{ do: 'ap', amount: 1 }] });
    const ledger = createEffectLedger();
    const dead = enemy('t', 5, 6, {}, { hp: 0 });
    let total = 0;
    for (let i = 0; i < 50; i++) {
      total += resolveEvent(
        team,
        { type: 'kill', unitUid: 'a', enemy: dead, kind: 'basic' },
        board([unit('a', 5, 5)]),
        ledger,
      ).length;
    }
    expect(total).toBe(AP_REFUND_CAP);
  });

  it('ignores events deeper than the limit', () => {
    const team = teamWith({ on: 'kill', do: [{ do: 'gold', amount: 1 }] });
    const dead = enemy('t', 5, 6, {}, { hp: 0 });
    const at = (depth: number): number =>
      resolveEvent(
        team,
        { type: 'kill', unitUid: 'a', enemy: dead, kind: 'effect', depth },
        board([unit('a', 5, 5)]),
        createEffectLedger(),
      ).length;
    expect(at(MAX_EFFECT_DEPTH)).toBe(1);
    expect(at(MAX_EFFECT_DEPTH + 1)).toBe(0);
  });

  it('keeps damage over time out of reactions', () => {
    // A Burn tick on a Poisoned enemy must not Combust it.
    const state = enemy('t', 5, 6, { poison: 5, burn: 3 }).statuses;
    tickStatuses(state, 1000);
    onEnemyTilesMoved(state, 1);
    expect(getStacks(state, 'poison')).toBe(5);
  });
});
