/**
 * Files other programs wrote: what they say of the character's gear and of the state of play is read, and what Soul
 * Forge has no place for is named. On the bundled rules; the file shapes are dnd5e's own and Roll20's sheets'.
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { resolve } from "./engine";
import { importForeignCharacter } from "./foreign";
import { buildSheet } from "./sheet";

const reg = loadContentSet("", "srd");
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const actor = (items: Json[], system: Json = {}): Json => ({
  name: "Native",
  type: "character",
  system: { abilities: { str: { value: 14 }, cha: { value: 16 } }, ...system },
  items,
});
const cls = (name: string, levels: number): Json => ({
  _id: `cls${name}`,
  name,
  type: "class",
  system: { levels, source: { rules: "2014" } },
});
const read = (file: Json) => importForeignCharacter(file, reg);

describe("a Foundry actor of its own", () => {
  it("keeps gear in its bag, a used-up item at none, and what the file says of an item no book has", () => {
    const ch = read(
      actor([
        cls("Fighter", 3),
        { _id: "bag", name: "Backpack", type: "container", system: { quantity: 1 } },
        { _id: "t", name: "Torch", type: "loot", system: { quantity: 4, container: "bag" } },
        { _id: "a", name: "Arrows (20)", type: "consumable", system: { quantity: 0 } },
        { _id: "x", name: "Blank", type: "loot", system: {} },
        {
          _id: "l",
          name: "Locket of the Fens",
          type: "loot",
          system: {
            quantity: 1,
            description: { value: "<p>It hums near @UUID[Item.x]{the crypt}.</p>" },
            weight: { value: 0.5, units: "lb" },
            price: { value: 12, denomination: "sp" },
          },
        },
      ]),
    ).character;
    const at = (n: RegExp) => ch.inventory.find((i) => n.test(reg.get(i.id)?.name ?? i.custom?.name ?? ""))!;
    expect(at(/^Torch/)).toMatchObject({ qty: 4, container: at(/^Backpack/).uid });
    expect(at(/^Arrows/).qty).toBe(0);
    expect(at(/^Blank/).qty).toBe(1);
    expect(at(/Locket/).custom).toEqual({ name: "Locket of the Fens", description: "It hums near the crypt.", weight: 0.5, cost: "12 sp" });
  });

  it("0 hit points is a dying character; none written is none", () => {
    const hp = (value: unknown) =>
      read(actor([cls("Fighter", 3)], { attributes: { hp: { value, max: 28 }, death: { failure: 2 } } })).character.play;
    expect(hp(0)).toMatchObject({ hp: 0, deathSaves: { success: 0, fail: 2 } });
    for (const blank of [null, "", undefined]) expect(hp(blank).hp).toBeNull();
    expect(hp(12).hp).toBe(12);
  });

  it("uses spent go to the feature they are of, by either version's way of counting; the rest are named", () => {
    const res = read(
      actor([
        cls("Fighter", 9),
        {
          name: "Second Wind",
          type: "feat",
          system: { type: { value: "class" }, uses: { max: "1", spent: 1, recovery: [{ period: "sr" }] } },
        },
        {
          name: "Indomitable",
          type: "feat",
          system: { type: { value: "class" }, uses: { value: 0, max: "@scale.fighter.indomitable", per: "lr" } },
        },
        { name: "Lucky Find", type: "feat", system: { type: { value: "class" }, uses: { max: "1", spent: 1, recovery: [] } } },
        { name: "Necklace of Fireballs", type: "equipment", system: { quantity: 1, uses: { max: "9", spent: 3, recovery: [] } } },
      ]),
    );
    const sheet = buildSheet(resolve(res.character, reg));
    const spent = Object.fromEntries(
      Object.entries(res.character.play.featureUses).map(([k, n]) => [sheet.features.find((f) => f.id === k)?.name, n]),
    );
    expect(spent).toEqual({ "Second Wind": 1, Indomitable: 1 });
    expect(res.notes.join("\n")).toMatch(/no count for: Necklace of Fireballs \(3\)\./);
  });

  it("the biography's quotation marks, dashes and letters are themselves", () => {
    const bio =
      "<p>&ldquo;Hello&rdquo; &mdash; it&rsquo;s &#8217; &#x2019; &hellip; caf&eacute; &Uuml;ber &amp;lt; &amp; &#39;x&#39; &bogus; &nbsp;R&amp;D</p>";
    const got = read(actor([cls("Fighter", 1)], { details: { biography: { value: bio } } })).character.info.backstory;
    expect(got).toBe("“Hello” — it’s ’ ’ … café Über &lt; & 'x' &bogus; R&D");
  });

  it("names every spell left on the class's list, not the first dozen", () => {
    const names = reg
      .ofType("Spell")
      .filter((e) => e.edition !== "2024" && e.supports.includes("Cleric") && ["1", "2", "3"].includes(String(e.setters.level?.value)))
      .map((e) => e.name);
    expect(names.length).toBeGreaterThan(20);
    const res = read(
      actor([
        cls("Cleric", 5),
        ...names.map((name) => ({ name, type: "spell", system: { preparation: { mode: "prepared", prepared: false } } })),
      ]),
    );
    const note = res.notes.find((n) => /spell list but not prepared/.test(n))!;
    expect(note).not.toMatch(/and more/);
    const count = Number(/^(\d+)/.exec(note)![1]);
    expect(count).toBeGreaterThan(12);
    expect(names.filter((n) => note.includes(n)).length).toBeGreaterThanOrEqual(count);
  });
});

describe("a Roll20 file of its own", () => {
  const sheet = (fields: Record<string, unknown>, rows: [string, Record<string, unknown>][] = []) => ({
    schema_version: 3,
    type: "character",
    character: {
      name: "Native",
      attribs: [
        ...Object.entries(fields).map(([name, current]) => ({ name, current })),
        ...rows.flatMap(([section, f], i) =>
          Object.entries(f).map(([k, current]) => ({ name: `repeating_${section}_-${String(i).padStart(19, "0")}_${k}`, current })),
        ),
      ],
    },
  });

  it("an invocation listed as a feat is found, not reported missing", () => {
    const res = read(
      sheet({ class: "Warlock", level: 5, base_level: 5 }, [
        ["spell-cantrip", { spellname: "Eldritch Blast" }],
        ["traits", { name: "Agonizing Blast", source: "Feat" }],
        ["traits", { name: "Devil's Sight", source: "Feat" }],
      ]),
    );
    expect(res.missing).toEqual([]);
    const r = resolve(res.character, reg);
    const held = r.active.filter((a) => a.el.type === "Optional Feature").map((a) => a.el.name.replace("’", "'"));
    expect(held).toEqual(expect.arrayContaining(["Agonizing Blast", "Devil's Sight"]));
  });

  it("a dying character stays dying, a used-up item stays at none", () => {
    const ch = read(
      sheet({ class: "Fighter", level: 3, base_level: 3, hp: 0 }, [["inventory", { itemname: "Torch", itemcount: 0, equipped: 0 }]]),
    ).character;
    expect(ch.play.hp).toBe(0);
    expect(ch.inventory[0].qty).toBe(0);
    expect(read(sheet({ class: "Fighter", level: 3, hp: "" })).character.play.hp).toBeNull();
  });

  it("a 2024 sheet's store: every class with its subclass, and a note of what is not read", () => {
    const list = ["Fighter", "Rogue", "Cleric", "Bard", "Wizard"];
    const integrants: Json = {};
    list.forEach((name, i) => {
      integrants[`c${i}`] = { id: `c${i}`, type: "Class", name };
      for (const level of [1, 2, 3])
        integrants[`c${i}l${level}`] = { type: "Class Level", classID: `c${i}`, level, ...(name === "Cleric" ? { subClassID: "s" } : {}) };
    });
    integrants.s = { id: "s", type: "Subclass", name: "Life Domain" };
    const res = read(sheet({ store: JSON.stringify({ integrants: { integrants } }) }));
    expect(res.character.classes.map((c) => `${reg.get(c.classId)?.name} ${c.level}`)).toEqual(list.map((n) => `${n} 3`));
    expect(resolve(res.character, reg).active.find((a) => a.el.type === "Archetype")?.el.name).toBe("Life Domain");
    expect(res.notes.join("\n")).toMatch(/2024 sheet: .*temporary hit points.*attunement.*backstory.*not read/);
  });
});
