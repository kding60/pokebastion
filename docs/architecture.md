# PokéBastion TD — Architecture Overview

## Tech Stack

- **Runtime & Rendering:** Phaser 3 (`^3.90.0`), TypeScript (`^5.7.2`), Vite (`^6.2.0`)
- **UI Overlay:** Vanilla DOM/CSS (`src/ui/HudOverlay.ts`, `src/styles.css`, `index.html`) subscribing to Phaser game events
- **Testing & Quality:** Vitest (`^5.1.0`), Playwright (`^1.65.1`), ESLint 10 (`eslint.config.js`), Prettier (`.prettierrc`), Husky + `lint-staged`
- **Deployment:** Static `dist/` bundle deployed to GitHub Pages via `.github/workflows/deploy.yml`

---

## Directory Structure

```
pokebastion/
├── .github/workflows/deploy.yml  # CI build & GitHub Pages deploy on main/master
├── .husky/pre-commit             # Runs lint-staged (ESLint + Prettier) on commit
├── docs/
│   ├── agent-guidelines.md       # Agent conventions & workflow rules
│   ├── architecture.md           # System architecture & engineering notes
│   ├── developer-guide.md        # Developer onboarding guide
│   ├── gdd.md                    # Full Game Design Document + prototype status
│   ├── placeholders.md           # Asset placeholder tracking
│   └── prototype-spec.md         # Original prototype specification
├── e2e/
│   ├── game.spec.ts              # Playwright end-to-end gameplay tests
│   └── perf.spec.ts              # Playwright frame-time & performance checks
├── public/assets/
│   ├── pokemon/                  # PMDCollab 8-dir spritesheets + manifest.json
│   ├── vfx/                      # PVFX Foundry spritesheets + manifest.json
│   ├── structures/               # Core, walls, berry bush, barrel, trees, props
│   └── tiles/                    # ekat-route224.png (16×16 sub-tiles)
├── scripts/
│   ├── balance.mjs               # npm run balance: bot runs in parallel workers, printed report
│   ├── check-bundle-size.mjs     # Verifies dist/ bundle size against budget
│   └── sync-assets.mjs           # Generates pokemon/manifest.json & vfx/manifest.json
├── src/
│   ├── types.ts                  # Domain types & grid constants (28×18 @ 32px)
│   ├── main.ts                   # Phaser.Scale.RESIZE bootstrap (896×576) + HudOverlay
│   ├── styles.css                # HUD, modal, and layout styling
│   ├── audio/
│   │   └── sfx.ts                # Procedural Web Audio SFX synthesizer
│   ├── data/
│   │   ├── activeKits.ts         # Kits, subclasses and card text of the 68 active species
│   │   ├── branches.ts           # 3 branches for each of the 30 active lines, as effect data
│   │   ├── classes.ts            # 6 Pokémon classes, 18 subclasses, 18 class upgrades
│   │   ├── evolutions.ts         # Linear & branching evolution chains (EVOLUTION_NEXT)
│   │   ├── gen1.ts               # 151 GEN1_POKEMON + 151 GEN1_ENEMIES
│   │   ├── items.ts              # 24 HELD_ITEM_CATALOG + 27 ARTIFACT_CATALOG entries
│   │   ├── maps.ts               # 4 playable maps (MapSpec), terrain, difficulty, wave themes
│   │   ├── pokemon.ts            # 152 POKEMON_SPECIES (GEN1 + Lucario), 27 ENEMY_SPECIES, 9 structures, 7 base rewards, 10 base waves
│   │   └── waves.ts              # RUN_DIFFICULTIES (20–50 waves), MAP_WAVE_OVERRIDES, getWavesForRun
│   ├── engine/                   # Pure TypeScript rules (zero Phaser imports)
│   │   ├── sim/                  # The whole run, headless: state, commands, combat, events, hooks, bots
│   │   ├── balanceReport.ts      # Text tables for npm run balance
│   │   ├── balanceSim.ts         # Plays bot runs and sums them up; static balance audits
│   │   ├── combat.ts             # Damage, armor/DEF, crit, AoE/status helpers
│   │   ├── effectText.ts         # Writes card text from effect data
│   │   ├── effectTypes.ts        # Effect language: triggers, conditions, actions, modifiers
│   │   ├── effects.ts            # Compiles a team and resolves its effects into requests
│   │   ├── kitText.ts            # Writes passive and Ult text from kit data
│   │   ├── kits.ts               # Species passive kits, auras, ultimates, and HAZARD_SPECS
│   │   ├── pathfinding.ts        # 8-dir A* (ground/burrow/fly + unit walking), wall fallback, portals, no-build rules
│   │   ├── progression.ts        # Shard costs, Potential ★0–★5, Egg rates, Achievements
│   │   ├── rules.ts              # AP movement cost, stat/artifact math, economy, reward rolls
│   │   ├── save.ts               # localStorage PlayerSave serialization, egg hatching, victory rewards
│   │   ├── status.ts             # 5 statuses, 4 reactions, boss resistance, tuning tables
│   │   └── typeChart.ts          # 18-type elemental effectiveness chart
│   ├── scenes/
│   │   ├── BootScene.ts          # Preloads tiles, structures, manifests + procedural fallbacks
│   │   ├── BattleScene.ts        # Draws a RunSim, turns input into its commands, emits snapshots
│   │   ├── battle/               # Views, VFX, boss telegraphs, camera, highlights, path previews
│   │   └── terrainRenderer.ts    # Tilemap & environmental prop rendering helpers
│   └── ui/
│       ├── HudOverlay.ts         # HUD controller: snapshot subscription, action map, focus and shortcuts
│       ├── hudTopBar.ts          # Money, Core, AP, wave track, speed, guide and menu; relics and build tags
│       ├── hudSidePanel.ts       # Next wave, Build and Shop tabs, stats; a drawer on small screens
│       ├── hudBottomBar.ts       # Active team, held items, reserve
│       ├── hudPopover.ts         # Quick card for a clicked unit or structure
│       ├── hudModeBar.ts         # Placing / moving / aiming banner
│       ├── hudNotices.ts         # On-board messages (rules in notices.ts)
│       ├── hudTooltip.ts         # One floating tooltip for all data-tip keys (content in hudTips.ts)
│       ├── hudModals.ts          # Picks the modal for the snapshot and its layout
│       ├── modals/               # One renderer per modal: home, difficulty, draft, pokedex, eggs, reward, unit, guide, endgame, credits
│       ├── boardCamera.ts        # Fits the board into the space the HUD leaves free
│       ├── waveIntel.ts          # Pure: what the wave brings and who on the team beats it
│       ├── rewardInsight.ts      # Pure: before/after stats and who benefits from a reward
│       ├── draftPlan.ts          # Pure: draft order, class and type coverage
│       ├── buildTags.ts          # Pure: build tag names, icons and team counts
│       ├── glossary.ts           # Status and reaction terms, icons, linked rule text
│       ├── runTally.ts           # Pure: damage per Pokémon over the whole run
│       ├── domPatch.ts           # Patches rendered HTML in place, keeping focus and scroll
│       ├── hudShared.ts          # Shared HTML escaping, icons and formatting helpers
│       └── styles/               # HUD CSS by area, imported from src/styles.css
└── tests/
    ├── sim/                      # Tests the simulation: combat, passives, bosses, run flow
    ├── balance.test.ts           # Tests the bots, the report and static balance audits
    ├── builds.test.ts            # Tests build tags, branches, relic coverage and card text
    ├── classes.test.ts           # Tests class/subclass definitions and upgrades
    ├── combat.test.ts            # Tests pure combat damage, crit, and status math
    ├── dataIntegrity.test.ts     # Validates species/VFX keys against asset manifests
    ├── effects.test.ts           # Tests every effect, trigger, limit and loop safety
    ├── hud.test.ts               # Tests reward insight, wave intel, draft plan, rule text, notices, run tally
    ├── gen1.test.ts              # Tests Gen 1 species and enemy catalog integrity
    ├── items.test.ts             # Tests held item and artifact catalogs
    ├── kits.test.ts              # Tests species kits and hazard specs
    ├── maps.test.ts              # Tests map layouts and terrain rules
    ├── pathfinding.test.ts       # Tests 8-dir A*, unit walking paths, burrow/fly, nearest-wall, no-build buffers
    ├── perf.test.ts              # Engine performance benchmarks
    ├── progression.test.ts       # Tests shard, Potential ★0–★5, egg, and achievement logic
    ├── rules.test.ts             # Tests AP movement cost, stat/artifact math, economy, reward pool
    ├── save.test.ts              # Tests PlayerSave persistence, egg hatching, and victory rewards
    ├── status.test.ts            # Tests status stacks, credit, ticks and reactions
    ├── typeChart.test.ts         # Tests 18-type effectiveness chart
    └── waves.test.ts             # Tests difficulty wave generation and boss/shop cadence
```

---

## Data & Control Flow

The simulation (`RunSim`) owns the run. `BattleScene` draws it and forwards input. The UI (`HudOverlay`) talks to `BattleScene` through a unidirectional **snapshot-and-command** loop:

```mermaid
flowchart LR
  Boot["BootScene\n(Assets + Procedural Fallbacks)"] -->|starts| Battle["BattleScene\n(Phaser Loop, Input, Views, VFX)"]
  Rules["src/engine/\n(rules.ts, combat.ts, pathfinding.ts)"] -->|pure rules| Sim["RunSim\n(State, Commands, Combat)"]
  Data["src/data/\n(Species, Waves, Rewards)"] --> Sim
  Battle -->|commands, step| Sim
  Sim -->|events| Battle
  Bots["Balance bots"] -->|commands, step| Sim
  Battle -->|emits 'snapshot' GameSnapshot| HUD["HudOverlay\n(DOM/CSS UI)"]
  HUD -->|calls public methods\nselectTool, startWave, triggerUlt, pickReward| Battle
```

- **Canvas & Viewport:** `src/main.ts` boots Phaser at `896×576` (`28×18` tiles at `32px`, `pixelArt: true`) using `Phaser.Scale.RESIZE` inside `#phaser-host`, with a `ResizeObserver` refreshing scale on layout changes.
- **Asset Pipeline:** `BootScene` reads `public/assets/pokemon/manifest.json` and `public/assets/vfx/manifest.json` (generated by `scripts/sync-assets.mjs`), registers 8-directional `Walk` / `Idle` / `Attack` animations (`pmd:<id>:<anim>`), and generates procedural fallback textures if any sheet is missing.
- **Pathfinding & Live Previews:** `src/engine/pathfinding.ts` implements 8-directional A* (`findPath`) supporting `ground`, `burrow` (Diglett bypasses walls), and `fly` (Zubat bypasses walls & water), plus `findUnitPath` for player Pokémon (avoids `water`, `tree`, `core`, and active structures while passing through allies). During `PREP`, `PathPreview` computes live dashed path previews from active `SpawnPortal`s to the `2×2` `CORE_CELLS`, including speculative previews when hovering a wall tool.
- **Unit Movement (`PREP` vs `COMBAT`):** `PREP` repositioning is instant and free (`0 AP`). During `COMBAT`, ordering a unit to any reachable tile costs `1 AP` (validated via `findUnitPath` before spending AP) and walks tile-by-tile at `2.5 + moveRange * 1.5` tiles/s. Walking units reserve their destination `moveTarget`, remain targetable while pausing basic attacks/auto-ult, support mid-move redirects from their current tile, and clear movement state on faint or wave end.

---

## The Simulation (`src/engine/sim/`)

`RunSim` is one run of the game without rendering. The scene and the balance bots use the same public commands and the same clock, so balance results describe the real game.

- **State:** `sim.state` (`RunState`) is everything about the run. `state.revision` changes whenever a view may need to refresh.
- **Commands:** `placeStructure`, `moveUnitInPrep`, `buyHeldItem`, `rerollShop`, `startWave`, `orderMove`, `castUlt`, `pickReward` and so on. They return whether they took effect and explain themselves in `state.statusMessage`.
- **Clock:** `step(25)` advances combat by 25 ms. The scene adds up scaled frame time, steps as often as needed, and interpolates between steps.
- **Randomness:** only `sim.rng`, which is seeded. The same seed and commands give the same run, including portals, shop and rewards.
- **Events:** `events.ts` lists what a renderer may react to (damage, projectiles, ult casts, boss actions). They are sent as they happen; handlers must not call commands.
- **Hooks:** `hooks.ts` is the seam for rules that change the game, with its contract in a comment. All damage to enemies goes through `dealDamage`, to units through `hurtUnit`, to structures through `damageStructure`.
- **Bosses:** `bosses.ts` holds the mechanics and their tuning. Onix burrows under walls, wrecks what it surfaces next to and rests exposed. Gengar curses the top damage dealer, which cannot attack until it moves. Mewtwo absorbs most damage with a barrier, which breaks from damage or shatters from a status reaction (`shatterBarrier`), and teleports to another portal at half HP.
- **Final rush:** 45 seconds after the last spawn, the enemies left ignore units and run for the Core, so no wave can stall forever.

### Balance testing

`npm run balance` plays a few hundred runs per difficulty with three bots and prints win rates, the waves runs die on, gold left over, and what each species, branch, relic, upgrade and item was worth. `npm run balance -- --help` lists the options. The `passive` bot only drafts, `static` spends gold and places its team, and `tactician` also moves units in combat. A choice is compared only with runs that were still alive when it was made. Treat differences below about two standard errors as noise.

---

## Builds, Statuses and Effects

Kits, branches, relics, held items, and class upgrades declare plain `BuildEffect` data (`src/engine/effectTypes.ts`). An effect is either triggered (`on('kill', [...actions], { when, everyN, perWave, ... })`) or a modifier (`stat`, `damage`, `guard`, `thorns`, `rule`). Card text is generated from the same data, so never write a description by hand: change the effect and the text follows.

The simulation uses `src/engine/effects.ts` like this:

1. `compileTeam({ members, upgrades, artifacts })` whenever the roster, a branch, an item, or a relic changes.
2. `resolveHit(...)` for every basic or Ult hit. It returns the final damage, the reactions, and a list of requests.
3. `resolveEvent(...)` for every other hook (kill, move, Ult cast, overflow, damage taken, status damage, structure hit or broken, tick, wave start and end, faint).
4. Apply the returned `EffectRequest`s through the normal damage, heal, and charge paths, and reuse `request.depth` for any event they cause.

Nothing in these modules keeps a reference to the scene. Counters, cooldowns, and temporary buffs live in an `EffectLedger` that the caller owns.

**Loop safety.** Reactions, arcs, bursts, and damage over time never go back through `resolveHit`, so they cannot cause reactions. Events deeper than `MAX_EFFECT_DEPTH` do nothing. Effects fill at most half an Ult bar between two casts, a move never refunds more AP than it cost, and a team gets at most `AP_REFUND_CAP` AP back per wave.

All status and reaction numbers are in the tables at the top of `src/engine/status.ts`.

The rules above are tested, but `src/engine/sim/` does not call them yet. Until it does, it runs the kits through the older burn, poison, and slow fields that `src/engine/kits.ts` derives from the same data.

---

## Engineering Guidelines

1. **Keep `src/engine/` framework-free:** New mechanics belong in `src/engine/`: formulas as pure functions, behaviour in `src/engine/sim/`, both with Vitest tests. Then draw their events in `src/scenes/battle/`.
2. **Validate data against manifests:** All `public/assets/` sprites and manifests are already committed in the repository (`scripts/sync-assets.mjs` expects local external asset packs and is only for regenerating manifests). When editing `src/data/pokemon.ts`, run `npm test` so `tests/dataIntegrity.test.ts` catches missing manifest entries.
3. **Keep the scene a renderer:** `BattleScene` and `src/scenes/battle/` read `RunSim` state and events. They never change a run except through its commands.
