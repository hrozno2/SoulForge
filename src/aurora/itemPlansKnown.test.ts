/**
 * What the Artificer only knows how to make gives nothing: neither an infusion, nor the item a Replicate Magic Item
 * was learned for, nor a 2025 Magic Item Plan is worn or held for being known (last fix round, December 2026: a known
 * Barrier Tattoo set the armor class, Winged Boots gave wings, a Ring of the Ram an attack). The item in the inventory
 * does what it says. Runs with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

describe.skipIf(!process.env.SOULFORGE_RULES)("plans and infusions that are only known", () => {
  const reg = process.env.SOULFORGE_RULES ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : undefined!;
  const artificer = (book: string, extras: string[]): Character => ({
    ...newCharacter(),
    abilityMethod: "manual",
    abilityBase: { strength: 10, dexterity: 12, constitution: 12, intelligence: 16, wisdom: 14, charisma: 13 },
    classes: [{ classId: `ID_5ET_CLASS_${book}_ARTIFICER`, level: 14 }],
    extras,
  });
  /** The sheet and the check's words, without the line that names the option itself. */
  const seen = (book: string, id?: string) => {
    const r = resolve(artificer(book, id ? [id] : []), reg);
    const { features, ...sheet } = buildSheet(r);
    return JSON.stringify({ ...sheet, features: features.filter((f) => f.id !== id).map((f) => [f.name, f.usage]) });
  };
  const options = [...(reg?.all() ?? [])].filter(
    (e) => e.id.startsWith("ID_5ET_PLAN_") || (e.type === "Optional Feature" && e.supports.includes("opt-AI")),
  );

  it.each(["TCE", "EFA"])("no option changes the sheet of the %s artificer", (book) => {
    expect(options.length).toBeGreaterThan(600);
    const plain = seen(book);
    expect(options.filter((o) => seen(book, o.id) !== plain).map((o) => o.id)).toEqual([]);
  });
  it("the options carry no rules, attacks or uses of the item", () => {
    const own = options.filter((e) => e.id.startsWith("ID_5ET_PLAN_"));
    expect(own.filter((e) => e.rules.length || e.attacks?.length || e.sheet?.usage).map((e) => e.id)).toEqual([]);
  });
  it("a character that picked a skill for a plan before still opens, with the pick kept", () => {
    const ch = artificer(
      "TCE",
      options.slice(0, 3).map((o) => o.id),
    );
    ch.selections = { ...ch.selections, "ID_5ET_PLAN_GONE:0": ["ID_5ET_SKILL_ARCANA"] } as Character["selections"];
    const r = resolve(ch, reg);
    expect(() => checkCharacter(r, buildSheet(r), [])).not.toThrow();
    expect(r.character.selections).toMatchObject({ "ID_5ET_PLAN_GONE:0": ["ID_5ET_SKILL_ARCANA"] });
  });
});
