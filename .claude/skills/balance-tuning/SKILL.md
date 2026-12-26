---
name: balance-tuning
description: Measure and tune game balance in PokéBastion with the bots. Use when a build, Pokémon, branch, relic, wave, boss or difficulty seems too strong or too weak, when win rates should change, or after a change to numbers, effects or bots makes `npm run balance -- --check` fail.
---

# Balance tuning

Bots play the real simulation (`src/engine/sim/`), so win rates describe the real game, as far as the bots play it well. Find the cause before you change a number.

## 1. Measure

Compare the five builds, once with each kind of save:

```bash
npm run balance -- --bot expert --difficulty normal,hard --tag all --runs 120 --jobs 3 --seed 5001 --json OUT/starter.json
npm run balance -- --bot expert --difficulty hard --tag all --runs 150 --jobs 3 --seed 5001 --collection full --potential 5 --json OUT/full.json
```

- Each takes 30-60 seconds. Write the JSON to a temporary folder, not the repo. Keep `--jobs` at 3 and do not run two at once: they fill the CPU.
- **Use at least 100 runs per build.** With 30 runs a win rate is off by up to 18 points by chance, with 100 by up to 10, with 150 by up to 8.
- A build can be weak with one kind of save and fine with the other. Look at both.
- `--bot average` stands for an ordinary player and is what Easy and Normal are tuned for. `expert` is for comparing builds and for Hard and Expert.

## 2. Find the cause

```bash
node scripts/balance-builds.mjs OUT/full.json storm,toxic
```

This prints what each build drafts, who deals its damage, and the win rate with each branch. Look for:

- **A branch that most runs of the build take but that wins less than its rivals.** The branch is weak, or the bot overrates it.
- **A build whose namesake Pokémon do little damage.** Its core idea does not pay.
- **One Pokémon or branch in every strong build.** Weaken that, not the builds.

Branches seen in few runs, or bought late by runs that were already winning, look better than they are.

Then check the bot's opinion. `src/engine/sim/bots/valuation.ts` prices each effect. If it assumes more than the effect does in a fight, the bot picks bad cards and a buff can make the build _lose_ more. Compare its assumption with what happens in a battle (the hooks in `src/engine/sim/hooks.ts` see every hit) and correct the price first.

## 3. Change one cause

- Prefer cards that only the odd build uses, so the others stay put. A change to a shared rule (`STATUS_TUNING`, `REACTION_TUNING`) moves every team.
- A build that is only weak with starters needs a change to a starter line's branch; one that is only strong with a full save, a change to a line that starters lack.
- To move a whole difficulty, use `enemyHpMult` in `src/data/waves.ts`; for a single wave, its `hpMult`.
- Card text is generated from the effects. Do not write numbers by hand.

## 4. Measure again

- Run step 1 again with **new seeds**. Tuning on the same seeds fits their luck.
- While trying values, measure only the build you change (`--tag storm`). At the end measure all five.
- Builds within about 10 points of their average are even enough.

## 5. Finish

```bash
npm run balance -- --check --jobs 3
npm test
```

- If `--check` fails, decide whether the game or the goal is wrong. Move a band in `src/engine/balanceCheck.ts` only when the goal itself changed, and tell the user.
- Tests with old numbers in them (`tests/effects.test.ts`, `tests/status.test.ts`, `tests/sim/effects.test.ts`) need the new ones. Work the new value out by hand; do not copy it from the failure.
- Update `docs/gdd.md` if a rule changed, and run the other checks in `AGENTS.md`.
- Report win rates before and after with the number of runs, and say which differences are within chance.
