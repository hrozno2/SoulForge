/** The 2014 Rogue's Expertise with "one of your skill proficiencies and your proficiency with thieves' tools" (PHB p.96). */
import { describe, expect, it } from "vitest";
import { conceptOf } from "../engine/concepts";
import { migrateToFiveTools } from "../engine/migrate";
import { loadContentSet, loadTestContent } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { readableCharacter } from "./readable";
import { rebuildFromReadable } from "./rebuildFromReadable";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";
import type { ARegistry } from "./registry";

const C = process.env.SOULFORGE_RULES;

/** The 2014 Rogue of a content set, its first skills chosen. */
function rogue(reg: ARegistry, level: number): Character {
  const el = reg.ofType("Class").find((c) => c.name === "Rogue" && (/PHB_ROGUE/.test(c.id) || /5\.1/.test(c.source)))!;
  const ch = { ...newCharacter(), classes: [{ classId: el.id, level }] };
  const skills = resolve(ch, reg).slots.find((s) => s.rule.type === "Proficiency" && s.rule.number === 4)!;
  return { ...ch, selections: { [skills.key]: ["STEALTH", "PERCEPTION", "DECEPTION", "INSIGHT"].map((x) => `ID_5ET_SKILL_${x}`) } };
}
const sets = (ch: Character, reg: ARegistry) =>
  resolve(ch, reg)
    .slots.filter((s) => /^Expertise: expertise/.test(s.rule.name))
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
const pick = (ch: Character, key: string, ...ids: string[]): Character => ({ ...ch, selections: { ...ch.selections, [key]: ids } });

const rawNames = (reg: ARegistry) =>
  reg
    .ofType("Training Option")
    .filter((e) => /\bany[A-Z]/.test(e.name) || /^Any[A-Z]/.test(e.name))
    .map((e) => `${e.id}: ${e.name}`);

// The free rules have this once their bundle is built again from the 5e.tools data (scripts/srd-bundle.mjs).
describe("the free rules name no option by the data's own key", () => {
  for (const set of ["srd-5.1", "srd-5.2"] as const) it(set, () => expect(rawNames(loadContentSet("", set))).toEqual([]));
});

describe.skipIf(!C)("expertise with thieves' tools on 5e.tools' content", () => {
  // (A skipped describe still runs its own body.)
  const reg = C ? loadContentSet(C, "5etools") : undefined!;
  const withTools = (ch: Character, n: number) => {
    const s = sets(ch, reg)[n];
    return pick(ch, s.key, s.options.find((o) => /_OPTION_2$/.test(o.id))!.id);
  };

  it("no option is named by the data's own key", () => expect(rawNames(reg)).toEqual([]));

  it("marks the tools on the sheet and asks one skill", () => {
    const ch = withTools(rogue(reg, 1), 0);
    const r = resolve(ch, reg);
    expect(buildSheet(r).proficiencies.tools).toEqual(["Tool Proficiency (Thieves' Tools) (expertise)"]);
    expect(r.slots.filter((s) => s.rule.supports === "5et expertise").map((s) => s.rule.number)).toEqual([1]);
    expect(r.warnings).toEqual([]);
  });

  it("is had once: at 6th level the other set is left, and a file with both says so", () => {
    const one = withTools(rogue(reg, 6), 0);
    const later = sets(one, reg)[1];
    expect(later.blocked.has(later.options.find((o) => /_OPTION_2$/.test(o.id))!.id)).toBe(true);
    expect(later.blocked.has(later.options.find((o) => /_OPTION_1$/.test(o.id))!.id)).toBe(false);
    const r = resolve(withTools(one, 1), reg);
    const found = checkCharacter(r, buildSheet(r), []).filter((f) => /thieves' tools.*already chosen/.test(f.detail));
    expect(found).toHaveLength(1);
  });

  it("plain words with the old name of the set still find it", () => {
    let ch = withTools(rogue(reg, 1), 0);
    const expert = resolve(ch, reg).slots.find((s) => s.rule.supports === "5et expertise")!;
    ch = pick(ch, expert.key, "ID_5ET_EXPERTISE_STEALTH");
    const r = resolve(ch, reg);
    const plain = JSON.parse(
      JSON.stringify(readableCharacter(r)).replaceAll(
        "One of your skill proficiencies and thieves' tools",
        "AnyProficientSkill and thieves' tools",
      ),
    ) as ReturnType<typeof readableCharacter>;
    expect(JSON.stringify(plain)).toContain("AnyProficientSkill and");
    const back = rebuildFromReadable(plain, reg);
    expect(back.notPlaced).toEqual([]);
    expect(buildSheet(resolve(back.character, reg)).proficiencies.tools).toEqual(buildSheet(r).proficiencies.tools);
  });

  it("a Rogue moved from Aurora's content keeps it", () => {
    const both = loadTestContent(C!);
    const aurora = both.ofType("Class").find((c) => c.name === "Rogue" && c.origin !== "5etools" && /PHB_CLASS/.test(c.id))!;
    let ch: Character = { ...newCharacter(), classes: [{ classId: aurora.id, level: 1 }] };
    const r0 = resolve(ch, both);
    const skills = r0.slots.find((s) => s.rule.type === "Proficiency" && s.rule.number === 4)!;
    ch = pick(ch, skills.key, ...skills.options.filter((o) => /stealth|perception|deception|insight/i.test(o.name)).map((o) => o.id));
    const ex = resolve(ch, both).slots.find((s) => s.options.some((o) => /^Tool Expertise/.test(o.name)))!;
    const tool = ex.options.find((o) => /^Tool Expertise/.test(o.name))!;
    expect(conceptOf(tool)).toBe("tool-expertise:thieves-tools");
    const stealth = ex.options.find((o) => /Stealth/.test(o.name))!;
    ch = ex.rule.number === 2 ? pick(ch, ex.key, stealth.id, tool.id) : pick(ch, ex.key, tool.id);
    const moved = migrateToFiveTools(ch, both, reg).ch;
    const sheet = buildSheet(resolve(moved, reg));
    expect(sheet.proficiencies.tools).toEqual(["Tool Proficiency (Thieves' Tools) (expertise)"]);
  });
});
