# PokéBastion TD

## Game Design Document

This document describes the design and the reasons behind it. [Section 19](#19-what-is-playable-today) lists what is playable today. Exact numbers live in the code and may move with balance work.

> **The original idea:** Roguelike Tower Defense with no fixed paths. Build walls/obstacles at end of wave. Units can be moved during combat using action points like PtN. Different units can move different distance with action point. Farther away requires more action point and cooldown before they can move again? Get random award and artifacts. Units can be upgraded and equip artifacts

**Genre:** Real-time tactical defense / Roguelike / Strategy  
**Core Inspiration:** The Last Spell, Arknights, Path to Nowhere  
**Setting:** Pokémon-inspired world  
**Core Experience:** Command a team of Pokémon, construct and upgrade defenses, manipulate enemy movement, and survive increasingly dangerous waves.

---

# 1. Game Overview

## Core Concept

A roguelike tactical defense game combining wave-based survival and between-wave base-building, real-time unit repositioning, and distinct character abilities and progression. Players command a team of Pokémon defending a central objective against increasingly dangerous waves of wild Pokémon.

Unlike traditional tower defense games, enemies do not follow predetermined paths. The battlefield is a **grid**, and enemies navigate across it toward the player's core, taking available routes around obstacles and defensive structures. Players can construct walls, obstacles, and defensive structures on grid cells to shape the battlefield. Walls and persistent structures have durability values, entering a ruined state when destroyed so they can be repaired, while one-time use items disappear once consumed.

Combat is real-time. Pokémon remain stationed in grid cells and automatically perform their basic attacks, while the player actively repositions them with shared action points and triggers manual ultimates (while some Pokémon feature auto-cast ultimates). Between waves, players spend limited Pokédollars to construct defenses, repair structures, heal or revive Pokémon, and improve their team. Each run features randomized rewards, upgrades, and artifacts, creating different team compositions and defensive strategies.

## Design Pillars

1. **Open tactical battlefields:** No fixed enemy paths. Players influence enemy routes by constructing defenses.
2. **Real-time tactical control:** Pokémon automatically attack while players decide when to move units and activate abilities.
3. **Persistent fortification:** Defensive structures remain throughout a run and can be repaired, buffed by artifacts, or destroyed.
4. **Meaningful preparation:** Pokédollars is limited, so players must prioritize construction, repairs, healing, and upgrades.
5. **Distinct Pokémon identities:** Every Pokémon has unique passive abilities, basic attacks, and ultimate abilities (manual or auto-cast depending on the Pokémon).
6. **Roguelike variety:** Random rewards, artifacts, recruitment, and upgrades create different builds across runs.
7. **Adaptation and survival:** Every wave challenges the player's defensive setup, requiring adjustments to team positioning and fortifications.

---

# 2. Core Gameplay Loop

A run is 15 waves in three acts of five. Each act ends in a boss.

## Between Waves: Preparation Phase

After defeating a wave, players enter a preparation phase.

Players can spend Pokédollars and other available resources to:

- Build walls and obstacles.
- Construct defensive structures and traps.
- Repair damaged walls and structures.
- Access the **preparation shop** (available whenever not in combat) to buy held items and Rare Candy.
- Heal injured Pokémon or revive fainted Pokémon.
- Specialize a Pokémon into one of its 3 branches.
- Equip or swap **held items** on Pokémon (up to 3 items per Pokémon by default).
- Swap Pokémon between the active team and reserve roster.
- Reposition Pokémon before the next wave, for free.

Construction and upgrades are not free. Pokédollars is a limited resource, so players must decide whether to invest in stronger defenses, recover their team, or improve their offensive capabilities. The preparation phase should create meaningful trade-offs. Players should rarely have enough Pokédollars to do everything they want.

## During Waves: Combat Phase

When a wave begins:

- Wild Pokémon spawn from designated **multi-cell spawn zones** (typically 2–4 tiles wide, with active zones telegraphed during preparation).
- Enemies navigate the open battlefield toward the player's core.
- Pokémon automatically perform their basic attacks against enemies within their attack range.
- Players manually activate tactical ultimates (while auto-cast ultimates trigger automatically when charged).
- Players reposition Pokémon using movement action points.
- Enemies attack Pokémon, walls, and defensive structures according to their behaviors.
- Walls and structures can take damage and be destroyed.
- Defeating enemies provides rewards or resources according to the encounter rules.

The wave ends when all enemies are defeated or the core is destroyed.

## Run Progression

After every wave the player picks one of three cards: an evolution, a recruit, a held item, a relic, or a class upgrade (see [section 9](#9-roguelike-progression-and-rewards)). A run ends with the boss of wave 15, or when the Core falls.

---

# 3. Battlefield and Enemy Pathfinding

## Open-Map Combat

The battlefield is a **square-grid** open map rather than a fixed-path tower-defense layout. The primary defensive objective is a central core—typically occupying **4 cells (2×2)** so it cannot be cheaply sealed off with four walls and enemies can surround it naturally (a future map with several smaller objectives may use **1×1** structures). Enemies attempt to reach the objective using available routes across the square grid. Players influence enemy movement by building walls and defensive structures on grid tiles, creating straight chokepoints and controlling important areas.

The battlefield should offer multiple viable defensive strategies rather than one optimal placement pattern.

## Enemy Pathfinding Rules

Most enemies prioritize reaching the core rather than attacking walls.

Their general behavior:

1. Identify a valid route toward the core.
2. Navigate around walls and obstacles.
3. Attack Pokémon or structures when their behavior or circumstances require it.
4. Continue toward the core when a valid route is available.

Walls and defensive structures influence enemy pathfinding. Enemies pick the shortest valid path and walk around a wall as long as the way round is short. Each wall has a price in extra tiles, which grows with the HP it has left: about 12 tiles for a fresh Barricade and 15 for a Stone Wall. That is enough to send them to the next gate, so one row of Barricades closes a gate. When the detour costs more than the walls in the way, they stop and break through. Prices add up over layers. **Wall-breakers** pay a much lower price and also turn aside to smash structures up to 2 tiles from their route. Ranged enemies shoot structures in reach, but only when no Pokémon is. They walk on between shots, so they come within the team's reach; only siege shooters like Magneton stop at full range. Enemies turn on Pokémon within 2 tiles that they can walk straight up to. Otherwise they stay focused on reaching the core unless blocked by or engaged with a frontline Pokémon, and **live pathfinding preview lines** are shown during the preparation phase whenever players place or move walls.

### When All Routes Are Blocked

If the player completely blocks every valid route to the core, enemies have no choice but to respond to the obstruction.

Potential behaviors include:

- Attack the nearest blocking wall.
- Attack a designated defensive structure.
- Use a special movement ability to bypass the obstruction.
- Search for another route if one becomes available.

Most ordinary enemies should attack blocking walls rather than remain permanently stuck. Certain enemies should specialize in bypassing or destroying defenses. This creates a strategic trade-off: walls can redirect enemies and create chokepoints, but excessive fortification may force enemies to attack the defenses directly.

### Enemy Pathfinding Considerations

Pathfinding should account for:

- Wall durability (only for intelligent enemies)
- Movement restrictions.
- Terrain types.
- Enemy-specific movement abilities.
- Distance to the core.
- Available alternative routes.

Enemy behavior should be readable. Players should be able to understand why enemies choose a route or attack a particular obstacle.

---

# 4. Construction and Defensive Structures

Construction is one of the game's central mechanics. Players can build defensive structures anywhere on the battlefield that is not blocked by terrain or otherwise restricted by placement rules. All construction requires Pokédollars.

## Walls and Obstacles

Walls are used to manipulate enemy movement and create defensive chokepoints. Walls persist throughout the entire run unless destroyed. Different wall types have different durability, costs, and defensive properties.

| Wall              | Cost  | Role                                      |
| ----------------- | ----- | ----------------------------------------- |
| **Barricade**     | `₽15` | Cheap way to bend a path                  |
| **Thorn Wall**    | `₽35` | Returns half of every hit to the attacker |
| **Stone Wall**    | `₽40` | High durability, holds a chokepoint       |
| **Flame Brazier** | `₽45` | Blocks and burns the enemies touching it  |

### Wall Durability

Walls have HP and can be damaged by enemies. When a wall reaches zero HP, it is destroyed, displays a **ruined state**, and no longer blocks movement until repaired.

Players can:

- Repair damaged walls.
- Construct new walls in different locations.

Repairing walls requires Pokédollars.

Structures grow with the enemies: their HP, damage, and healing are 1.5× the base values in act 2 and 2× in act 3, for those already standing too.

### Persistent Fortifications

Walls remain in their constructed locations throughout the run, including between waves. Their persistence makes long-term defensive planning important.

Players must consider:

- Which walls are worth protecting?
- Is it better to repair a damaged wall or build a new one?
- Should they redirect enemies rather than try to block them completely?

## Defensive Structures

Pokémon stay the main source of damage. Structures shape terrain, support the team, and add small effects.

| Structure         | Cost  | Function                                                         |
| ----------------- | ----- | ---------------------------------------------------------------- |
| **Berry Bush**    | `₽55` | Heals the Pokémon next to it                                     |
| **Tempo Shrine**  | `₽65` | Charges the Ults of the Pokémon next to it                       |
| **Honey Trap**    | `₽25` | Slows ground enemies and burrowers that cross it                 |
| **Lightning Rod** | `₽50` | Zaps and slows flying enemies nearby                             |
| **Bomb Barrel**   | `₽25` | One-time blast, set off by the player or by an enemy breaking it |

A structure at zero HP shows a **ruined state** and does nothing until it is repaired in prep. A Bomb Barrel is gone once it explodes.

### Structure Buffs, Selling, and Baseline Costs

- **No Per-Structure Upgrades:** Structures do not have individual upgrade tiers; instead, relics change all of them at once (e.g., _Fortification Core_), keeping buildcrafting and micromanagement focused on Pokémon.
- **Moving & Selling:** During the preparation phase, players can **freely move placed walls, structures, and unconsumed items** across valid grid cells, or **sell/salvage them for a 70% Pokédollar refund**. The refund shrinks with the HP a structure has left, down to 10% for a ruin, so repairing always beats selling and rebuilding.
- **Rising prices:** Each further copy of a structure costs 25% more. The first four of a wall type keep their price, then each costs 15% more.
- **Repairs:** Half the build cost for a ruin, and proportionally less for a damaged structure.

## Construction Limitations

To prevent players from creating an impenetrable fortress:

- Every structure costs Pokédollars.
- Construction opportunities are limited by available resources.
- Structures can be damaged or destroyed.
- Some enemies specialize in bypassing or destroying defenses.
- Maps may have terrain restrictions and **no-build buffers** around enemy spawn zones (preventing players from building on spawn cells or 1–2 tiles directly in front of them).
- Stronger structures should require more substantial investment.

The objective is to make construction a strategic investment rather than an unlimited way to create a perfect maze.

---

# 5. Pokémon Unit System

Players command a team of Pokémon during each encounter.

## Team Size

**Maximum roster: 6 active Pokémon and 3 reserve Pokémon (9 total).**

The active team participates in combat, while reserve Pokémon are available for substitution between waves. Players can swap Pokémon between active and reserve positions during preparation phases, providing tactical flexibility without requiring players to manage an excessively large active team.

A benched Pokémon keeps its HP, Ult charge, and specialization, and stays fainted if it was. The bench is no free heal. Held items stay with the place on the board and pass to whoever takes it.

### Starting Draft (10-Point Budget)

Before starting a run, players draft their initial active team using a **10-point budget** from their unlocked Pokémon collection:

- Different Pokémon have different **point costs** based on their baseline strength and rarity (1–3 points for most base forms, 4 for heavyweights such as Snorlax, more for evolved forms).
- Players can spend their 10 points to draft **1 to 6 starting Pokémon**—choosing between a "tall" start (fewer, stronger Pokémon) or a "wide" start (more lower-cost Pokémon for broader Wave 1 coverage).
- Any remaining active slots (up to 6) and the 3 reserve slots are filled through in-run recruitment.
- A new player owns **9 starters** that allow several different 10-point teams, each leaning towards another build. No legal team fits more than 5 of them, so the first draft is already a choice.

### Playable Roster: 30 Deep Lines

The game has 30 evolution lines (68 Pokémon) that each play differently, rather than all of Gen 1 with stat variations. The other species are **dormant**: their data and art stay in the project so they can return one line at a time. They may still appear as enemies.

### Pokémon Attributes

Each Pokémon has attributes such as:

- Health (HP)
- Attack
- Defense
- Attack range
- Attack speed
- Movement range
- Ultimate energy or cooldown
- Other Pokémon-specific characteristics

## Core Abilities

Every Pokémon has three core components.

### 1. Passive Ability

An automatically active effect that defines the Pokémon's identity.

Examples:

- Pikachu periodically gains bonus energy when attacking.
- Snorlax takes reduced damage while stationary.
- Butterfree improves the effectiveness of nearby status effects.
- Geodude gains defense while adjacent to walls.

### 2. Basic Attack

The Pokémon's standard attack behavior.

Examples:

- Pikachu: Ranged electric projectile.
- Snorlax: Short-range heavy physical attack.
- Butterfree: Ranged attack that can apply a status effect.
- Geodude: Physical attack with high impact against nearby enemies.

Basic attacks happen automatically when valid targets are within range. Each Pokémon has a targeting priority that the player can change: first, last, closest, strongest, or best type matchup. They should have distinct ranges, attack patterns, and effects.

### 3. Ultimate Ability

A powerful, high-impact ability triggered when charged. Ultimates charge through a **mix of attacking, enemy kills, and passive time/Support recovery**. Depending on the Pokémon, an ultimate is either **manually activated** by the player (for precise tactical timing, such as targeted AoE strikes, teleports, or knockbacks) or **auto-cast** automatically when ready (for consistent tempo and reduced micromanagement). To keep real-time control comfortable, the game supports **slow-motion while dragging/aiming** (and optional tactical pause).

Examples:

- Pikachu: Large-area lightning strike.
- Snorlax: Powerful slam that damages and knocks back nearby enemies.
- Butterfree: Releases a cloud that puts enemies to sleep.
- Gengar: Teleports and creates a damaging shadow zone.

Ultimate abilities should create important tactical moments rather than simply provide larger damage numbers.

## Pokémon Classes and Subclasses

Every Pokémon belongs to **1 or 2 classes** (each with a specific **subclass**). Parent classes decide which **class upgrades** and class relics apply, while subclasses define a Pokémon's baseline combat behavior on the grid.

| Class          | Purpose                                               | Subclasses                                                                                                                                               |
| -------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Defender**   | Frontline tanking, blocking, and wall/core protection | **Bastion** (high HP/armor), **Wallguard** (fortifies/shields adjacent walls), **Juggernaut** (counterattacks/self-heal)                                 |
| **Brawler**    | Close-range melee dueling and frontline damage        | **Duelist** (single-target DPS), **Cleave** (hits multiple adjacent enemies), **Interceptor** (extra damage to enemies close to the Core)                |
| **Marksman**   | Long-range attacks and priority targeting             | **Sniper** (extreme range/anti-flyer), **Rapid-Fire** (high attack speed), **Artillery** (long-range splash)                                             |
| **Blaster**    | Elemental AoE damage and crowd clearing               | **Elemental AoE** (wide burst), **Chain** (bouncing attacks), **Status** (group Burn, Paralyze, Freeze, etc.)                                            |
| **Support**    | Healing, buffs, shields, and AP/cooldown aid          | **Healer** (HP & status restore), **Buffer** (speed/damage/type buffs), **Tactician** (ultimate charge for the team)                                     |
| **Specialist** | Entry hazards, terrain control, mobility, and debuffs | **Hazard Setter** (_Spikes_, _Toxic Spikes_, _Sticky Web_, _Stealth Rock_), **Displacer** (push/pull/slow), **Ambusher** (strong first hit after a move) |

A Pokémon's class does not need to be determined exclusively by its elemental type, and dual-class Pokémon can draw class upgrades from both of their class pools.

## Statuses and Reactions

Statuses stack, expire, and remember who applied them, so their damage, kills, and Ult charge go to the right Pokémon.

| Status     | Effect                                                                                  |
| ---------- | --------------------------------------------------------------------------------------- |
| **Burn**   | Damage over time per stack                                                              |
| **Poison** | Damage per stack for every tile the enemy travels, or every 1.5 seconds it stands still |
| **Soaked** | Slightly slower; conducts Electric                                                      |
| **Chill**  | Slower per stack; freezes at 5 stacks                                                   |
| **Shock**  | Short stuns at an interval                                                              |

Two statuses, or a status and the right attack type, set off a reaction:

| Reaction    | Trigger                                         | Result                                            |
| ----------- | ----------------------------------------------- | ------------------------------------------------- |
| **Conduct** | Electric hit on a Soaked enemy                  | Bonus damage, and arcs to Soaked enemies nearby   |
| **Combust** | Fire hit on an enemy with 3 or more Poison      | Consumes the Poison in an area burst              |
| **Steam**   | Burn meets Soaked                               | Consumes both; enemies nearby are slowed and miss |
| **Shatter** | Rock, Ground, or Fighting hit on a Frozen enemy | Heavy bonus damage, ends the freeze               |

Bosses take reactions but resist hard crowd control: slows are half as strong, stuns last a quarter as long, and a frozen boss keeps moving. Only direct hits cause reactions, so chains always end.

---

# 6. Tactical Movement and Action Points

One of the game's central mechanics is the ability to reposition Pokémon during real-time combat. Pokémon can be moved across battlefield tiles on the fly while enemies are actively advancing and attacking.

## Movement Action Points (AP)

Moving a Pokémon in combat costs **1 AP**, however far it goes. During preparation, moving is free. The price is flat so that the question is _who_ should move and _when_, not how to count tiles.

- A moved Pokémon walks to its new tile and does not attack on the way. Its **Movement Range** stat sets how fast it walks, so heavy Pokémon take longer to arrive.
- Effects of a move happen when the Pokémon arrives. The order can be changed while it walks, which counts as one longer move. Its target tile is reserved, and enemies can still hit it.
- Walking needs a free path. Trees, water, and the Core block it. Pokémon walk through their own team's walls and past allies, but cannot stop there. Whoever is caught on a wall or an ally's tile when the wave ends steps to the nearest free tile.
- **Water-type** and **Flying** Pokémon can cross and stand on water.
- Some Ghost and Psychic Pokémon **teleport**: they arrive at once and need no path.

## AP Recovery

Movement action points are a **shared team resource** (one unified AP pool rather than per-Pokémon pools). To **prevent wave-stalling** (such as trapping a lone weak enemy to farm infinite AP), AP does **not** regenerate passively from elapsed wave time.

The system:

- The team starts with **8 AP** and can hold **10**.
- **Between waves:** +4 AP after each wave. Unused AP carries over up to the cap.
- **During combat:** +1 AP per 6 enemy kills. Blink branches and relics refund more, with a cap per wave.

There is no additional movement cooldown. Movement is limited by available AP, not by a separate cooldown timer. This creates a long-term resource decision: reposition aggressively now or preserve mobility for later waves.

## Movement Design Goals

Movement should be meaningful but responsive. Players should be encouraged to reposition Pokémon when the situation changes, without being able to move their entire team across the battlefield without cost.

Movement should create tactical decisions about:

- Which Pokémon should respond to a threat?
- Is the movement cost worth the positional advantage?
- Should a Pokémon remain in a strong position?
- Should the player save AP for a more dangerous upcoming wave?

---

# 7. Pokémon Fainting and Recovery

Pokémon can faint when their HP reaches zero. A fainted Pokémon can no longer attack, move, or activate abilities. Fainted Pokémon remain unavailable until revived.

## Revival

Players can revive fainted Pokémon during the preparation phase for Pokédollars. The price rises a little each wave. A revived Pokémon returns with full HP and no other penalty.

Some rewards can help, such as the _Sacred Ash_ relic, which revives the team at half HP after each wave.

The purpose is to make losing a Pokémon consequential without necessarily ending the run immediately.

## Challenge Modifiers (Planned)

Later, difficulty modifiers can restrict revival.

Examples:

- No revivals allowed.
- Revival costs increased.
- Revived Pokémon return with reduced HP.
- Fainted Pokémon cannot be used for the remainder of the run.
- Limited revival items per run.

These modifiers provide additional difficulty for experienced players.

---

# 8. Enemies and Wild Pokémon

Wild Pokémon are the primary enemies. Each species should have a distinctive combat identity, movement behavior, and interaction with the battlefield.

## Enemy Categories

- Basic enemies: Ordinary threats that test the player's defenses.
- Fast enemies: Move quickly and exploit openings.
- Armored enemies: Require focused damage or specialized attacks.
- Ranged enemies: Attack from a distance.
- Flying enemies: Bypass ordinary ground defenses.
- Burrowing enemies: Pass beneath certain obstacles.
- Disruptors: Disable or debuff defensive Pokémon.
- Structure breakers: Prioritize damaging walls and defensive structures.
- Elite enemies: Stronger enemies with multiple abilities.
- Bosses: Unique encounters with special mechanics and phases.

## Enemy Examples

| Enemy     | Movement / Combat Behavior                                                      |
| --------- | ------------------------------------------------------------------------------- |
| Rattata   | Ordinary ground movement                                                        |
| Diglett   | Can burrow underground and pass beneath walls, but cannot burrow through a moat |
| Zubat     | Flies over ground obstacles and walls                                           |
| Geodude   | Can break certain destructible obstacles                                        |
| Abra      | Can teleport past obstacles (planned)                                           |
| Tentacool | Can travel through water and aquatic terrain (planned)                          |

## Enemy Design Philosophy

Enemies should challenge different parts of the player's defensive setup.

For example:

- Diglett challenges wall-based defenses.
- Zubat challenges ground-focused teams.
- Geodude challenges weak structures.
- Abra challenges static positioning.
- Ranged enemies punish exposed Pokémon.
- Fast enemies punish poorly defended objectives.

Difficulty should come from enemy interactions and battlefield pressure, not merely inflated HP and damage numbers.

## The 15 Waves

Waves are **written by hand**, not generated. With one map, each wave can teach or test one idea, and the player can learn them from run to run.

- **Three acts of five waves.** Act 1 teaches the board, act 2 brings ranged, armored, and swarming enemies, act 3 combines everything.
- **One idea per wave,** named in its title and description, such as _Under the Wall_ (burrowers) or _The Swarm_ (area damage).
- **Warnings before tests.** A new kind of threat first shows up alone, one or more waves before it comes in numbers.
- **Ignoring walls is special.** Flyers and burrowers come where they are part of the wave's idea, such as the flock in wave 6 or Dugtrio in wave 12. Most other enemies walk, so that walls and routes matter.
- **Bosses on waves 5, 10, and 15** (see [section 12](#12-boss-encounters)).
- **A steady climb.** Total enemy HP rises every wave. A boss wave is a spike, and the wave after it may be a little easier. When a boss falls, the Core gets back 25% of its HP.

The preparation phase shows the next wave, its open portals, and who on the team beats it. The portals stay for a whole act, so a defense is worth building: 2 in act 1, 3 in acts 2 and 3. When an act ends, one portal closes and another side opens, which the game announces a wave ahead.

If the last enemies of a wave hold out for too long, they stop fighting and rush the Core, so no wave can stall.

### Difficulty

All four difficulties play the same waves. They only change multipliers: Core HP, starting money, income, and enemy HP, attack, and speed.

---

# 9. Roguelike Progression and Rewards

Each run should produce different team compositions and defensive builds.

## Rewards After Each Wave

The player picks one of three cards. Cards lean towards the build tags the team already has.

- **One card is always a relic or a class upgrade.** This way every run collects rules, not only stronger Pokémon.
- **The others are different kinds** out of evolution, recruit, and held item.
- Cards can be rerolled for a rising price.

## Recruitment

Recruits come from lines the team does not have yet. A new Pokémon fills an open active slot, then a reserve slot. When all 9 places are taken, recruits stop being offered until the player releases someone. Recruiting also earns shards towards unlocking that Pokémon for good.

## Pokémon Growth

Pokémon **do not have levels or XP**, so a reserve Pokémon is always ready to swap in. They grow in three ways:

- **Evolution,** from a reward card or a Rare Candy in the shop.
- **Specialization:** each line has 3 branches, bought once per run during preparation. The three cost the same and point at different ways to play the line. Every one changes a **rule**: how the Pokémon is placed, paired, or timed. The choice survives evolution.
- **Class upgrades** (3 per class), which add a rule for every Pokémon of that class.

## Builds

Branches, relics, held items, and class upgrades carry one or more **build tags**. Cards of the same tag feed each other, so a run becomes a build instead of a pile of bonuses.

| Build        | How it wins                                                                             |
| ------------ | --------------------------------------------------------------------------------------- |
| **Storm**    | Soak a crowd, then chain Electric through all of it                                     |
| **Toxic**    | Poison pays per tile walked, so long wall routes do the damage; Fire cashes the rest in |
| **Fortress** | Walls guard, reflect, and freeze, and Pokémon hit harder for each wall next to them     |
| **Blink**    | Each move in combat empowers the next hits; kills refund AP                             |
| **Battery**  | Spare Ult charge flows to neighbours, and Ults set off Ults                             |

Every build has at least four lines that can start it and three relics behind it. Effects limit themselves (how much charge, how many AP, how deep a chain) so that no combination can run forever.

---

# 10. Relics, Held Items, and Shop

Items of a run are either **relics** for the whole team or **held items** for one Pokémon.

## Relics (Global)

Relics (called artifacts in the code) **impact the game globally** (affecting the entire team, economy, battlefield structures, or movement rules) without needing to be equipped to an individual Pokémon.

They cover the five builds, structures, movement, and economy. Most change a rule.

### Examples

- **Thunder Stone** (Storm): Conduct arcs apply Shock and reach farther.
- **Fortification Core** (Fortress): Walls have more HP and share damage with the walls touching them.
- **Temporal Gear** (Blink): AP comes back after fewer kills.
- **Metronome** (Battery): Every few Ults, a teammate nearby casts a weaker one for free.
- **Commander's Insignia** (economy): Kills pay more Pokédollars.

## Held Items (Equippable)

**Held items** are equippable gear that enhance individual Pokémon. **Each Pokémon can equip up to 3 held items by default.**

- Held items can be swapped between Pokémon during the preparation phase. More max HP from an item is not a heal: the holder keeps the HP it had.
- Items add to what the holder does by itself: extra arcs, reflected damage, and healing from attacks all stack. Bonus damage against certain targets counts for basic attacks and Ults, and charge-rate items speed up all charge a Pokémon earns by fighting.
- Items come from reward cards and the shop.
- Rarer items cost more.

## Shop

The shop is open during every preparation phase. There is no separate shop stage. It sells:

- **Four held items,** new ones each wave. A reroll replaces them, for a price that rises with each use and resets the next wave.
- **Rare Candy,** which evolves a Pokémon at once.

Healing and reviving are bought directly on the Pokémon.

---

# 11. Resources and Economy

**Pokédollars** are the single unified currency for all construction, repairs, healing, revivals, and shop purchases (no separate construction materials). Pokédollars are intentionally limited so every preparation phase forces meaningful trade-offs.

## Pokédollars Uses

Pokédollars is spent on:

- Building walls.
- Building defensive structures.
- Repairing walls and structures.
- Healing and reviving Pokémon.
- Specializing Pokémon.
- Held items, Rare Candy, and rerolls.

The player must balance immediate survival with long-term investment.

For example:

- Repairing a damaged wall may prevent an enemy breakthrough.
- Placing a Berry Bush or Bomb Barrel may sustain the frontline or clear a dangerous chokepoint.
- Reviving a fainted Pokémon may restore an important team role.
- Building a Stone Wall may be more economical than repeatedly repairing a Wooden Barricade.

## Pokédollars Sources

All income is **event-based** (never passive time ticks during a wave) to prevent stalling:

- **Defeating enemies:** Small bounties, higher for bosses. They shrink in later waves, because more enemies come.
- **Completing waves:** A payout that grows with the wave number.
- **Relics** that pay for kills, reactions, or cleared waves.

Pokédollars income and costs should be balanced so that each wave roughly funds a meaningful choice (e.g., a few walls, or a structure plus a heal/repair) rather than letting players buy everything.

## Movement AP

Movement AP is a separate tactical resource. It is used to reposition Pokémon during combat and recovers via enemy kills and between waves. It should not be confused with Pokédollars.

---

# 12. Boss Encounters

Bosses change the battlefield and ask for an answer that plain damage does not give. Each one is announced before the wave and shows its attacks on the board before they land.

| Wave | Boss       | Mechanic                                                                                                                             | Answer                                                        |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| 5    | **Onix**   | **Undermine:** burrows under walls, wrecks the structures where it surfaces, then rests exposed and takes extra damage               | Spread walls out, hold damage for the rest                    |
| 10   | **Gengar** | **Curse:** the Pokémon that dealt the most damage cannot attack or use its Ult until it moves                                        | Keep AP in reserve; moving during the windup dodges the curse |
| 15   | **Mewtwo** | **Barrier:** absorbs most damage until it wears down or a status reaction shatters it; at half HP Mewtwo teleports to another portal | Bring reactions, and keep someone free for the far side       |

Boss encounters should reward players who adapted their team and battlefield rather than simply accumulated the highest damage numbers.

---

# 13. Maps and Encounter Variety

## One Good Map First

The game has one map: **Viridian Outpost**, a forest clearing with two moats and wide building lanes around the Pokémon Center. One map lets the waves, bosses, and economy be tuned against known ground, and gives the player something to master. Variety comes from the draft, the rewards, and the portals, which are rolled for each act.

Three earlier maps (Cerulean Creek, Lavender Hollow, Victory Road) were taken out. Their preview images are still in `public/assets/maps/` and their layouts in the git history, so they can come back once the first map is good.

## More Maps (Planned)

New maps should ask for different layouts and teams, not only have stronger enemies. They should avoid the fixed path and set tower spots of a conventional tower defense.

| Map         | Unique Mechanics                                                |
| ----------- | --------------------------------------------------------------- |
| Forest      | Dense vegetation, multiple approaches, restricted visibility    |
| Cave        | Narrow passages, destructible rocks, limited construction space |
| Power Plant | Electrical hazards and interactive generators                   |
| Water Route | Water channels, aquatic movement, bridges                       |
| Ruins       | Ancient mechanisms, switches, movable barriers                  |

## Persistent Construction Across Waves

A run stays on one map, so all walls and structures remain in place from wave to wave.

## Map Modifiers (Planned)

Roguelike modifiers can change familiar encounters:

- Fog reduces visibility or attack range.
- Heavy rain changes elemental interactions.
- Nighttime introduces additional Ghost Pokémon.
- Overgrown vegetation blocks certain tiles.
- Enemy migration introduces additional spawn locations.

Map modifiers should change strategy rather than merely increase enemy stats.

---

# 14. Permanent Progression

Separate permanent progression from temporary run progression.

## Temporary Progression

Resets at the end of each run:

- Recruits, evolutions, and specializations.
- Relics, held items, and class upgrades.
- Structures.
- Pokédollars and AP.

## Permanent Progression

Persists across runs: unlocked Pokémon, shards, eggs, Potential, and achievements. It should mostly add options, not raw power.

### Shards and Unlocks

- **Species shards** come from recruiting a Pokémon and from finishing runs with it. **Universal shards** work for any Pokémon.
- Enough shards unlock a Pokémon for the draft or raise its Potential.

### Eggs

- Eggs come in three tiers (Common, Rare, Master) and hatch into a Pokémon of a random rarity, a new one if possible. A duplicate becomes shards.
- Winning, the first clear of each difficulty, and achievements pay eggs. Bad luck is capped: a repeat win pays a bonus egg after a few misses.

### Potential (★0–★5)

A small, capped edge: a few percent HP, attack, and speed, some extra money from kills, a head start on the Ult, and at ★5 the passive of its subclass. It never lowers draft costs, so the 10-point draft stays fair.

### Losing Still Pays

A lost run pays shards by how far it got and fills an **egg bar** by the wave reached, so a new player hatches a new Pokémon every few losses. A loss always pays less than a win.

### Achievements

Milestones pay eggs. Five of them, one per build, ask for a win with at least 3 Pokémon specialized into that build.

### Shiny Pokémon (Planned)

Rare variants with their own palette and a subtle sparkle, and at most a little luck for the team instead of combat power.

---

# 15. Challenge Modes

Planned. After completing the main progression, players can unlock customizable challenge modifiers.

Potential modifiers:

- Increased enemy HP.
- Increased enemy movement speed.
- Reduced Pokédollars income.
- Increased construction costs.
- Reduced AP recovery.
- Limited active Pokémon.
- Restricted Pokémon roles.
- No revivals.
- More enemy spawn locations.
- Additional boss abilities.
- Destructible or hazardous terrain.
- Increased wall damage taken.

These challenges should provide replayability without requiring entirely new maps.

---

# 16. Visual and Art Direction

## Art Style and Assets

Use **crisp modern pixel art** (e.g., `32×32` or `48×48` square-grid tiles with nearest-neighbor / integer scaling) so the battlefield stays detailed and sharp without looking overly chunky:

- **Battlefield Units:** Animated pixel-art Pokémon sprites (normal and Shiny variants), lazy-loaded per run/map to keep WebGL texture memory lean.
- **Projectiles & Combat VFX:** **PVFX Foundry** (CC0 pixel-art VFX spritesheets + JSON data) for elemental projectiles, impacts, and explosions, supplemented by Phaser particles/graphics for trails and chain effects.
- **Items & UI Icons:** Pixel item/berry icons (e.g., from **PokeAPI/sprites** or **PokéSprite**) for shop supplies, berries, and held items, paired with clean UI artwork for menus and collection screens.
- **Tilesets & Props:** Matching top-down pixel-art tilesets and props (trees, walls, water, caves, barrels) to be selected to match unit scale.

## Animation Approach

Instead of rigging 2D skeletons, use **pre-made directional pixel sprite sheets**:

- **Directional Sprite Sheets:** Use **PMDCollab/SpriteCollab** (`Walk-Anim`, `Idle-Anim`, `Attack-Anim`, `Hurt-Anim` + `AnimData.xml`) to drive 8-directional walking, idle, and attack animations directly in Phaser.
- **Procedural Fallback:** For any Pokémon or form lacking a complete sprite sheet, fall back to a static pixel sprite paired with lightweight Phaser tweens (walk hop, squash-and-stretch, hit flash, and attack lunge).

---

# 17. First Prototype (History)

This was the scope of the first prototype, which had to show whether open-map real-time tactical defense is fun. The game has outgrown it; see section 19.

## Prototype Content

- 1 open battlefield.
- 10 playable Pokémon.
- 4 enemy types.
- 1 defensive objective.
- Basic real-time enemy pathfinding.
- Wall construction between waves.
- Wall durability, destruction, and repair.
- A small set of defensive structures.
- Automatic basic attacks.
- Manual ability and ultimate activation.
- Tactical movement using AP.
- 3 reserve Pokémon slot or basic swapping system.
- Pokémon fainting and revival.
- Limited Pokédollars economy.
- 3–5 upgrades.
- 3–5 artifacts.
- 3 consecutive waves.

## Prototype Questions

1. Does enemy pathfinding around square-grid walls create interesting defensive decisions?
2. Can players understand and predict enemy routes?
3. Does real-time repositioning feel responsive?
4. Is the shared AP pool (wave-end + kill-driven recovery) balanced without feeling too restrictive or too spammy?
5. Do wall construction, ruined-state repairs, and one-time consumables create meaningful trade-offs?
6. Can enemies counter excessive fortification without feeling unfair?
7. Is the Pokédollars economy restrictive in an enjoyable way?
8. Is managing six active Pokémon (with manual and auto-cast ultimates) comfortable during real-time combat?

---

# 18. Design Philosophy

The central experience should be about **building, adapting, and commanding a defense in real time**. The player is not simply placing Pokémon along an enemy path. They are constructing a battlefield, shaping enemy routes, commanding a team of Pokémon, and responding to enemies with different movement and combat abilities.

Walls and defensive structures provide persistent investments. Pokémon provide the active tactical power. Pokédollars forces the player to make difficult preparation decisions. Roguelike rewards and artifacts create different strategies across runs. Every wave should challenge the player's preparation. Every preparation phase should give the player meaningful ways to improve their chances of survival.

The most important design objective is to make the interaction between Pokémon abilities, movement, enemy behavior, construction, and resource management produce interesting tactical situations.

---

# 19. What Is Playable Today

## Implemented

- **Board art:** One 2.5D style for the ground, trees, structures and Core (`public/assets/themes/cel25d/`). Connected walls are drawn by code (`src/scenes/battle/wallTiles.ts`).
- **Battlefield:** One map (`Viridian Outpost`), a `28×18` grid with a `2×2` Core (`src/data/maps.ts`). 2 spawn portals in act 1 and 3 after that; they hold for an act, and one changes sides when the next one starts.
- **Pathfinding:** 8-directional A* for `ground`, `burrow` (under walls), and `fly` (over walls and water) enemies (`src/engine/pathfinding.ts`). Enemies break through walls when the way round costs more tiles than the walls are worth, and wall-breakers seek structures near their route. The preview and the simulation share `planGroundRoute`. Dashed previews during `PREP`, also while hovering with a wall. No building on the border or in front of portals.
- **Roster:** 30 lines with 68 species (`src/data/roster.ts`), 9 of them unlocked from the start. 10-point draft, 6 active and 3 reserve Pokémon. 6 classes and 18 subclasses. The other Gen 1 species are dormant.
- **Draft screen:** The roster comes first, then what the picks add up to: attack types and the early enemies nobody is strong against, classes, and possible builds. The team, the points left, and `Start run` stay in a bar at the bottom, where the party bar is during a run.
- **Specializations:** 3 per line, same price, each changes a rule (`src/data/branches.ts`).
- **Items:** 24 held items (up to 3 per Pokémon), 27 relics, and 18 class upgrades (`src/data/items.ts`, `src/data/classes.ts`).
- **Builds:** Storm, Toxic, Fortress, Blink, and Battery. `tests/builds.test.ts` keeps at least 4 lines and 3 relics behind each.
- **Range:** Every Pokémon reaches at least 2 tiles, because fighters lunge. ATK falls with range (×1.75 for melee, ×0.7 at 4 tiles), since reach multiplies how long a Pokémon has a target.
- **Statuses and reactions:** Burn, Poison, Soaked, Chill, and Shock; Conduct, Combust, Steam, and Shatter (`src/engine/status.ts`). `src/engine/effects.ts` resolves the effects of kits, branches, relics, items, and upgrades, and `src/engine/sim/effectHooks.ts` puts them into play. `tests/sim/coverage.test.ts` checks that every one of them does something in a fight.
- **Waves:** 15 hand-written waves in 3 acts (`src/data/waves.ts`), 4 difficulties that differ by multipliers only, and a final rush 45 seconds after the last spawn.
- **Bosses:** Onix (wave 5), Gengar (10), and Mewtwo (15), each with its own mechanic (`src/engine/sim/bosses.ts`).
- **Shop and rewards:** Shop in every `PREP`, restocked each wave, with paid rerolls. Three reward cards per wave, one always a relic or class upgrade.
- **Structures (9):** `wood_wall` (`₽15`), `stone_wall` (`₽40`), `thorn_wall` (`₽35`), `flame_brazier` (`₽45`), `berry_bush` (`₽55`), `tempo_shrine` (`₽65`), `honey_trap` (`₽25`), `lightning_rod` (`₽50`), and `barrel` (`₽25`), 1.5× as strong in act 2 and 2× in act 3, with free moving in `PREP`, a `70%` sell refund scaled by remaining HP, ruined state, and repairs at `50%` of the cost.
- **Combat and AP:** `8` AP at the start, `10` at most, `+4` per wave, `+1` every `6` kills (`4` with `Temporal Gear`); any move costs `1` AP. Manual and automatic Ults, targeting priorities, entry hazards, pause, `0.5×`/`1×`/`2×` speed, and slow motion while giving an order. The unit card pauses the fight.
- **Help for new players:** First steps next to the first wave, a guide, a card for each new enemy, boss cards with the mechanic and its counter, and a notice when a portal opens or closes.
- **Leaving a run:** Runs are not saved. Abandoning one asks first and pays the same as a defeat on that wave.
- **Progress between runs:** Saved in `localStorage` (`src/engine/save.ts`, `src/engine/progression.ts`): shards, eggs, the egg bar for losses, Potential `★0–★5` with a subclass passive at `★5`, and achievements. Saves from before the roster was cut keep everything.
- **Simulation and balance bots:** `src/engine/sim/` runs the whole game without graphics. `BattleScene` draws it, and `npm run balance` lets four kinds of bot play it. All but the idle one follow a build, so the report can compare the five (`--tag all`). `npm run balance -- --check` compares win rates with the targets.

## Planned

- More maps and map modifiers.
- Dormant lines, returning one at a time with their own branches.
- Shiny variants and challenge modes.
