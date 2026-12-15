/**
 * One spell from two givers with different abilities (full check, 2026-12-08, seed 1394059863): a Forest Gnome Ranger
 * with the Arcane Artist feat has Minor Illusion from the species (Intelligence, DC 9) and from the feat (Charisma,
 * DC 12). The sheets list a spell once, and its row said "DC 9" only; the feat's DC stood nowhere a full Feats box
 * still showed it.
 */
import { describe, expect, it } from "vitest";
import { loadRegistry } from "../aurora/fixture";
import { newCharacter } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { buildSheet } from "../aurora/sheet";
import { buildFillData } from "./data";

const reg = loadRegistry("fixtures/content");

describe("a spell two givers grant, each with its own DC", () => {
  const ch = newCharacter();
  ch.classes = [{ classId: "ID_SF_CLASS_SPELLSINGER", level: 3 }];
  const r = resolve(ch, reg);
  const sh = buildSheet(r);
  const main = sh.casting[0];
  const cantrip = reg.ofType("Spell").find((e) => e.setters.level?.value === "0" && !main.cantripsKnown.some((c) => c.id === e.id))!;
  const line = (name: string, dc: number) => ({
    ...main,
    name,
    dc,
    attack: dc - 8,
    prepare: false,
    prepareMax: 0,
    slots: [],
    cantripsKnown: [],
    spells: [],
    granted: [{ id: cantrip.id, granted: true }],
  });
  const two = { ...sh, casting: [main, line("Lineage", main.dc - 4), line("Feat", main.dc - 1)] } as typeof sh;

  it("the row names both DCs", () => {
    const row = buildFillData(r, two, {}).spells.filter((s) => s.name === cantrip.name);
    expect(row).toHaveLength(1);
    expect(row[0].notes).toContain(`DC ${main.dc - 4} or ${main.dc - 1}`);
  });
  it("one giver alone reads as before", () => {
    const one = { ...sh, casting: [main, line("Feat", main.dc - 1)] } as typeof sh;
    expect(buildFillData(r, one, {}).spells.find((s) => s.name === cantrip.name)!.notes).toContain(`DC ${main.dc - 1}`);
  });
  it("the same DC is not said twice", () => {
    const same = { ...sh, casting: [main, line("Lineage", main.dc - 1), line("Feat", main.dc - 1)] } as typeof sh;
    expect(buildFillData(r, same, {}).spells.find((s) => s.name === cantrip.name)!.notes).not.toMatch(/ or /);
  });
});
