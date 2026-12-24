/**
 * What a class may prepare, and the rules check's word on what is prepared (audit 2026-12, findings 25, 39 and 42).
 * A class that prepares from its whole list was offered every edition's list: the 2014 Druid could prepare Revivify
 * (only the 2024 list has it for a Druid), the 2014 Paladin the 2024 Divine Smite spell. And a spell ticked as
 * prepared made itself legal: too many, off the list, outside the spellbook and above the castable level all passed.
 * On the bundled free rules (SRD 5.1 is the 2014 rules, SRD 5.2 the 2024 ones), so CI covers it.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isModern } from "./edition";
import { buildSheet, preparePool, strayPrepared } from "./sheet";
import { checkCharacter } from "./rulesCheck";
import { loadContentSet } from "../engine/testContent";
import type { ARegistry } from "./registry";

const PREPARED = /^(More spells prepared than the class allows|Prepared spell |Spell above the level the class can cast)/;

function harness(reg: ARegistry) {
  const cls = (name: string, modern: boolean) => reg.ofType("Class").find((c) => c.name === name && isModern(c) === modern)!;
  const make = (name: string, modern: boolean, level: number, prepared: string[] = []): Character => ({
    ...newCharacter(),
    classes: [{ classId: cls(name, modern).id, level }],
    abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 14, wisdom: 14, charisma: 14 },
    prepared: { [name]: prepared },
  });
  const view = (ch: Character) => {
    const r = resolve(ch, reg);
    const sheet = buildSheet(r);
    const line = sheet.casting[0];
    return {
      r,
      line,
      pool: preparePool(r, line),
      findings: checkCharacter(r, sheet, [])
        .filter((f) => PREPARED.test(f.rule))
        .map((f) => `${f.rule}: ${f.detail}`),
    };
  };
  const spell = (name: string, modern: boolean) => reg.ofType("Spell").find((e) => e.name === name && isModern(e) === modern)!;
  const listed = (list: string, modern: boolean, level: number) =>
    reg.ofType("Spell").filter((e) => isModern(e) === modern && e.supports.includes(list) && e.setters.level?.value === String(level));
  return { make, view, spell, listed };
}

describe("what a class prepares from", () => {
  const { make, view, spell, listed } = harness(loadContentSet("", "srd"));

  it("a 2014 class is offered no spell of the 2024 rules", () => {
    for (const [name, level] of [
      ["Druid", 9],
      ["Cleric", 17],
      ["Paladin", 17],
    ] as const) {
      const { pool } = view(make(name, false, level));
      expect(pool.length, name).toBeGreaterThan(20);
      expect(
        pool.filter((e) => isModern(e)).map((e) => e.name),
        name,
      ).toEqual([]);
    }
    // The 2014 Druid's list has no Revivify; only the 2024 copy names the Druid.
    expect(view(make("Druid", false, 9)).pool.some((e) => e.name === "Revivify")).toBe(false);
    expect(view(make("Druid", true, 9)).pool.some((e) => e.name === "Revivify")).toBe(true);
  });

  it("a 2024 class is offered its own version of each spell", () => {
    const { pool } = view(make("Cleric", true, 5));
    const bless = pool.filter((e) => e.name === "Bless");
    expect(bless.map((e) => isModern(e))).toEqual([true]);
  });

  it("a legal set of prepared spells raises nothing", () => {
    for (const modern of [false, true]) {
      const ids = listed("Cleric", modern, 1)
        .slice(0, 3)
        .map((e) => e.id);
      expect(view(make("Cleric", modern, 1, ids)).findings, modern ? "2024" : "2014").toEqual([]);
    }
  });

  it("more spells than the class may prepare are named", () => {
    for (const modern of [false, true]) {
      const ids = listed("Cleric", modern, 1).map((e) => e.id);
      const v = view(make("Cleric", modern, 1, ids));
      expect(ids.length).toBeGreaterThan(v.line.prepareMax);
      expect(v.findings, modern ? "2024" : "2014").toEqual([
        `More spells prepared than the class allows: Cleric: ${ids.length} prepared, ${v.line.prepareMax} allowed`,
      ]);
    }
  });

  it("a spell off the class's list, of the other rules or above its level is named, and stays on the character", () => {
    const ch = make("Cleric", false, 1, [spell("Magic Missile", false).id, spell("Bless", true).id, spell("Mass Heal", false).id]);
    const v = view(ch);
    expect(v.findings).toEqual([
      "Prepared spell not on the class's list: Cleric: Magic Missile",
      `Prepared spell from the other edition's rules: Cleric: Bless (${spell("Bless", true).source})`,
      "Spell above the level the class can cast: Cleric: Mass Heal (level 9, max 1)",
    ]);
    // Kept, not dropped: on the line as before, out of what may be prepared, and listed for Magic to take off.
    expect(v.line.spells.map((p) => v.r.reg.get(p.id)!.name)).toEqual(["Magic Missile", "Bless", "Mass Heal"]);
    expect(v.pool.some((e) => ["Magic Missile", "Mass Heal"].includes(e.name) || (e.name === "Bless" && isModern(e)))).toBe(false);
    expect(strayPrepared(v.r, v.line).map((e) => e.name)).toEqual(["Magic Missile", "Bless", "Mass Heal"]);
  });

  it("a wizard's prepared spell outside the spellbook is named", () => {
    const base = make("Wizard", false, 1);
    const slot = resolve(base, loadContentSet("", "srd")).slots.find((s) => s.rule.type === "Spell" && /spellbook/i.test(s.rule.name))!;
    const book = slot.options.slice(0, slot.rule.number).map((o) => o.id);
    const outside = slot.options[slot.rule.number];
    const ch = { ...base, selections: { [slot.key]: book }, prepared: { Wizard: [book[0], outside.id] } };
    const v = view(ch);
    expect(v.pool.map((e) => e.id).sort()).toEqual([...book].sort());
    expect(v.findings).toEqual([`Prepared spell not in the spellbook: Wizard: ${outside.name}`]);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("what a class prepares from, on all the 5e.tools content", () => {
  it("no 2014 class that prepares is offered a spell of the 2024 rules, at any level", () => {
    const reg = loadContentSet(`${homedir()}/.soulforge-test`, "5etools");
    const wrong: string[] = [];
    let seen = 0;
    for (const c of reg.ofType("Class")) {
      if (isModern(c) || c.compendiumHidden || !c.spellcasting?.prepare) continue;
      for (const level of [1, 5, 9, 13, 17, 20]) {
        const r = resolve({ ...newCharacter(), classes: [{ classId: c.id, level }] }, reg);
        for (const line of buildSheet(r).casting) {
          if (!line.prepare) continue;
          seen++;
          for (const e of preparePool(r, line)) if (isModern(e)) wrong.push(`${c.name} ${level}: ${e.name} (${e.source})`);
        }
      }
    }
    expect(seen).toBeGreaterThan(10);
    expect(wrong).toEqual([]);
  }, 600000);
});
