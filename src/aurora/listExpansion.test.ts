/**
 * Spells added to a class's spell list by a species, a background or a feat (review 2026-12, findings 25, 26 and 39).
 * "If you have the Spellcasting or the Pact Magic class feature, the spells on the Mark of Making Spells table are added
 * to the spell list of your spellcasting class" (ERLW; the guilds of GGR, the colleges of SCC, the 2025 dragonmark
 * feats). The converter read such lists for classes and subclasses only, so the choices never offered the spells, no
 * Cleric could prepare them, and the rules check named them as wrong. Also the lists that differ by the genie of a
 * Genie patron, the dunamancy spells of the Explorer's Guide to Wildemount, and an empty spellbook.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { checkCharacter } from "./rulesCheck";
import { convertFiveTools } from "./fivetools";
import { loadContentSet } from "../engine/testContent";
import { ARegistry } from "./registry";
import { resolve } from "./engine";
import { buildSheet, preparePool, strayPrepared } from "./sheet";

const ABILITIES = { strength: 13, dexterity: 13, constitution: 13, intelligence: 16, wisdom: 16, charisma: 16 };
const make = (reg: ARegistry, classes: [string, number][], more: Partial<Character> = {}) => {
  const ch: Character = {
    ...newCharacter(),
    abilityBase: { ...ABILITIES },
    classes: classes.map(([classId, level]) => ({ classId, level })),
    ...more,
  };
  const r = resolve(ch, reg);
  return { ch, r, sheet: buildSheet(r) };
};
/** The same character with the named option taken in the first choice of the type that offers it. */
const take = (reg: ARegistry, ch: Character, type: string, name: RegExp) => {
  const slot = resolve(ch, reg).slots.find((s) => s.rule.type === type && s.options.some((o) => name.test(o.name)));
  if (!slot) throw new Error(`no ${type} choice offers ${name}`);
  return { ...ch, selections: { ...ch.selections, [slot.key]: [slot.options.find((o) => name.test(o.name))!.id] } };
};
const poolOf = (v: ReturnType<typeof make>, line: string) =>
  preparePool(
    v.r,
    v.sheet.casting.find((l) => l.name === line)!,
  ).map((e) => e.name);
const offeredOf = (v: ReturnType<typeof make>, rule: RegExp) =>
  new Set(v.r.slots.filter((s) => s.rule.type === "Spell" && rule.test(s.rule.name)).flatMap((s) => s.options.map((o) => o.name)));

describe("spells a background adds to the class's list, in made-up content", () => {
  const spell = (name: string, level: number, lists: string[]) => ({
    name,
    source: "PHB",
    level,
    school: "E",
    time: [{ number: 1, unit: "action" }],
    range: { type: "point", distance: { type: "feet", amount: 90 } },
    components: { v: true },
    duration: [{ type: "instant" }],
    entries: ["Text."],
    classes: { fromClassList: lists.map((n) => ({ name: n, source: "PHB" })) },
  });
  const cls = (name: string, spellcasting: object) => ({
    name,
    source: "PHB",
    hd: { number: 1, faces: 8 },
    proficiency: ["wis"],
    classFeatures: [],
    ...spellcasting,
  });
  const casts = { spellcastingAbility: "wis", casterProgression: "full", preparedSpells: "<$level$> + <$wis_mod$>" };
  const reg = new ARegistry();
  reg.addElements(
    convertFiveTools({
      files: {
        "books.json": { book: [{ id: "PHB", name: "Player's Handbook (2014)", published: "2014-08-19" }] },
        "spells/spells.json": { spell: [spell("Own Light", 1, ["Priest", "Shaman"]), spell("Guild Fire", 1, ["Sage"])] },
        "class/class-priest.json": { class: [cls("Priest", casts)] },
        "class/class-shaman.json": { class: [cls("Shaman", casts)] },
        "class/class-guard.json": { class: [cls("Guard", {})] },
        "backgrounds.json": {
          background: [
            {
              name: "Guild Agent",
              source: "PHB",
              additionalSpells: [{ expanded: { s1: ["guild fire"] } }],
              entries: ["The spells on the table are added to the spell list of your spellcasting class."],
            },
          ],
        },
      } as never,
    }),
  );
  reg.build();
  const id = (type: string, name: string) => reg.ofType(type).find((e) => e.name === name)!.id;
  it("reaches every casting class, and only with the background", () => {
    const both: [string, number][] = [
      [id("Class", "Priest"), 1],
      [id("Class", "Shaman"), 1],
    ];
    const without = make(reg, both);
    const withIt = make(reg, both, { background: id("Background", "Guild Agent") });
    expect(without.sheet.casting.map((l) => l.name)).toEqual(["Priest", "Shaman"]);
    for (const line of ["Priest", "Shaman"]) {
      expect(poolOf(without, line)).not.toContain("Guild Fire");
      expect(poolOf(withIt, line)).toContain("Guild Fire");
    }
  });
  it("gives a class that does not cast nothing to cast", () => {
    const v = make(reg, [[id("Class", "Guard"), 1]], { background: id("Background", "Guild Agent") });
    expect(v.sheet.casting).toEqual([]);
  });
});

describe("a spellbook with nothing in it, on the bundled free rules", () => {
  const reg = loadContentSet("", "srd");
  it.each(["2014", "2024"])("offers a %s Wizard nothing to prepare, and a ticked spell is named", (year) => {
    const wizard = reg.ofType("Class").find((c) => c.name === "Wizard" && c.source.includes(year))!.id;
    const missile = reg.ofType("Spell").find((e) => e.name === "Magic Missile" && e.source.includes(year))!.id;
    const v = make(reg, [[wizard, 1]], { prepared: { Wizard: [missile] } });
    const line = v.sheet.casting.find((l) => l.name === "Wizard")!;
    expect(preparePool(v.r, line)).toEqual([]);
    expect(strayPrepared(v.r, line).map((e) => e.name)).toEqual(["Magic Missile"]);
    const rules = checkCharacter(v.r, v.sheet, []).map((f) => f.rule);
    expect(rules).toContain("Prepared spell not in the spellbook");
    expect(rules).not.toContain("Too few spells to prepare from");
    // Kept on the character: named, never taken away.
    expect(line.spells.map((p) => p.id)).toContain(missile);
  });
});

const rules = process.env.SOULFORGE_RULES;
describe.skipIf(!rules)("spells added to the class's list, on the local books", () => {
  const reg = rules ? loadContentSet(homedir() + "/.soulforge-test", "5etools") : new ARegistry();
  const PHB = (c: string) => `ID_5ET_CLASS_PHB_${c}`;
  const XPHB = (c: string) => `ID_5ET_CLASS_XPHB_${c}`;
  const spellId = (name: string, modern: boolean) =>
    reg.ofType("Spell").find((e) => e.name === name && e.id.startsWith(`ID_5ET_SPELL_${modern ? "XPHB" : "PHB"}_`))!.id;
  const wrong = (v: ReturnType<typeof make>) => checkCharacter(v.r, v.sheet, []).filter((f) => /^Prepared spell/.test(f.rule));

  it("a guild background: offered to a Sorcerer, prepared by a Cleric, by both of a multiclass", () => {
    const background = "ID_5ET_BG_GGR_BOROS_LEGIONNAIRE";
    const known = (v: ReturnType<typeof make>) => offeredOf(v, /^Spells? known \(Sorcerer\)/i);
    expect(known(make(reg, [[PHB("SORCERER"), 5]])).has("Heroism")).toBe(false);
    const sorcerer = known(make(reg, [[PHB("SORCERER"), 5]], { background }));
    for (const n of ["Guiding Bolt", "Heroism", "Aid", "Scorching Ray"]) expect(sorcerer.has(n), n).toBe(true);
    const prepared = { Cleric: [spellId("Heroism", false), spellId("Scorching Ray", false)] };
    const cleric = make(reg, [[PHB("CLERIC"), 9]], { background, prepared });
    expect(wrong(cleric)).toEqual([]);
    const two = make(
      reg,
      [
        [PHB("CLERIC"), 5],
        [PHB("DRUID"), 5],
      ],
      { background },
    );
    for (const line of ["Cleric", "Druid"]) expect(poolOf(two, line)).toContain("Scorching Ray");
    expect(wrong(make(reg, [[PHB("CLERIC"), 9]], { prepared }))).toHaveLength(2);
  });
  it("a guild's own cantrip is offered to a class that learns cantrips", () => {
    const v = make(reg, [[PHB("CLERIC"), 1]], { background: "ID_5ET_BG_GGR_DIMIR_OPERATIVE" });
    expect(offeredOf(v, /cantrip/i).has("Encode Thoughts")).toBe(true);
  });
  it("a dragonmark of the 2019 book, on the subrace", () => {
    const human = reg.ofType("Race").find((e) => e.name === "Human" && e.id.includes("_PHB_"))!.id;
    const base = make(reg, [[PHB("CLERIC"), 9]], { race: human }).ch;
    const ch = take(reg, base, "Sub Race", /Mark of Making/);
    const prepared = { Cleric: ["Identify", "Conjure Barrage", "Magic Weapon", "Fabricate"].map((n) => spellId(n, false)) };
    const r = resolve({ ...ch, prepared }, reg);
    const v = { ch, r, sheet: buildSheet(r) };
    expect(wrong(v)).toEqual([]);
    expect(poolOf(v, "Cleric")).toContain("Fabricate");
  });
  it("a dragonmark feat of the 2025 book, for Spellcasting and for Pact Magic", () => {
    const extras = ["ID_5ET_FEAT_EFA_MARK_OF_MAKING"];
    for (const c of ["CLERIC", "WARLOCK"]) {
      const name = c[0] + c.slice(1).toLowerCase();
      const v = make(reg, [[XPHB(c), 9]], { extras, prepared: { [name]: [spellId("Conjure Barrage", true)] } });
      expect(wrong(v), c).toEqual([]);
      expect(poolOf(make(reg, [[XPHB(c), 9]]), name), c).not.toContain("Conjure Barrage");
    }
  });
  it("a college background", () => {
    const v = make(reg, [[PHB("CLERIC"), 9]], { background: "ID_5ET_BG_SCC_LOREHOLD_STUDENT" });
    expect(poolOf(v, "Cleric")).toContain("Comprehend Languages");
  });
  it("a subclass that casts has the spells on its list; a class that does not cast gains no casting", () => {
    const background = "ID_5ET_BG_GGR_BOROS_LEGIONNAIRE";
    const fighter = take(reg, make(reg, [[PHB("FIGHTER"), 8]], { background }).ch, "Archetype", /^Eldritch Knight/);
    const knight = resolve(fighter, reg);
    const offered = new Set(knight.slots.filter((s) => s.rule.type === "Spell").flatMap((s) => s.options.map((o) => o.name)));
    expect(offered.has("Heroism")).toBe(true);
    expect(make(reg, [[PHB("FIGHTER"), 8]], { background }).sheet.casting).toEqual([]);
  });
  it("a Genie patron's spells are those of its own kind", () => {
    const base = take(reg, make(reg, [[PHB("WARLOCK"), 5]]).ch, "Archetype", /Genie/);
    const own = { Dao: "Spike Growth", Djinni: "Gust of Wind", Efreeti: "Scorching Ray", Marid: "Blur" };
    for (const [kind, spell] of Object.entries(own)) {
      const ch = take(reg, base, "Spell Set", new RegExp(kind));
      const r = resolve(ch, reg);
      const offered = offeredOf({ ch, r, sheet: buildSheet(r) }, /Warlock/);
      expect(offered.has("Detect Evil and Good"), `${kind}: every genie`).toBe(true);
      for (const [other, s] of Object.entries(own)) expect(offered.has(s), `${kind}: ${s}`).toBe(other === kind || s === spell);
    }
  });
  it("the dunamancy spells are offered to a Chronurgy wizard, not to every wizard", () => {
    const base = make(reg, [[PHB("WIZARD"), 5]]);
    const chronurgy = resolve(take(reg, base.ch, "Archetype", /Chronurgy/), reg);
    const book = (r: typeof base.r) =>
      r.slots.filter((s) => s.rule.type === "Spell" && /spellbook/i.test(s.rule.name)).flatMap((s) => s.options.map((o) => o.name));
    expect(book(chronurgy)).toContain("Fortune's Favor");
    expect(book(base.r)).not.toContain("Fortune's Favor");
  });
  it("every species, background and feat with added spells brings them all to the list", () => {
    const givers = reg.all().filter((e) => e.spellcasting?.everyClass);
    expect(givers.length).toBeGreaterThanOrEqual(39);
    for (const g of givers) {
      const tag = g.spellcasting!.extendLists[0];
      expect(reg.ofType("Spell").filter((s) => s.supports.includes(tag)).length, g.id).toBeGreaterThanOrEqual(5);
    }
  });
});
