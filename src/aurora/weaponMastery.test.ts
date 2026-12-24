/**
 * 2024 Weapon Mastery is limited by the class's own wording (audit 2026-12, findings 10, 57 and 68). Every class was
 * offered every weapon: a Barbarian mastered the Longbow ("Simple or Martial Melee weapons"), a Rogue the Greatsword
 * ("weapons ... with which you have proficiency": Simple weapons and Martial weapons with Finesse or Light), and the
 * rules check accepted both. On the bundled free rules (SRD 5.2), so CI covers it.
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isModern } from "./edition";
import { buildSheet } from "./sheet";
import { checkCharacter } from "./rulesCheck";
import { autoFill } from "./autofill";
import { loadContentSet } from "../engine/testContent";

const reg = loadContentSet("", "srd");
const make = (name: string, level = 1): Character => ({
  ...newCharacter(),
  classes: [{ classId: reg.ofType("Class").find((c) => c.name === name && isModern(c))!.id, level }],
  abilityBase: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
});
const masteries = (ch: Character) => resolve(ch, reg).slots.filter((s) => /^Weapon Mastery/.test(s.rule.name));
const open = (ch: Character) =>
  masteries(ch)[0]
    .options.filter((o) => !masteries(ch)[0].blocked.has(o.id))
    .map((o) => o.name.replace(/ \(.*/, ""));
const id = (weapon: string) =>
  reg.ofType("Class Feature").find((e) => e.supports.includes("Weapon Mastery") && e.name.startsWith(`${weapon} (`))!.id;
const withPicks = (ch: Character, weapons: string[]): Character => ({
  ...ch,
  selections: { ...ch.selections, [masteries(ch)[0].key]: weapons.map(id) },
});
const said = (ch: Character) => {
  const r = resolve(ch, reg);
  return checkCharacter(r, buildSheet(r), [])
    .filter((f) => /Weapon Mastery/.test(f.detail))
    .map((f) => `${f.rule}: ${f.detail}`);
};

describe("2024 Weapon Mastery by class", () => {
  it("a Barbarian is offered Simple and Martial Melee weapons only", () => {
    const list = open(make("Barbarian"));
    for (const w of ["Greataxe", "Handaxe", "Club", "Javelin", "Maul", "Dagger"]) expect(list, w).toContain(w);
    for (const w of ["Longbow", "Shortbow", "Blowgun", "Dart", "Sling", "Heavy Crossbow", "Light Crossbow", "Hand Crossbow"])
      expect(list, w).not.toContain(w);
  });
  it("a Rogue is offered the weapons it is trained with", () => {
    const list = open(make("Rogue"));
    for (const w of ["Dagger", "Shortbow", "Club", "Rapier", "Shortsword", "Scimitar", "Hand Crossbow", "Whip"])
      expect(list, w).toContain(w);
    for (const w of ["Greatsword", "Maul", "Longbow", "Flail", "Longsword", "Heavy Crossbow", "Battleaxe"])
      expect(list, w).not.toContain(w);
  });
  it("a Fighter, Paladin and Ranger are offered every Simple and Martial weapon of the Player's Handbook", () => {
    for (const c of ["Fighter", "Paladin", "Ranger"]) {
      const list = open(make(c));
      for (const w of ["Longbow", "Greatsword", "Dagger", "Sling", "Musket", "Pistol", "Lance"]) expect(list, `${c} ${w}`).toContain(w);
    }
  });
  it("picks made for a character are legal ones", () => {
    for (const c of ["Barbarian", "Rogue", "Fighter", "Paladin", "Ranger"]) {
      const ch = autoFill(make(c, 10), reg);
      for (const s of masteries(ch)) {
        expect(s.chosen.length, c).toBe(s.rule.number);
        expect(
          s.chosen.filter((x) => s.blocked.has(x)),
          c,
        ).toEqual([]);
      }
      expect(said(ch), c).toEqual([]);
    }
  });
  it("the rules check names an illegal mastery an existing character holds, and keeps it", () => {
    const barbarian = withPicks(make("Barbarian"), ["Longbow", "Greataxe"]);
    expect(said(barbarian)).toEqual(["A pick its choice does not offer: Weapon Mastery (Barbarian 1): Longbow (Slow)"]);
    const rogue = withPicks(make("Rogue"), ["Greatsword", "Dagger"]);
    expect(said(rogue)).toEqual(["A choice does not meet its requirements: Weapon Mastery (Rogue 1): Greatsword (Graze)"]);
    for (const ch of [barbarian, rogue]) expect(masteries(ch)[0].chosen).toHaveLength(2);
    expect(said(withPicks(make("Barbarian"), ["Handaxe", "Greataxe"]))).toEqual([]);
    expect(said(withPicks(make("Rogue"), ["Shortbow", "Dagger"]))).toEqual([]);
  });
  it("a mastery taken at one level is not offered again at a later one", () => {
    const ch = autoFill(make("Fighter", 4), reg);
    const [first, second] = masteries(ch);
    expect(second.blocked.has(first.chosen[0])).toBe(true);
  });
});
