/**
 * What a sheet has too few rows for is not dropped: attacks past the attack rows, worn magic items past the attunement
 * rows, Pact Magic beside spell slots, hit dice of several sizes (audit findings 79, 84, 85, 88 and 89).
 */
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { buildSheet } from "../aurora/sheet";
import { withHitDiceCount, hitDicePools } from "../aurora/rest";
import { loadContentSet } from "../engine/testContent";
import { drawSoulForgeSheet } from "../pdf/sheetSF";
import { fillAlt2 } from "./alt2";
import { autoFill } from "./automap";
import { appendAttackPages } from "./continuation";
import { buildFillData, magicBeyond, type FillData } from "./data";
import { fill2014, fill2024Form, type Sink } from "./forms";
import { LAYOUTS } from "./official";
import { maximal } from "./testdata";

const reg = loadContentSet("", "srd");
const id = (type: string, name: string, source = /./) => reg.ofType(type).find((e) => e.name === name && source.test(e.id))!.id;

const caster = (classes: [string, number][], edition: RegExp, change: (c: Character) => Character = (c) => c): FillData => {
  const c = newCharacter();
  c.name = "Room";
  c.race = id("Race", "Human", edition);
  c.background = id("Background", edition.test("_XPHB_") ? "Sage" : "Acolyte", edition);
  c.classes = classes.map(([name, level]) => ({ classId: id("Class", name, edition), level }));
  c.abilityBase = { strength: 13, dexterity: 13, constitution: 13, intelligence: 13, wisdom: 13, charisma: 13 };
  const r = resolve(change(c), reg);
  return buildFillData(r, buildSheet(r));
};

describe("the figures the sheets are filled with", () => {
  for (const [label, edition] of [
    ["2014", /_PHB_/],
    ["2024", /_XPHB_/],
  ] as const) {
    it(`${label}: Pact Magic beside spell slots has its own line, and the slots row is the Wizard's`, () => {
      const d = caster(
        [
          ["Wizard", 5],
          ["Warlock", 3],
        ],
        edition,
        (c) => ({ ...c, play: { ...c.play, slotsUsed: { "2": 1 }, pactUsed: 2 } }),
      );
      expect(d.casting!.slots.slice(0, 4)).toEqual([4, 3, 2, 0]);
      expect(d.casting!.used.slice(0, 4)).toEqual([0, 1, 0, 0]);
      expect(d.otherCasting[0]).toBe("Pact Magic: 2 slots of level 2, 2 spent");
    });

    it(`${label}: a Warlock alone keeps the Pact Magic slots in the row`, () => {
      const d = caster([["Warlock", 3]], edition, (c) => ({ ...c, play: { ...c.play, pactUsed: 1 } }));
      expect(d.casting!.slots.slice(0, 3)).toEqual([0, 2, 0]);
      expect(d.casting!.used.slice(0, 3)).toEqual([0, 1, 0]);
      expect(d.otherCasting.join()).not.toMatch(/Pact Magic:/);
    });
  }

  it("hit dice left and spent are named by size", () => {
    const spend = (n: number) => (c: Character) => ({
      ...c,
      play: withHitDiceCount(c.play, hitDicePools(buildSheet(resolve(c, reg))), n),
    });
    const two: [string, number][] = [
      ["Fighter", 5],
      ["Wizard", 3],
    ];
    const some = caster(two, /_XPHB_/, (c) => ({ ...c, play: { ...c.play, hitDiceUsed: 3, hitDiceByDie: { "10": 1, "6": 2 } } }));
    expect([some.hdMax, some.hdLeft, some.hdSpentText]).toEqual(["5d10+3d6", "4d10+1d6", "1d10+2d6"]);
    const all = caster(two, /_XPHB_/, spend(8));
    expect([all.hdLeft, all.hdSpentText]).toEqual(["0d10", "5d10+3d6"]);
    const one = caster([["Fighter", 5]], /_XPHB_/, spend(2));
    expect([one.hdMax, one.hdLeft, one.hdSpentText]).toEqual(["5d10", "3d10", "2"]);
  });

  it("the exhaustion level is the one in play", () => {
    expect(caster([["Fighter", 1]], /_XPHB_/, (c) => ({ ...c, play: { ...c.play, exhaustion: 3 } })).exhaustion).toBe("3");
    expect(caster([["Fighter", 1]], /_XPHB_/).exhaustion).toBe("");
  });

  it("attuned items come before the others, and what no row holds is named", () => {
    const magic = reg.ofType("Magic Item").filter((e) => e.setters.type?.value !== "Potion");
    const items = magic.slice(0, 7);
    const d = caster([["Fighter", 1]], /_XPHB_/, (c) => ({
      ...c,
      inventory: items.map((e, i) => ({ uid: `m${i}`, id: e.id, qty: 1, equipped: true, attuned: i === 6 })),
    }));
    expect(d.magicItems).toHaveLength(7);
    expect(d.magicItems[0].attuned).toBe(true);
    expect(magicBeyond(d, 3)).toHaveLength(4);
  });
});

/** Eleven attacks, eight worn magic items, Pact Magic beside spell slots. */
const crowded = (): FillData => {
  const d = maximal();
  return {
    ...d,
    weapons: Array.from({ length: 11 }, (_, i) => ({ name: `Blade${i + 1}x`, bonus: `+${i + 1}`, damage: "1d8+3 slashing", notes: "" })),
    magicItems: Array.from({ length: 8 }, (_, i) => ({ name: `Wonder${i + 1}x`, attuned: i < 3 })),
    otherCasting: ["Pact Magic: 2 slots of level 2, 1 spent"],
    hdMax: "5d10+3d6",
    hdLeft: "4d10+1d6",
    hdSpentText: "1d10+2d6",
  };
};
const BLADES = crowded().weapons.map((w) => w.name);
const WONDERS = crowded().magicItems.map((m) => m.name);

describe("each official layout", () => {
  for (const layout of ["2024", "3p", "classic", "alt", "adventurers", "alt2"] as const)
    it(`${layout}: every attack, magic item, slot and hit die is on it or on the added page`, () => {
      const d = crowded();
      const text = new Map<string, string>();
      const sink: Sink = { text: (w, v) => void text.set(`${w.p}:${w.name}`, v), check: () => {}, image: () => {} };
      const ws = LAYOUTS[layout].widgets;
      const left: FillData["weapons"] = [];
      if (layout === "2024") fill2024Form(ws, d, sink, [], left);
      else if (layout === "3p") fill2014(ws, d, sink);
      else if (layout === "alt2") fillAlt2(ws, d, sink, left);
      else left.push(...autoFill(ws, d, sink).attacksLeft);
      const all = [...text.values(), ...left.map((w) => w.name)].join("\n");
      expect(BLADES.filter((n) => !all.includes(n))).toEqual([]);
      expect(WONDERS.filter((n) => !all.includes(n))).toEqual([]);
      expect(all).toContain("Pact Magic: 2 slots of level 2, 1 spent");
      expect(all).toMatch(/4d10\+1d6|1d10\+2d6/);
    });
});

describe("the added pages and Soul Forge's own sheet", () => {
  it("attacks fill as many pages as they need", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(appendAttackPages(doc, font, [], "A")).toBe(0);
    expect(appendAttackPages(doc, font, crowded().weapons, "A")).toBe(1);
    const many = Array.from({ length: 100 }, (_, i) => ({ name: `B${i}`, bonus: "+1", damage: "1", notes: "" }));
    expect(appendAttackPages(doc, font, many, "A")).toBe(3);
    expect(doc.getPageCount()).toBe(5);
  });

  it("Soul Forge's sheet draws every attack and magic item", async () => {
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const font = (name: string) => pdf.embedFont(readFileSync(`node_modules/dejavu-fonts-ttf/ttf/${name}.ttf`), { subset: true });
    const lines: string[] = [];
    // Every text the sheet draws goes through its last argument.
    const seen = (t: string) => {
      lines.push(t);
      return t;
    };
    await drawSoulForgeSheet(
      pdf,
      { r: await font("DejaVuSansCondensed"), b: await font("DejaVuSansCondensed-Bold") },
      crowded(),
      [612, 792],
      seen,
    );
    const drawn = lines.join("\n");
    expect(BLADES.filter((n) => !drawn.includes(n))).toEqual([]);
    expect(WONDERS.filter((n) => !drawn.includes(n))).toEqual([]);
    expect(drawn).toContain("1d10+2d6");
  });
});
