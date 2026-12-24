/**
 * Illegal states the rules check must name (audit 2026-12, findings 12, 21, 31, 69 and 95): a hit point roll no die
 * can give, more attuned items than the limit, a shield without training, and one option of a feature (a Fighting
 * Style, an invocation) held by two choices. On the bundled free rules, so CI covers it. An existing character keeps
 * everything: the state is reported, never removed.
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isModern } from "./edition";
import { buildSheet } from "./sheet";
import { checkCharacter } from "./rulesCheck";
import { applyFix } from "./findingFix";
import { autoFill } from "./autofill";
import { loadContentSet } from "../engine/testContent";

const reg = loadContentSet("", "srd");
const cls = (name: string, modern: boolean) => reg.ofType("Class").find((c) => c.name === name && isModern(c) === modern)!;
const make = (name: string, modern: boolean, level: number): Character => ({
  ...newCharacter(),
  classes: [{ classId: cls(name, modern).id, level }],
  abilityBase: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
});
const check = (ch: Character) => {
  const r = resolve(ch, reg);
  const sheet = buildSheet(r);
  return { r, sheet, findings: checkCharacter(r, sheet, []) };
};
const said = (ch: Character, rule: RegExp) =>
  check(ch)
    .findings.filter((f) => rule.test(f.rule))
    .map((f) => `${f.rule}: ${f.detail}`);
const item = (name: string) => {
  const el = reg.all().find((e) => e.name === name && /^(Magic Item|Item|Armor|Weapon)$/.test(e.type))!;
  return { uid: el.id, id: el.id, qty: 1, equipped: true, attuned: true };
};

describe("hit point rolls are one throw of the level's die", () => {
  for (const modern of [false, true])
    it(`a ${modern ? 2024 : 2014} Wizard's roll of 7 or 40 on a d6 is reported, 1 to 6 is not`, () => {
      const ch = { ...make("Wizard", modern, 5), hpMode: "roll" as const };
      expect(said({ ...ch, hpRolls: { "2": 6, "3": 1, "4": 3, "5": 6 } }, /^Hit point roll/)).toEqual([]);
      expect(said({ ...ch, hpRolls: { "2": 7, "3": 1, "4": 3, "5": 6 } }, /^Hit point roll/)).toEqual([
        "Hit point roll: level 2 (Wizard): 7 rolled on a d6, which gives 1 to 6",
      ]);
      expect(said({ ...ch, hpRolls: { "2": 40, "3": 40, "4": 40, "5": 40 } }, /^Hit point roll/)).toHaveLength(4);
      // The character is kept as it is: the rolls stay in the file and on the sheet.
      expect(check({ ...ch, hpRolls: { "2": 40 } }).r.character.hpRolls["2"]).toBe(40);
    });
  it("average hit points are never a roll", () => {
    expect(said({ ...make("Wizard", true, 5), hpMode: "average", hpRolls: { "2": 40 } }, /^Hit point roll/)).toEqual([]);
  });
});

describe("attunement and shields", () => {
  const five = ["Ring of Protection", "Cloak of Protection", "Amulet of Health", "Gauntlets of Ogre Power", "Bracers of Defense"];
  for (const modern of [false, true])
    it(`${modern ? 2024 : 2014}: three attuned items pass, a fourth is reported and nothing is taken away`, () => {
      const ch = make("Fighter", modern, 3);
      expect(said({ ...ch, inventory: five.slice(0, 3).map(item) }, /^Attuned to more/)).toEqual([]);
      const over = { ...ch, inventory: five.map(item) };
      const { sheet, r } = check(over);
      expect(sheet.attunement).toEqual({ current: 5, max: 3 });
      expect(said(over, /^Attuned to more/)).toEqual([
        `Attuned to more items than allowed: 5 of 3: ${five.join(", ")}; end the attunement to 2`,
      ]);
      expect(r.character.inventory.filter((i) => i.attuned)).toHaveLength(5);
    });
  for (const modern of [false, true])
    it(`${modern ? 2024 : 2014}: a shield needs training like any armor`, () => {
      const shield = { ...item("Shield"), attuned: false };
      expect(said({ ...make("Wizard", modern, 1), inventory: [shield] }, /^Wearing armor without training/)).toEqual([
        "Wearing armor without training: Shield (shield)",
      ]);
      expect(said({ ...make("Fighter", modern, 1), inventory: [shield] }, /^Wearing armor without training/)).toEqual([]);
    });
});

describe("an option of a feature is taken once", () => {
  const REPEAT = /^A choice repeats something/;
  it("a Champion's second Fighting Style cannot be the first again", () => {
    const ch = autoFill(make("Fighter", false, 10), reg);
    const styles = resolve(ch, reg).slots.filter((s) => s.rule.name === "Fighting Style");
    expect(styles).toHaveLength(2);
    // The picker: the first choice's style is closed in the second.
    expect(styles[1].blocked.has(styles[0].chosen[0])).toBe(true);
    expect(styles[1].whyBlocked?.(styles[0].chosen[0])).toBe("you already have this");
    expect(said(ch, REPEAT)).toEqual([]);
    // A file that holds it twice: kept, reported, and the fix opens the later choice again.
    const twice = { ...ch, selections: { ...ch.selections, [styles[1].key]: [...styles[0].chosen] } };
    const found = check(twice).findings.filter((f) => REPEAT.test(f.rule));
    const name = reg.get(styles[0].chosen[0])!.name;
    expect(found.map((f) => f.detail)).toEqual([`Fighting Style: ${name} (already chosen in Fighting Style at level 1); choose another`]);
    expect(resolve(twice, reg).slots.find((s) => s.key === styles[1].key)!.chosen).toEqual(styles[0].chosen);
    const fixed = applyFix(twice, found[0].fix!);
    expect(fixed.selections[styles[1].key] ?? []).toEqual([]);
    expect(fixed.selections[styles[0].key]).toEqual(styles[0].chosen);
  });
  for (const modern of [false, true])
    it(`a ${modern ? 2024 : 2014} Warlock's invocation in a later choice, or twice in one, is reported`, () => {
      const ch = autoFill(make("Warlock", modern, 5), reg);
      const inv = resolve(ch, reg).slots.filter((s) => s.rule.name === "Eldritch Invocations");
      const [first, last] = [inv[0], inv[inv.length - 1]];
      expect(said(ch, REPEAT)).toEqual([]);
      expect(last.blocked.has(first.chosen[0])).toBe(true);
      const later = { ...ch, selections: { ...ch.selections, [last.key]: [first.chosen[0], ...last.chosen.slice(1)] } };
      expect(said(later, REPEAT)).toHaveLength(1);
      const two = inv.find((s) => s.rule.number > 1)!;
      const same = { ...ch, selections: { ...ch.selections, [two.key]: [two.chosen[0], two.chosen[0]] } };
      expect(said(same, REPEAT).join()).toContain("(twice in this choice)");
    });
});

describe("a spell added to a spellbook is never a cantrip", () => {
  it("an Evoker's Evocation Savant offers level 1 and 2 spells only, and a saved cantrip there is reported", () => {
    const ch = autoFill(make("Wizard", true, 3), reg, (_slot, opt) => (/evoker/i.test(opt) ? 5 : 0));
    const savant = resolve(ch, reg).slots.filter((s) => s.rule.name === "Evoker spell");
    expect(savant).toHaveLength(2);
    for (const s of savant) {
      expect(s.options.length).toBeGreaterThan(4);
      expect(s.options.filter((o) => o.setters.level?.value === "0").map((o) => o.name)).toEqual([]);
      expect(s.chosen.map((id) => reg.get(id)!.setters.level?.value === "0")).toEqual([false]);
    }
    const wizard = check(ch).sheet.casting.find((l) => l.name === "Wizard")!;
    expect(wizard.cantripsKnown).toHaveLength(3);
    // A file from before: the cantrip stays on the character and the check names it.
    const bolt = reg.ofType("Spell").find((e) => e.name === "Fire Bolt" && isModern(e))!;
    const old = { ...ch, selections: { ...ch.selections, [savant[0].key]: [bolt.id] } };
    expect(resolve(old, reg).spellPicks.some((p) => p.id === bolt.id)).toBe(true);
    expect(said(old, /^A pick its choice does not offer/)).toEqual(["A pick its choice does not offer: Evoker spell: Fire Bolt"]);
  });
});

describe("a feat or an increase is taken once", () => {
  it("one feat held by two choices is reported, with the later choice to clear", () => {
    const ch = autoFill(make("Fighter", true, 8), reg);
    const feats = resolve(ch, reg).slots.filter((s) => /^Ability Score Improvement or feat/.test(s.rule.name));
    expect(feats.length).toBe(3);
    expect(said(ch, /^Same feat twice/)).toEqual([]);
    const grappler = reg.ofType("Feat").find((e) => e.name === "Grappler" && isModern(e))!;
    const twice = { ...ch, selections: { ...ch.selections, [feats[0].key]: [grappler.id], [feats[1].key]: [grappler.id] } };
    const found = check(twice).findings.filter((f) => /^Same feat twice/.test(f.rule));
    expect(found.map((f) => f.detail)).toEqual([
      "Grappler: chosen in Ability Score Improvement or feat (level 4) and Ability Score Improvement or feat (level 6); it counts once",
    ]);
    // Nothing is dropped: both choices still hold it; the fix clears the later one.
    expect(resolve(twice, reg).slots.filter((s) => s.chosen.includes(grappler.id))).toHaveLength(2);
    const fixed = applyFix(twice, found[0].fix!);
    expect(fixed.selections[feats[0].key]).toEqual([grappler.id]);
    expect(fixed.selections[feats[1].key] ?? []).toEqual([]);
  });
  it("a Half-Elf's two +1s on one score are reported; on two scores they are not", () => {
    const half = reg.all().find((e) => e.type === "Race" && e.name === "Half-Elf")!;
    const ch = autoFill({ ...make("Fighter", false, 1), race: half.id }, reg);
    const s = resolve(ch, reg).slots.find((x) => x.rule.type === "Ability Score Improvement" && x.rule.number === 2 && x.root === "race")!;
    expect(new Set(s.chosen).size).toBe(2);
    expect(said(ch, /^Increases of one choice/)).toEqual([]);
    const str = s.options.find((o) => o.name === "+1 Strength")!.id;
    const both = { ...ch, selections: { ...ch.selections, [s.key]: [str, str] } };
    expect(said(both, /^Increases of one choice/)).toEqual([
      `Increases of one choice on the same ability: ${s.rule.name}: +1 Strength and +1 Strength; each increase goes to a different score`,
    ]);
    expect(check(both).sheet.abilities.find((a) => a.id === "strength")!.score).toBe(17);
  });
});
