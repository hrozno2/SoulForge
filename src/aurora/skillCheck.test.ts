/**
 * Skills and saving throws on the bundled SRD content. Until 2026-11-11 the rules check judged neither, and on
 * 5e.tools content expertise could be taken in a skill the character was not proficient in (130 of 500 random
 * characters had it; the skill then counted as plain proficiency).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { checkCharacter, type RefClass } from "./rulesCheck";
import { editionOfElement } from "../engine/editionPolicy";
import { buildSheet } from "./sheet";

const reg = loadContentSet("", "srd");
const cls = (name: string, year: string) => reg.ofType("Class").find((x) => x.name === name && x.source.includes(year))!;

describe("expertise needs the proficiency", () => {
  for (const year of ["2014", "2024"]) {
    it(`a ${year} Rogue is offered expertise only in skills it is proficient in`, () => {
      const rogue = cls("Rogue", year);
      let ch: Character = { ...newCharacter(), classes: [{ classId: rogue.id, level: 1 }] };
      let r = resolve(ch, reg);
      const skills = r.slots.find((s) => s.owner.id === rogue.id && /skill/i.test(s.rule.name) && s.rule.number >= 4)!;
      const picked = skills.options
        .filter((o) => !skills.blocked.has(o.id))
        .slice(0, skills.rule.number)
        .map((o) => o.id);
      ch = { ...ch, selections: { ...ch.selections, [skills.key]: picked } };
      r = resolve(ch, reg);
      // The 2014 Rogue first chooses between two skills, or one skill and thieves' tools.
      const sets = r.slots.find((s) => s.rule.type === "Training Option" && /expertise/i.test(s.rule.name));
      if (sets) {
        ch = { ...ch, selections: { ...ch.selections, [sets.key]: [sets.options[0].id] } };
        r = resolve(ch, reg);
      }
      const expertise = r.slots.find((s) => s.rule.supports.includes("5et expertise"))!;
      expect(expertise, "the Rogue's expertise choice").toBeTruthy();
      const open = expertise.options
        .filter((o) => !expertise.blocked.has(o.id))
        .map((o) => o.name.replace(/ \(expertise\)$/i, "").toLowerCase())
        .sort();
      const have = picked.map((id) => reg.get(id)!.name.toLowerCase()).sort();
      // Exactly the skills picked (a Rogue has no other skill here: no species or background).
      expect(open).toEqual(have);
      expect(expertise.whyBlocked?.(expertise.options.find((o) => expertise.blocked.has(o.id))!.id)).toMatch(/Needs/);
    });
  }
});

// The bundle dropped every side-data entry (5e.tools' "foundry" files carry no SRD mark of their own), and with them
// the Expertise choice of every class that has one.
describe("the bundled rules keep what 5e.tools states as side data", () => {
  it("every Expertise feature offers its choice", () => {
    const features = reg.all().filter((e) => e.type === "Class Feature" && e.name === "Expertise");
    expect(features.length).toBeGreaterThanOrEqual(8);
    const without = features.filter((e) => !e.rules.some((r) => r.kind === "select")).map((e) => e.id);
    expect(without).toEqual([]);
  });
});

describe("the rules check judges skill and save bonuses itself", () => {
  const fighter = cls("Fighter", "2014");
  const r = resolve(
    {
      ...newCharacter(),
      classes: [{ classId: fighter.id, level: 5 }],
      abilityMethod: "manual",
      abilityBase: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 8, charisma: 10 },
    },
    reg,
  );
  const sheet = buildSheet(r);
  const rules = (sh: typeof sheet) => checkCharacter(r, sh, []).map((f) => f.rule);

  it("a sound sheet has no such finding", () => {
    expect(rules(sheet).filter((x) => /Skill bonus|Saving throw|Expertise/.test(x))).toEqual([]);
    // Strength and Constitution saves are the Fighter's: modifier plus 3.
    expect(sheet.abilities.find((a) => a.id === "strength")!.save).toBe(6);
    expect(sheet.abilities.find((a) => a.id === "wisdom")!.save).toBe(-1);
  });

  // The audit's R13, the last of it (2026-11-29): the scores were taken from the sheet, only their limits were judged.
  it("an ability score or a modifier that does not add up is named, and a sound sheet has neither finding", () => {
    expect(rules(sheet).filter((x) => /does not add up|does not follow/.test(x))).toEqual([]);
    const off = sheet.abilities.map((a) => (a.id === "strength" ? { ...a, score: a.score + 1 } : a));
    expect(rules({ ...sheet, abilities: off })).toContain("Ability score does not add up");
    const mod = sheet.abilities.map((a) => (a.id === "wisdom" ? { ...a, mod: a.mod + 1 } : a));
    expect(rules({ ...sheet, abilities: mod })).toContain("Ability modifier does not follow its score");
  });

  it("a skill or a save that is off by one is named", () => {
    const skills = sheet.skills.map((k) => (k.name === "athletics" ? { ...k, bonus: k.bonus + 1 } : k));
    expect(rules({ ...sheet, skills })).toContain("Skill bonus");
    const abilities = sheet.abilities.map((a) => (a.id === "wisdom" ? { ...a, save: a.save + 3 } : a));
    expect(rules({ ...sheet, abilities })).toContain("Saving throw bonus");
  });
});

// Play-test, 2026-12-04: a guided Cleric that had not picked its cantrips yet was told "1 to fix: Cantrips known: 0,
// the class table gives 3", in red, beside the board's own "Cantrip (Cleric): 3 to choose". A pick still open is an
// open choice; the check is for a count that is wrong (as it already was for spells known).
const REF = process.env.SOULFORGE_RULES ? join(process.env.SOULFORGE_RULES, "rules-ref.json") : "";
describe.skipIf(!REF || !existsSync(REF))("cantrips not picked yet are a choice, not a broken rule", () => {
  const ref: RefClass[] = REF && existsSync(REF) ? JSON.parse(readFileSync(REF, "utf8")) : [];
  const found = (ch: Character) => {
    const r = resolve(ch, reg);
    return checkCharacter(r, buildSheet(r), ref)
      .filter((f) => f.rule === "Cantrips known")
      .map((f) => f.detail);
  };
  for (const year of ["2014", "2024"])
    it(`a ${year} Cleric with none, some and all of its cantrips; one too few by the content is still found`, () => {
      const cleric = cls("Cleric", year);
      const ch: Character = { ...newCharacter(), classes: [{ classId: cleric.id, level: 1 }] };
      expect(found(ch)).toEqual([]);
      const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Spell" && /cantrip/i.test(s.rule.name))!;
      const ids = slot.options.filter((o) => !slot.blocked.has(o.id)).map((o) => o.id);
      expect(found({ ...ch, selections: { [slot.key]: ids.slice(0, 1) } })).toEqual([]);
      expect(found({ ...ch, selections: { [slot.key]: ids.slice(0, slot.rule.number) } })).toEqual([]);
      // The count itself wrong (content that gives one cantrip fewer than the class table): found, picked or not.
      const rule = slot.rule as { number: number };
      rule.number -= 1;
      try {
        expect(found(ch)).toHaveLength(1);
      } finally {
        rule.number += 1;
      }
    });
});

// Play-test, 2026-12-07: a Wizard levelled to 4 read "1 to fix: Wizard 4 should have one subclass, has 0" in red,
// beside "Arcane Tradition: 1 to choose". The same as the cantrips above: a pick still open is an open choice.
describe.skipIf(!REF || !existsSync(REF))("a subclass not picked yet is a choice, not a broken rule", () => {
  const ref: RefClass[] = REF && existsSync(REF) ? JSON.parse(readFileSync(REF, "utf8")) : [];
  const found = (ch: Character) => {
    const r = resolve(ch, reg);
    return checkCharacter(r, buildSheet(r), ref)
      .filter((f) => f.rule === "Subclass")
      .map((f) => f.detail);
  };
  for (const year of ["2014", "2024"])
    it(`every ${year} class at level 4 with its subclass open or picked`, () => {
      for (const c of reg.ofType("Class").filter((x) => x.source.includes(year))) {
        const ch: Character = { ...newCharacter(), classes: [{ classId: c.id, level: 4 }] };
        expect(found(ch), c.name).toEqual([]);
      }
      // Picked, it is as sound as before.
      const wizard = cls("Wizard", year);
      const ch: Character = { ...newCharacter(), classes: [{ classId: wizard.id, level: 4 }] };
      const slot = resolve(ch, reg).slots.find((x) => x.rule.type === "Archetype")!;
      expect(found({ ...ch, selections: { [slot.key]: [slot.options[0].id] } })).toEqual([]);
    });
});

// Play-test, 2026-12-04: a free-rules Dwarf Cleric had 10 hit points; Dwarven Toughness makes it 11. The trait's text
// said so and no rule did, and the rules check adds up only the rules it finds. Every feature whose text raises the
// hit point maximum for good has a rule for it, on the free rules and on everything else.
describe("a feature that raises the hit point maximum has a rule that does", () => {
  const FEATURE = /^(Racial Trait|Feat|Feat Feature|Class Feature|Archetype Feature|Background Feature|Optional Feature)$/;
  const lacking = (r: ReturnType<typeof loadContentSet>) =>
    r
      .all()
      .filter((e) => FEATURE.test(e.type))
      .filter((e) => /\bhit point maximum (?:also )?increases\b/i.test(e.description.replace(/<[^>]+>/g, " ")))
      .filter(
        (e) =>
          !/\b(?:until|while you|for (?:1|one|\d+) (?:minute|hour)|temporary|when you (?:cast|use|finish|activate))\b/i.test(e.description),
      )
      .filter((e) => !e.rules.some((x) => x.kind === "stat" && /^hp(?::|$)/i.test(x.name)))
      .map((e) => `${e.name} (${e.type}, ${e.source})`);
  it("on the free rules, and a Dwarf has the hit points", () => {
    expect(lacking(reg)).toEqual([]);
    for (const year of ["2014", "2024"]) {
      const dwarf = reg.ofType("Race").find((x) => x.name === "Dwarf" && x.source.includes(year))!;
      let ch: Character = { ...newCharacter(), race: dwarf.id, classes: [{ classId: cls("Cleric", year).id, level: 3 }] };
      // The 2014 trait is the Hill Dwarf's.
      const sub = resolve(ch, reg).slots.find((x) => x.options.some((o) => o.name === "Hill Dwarf"));
      if (sub) ch = { ...ch, selections: { [sub.key]: [sub.options.find((o) => o.name === "Hill Dwarf")!.id] } };
      const plain: Character = { ...ch, race: undefined };
      const hp = (c: Character) => buildSheet(resolve(c, reg)).hp;
      // One for each level on top of the same character without a species (2014: the Dwarf's Constitution apart).
      const con = (c: Character) =>
        Math.floor((buildSheet(resolve(c, reg)).abilities.find((a) => a.id === "constitution")!.score - 10) / 2);
      expect(hp(ch) - hp(plain) - 3 * (con(ch) - con(plain)), `${year} Dwarf`).toBe(3);
    }
  });
  it.skipIf(!process.env.SOULFORGE_RULES)(
    "on all the content",
    () => {
      expect(lacking(loadContentSet(process.env.SOULFORGE_RULES!, "5etools"))).toEqual([]);
    },
    600000,
  );
});

// Play-test, 2026-12-04: a 2024 Cleric was offered the 2014 Cleric as a class to multiclass into. A level in a class
// the character has is a level of that class, whatever book the other copy is from.
describe("the same class from another book is no second class", () => {
  it("is locked in the list and named by the rules check", async () => {
    const { multiclassLock } = await import("./multiclassLock");
    const base: Character = { ...newCharacter(), classes: [{ classId: cls("Cleric", "2024").id, level: 3 }] };
    for (const a of Object.keys(base.abilityBase) as (keyof Character["abilityBase"])[]) base.abilityBase[a] = 14;
    const r = resolve(base, reg);
    expect(multiclassLock(r, cls("Cleric", "2014"))).toMatch(/already.*Cleric/);
    expect(multiclassLock(r, cls("Fighter", "2014"))).toBeUndefined();
    // The class itself is no twin of itself (the lock is also asked with the class already added).
    expect(multiclassLock(r, cls("Cleric", "2024"))).toBeUndefined();
    const both: Character = { ...base, classes: [...base.classes, { classId: cls("Cleric", "2014").id, level: 1 }] };
    const rb = resolve(both, reg);
    expect(checkCharacter(rb, buildSheet(rb), []).map((f) => f.rule)).toContain("The same class twice");
    expect(checkCharacter(r, buildSheet(r), []).map((f) => f.rule)).not.toContain("The same class twice");
  });
});

// Play-test, 2026-12-04: the printed sheet of a Life Domain Cleric read "Aid , Bless , Cure Wound s, Lesser
// Restoration". The free rules' tables are read from the SRD's PDF, where a spell's name in italics is a piece of
// text of its own; the pieces of a cell were joined with a space each, before the comma and inside a word too.
describe("the free rules' text", () => {
  it("has no space before a comma and no plural cut off its word", () => {
    const odd = reg
      .all()
      .flatMap((e) => [...e.description.matchAll(/[A-Za-z]{2,} [,;]|\b[A-Za-z]{3,} s(?=[,.;<)])/g)].map((m) => `${e.name}: ${m[0]}`));
    expect([...new Set(odd)]).toEqual([]);
  });
});

// Play-test, 2026-12-04: a 2014 Wizard on the free rules reached level 4 and its "Ability Score Improvement or feat"
// offered one feat it could not take and no score increase. The improvement is an entry of the app's own that both
// bundles carry under one ID; the copy read last bore the 2024 label and a 2014 choice left it out.
describe("a class's score increase on the free rules", () => {
  it("what both bundles carry under one ID belongs to neither edition", () => {
    const ids = (f: string) =>
      new Set((JSON.parse(readFileSync(join("public", "srd", f), "utf8")).elements as { id: string }[]).map((e) => e.id));
    const old = ids("srd-5.1.json");
    const shared = [...ids("srd-5.2.json")].filter((id) => old.has(id));
    expect(shared.length).toBeGreaterThan(100);
    expect(shared.filter((id) => editionOfElement(reg.get(id)!) !== "none")).toEqual([]);
  });
  for (const year of ["2014", "2024"])
    it(`every ${year} class can take one at its first improvement`, () => {
      const without: string[] = [];
      for (const c of reg.ofType("Class").filter((x) => x.source.includes(year))) {
        const r = resolve({ ...newCharacter(), classes: [{ classId: c.id, level: 4 }] }, reg);
        const slot = r.slots.find((s) => /Ability Score Improvement/i.test(s.rule.name) && s.rule.type === "Feat");
        const open = slot?.options.filter((o) => !slot.blocked.has(o.id) && o.name === "Ability Score Improvement") ?? [];
        if (!open.length) without.push(c.name);
      }
      expect(without).toEqual([]);
    });
});
