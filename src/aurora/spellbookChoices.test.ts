/**
 * A Wizard's Spell Mastery (18th level) and Signature Spells (20th level) are choices among the spells of the
 * spellbook (audit 2026-12-24). Neither had a choice: no spell could be cast at will, no signature spell was always
 * prepared, and the rules check asked for nothing. On the bundled SRD, so CI covers both rule sets; the sweep over the
 * full content runs with SOULFORGE_RULES.
 *
 * PHB p.115: "Choose a 1st-level wizard spell and a 2nd-level wizard spell that are in your spellbook. You can cast
 * those spells at their lowest level without expending a spell slot when you have them prepared"; "Choose two
 * 3rd-level wizard spells in your spellbook as your signature spells. You always have these spells prepared, they
 * don't count against the number of spells you have prepared, and you can cast each of them once at 3rd level without
 * expending a spell slot. When you do so, you can't do so again until you finish a short or long rest."
 * PHB 2024 p.167: "Choose a level 1 and a level 2 spell in your spellbook that have a casting time of an action. You
 * always have those spells prepared, and you can cast them at their lowest level without expending a spell slot";
 * "Choose two level 3 spells in your spellbook as your signature spells. You always have these spells prepared, and
 * you can cast each of them once at level 3 without expending a spell slot."
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { autoFill } from "./autofill";
import { newCharacter, type Character } from "./character";
import { resolve, type Resolved } from "./engine";
import type { ARegistry } from "./registry";
import { checkCharacter, checkChoiceWindows } from "./rulesCheck";
import { buildSheet } from "./sheet";

const wizard = (reg: ARegistry, level: number): Character => ({
  ...newCharacter(),
  abilityBase: { strength: 8, dexterity: 12, constitution: 12, intelligence: 15, wisdom: 10, charisma: 10 },
  classes: [{ classId: reg.ofType("Class").find((c) => c.name === "Wizard")!.id, level }],
});
const slotOf = (r: Resolved, name: RegExp) => r.slots.find((s) => s.rule.type === "Spell" && name.test(s.rule.name));
const levelOf = (reg: ARegistry, id: string) => Number(reg.get(id)?.setters.level?.value ?? 0);
/** The spells of the Wizard's spellbook: its picks at each level, and the ones a school adds for free (Evocation Savant). */
const bookOf = (r: Resolved) =>
  new Set(
    r.slots
      .filter(
        (s) =>
          s.rule.type === "Spell" && s.rule.spellcasting === "Wizard" && !/^(Cantrip|Spell Mastery|Signature Spells)\b/.test(s.rule.name),
      )
      .flatMap((s) => s.chosen),
  );
const line = (r: Resolved) => buildSheet(r).casting.find((c) => c.name === "Wizard")!;
const findings = (r: Resolved) => checkCharacter(r, buildSheet(r), []).map((f) => `${f.rule}: ${f.detail}`);

describe("Spell Mastery and Signature Spells, the 2014 rules (SRD 5.1)", () => {
  const reg = loadContentSet("", "srd-5.1");
  it("a Wizard of 17th level has neither choice", () => {
    const r = resolve(autoFill(wizard(reg, 17), reg), reg);
    expect(slotOf(r, /^Spell Mastery/)).toBeUndefined();
    expect(slotOf(r, /^Signature Spells/)).toBeUndefined();
  });
  it("at 18th level asks for a 1st-level and a 2nd-level spell of the spellbook, cast at will while prepared", () => {
    const bare = resolve(wizard(reg, 18), reg);
    // Asked for, and required: an empty one is a finding.
    for (const lv of [1, 2]) {
      const rule = slotOf(bare, new RegExp(`^Spell Mastery: level ${lv}`))?.rule;
      expect(rule?.number).toBe(1);
      expect(rule?.optional ?? false).toBe(false);
    }
    // Nothing in the spellbook yet: nothing to choose from, and the spellbook's own choices are the ones asked for.
    expect(slotOf(bare, /^Spell Mastery: level 1/)?.options).toEqual([]);
    expect(findings(bare).filter((f) => /Spell Mastery/.test(f))).toEqual([]);
    expect(findings(bare)).toContain("A required choice is not made: Spellbook (Wizard): 0 of 6");
    expect(checkChoiceWindows(bare).filter((f) => /Spell Mastery/.test(f.detail))).toEqual([]);
    const ch = autoFill(wizard(reg, 18), reg);
    const r = resolve(ch, reg);
    const book = bookOf(r);
    for (const lv of [1, 2]) {
      const s = slotOf(r, new RegExp(`^Spell Mastery: level ${lv}`))!;
      expect(s.options.length).toBeGreaterThan(0);
      // Only the spellbook's spells of that level are offered, and one of them is picked.
      expect(s.options.every((o) => book.has(o.id) && levelOf(reg, o.id) === lv)).toBe(true);
      expect(s.chosen).toHaveLength(1);
      expect(book.has(s.chosen[0])).toBe(true);
    }
    const picks = [1, 2].map((lv) => slotOf(r, new RegExp(`^Spell Mastery: level ${lv}`))!.chosen[0]);
    const l = line(r);
    // Not always prepared: they stay spells of the spellbook, prepared by choice, and say they need no slot.
    expect(l.granted.map((g) => g.id)).not.toContain(picks[0]);
    expect(l.spells.filter((p) => picks.includes(p.id)).map((p) => p.uses)).toEqual(["At will", "At will"]);
    // 18 + Intelligence modifier (+3 with the level's increases at most; whatever it is, the choice adds nothing).
    expect(l.prepareMax).toBe(18 + resolve(ch, reg).stats.get("intelligence:modifier"));
    expect(findings(r).filter((f) => /Spell Mastery|repeats|not made|does not meet/.test(f))).toEqual([]);
  });
  it("at 20th level two 3rd-level spells of the spellbook are always prepared, outside the count, once each a short rest", () => {
    const ch = autoFill(wizard(reg, 20), reg);
    const r = resolve(ch, reg);
    const s = slotOf(r, /^Signature Spells/)!;
    expect(s.rule.number).toBe(2);
    expect(s.chosen).toHaveLength(2);
    expect(s.options.every((o) => bookOf(r).has(o.id) && levelOf(reg, o.id) === 3)).toBe(true);
    const l = line(r);
    const signature = l.granted.filter((g) => s.chosen.includes(g.id));
    expect(signature.map((g) => [g.prepared, g.uses])).toEqual([
      [true, "1/Short Rest"],
      [true, "1/Short Rest"],
    ]);
    // Listed once: not among the spells that are prepared by choice, and not counted against them.
    expect(l.spells.filter((p) => s.chosen.includes(p.id))).toEqual([]);
    expect(l.prepareMax).toBe(20 + r.stats.get("intelligence:modifier"));
    expect(l.spells.filter((p) => p.prepared).length).toBeLessThanOrEqual(l.prepareMax);
    // The feature has no counter of its own: each spell is cast once, apart.
    expect(buildSheet(r).features.find((f) => f.name === "Signature Spells")?.usage ?? "").toBe("");
    expect(findings(r).filter((f) => /Signature|Spell Mastery|repeats|not made|does not meet|prepared/i.test(f))).toEqual([]);
  });
  it("the rules check asks for the choices, and names a pick that is not in the spellbook", () => {
    const ch = autoFill(wizard(reg, 20), reg);
    const r = resolve(ch, reg);
    const s = slotOf(r, /^Signature Spells/)!;
    const emptied = resolve({ ...ch, selections: { ...ch.selections, [s.key]: [] } }, reg);
    expect(findings(emptied)).toContain("A required choice is not made: Signature Spells: level 3 spells: 0 of 2");
    // A 3rd-level wizard spell the spellbook does not hold.
    const outside = reg.find("Spell", "Wizard, 3").find((e) => !bookOf(r).has(e.id) && e.source === "SRD 5.1 (2014)")!;
    const wrong = resolve({ ...ch, selections: { ...ch.selections, [s.key]: [s.chosen[0], outside.id] } }, reg);
    const kept = slotOf(wrong, /^Signature Spells/)!;
    // Kept on the character, closed, and said.
    expect(kept.chosen).toContain(outside.id);
    expect(kept.blocked.has(outside.id)).toBe(true);
    expect(kept.whyBlocked?.(outside.id)).toBe("not in your spellbook");
    expect(findings(wrong)).toContain(`A choice does not meet its requirements: Signature Spells: level 3 spells: ${outside.name}`);
  });
});

describe("Spell Mastery and Signature Spells, the 2024 rules (SRD 5.2.1)", () => {
  const reg = loadContentSet("", "srd-5.2");
  it("a Wizard of 20th level has four spells always prepared on top of the 25 of the class table", () => {
    const ch = autoFill(wizard(reg, 20), reg);
    const r = resolve(ch, reg);
    const mastery = [1, 2].map((lv) => slotOf(r, new RegExp(`^Spell Mastery: level ${lv}`))!);
    const signature = slotOf(r, /^Signature Spells/)!;
    const book = bookOf(r);
    for (const [i, s] of mastery.entries()) {
      expect(s.chosen).toHaveLength(1);
      // In the spellbook, of the level, and cast with an action (PHB 2024 p.167).
      expect(s.options.every((o) => book.has(o.id) && levelOf(reg, o.id) === i + 1 && /^Action\b/.test(o.setters.time?.value ?? ""))).toBe(
        true,
      );
    }
    expect(signature.chosen).toHaveLength(2);
    const l = line(r);
    const always = [...mastery.flatMap((s) => s.chosen), ...signature.chosen];
    expect(new Set(always).size).toBe(4);
    expect(
      l.granted
        .filter((g) => always.includes(g.id))
        .map((g) => g.uses)
        .sort(),
    ).toEqual(["1/Short Rest", "1/Short Rest", "At will", "At will"]);
    expect(l.spells.filter((p) => always.includes(p.id))).toEqual([]);
    expect(l.prepareMax).toBe(25);
    expect(findings(r).filter((f) => /Signature|Spell Mastery|repeats|not made|does not meet|prepared/i.test(f))).toEqual([]);
  });
  it("a spellbook spell with another casting time is not offered for Spell Mastery", () => {
    // The spellbook's first six spells: two cast with a reaction, one with a bonus action, one in a minute.
    const names = ["Feather Fall", "Shield", "Expeditious Retreat", "Alarm", "Magic Missile", "Sleep"];
    const ids = names.map((n) => reg.find("Spell", "Wizard, 1").find((e) => e.name === n)!.id);
    const bare = resolve(wizard(reg, 18), reg);
    const first = bare.slots.find((s) => /^Spellbook/.test(s.rule.name) && s.rule.number === 6)!;
    const r = resolve({ ...wizard(reg, 18), selections: { [first.key]: ids } }, reg);
    expect(bookOf(r).size).toBe(6);
    expect(
      slotOf(r, /^Spell Mastery: level 1/)!
        .options.map((o) => o.name)
        .sort(),
    ).toEqual(["Magic Missile", "Sleep"]);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("on the full content", () => {
  it("both Wizards have the choices, each among its own spellbook, and a 2014 one offers no 2024 spell", () => {
    const reg = loadContentSet(homedir() + "/.soulforge-test", "5etools");
    for (const [id, modern] of [
      ["ID_5ET_CLASS_PHB_WIZARD", false],
      ["ID_5ET_CLASS_XPHB_WIZARD", true],
    ] as const) {
      const ch = autoFill({ ...newCharacter(), classes: [{ classId: id, level: 20 }] }, reg);
      const r = resolve(ch, reg);
      const book = bookOf(r);
      const slots = r.slots.filter((s) => /^(Spell Mastery|Signature Spells): level/.test(s.rule.name));
      expect(slots.map((s) => `${s.rule.name} ${s.chosen.length}/${s.rule.number}`).sort()).toEqual([
        "Signature Spells: level 3 spells 2/2",
        "Spell Mastery: level 1 spell 1/1",
        "Spell Mastery: level 2 spell 1/1",
      ]);
      for (const s of slots) {
        expect(s.options.every((o) => book.has(o.id))).toBe(true);
        if (!modern) expect(s.options.filter((o) => /2024/.test(o.source)).map((o) => o.name)).toEqual([]);
      }
      const l = buildSheet(r).casting.find((c) => c.name === "Wizard")!;
      const always = l.granted.filter((g) => slots.some((s) => s.chosen.includes(g.id)));
      expect(always.length).toBe(modern ? 4 : 2);
      expect(findings(r).filter((f) => /Signature|Spell Mastery|repeats|not made|does not meet/i.test(f))).toEqual([]);
    }
    // No other feature of the content words a choice this way without getting it.
    const worded = reg
      .all()
      .filter((e) => e.origin === "5etools" && /\bchoose\b[^.]*\bspells?\b(?: that are)? in your spellbook\b/i.test(e.description ?? ""));
    expect(worded.filter((e) => !e.rules.some((x) => x.kind === "select" && x.type === "Spell" && x.inSpellbook)).map((e) => e.id)).toEqual(
      [],
    );
    expect(worded.length).toBeGreaterThanOrEqual(4);
  }, 600_000);
});
