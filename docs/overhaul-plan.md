# Deep Builds Overhaul: Shared Plan

One good map, 30 deep evolution lines, builds that change rules instead of stats. This file is the contract between the workstreams.

## Decisions

- **Map:** only Viridian Outpost is playable. The other three maps leave the UI; their preview images stay in `public/assets/`.
- **Roster:** the 30 lines in `src/data/roster.ts` (`ACTIVE_SPECIES_IDS`, evolved forms included). Dormant species keep their data and assets and never show up in the draft, rewards, eggs, shop or Pokédex. Saves keep any dormant entries untouched. Enemies may use any species.
- **Run:** 15 waves on every difficulty, in 3 acts of 5. Bosses on waves 5 (Onix), 10 (Gengar) and 15 (Mewtwo), specified in `src/data/bosses.ts`. Total wave HP climbs steadily; a boss wave is a spike, and the wave after it may dip slightly but never below the wave two before the boss. Difficulties differ by multipliers only.
- **Shop:** there is no SHOP phase in the flow. The shop is open during every PREP, restocks each wave, and can be rerolled for gold.
- **Rewards:** three cards after each wave. One slot is always a relic or class upgrade; the others come from evolve, recruit and item.
- **Start:** 9 unlocked Pokémon that allow several different 10-point teams. Losing a run still pays shards and eggs scaled by the wave reached.

## Statuses (`StatusKind`)

Statuses stack and expire, and remember who applied them, so damage, kills and ult charge are credited.

| Status | Effect                                            |
| ------ | ------------------------------------------------- |
| Burn   | Damage over time per stack                        |
| Poison | Damage per stack for every tile the enemy travels |
| Soaked | Slightly slower; conducts Electric                |
| Chill  | Slower per stack; freezes at 5 stacks             |
| Shock  | Periodic short stuns                              |

| Reaction | Trigger                            | Result                                            |
| -------- | ---------------------------------- | ------------------------------------------------- |
| Conduct  | Electric hit on a Soaked enemy     | Arcs to every Soaked enemy nearby                 |
| Combust  | Fire hit on a Poisoned enemy       | Consumes the poison stacks in an area burst       |
| Steam    | Burn meets Soaked                  | Consumes both; enemies nearby are slowed and miss |
| Shatter  | Rock, Ground or Fighting vs Frozen | Heavy bonus damage, ends the freeze               |

Bosses take reactions but resist hard crowd control.

## Builds (`BuildTag`)

- **storm:** soak enemies, then chain Electric through all of them.
- **toxic:** poison pays per tile walked, so long wall routes do the damage.
- **fortress:** walls share thorns and guard, and explode when broken.
- **blink:** each AP spent moving empowers the next hits; kills refund AP.
- **battery:** overflow ult charge passes to neighbours, and ults trigger ults.

Every specialization on an active line changes a rule. Each of the three branches on a line should point at a different way to play it. Every build needs at least four lines that can start it and at least three relics that support it.

## One simulation

`src/engine/sim/` owns run state and combat with no Phaser or DOM imports. `BattleScene` renders it and forwards input. The balance bots drive the same simulation. Randomness always comes from the injected seeded RNG.

## Workstreams and file ownership

| Stream | Owns                                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| sim    | `src/scenes/**`, `src/engine/sim/**`, `src/engine/balanceSim.ts`, `src/engine/pathfinding.ts`, `tests/balance.test.ts`, `tests/perf*` |
| builds | `src/engine/status.ts`, `src/engine/effects.ts`, `src/engine/combat.ts`, `src/engine/kits.ts`, `src/data/{gen1,items,classes}.ts`     |
| run    | `src/data/{waves,maps,bosses,pokemon}.ts`, `src/engine/{rules,progression,save}.ts`                                                   |
| ui     | `src/ui/**`, `src/styles.css`, `index.html`, `public/about.html`, `e2e/**`                                                            |

Shared: `src/types.ts` and `src/data/roster.ts` take additive changes only. A stream that needs a change in a file it does not own describes it in its report instead of making it, unless the change is a one-line import or call-site fix needed to compile.
