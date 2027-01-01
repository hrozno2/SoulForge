/**
 * An option that makes a magic item of the player's choice (audit 2026-12-24, finding 19): the Artificer's Replicate
 * Magic Item, learned several times with another item each (Tasha's p.22), and the 2025 Artificer's Magic Item Plans.
 * The infusion was one entry with a table as text, so a second one, and which item either made, could not be recorded.
 * And the same for another option that can be taken again with a choice of its own (Lessons of the First Ones).
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { autoFill } from "./autofill";
import { newCharacter, type Character } from "./character";
import { resolve, type Resolved } from "./engine";
import { convertFiveTools } from "./fivetools";
import { ARegistry } from "./registry";
import { buildSheet } from "./sheet";

const row = (tag: string) => [`{@item ${tag}}`, "No"];
const DATA = {
  "books.json": {
    book: [
      { id: "DMG", name: "Dungeon Master's Guide", published: "2014-12-09" },
      { id: "XGE", name: "Xanathar's Guide to Everything", published: "2017-11-21" },
      { id: "TCE", name: "Tasha's Cauldron of Everything", published: "2020-11-17" },
      { id: "XDMG", name: "Dungeon Master's Guide (2024)", published: "2024-11-12" },
      { id: "EFA", name: "Eberron: Forge of the Artificer", published: "2025-12-09" },
    ],
  },
  "items.json": {
    item: [
      { name: "Bag of Holding", source: "DMG", rarity: "uncommon", wondrous: true, entries: ["This bag is larger inside."] },
      { name: "Bag of Holding", source: "XDMG", rarity: "uncommon", wondrous: true, entries: ["The 2024 bag."] },
      { name: "Alchemy Jug", source: "DMG", rarity: "uncommon", wondrous: true, entries: ["A jug."] },
      { name: "Alchemy Jug", source: "XDMG", rarity: "uncommon", wondrous: true, entries: ["A jug."] },
      { name: "Boots of Elvenkind", source: "DMG", rarity: "uncommon", wondrous: true, entries: ["Boots."] },
      { name: "Cloak of Many Fashions", source: "XGE", rarity: "common", wondrous: true, entries: ["A cloak."] },
      { name: "Clockwork Amulet", source: "XDMG", rarity: "common", wondrous: true, entries: ["An amulet."] },
      { name: "Potion of Climbing", source: "DMG", type: "P", rarity: "common", entries: ["A potion."] },
      { name: "Dread Cap", source: "XDMG", rarity: "uncommon", wondrous: true, curse: true, entries: ["Cursed."] },
      { name: "Lucky Hat", source: "XDMG", rarity: "uncommon", wondrous: true, entries: ["A hat."] },
      { name: "Odd Ring", source: "XDMG", type: "RG|XDMG", rarity: "uncommon", entries: ["A ring."] },
    ],
  },
  "optionalfeatures.json": {
    optionalfeature: [
      { name: "Enhanced Defense", source: "TCE", featureType: ["AI"], entries: ["A bonus."] },
      {
        name: "Replicate Magic Item",
        source: "TCE",
        featureType: ["AI"],
        entries: [
          "You can learn this infusion multiple times; each time you do so, choose a magic item that you can make with it, picking from the Replicable Items tables below. Alternatively, you can choose the magic item from among the {@filter common magic items|items|type=!potion;!scroll|rarity=common} in the game, not including potions or scrolls.",
          {
            type: "table",
            caption: "Replicable Items (2nd-Level Artificer)",
            colLabels: ["Magic Item", "Attunement"],
            rows: [row("Alchemy jug"), row("Bag of holding")],
          },
          {
            type: "table",
            caption: "Replicable Items (6th-Level Artificer)",
            colLabels: ["Magic Item", "Attunement"],
            rows: [row("Boots of elvenkind")],
          },
        ],
      },
    ],
  },
  "class/class-artificer.json": {
    class: [
      {
        name: "Artificer",
        source: "TCE",
        hd: { number: 1, faces: 8 },
        optionalfeatureProgression: [{ name: "Infusions", featureType: ["AI"], progression: [0, 4, 4, 4, 4, 6] }],
        classFeatures: [],
      },
      {
        name: "Artificer",
        source: "EFA",
        hd: { number: 1, faces: 8 },
        classTableGroups: [{ colLabels: ["Plans Known"], rows: [["—"], [4], [4], [4], [4], [5], [5], [5], [5], [6]] }],
        classFeatures: ["Replicate Magic Item|Artificer|EFA|2"],
      },
    ],
    classFeature: [
      {
        name: "Replicate Magic Item",
        source: "EFA",
        className: "Artificer",
        classSource: "EFA",
        level: 2,
        entries: [
          "You have learned arcane plans that you use to make magic items.",
          {
            type: "table",
            caption: "Magic Item Plans (Artificer Level 2+)",
            colLabels: ["Magic Item Plan", "Attunement"],
            rows: [
              row("Alchemy Jug|XDMG"),
              row("Bag of Holding|XDMG"),
              [
                "{@filter Common magic item that isn't a Potion, a Scroll, or cursed|items|source=|type=!potion;!scroll|rarity=common|category=|miscellaneous=!cursed}*",
                "Varies",
              ],
            ],
          },
          {
            type: "table",
            caption: "Magic Item Plans (Artificer Level 10+)",
            colLabels: ["Magic Item Plan", "Attunement"],
            rows: [
              [
                "{@filter Uncommon Wondrous Item that isn't cursed|items|source=|type=wondrous item|rarity=uncommon|category=|miscellaneous=!cursed}*",
                "Varies",
              ],
            ],
          },
        ],
      },
    ],
  },
};

const registry = () => {
  const reg = new ARegistry();
  reg.addElements(convertFiveTools({ files: structuredClone(DATA) as never }));
  reg.build();
  return reg;
};
const artificer = (reg: ARegistry, source: string, level: number): Character => ({
  ...newCharacter(),
  classes: [{ classId: reg.ofType("Class").find((c) => c.name === "Artificer" && c.id.includes(source))!.id, level }],
});
const pick = (ch: Character, slot: Resolved["slots"][number], id: string): Character => ({
  ...ch,
  selections: { ...ch.selections, [slot.key]: [...slot.chosen, id] },
});
const open = (slot: Resolved["slots"][number]) =>
  slot.options
    .filter((o) => !slot.blocked.has(o.id))
    .map((o) => o.name)
    .sort();

describe("Replicate Magic Item, Tasha's rules", () => {
  it("is learned more than once, each time with another item of the artificer's level", () => {
    const reg = registry();
    let ch = artificer(reg, "TCE", 2);
    for (let i = 0; i < 2; i++) {
      const r = resolve(ch, reg);
      const s = r.slots.find((x) => x.rule.name === "Infusions")!;
      const free = s.options.filter((o) => o.name === "Replicate Magic Item" && !s.chosen.includes(o.id));
      expect(free).toHaveLength(1); // one copy offered at a time
      ch = pick(ch, s, free[0].id);
    }
    let r = resolve(ch, reg);
    const items = r.slots.filter((x) => x.owner.name === "Replicate Magic Item");
    expect(items).toHaveLength(2);
    // The level-2 table and the common items that are no potion, of the 2014 books only; the level-6 table is closed.
    expect(open(items[0])).toEqual(["Alchemy Jug", "Bag of Holding", "Cloak of Many Fashions"]);
    ch = pick(ch, items[0], items[0].options.find((o) => o.name === "Bag of Holding")!.id);
    r = resolve(ch, reg);
    const second = r.slots.find((x) => x.key === items[1].key)!;
    expect(open(second)).toEqual(["Alchemy Jug", "Cloak of Many Fashions"]);
    ch = pick(ch, second, second.options.find((o) => o.name === "Alchemy Jug")!.id);
    r = resolve(ch, reg);
    const names = buildSheet(r).features.map((f) => f.name);
    expect(names).toEqual(expect.arrayContaining(["Replicate Magic Item (Bag of Holding)", "Replicate Magic Item (Alchemy Jug)"]));
    expect(names.filter((n) => n === "Replicate Magic Item")).toHaveLength(1); // its text once
    // Infusions can be exchanged at a later level, so an early one may make a level-6 item then.
    ch.classes[0].level = 6;
    r = resolve(ch, reg);
    expect(open(r.slots.find((x) => x.key === items[1].key)!)).toContain("Boots of Elvenkind");
  });
});

describe("Replicate Magic Item, the 2025 Artificer", () => {
  it("asks for the plans the class table gives, from the tables of its level", () => {
    const reg = registry();
    const at = (level: number) => resolve(artificer(reg, "EFA", level), reg);
    expect(at(1).slots.filter((s) => s.rule.name === "Magic Item Plans")).toEqual([]);
    let s = at(2).slots.filter((x) => x.rule.name === "Magic Item Plans");
    expect(s.map((x) => x.rule.number)).toEqual([4]);
    // Each name once: a 2024 class takes the 2024 version, and an older item only where there is none.
    expect(open(s[0])).toEqual(["Alchemy Jug", "Bag of Holding", "Cloak of Many Fashions", "Clockwork Amulet"]);
    s = at(10).slots.filter((x) => x.rule.name === "Magic Item Plans");
    expect(s.map((x) => x.rule.number)).toEqual([4, 1, 1]);
    expect(open(s[2])).toEqual(expect.arrayContaining(["Lucky Hat"]));
    expect(open(s[2])).not.toEqual(expect.arrayContaining(["Dread Cap"]));
    expect(open(s[2])).not.toEqual(expect.arrayContaining(["Odd Ring"]));
  });
});

describe("an invocation that can be gained again with a choice of its own", () => {
  it("Lessons of the First Ones is offered again once taken (SRD 5.2.1), each with its own Origin feat", () => {
    const reg = loadContentSet("", "srd-5.2");
    const cls = reg.ofType("Class").find((c) => c.name === "Warlock")!;
    let ch: Character = { ...newCharacter(), classes: [{ classId: cls.id, level: 5 }] };
    for (let i = 0; i < 2; i++) {
      const r = resolve(ch, reg);
      const s = r.slots.find((x) => /invocation/i.test(x.rule.name) && x.chosen.length < x.rule.number)!;
      const o = s.options.find((x) => x.name === "Lessons of the First Ones" && !s.chosen.includes(x.id) && !s.blocked.has(x.id));
      expect(o, `taking ${i + 1}`).toBeTruthy();
      ch = pick(ch, s, o!.id);
    }
    expect(resolve(ch, reg).slots.filter((x) => x.owner.name === "Lessons of the First Ones" && x.rule.type === "Feat")).toHaveLength(2);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("on the full content", () => {
  it("every item the tables name is an option, and an auto-filled Artificer has different items", () => {
    const reg = loadContentSet(homedir() + "/.soulforge-test", "5etools");
    const efa = resolve(autoFill(artificer(reg, "EFA", 18), reg), reg).slots.filter((s) => s.rule.name === "Magic Item Plans");
    expect(efa.reduce((n, s) => n + s.rule.number, 0)).toBe(8);
    const picks = efa.flatMap((s) => s.chosen);
    expect(new Set(picks).size).toBe(8);
    const all = efa[0].options.map((o) => o.name);
    for (const n of ["+1 Weapon", "+1 Wand of the War Mage", "Manifold Tool", "Flame Tongue", "+2 Armor", "Armor of Resistance"])
      expect(all).toContain(n);
    // One of a name, the 2024 version; two older books that share a name (no 2024 version) are both there.
    const modern = efa[0].options.filter((o) => o.edition === "2024").map((o) => o.name);
    expect(modern.filter((n, i) => modern.indexOf(n) !== i)).toEqual([]);
    const tce = reg.ofType("Optional Feature").filter((o) => o.supports.includes("5et plans replicate magic item tce"));
    for (const n of ["Bag of Holding", "Ventilating Lungs", "Arcane Propulsion Arm", "Ring of the Ram", "Moon-Touched Sword"])
      expect(tce.map((o) => o.name)).toContain(n);
    // Every option says what the item does.
    expect(
      reg
        .ofType("Optional Feature")
        .filter((o) => o.id.startsWith("ID_5ET_PLAN_") && !o.description)
        .map((o) => o.id),
    ).toEqual([]);
  });
  it("a plan's text is its item's, the +1 and +2 Shield too, under the ids they always had", () => {
    const reg = loadContentSet(homedir() + "/.soulforge-test", "5etools");
    const plans = reg.ofType("Optional Feature").filter((o) => o.id.startsWith("ID_5ET_PLAN_"));
    expect(plans.filter((o) => /, made with [^.]*\.<\/p>$/.test(o.description)).map((o) => o.id)).toEqual([]);
    for (const n of [1, 2]) {
      const plan = reg.get(`ID_5ET_PLAN_REPLICATE_MAGIC_ITEM_B_XDMG_${n}_SHIELD`)!;
      expect(plan.name).toBe(`+${n} Shield`);
      expect(plan.description).toMatch(new RegExp(`\\+${n} bonus to Armor Class`));
    }
  });
});
