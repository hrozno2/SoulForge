/**
 * Second reading of the body numbers (review 2026-12-29): two natural weapons of one name, what a form can neither hold
 * nor wear, the 2024 Circle of the Moon's Constitution saves in a form, and the 2014 Beast Master's companion.
 * What only the full 5e.tools content has runs with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import { formStats, type FormKind } from "./forms";
import type { ARegistry } from "./registry";
import { buildSheet } from "./sheet";

const character = (
  classes: [string, number][],
  o: { abilities?: Partial<Character["abilityBase"]>; items?: string[]; extras?: string[]; race?: string } = {},
): Character => ({
  ...newCharacter(),
  abilityMethod: "manual",
  abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...o.abilities },
  classes: classes.map(([classId, level]) => ({ classId, level })),
  race: o.race,
  extras: o.extras ?? [],
  inventory: (o.items ?? []).map((id, i) => ({ uid: `u${i}`, id, qty: 1, equipped: true, attuned: true }) as InvItem),
});
const form = (reg: ARegistry, ch: Character, beast: string, kind: FormKind) => formStats(resolve(ch, reg), reg.get(beast)!, kind);

describe("a form on the free rules", () => {
  const reg = loadContentSet("", "srd");
  it("neither holds a weapon nor wears armor: nothing of a Staff of Power counts, on the saves as on the armor class", () => {
    const wolf = (items: string[]) =>
      form(reg, character([["ID_5ET_CLASS_PHB_DRUID", 5]], { abilities: { wisdom: 16 }, items }), "ID_5ET_CREATURE_MM_WOLF", "wild shape");
    const staff = "ID_5ET_ITEM_DMG_STAFF_OF_POWER";
    expect(buildSheet(resolve(character([["ID_5ET_CLASS_PHB_DRUID", 5]], { items: [staff] }), reg)).abilities[0].save).toBe(2);
    expect(wolf([staff]).saves).toEqual(wolf([]).saves);
    expect(wolf([staff]).ac).toBe(wolf([]).ac);
    // A ring beside it still counts.
    expect(wolf([staff, "ID_5ET_ITEM_DMG_RING_OF_PROTECTION"]).saves.strength).toBe(wolf([]).saves.strength + 1);
  });
});

const root = process.env.SOULFORGE_RULES ?? "";
describe.skipIf(!root)("on the full 5e.tools content", { timeout: 200_000 }, () => {
  const reg = root ? loadContentSet(root.startsWith("/") ? root : `${homedir()}/.soulforge-test`, "5etools") : (undefined as never);

  it("a species' bite does not hide the Path of the Beast's", () => {
    const bites = (race: string) =>
      buildSheet(
        resolve(character([["ID_5ET_CLASS_PHB_BARBARIAN", 3]], { race, extras: ["ID_5ET_SF_TCE_BEAST_FORM_OF_THE_BEAST_31"] }), reg),
      )
        .attacksCarried.filter((a) => /^(?:bite|claws|tail)$/i.test(a.name))
        .map((a) => `${a.name} ${a.damage.slice(0, 3)} (${a.notes})`)
        .sort();
    const beast = ["Bite 1d8 (Form of the Beast)", "Claws 1d6 (Form of the Beast)", "Tail 1d8 (Form of the Beast)"];
    expect(bites("ID_5ET_RACE_VGM_LIZARDFOLK")).toEqual(["Bite 1d6 (Bite)", ...beast].sort());
    expect(bites("ID_5ET_RACE_PSA_NAGA")).toEqual(["Bite 1d4 (Natural Weapons)", ...beast].sort());
    expect(bites("ID_5ET_RACE_PHB_HUMAN")).toEqual(beast);
  });

  it("the 2024 Circle of the Moon adds Wisdom to Constitution saves in a form from level 6, and only in a form", () => {
    const con = (extras: string[], kind: FormKind = "wild shape") =>
      form(reg, character([["ID_5ET_CLASS_XPHB_DRUID", 6]], { abilities: { wisdom: 16 }, extras }), "ID_5ET_CREATURE_XMM_WOLF", kind).saves
        .constitution;
    const improved = ["ID_5ET_SF_XPHB_MOON_IMPROVED_CIRCLE_FORMS_62"];
    expect(con(improved)).toBe(con([]) + 3);
    expect(con(improved, "polymorph")).toBe(con([], "polymorph"));
    const sheet = buildSheet(resolve(character([["ID_5ET_CLASS_XPHB_DRUID", 6]], { abilities: { wisdom: 16 }, extras: improved }), reg));
    expect(sheet.abilities.find((a) => a.id === "constitution")!.save).toBe(0);
  });

  it("the 2014 Beast Master's Proficiency Bonus is on the beast's armor class, proficient skills and saves, and its hit points grow", () => {
    const companion = (level: number, beast: string) => {
      let ch = character([["ID_5ET_CLASS_PHB_RANGER", level]]);
      for (let i = 0; i < 3; i++)
        for (const s of resolve(ch, reg).slots) {
          const want = s.options.find((o) => o.id === "ID_5ET_SUBCLASS_PHB_RANGER_BEAST_MASTER" || o.id === beast);
          if (want && !s.chosen.length) ch = { ...ch, selections: { ...ch.selections, [s.key]: [want.id] } };
        }
      const f = form(reg, ch, beast, "companion");
      const skill = (n: string) => f.skills.find((x) => x.name === n)!.bonus;
      return [f.ac, f.hp, skill("perception"), skill("stealth"), skill("athletics"), f.saves.dexterity];
    };
    // MM Wolf: armor class 13, 11 hit points, Perception +3, Stealth +4, no save.
    expect(companion(3, "ID_5ET_CREATURE_MM_WOLF")).toEqual([13 + 2, 12, 3 + 2, 4 + 2, 1, 2]);
    expect(companion(9, "ID_5ET_CREATURE_MM_WOLF")).toEqual([13 + 4, 36, 3 + 4, 4 + 4, 1, 2]);
    // The same wolf as anyone else's companion has its stat block's numbers.
    const f = form(reg, character([["ID_5ET_CLASS_PHB_FIGHTER", 9]]), "ID_5ET_CREATURE_MM_WOLF", "companion");
    expect([f.ac, f.hp, f.skills.find((x) => x.name === "stealth")!.bonus]).toEqual([13, 11, 4]);
  });
});
