# PokéBastion TD — Developer Onboarding Guide

Welcome to **PokéBastion TD**. This guide explains how the codebase is structured, how data flows between the simulation, the Phaser scene, and the DOM UI, and how to add content. To jump to a recipe, see [section 4](#4-adding-content).

---

## 1. Tech Stack & Tooling

- **Engine / Rendering:** Phaser 3 (`^3.90.0`), TypeScript (`^5.7.2`), Vite (`^6.2.0`)
- **UI:** Vanilla DOM + CSS (`src/ui/`, `src/styles.css`, `index.html`) — no React/Vue
- **Unit & Integration Tests:** Vitest (`npm test`)
- **End-to-End Tests:** Playwright (`npm run test:e2e`)
- **Linting & Formatting:** ESLint + Prettier (`husky` + `lint-staged` run them on commit)

---

## 2. Mental Model: Pure Engine + Phaser Scene + DOM HUD

The most important rule in this repository is the **three-layer split**:

```mermaid
flowchart LR
  Data["src/data/\nStatic catalogs (species, items, maps, waves, classes)"] --> Engine["src/engine/\nPure TypeScript rules (NO Phaser imports)"]
  Engine <-->|RunSim: commands in, events out| Scene["src/scenes/BattleScene.ts\nPhaser loop, rendering, input, VFX"]
  Scene -->|emits 'snapshot' GameSnapshot| HUD["src/ui/HudOverlay.ts\nDOM/CSS rendering & modals"]
  HUD -->|calls public methods on BattleScene| Scene
```

1. **`src/data/`** holds static definitions and balance tables.
2. **`src/engine/`** holds **framework-free** pure TypeScript functions (A* pathfinding, damage/stat formulas, economy, meta-progression, save serialization). Because there are zero Phaser imports here, all core logic is fast to unit-test in Vitest. `src/engine/sim/` is the running game itself (`RunSim`): state, player commands, and combat in fixed 25 ms steps. The balance bots play the same `RunSim`.
3. **`src/scenes/BattleScene.ts`** draws a `RunSim` and forwards pointer input to it: grid rendering, sprites, audio triggers, and VFX (in `src/scenes/battle/`). Whenever UI-visible state changes, it emits a `GameSnapshot` event.
4. **`src/ui/HudOverlay.ts`** (with the other files in `src/ui/`) subscribes to `snapshot` events, renders the HUD/modals in DOM, and forwards user actions back to public methods on `BattleScene`.

---

## 3. Directory Map

### Entry, Types & Styling

- [`src/main.ts`](../src/main.ts) — Creates the `Phaser.Game` (`Phaser.Scale.RESIZE`, `pixelArt: true`) with `[BootScene, BattleScene]`, attaches `ResizeObserver` on `#phaser-host`, and instantiates `HudOverlay`.
- [`src/types.ts`](../src/types.ts) — Shared domain types (`GameSnapshot`, `GamePhase`, `PokemonSpecies`, `BuildTag`, `StatusKind`, etc.) and grid constants (`GRID_COLS = 28`, `GRID_ROWS = 18`, `TILE_SIZE = 32`).
- [`src/styles.css`](../src/styles.css) — Imports the HUD styles, split by area in `src/ui/styles/`.

### Static Game Data (`src/data/`)

- [`src/data/roster.ts`](../src/data/roster.ts) — The 30 playable evolution lines. Every other species is **dormant**: data and assets stay, players never see it.
- [`src/data/pokemon.ts`](../src/data/pokemon.ts) — `POKEMON_SPECIES` (`GEN1_POKEMON` + Lucario), draft costs and rarities tuned for the draft (`ROSTER_TUNING`), the 9 starters, `ENEMY_SPECIES`, and `STRUCTURE_SPECS`.
- [`src/data/gen1.ts`](../src/data/gen1.ts) — Base stats, attack text, and VFX of all 151 Gen 1 species, active and dormant, plus their enemy versions (`GEN1_ENEMIES`).
- [`src/data/activeKits.ts`](../src/data/activeKits.ts) — Passive, Ult, and subclass of the 68 active species.
- [`src/data/branches.ts`](../src/data/branches.ts) — The 3 specializations of every active line. Eevee's evolutions have their own versions.
- [`src/data/evolutions.ts`](../src/data/evolutions.ts) — Linear and Eevee evolution chains (`EVOLUTION_NEXT`).
- [`src/data/classes.ts`](../src/data/classes.ts) — 6 classes, 18 subclasses, and 18 class upgrades (3 per class).
- [`src/data/items.ts`](../src/data/items.ts) — 24 held items (`HELD_ITEM_CATALOG`) and 27 relics (`ARTIFACT_CATALOG`; "artifact" is the code name for relic).
- [`src/data/waves.ts`](../src/data/waves.ts) — The 15 waves (`WAVE_DEFINITIONS`) and the difficulty multipliers (`RUN_DIFFICULTIES`).
- [`src/data/bosses.ts`](../src/data/bosses.ts) — Boss names, mechanics, and counterplay text.
- [`src/data/maps.ts`](../src/data/maps.ts) — `MAP_CATALOG` (Viridian Outpost) and `createGridForMap`.

### Pure Simulation Engine (`src/engine/`)

- [`src/engine/pathfinding.ts`](../src/engine/pathfinding.ts) — 8-directional A* (`findPath`) supporting `ground`, `burrow`, and `fly` movement types, `findUnitPath` for player Pokémon, portal placement, and no-build zone rules.
- [`src/engine/rules.ts`](../src/engine/rules.ts) — Draft rules, plain stat math (`getEffectiveMaxHp`, `getEffectiveAtk`, ...), prices, wave totals, and the rolls for reward cards and shop offers.
- [`src/engine/combat.ts`](../src/engine/combat.ts) — Pure combat calculations (damage, armor/DEF, crit, targeting, `special` held items, subclass passives).
- [`src/engine/effectTypes.ts`](../src/engine/effectTypes.ts) — The effect language: triggers, conditions, actions, and modifiers, with short builders such as `on(...)`.
- [`src/engine/effects.ts`](../src/engine/effects.ts) — Resolves effects for the simulation. [`effectText.ts`](../src/engine/effectText.ts) and [`kitText.ts`](../src/engine/kitText.ts) write card text from the same data.
- [`src/engine/status.ts`](../src/engine/status.ts) — Statuses, reactions, and every number that tunes them.
- [`src/engine/kits.ts`](../src/engine/kits.ts) — The `SpeciesKit` type, kits of dormant species, and entry hazards (`HAZARD_SPECS` for `stealth_rock`, `spikes`, `toxic_spikes`, `sticky_web`).
- [`src/engine/typeChart.ts`](../src/engine/typeChart.ts) — 18-type Pokémon elemental effectiveness chart (`POKEMON_ELEMENT_TYPES`).
- [`src/engine/progression.ts`](../src/engine/progression.ts) — Meta-progression constants & helpers: `UNLOCK_SHARD_COST`, `POTENTIAL_UPGRADE_COSTS` (★0–★5), `EGG_HATCH_RATES`, `EGG_DUPLICATE_SHARDS`, `FIRST_CLEAR_EGGS`, `REPEAT_WIN_EGG_DROP_CHANCE`, `PITY_WIN_THRESHOLD`, and `ACHIEVEMENTS`.
- [`src/engine/save.ts`](../src/engine/save.ts) — `localStorage` save/load (`PlayerSave`), shard & universal shard accounting, egg hatching (`hatchEggFromSave`), and the pay for won and lost runs (`applyRunVictoryRewards`, `applyRunDefeatRewards`).
- `src/engine/sim/` — `RunSim`, the headless game. Start with `RunSim.ts`, then `types.ts`, `events.ts` and `hooks.ts`. The `effect*.ts` files connect it to the effect engine. See the [architecture overview](architecture.md#the-simulation-srcenginesim).
- [`src/engine/balanceSim.ts`](../src/engine/balanceSim.ts) — Plays bot runs on `RunSim` for `npm run balance`. The bots are in `src/engine/sim/bots/`, the target win rates in `src/engine/balanceCheck.ts`.

### Phaser Scenes & Audio (`src/scenes/`, `src/audio/`)

- [`src/scenes/BootScene.ts`](../src/scenes/BootScene.ts) — Preloads ground textures, structures, and `public/assets/{pokemon,vfx}/manifest.json`. Add an asset here only if the home screen cannot appear without it; each one makes the first load longer.
- [`src/scenes/assetLoading.ts`](../src/scenes/assetLoading.ts) — Fetches Pokémon sprites on demand and VFX in the background, and registers their animations.
- [`src/scenes/BattleScene.ts`](../src/scenes/BattleScene.ts) — Draws the run and takes input through its phases (`HOME` → `DIFFICULTY_SELECT` → `DRAFT` → `PREP` → `COMBAT` → `REWARD` → `PREP` … → `VICTORY`/`DEFEAT`). There is one map, so nobody picks one. Steps the simulation, handles pointer input, and emits snapshots.
- `src/scenes/battle/` — Views for units, enemies and structures, boss telegraphs, path previews, camera, and `SimEventPresenter`, which turns simulation events into VFX, sounds and floating text.
- [`src/scenes/terrainRenderer.ts`](../src/scenes/terrainRenderer.ts) — Draws the ground, the plateau, trees, the border and portals.
- [`src/audio/sfx.ts`](../src/audio/sfx.ts) — Web Audio / procedural SFX synthesizer.

### DOM UI (`src/ui/`)

- [`src/ui/HudOverlay.ts`](../src/ui/HudOverlay.ts) — Main HUD controller: snapshot subscription, clicks (`data-action`), keyboard shortcuts, and focus.
- `hudTopBar.ts`, `hudSidePanel.ts`, `hudBottomBar.ts` — Resources and wave track; next wave, build, and shop tabs; the team.
- `hudModals.ts` and `modals/` — Picks the open dialog; one file per dialog.
- `waveIntel.ts`, `rewardInsight.ts`, `draftPlan.ts`, `buildTags.ts`, `glossary.ts` — Pure helpers that work out what the HUD tells the player.
- [`src/ui/hudShared.ts`](../src/ui/hudShared.ts) — Shared HTML escaping and UI formatting helpers.

### Assets, Scripts & Tests

- `public/assets/` — Spritesheets (`pokemon/`, `vfx/`) and the board's pictures (`themes/cel25d/`, one `<kind>.png` per structure). Manifests (`manifest.json`) are committed in git. Players download these files as they are, so compress new ones first: PNGs without loss (`oxipng -o 4 --strip none`), sounds and music as Ogg Vorbis (`ffmpeg -c:a libvorbis`, `-q:a 5` for sounds and `2` for music), never WAV. `scripts/sync-assets.mjs` writes uncompressed files again.
- `scripts/` — `balance.mjs` (`npm run balance`), `sync-assets.mjs` (manifest generator for local asset pack updates), `asset-manifest.mjs` (fingerprints for the service worker, written by the build), and `check-bundle-size.mjs` (CI check).
- `tests/` — Vitest unit and data-integrity suites (`tests/*.test.ts`) and simulation tests (`tests/sim/`).
- `e2e/` — Playwright browser tests (`game.spec.ts`, `perf.spec.ts`, and `cache.spec.ts` for the service worker `public/sw.js`).

---

## 4. Adding Content

Cards describe themselves. Write effects with the builders in `src/engine/effectTypes.ts`; the card text, the simulation, and the balance bots all read that data. If the effect language cannot say what you need, extend `effectTypes.ts`, `effects.ts`, and `effectText.ts` together, with a test in `tests/effects.test.ts`. A new kind of request also needs a case in `src/engine/sim/effectRequests.ts` and a test in `tests/sim/effects.test.ts`.

After any change, run `npm test`. Before you settle on numbers, run `npm run balance` and look up your card in the report. `npm run balance -- --bot expert --tag all` compares the five builds, and `npm run balance -- --check` tells whether win rates are still on target. `tests/sim/coverage.test.ts` fails if a new effect never does anything in a fight.

New pictures and sounds follow the [asset-loading skill](../.claude/skills/asset-loading/SKILL.md), which keeps the first load short.

### Add a specialization (branch)

Each line has exactly 3 branches in `LINE_BRANCHES` (`src/data/branches.ts`), listed under the id of its base form. To change one, replace its entry:

```ts
branch(
  'scyther_cross_poison', // unique id
  'Cross Poison',
  ['toxic'], // build tags
  [on('hit', [status('poison', 3)], { when: [onCrit] })],
),
```

- Change a rule. Plain stats (the optional last argument) are only for a small extra or a drawback.
- Give a line's branches at least two different tags between them.
- Only use a tag if the effects feed that build. `tests/builds.test.ts` checks this.
- All 3 branches cost the same, so none may be a clear upgrade over the others.

### Add a relic

1. Add an entry to `RELIC_DATA` in `src/data/items.ts`: name, rarity, tags, `spriteSlug`, and `effects`. Set `targetClass` if it only helps one class.
2. Put the icon at `public/assets/items/<spriteSlug>.png`. Icons are not shared between relics and items.
3. If the simulation has to look the relic up by id, implement it there and describe it in `ruleDesc`.
4. Update the relic count in `tests/items.test.ts`.

The reward pool picks it up by itself. Held items work the same way in `HELD_ITEM_DATA`, with a price, and class upgrades in `CLASS_MINOR_UPGRADES` (`src/data/classes.ts`).

### Add or change a wave

1. Edit `WAVE_DEFINITIONS` in `src/data/waves.ts`. `group(id, count, intervalMs, delayMs)` sends enemies through every open portal.
2. Every enemy must be in `ENEMY_SPECIES` (`src/data/pokemon.ts`). Most Gen 1 species only need a line such as `'0023': GEN1_ENEMIES['0023']`.
3. Give the wave one idea, say it in `desc`, and show a new threat alone before it comes in numbers.
4. Use `hpMult` to keep the curve in `tests/waves.test.ts`: total HP climbs, bosses are spikes, and the wave after a boss may dip a little.

A boss wave also needs a `bossId`, its entry in `src/data/bosses.ts`, and its mechanic in `src/engine/sim/bosses.ts`. The run length follows the list, but acts and boss waves (5, 10, 15) are fixed in the tests.

### Bring back a dormant line

The sprites, stats, and attack text of all Gen 1 species are still in place. For each line:

1. Add the base form's id to `ACTIVE_LINE_BASE_IDS` in `src/data/roster.ts`. Evolutions follow by themselves.
2. Write its 3 branches in `src/data/branches.ts`.
3. Add a kit (`ACTIVE_KITS`) and a subclass of its class (`ACTIVE_SUBCLASSES`) for **every** form in `src/data/activeKits.ts`.
4. Check its cost and rarity. Base forms cost 1 to 4 points and each evolution costs more than the form before it. Override the old values in `ROSTER_TUNING` (`src/data/pokemon.ts`).
5. Remove what is now unused: the old `branches`, `passiveDesc`, and `ultDesc` in `src/data/gen1.ts`, and any `DORMANT_KITS` entry in `src/engine/kits.ts`.
6. Update the counts of lines and species in `tests/roster.test.ts` and `tests/builds.test.ts`. If you bring back Rattata (`0019`), pick another dormant example for the roster and save tests.

Players who had the Pokémon before get it back with its shards and Potential.

To retire a line, take its id out of `roster.ts`, move its text and kit back, and keep its assets.

### Add a new line

For a species with no data yet, first add its stats, attack text, and VFX keys to `src/data/gen1.ts` (or `src/data/pokemon.ts`, as for Lucario), its evolutions to `src/data/evolutions.ts`, and its types to `src/engine/typeChart.ts`. Its sprites go to `public/assets/pokemon/<id>/` with an entry in `manifest.json`. Then follow the steps for a dormant line.

---

## 5. Key Design Conventions

- **No per-structure upgrades:** Structures do not level up. Relics change them all at once, for example `fortification_core` through `getEffectiveStructureMaxHp`.
- **Two kinds of progress:**
  - _In a run:_ draft → build, shop, and specialize in `PREP` → fight in `COMBAT` → pick a card in `REWARD`.
  - _Between runs:_ shards, eggs, and achievements in `save.ts` unlock species and raise Potential (★0–★5). Lost runs pay too.
- **Never drop save data:** `loadPlayerSave` keeps entries it does not use. `tests/sim/oldSave.test.ts` plays on from a save written before the roster was cut to 30 lines.
- **Keep `BattleScene.ts` a renderer:** Put new formulas in `src/engine/` and new behaviour in `src/engine/sim/`, with tests, then draw the events.

---

## 6. Common Commands

```bash
npm install          # Install dependencies & Husky git hooks
npm run dev          # Start Vite dev server (http://localhost:5173)
npm test             # Run all Vitest unit & data-integrity tests
npm run test:e2e     # Run Playwright E2E tests
npm run build        # Type-check (tsc) and build production bundle
npm run balance      # Play bot runs and print a balance report
npm run check:bundle # Check the size of the built files
node scripts/screenshots.mjs OUT_DIR  # Screenshots of the built game
npm run lint         # Run ESLint
npm run format:check # Check Prettier formatting
```

> **Tip:** Whenever you add or rename a Pokémon species or VFX key in `src/data/`, run `npm test` — `tests/dataIntegrity.test.ts` verifies every key against the committed asset manifests.
