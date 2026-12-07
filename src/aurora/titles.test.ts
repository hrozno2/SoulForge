import { describe, expect, it } from "vitest";
import { ownerTitle } from "./titles";

// Play-test, 2026-12-04 and 2026-12-07: a High Elf's choices read "High spell" and "High language", its sheet
// "Spellcasting: High".
describe("the name a subrace's choice is shown under", () => {
  const high = { name: "High Elf", type: "Sub Race" };
  it("reads the subrace's full name", () => {
    expect(ownerTitle("High spell", high)).toBe("High Elf spell");
    expect(ownerTitle("High language", high)).toBe("High Elf language");
    expect(ownerTitle("High", high)).toBe("High Elf");
    expect(ownerTitle("High: customized increase (+1)", high)).toBe("High Elf: customized increase (+1)");
    expect(ownerTitle("Lightfoot: customized increase (+1)", { name: "Lightfoot Halfling", type: "Sub Race" })).toBe(
      "Lightfoot Halfling: customized increase (+1)",
    );
  });
  it("leaves every other name as it is", () => {
    expect(ownerTitle("High Elf spell", high)).toBe("High Elf spell");
    expect(ownerTitle("Highlander skill", high)).toBe("Highlander skill");
    expect(ownerTitle("Subrace", high)).toBe("Subrace");
    expect(ownerTitle("Cleric cantrip", { name: "Cleric", type: "Class" })).toBe("Cleric cantrip");
    expect(ownerTitle("Magic Initiate spell", { name: "Magic Initiate (Cleric)", type: "Feat" })).toBe("Magic Initiate spell");
    expect(ownerTitle("x", undefined)).toBe("x");
  });
});

// The rules check's lines are read by the player too: "High spell: 0 of 1" (2026-12-07).
describe("the rules check names a subrace's choice in full", () => {
  it("an open High Elf choice", async () => {
    const { loadContentSet } = await import("../engine/testContent");
    const { newCharacter } = await import("./character");
    const { resolve } = await import("./engine");
    const { buildSheet } = await import("./sheet");
    const { checkCharacter } = await import("./rulesCheck");
    const reg = loadContentSet("", "srd");
    const elf = reg.ofType("Race").find((x) => x.name === "Elf" && x.source.includes("2014"))!;
    let ch = { ...newCharacter(), race: elf.id };
    const sub = resolve(ch, reg).slots.find((c) => c.rule.type === "Sub Race")!;
    ch = { ...ch, selections: { ...ch.selections, [sub.key]: [sub.options.find((o) => o.name === "High Elf")!.id] } };
    const r = resolve(ch, reg);
    const details = checkCharacter(r, buildSheet(r), []).map((f) => f.detail);
    expect(details.some((d) => /^High Elf \w+: 0 of 1/.test(d))).toBe(true);
    expect(details.filter((d) => /^High (?!Elf)/.test(d))).toEqual([]);
  });
});
