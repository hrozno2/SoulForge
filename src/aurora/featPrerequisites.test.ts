/**
 * Prerequisites the data states that were left to the text (swept 2026-12-08 over every "prerequisite" key in
 * 5e.tools): a feat of a category (Potent Dragonmark: a Dragonmark feat), no other feat of a category (the Eberron
 * dragonmarks: one mark only), "No other dragonmark" (2019 Aberrant Dragonmark), and a hex or curse (Maddening Hex).
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";

const C = process.env.SOULFORGE_RULES;

describe.skipIf(!C)("prerequisites by category and by kind, on 5e.tools content", () => {
  const reg = C ? loadContentSet(C, "5etools") : undefined!;
  const feat = (name: string, book: string) => reg.ofType("Feat").find((e) => e.name === name && e.source.includes(book))!;
  const id = (name: string, book: string) => feat(name, book).id;
  const EFA = "Forge of the Artificer";

  it("Potent Dragonmark asks a Dragonmark feat", () => {
    const req = feat("Potent Dragonmark", EFA).requirements ?? "";
    expect(req).toContain(id("Mark of Healing", EFA));
    expect(req).toContain(id("Aberrant Dragonmark", EFA));
    expect(req).toContain("[level:4]");
  });
  it("a dragonmark shuts out every other, and not itself", () => {
    const req = feat("Mark of Healing", EFA).requirements ?? "";
    expect(req).toMatch(/^!\(|,!\(|\(!\(/);
    expect(req).toContain(id("Mark of Storm", EFA));
    expect(req).not.toContain(id("Mark of Healing", EFA));
  });
  it("the 2019 Aberrant Dragonmark shuts out the dragonmarked species", () => {
    const req = feat("Aberrant Dragonmark", "Rising from the Last War").requirements ?? "";
    expect(req.startsWith("!")).toBe(true);
    const marked = reg.all().find((e) => /Race/.test(e.type) && /Mark of Healing/.test(e.name))!;
    expect(req).toContain(marked.id);
  });
  it("a damaging Warlock cantrip is what the data tags as one", () => {
    const req = (name: string) =>
      reg.ofType("Optional Feature").find((e) => e.name === name && e.source.includes("2024"))!.requirements ?? "";
    const spell = (name: string, book: string) => reg.ofType("Spell").find((e) => e.name === name && e.source.includes(book))!.id;
    // The text alone missed these two ("damage equal to 1d6", a weapon's damage).
    expect(req("Agonizing Blast")).toContain(spell("Magic Stone", "Xanathar"));
    expect(req("Agonizing Blast")).toContain(spell("True Strike", "2024"));
    expect(req("Agonizing Blast")).not.toContain(spell("Mage Hand", "2024"));
    // Through an attack roll: Booming Blade's is tagged, True Strike's and Toll the Dead's are not.
    expect(req("Repelling Blast")).toContain(spell("Booming Blade", "Tasha"));
    expect(req("Repelling Blast")).not.toContain(spell("Toll the Dead", "2024"));
  });
  it("Maddening Hex asks Hex or a feature that curses", () => {
    const opt = reg.ofType("Optional Feature").find((e) => e.name === "Maddening Hex")!;
    const hex = reg.ofType("Spell").find((e) => e.name === "Hex")!;
    expect(opt.requirements).toContain(hex.id);
    expect(opt.requirements).toContain("[level:warlock:5]");
  });
});
