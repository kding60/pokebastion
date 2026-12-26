# AGENTS.md

Guidelines for coding agents working in **PokéBastion TD**.

## Project Overview

- **Stack:** TypeScript (`strict: true`), Phaser 3, Vite, Vitest, ESLint 10, Prettier, Husky + `lint-staged`.
- **Entry points:** [src/main.ts](src/main.ts) (Phaser canvas with `Phaser.Scale.RESIZE`, and `HudOverlay`), [src/scenes/BootScene.ts](src/scenes/BootScene.ts), [src/scenes/BattleScene.ts](src/scenes/BattleScene.ts), [src/ui/HudOverlay.ts](src/ui/HudOverlay.ts), [src/engine/sim/RunSim.ts](src/engine/sim/RunSim.ts) (the game itself, without rendering).
- **Docs:** [README.md](README.md), [docs/developer-guide.md](docs/developer-guide.md) (directory map and recipes for adding content), [docs/architecture.md](docs/architecture.md), [docs/gdd.md](docs/gdd.md) (see Section 19 for current prototype status), [docs/agent-guidelines.md](docs/agent-guidelines.md) (UI/UX & Phaser polish standards).

## Required Verification Commands

Before finishing any code change or opening a PR, run:

```bash
npm run lint
npm run format:check
npm test
npm run build
npm run test:e2e   # Playwright browser smoke suite (when changing UI, Phaser scenes, or combat flow)
npm run check:bundle          # after the build, when adding code, data, or styles
npm run check:assets          # half a minute; when adding or changing files in public/assets
npm run balance -- --check    # about a minute; when changing numbers, effects, waves, or the bots
```

- `lint` and `test:e2e` must not run at the same time: Playwright deletes `test-results/` while ESLint reads it. Build before `test:e2e`, which tests `dist/`.
- Husky's `.husky/pre-commit` runs `npx lint-staged` (`eslint --fix` + `prettier --write`) on staged files.

## Skills

Step-by-step instructions for recurring work are in `.claude/skills/`. Read the `SKILL.md` before starting:

- [balance-tuning](.claude/skills/balance-tuning/SKILL.md) — find out why a build, card, or difficulty is too strong or too weak, and fix it.
- [asset-loading](.claude/skills/asset-loading/SKILL.md) — add images, sprites, or sounds without making the game slower to load.
- [game-screenshots](.claude/skills/game-screenshots/SKILL.md) — the before and after screenshots that UI changes need.

To add Pokémon, branches, relics, or waves, follow [docs/developer-guide.md, section 4](docs/developer-guide.md#4-adding-content).

## Testing Guidelines (3-Layer Pyramid)

When adding new Pokémon, items, artifacts, maps, or combat mechanics:

1. **Unit Tests (`tests/`, Vitest):**
   - Put all stat math, damage/effect formulas, pathfinding, economy, and save logic as pure functions in `src/engine/` (`combat.ts`, `rules.ts`, `effects.ts`, `status.ts`, `pathfinding.ts`, `save.ts`) with zero Phaser/DOM imports.
   - Verify every new item, artifact, branch special, and unit/enemy formula with deterministic table-driven Vitest tests (e.g., `tests/combat.test.ts`, `tests/rules.test.ts`).
   - Test what happens in a running battle on `RunSim`, in `tests/sim/`. `tests/sim/coverage.test.ts` fails when a new effect never does anything in a fight.
2. **Data & Manifest Integrity (`tests/dataIntegrity.test.ts`):**
   - Every new species, enemy, VFX, and audio key must pass `tests/dataIntegrity.test.ts` (valid manifests, finite positive stats, unique IDs, valid SFX/VFX mappings).
3. **E2E Smoke Tests (`e2e/`, Playwright):**
   - Do **not** write an E2E test per Pokémon or per item. Keep `e2e/game.spec.ts` focused on one smoke test per integration hook (boot/modals, draft/build/shop/inspector, wave combat → reward, 1 AP walk/defeat/restart/save) with `pageerror` and `console.error` guards.

## Architecture & Coding Conventions

1. **Keep `src/engine/` framework-free:**
   - Nothing in `src/engine/` may import `phaser` or use DOM APIs.
   - Implement new game math, pathfinding, economy, and reward rules as pure functions in `src/engine/` with Vitest unit tests in `tests/`.
   - Battle behaviour belongs in `src/engine/sim/`, not in `BattleScene`. `RunSim` advances in fixed 25 ms steps and uses only its seeded `sim.rng`, never `Math.random()` or the clock. The balance bots play the same `RunSim`.
   - Cards are data: write effects with the builders in `src/engine/effectTypes.ts`. The card text, the simulation, and the bots all read them.
   - A new kind of effect also needs a price in `src/engine/sim/bots/valuation.ts`. If the bots misjudge it, they play it badly and the balance numbers mislead.
2. **Preserve the HUD boundary:**
   - `HudOverlay` (`src/ui/HudOverlay.ts`) renders from `GameSnapshot` events emitted by `BattleScene` and triggers actions via public methods on `BattleScene`. Modals are in `src/ui/modals/`, styles in `src/ui/styles/`. Do not mutate simulation state from the UI layer.
3. **TypeScript & Lint rules:**
   - Avoid `any` (`@typescript-eslint/no-explicit-any` is an error) and unused locals/parameters (`noUnusedLocals`, `noUnusedParameters`, `no-useless-assignment`).
   - Match Prettier config: single quotes, semicolons, trailing commas (`.prettierrc`).
4. **Assets & Data Integrity:**
   - `public/assets/` and its `manifest.json` files are committed. Do not run `scripts/sync-assets.mjs` unless regenerating manifests from local asset packs.
   - Keep loading fast: compress every new file, and add nothing to `BootScene` that the home screen can appear without. Follow the [asset-loading](.claude/skills/asset-loading/SKILL.md) skill; `npm run check:assets` and `e2e/loading.spec.ts` enforce it.
   - Any species, VFX, or structure changes in `src/data/` must pass `tests/dataIntegrity.test.ts` (`npm test`).
5. **UI/UX & Phaser Polish Standards:**
   - Follow [docs/agent-guidelines.md](docs/agent-guidelines.md) (synthesizing [`pbakaus/impeccable`](https://github.com/pbakaus/impeccable), [`pmarashian/cursor-agent-skills/phaser-gamedev`](https://github.com/pmarashian/cursor-agent-skills/tree/main/phaser-gamedev), and [`gamedev-skills/awesome-gamedev-agent-skills/game-ui-ux`](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/blob/main/skills/disciplines/game-ui-ux/SKILL.md)).
   - Keep `HudOverlay` strictly event-driven (`GameSnapshot`), keyboard/focus-accessible (`Escape` handling, `:focus-visible`, modal focus management), and visually verified via headless Playwright checks when changing UI.
   - **UI Screenshot Comparison:** Whenever making changes to UI (`src/ui/`, `index.html`, or HUD/modal rendering), capture **before and after** screenshots via headless Playwright across the affected views/states and attach/embed them in your final response (or PR) for visual comparison.
   - Keep `BattleScene` animation `delta`-based, respect Phaser `ScaleManager`, and avoid per-frame GC churn.
6. **Keep Docs in Sync:**
   - If you change gameplay rules, unit classes/costs, controls, or module structure, update [README.md](README.md), [docs/architecture.md](docs/architecture.md), [docs/developer-guide.md](docs/developer-guide.md), and Section 19 of [docs/gdd.md](docs/gdd.md) in the same change.
