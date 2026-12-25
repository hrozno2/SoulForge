/**
 * An option is had once whichever edition's version it is. PHB 2014 p.72: "You can't take a Fighting Style option
 * more than once, even if you later get to choose again". The 2014 rules have a Fighting Style as an option of a
 * feature and the 2024 rules as a feat, so neither closed the other: a Fighter (2014) and Paladin (2024) took Archery
 * twice and shot at +4 (full check 2026-12-25, seed 788950084, one of 1,000 random characters on the free rules).
 */
import { describe, expect, it } from "vitest";
import { sameOption } from "./editionPolicy";
import { loadContentSet } from "./testContent";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { autoFill } from "../aurora/autofill";
import { repeatedPicks } from "../aurora/rulesCheck";

const reg = loadContentSet("", "srd");
const FIGHTER = "ID_5ET_CLASS_PHB_FIGHTER";
const PALADIN = "ID_5ET_CLASS_XPHB_PALADIN";
const A14 = "ID_5ET_OPT_PHB_ARCHERY";
const A24 = "ID_5ET_FEAT_XPHB_ARCHERY";
const D24 = "ID_5ET_FEAT_XPHB_DEFENSE";
const of = (classes: [string, number][], selections: Character["selections"] = {}): Character => ({
  ...newCharacter(),
  abilityMethod: "manual",
  abilityBase: { strength: 15, dexterity: 15, constitution: 12, intelligence: 8, wisdom: 13, charisma: 14 },
  classes: classes.map(([classId, level]) => ({ classId, level })),
  selections,
});
const slotWith = (ch: Character, id: string, root: string) => {
  const s = resolve(ch, reg).slots.find((x) => x.root === `class:${root}` && x.options.some((o) => o.id === id));
  if (!s) throw new Error(`no choice of ${root} offers ${id}`);
  return s;
};

describe("a Fighting Style is had once across the editions", () => {
  const mixed: [string, number][] = [
    [FIGHTER, 1],
    [PALADIN, 2],
  ];
  it("the 2024 feat is closed once the 2014 option is taken, and the other way round", () => {
    const first = slotWith(of(mixed), A14, FIGHTER);
    const second = slotWith(of(mixed), A24, PALADIN);
    const later = slotWith(of(mixed, { [first.key]: [A14] }), A24, PALADIN);
    expect(later.blocked.has(A24)).toBe(true);
    expect(later.whyBlocked?.(A24)).toBe("you already have this");
    expect(later.blocked.has(D24)).toBe(false);
    expect(slotWith(of(mixed, { [second.key]: [A24] }), A14, FIGHTER).blocked.has(A14)).toBe(true);
    // Its own pick stays open.
    expect(first.blocked.has(A14)).toBe(false);
  });
  it("a file that holds both is named by the rules check's repeat rule", () => {
    const first = slotWith(of(mixed), A14, FIGHTER);
    const second = slotWith(of(mixed), A24, PALADIN);
    const r = resolve(of(mixed, { [first.key]: [A14], [second.key]: [A24] }), reg);
    expect(r.slots.flatMap((s) => repeatedPicks(r, s))).toEqual([expect.stringMatching(/Archery \(already chosen in /)]);
  });
  it("auto-fill takes another style, however much it prefers Archery", () => {
    const ch = autoFill(of(mixed), reg, (_s, o) => (o === "Archery" ? 50 : 0));
    const picks = Object.values(ch.selections).flat();
    expect(picks.filter((id) => id === A14 || id === A24)).toHaveLength(1);
  });
});

describe("sameOption", () => {
  const same = (a: string, b: string) => sameOption(reg.get(a)!, reg.get(b)!);
  it("one invocation in two editions is one option", () => {
    expect(same("ID_5ET_OPT_PHB_DEVIL_S_SIGHT", "ID_5ET_OPT_XPHB_DEVIL_S_SIGHT")).toBe(true);
    expect(same(A14, D24)).toBe(false);
  });
  it("what may be taken again stays open (the 2024 Agonizing Blast: 'more than once')", () => {
    expect(same("ID_5ET_OPT_PHB_AGONIZING_BLAST", "ID_5ET_OPT_XPHB_AGONIZING_BLAST")).toBe(false);
    expect(same("ID_5ET_OPT_XPHB_AGONIZING_BLAST", "ID_5ET_OPT_XPHB_AGONIZING_BLAST_2")).toBe(false);
  });
});
