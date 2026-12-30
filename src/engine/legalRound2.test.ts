/**
 * Second reading of the "legal" fixes (review of 2026-12-28): what the first round closed too much of, or lost.
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { attunedItems, resolve } from "../aurora/engine";
import { isModern } from "../aurora/edition";
import { buildSheet } from "../aurora/sheet";
import { checkCharacter, noPlaceKeys, repeatedPicks } from "../aurora/rulesCheck";
import { autoFill } from "../aurora/autofill";
import { migrateToFiveTools } from "./migrate";
import { loadContentSet, loadTestContent } from "./testContent";

const C = process.env.SOULFORGE_RULES;

describe("what the first round of legal fixes touched too much", () => {
  const reg = loadContentSet("", "srd");
  const cls = (name: string) => reg.ofType("Class").find((c) => c.name === name && !isModern(c))!.id;

  it("a 2014 Rogue's Expertise at 6th level is two more skills, as at 1st", () => {
    // PHB 2014 p.96: "At 6th level, you can choose two more of your proficiencies (in skills or with thieves' tools)".
    const ch: Character = { ...newCharacter(), classes: [{ classId: cls("Rogue"), level: 6 }] };
    const sets = resolve(ch, reg).slots.filter((s) => /^Expertise: expertise/.test(s.rule.name));
    expect(sets).toHaveLength(2);
    const twoSkills = sets.map((s) => s.options.find((o) => /_OPTION_1$/.test(o.id))!.id);
    const one = { ...ch, selections: { [sets[0].key]: [twoSkills[0]] } };
    expect(
      resolve(one, reg)
        .slots.find((s) => s.key === sets[1].key)!
        .blocked.has(twoSkills[1]),
    ).toBe(false);
    const r = resolve({ ...one, selections: { ...one.selections, [sets[1].key]: [twoSkills[1]] } }, reg);
    expect(checkCharacter(r, buildSheet(r), []).filter((f) => /repeats something/.test(f.rule))).toEqual([]);
  });

  it("a named or +2 sword a file marks attuned is attuned, a plain one is not", () => {
    const sword = reg.ofType("Weapon").find((e) => e.name === "Longsword")!.id;
    const item = { id: sword, qty: 1, equipped: true, attuned: true };
    const inventory = [
      { ...item, uid: "a" },
      { ...item, uid: "b", label: "Requital" },
      { ...item, uid: "c", magic: 2 },
    ];
    expect(attunedItems({ ...newCharacter(), inventory }, reg).map((i) => i.uid)).toEqual(["b", "c"]);
  });
});

describe.skipIf(!C)("a 2014 Dragonborn moved from Aurora's content", () => {
  it("keeps its dragon and that dragon's resistance", () => {
    const both = loadTestContent(C!);
    const five = loadContentSet(C!, "5etools");
    const fighter = both.ofType("Class").find((c) => c.name === "Fighter" && !isModern(c) && c.origin !== "5etools")!.id;
    const ch: Character = { ...newCharacter(), race: "ID_RACE_DRAGONBORN", classes: [{ classId: fighter, level: 1 }] };
    const s = resolve(ch, both).slots.find((x) => x.options.some((o) => o.name === "Draconic Ancestry (Red)"))!;
    for (const [dragon, damage] of [
      ["Red", "Fire"],
      ["Bronze", "Lightning"],
      ["White", "Cold"],
    ]) {
      const id = s.options.find((o) => o.name === `Draconic Ancestry (${dragon})`)!.id;
      const moved = resolve(migrateToFiveTools({ ...ch, selections: { [s.key]: [id] } }, both, five).ch, five);
      const picked = (name: RegExp) => moved.slots.find((x) => name.test(x.rule.name))!.chosen;
      expect(picked(/^Damage resistance/)).toEqual([`ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${damage.toUpperCase()}`]);
      expect(five.get(picked(/^Draconic Ancestry: dragon/)[0])!.name).toBe(`${dragon} (${damage})`);
    }
  }, 600000);
});

it("the auto-fill spends no increase on a score at its maximum", () => {
  const reg = loadContentSet("", "srd");
  const fighter = reg.ofType("Class").find((c) => c.name === "Fighter" && !isModern(c))!;
  const base = newCharacter();
  const start: Character = {
    ...base,
    abilityBase: { ...base.abilityBase, strength: 16 },
    classes: [{ ...base.classes[0], classId: fighter.id, level: 20 }],
  };
  const ch = autoFill(start, reg, (_slot, name) => (name === "Ability Score Improvement" ? 200 : /Strength/.test(name) ? 50 : 0));
  const picks = Object.values(ch.selections).flat();
  expect(picks.filter((id) => /^ID_5ET_ASI_\d_str/.test(id))).toHaveLength(2);
});

describe.skipIf(!C)("a choice's default", () => {
  it.each(["Clockwork Soul", "Aberrant Mind"])("is the version of the choice's own edition (Tasha's %s)", (origin) => {
    // Aurora has one 8th additional spell for both Sorcerers, with Tasha's Summon Construct as its default: a 2024
    // Sorcerer held a 2014 spell nobody had picked, and the rules check flagged it (gates, 2026-12-30).
    const reg = loadContentSet(C!, "aurora");
    for (const modern of [false, true]) {
      const sorcerer = reg.ofType("Class").find((c) => c.name === "Sorcerer" && isModern(c) === modern)!;
      const base = newCharacter();
      const start: Character = { ...base, classes: [{ ...base.classes[0], classId: sorcerer.id, level: 9 }] };
      const at = resolve(start, reg).slots.find((s) => s.options.some((o) => o.name === origin && /Tasha/.test(o.source)))!;
      const id = at.options.find((o) => o.name === origin && /Tasha/.test(o.source))!.id;
      const r = resolve({ ...start, selections: { [at.key]: [id] } }, reg);
      const eighth = r.slots.filter((s) => /^8th Additional Spell/.test(s.rule.name));
      expect(eighth.map((s) => s.defaulted)).toEqual([true]);
      const spell = reg.get(eighth[0].chosen[0])!;
      expect([spell.name, isModern(spell)]).toEqual([expect.stringMatching(/^Summon /), modern]);
      expect(eighth[0].blocked.has(spell.id)).toBe(false);
      expect(eighth[0].options.map((o) => o.id)).toContain(spell.id);
    }
  });
});

describe.skipIf(!C)("a filled-in character", () => {
  // An increase is no thing had once: two feats may each raise Intelligence. The auto-fill counted it as one, so a Wizard
  // whose earlier feats had raised the other abilities was left with Intelligence and Wisdom for Resilient, both of them
  // saves a Wizard has (level 20 batch, 2026-12-30).
  const filledWizard = (feats: string[], raise: RegExp) => {
    const reg = loadContentSet(C!, "5etools");
    const wizard = reg.ofType("Class").find((c) => c.name === "Wizard" && !isModern(c))!;
    const base = newCharacter();
    const start: Character = { ...base, classes: [{ ...base.classes[0], classId: wizard.id, level: 20 }] };
    const ch = autoFill(start, reg, (_slot, name) => {
      const at = feats.indexOf(name);
      return at >= 0 ? 300 - at : raise.test(name) ? 150 : 0;
    });
    const r = resolve(ch, reg);
    expect(feats.filter((f) => !r.active.some((a) => a.el.name === f))).toEqual([]);
    return { ch, r, reg };
  };

  it("raises one ability through several feats, and each of them counts", () => {
    const { ch, r, reg } = filledWizard(["Observant", "Skill Expert", "Telekinetic"], /^\+1 Intelligence/);
    const holders = r.slots.filter((s) => s.chosen.includes("ID_5ET_ASIONE_1_int"));
    expect(holders.map((s) => s.owner.name)).toEqual(expect.arrayContaining(["Observant", "Skill Expert", "Telekinetic"]));
    const int = (c: Character) => buildSheet(resolve(c, reg)).abilities.find((a) => a.id === "intelligence")!.score;
    const less = { ...ch, selections: { ...ch.selections, [holders[0].key]: [] } };
    expect(int(ch) - int(less)).toBe(1);
  });

  it("takes no Resilient for a saving throw it has, though its feats raised every other ability", () => {
    const { r } = filledWizard(
      ["Athlete", "Skill Expert", "Telekinetic", "Crusher", "Resilient"],
      /^\+1 (Strength|Dexterity|Charisma|Constitution)/,
    );
    expect(r.slots.flatMap((s) => repeatedPicks(r, s))).toEqual([]);
  });

  it("has no pick left behind by a choice that a later pick took away", () => {
    // Zendikar's Merfolk asks a language until one of its creeds, with languages of its own, is chosen.
    const reg = loadContentSet(C!, "5etools");
    const start: Character = { ...newCharacter(), race: "ID_5ET_RACE_PSZ_MERFOLK" };
    for (let seed = 1; seed <= 12; seed++) {
      let x = seed * 7919;
      const ch = autoFill(start, reg, () => (x = (x * 16807) % 2147483647) / 2147483647);
      expect(noPlaceKeys(ch, resolve(ch, reg)), `seed ${seed}`).toEqual([]);
    }
    // A pick the character came with is the player's: it stays, for the rules check to name.
    const mine = { ...start, selections: { "ID_5ET_RACE_PSZ_MERFOLK#gone": ["ID_5ET_LANGUAGE_HALFLING"] } };
    expect(autoFill(mine, reg).selections["ID_5ET_RACE_PSZ_MERFOLK#gone"]).toEqual(["ID_5ET_LANGUAGE_HALFLING"]);
  });
});
