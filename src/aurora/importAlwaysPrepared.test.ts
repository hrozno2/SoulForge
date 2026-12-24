/**
 * A spell a Foundry file marks always prepared (prepared: 2) is the character's own, from a feature or a feat, not
 * one more spell of the class's list to prepare from. Such a spell was left out where the class's list has it: a
 * 2024 Bard's list has the Wizard's spells from level 10 (Magical Secrets), and an imported Bard 17 lost its always
 * prepared Shield and Find Familiar. A spell the file only lists, unprepared, on the class's list stays the list's.
 */
import { describe, expect, it } from "vitest";
import { resolve } from "./engine";
import { importForeignCharacter } from "./foreign";
import { buildSheet } from "./sheet";
import { loadContentSet } from "../engine/testContent";

describe("a Foundry file's always prepared spells", () => {
  const reg = loadContentSet("", "srd");
  const spell = (name: string, prepared: number, level = 1) => ({
    name,
    type: "spell",
    system: { level, method: "spell", prepared, source: { rules: "2024" } },
  });
  const actor = (level: number) => ({
    name: "Imported Bard",
    type: "character",
    system: {
      abilities: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map((a) => [a, { value: a === "cha" ? 16 : 10 }])),
      attributes: { hp: { max: 8 * level } },
      details: {},
    },
    items: [
      { name: "Bard", type: "class", system: { levels: level, source: { rules: "2024" } } },
      spell("Healing Word", 1),
      spell("Shield", 2),
      spell("Find Familiar", 2),
      spell("Magic Missile", 0),
    ],
  });
  const spells = (level: number) => {
    const res = importForeignCharacter(actor(level), reg);
    const r = resolve(res.character, reg);
    return [...new Set(buildSheet(r).casting.flatMap((l) => [...l.spells, ...l.granted].map((p) => reg.get(p.id)!.name)))].sort();
  };
  it("are kept when the class's list has them (a Bard 10's Magical Secrets)", () => {
    expect(spells(10)).toEqual(["Find Familiar", "Healing Word", "Shield"]);
  });
  it("are kept when it does not (a Bard 9), as before", () => {
    expect(spells(9)).toEqual(["Find Familiar", "Healing Word", "Magic Missile", "Shield"]);
  });
});
