/**
 * A level gained in an earlier class (Fighter 10 / Sorcerer 5 to Fighter 12): the character's levels are in class
 * order, so the new choice stands before choices already made. What may be taken again is a row of numbered copies,
 * and the next free one must be open there (full check 2026-12-26: the 2024 improvement was closed, "Needs Ability
 * Score Improvement", and auto-fill took the Sorcerer's 2014 one a second time, which gave nothing).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { autoFill } from "./autofill";
import { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";
import { loadContentSet } from "../engine/testContent";

const IMPROVE = "Ability Score Improvement";
const improve = (_: string, option: string) => (option === IMPROVE ? 5 : 0);
const SETS = [
  ["srd-5.1", "PHB", 2014],
  ["srd-5.2", "XPHB", 2024],
] as const;
const srd = (file: string) => {
  const reg = new ARegistry();
  reg.addElements(JSON.parse(readFileSync(`public/srd/${file}.json`, "utf8")).elements);
  reg.build();
  return reg;
};
const feats = (ch: Character, reg: ARegistry) =>
  resolve(ch, reg).slots.filter((s) => s.rule.type === "Feat" && s.rule.name.includes(IMPROVE));
const level = (ch: Character, i: number, n: number): Character => ({
  ...ch,
  classes: ch.classes.map((c, j) => (j === i ? { ...c, level: n } : c)),
});

describe.each(SETS)("levels gained in an earlier class, %s", (file, book) => {
  const reg = srd(file);
  const before = autoFill(
    {
      ...newCharacter(),
      classes: [
        { classId: `ID_5ET_CLASS_${book}_FIGHTER`, level: 10 },
        { classId: `ID_5ET_CLASS_${book}_SORCERER`, level: 5 },
      ],
    },
    reg,
    improve,
  );
  const after = level(before, 0, 12);

  it("the new choice offers the next improvement, open", () => {
    expect(feats(before, reg).map((s) => s.chosen.length)).toEqual([1, 1, 1, 1]);
    const open = feats(after, reg).filter((s) => !s.chosen.length);
    expect(open).toHaveLength(1);
    const offered = open[0].options.filter((o) => o.name === IMPROVE);
    expect(offered).toHaveLength(1);
    expect(open[0].blocked.has(offered[0].id), open[0].whyBlocked?.(offered[0].id)).toBe(false);
  });

  it("auto-fill takes a copy of its own, and all five count", () => {
    const full = autoFill(after, reg, improve);
    const picks = feats(full, reg).flatMap((s) => s.chosen);
    expect(picks).toHaveLength(5);
    expect(new Set(picks).size).toBe(5);
    const r = resolve(full, reg);
    expect(r.active.filter((a) => a.el.type === "Feat" && a.el.name === IMPROVE)).toHaveLength(5);
    expect(
      checkCharacter(r, buildSheet(r), [])
        .map((f) => `${f.rule}: ${f.detail}`)
        .filter((f) => !f.startsWith("Class not in the rules reference")),
    ).toEqual([]);
  });

  it("an earlier improvement given up leaves the later ones as they are", () => {
    const first = feats(before, reg)[0];
    const without = { ...before, selections: { ...before.selections, [first.key]: [] } };
    const r = resolve(without, reg);
    expect(r.active.filter((a) => a.el.type === "Feat" && a.el.name === IMPROVE)).toHaveLength(3);
    expect(checkCharacter(r, buildSheet(r), []).filter((f) => f.rule === "Feat requirements not met")).toEqual([]);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C).each(["aurora", "5etools"] as const)("numbered copies, %s", (set) => {
  it("ask what the first one asks, not the copy before", () => {
    const reg = loadContentSet(C!, set);
    const chained: string[] = [];
    let copies = 0;
    for (const e of reg.all()) {
      const first = reg.get(/^(.+)_(?:\d+|REPEATABLE)$/.exec(e.id)?.[1] ?? "");
      if (!first || first.name !== e.name || first.type !== e.type || first.source !== e.source) continue;
      copies++;
      for (const [, not, id] of (e.requirements ?? "").matchAll(/(!?)\b(ID_[A-Z0-9_]+)/g))
        if (!not && id !== e.id && (id === first.id || (id.startsWith(`${first.id}_`) && reg.get(id)?.name === e.name)))
          chained.push(`${e.id}: ${e.requirements}`);
    }
    expect(copies).toBeGreaterThan(50);
    expect(chained).toEqual([]);
  }, 600000);
});
