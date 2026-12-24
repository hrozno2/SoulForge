/**
 * A spell a subclass, feature, feat or species names without a book is the copy of its owner's rules. 5e.tools writes
 * 2014 content's spells bare ("sleep": the 2014 Player's Handbook) and 2024 content's with "|xphb". The converter took
 * the 2024 copy first for every owner whose own book prints no spells, so Xanathar's Gloom Stalker, Tasha's Twilight
 * Domain and Alchemist, the Clockwork Soul and thirty more 2014 subclasses cast 2024 spells on a 2014 class, while
 * the Player's Handbook's own (Life Domain, the Fiend) cast the 2014 ones (audit 2026-12, findings 14 and 26).
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { convertFiveTools } from "./fivetools";
import { isModern } from "./edition";
import { loadContentSet } from "../engine/testContent";
import type { AElement } from "./types";

const spell = (name: string, source: string) => ({
  name,
  source,
  level: 1,
  school: "E",
  time: [{ number: 1, unit: "action" }],
  range: { type: "point", distance: { type: "feet", amount: 90 } },
  components: { v: true },
  duration: [{ type: "instant" }],
  entries: ["Text."],
});
const cls = (source: string) => ({ name: "Priest", source, hd: { number: 1, faces: 8 }, proficiency: ["wis"], classFeatures: [] });
const sub = (name: string, source: string, classSource: string, spells: string[]) => ({
  name,
  shortName: name,
  source,
  className: "Priest",
  classSource,
  // "Night Gift|Priest||Dusk|XGE|3": the 2014 class's feature, which the copy for the 2024 class shares.
  subclassFeatures: name === "Dusk" ? ["Night Gift|Priest||Dusk|XGE|3"] : [],
  additionalSpells: [{ prepared: { "1": spells } }],
});

describe("a spell named without its book", () => {
  const els = convertFiveTools({
    files: {
      "books.json": {
        book: [
          { id: "PHB", name: "Player's Handbook (2014)", published: "2014-08-19" },
          { id: "XGE", name: "Xanathar's Guide to Everything", published: "2017-11-21" },
          { id: "XPHB", name: "Player's Handbook (2024)", published: "2024-09-17" },
          { id: "NEW", name: "A Book of the New Rules", published: "2025-11-11" },
        ],
      },
      "spells/spells.json": {
        spell: [
          spell("Sleep", "XPHB"),
          spell("Sleep", "PHB"),
          spell("Old Ward", "XGE"),
          spell("New Ward", "NEW"),
          spell("Only New", "XPHB"),
        ],
      },
      "class/class-priest.json": {
        class: [cls("PHB"), cls("XPHB")],
        subclass: [
          sub("Dusk", "XGE", "PHB", ["sleep", "old ward", "new ward", "only new", "sleep|xphb"]),
          sub("Dusk", "XGE", "XPHB", ["sleep", "old ward"]),
          sub("Dawn", "NEW", "XPHB", ["sleep", "new ward"]),
          sub("Home", "PHB", "PHB", ["sleep"]),
        ],
        subclassFeature: [
          {
            name: "Night Gift",
            source: "XGE",
            className: "Priest",
            classSource: "PHB",
            subclassShortName: "Dusk",
            subclassSource: "XGE",
            level: 3,
            entries: ["You can cast {@spell sleep} without expending a spell slot, and you learn the {@spell old ward} spell."],
          },
        ],
      },
      "feats.json": {
        feat: [
          { name: "Old Dreamer", source: "XGE", additionalSpells: [{ innate: { _: { daily: { "1": ["sleep"] } } } }], entries: ["Text."] },
          { name: "New Dreamer", source: "NEW", additionalSpells: [{ innate: { _: { daily: { "1": ["sleep"] } } } }], entries: ["Text."] },
        ],
      },
    } as never,
  });
  const granted = (owner: (e: AElement) => boolean) =>
    els
      .find(owner)!
      .rules.filter((r) => r.kind === "grant" && r.type === "Spell")
      .map((r) => (r as { id: string }).id);
  const archetype = (name: string, forClass: string) => (e: AElement) =>
    e.type === "Archetype" && e.name === name && (forClass ? e.id.endsWith(`FOR_${forClass}`) : !/_FOR_/.test(e.id));

  it("is the 2014 spell for a 2014 subclass of a book without spells of its own", () => {
    expect(granted(archetype("Dusk", "PHB"))).toEqual([
      "ID_5ET_SPELL_PHB_SLEEP",
      "ID_5ET_SPELL_XGE_OLD_WARD",
      // Nothing is dropped: a spell only the other rules have is still given, and one named with its book is that one.
      "ID_5ET_SPELL_NEW_NEW_WARD",
      "ID_5ET_SPELL_XPHB_ONLY_NEW",
      "ID_5ET_SPELL_XPHB_SLEEP",
    ]);
    expect(granted(archetype("Home", ""))).toEqual(["ID_5ET_SPELL_PHB_SLEEP"]);
  });
  it("is the 2024 spell for a 2024 subclass, and for a 2014 subclass taken by a 2024 class", () => {
    expect(granted(archetype("Dawn", "XPHB"))).toEqual(["ID_5ET_SPELL_XPHB_SLEEP", "ID_5ET_SPELL_NEW_NEW_WARD"]);
    expect(granted(archetype("Dusk", "XPHB"))).toEqual(["ID_5ET_SPELL_XPHB_SLEEP", "ID_5ET_SPELL_XGE_OLD_WARD"]);
  });
  it("a 2014 subclass's feature, shared by both classes, gives each class its own rules' spell", () => {
    const gift = els.find((e) => e.type === "Archetype Feature" && e.name === "Night Gift")!;
    const priest2024 = els.find((e) => e.type === "Class" && e.name === "Priest" && e.id.includes("XPHB"))!.id;
    expect(
      gift.rules.filter((r) => r.kind === "grant" && r.type === "Spell").map((r) => [(r as { id: string }).id, r.requirements ?? ""]),
    ).toEqual([
      ["ID_5ET_SPELL_PHB_SLEEP", `!${priest2024}`],
      ["ID_5ET_SPELL_XPHB_SLEEP", priest2024],
      // Only the 2014 rules have it: the one copy, for both.
      ["ID_5ET_SPELL_XGE_OLD_WARD", ""],
    ]);
  });
  it("follows a feat's own rules too", () => {
    expect(granted((e) => e.name === "Old Dreamer")).toEqual(["ID_5ET_SPELL_PHB_SLEEP"]);
    expect(granted((e) => e.name === "New Dreamer")).toEqual(["ID_5ET_SPELL_XPHB_SLEEP"]);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("on all the 5e.tools content", () => {
  it("no element gives a spell of the other rules where its own rules have that spell", () => {
    const reg = loadContentSet(`${homedir()}/.soulforge-test`, "5etools");
    const editions = new Map<string, Set<boolean>>();
    for (const s of reg.ofType("Spell"))
      (editions.get(s.name.toLowerCase()) ?? editions.set(s.name.toLowerCase(), new Set()).get(s.name.toLowerCase())!).add(isModern(s));
    // A spell named with its book stays that one: Tasha's Aberrant Mind and Clockwork Soul name Tasha's own spells.
    const NAMED = /^ID_5ET_SPELL_TCE_(MIND_SLIVER|SUMMON_ABERRATION|SUMMON_CONSTRUCT)$/;
    const wrong: string[] = [];
    for (const el of reg.all()) {
      if (el.type === "Spell") continue;
      // A 2014 subclass copied for a class of another book plays under that class's rules.
      const forClass = /_FOR_([A-Z0-9]+)$/.exec(el.id)?.[1];
      const want = forClass ? /^(XPHB|EFA)$/.test(forClass) : isModern(el);
      for (const r of el.rules) {
        if (r.kind !== "grant" || r.type !== "Spell" || NAMED.test(r.id)) continue;
        const sp = reg.get(r.id);
        // A shared feature of a 2014 subclass names a class in its grant: without that 2024 class the 2014 spell,
        // with it the 2024 one.
        const forModernClass = /ID_5ET_CLASS_/.test(r.requirements ?? "") ? !/!\s*ID_5ET_CLASS_/.test(r.requirements ?? "") : undefined;
        const wanted = forModernClass ?? want;
        if (sp && isModern(sp) !== wanted && editions.get(sp.name.toLowerCase())!.has(wanted)) wrong.push(`${el.id} gives ${sp.id}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 600000);
});
