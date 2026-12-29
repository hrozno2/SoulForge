/**
 * Which printing of a spell a 2014 subclass gives a 2024 class (review 2026-12, findings 14, 26 and 27): the 2024 one,
 * also when a choice of the subclass gives it (the Divine Soul's affinity, the Path of the Giant's cantrip, the
 * disciplines of the Four Elements) and when the 2014 book names the spell with a book
 * of its own that the 2024 Player's Handbook reprints. And the ability of a 2024 Monk's spells, whose book writes the
 * save DC in words (finding 32).
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { loadContentSet } from "../engine/testContent";
import { ARegistry } from "./registry";
import { resolve } from "./engine";
import { buildSheet } from "./sheet";

const rules = process.env.SOULFORGE_RULES;
describe.skipIf(!rules)("a 2014 subclass's spells by the class's edition, on the local books", () => {
  const reg = rules ? loadContentSet(homedir() + "/.soulforge-test", "5etools") : new ARegistry();
  const take = (ch: Character, type: string, name: RegExp): Character => {
    const slot = resolve(ch, reg).slots.find((s) => s.rule.type === type && s.options.some((o) => name.test(o.name)));
    if (!slot) throw new Error(`no ${type} choice offers ${name}`);
    const id = slot.options.find((o) => name.test(o.name))!.id;
    return { ...ch, selections: { ...ch.selections, [slot.key]: [...(ch.selections[slot.key] ?? []), id] } };
  };
  const start = (cls: string, level: number): Character => ({
    ...newCharacter(),
    abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 14, charisma: 18 },
    classes: [{ classId: `ID_5ET_CLASS_${cls}`, level }],
  });
  const spells = (ch: Character) => [...resolve(ch, reg).ids].filter((id) => id.startsWith("ID_5ET_SPELL_"));

  it.each([
    ["SORCERER", 5, /^Divine Soul/, "Spell Set", /Neutrality/, "PROTECTION_FROM_EVIL_AND_GOOD"],
    ["SORCERER", 5, /^Divine Soul/, "Spell Set", /Good$/, "CURE_WOUNDS"],
    ["BARBARIAN", 3, /^Path of the Giant/, "Spell Set", /Druidcraft/i, "DRUIDCRAFT"],
    ["MONK", 11, /Four Elements/, "Optional Feature", /Flames of the Phoenix/, "FIREBALL"],
  ] as const)("%s %i, %s, %s %s", (cls, level, sub, type, option, spell) => {
    for (const book of ["PHB", "XPHB"]) {
      let ch = start(`${book}_${cls}`, level);
      // The 2014 subclass, where the 2024 book has its own.
      const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Archetype")!;
      const own = slot.options.filter((o) => sub.test(o.name) && !/_SUBCLASS_XPHB_/.test(o.id));
      expect(own.length, `${book} offers the 2014 subclass`).toBeGreaterThan(0);
      ch = { ...ch, selections: { [slot.key]: [own[0].id] } };
      ch = take(ch, type, option);
      expect(spells(ch).filter((id) => id.endsWith(`_${spell}`))).toEqual([`ID_5ET_SPELL_${book}_${spell}`]);
    }
  });

  it("a spell named with its 2014 book is the 2024 reprint under a 2024 class", () => {
    for (const [sub, names] of [
      [/^Aberrant Mind/, ["MIND_SLIVER", "SUMMON_ABERRATION"]],
      [/^Clockwork Soul/, ["SUMMON_CONSTRUCT"]],
    ] as const)
      for (const [book, copy] of [
        ["PHB", "TCE"],
        ["XPHB", "XPHB"],
      ]) {
        let ch = start(`${book}_SORCERER`, 7);
        const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Archetype")!;
        const old = slot.options.find((o) => sub.test(o.name) && /_SUBCLASS_TCE_/.test(o.id))!;
        ch = { ...ch, selections: { [slot.key]: [old.id] } };
        const have = spells(ch);
        for (const n of names) {
          expect(have, `${book} ${n}`).toContain(`ID_5ET_SPELL_${copy}_${n}`);
          expect(have.filter((id) => id.endsWith(`_${n}`))).toHaveLength(1);
        }
      }
  });

  it("a 2024 Monk's spells use Wisdom, the ability of the save DC its Focus states", () => {
    for (const [sub, line] of [
      [/Way of the Sun Soul/, /Searing Arc Strike/],
      [/^Warrior of Shadow/, /Darkness|Shadow Arts/],
    ] as const) {
      const ch = take(start("XPHB_MONK", 6), "Archetype", sub);
      const lines = buildSheet(resolve(ch, reg)).casting.filter((l) => line.test(l.name));
      expect(lines.length, String(sub)).toBeGreaterThan(0);
      for (const l of lines) expect([l.ability, l.dc, l.attack], l.name).toEqual(["wisdom", 13, 5]);
    }
  });
});
