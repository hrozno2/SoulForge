/**
 * A choice written twice, for a character that has something and for one that has not: Aurora's Eldritch Adept asks its
 * invocation once of a Warlock and once of anyone else. A feat's invocation was asked again, and the one chosen reported
 * as an earlier choice with no place, as soon as its character took a first level of Warlock (rules suite, 2026-12-30).
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { choiceKey, resolve } from "../aurora/engine";
import { exportFoundry, exportRoll20 } from "../aurora/exportForeign";
import { buildRecord } from "../aurora/exportRecord";
import { importForeignCharacter } from "../aurora/foreign";
import { planLegal } from "../aurora/makeLegal";
import { ARegistry } from "../aurora/registry";
import { checkCharacter, noPlaceKeys } from "../aurora/rulesCheck";
import { buildSheet } from "../aurora/sheet";
import type { AElement, ARule } from "../aurora/types";
import { loadContentSet } from "./testContent";

const C = process.env.SOULFORGE_RULES;

const el = (type: string, id: string, rules: ARule[] = [], extra: Partial<AElement> = {}): AElement =>
  ({ id, name: id, type, source: "Test", supports: [], description: "", setters: {}, rules, compendiumHidden: false, ...extra }) as AElement; // prettier-ignore
const select = (name: string, supports: string, requirements: string): ARule =>
  ({ kind: "select", type: "Class Feature", name, supports, number: 1, requirements }) as ARule;

/** A class whose feature asks a boon: from the short list of anyone, or from the long list of who has the Patron. */
function small(names: [string, string] = ["Boon", "Boon"]) {
  const asks = el("Class Feature", "ID_T_ASKS", [
    select(names[0], "Long List", "ID_T_PATRON||ID_T_PATRON_MC"),
    select(names[1], "Short List", "!(ID_T_PATRON|ID_T_PATRON_MC)"),
  ]);
  const reg = new ARegistry();
  reg.addElements([
    el("Class", "ID_T_CLASS", [{ kind: "grant", type: "Class Feature", id: asks.id } as ARule], { setters: { hd: { value: "d8", attrs: {} } } }), // prettier-ignore
    el("Class", "ID_T_PATRON", [], { setters: { hd: { value: "d8", attrs: {} } } }),
    asks,
    el("Class Feature", "ID_T_BOTH", [], { supports: ["Long List", "Short List"] }),
    el("Class Feature", "ID_T_SHORT", [], { supports: ["Short List"] }),
    el("Class Feature", "ID_T_LONG", [], { supports: ["Long List"] }),
    el("Class Feature", "ID_T_ASKING", [], { supports: ["Long List", "Short List"], requirements: "!ID_T_PATRON" }),
  ]);
  reg.build();
  const key = (i: number) => choiceKey(reg.get(asks.id)!, reg.get(asks.id)!.rules[i] as never, i);
  const one: Character = { ...newCharacter(), classes: [{ classId: "ID_T_CLASS", level: 1 }] };
  return { reg, long: key(0), short: key(1), one, two: { ...one, classes: [...one.classes, { classId: "ID_T_PATRON", level: 1 }] } };
}
const chosen = (ch: Character, reg: ARegistry) => resolve(ch, reg).slots.map((s) => [s.key, s.chosen]);

describe("a choice written in two forms", () => {
  it("keeps its pick when the other form is asked, and has it back when that ends", () => {
    const { reg, long, short, one, two } = small();
    const selections = { [short]: ["ID_T_BOTH"] };
    expect(chosen({ ...one, selections }, reg)).toEqual([[short, ["ID_T_BOTH"]]]);
    const ch = { ...two, selections };
    const r = resolve(ch, reg);
    expect(r.slots.map((s) => [s.key, s.chosen])).toEqual([[long, ["ID_T_BOTH"]]]);
    expect(r.ids.has("ID_T_BOTH")).toBe(true);
    expect(noPlaceKeys(ch, r)).toEqual([]);
    // Nothing is written: the character is as it was saved.
    expect(ch.selections).toEqual({ [short]: ["ID_T_BOTH"] });
    expect(buildRecord(r).picks).toEqual({ [short]: ["ID_T_BOTH"] });
    const findings = checkCharacter(r, buildSheet(r), []);
    expect(findings.filter((f) => /no place now|is not made/.test(f.rule))).toEqual([]);
    expect(planLegal(r, findings).auto).toEqual([]);
  });
  it("a pick of its own stands, an emptied one too", () => {
    const { reg, long, short, two } = small();
    expect(chosen({ ...two, selections: { [short]: ["ID_T_BOTH"], [long]: [] } }, reg)).toEqual([[long, []]]);
    const own = { ...two, selections: { [short]: ["ID_T_BOTH"], [long]: ["ID_T_LONG"] } };
    expect(chosen(own, reg)).toEqual([[long, ["ID_T_LONG"]]]);
    expect(noPlaceKeys(own, resolve(own, reg))).toEqual([short]);
  });
  it("a pick the other list lacks, or whose own requirement is not met there, is not taken over and is still named", () => {
    const { reg, long, short, two } = small();
    for (const id of ["ID_T_SHORT", "ID_T_ASKING"]) {
      const ch = { ...two, selections: { [short]: [id] } };
      expect(chosen(ch, reg), id).toEqual([[long, []]]);
      expect(noPlaceKeys(ch, resolve(ch, reg)), id).toEqual([short]);
    }
  });
  it("two choices with names of their own stay two choices", () => {
    const { reg, long, short, two } = small(["Patron's boon", "Boon"]);
    expect(chosen({ ...two, selections: { [short]: ["ID_T_BOTH"] } }, reg)).toEqual([[long, []]]);
  });
  it("a change of the pick is seen at once, though the level was worked out before", () => {
    const { reg, long, short, two } = small();
    expect(chosen({ ...two, selections: {} }, reg)).toEqual([[long, []]]);
    expect(chosen({ ...two, selections: { [short]: ["ID_T_BOTH"] } }, reg)).toEqual([[long, ["ID_T_BOTH"]]]);
    expect(chosen({ ...two, selections: { [short]: ["ID_T_LONG"] } }, reg)).toEqual([[long, ["ID_T_LONG"]]]);
    expect(chosen({ ...two, selections: { [short]: [] } }, reg)).toEqual([[long, []]]);
  });
});

describe.skipIf(!C)("Eldritch Adept on Aurora's content", () => {
  it("keeps its invocation when a level of Warlock is added", () => {
    const reg = loadContentSet(C!, "aurora");
    const cls = (x: string) => `ID_WOTC_PHB_CLASS_${x}`;
    const one: Character = { ...newCharacter(), classes: [{ classId: cls("WIZARD"), level: 4 }], extras: ["ID_WOTC_TCOE_FEAT_ELDRITCH_ADEPT"] }; // prettier-ignore
    const ask = (ch: Character) => resolve(ch, reg).slots.find((s) => s.rule.name === "Eldritch Invocation, Eldritch Adept")!;
    const first = ask(one);
    const sight = first.options.find((o) => /^Devil.s Sight$/.test(o.name) && !first.blocked.has(o.id))!;
    const ch: Character = { ...one, selections: { [first.key]: [sight.id] } };
    const more: Character = { ...ch, classes: [...ch.classes, { classId: cls("WARLOCK"), level: 1 }] };
    const now = ask(more);
    expect(now.key).not.toBe(first.key);
    expect(now.chosen).toEqual([sight.id]);
    expect(now.blocked.has(sight.id)).toBe(false);
    expect(noPlaceKeys(more, resolve(more, reg))).toEqual([]);
    // Through our own export and back: in its place, and still only there.
    for (const file of [exportFoundry(resolve(more, reg)), exportRoll20(resolve(more, reg))]) {
      const back = importForeignCharacter(JSON.parse(JSON.stringify(file)), reg)!.character;
      expect(ask(back).chosen).toEqual([sight.id]);
      expect(noPlaceKeys(back, resolve(back, reg))).toEqual([]);
    }
    // One the player emptied stays empty through the export: the other form's pick does not come back.
    const emptied: Character = { ...more, selections: { ...more.selections, [now.key]: [] } };
    expect(ask(emptied).chosen).toEqual([]);
    const again = importForeignCharacter(JSON.parse(JSON.stringify(exportFoundry(resolve(emptied, reg)))), reg)!.character;
    expect(ask(again).chosen).toEqual([]);
  });
});
