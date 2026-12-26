# PokéBastion TD

![Status: Alpha](https://img.shields.io/badge/status-alpha-orange)

> **Alpha:** This project is in active alpha development—gameplay mechanics, balance, and save data formats may change.

An open-map, real-time roguelike Pokémon tower defense game inspired by _The Last Spell_, _Arknights_, and _Path to Nowhere_.

Instead of fixed enemy lanes, wild Pokémon dynamically pathfind across a `28×18` battlefield toward your central Pokémon Center. Build walls and traps to reshape their routes, draft your squad, reposition units mid-fight with Action Points, and unleash manual or auto-cast Ultimates across 15-wave runs with three bosses.

**[Play Now on GitHub Pages](https://kding60.github.io/pokebastion/)**

![PokéBastion TD Home Screen](docs/screenshots/home.png)

---

## Features

- **Open-Map Pathfinding:** Enemies find their own way around your walls. Dashed previews during prep show the routes, so you can shape them before every wave.
- **30 Evolution Lines, 68 Pokémon:** Draft a first team with 10 points from 9 starters, then recruit and evolve between waves. Every line has 3 specializations. They cost the same, and each one changes a rule instead of a stat.
- **Five Builds:** Specializations, relics, items, and class upgrades carry build tags. Collect one tag and the pieces start to feed each other.
  - **Storm:** soak enemies, then chain Electric attacks through all of them.
  - **Toxic:** poison hurts per tile walked, so long routes do the damage.
  - **Fortress:** walls guard, reflect, and freeze.
  - **Blink:** moving in combat powers up the next hits.
  - **Battery:** ultimates charge other ultimates.
- **5 Statuses, 4 Reactions:** Burn, Poison, Soaked, Chill, and Shock stack on enemies. Electric on Soaked **Conducts**, Fire on Poisoned **Combusts**, Burn on Soaked makes **Steam**, and Rock, Ground, or Fighting **Shatters** a frozen enemy. The in-game Guide lists them all.
- **Repositioning in Real Time:** Pokémon attack on their own. You spend shared **Action Points (AP)** to move them (`1 AP` per move in combat, free in prep) and fire their **Ultimates** at the right moment.
- **9 Structures & Traps:** Barricades, Stone Walls, Thorn Walls, Flame Braziers, Berry Bushes, Tempo Shrines, Honey Traps, Lightning Rods, and Bomb Barrels. Move them freely in prep, repair them, or sell them for a refund of `70%`, less if they are damaged.
- **24 Held Items, 27 Relics, 18 Class Upgrades:** Each Pokémon holds up to 3 items. Relics change rules for the whole team.
- **15 Waves, 3 Bosses:** Onix tunnels under your walls, Gengar curses your best attacker until you move it, and Mewtwo hides behind a barrier that reactions shatter. One map, Viridian Outpost, and 4 difficulties from Easy to Expert.
- **Progress Between Runs:** Wins and losses both pay **Shards** and **Eggs**. Use them to unlock Pokémon and raise their **Potential (`★0–★5`)**. Achievements pay extra eggs.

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

1. **Draft:** Pick a difficulty, then spend 10 points on your first team.
2. **Prep:**
   - The side panel shows what the next wave brings and who on your team beats it. In combat it shows damage, what is still to come, and the specialisations and relics at work, or the numbers of the selected Pokémon.
   - Place, move, repair, or sell structures. The path previews update as you build.
   - Move Pokémon for free, heal or revive them, specialize them, give them items, or swap in one of up to 3 reserves.
   - Shop for items and Rare Candy. The shop restocks every wave, and you can pay to reroll it.
3. **Combat:** Pokémon attack on their own. Select one and click a tile to move it for `1 AP`. Kills and cleared waves give AP back. Fire Ultimates yourself or set them to auto.
4. **Rewards:** Pick 1 of 3 cards after each wave. One is always a relic or class upgrade; the others are evolutions, recruits, or items.

### Controls

| Input                             | Action                                                 |
| :-------------------------------- | :----------------------------------------------------- |
| Click                             | Select a Pokémon, then a tile to move it; place or aim |
| Right-click a Pokémon / structure | Open its actions                                       |
| Double-click or `i` on a portrait | Open its details; combat waits while they are open     |
| Right-click elsewhere             | Cancel placing, selecting, or aiming                   |
| `Space`                           | Pause or resume combat                                 |
| `Esc`                             | Close the top window, or cancel placing or aiming      |
| Drag, `WASD`, or arrow keys       | Move the view                                          |
| Mouse wheel                       | Zoom                                                   |

The top bar switches between `1×`, `2×`, and `0.5×` speed. It shows `Slow` while you give an order in combat: aiming an Ultimate stays slow, a selected Pokémon only for a few seconds.

Runs are not saved: the game asks before you reload or abandon one. Abandoning pays the same as losing on that wave.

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
| `npm run balance`      | Play bot runs on the real game rules and print a report   |
| `npm run lint`         | Run ESLint across the repository                          |
| `npm run format:check` | Check Prettier formatting                                 |

### Balance testing

`npm run balance` plays the game without graphics and reports win rates, where runs end, and what each Pokémon, specialization, relic, and item was worth. Options go after `--`:

```bash
npm run balance -- --runs 100 --difficulty normal --bot average
npm run balance -- --bot expert --tag all      # win rate of each build, played well
npm run balance -- --check                     # about a minute; fails when win rates are off target
npm run balance -- --help
```

---

## Documentation & Credits

- **New to the codebase, or adding a Pokémon, relic, or wave?** Start with the [Developer Guide](docs/developer-guide.md).
- **Architecture & AI agent rules:** [docs/architecture.md](docs/architecture.md) · [AGENTS.md](AGENTS.md)
- **Game design:** [docs/gdd.md](docs/gdd.md)
- **Asset & sprite credits:** [CREDITS.md](CREDITS.md)
