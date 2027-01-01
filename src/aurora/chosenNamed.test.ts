/** A feature says what was chosen in it: a 2014 Ranger's favored enemies and terrains were nowhere on the sheet. */
import { describe, expect, it } from "vitest";
import { buildFillData } from "../sheets/data";
import { loadContentSet } from "../engine/testContent";
import { autoFill } from "./autofill";
import { newCharacter, type Character } from "./character";
import { isModern } from "./edition";
import { resolve } from "./engine";
import { buildSheet } from "./sheet";
import type { ARegistry } from "./registry";

const C = process.env.SOULFORGE_RULES;

const classOf = (reg: ARegistry, name: string, modern = false) =>
  reg.ofType("Class").find((c) => c.name === name && isModern(c) === modern && !/UA|Unearthed/.test(c.source))!.id;
/** Picks options by name in the choices whose rule is named so, in order. */
function choose(ch: Character, reg: ARegistry, rule: RegExp, ...names: string[]): Character {
  let out = ch;
  for (const name of names) {
    const s = resolve(out, reg).slots.find(
      (x) => rule.test(x.rule.name) && x.chosen.length < x.rule.number && x.options.some((o) => o.name === name && !x.blocked.has(o.id)),
    );
    expect(s, `${name} in ${rule}`).toBeTruthy();
    out = { ...out, selections: { ...out.selections, [s!.key]: [...s!.chosen, s!.options.find((o) => o.name === name)!.id] } };
  }
  return out;
}
const textOf = (ch: Character, reg: ARegistry, name: string) =>
  buildSheet(resolve(ch, reg)).features.find((f) => f.name.replace(/^Level \d+: /, "").replace(/’/g, "'") === name)!.text;

describe("a 2014 Ranger of the free rules", () => {
  const reg = loadContentSet("", "srd");
  const ranger = (): Character => ({ ...newCharacter(), classes: [{ classId: classOf(reg, "Ranger"), level: 6 }] });

  it("names its enemies and terrains first in the features, also on paper", () => {
    let ch = choose(ranger(), reg, /^Favored enemy/i, "Beasts", "Dragons");
    ch = choose(ch, reg, /^Favored terrain/i, "Arctic", "Underdark");
    expect(textOf(ch, reg, "Favored Enemy")).toMatch(/^Chosen: Beasts, Dragons\.\n\S/);
    expect(textOf(ch, reg, "Natural Explorer")).toMatch(/^Chosen: Arctic, Underdark\.\n\S/);
    const r = resolve(ch, reg);
    const paper = buildFillData(r, buildSheet(r)).featureList;
    expect(paper.find((f) => f.name === "Favored Enemy")!.text).toMatch(/^Chosen: Beasts, Dragons\. /);
  });
  it("says nothing where nothing is chosen yet", () => {
    expect(
      buildSheet(resolve(ranger(), reg))
        .features.filter((f) => /Chosen:/.test(f.text))
        .map((f) => f.name),
    ).toEqual([]);
  });
  it("mastered weapons are named on Weapon Mastery, whichever level they were chosen at", () => {
    let ch: Character = { ...newCharacter(), classes: [{ classId: classOf(reg, "Fighter", true), level: 4 }] };
    ch = choose(ch, reg, /^Weapon Mastery \(Fighter 1\)/, "Longsword (Sap)", "Longbow (Slow)");
    ch = choose(ch, reg, /^Weapon Mastery \(Fighter 4\)/, "Dagger (Nick)");
    expect(textOf(ch, reg, "Weapon Mastery")).toMatch(/^Chosen: Longsword \(Sap\), Longbow \(Slow\), Dagger \(Nick\)\.\n/);
  });
  it("a Dragonborn's dragon is named once, by the breath weapon", () => {
    const race = reg.ofType("Race").find((e) => e.name === "Dragonborn" && !isModern(e))!.id;
    const ch = autoFill({ ...newCharacter(), race, classes: [{ classId: classOf(reg, "Fighter"), level: 1 }] }, reg);
    const traits = buildSheet(resolve(ch, reg)).features.filter((f) => f.type === "Racial Trait");
    expect(traits.find((f) => f.name === "Breath Weapon")!.text).not.toMatch(/Chosen:/);
    expect(traits.filter((f) => /Chosen:/.test(f.text)).map((f) => f.name)).toEqual([]);
  });
});

describe.skipIf(!C)("on the whole content", () => {
  it("5e.tools: Hunter's Prey and Elemental Affinity name their choice", () => {
    const reg = loadContentSet(C!, "5etools");
    const hunter = (): Character => ({ ...newCharacter(), classes: [{ classId: classOf(reg, "Ranger", true), level: 3 }] });
    const ch = choose(choose(hunter(), reg, /subclass/i, "Hunter"), reg, /^Hunter's Prey/, "Horde Breaker");
    expect(textOf(ch, reg, "Hunter's Prey")).toMatch(/^Chosen: Horde Breaker\.\n/);
  });
  it("Aurora: the Ranger's enemies and terrain", () => {
    const reg = loadContentSet(C!, "aurora");
    let ch: Character = { ...newCharacter(), classes: [{ classId: classOf(reg, "Ranger"), level: 6 }] };
    ch = choose(ch, reg, /^Favored Enemy$/, "Beasts", "Dragons");
    ch = choose(ch, reg, /^Favored Terrain$/, "Arctic");
    expect(textOf(ch, reg, "Favored Enemy")).toMatch(/^Chosen: Beasts, Dragons\.\n/);
    expect(textOf(ch, reg, "Natural Explorer")).toMatch(/^Chosen: Arctic\.\n/);
  });
  it("Aurora: humanoid enemies are named with the others, though the content keeps that option off the sheet", () => {
    const reg = loadContentSet(C!, "aurora");
    const ch = choose(
      { ...newCharacter(), classes: [{ classId: classOf(reg, "Ranger"), level: 6 }] },
      reg,
      /^Favored Enemy$/,
      "Humanoids",
      "Dragons",
    );
    expect(textOf(ch, reg, "Favored Enemy")).toMatch(/^Chosen: Humanoids, Dragons\.\n/);
  });
  it("Aurora: a choice of which one option is only a name is named whole (an Artificer's infusions)", () => {
    const reg = loadContentSet(C!, "aurora");
    const artificer = reg.ofType("Class").find((c) => c.name === "Artificer" && /Tasha/.test(c.source) && !isModern(c))!.id;
    const start: Character = { ...newCharacter(), classes: [{ classId: artificer, level: 2 }] };
    const ch = choose(start, reg, /Infusion/, "Enhanced Defense", "Replicate Magic Item");
    const said = buildSheet(resolve(ch, reg)).features.flatMap((f) => /^Chosen: .*/.exec(f.text)?.[0] ?? []);
    expect(said).toEqual(["Chosen: Enhanced Defense, Replicate Magic Item."]);
  });
});
