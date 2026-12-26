import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STATUS_RULES,
  REACTION_TUNING,
  STATUS_KINDS,
  STATUS_SPECS,
  STATUS_TUNING,
  addSlow,
  addSteam,
  addStun,
  applyStatus,
  countStatusKinds,
  createStatusState,
  getMissChance,
  getMoveFactor,
  getStacks,
  getStatusPower,
  hasAnyStatus,
  isDisabled,
  makeStatusApplication,
  onEnemyTilesMoved,
  reactToHit,
  removeStacks,
  tickStatuses,
} from '../src/engine/status';
import type { StatusDamage, StatusRules } from '../src/engine/status';
import type { StatusKind } from '../src/types';

const ATK = 100;

function enemyWith(
  piles: Partial<Record<StatusKind, number>>,
  uid = 'a',
  atk = ATK,
) {
  const state = createStatusState();
  for (const kind of STATUS_KINDS) {
    const stacks = piles[kind];
    if (stacks) {
      applyStatus(state, makeStatusApplication(kind, stacks, uid, atk));
    }
  }
  return state;
}

const rules = (changes: Partial<StatusRules>): StatusRules => ({
  ...DEFAULT_STATUS_RULES,
  ...changes,
});

const sum = (list: readonly StatusDamage[]): number =>
  list.reduce((total, d) => total + d.amount, 0);

describe('Status stacks', () => {
  it.each(STATUS_KINDS.filter((k) => k !== 'chill'))(
    'caps %s and refreshes its duration',
    (kind) => {
      const spec = STATUS_SPECS[kind];
      const state = enemyWith({ [kind]: 99 });
      expect(getStacks(state, kind)).toBe(spec.maxStacks);
      tickStatuses(state, spec.durationMs - 100);
      expect(getStacks(state, kind)).toBe(spec.maxStacks);
      applyStatus(state, makeStatusApplication(kind, 1, 'a', ATK));
      tickStatuses(state, spec.durationMs - 100);
      expect(getStacks(state, kind)).toBe(spec.maxStacks);
      tickStatuses(state, 100);
      expect(getStacks(state, kind)).toBe(0);
    },
  );

  it('replaces the weakest stacks at the cap, never stronger ones', () => {
    const state = enemyWith({ poison: 8 }, 'weak', 10);
    applyStatus(state, makeStatusApplication('poison', 2, 'strong', 100));
    expect(getStacks(state, 'poison')).toBe(8);
    expect(getStatusPower(state, 'poison')).toBeCloseTo(6 * 0.9 + 2 * 9, 5);

    applyStatus(state, makeStatusApplication('poison', 4, 'weaker', 1));
    expect(getStatusPower(state, 'poison')).toBeCloseTo(6 * 0.9 + 2 * 9, 5);
  });

  it('applies rule changes to caps, power and duration', () => {
    const app = makeStatusApplication(
      'poison',
      20,
      'a',
      ATK,
      rules({
        poisonMaxStacks: 12,
        poisonPowerPct: 0.5,
        statusDurationPct: 0.3,
      }),
    );
    expect(app).toMatchObject({ maxStacks: 12, durationMs: 13000 });
    expect(app.power).toBeCloseTo(13.5, 5);
    const soak = makeStatusApplication(
      'soaked',
      1,
      'a',
      ATK,
      rules({ soakDurationPct: 0.4, statusDurationPct: 0.1 }),
    );
    expect(soak.durationMs).toBe(7500);
  });

  it('removes stacks and forgets empty piles', () => {
    const state = enemyWith({ poison: 5 });
    expect(removeStacks(state, 'poison', 2)).toBe(2);
    expect(getStacks(state, 'poison')).toBe(3);
    expect(removeStacks(state, 'poison', 99)).toBe(3);
    expect(state.entries.poison).toBeUndefined();
    expect(removeStacks(state, 'burn', 1)).toBe(0);
  });

  it('counts different statuses, with Frozen as Chill', () => {
    const state = enemyWith({ poison: 3, soaked: 1 });
    expect(countStatusKinds(state)).toBe(2);
    applyStatus(state, makeStatusApplication('chill', 5, 'a', ATK));
    expect(state.frozenMs).toBeGreaterThan(0);
    expect(countStatusKinds(state)).toBe(3);
    expect(hasAnyStatus(createStatusState())).toBe(false);
    const slowed = createStatusState();
    addSlow(slowed, 100);
    expect(hasAnyStatus(slowed)).toBe(true);
  });
});

describe('Status damage', () => {
  it.each([16, 100, 333, 4000])(
    'burns for the same total at a %i ms step',
    (step) => {
      const state = enemyWith({ burn: 3 });
      let total = 0;
      for (let t = 0; t < STATUS_SPECS.burn.durationMs; t += step) {
        total += sum(
          tickStatuses(state, Math.min(step, STATUS_SPECS.burn.durationMs - t)),
        );
      }
      // 3 stacks x 10% of 100 ATK x 4 seconds
      expect(total).toBe(120);
      expect(getStacks(state, 'burn')).toBe(0);
    },
  );

  it('poisons per tile moved and not while standing still', () => {
    const state = enemyWith({ poison: 5 });
    expect(sum(tickStatuses(state, 2000))).toBe(0);
    // 5 stacks x 9% of 100 ATK per tile
    expect(sum(onEnemyTilesMoved(state, 1))).toBe(45);
    expect(sum(onEnemyTilesMoved(state, 3))).toBe(135);
    expect(sum(onEnemyTilesMoved(state, 0))).toBe(0);
    expect(sum(onEnemyTilesMoved(createStatusState(), 5))).toBe(0);
  });

  it('keeps fractions of small hits', () => {
    const state = enemyWith({ poison: 1 }, 'a', 5); // 0.45 per tile
    let total = 0;
    for (let i = 0; i < 10; i++) total += sum(onEnemyTilesMoved(state, 1));
    expect(total).toBe(4);
  });

  it('credits every Pokémon for its own stacks', () => {
    const state = enemyWith({ poison: 2 }, 'a', 100);
    applyStatus(state, makeStatusApplication('poison', 3, 'b', 200));
    expect(onEnemyTilesMoved(state, 1)).toEqual([
      { kind: 'poison', sourceUid: 'a', amount: 18 },
      { kind: 'poison', sourceUid: 'b', amount: 54 },
    ]);
  });

  it('hurts idle enemies once per idle interval', () => {
    const state = enemyWith({ poison: 5 });
    expect(sum(tickStatuses(state, 1300, { poisonIdleMs: 1200 }))).toBe(45);
    // Moving restarts the idle clock.
    onEnemyTilesMoved(state, 1);
    expect(sum(tickStatuses(state, 1100, { poisonIdleMs: 1200 }))).toBe(0);
  });
});

describe('Control', () => {
  it('freezes at 5 Chill, then grants immunity', () => {
    const state = enemyWith({ chill: 4 });
    expect(isDisabled(state)).toBe(false);
    expect(
      applyStatus(state, makeStatusApplication('chill', 1, 'a', ATK)).event,
    ).toBe('freeze');
    expect(isDisabled(state)).toBe(true);
    expect(getMoveFactor(state)).toBe(0);

    tickStatuses(state, STATUS_TUNING.freezeMs);
    expect(isDisabled(state)).toBe(false);
    const chill = makeStatusApplication('chill', 5, 'a', ATK);
    expect(applyStatus(state, chill)).toEqual({ added: 0, event: null });
    tickStatuses(state, STATUS_TUNING.freezeImmuneMs);
    expect(applyStatus(state, chill).event).toBe('freeze');
  });

  it('freezes earlier when the applier has that rule', () => {
    const app = makeStatusApplication(
      'chill',
      4,
      'a',
      ATK,
      rules({ freezeStacks: 4 }),
    );
    expect(applyStatus(createStatusState(), app).event).toBe('freeze');
  });

  it('stuns with Shock once per interval, longer with more stacks', () => {
    const state = enemyWith({ shock: 3 });
    tickStatuses(state, STATUS_TUNING.shockIntervalMs - 1);
    expect(state.stunMs).toBe(0);
    tickStatuses(state, 1);
    expect(state.stunMs).toBe(3 * STATUS_TUNING.shockStunMsPerStack);
  });

  it('adds slows up to a floor', () => {
    expect(getMoveFactor(createStatusState())).toBe(1);
    expect(getMoveFactor(enemyWith({ soaked: 1 }))).toBeCloseTo(0.88, 5);
    const state = enemyWith({ soaked: 1, chill: 4 });
    addSlow(state, 1000);
    addSteam(state);
    expect(getMoveFactor(state)).toBe(STATUS_TUNING.minMoveFactor);
    expect(getMissChance(state)).toBe(REACTION_TUNING.steamMissChance);
    tickStatuses(state, REACTION_TUNING.steamMs);
    expect(getMissChance(state)).toBe(0);
  });

  it('weakens control on bosses but never removes it', () => {
    const frozen = enemyWith({ chill: 5 });
    expect(isDisabled(frozen, true)).toBe(false);
    expect(getMoveFactor(frozen, true)).toBeCloseTo(
      1 - STATUS_TUNING.bossFrozenSlow * STATUS_TUNING.bossSlowEffect,
      5,
    );
    const soaked = enemyWith({ soaked: 1 });
    expect(getMoveFactor(soaked, true)).toBeCloseTo(0.94, 5);
    const stunned = createStatusState();
    addStun(stunned, 1000, true);
    expect(stunned.stunMs).toBe(250);
    const shocked = enemyWith({ shock: 3 });
    tickStatuses(shocked, 1500, { isBoss: true });
    expect(shocked.stunMs).toBe(Math.round(450 * 0.25));
  });
});

describe('Reactions', () => {
  it('conducts Electric hits on Soaked enemies and leaves Soaked in place', () => {
    const state = enemyWith({ soaked: 1 });
    const hit = { element: 'Electric' as const, damage: 50 };
    expect(reactToHit(state, hit)).toMatchObject({
      bonusDamage: 20,
      conduct: { damage: 20, radius: 3, shock: 0 },
    });
    expect(getStacks(state, 'soaked')).toBe(1);
    expect(
      reactToHit(state, { element: 'Grass', damage: 50 }).conduct,
    ).toBeNull();
    expect(
      reactToHit(
        state,
        { element: 'Flying', damage: 50 },
        rules({ conductAny: 1, conductPct: 1, conductRadius: 4 }),
      ).conduct,
    ).toMatchObject({ damage: 50, radius: 4 });
    expect(reactToHit(createStatusState(), hit).conduct).toBeNull();
  });

  it('combusts 3 or more Poison with Fire hits', () => {
    const fire = { element: 'Fire' as const, damage: 50 };
    const small = enemyWith({ poison: 2 });
    expect(reactToHit(small, fire).combust).toBeNull();
    expect(getStacks(small, 'poison')).toBe(2);

    const state = enemyWith({ poison: 5 });
    // 5 stacks x 9 per tile x 8 tiles
    expect(reactToHit(state, fire).combust).toEqual({
      damage: 360,
      radius: 1,
      stacks: 5,
    });
    expect(getStacks(state, 'poison')).toBe(0);
  });

  it('keeps part of the Poison with the Flame Orb rule', () => {
    const state = enemyWith({ poison: 8 });
    const { combust } = reactToHit(
      state,
      { element: 'Fire', damage: 1 },
      rules({ combustKeep: 0.5, combustPct: 0.5 }),
    );
    expect(combust).toMatchObject({ stacks: 4, damage: 432 });
    expect(getStacks(state, 'poison')).toBe(4);
  });

  it('turns Burn plus Soaked into Steam from either side', () => {
    for (const [first, second] of [
      ['burn', 'soaked'],
      ['soaked', 'burn'],
    ] as const) {
      const state = enemyWith({ [first]: 1 });
      const result = applyStatus(
        state,
        makeStatusApplication(second, 1, 'a', ATK),
      );
      expect(result.event).toBe('steam');
      expect(getStacks(state, 'burn')).toBe(0);
      expect(getStacks(state, 'soaked')).toBe(0);
    }
    const kept = enemyWith({ soaked: 1 });
    applyStatus(
      kept,
      makeStatusApplication(
        'burn',
        2,
        'a',
        ATK,
        rules({ steamKeepsSoaked: 1 }),
      ),
    );
    expect(getStacks(kept, 'soaked')).toBe(1);
    expect(getStacks(kept, 'burn')).toBe(0);
  });

  it.each(['Rock', 'Ground', 'Fighting'] as const)(
    'shatters Frozen enemies with %s hits',
    (element) => {
      const state = enemyWith({ chill: 5 });
      const result = reactToHit(state, { element, damage: 40 });
      expect(result).toMatchObject({ shattered: true, bonusDamage: 60 });
      expect(state.frozenMs).toBe(0);
      expect(state.freezeImmuneMs).toBe(STATUS_TUNING.freezeImmuneMs);
      expect(reactToHit(state, { element, damage: 40 }).shattered).toBe(false);
    },
  );
});
