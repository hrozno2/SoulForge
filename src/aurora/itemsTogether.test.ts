/**
 * Items worn together, and items that wait for attunement (last fix round, December 2026): the same item from two books
 * gives everything once, two items that set a score give the better one, a weapon is plain until attuned, and a suit
 * that does not count says nothing about Stealth. On the bundled free rules, so it runs in CI; the items of the other
 * books run with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet, stealthDisadvantage } from "./sheet";

type Item = string | (Partial<InvItem> & { id: string });
const look = (reg: ARegistry, items: Item[], abilities: Partial<Character["abilityBase"]> = {}) => {
  const ch: Character = {
    ...newCharacter(),
    abilityMethod: "manual",
    abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...abilities },
    classes: [{ classId: "ID_5ET_CLASS_PHB_FIGHTER", level: 5 }],
    inventory: items.map((x, i) => {
      const given = typeof x === "string" ? { id: x } : x;
      return { uid: `u${i}`, qty: 1, equipped: true, attuned: true, ...given, id: `ID_5ET_ITEM_${given.id}` } as InvItem;
    }),
  };
  const r = resolve(ch, reg);
  const sheet = buildSheet(r);
  const findings = checkCharacter(r, sheet, []).map((f) => `${f.rule}: ${f.detail}`);
  return { r, sheet, findings: findings.filter((f) => /^(?:Weapon|Armor class|Ability score|Skill|Saving throw|Attack)/.test(f)) };
};
const score = (reg: ARegistry, items: Item[], ability: string) => look(reg, items).sheet.abilities.find((a) => a.id === ability)!.score;

describe("on the bundled free rules", () => {
  const reg = loadContentSet("", "srd");

  it("two items that set a score give the better one, not their sum", () => {
    const { sheet, findings } = look(reg, ["DMG_GAUNTLETS_OF_OGRE_POWER", "DMG_BELT_OF_HILL_GIANT_STRENGTH"]);
    expect(sheet.abilities[0].score).toBe(21);
    expect(findings).toEqual([]);
  });
  it("the same item from both books gives its bonus once", () => {
    const both = (name: string) => [`DMG_${name}`, `XDMG_${name}`];
    expect(score(reg, both("IOUN_STONE_STRENGTH"), "strength")).toBe(12);
    expect(score(reg, both("BELT_OF_DWARVENKIND"), "constitution")).toBe(12);
    expect(look(reg, both("GLOVES_OF_THIEVERY")).sheet.skills.find((s) => s.name === "sleight of hand")!.bonus).toBe(5);
    const bow = look(reg, ["PHB_LONGBOW", ...both("BRACERS_OF_ARCHERY")]);
    expect(bow.sheet.attacks.find((a) => a.name === "Longbow")!.damage).toBe("1d8+2");
    expect(bow.findings).toEqual([]);
    // Different items still add up.
    expect(score(reg, ["DMG_IOUN_STONE_FORTITUDE", "DMG_BELT_OF_DWARVENKIND"], "constitution")).toBe(14);
  });
  it("the 2024 Ioun Stone of Fortitude raises Constitution alone", () => {
    expect(score(reg, ["XDMG_IOUN_STONE_FORTITUDE"], "constitution")).toBe(12);
    expect(score(reg, ["XDMG_IOUN_STONE_FORTITUDE"], "strength")).toBe(10);
  });
  it("a weapon that needs attunement is a plain weapon until attuned", () => {
    const line = (item: Item) => {
      const { sheet, findings } = look(reg, [item]);
      expect(findings).toEqual([]);
      return [sheet.attacks[0].bonus, sheet.attacks[0].damage];
    };
    for (const book of ["DMG", "XDMG"]) {
      expect(line({ id: `${book}_DEFENDER_LONGSWORD`, attuned: false })).toEqual([3, "1d8"]);
      expect(line(`${book}_DEFENDER_LONGSWORD`)).toEqual([6, "1d8+3"]);
      // One that asks for no attunement needs none.
      expect(line({ id: `${book}_1_LONGSWORD`, attuned: false })).toEqual([4, "1d8+1"]);
    }
  });
  it("of two suits, the magic of one that is not attuned does not make it the better one", () => {
    const { sheet } = look(reg, [{ id: "DMG_DEMON_ARMOR", attuned: false }, "DMG_1_PLATE_ARMOR"]);
    expect(sheet.ac.value).toBe(19);
    expect(look(reg, ["PHB_PLATE_ARMOR", "DMG_DEMON_ARMOR"]).sheet.ac.value).toBe(19);
  });
  it("a suit that does not count imposes nothing on Stealth", () => {
    expect(stealthDisadvantage(look(reg, ["DMG_3_LEATHER_ARMOR", "PHB_RING_MAIL"], { dexterity: 16 }).r)).toBeUndefined();
    expect(stealthDisadvantage(look(reg, ["PHB_LEATHER_ARMOR", "PHB_PLATE_ARMOR"]).r)).toBe("Plate Armor");
  });
  it("the 2024 Armor of Invulnerability gives the resistances its text names", () => {
    const { sheet } = look(reg, ["XDMG_ARMOR_OF_INVULNERABILITY"]);
    expect([...sheet.defenses.resistances].sort()).toEqual(["bludgeoning", "piercing", "slashing"]);
  });
  it("a bag of the player's own that works like a Bag of Holding holds its contents weightless", () => {
    const bag = {
      uid: "b",
      id: "",
      qty: 1,
      equipped: true,
      attuned: false,
      custom: { name: "Old sack", description: "Works like a Bag of Holding." },
    };
    const { r } = look(reg, []);
    const mail = { uid: "m", id: "ID_5ET_ITEM_PHB_CHAIN_MAIL", qty: 1, equipped: false, attuned: false, container: "b" };
    const load = (inventory: unknown[]) => buildSheet(resolve({ ...r.character, inventory: inventory as InvItem[] }, reg)).weight.carried;
    expect(load([bag, mail])).toBe(load([bag]));
  });
});

describe.skipIf(!process.env.SOULFORGE_RULES)("on every book", () => {
  const reg = process.env.SOULFORGE_RULES ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : undefined!;

  it("a Dragon Mask lets a wearer add Charisma, and takes nothing from one without any", () => {
    expect(look(reg, ["HOTDQ_BLACK_DRAGON_MASK"], { charisma: 8 }).sheet.ac.value).toBe(10);
    expect(look(reg, ["HOTDQ_BLACK_DRAGON_MASK"], { charisma: 14 }).sheet.ac.value).toBe(12);
  });
  it("two Luck Blades of different kinds are the same item", () => {
    const save = (items: Item[]) => look(reg, items).sheet.abilities[3].save;
    expect(save(["DMG_LUCK_BLADE_LONGSWORD", "DMG_LUCK_BLADE_SHORTSWORD"])).toBe(1);
  });
  it("a resistance the text gives and the data leaves out is given, one for a time is not", () => {
    const has = (id: string) => look(reg, [id]).sheet.defenses;
    expect(has("BGDIA_OBSIDIAN_FLINT_DRAGON_PLATE").resistances).toEqual(["poison"]);
    expect(has("BGDIA_SHIELD_OF_THE_HIDDEN_LORD").resistances).toEqual(["fire"]);
    expect(has("FRAIF_CROWN_OF_HORNS").immunities).toEqual(["necrotic"]);
    for (const id of ["DMG_POTION_OF_INVULNERABILITY", "DMG_SHIELD_OF_MISSILE_ATTRACTION", "BGG_NIMBUS_CORONET"])
      expect(has(id), id).toMatchObject({ resistances: [], immunities: [] });
  });
});
