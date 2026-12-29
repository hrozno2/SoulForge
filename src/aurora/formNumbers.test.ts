/**
 * A creature's own skills and saving throws, and what a character keeps in its form (review 2026-12-28): 5e.tools'
 * creatures had neither, and Wild Shape dropped what the druid's features add where the druid is not proficient.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import { formStats, statBlockBonuses, type FormKind } from "./forms";
import type { ARegistry } from "./registry";

const form = (
  reg: ARegistry,
  beast: string,
  kind: FormKind,
  classes: [string, number][],
  abilities: Partial<Character["abilityBase"]> = {},
  items: string[] = [],
  extras: string[] = [],
) => {
  const ch: Character = {
    ...newCharacter(),
    abilityMethod: "manual",
    abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...abilities },
    classes: classes.map(([classId, level]) => ({ classId, level })),
    extras,
    inventory: items.map((id, i) => ({ uid: `u${i}`, id, qty: 1, equipped: true, attuned: true }) as InvItem),
  };
  const f = formStats(resolve(ch, reg), reg.get(beast)!, kind);
  return { ...f, skill: (n: string) => f.skills.find((s) => s.name === n)!.bonus };
};
const DRUID = (rules: "PHB" | "XPHB", level: number): [string, number] => [`ID_5ET_CLASS_${rules}_DRUID`, level];

describe("a stat block's list of bonuses", () => {
  it("is read with the owner's Proficiency Bonus", () => {
    expect([...statBlockBonuses("Perception +3, Sleight of Hand +4", 2)]).toEqual([
      ["perception", 3],
      ["sleight of hand", 4],
    ]);
    // 5e.tools' "+1 + PB" (Drake Companion) and "+0 plus PB × 2" (Steel Defender), Aurora's "Dex +1 plus PB".
    expect([...statBlockBonuses("Dex +1 + PB, Con −1 plus PB, Perception +0 plus PB × 2", 3)]).toEqual([
      ["dex", 4],
      ["con", 2],
      ["perception", 6],
    ]);
    expect(statBlockBonuses(undefined, 2).size).toBe(0);
  });
});

describe("forms on the free rules", () => {
  const reg = loadContentSet("", "srd");
  it("a 2014 wolf keeps its Stealth, and a druid gains its proficiencies", () => {
    const wild = form(reg, "ID_5ET_CREATURE_MM_WOLF", "wild shape", [DRUID("PHB", 4)], { wisdom: 16 });
    expect(wild.skill("stealth")).toBe(4);
    // PHB 2014 p.67: the druid gains the wolf's proficiency in Perception: Wisdom 16 and the druid's +2.
    expect(wild.skill("perception")).toBe(5);
    expect(wild.skill("insight")).toBe(3);
    const poly = form(reg, "ID_5ET_CREATURE_MM_WOLF", "polymorph", [DRUID("PHB", 4)], { wisdom: 16 });
    expect([poly.skill("stealth"), poly.skill("perception"), poly.saves.wisdom]).toEqual([4, 3, 1]);
  });
  it("a 2024 Giant Goat keeps its Strength save, and a high-level druid's proficiency is better", () => {
    const goat = (level: number, kind: FormKind = "wild shape") =>
      form(reg, "ID_5ET_CREATURE_XMM_GIANT_GOAT", kind, [DRUID("XPHB", level)], { wisdom: 16 });
    expect(goat(4).saves.strength).toBe(5);
    expect(goat(9).saves.strength).toBe(3 + 4);
    expect(goat(4, "polymorph").saves.strength).toBe(5);
    expect(goat(9, "polymorph").skill("perception")).toBe(3);
  });
  it("Jack of All Trades counts in a form, and gives way to a proficiency the form brings", () => {
    const bard = (phb: "PHB" | "XPHB", mm: string) =>
      form(reg, `ID_5ET_CREATURE_${mm}_WOLF`, "wild shape", [[`ID_5ET_CLASS_${phb}_BARD`, 2], DRUID(phb, 4)], { wisdom: 18 });
    for (const x of [bard("PHB", "MM"), bard("XPHB", "XMM")]) {
      expect(x.skill("insight")).toBe(4 + 1);
      expect(x.skill("perception")).toBe(4 + 3);
      expect(x.skill("acrobatics")).toBe(2 + 1);
    }
  });
  it("the paladin's aura counts on every save in a form, and nothing of the character under Polymorph", () => {
    const paladin = (kind: FormKind, items: string[] = []) =>
      form(reg, "ID_5ET_CREATURE_MM_WOLF", kind, [["ID_5ET_CLASS_PHB_PALADIN", 6], DRUID("PHB", 2)], { wisdom: 13, charisma: 16 }, items);
    // Strength 12, Dexterity 15, Constitution 12 are the wolf's; Wisdom and Charisma are proficient (+3).
    expect(Object.values(paladin("wild shape").saves)).toEqual([1 + 3, 2 + 3, 1 + 3, 0 + 3, 1 + 3 + 3, 3 + 3 + 3]);
    expect(Object.values(paladin("polymorph").saves)).toEqual([1, 2, 1, -4, 1, -2]);
    // A ring counts as worn on all of them, and on the armor class; the note says so.
    const ring = paladin("wild shape", ["ID_5ET_ITEM_DMG_RING_OF_PROTECTION"]);
    expect(Object.values(ring.saves)).toEqual(Object.values(paladin("wild shape").saves).map((x) => x + 1));
    expect(ring.ac).toBe(paladin("wild shape").ac + 1);
    expect(ring.notes.join(" ")).toMatch(/Ring of Protection counted as worn/);
    expect(paladin("wild shape").notes.join(" ")).not.toMatch(/counted as worn/);
    expect(paladin("polymorph", ["ID_5ET_ITEM_DMG_RING_OF_PROTECTION"]).ac).toBe(paladin("polymorph").ac);
    // What adds to a skill alone is named as well.
    const gloves = paladin("wild shape", ["ID_5ET_ITEM_XDMG_GLOVES_OF_THIEVERY"]);
    expect(gloves.skill("sleight of hand")).toBe(paladin("wild shape").skill("sleight of hand") + 5);
    expect(gloves.notes.join(" ")).toMatch(/Gloves of Thievery counted as worn/);
    // Armor is not worn by a wolf: the stat block's armor class.
    expect(paladin("wild shape", ["ID_5ET_ITEM_PHB_LEATHER_ARMOR", "ID_5ET_ITEM_PHB_SHIELD"]).ac).toBe(paladin("wild shape").ac);
  });
});

const root = process.env.SOULFORGE_RULES ?? "";
describe.skipIf(!root)("companions on the full 5e.tools content", { timeout: 200_000 }, () => {
  const reg = root ? loadContentSet(root.startsWith("/") ? root : `${homedir()}/.soulforge-test`, "5etools") : (undefined as never);
  it("a companion's proficiencies grow with its owner", () => {
    const steel = (level: number) => form(reg, "ID_5ET_CREATURE_TCE_STEEL_DEFENDER", "companion", [["ID_5ET_CLASS_TCE_ARTIFICER", level]]);
    expect([steel(3).saves.dexterity, steel(3).saves.constitution]).toEqual([1 + 2, 2 + 2]);
    expect([steel(9).saves.dexterity, steel(9).skill("athletics"), steel(9).skill("perception")]).toEqual([1 + 4, 2 + 4, 4 * 2]);
    expect(steel(9).saves.intelligence).toBe(-3);
    const drake = form(reg, "ID_5ET_CREATURE_FTD_DRAKE_COMPANION", "companion", [["ID_5ET_CLASS_PHB_RANGER", 5]]);
    expect([drake.saves.dexterity, drake.saves.wisdom]).toEqual([1 + 3, 2 + 3]);
  });
});
