import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { buildSheet } from "../aurora/sheet";
import { lineSlots } from "./lineSlots";

const reg = loadContentSet("", "srd");

describe("the slots a feat's spell is cast with", () => {
  const cleric = reg.ofType("Class").find((x) => x.name === "Cleric" && x.source.includes("2024"))!;
  const feat = (year: string) => reg.ofType("Feat").find((x) => /^Magic Initiate/.test(x.name) && x.source.includes(year));
  const sheet = buildSheet(resolve({ ...newCharacter(), classes: [{ classId: cleric.id, level: 3 }] } as Character, reg));
  const own = sheet.casting[0];
  const featLine = { ...own, name: "Magic Initiate (Cleric)", slots: [] };

  it("a line with slots uses its own", () => {
    expect(lineSlots(own, sheet, undefined)).toBe(own.slots);
  });
  it("the 2024 Magic Initiate uses the character's slots, as its text says", () => {
    const text = feat("2024")!.description;
    expect(lineSlots(featLine, sheet, text).map((s) => [s.level, s.total])).toEqual([
      [1, 4],
      [2, 2],
    ]);
  });
  it("a giver that does not say so has none", () => {
    expect(lineSlots(featLine, sheet, "<p>You learn one 1st-level spell. Once you cast it, you must finish a long rest.</p>")).toEqual([]);
    expect(lineSlots(featLine, sheet, undefined)).toEqual([]);
  });
  it("every free-rules feat that gives a spell and names the slots is read", () => {
    const named = reg
      .ofType("Feat")
      .filter((f) => /spell slots/i.test(f.description) && f.rules.some((x) => x.kind === "select" && x.type === "Spell"))
      .filter((f) => !lineSlots(featLine, sheet, f.description).length)
      .map((f) => f.name);
    expect(named).toEqual([]);
  });
});
