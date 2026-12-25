# PokéBastion TD

![Status: Alpha](https://img.shields.io/badge/status-alpha-orange)

> **Alpha:** This project is in active alpha development—gameplay mechanics, balance, and save data formats may change.

An open-map, real-time roguelike Pokémon tower defense game inspired by _The Last Spell_, _Arknights_, and _Path to Nowhere_.

Instead of fixed enemy lanes, wild Pokémon dynamically pathfind across a `28×18` battlefield toward your central Pokémon Center. Build walls and traps to reshape their routes, draft your squad, reposition units mid-fight with Action Points, and unleash manual or auto-cast Ultimates across 15-wave runs with three bosses.

**[Play Now on GitHub Pages](https://phanturne.github.io/pokebastion/)**

![PokéBastion TD Home Screen](docs/screenshots/home.png)

---

## Features

- **Open-Map Dynamic Pathfinding:** Enemies route around your walls in real time—with live dashed path previews during prep so you can sculpt chokepoints before every wave.
- **152 Playable Pokémon & 3-Way Specializations:** Draft a starting squad within a 10-point budget (starting with Bulbasaur, Charmander, and Squirtle), recruit more between waves, evolve units, and unlock 3 distinct specialization branches per species. All three cost the same, and each one changes a rule instead of a stat.
- **Real-Time Tactical Repositioning:** Pokémon auto-attack in range, while you spend shared **Action Points (AP)** (`1 AP` per move in combat, `0 AP` in prep) to reposition them around threats and trigger **Ultimates** at the right moment.
- **9 Defensive Structures & Traps:** Build Barricades, Stone Walls, Thorn Walls, Flame Braziers, Berry Bushes, Tempo Shrines, Honey Traps, Lightning Rods, and Bomb Barrels—freely movable during prep, repairable, or sellable for a `70%` refund.
- **24 Held Items & Roguelike Relics:** Equip up to 3 held items per Pokémon (`HELD_ITEM_CATALOG`), draft 18 class upgrades, and collect 27 relics that change rules for the whole team.
- **Five Builds:** Branches, relics, items, and upgrades carry build tags: **Storm** (Soaked, Shock, Conduct), **Toxic** (Poison, Burn, Combust), **Fortress** (walls, thorns, freezes), **Blink** (moving in combat), and **Battery** (sharing Ult charge). Every tag has at least four Pokémon lines and three relics behind it.
- **3 Bosses & 4 Difficulty Modes:** Hold Viridian Outpost for 15 waves from `Easy` to `Expert`, against ground, burrowing (`Diglett`), flying (`Zubat`), and wall-breaker (`Geodude`) threats. Onix tunnels under your walls, Gengar curses your best attacker until you move it, and Mewtwo hides behind a barrier that status reactions shatter.
- **Meta-Progression:** Earn **Species Shards**, **Universal Shards**, **Eggs** (Common, Rare, Master), and **Achievements** across runs to unlock new Pokémon in the Pokédex and upgrade their **Potential (`★0–★5`)**.

---

## Screenshots

|                Home Screen                |                Starter Draft                 |
| :---------------------------------------: | :------------------------------------------: |
| ![Home Screen](docs/screenshots/home.png) | ![Starter Draft](docs/screenshots/draft.png) |

|     Prep Phase & Live Path Previews      |            Wave Combat & Live DPS            |
| :--------------------------------------: | :------------------------------------------: |
| ![Prep Phase](docs/screenshots/prep.png) | ![Combat Phase](docs/screenshots/combat.png) |

|              Post-Wave Rewards               |       Pokédex & Potential Upgrades       |
| :------------------------------------------: | :--------------------------------------: |
| ![Reward Modal](docs/screenshots/reward.png) | ![Pokédex](docs/screenshots/pokedex.png) |

---

## How to Play

1. **Draft Your Squad:** Pick a map and difficulty, then spend your 10-point draft budget to assemble your starting team.
2. **Preparation Phase (`PREP`):**
   - Place, move, repair, or sell structures to funnel enemies into kill zones.
   - Reposition your Pokémon freely (`0 AP`), heal/revive injured units, equip held items, or swap with up to `3` reserve units.
   - Buy from the shop. It restocks every wave, and you can pay to reroll its offers.
   - Watch the live dashed enemy path previews update as you build, then hit **Start Wave**.
3. **Combat Phase (`COMBAT`):**
   - Pokémon attack automatically. Click a unit and click any reachable tile to reposition (`1 AP`).
   - Trigger **Ultimates** manually (or let auto-ult handle them) and toggle `1×` / `2×` speed or pause anytime.
4. **Rewards (`REWARD`):**
   - Pick 1 of 3 roguelike rewards after each wave (new recruits, evolutions, items, class upgrades, or relics).
5. **Shortcuts:** Press **`Esc`** or **right-click** on the battlefield to cancel active placement, unit selection, or Ultimate aiming.

---

## Run Locally

**Prerequisites:** Node.js 22+ and npm.

```bash
npm install
npm run dev       # Start local dev server at http://localhost:5173
```

### Scripts

| Command                | Description                                               |
| :--------------------- | :-------------------------------------------------------- |
| `npm run dev`          | Start Vite development server                             |
| `npm run build`        | Type-check (`tsc`) and build production bundle to `dist/` |
| `npm run preview`      | Preview the production `dist/` build locally              |
| `npm test`             | Run Vitest unit & data-integrity tests                    |
| `npm run test:e2e`     | Run Playwright browser end-to-end tests                   |
| `npm run check:bundle` | Check production bundle size limits                       |
| `npm run balance`      | Play hundreds of bot runs and print a balance report      |
| `npm run lint`         | Run ESLint across the repository                          |
| `npm run format:check` | Check Prettier formatting                                 |

---

## Documentation & Credits

- **New to the codebase?** Start with the [Developer Onboarding Guide](docs/developer-guide.md).
- **Architecture & AI agent rules:** [docs/architecture.md](docs/architecture.md) · [AGENTS.md](AGENTS.md)
- **Full Game Design Document:** [docs/gdd.md](docs/gdd.md)
- **Asset & sprite credits:** [CREDITS.md](CREDITS.md)
