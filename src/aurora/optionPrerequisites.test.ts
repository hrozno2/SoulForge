/**
 * What an invocation or a discipline asks before it can be taken. Found 2026-12-07 through the move to 5e.tools: a
 * Four Elements Monk 6 was given Breath of Winter (17th level), and nothing said so. On 5e.tools content an option
 * kept only its level as a note: a Warlock 2 could take Lifedrinker (12th level, Pact of the Blade) or Agonizing
 * Blast without Eldritch Blast, and the rules check passed it.
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

const reg = loadContentSet("", "srd");
const warlock = (year: string, level: number): Character => ({
  ...newCharacter(),
  classes: [{ classId: reg.ofType("Class").find((x) => x.name === "Warlock" && x.source.includes(year))!.id, level }],
});
const invocations = (ch: Character) =>
  resolve(ch, reg).slots.filter((s) => s.rule.type === "Optional Feature" && /invocation/i.test(s.rule.name));
const state = (ch: Character, name: string) => {
  const s = invocations(ch)[0];
  const o = s.options.find((x) => x.name === name);
  return !o ? "not offered" : s.blocked.has(o.id) ? "locked" : "open";
};

describe("an option's prerequisites on the free rules", () => {
  it("a level: Lifedrinker and Ascendant Step are locked for a Warlock 2", () => {
    for (const year of ["2014", "2024"]) {
      expect(state(warlock(year, 2), "Lifedrinker"), year).toBe("locked");
      expect(state(warlock(year, 2), "Ascendant Step"), year).toBe("locked");
      expect(state(warlock(year, 2), "Armor of Shadows"), year).toBe("open");
    }
    expect(state(warlock("2014", 9), "Ascendant Step")).toBe("open");
    expect(state(warlock("2024", 5), "Ascendant Step")).toBe("open");
  });
  it("a pact: Lifedrinker stays locked at its level without Pact of the Blade", () => {
    expect(state(warlock("2014", 12), "Lifedrinker")).toBe("locked");
    expect(state(warlock("2024", 9), "Lifedrinker")).toBe("locked");
    // With the pact taken (a 2024 invocation of its own), it opens.
    const ch = warlock("2024", 9);
    const s = invocations(ch)[0];
    const pact = s.options.find((x) => x.name === "Pact of the Blade")!;
    expect(state({ ...ch, selections: { ...ch.selections, [s.key]: [pact.id] } }, "Lifedrinker")).toBe("open");
  });
  it("a spell: 2014 Agonizing Blast asks Eldritch Blast", () => {
    const ch = warlock("2014", 2);
    expect(state(ch, "Agonizing Blast")).toBe("locked");
    const blast = reg.ofType("Spell").find((x) => x.name === "Eldritch Blast" && x.source.includes("2014"))!;
    const cantrips = resolve(ch, reg).slots.find((s) => s.rule.type === "Spell" && s.options.some((o) => o.id === blast.id))!;
    expect(state({ ...ch, selections: { ...ch.selections, [cantrips.key]: [blast.id] } }, "Agonizing Blast")).toBe("open");
  });
  it("a kind of spell: 2024 Agonizing Blast asks a Warlock cantrip that deals damage", () => {
    const ch = warlock("2024", 2);
    expect(state(ch, "Agonizing Blast")).toBe("locked");
    expect(state(ch, "Repelling Blast")).toBe("locked");
    const of = (name: string) => reg.ofType("Spell").find((x) => x.name === name && x.source.includes("2024"))!;
    const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Spell" && s.options.some((o) => o.id === of("Eldritch Blast").id))!;
    const withCantrip = (name: string) => ({ ...ch, selections: { ...ch.selections, [slot.key]: [of(name).id] } });
    // Mage Hand deals no damage. In the free rules every damaging Warlock cantrip rolls an attack (the 2024 Poison
    // Spray too), so Repelling Blast's "via an attack roll" opens with the same three.
    expect(state(withCantrip("Mage Hand"), "Agonizing Blast")).toBe("locked");
    expect(state(withCantrip("Mage Hand"), "Repelling Blast")).toBe("locked");
    expect(state(withCantrip("Eldritch Blast"), "Agonizing Blast")).toBe("open");
    expect(state(withCantrip("Eldritch Blast"), "Repelling Blast")).toBe("open");
    expect(state(withCantrip("Poison Spray"), "Agonizing Blast")).toBe("open");
  });
  it("the rules check names an option taken too early", () => {
    const ch = warlock("2014", 2);
    const s = invocations(ch)[0];
    const life = s.options.find((x) => x.name === "Lifedrinker")!;
    const r = resolve({ ...ch, selections: { ...ch.selections, [s.key]: [life.id] } }, reg);
    expect(
      checkCharacter(r, buildSheet(r), []).some(
        (f) => f.rule === "A choice does not meet its requirements" && /Lifedrinker/.test(f.detail),
      ),
    ).toBe(true);
  });
});
