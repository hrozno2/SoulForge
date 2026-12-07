/**
 * Which edition's class a Roll20 file means when the class's own features do not say. Play-test, 2026-12-07: a 2024
 * Lore Bard 8 exported for Roll20 and read back came out as the 2014 Bard (every class feature it has by level 8 is a
 * name both Bards have, and a tie went to the first), with its prepared spells as spells known and nothing prepared.
 * The other traits on the sheet break the tie: Luck and Magical Discoveries are 2024's alone.
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter } from "./character";
import { isModern } from "./edition";
import { resolve } from "./engine";
import { exportRoll20 } from "./exportForeign";
import { importForeignCharacter } from "./foreign";

const reg = loadContentSet("", "srd");
const of = (type: string, name: string, year: string) => reg.ofType(type).find((x) => x.name === name && x.source.includes(year))!;

function bard(year: "2014" | "2024") {
  const cls = of("Class", "Bard", year);
  let ch = { ...newCharacter(), name: "Probe", classes: [{ classId: cls.id, level: 8 }], race: of("Race", "Halfling", year).id };
  const sub = resolve(ch, reg).slots.find((c) => c.rule.type === "Archetype")!;
  ch = { ...ch, selections: { ...ch.selections, [sub.key]: [sub.options.find((o) => /Lore/.test(o.name))!.id] } };
  return ch;
}

describe("a Roll20 file's edition, from all its traits", () => {
  it("a 2024 Bard comes back as the 2024 Bard, with its prepared spells prepared", () => {
    const shatter = of("Spell", "Shatter", "2024");
    const ch = { ...bard("2024"), prepared: { Bard: [shatter.id] } };
    const back = importForeignCharacter(JSON.parse(JSON.stringify(exportRoll20(resolve(ch, reg)))), reg).character;
    expect(isModern(reg.get(back.classes[0].classId))).toBe(true);
    expect(back.prepared.Bard).toEqual([shatter.id]);
  });
  it("a 2014 Bard stays the 2014 Bard", () => {
    const back = importForeignCharacter(JSON.parse(JSON.stringify(exportRoll20(resolve(bard("2014"), reg)))), reg).character;
    expect(isModern(reg.get(back.classes[0].classId))).toBe(false);
  });
});
