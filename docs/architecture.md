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
│   ├── agent-guidelines.md       # UI and Phaser polish standards
│   ├── architecture.md           # System architecture & engineering notes
│   ├── developer-guide.md        # Developer onboarding guide
│   ├── gdd.md                    # Game design; section 19 lists what is playable
│   ├── placeholders.md           # Asset placeholder tracking
│   ├── prototype-spec.md         # Original prototype specification (history)
│   └── screenshots/              # README images
├── e2e/
│   ├── game.spec.ts              # Playwright end-to-end gameplay tests
│   ├── helpers.ts                # Reads the live scene and clicks tiles for the specs
│   └── perf.spec.ts              # Playwright frame-time & performance checks
├── public/assets/
│   ├── pokemon/                  # PMDCollab 8-dir spritesheets + manifest.json, dormant species included
│   ├── items/                    # Held item and relic icons
│   ├── maps/                     # Map preview images, removed maps included
│   ├── vfx/                      # PVFX Foundry spritesheets + manifest.json
│   └── themes/cel25d/            # The board: ground textures, Core, structures, trees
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
│   │   ├── bosses.ts             # BOSS_SPECS: names, mechanics and counterplay text
│   │   ├── branches.ts           # 3 branches for each of the 30 active lines, as effect data
│   │   ├── classes.ts            # 6 Pokémon classes, 18 subclasses, 18 class upgrades
│   │   ├── evolutions.ts         # Linear & branching evolution chains (EVOLUTION_NEXT)
│   │   ├── gen1.ts               # 151 GEN1_POKEMON + 151 GEN1_ENEMIES, dormant ones included
│   │   ├── items.ts              # 24 HELD_ITEM_CATALOG + 27 ARTIFACT_CATALOG entries
│   │   ├── maps.ts               # MAP_CATALOG (Viridian Outpost) and terrain grids
│   │   ├── pokemon.ts            # POKEMON_SPECIES (gen1 + Lucario + ROSTER_TUNING), starters, 50 ENEMY_SPECIES, 9 structures
│   │   ├── roster.ts             # The 30 playable lines; everything else is dormant
│   │   └── waves.ts              # The 15 waves and RUN_DIFFICULTIES multipliers
│   ├── engine/                   # Pure TypeScript rules (zero Phaser imports)
│   │   ├── sim/                  # The whole run, headless: state, commands, combat, events, hooks, bots
│   │   ├── balanceCheck.ts       # Target win rates and the check behind npm run balance -- --check
│   │   ├── balanceReport.ts      # Text tables for npm run balance
│   │   ├── balanceSim.ts         # Plays bot runs and sums them up; static balance audits
│   │   ├── combat.ts             # Damage, armor/DEF, crit, AoE/status helpers
│   │   ├── effectText.ts         # Writes card text from effect data
│   │   ├── effectTypes.ts        # Effect language: triggers, conditions, actions, modifiers
│   │   ├── effects.ts            # Compiles a team and resolves its effects into requests
│   │   ├── kitText.ts            # Writes passive and Ult text from kit data
│   │   ├── kits.ts               # Species passive kits, auras, ultimates, and HAZARD_SPECS
│   │   ├── pathfinding.ts        # 8-dir A* (ground/burrow/fly + unit walking), breaking through walls, portals, no-build rules
│   │   ├── progression.ts        # Shard costs, Potential ★0–★5, Egg rates, Achievements
│   │   ├── rules.ts              # Draft, plain stats, costs, wave totals, reward and shop rolls
│   │   ├── save.ts               # localStorage PlayerSave serialization, egg hatching, run rewards
│   │   ├── status.ts             # 5 statuses, 4 reactions, boss resistance, tuning tables
│   │   └── typeChart.ts          # 18-type elemental effectiveness chart
│   ├── scenes/
│   │   ├── BootScene.ts          # Preloads ground textures, structures, manifests
│   │   ├── assetLoading.ts       # Fetches Pokémon sprites and VFX in the background or on demand
│   │   ├── BattleScene.ts        # Draws a RunSim, turns input into its commands, emits snapshots
│   │   ├── boardArt.ts           # Folder of the board's pictures, for the scene and the HUD
│   │   ├── battle/               # Views, VFX, boss telegraphs, camera, highlights, path previews
│   │   └── terrainRenderer.ts    # Draws the ground, plateau, trees, border and portals
│   └── ui/
│       ├── HudOverlay.ts         # HUD controller: snapshot subscription, action map, focus and shortcuts
│       ├── hudTopBar.ts          # Money, Core, AP, wave track, speed, guide and menu; relics and build tags
│       ├── hudSidePanel.ts       # Next wave, Build and Shop tabs, stats; a drawer on small screens
│       ├── hudBottomBar.ts       # Active team, held items, reserve
│       ├── hudPopover.ts         # Quick card for a clicked unit or structure
│       ├── hudModeBar.ts         # Placing / moving / aiming banner
│       ├── hudNotices.ts         # On-board messages, new enemy and boss cards (rules in notices.ts)
│       ├── hudTooltip.ts         # One floating tooltip for all data-tip keys (content in hudTips.ts)
│       ├── hudModals.ts          # Picks the modal for the snapshot and its layout
│       ├── modals/               # One renderer per modal: home, difficulty, draft, pokedex, eggs, reward, unit, guide, endgame, credits, confirm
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
    ├── sim/                      # Tests the simulation: combat, effects, build combos, effect coverage, bosses, run flow
    ├── balance.test.ts           # Tests the bots, the report, balance guardrails and static audits
    ├── builds.test.ts            # Tests build tags, branches, relic coverage and card text
    ├── classes.test.ts           # Tests class/subclass definitions and upgrades
    ├── combat.test.ts            # Tests pure combat damage, crit, and status math
    ├── dataIntegrity.test.ts     # Validates species/VFX keys against asset manifests
    ├── effects.test.ts           # Tests every effect, trigger, limit and loop safety
    ├── hud.test.ts               # Tests reward insight, wave intel, draft plan, rule text, notices, mode bar, confirms, run tally
    ├── gen1.test.ts              # Tests Gen 1 species and enemy catalog integrity
    ├── items.test.ts             # Tests held item and artifact catalogs
    ├── kits.test.ts              # Tests species kits and hazard specs
    ├── maps.test.ts              # Tests map layouts and terrain rules
    ├── pathfinding.test.ts       # Tests 8-dir A*, unit walking paths, burrow/fly, wall costs and wall-breakers, no-build buffers
    ├── perf.test.ts              # Engine performance benchmarks
    ├── progression.test.ts       # Tests shard, Potential ★0–★5, egg, and achievement logic
    ├── rewards.test.ts           # Tests reward cards, shop offers and gold per wave
    ├── roster.test.ts            # Tests the active lines, starters and legal first teams
    ├── rules.test.ts             # Tests stats, draft limits, costs and terrain rules
    ├── save.test.ts              # Tests PlayerSave persistence, dormant species, and run rewards
    ├── status.test.ts            # Tests status stacks, credit, ticks and reactions
    ├── typeChart.test.ts         # Tests 18-type effectiveness chart
    └── waves.test.ts             # Tests the 15 waves, their HP curve, bosses and difficulties
```

---

## Data & Control Flow

The simulation (`RunSim`) owns the run, and nothing else changes it. `BattleScene` draws it and forwards input. The UI (`HudOverlay`) talks to `BattleScene` through a unidirectional **snapshot-and-command** loop:

```mermaid
flowchart LR
  Boot["BootScene\n(Assets + Procedural Fallbacks)"] -->|starts| Battle["BattleScene\n(Phaser Loop, Input, Views, VFX)"]
  Rules["src/engine/\n(rules.ts, combat.ts, pathfinding.ts)"] -->|pure rules| Sim["RunSim\n(State, Commands, Combat)"]
  Data["src/data/\n(Species, Branches, Relics, Waves)"] --> Sim
  Data -->|BuildEffect data| Effects["effects.ts + status.ts\n(Resolver, Reactions)"]
  Sim -->|hooks: hit, kill, move, ult, tick...| Effects
  Effects -->|requests: damage, status, heal, charge...| Sim
  Battle -->|commands, step| Sim
  Sim -->|events| Battle
  Bots["Balance bots"] -->|commands, step| Sim
  Battle -->|emits 'snapshot' GameSnapshot| HUD["HudOverlay\n(DOM/CSS UI)"]
  HUD -->|calls public methods\nselectTool, startWave, triggerUlt, pickReward| Battle
```

- **Canvas & Viewport:** `src/main.ts` boots Phaser at `896×576` (`28×18` tiles at `32px`, `pixelArt: true`) using `Phaser.Scale.RESIZE` inside `#phaser-host`, with a `ResizeObserver` refreshing scale on layout changes.
- **Asset Pipeline:** `BootScene` loads only what the board needs to be drawn: ground textures, structures, and the manifests `public/assets/{pokemon,vfx}/manifest.json` (generated by `scripts/sync-assets.mjs`). Everything else loads while the player is in the menus, through `assetLoading.ts` and `SfxPlayer`: first the sprites of the team and the next two waves (`battle/upcomingSprites.ts`, asked again on every refresh), then VFX and short sounds, and last the music, which is skipped while muted. Sheets are registered as 8-directional `Walk` / `Idle` / `Attack` animations (`pmd:<id>:<anim>`) as they arrive. Until then a unit or enemy shows only its HP bar, and effects and sounds are skipped, so views must never assume that one of these assets is there.
- **Files kept for the next visit:** the service worker `public/sw.js` stores everything in `assets/` on the player's device. The build writes a fingerprint of each file to `asset-manifest.json` (`scripts/asset-manifest.mjs`). The page and the manifest are fetched on every visit, so a release is seen at once and only files with a new fingerprint are downloaded again. Without a connection the stored version starts. It is off in `npm run dev`.
- **Time controls:** `paused` is the player's, and only the player, a new wave or the end of a run clears it. `slowMo` is set while a Pokémon is selected (4 seconds at most) or an Ult is aimed. `HudOverlay.syncHudPause` pauses while the menu, a dialog or the unit card is open, and resumes only a pause it caused.
- **Pointer and HUD text:** A click counts only if it began on the canvas, and leaving the canvas clears the hover. `HoverReadout` sends its line as a `hover-readout` event; the HUD shows it above the party bar.
- **Leaving a run:** `RunSim.abandonRun` ends it like a defeat, with the same rewards. A run is never saved, so `beforeunload` warns while one is in progress.
- **Phases:** `HOME` → `DIFFICULTY_SELECT` → `DRAFT` → (`PREP` → `COMBAT` → `REWARD`) × 15 → `VICTORY` or `DEFEAT`. The shop is part of `PREP`.
- **Pathfinding & Live Previews:** `src/engine/pathfinding.ts` implements 8-directional A* (`findPath`) supporting `ground`, `burrow` (Diglett bypasses walls), and `fly` (Zubat bypasses walls & water), plus `findUnitPath` for player Pokémon (avoids `water`, `tree`, and `core`; it can avoid structures too, but the game lets Pokémon walk through their own walls and past allies). During `PREP`, `PathPreview` computes live dashed path previews from active `SpawnPortal`s to the `2×2` `CORE_CELLS`, including speculative previews when hovering a wall tool. Ground enemies and their previews both follow `planGroundRoute`: standing walls cost extra tiles by their HP (`getWallTraversalCost`), wall-breakers (`isWallbreaker`) pay less and turn aside for structures close to their route. `rollWavePortals` fixes the portals for an act and changes one at each act boundary.
- **Unit Movement (`PREP` vs `COMBAT`):** `PREP` repositioning is instant and free (`0 AP`). During `COMBAT`, ordering a unit to any reachable tile costs `1 AP` (validated via `findUnitPath` before spending AP) and walks tile-by-tile at `2.5 + moveRange * 1.5` tiles/s. Walking units reserve their destination `moveTarget`, remain targetable while pausing basic attacks/auto-ult, support mid-move redirects from their current tile, and clear movement state on faint or wave end. When a wave ends, `settleUnits` moves anyone standing on a wall or on an ally's tile to the nearest free tile.

---

## The Simulation (`src/engine/sim/`)

`RunSim` is one run of the game without rendering. The scene and the balance bots use the same public commands and the same clock, so balance results describe the real game.

- **State:** `sim.state` (`RunState`) is everything about the run. `state.revision` changes whenever a view may need to refresh.
- **Commands:** `placeStructure`, `moveUnitInPrep`, `buyHeldItem`, `rerollShop`, `startWave`, `orderMove`, `castUlt`, `pickReward` and so on. They return whether they took effect and explain themselves in `state.statusMessage`.
- **Clock:** `step(25)` advances combat by 25 ms. The scene adds up scaled frame time, steps as often as needed, and interpolates between steps.
- **Randomness:** only `sim.rng`, which is seeded. The same seed and commands give the same run, including portals, shop and rewards.
- **Events:** `events.ts` lists what a renderer may react to (damage, projectiles, ult casts, boss actions). They are sent as they happen; handlers must not call commands.
- **Hooks:** `hooks.ts` is the seam for rules that change the game, with its contract in a comment. `effectHooks.ts` fills it with the effect engine; `RunSimOptions.hooks` replaces single hooks in tests. All damage to enemies goes through `dealDamage`, to units through `hurtUnit`, to structures through `damageStructure`.
- **Bosses:** `bosses.ts` holds the mechanics and their tuning. Onix burrows under walls, wrecks what it surfaces next to and rests exposed. Gengar curses the top damage dealer, which cannot attack until it moves. Mewtwo absorbs most damage with a barrier, which breaks from damage or shatters from a status reaction (`shatterBarrier`), and teleports to another portal at half HP.
- **Final rush:** 45 seconds after the last spawn, the enemies left ignore units and run for the Core, so no wave can stall forever.

### Balance testing

`npm run balance` plays a few hundred runs per difficulty and bot and prints win rates, the waves runs die on, gold left over, and what each species, branch, relic, upgrade and item was worth. `npm run balance -- --help` lists the options. The bots live in `src/engine/sim/bots/` and use only the information and commands a player has:

- `passive` drafts and does nothing else.
- `static` prepares like `average`, but does nothing in combat.
- `average` stands for an average player. It has a plan and prices its choices like the expert, but misjudges them, never rerolls, leaves its Ults on automatic, looks at the board only every 1.5 seconds and does not pull back the wounded.
- `expert` plays to win. All but `passive` share its code and differ only in the numbers in `skill.ts`, so the gap between two of them is what playing better is worth. `valuation.ts` estimates what a Pokémon with its branch and items adds against the coming enemies; `expertPrep.ts` uses that to price every draft, purchase and reward; `expertCombat.ts` aims its Ults, dodges curses, pulls back the wounded and spends spare AP. The walls it buys only brace Pokémon that profit from them.

`--tag all` plays each build and adds a win rate per tag. Without it experts choose with their draft and the others take turns by seed. `--collection full --potential 5` shows what progression is worth. A choice is compared only with runs that were still alive when it was made. Treat differences below about two standard errors as noise. `node scripts/balance-builds.mjs FILE` reads a report saved with `--json` and shows what each build drafts and what deals its damage.

`--funnel` shows what rerouting is worth. Before every wave that mostly walks around walls, the bots get free barricades that leave one gate to the Core open, so that all ground enemies come the same way (`funnel.ts`). Compare the win rates with a run without it on the same seeds. The bots do not adapt their moves to it, so a good player may get more out of it.

`npm run balance -- --check` plays a fixed set of runs in about a minute and exits with an error when a win rate leaves its band, a build falls behind, a wave ends too many runs, or a run gets stuck. The bands are in `balanceCheck.ts`. It is not part of CI: run it after changing numbers. `tests/balance.test.ts` keeps much wider guardrails in `npm test`.

---

## Builds, Statuses and Effects

Kits, branches, relics, held items, and class upgrades declare most of what they do as plain `BuildEffect` data (`src/engine/effectTypes.ts`). An effect is either triggered (`on('kill', [...actions], { when, everyN, perWave, ... })`) or a modifier (`stat`, `damage`, `guard`, `thorns`, `rule`). Card text is generated from the same data, so change the effect and the text follows. The few rules that code looks up by id (such as Sacred Ash) carry a hand-written `ruleDesc` or `specialDesc`.

The simulation runs `src/engine/effects.ts` through its hooks (`src/engine/sim/effectHooks.ts`):

1. `compileTeam({ members, upgrades, artifacts })` whenever the roster, a branch, an item, a relic, or an upgrade differs from the last compiled team. `getEffects` (`effectState.ts`) compares them on every use, so commands need not announce changes.
2. `resolveHit(...)` for every basic or Ult hit. It returns the final damage, the reactions, and a list of requests.
3. `resolveEvent(...)` for every other hook (kill, move, Ult cast, overflow, damage taken, status damage, structure hit or broken, tick, wave start and end, faint).
4. `getStatMods`, `resolveAllyDamage` and `resolveStructureDamage` for live stats, guards, shared walls, and thorns.
5. `effectRequests.ts` applies the returned `EffectRequest`s through the normal damage, heal, and charge paths. While a request runs, `state.effects.depth` is its depth, so every event it causes carries it.

The resolver keeps no state of its own. Counters, cooldowns, and temporary buffs live in the `EffectLedger` of `state.effects`, which belongs to one run and ends with it.

A move sends its event when the Pokémon **arrives**. Changing the order on the way counts as one longer move. Placing the team in `PREP` triggers nothing.

`RunSimOptions.trace` reports every effect that does something. `tests/sim/coverage.test.ts` uses it to show that no card is dead.

**Loop safety.** Reactions, arcs, bursts, and damage over time never go back through `resolveHit`, so they cannot cause reactions. Events deeper than `MAX_EFFECT_DEPTH` do nothing. Effects fill at most half an Ult bar between two casts, a move never refunds more AP than it cost, and a team gets at most `AP_REFUND_CAP` AP back per wave.

**Statuses.** `src/engine/status.ts` keeps the stacks on each enemy together with who applied them, so damage, kills, and Ult charge go to the right Pokémon. `src/engine/sim/statuses.ts` ticks them and turns them into damage. All status and reaction numbers are in the tables at the top of that file. The [GDD](gdd.md#statuses-and-reactions) describes the statuses and reactions for players.

---

## Showing Effects on the Board

- `EffectsLayer.ts` draws one look per reaction (Conduct arcs, Combust burst, Steam cloud, Shatter shards) with a label, and merges small damage numbers on the same enemy into one.
- `EnemyViews.ts` shows a pip per status with its stacks above the HP bar and tints the sprite.
- `UnitViews.ts` shows shields on the HP bar and one pip per empowered attack left.

---

## Bundle

`vite.config.ts` splits the code into `vendor-phaser`, `game-data` (catalogs, rules, card text), `game-sim` (simulation, effects), and the app (scenes and HUD). `npm run check:bundle` holds each to its own budget. `game-data` must not import from `game-sim`, or the chunks become circular.

---

## Active and Dormant Species

`src/data/roster.ts` lists the playable lines. All other species are dormant: their data, sprites, and tests stay, but `isActiveSpecies` keeps them out of the draft, rewards, eggs, and Pokédex. Enemies may use any species. Saves keep dormant entries as they are, so nothing is lost when a line returns. To bring one back, see the [developer guide](developer-guide.md#bring-back-a-dormant-line).

---

## Engineering Guidelines

1. **Keep `src/engine/` framework-free:** New mechanics belong in `src/engine/`: formulas as pure functions, behaviour in `src/engine/sim/`, both with Vitest tests. Then draw their events in `src/scenes/battle/`.
2. **Validate data against manifests:** All `public/assets/` sprites and manifests are already committed in the repository (`scripts/sync-assets.mjs` expects local external asset packs and is only for regenerating manifests). When editing species, items, or waves, run `npm test` so `tests/dataIntegrity.test.ts` catches missing manifest entries.
3. **Keep the scene a renderer:** `BattleScene` and `src/scenes/battle/` read `RunSim` state and events. They never change a run except through its commands.
