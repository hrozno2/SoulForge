/**
 * The 2024 Bard's Magical Secrets and the College of Lore's Magical Discoveries on converted 5e.tools content (the
 * bundled free rules are that conversion), audit 2026-12, findings 37, 59 and 44.
 * Magical Secrets (PHB 2024, Bard 10; SRD 5.2.1): "you can choose any of your new prepared spells from the Bard,
 * Cleric, Druid, and Wizard spell lists". The class's own expanded list was not read, so a Bard 10 prepared Bard
 * spells only. Magical Discoveries (College of Lore 6): "a cantrip or a spell for which you have spell slots ...
 * whenever you gain a Bard level, you can replace one of the spells": the choice stayed at levels 0 to 3 for good.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isModern } from "./edition";
import { buildSheet, preparePool } from "./sheet";
import { checkCharacter } from "./rulesCheck";
import { loadContentSet } from "../engine/testContent";
import type { ARegistry } from "./registry";

const C = process.env.SOULFORGE_RULES;
const sets: [string, () => ARegistry, boolean][] = [
  ["the bundled free rules", () => loadContentSet("", "srd"), false],
  ["all the 5e.tools content", () => loadContentSet(`${homedir()}/.soulforge-test`, "5etools"), !C],
];

for (const [label, load, skip] of sets)
  describe.skipIf(skip)(`the 2024 Bard on ${label}`, () => {
    let reg: ARegistry;
    const bard = (level: number): Character => {
      reg ??= load();
      const cls = reg.ofType("Class").find((c) => c.name === "Bard" && isModern(c))!;
      const ch: Character = {
        ...newCharacter(),
        classes: [{ classId: cls.id, level }],
        abilityBase: { strength: 8, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 10, charisma: 16 },
      };
      const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Archetype");
      const lore = slot?.options.find((o) => o.name === "College of Lore" && isModern(o));
      return slot && lore ? { ...ch, selections: { [slot.key]: [lore.id] } } : ch;
    };
    const view = (ch: Character) => {
      const r = resolve(ch, reg);
      const sheet = buildSheet(r);
      const line = sheet.casting.find((l) => l.name === "Bard")!;
      return { r, sheet, line, pool: preparePool(r, line) };
    };
    const levelOf = (e: { setters: Record<string, { value: string }> }) => Number(e.setters.level?.value ?? 0);

    it("prepares Cleric, Druid and Wizard spells from level 10, of the levels it has slots for", () => {
      const nine = view(bard(9));
      const ten = view(bard(10));
      expect(nine.pool.some((e) => e.name === "Fireball")).toBe(false);
      for (const name of ["Fireball", "Spirit Guardians", "Conjure Animals"])
        expect(
          ten.pool.some((e) => e.name === name),
          name,
        ).toBe(true);
      expect(ten.pool.length).toBeGreaterThan(nine.pool.length + 50);
      // Level 5 slots at Bard 10: no level 6 spell yet; from Bard 11 the level 6 ones, and Wish at 17.
      expect(Math.max(...ten.pool.map(levelOf))).toBe(5);
      expect(view(bard(11)).pool.some((e) => e.name === "Heal")).toBe(true);
      expect(view(bard(16)).pool.some((e) => e.name === "Wish")).toBe(false);
      expect(view(bard(17)).pool.some((e) => e.name === "Wish")).toBe(true);
      // Each spell once, in the Bard's own edition.
      expect(ten.pool.filter((e) => e.name === "Fireball").map((e) => isModern(e))).toEqual([true]);
    });

    it("keeps its cantrip choices on the Bard list (the feature widens prepared spells)", () => {
      const cantrips = (level: number) =>
        view(bard(level))
          .r.slots.filter((s) => s.rule.type === "Spell" && /cantrip/i.test(s.rule.name) && s.rule.spellcasting === "Bard")
          .map((s) => s.options.length);
      expect(new Set(cantrips(10)).size).toBe(1);
      expect(cantrips(10)[0]).toBe(cantrips(9)[0]);
    });

    it("a prepared Wizard spell is legal at Bard 10 and named at Bard 9", () => {
      const fireball = reg.ofType("Spell").find((e) => e.name === "Fireball" && isModern(e))!;
      const found = (level: number) => {
        const ch = { ...bard(level), prepared: { Bard: [fireball.id] } };
        const r = resolve(ch, reg);
        return checkCharacter(r, buildSheet(r), [])
          .filter((f) => /^Prepared spell /.test(f.rule))
          .map((f) => `${f.rule}: ${f.detail}`);
      };
      expect(found(10)).toEqual([]);
      expect(found(9)).toEqual(["Prepared spell not on the class's list: Bard: Fireball"]);
    });

    it("the College of Lore's discoveries follow the Bard's slots", () => {
      for (const level of [6, 10, 17]) {
        const v = view(bard(level));
        const picks = v.r.slots.filter((s) => s.rule.type === "Spell" && /college of lore/i.test(s.rule.name));
        expect(picks.length, `Bard ${level}`).toBe(2);
        for (const s of picks) {
          expect(Math.max(...s.options.map(levelOf)), `Bard ${level}`).toBe(v.line.maxSpellLevel);
          expect(
            s.options.some((o) => levelOf(o) === 0),
            "a cantrip",
          ).toBe(true);
        }
      }
      // A level 5 Cleric spell as a discovery at Bard 10: taken, always prepared, and nothing against it.
      const ch = bard(10);
      const slot = view(ch).r.slots.find((s) => s.rule.type === "Spell" && /college of lore/i.test(s.rule.name))!;
      const raise = slot.options.find((o) => o.name === "Raise Dead")!;
      const picked = { ...ch, selections: { ...ch.selections, [slot.key]: [raise.id] } };
      const r = resolve(picked, reg);
      const sheet = buildSheet(r);
      expect(sheet.casting.find((l) => l.name === "Bard")!.granted.some((p) => p.id === raise.id)).toBe(true);
      expect(checkCharacter(r, sheet, []).filter((f) => f.detail.includes("Raise Dead"))).toEqual([]);
    });
  });
