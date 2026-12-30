/**
 * Second reading of the "legal" fixes (review of 2026-12-28): what the first round closed too much of, or lost.
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { attunedItems, resolve } from "../aurora/engine";
import { isModern } from "../aurora/edition";
import { buildSheet } from "../aurora/sheet";
import { checkCharacter, noPlaceKeys } from "../aurora/rulesCheck";
import { autoFill } from "../aurora/autofill";
import { migrateToFiveTools } from "./migrate";
import { loadContentSet, loadTestContent } from "./testContent";

const C = process.env.SOULFORGE_RULES;

describe("what the first round of legal fixes touched too much", () => {
  const reg = loadContentSet("", "srd");
  const cls = (name: string) => reg.ofType("Class").find((c) => c.name === name && !isModern(c))!.id;

  it("a 2014 Rogue's Expertise at 6th level is two more skills, as at 1st", () => {
    // PHB 2014 p.96: "At 6th level, you can choose two more of your proficiencies (in skills or with thieves' tools)".
    const ch: Character = { ...newCharacter(), classes: [{ classId: cls("Rogue"), level: 6 }] };
    const sets = resolve(ch, reg).slots.filter((s) => /^Expertise: expertise/.test(s.rule.name));
    expect(sets).toHaveLength(2);
    const twoSkills = sets.map((s) => s.options.find((o) => /_OPTION_1$/.test(o.id))!.id);
    const one = { ...ch, selections: { [sets[0].key]: [twoSkills[0]] } };
    expect(
      resolve(one, reg)
        .slots.find((s) => s.key === sets[1].key)!
        .blocked.has(twoSkills[1]),
    ).toBe(false);
    const r = resolve({ ...one, selections: { ...one.selections, [sets[1].key]: [twoSkills[1]] } }, reg);
    expect(checkCharacter(r, buildSheet(r), []).filter((f) => /repeats something/.test(f.rule))).toEqual([]);
  });

  it("a named or +2 sword a file marks attuned is attuned, a plain one is not", () => {
    const sword = reg.ofType("Weapon").find((e) => e.name === "Longsword")!.id;
    const item = { id: sword, qty: 1, equipped: true, attuned: true };
    const inventory = [
      { ...item, uid: "a" },
      { ...item, uid: "b", label: "Requital" },
      { ...item, uid: "c", magic: 2 },
    ];
    expect(attunedItems({ ...newCharacter(), inventory }, reg).map((i) => i.uid)).toEqual(["b", "c"]);
  });
});

describe.skipIf(!C)("a 2014 Dragonborn moved from Aurora's content", () => {
  it("keeps its dragon and that dragon's resistance", () => {
    const both = loadTestContent(C!);
    const five = loadContentSet(C!, "5etools");
    const fighter = both.ofType("Class").find((c) => c.name === "Fighter" && !isModern(c) && c.origin !== "5etools")!.id;
    const ch: Character = { ...newCharacter(), race: "ID_RACE_DRAGONBORN", classes: [{ classId: fighter, level: 1 }] };
    const s = resolve(ch, both).slots.find((x) => x.options.some((o) => o.name === "Draconic Ancestry (Red)"))!;
    for (const [dragon, damage] of [
      ["Red", "Fire"],
      ["Bronze", "Lightning"],
      ["White", "Cold"],
    ]) {
      const id = s.options.find((o) => o.name === `Draconic Ancestry (${dragon})`)!.id;
      const moved = resolve(migrateToFiveTools({ ...ch, selections: { [s.key]: [id] } }, both, five).ch, five);
      const picked = (name: RegExp) => moved.slots.find((x) => name.test(x.rule.name))!.chosen;
      expect(picked(/^Damage resistance/)).toEqual([`ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${damage.toUpperCase()}`]);
      expect(five.get(picked(/^Draconic Ancestry: dragon/)[0])!.name).toBe(`${dragon} (${damage})`);
    }
  }, 600000);
});

describe.skipIf(!C)("a filled-in character", () => {
  it("has no pick left behind by a choice that a later pick took away", () => {
    // Zendikar's Merfolk asks a language until one of its creeds, with languages of its own, is chosen.
    const reg = loadContentSet(C!, "5etools");
    const start: Character = { ...newCharacter(), race: "ID_5ET_RACE_PSZ_MERFOLK" };
    for (let seed = 1; seed <= 12; seed++) {
      let x = seed * 7919;
      const ch = autoFill(start, reg, () => (x = (x * 16807) % 2147483647) / 2147483647);
      expect(noPlaceKeys(ch, resolve(ch, reg)), `seed ${seed}`).toEqual([]);
    }
    // A pick the character came with is the player's: it stays, for the rules check to name.
    const mine = { ...start, selections: { "ID_5ET_RACE_PSZ_MERFOLK#gone": ["ID_5ET_LANGUAGE_HALFLING"] } };
    expect(autoFill(mine, reg).selections["ID_5ET_RACE_PSZ_MERFOLK#gone"]).toEqual(["ID_5ET_LANGUAGE_HALFLING"]);
  });
});
