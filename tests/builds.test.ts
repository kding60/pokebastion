import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CLASS_MINOR_UPGRADES,
  SUBCLASS_DEFINITIONS,
} from '../src/data/classes';
import { ARTIFACT_CATALOG, HELD_ITEM_CATALOG } from '../src/data/items';
import { POKEMON_SPECIES } from '../src/data/pokemon';
import { ACTIVE_LINE_BASE_IDS, ACTIVE_SPECIES_IDS } from '../src/data/roster';
import { describeEffects } from '../src/engine/effectText';
import { isTriggered } from '../src/engine/effectTypes';
import type { BuildEffect } from '../src/engine/effectTypes';
import { getSpeciesKit } from '../src/engine/kits';
import type { BuildTag } from '../src/types';

const BUILD_TAGS: readonly BuildTag[] = [
  'storm',
  'toxic',
  'fortress',
  'blink',
  'battery',
];

const activeLines = [...ACTIVE_LINE_BASE_IDS].map((id) => POKEMON_SPECIES[id]);
const activeSpecies = [...ACTIVE_SPECIES_IDS].map((id) => POKEMON_SPECIES[id]);
const relics = Object.values(ARTIFACT_CATALOG);
const items = Object.values(HELD_ITEM_CATALOG);

interface Card {
  id: string;
  desc: string;
  tags?: readonly BuildTag[];
  effects?: readonly BuildEffect[];
}

const branchCards: Card[] = activeSpecies.flatMap((s) =>
  s.branches.map((b) => ({ ...b, id: `${s.name} ${b.id}` })),
);
const upgradeCards: Card[] = [...CLASS_MINOR_UPGRADES];
const allCards: Card[] = [...branchCards, ...relics, ...items, ...upgradeCards];

/** True when the effect changes how the game plays, not only a number. */
function isRule(effect: BuildEffect): boolean {
  if (isTriggered(effect)) return true;
  if (effect.mod === 'stat' || effect.mod === 'damage') {
    return effect.count !== undefined || (effect.when?.length ?? 0) > 0;
  }
  return true;
}

/** What a card must contain to earn a tag. */
const TAG_EVIDENCE: Record<BuildTag, RegExp> = {
  storm:
    /"status":"(soaked|shock)"|"rule":"(conduct|soak|chain|steam)|"reaction":"conduct"|"pick":"chain"/,
  toxic:
    /"status":"(poison|burn)"|"rule":"(poison|burn|combust)|toxic_spikes|"reaction":"combust"|"do":"detonate"/,
  fortress:
    /"on":"(structure|damaged)|"mod":"(guard|thorns)"|"what":"wall"|adjacentWalls|"do":"(repair|rebuild)"|"rule":"(structureShare|poisonIdleMs)|enemiesWithin/,
  blink: /"on":"moved"|"do":"ap"|"if":"empowered"|"do":"empower"/,
  battery: /"do":"(charge|freeUlt)"|"rule":"overflow|"on":"ultCast"/,
};

describe('Build tags', () => {
  it.each(BUILD_TAGS)('%s has enough lines and relics to build on', (tag) => {
    const lines = activeLines.filter((s) =>
      s.branches.some((b) => b.tags?.includes(tag)),
    );
    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(
      relics.filter((r) => r.tags?.includes(tag)).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('gives every active branch a tag, and offers a choice between tags', () => {
    for (const s of activeSpecies) {
      const seen = new Set<string>();
      for (const b of s.branches) {
        expect(b.tags?.length ?? 0, b.id).toBeGreaterThan(0);
        for (const t of b.tags ?? []) {
          expect(BUILD_TAGS).toContain(t);
          seen.add(t);
        }
      }
      expect(seen.size, s.name).toBeGreaterThanOrEqual(2);
    }
  });

  it('only tags cards that feed that build', () => {
    const wrong = allCards.flatMap((card) => {
      if (!card.effects) return []; // plain engine rules, checked by hand
      const data = JSON.stringify(card.effects);
      return (card.tags ?? [])
        .filter((tag) => !TAG_EVIDENCE[tag].test(data))
        .map((tag) => `${card.id} [${tag}]`);
    });
    expect(wrong).toEqual([]);
  });
});

describe('Branches', () => {
  it('covers 30 lines with 3 branches each, and no pure stat branch', () => {
    expect(activeLines).toHaveLength(30);
    for (const s of activeSpecies) {
      expect(s.branches, s.name).toHaveLength(3);
      for (const b of s.branches) {
        expect(b.effects?.some(isRule), `${s.name} ${b.id}`).toBe(true);
      }
      const cards = s.branches.map((b) => JSON.stringify(b.effects));
      expect(new Set(cards).size, s.name).toBe(3);
    }
  });

  it('has unique branch ids and names across lines', () => {
    const ids = activeLines.flatMap((s) => s.branches.map((b) => b.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of activeLines) {
      expect(new Set(s.branches.map((b) => b.name)).size).toBe(3);
    }
  });

  it('gives each Eevee evolution its own version of the three branches', () => {
    const forms = ['0133', '0134', '0135', '0136'].map(
      (id) => POKEMON_SPECIES[id].branches,
    );
    for (const index of [0, 1, 2]) {
      expect(new Set(forms.map((f) => f[index].id)).size).toBe(1);
      expect(new Set(forms.map((f) => f[index].desc)).size).toBe(4);
    }
  });
});

describe('Relics and class upgrades', () => {
  it('makes most relics change a rule', () => {
    expect(relics.length).toBeGreaterThanOrEqual(24);
    expect(relics.length).toBeLessThanOrEqual(28);
    const rules = relics.filter((r) => r.effects?.some(isRule));
    expect(rules.length / relics.length).toBeGreaterThan(0.7);
  });

  it('gives relics and items unique icons that exist', () => {
    const slugs = [...relics, ...items].map((r) => r.spriteSlug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) {
      const file = path.resolve('public/assets/items', `${slug}.png`);
      expect(fs.existsSync(file), String(slug)).toBe(true);
    }
  });

  it('gives every class upgrade a rule', () => {
    for (const u of CLASS_MINOR_UPGRADES) {
      expect(u.effects?.some(isRule), u.id).toBe(true);
    }
  });
});

describe('Kits and subclasses', () => {
  it('gives every active species a subclass of its own class', () => {
    expect(activeSpecies).toHaveLength(68);
    for (const s of activeSpecies) {
      expect(s.subclass, s.name).toBeDefined();
      expect(SUBCLASS_DEFINITIONS[s.subclass!].parentClass, s.name).toBe(
        s.pokeClass,
      );
    }
  });

  it('describes a passive and an Ult for every active species', () => {
    for (const s of activeSpecies) {
      expect(s.passiveDesc.length, s.name).toBeGreaterThan(0);
      expect(s.ultDesc.length, s.name).toBeGreaterThan(0);
      const own = getSpeciesKit(s.id).effects ?? [];
      const ult = own.filter((e) => isTriggered(e) && e.on === 'ultCast');
      const rest = own.filter((e) => !ult.includes(e));
      for (const effect of ult) {
        // The trigger is implied on an Ult card, so compare the actions only.
        const actions = describeEffects([effect]).split(', ').slice(1);
        expect(s.ultDesc.toLowerCase(), s.name).toContain(
          actions.join(', ').toLowerCase(),
        );
      }
      for (const effect of rest) {
        expect(s.passiveDesc, s.name).toContain(describeEffects([effect]));
      }
    }
  });
});

describe('Card text', () => {
  it('is generated from the effect data', () => {
    for (const b of branchCards) {
      expect(b.desc, b.id).toContain(describeEffects(b.effects ?? []));
    }
    for (const r of relics) {
      if (!r.effects) continue;
      const text = describeEffects(r.effects, {
        relic: true,
        ownerClass: r.targetClass,
      });
      expect(r.desc, r.id).toContain(text);
    }
    for (const i of items) {
      if (!i.effects) continue;
      expect(i.desc, i.id).toContain(describeEffects(i.effects));
    }
    for (const u of CLASS_MINOR_UPGRADES) {
      expect(u.desc, u.id).toContain(
        describeEffects(u.effects ?? [], { ownerClass: u.targetClass }),
      );
    }
  });

  it('has no holes, and always gives a number or a named status', () => {
    const texts = [
      ...allCards.map((c) => [c.id, c.desc]),
      ...activeSpecies.flatMap((s) => [
        [s.name, s.passiveDesc],
        [s.name, s.ultDesc],
      ]),
    ];
    for (const [id, text] of texts) {
      expect(text, id).not.toMatch(/undefined|NaN|null|\[object|\{|\}| {2}/);
      expect(text, id).toMatch(/\.$/);
      expect(text, id).toMatch(/\d|Soaked/);
    }
  });

  it('reads as plain sentences', () => {
    const desc = (lineId: string, index: number): string =>
      POKEMON_SPECIES[lineId].branches[index].desc;
    expect(desc('0001', 0)).toBe(
      'When its Poison deals damage, heals the weakest ally within 3 tiles for 60% of that damage. Its Poison can stack 2 higher.',
    );
    expect(desc('0007', 1)).toBe(
      'Every 6s, applies 1 Soaked to every enemy within 4 tiles of it.',
    );
    expect(desc('0143', 1)).toContain(
      'Every 1s after standing still for 5s, gains 3 Ult charge',
    );
    expect(ARTIFACT_CATALOG.big_root.desc).toBe(
      'When a Pokémon kills an enemy, heals itself for 8% max HP.',
    );
  });
});
