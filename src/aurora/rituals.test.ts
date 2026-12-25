/** Which spells are cast as rituals (audit 2026-12-24, finding 73), on the free rules of both editions. */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import type { ARegistry } from "./registry";
import { castsAtWill } from "./rest";
import { bookRituals, ritualUse } from "./rituals";
import { buildSheet } from "./sheet";

const spell = (reg: ARegistry, name: string) => reg.ofType("Spell").find((s) => s.name === name)!.id;
/** A character of one class with these spells in the class's spell choices, the first `ready` of them prepared. */
function caster(reg: ARegistry, className: string, level: number, spells: string[], ready = 0) {
  const cls = reg.ofType("Class").find((c) => c.name === className)!;
  let ch: Character = { ...newCharacter(), classes: [{ classId: cls.id, level }] };
  const ids = spells.map((n) => spell(reg, n));
  const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Spell" && ids.every((id) => s.options.some((o) => o.id === id)));
  if (slot) ch = { ...ch, selections: { ...ch.selections, [slot.key]: ids } };
  ch = { ...ch, prepared: { ...ch.prepared, [className]: slot ? ids.slice(0, ready) : ids } };
  const r = resolve(ch, reg);
  const line = buildSheet(r).casting.find((c) => c.name === className)!;
  const use = (name: string) =>
    ritualUse(
      r,
      line,
      [...line.granted, ...line.spells].find((p) => p.id === spell(reg, name))!,
    );
  return { r, line, use };
}

describe.each(["srd-5.1", "srd-5.2"] as const)("a Wizard's rituals (%s)", (set) => {
  const reg = loadContentSet("", set);
  it("come from the spellbook, prepared or not", () => {
    const { r, line, use } = caster(reg, "Wizard", 1, ["Detect Magic", "Identify", "Magic Missile", "Shield"], 1);
    expect(use("Detect Magic")).toBe("also");
    expect(use("Magic Missile")).toBeUndefined();
    expect(bookRituals(r, line).map((p) => reg.get(p.id)!.name)).toEqual(["Identify"]);
  });
  it("a Cleric casts the prepared ones only", () => {
    const { r, line, use } = caster(reg, "Cleric", 1, ["Detect Magic", "Bless"], 2);
    expect(use("Detect Magic")).toBe("also");
    expect(use("Bless")).toBeUndefined();
    expect(bookRituals(r, line)).toEqual([]);
  });
});

it("a 2014 Sorcerer has no ritual casting; a 2024 one casts any prepared ritual", () => {
  expect(caster(loadContentSet("", "srd-5.1"), "Sorcerer", 1, ["Detect Magic"]).use("Detect Magic")).toBeUndefined();
  expect(caster(loadContentSet("", "srd-5.2"), "Sorcerer", 1, ["Detect Magic"]).use("Detect Magic")).toBe("also");
});

it("reads the uses of a spell cast at will", () => {
  expect(castsAtWill("At will")).toBe(true);
  expect(castsAtWill("1/Long Rest")).toBe(false);
  expect(castsAtWill(undefined)).toBe(false);
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("on the full content", () => {
  it("a 2014 ritual book's spells are cast only as rituals; an Artificer's as the Cleric's", () => {
    const reg = loadContentSet(homedir() + "/.soulforge-test", "5etools");
    const fighter = reg.get("ID_5ET_CLASS_PHB_FIGHTER")!;
    const feat = reg.ofType("Feat").find((f) => f.name === "Ritual Caster (Wizard)" && f.edition === "2014")!;
    let ch: Character = { ...newCharacter(), classes: [{ classId: fighter.id, level: 4 }], extras: [feat.id] };
    const slot = resolve(ch, reg).slots.find((s) => s.owner.id === feat.id && s.rule.type === "Spell")!;
    const alarm = slot.options.find((o) => o.name === "Alarm")!;
    ch = { ...ch, selections: { ...ch.selections, [slot.key]: [alarm.id] } };
    const r = resolve(ch, reg);
    const line = buildSheet(r).casting.find((c) => [...c.spells, ...c.granted].some((p) => p.id === alarm.id))!;
    expect(
      ritualUse(
        r,
        line,
        [...line.spells, ...line.granted].find((p) => p.id === alarm.id)!,
      ),
    ).toBe("only");

    const art = reg.get("ID_5ET_CLASS_TCE_ARTIFICER")!;
    const detect = reg.ofType("Spell").find((s) => s.name === "Detect Magic" && s.edition === "2014")!;
    const a: Character = { ...newCharacter(), classes: [{ classId: art.id, level: 1 }], prepared: { Artificer: [detect.id] } };
    const ra = resolve(a, reg);
    const al = buildSheet(ra).casting.find((c) => c.name === "Artificer")!;
    expect(
      ritualUse(
        ra,
        al,
        al.spells.find((p) => p.id === detect.id)!,
      ),
    ).toBe("also");
  });
});
