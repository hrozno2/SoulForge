/**
 * What single magic items do to the numbers of the sheet, on both content sets: a dragon mask's immunity, initiative,
 * a weapon wielded with Charisma, death saving throws, the Hammer of Thunderbolts, attacks an item gives, and a
 * proficiency its bearer picks (January 2027). Runs with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

type Item = string | (Partial<InvItem> & { id: string });
const ABILITIES = { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 };
/** One set's ids, by short names, and a character that has items of it. */
const world = (reg: ARegistry, ids: Record<string, string>) => {
  const id = (x: string) => (x.startsWith("ID_") ? x : (ids[x] ?? `ID_5ET_ITEM_${x}`));
  const person = (items: Item[], { race, cls = "fighter", level = 1, ...more }: Record<string, unknown> = {}) =>
    ({
      ...newCharacter(),
      abilityMethod: "manual",
      abilityBase: { ...ABILITIES, ...more },
      classes: [{ classId: id(cls as string), level }],
      race: race ? id(race as string) : undefined,
      inventory: items.map((x, i) => {
        const given = typeof x === "string" ? { id: x } : x;
        return { uid: `u${i}`, qty: 1, equipped: true, attuned: true, ...given, id: id(given.id) };
      }),
    }) as Character;
  const findings = (ch: Character) => {
    const r = resolve(ch, reg);
    return checkCharacter(r, buildSheet(r), []).map((f) => `${f.rule}: ${f.detail}`);
  };
  /** The character resolved; the rules check finds nothing the items brought. */
  const look = (items: Item[], who: Record<string, unknown> = {}) => {
    for (const x of items) expect(reg.get(id(typeof x === "string" ? x : x.id)), JSON.stringify(x)).toBeTruthy();
    const ch = person(items, who);
    const r = resolve(ch, reg);
    const bare = new Set(findings(person([], who)));
    // An Aurora shield that is a "Magic Item" is no armor to the check's own table (as before these tests).
    const known = reg.get("ID_WOTC_PHB_CLASS_FIGHTER") ? /attun|^Armor class: 14 with no armor/i : /attun/i;
    expect(findings(ch).filter((f) => !bare.has(f) && !known.test(f))).toEqual([]);
    return { r, sheet: buildSheet(r) };
  };
  return { reg, id, person, look };
};
const C = process.env.SOULFORGE_RULES;
const FOLDER = `${homedir()}/.soulforge-test`;
const load = (set: "5etools" | "aurora") =>
  set === "5etools"
    ? world(loadContentSet(FOLDER, "5etools"), {
        fighter: "ID_5ET_CLASS_PHB_FIGHTER",
        fighter24: "ID_5ET_CLASS_XPHB_FIGHTER",
        paladin: "ID_5ET_CLASS_PHB_PALADIN",
        paladin24: "ID_5ET_CLASS_XPHB_PALADIN",
        human: "ID_5ET_RACE_PHB_HUMAN",
        tiefling: "ID_5ET_RACE_PHB_TIEFLING",
        redMask: "ID_5ET_ITEM_ROTOS_RED_DRAGON_MASK",
        blueMask: "ID_5ET_ITEM_ROTOS_BLUE_DRAGON_MASK",
        queenMask: "ID_5ET_ITEM_ROT_MASK_OF_THE_DRAGON_QUEEN",
        fireRing: "ID_5ET_ITEM_DMG_RING_OF_FIRE_RESISTANCE",
        silverShield: "ID_5ET_ITEM_COS_SHIELD_OF_THE_SILVER_DRAGON",
        harkonsBite: "ID_5ET_ITEM_VRGR_HARKON_S_BITE",
        luckstone: "ID_5ET_ITEM_DMG_STONE_OF_GOOD_LUCK",
        kas: "ID_5ET_ITEM_DMG_SWORD_OF_KAS",
        kas24: "ID_5ET_ITEM_XDMG_SWORD_OF_KAS",
        sentinelShield: "ID_5ET_ITEM_DMG_SENTINEL_SHIELD",
        rodOfAlertness: "ID_5ET_ITEM_DMG_ROD_OF_ALERTNESS",
        snicker: "ID_5ET_ITEM_WBTW_SNICKER_SNACK",
      })
    : world(loadContentSet(FOLDER, "aurora"), {
        fighter: "ID_WOTC_PHB_CLASS_FIGHTER",
        fighter24: "ID_WOTC_PHB24_CLASS_FIGHTER",
        paladin: "ID_WOTC_PHB_CLASS_PALADIN",
        paladin24: "ID_WOTC_PHB24_CLASS_PALADIN",
        human: "ID_RACE_HUMAN",
        tiefling: "ID_RACE_TIEFLING",
        redMask: "ID_WOTC_HOTDQ_MAGIC_ITEM_RED_DRAGON_MASK",
        blueMask: "ID_WOTC_HOTDQ_MAGIC_ITEM_BLUE_DRAGON_MASK",
        queenMask: "ID_WOTC_ROT_MAGIC_ITEM_MASK_OF_THE_DRAGON_QUEEN",
        fireRing: "ID_WOTC_DMG_MAGIC_ITEM_RING_OF_RESISTANCE_FIRE",
        silverShield: "ID_WOTC_COS_MAGIC_ITEM_SHIELD_OF_THE_SILVER_DRAGON",
        harkonsBite: "ID_WOTC_VRGTR_MAGIC_ITEM_HARKONS_BITE",
        luckstone: "ID_WOTC_DMG_MAGIC_ITEM_STONE_OF_GOOD_LUCK",
        kas: "ID_WOTC_DMG_MAGIC_ITEM_SWORD_OF_KAS",
        kas24: "ID_WOTC_DMG24_MAGIC_ITEM_SWORD_OF_KAS",
        sentinelShield: "ID_WOTC_DMG_MAGIC_ITEM_SENTINEL_SHIELD",
        rodOfAlertness: "ID_WOTC_DMG_MAGIC_ITEM_ROD_OF_ALERTNESS",
        snicker: "ID_WOTC_WBW_MAGIC_ITEM_SNICKER_SNACK",
      });

describe.skipIf(!C).each(["5etools", "aurora"] as const)("%s", (set) => {
  if (!C) return;
  const { look, reg } = load(set);

  describe("a dragon mask", () => {
    const defenses = (items: Item[], race = "human") => {
      const { resistances, immunities } = look(items, { race }).sheet.defenses;
      return `${resistances.join()} / ${immunities.join()}`;
    };
    it("resists its damage, and is immune to it where its wearer resisted it already", () => {
      expect(defenses(["redMask"])).toBe("fire / ");
      expect(defenses(["redMask"], "tiefling")).toBe(" / fire");
      expect(defenses(["blueMask"], "tiefling")).toBe("fire,lightning / ");
      expect(defenses(["redMask", "fireRing"])).toBe(" / fire");
      expect(defenses(["redMask", { id: "fireRing", equipped: false }])).toBe("fire / ");
    });
    it("the Mask of the Dragon Queen has the five masks' Damage Absorption", () => {
      expect(defenses(["queenMask"])).toBe("acid,cold,fire,lightning,poison / ");
      expect(defenses(["queenMask"], "tiefling")).toBe("acid,cold,lightning,poison / fire");
    });
  });

  // Aurora's named magic weapons are "Magic Item" elements, which have no attack line of their own.
  describe.skipIf(set === "aurora")("Snicker-Snack", () => {
    const swing = (who: Record<string, unknown>, item: Partial<InvItem> = {}) => {
      const a = look([{ id: "snicker", ...item }], who).sheet.attacks.find((x) => x.name === "Snicker-Snack");
      return a && `${a.bonus} ${a.damage}`;
    };
    it("is swung with Charisma where that is better, by who is attuned to it", () => {
      expect(swing({ strength: 10, charisma: 18 })).toBe("9 2d6+7");
      expect(swing({ strength: 18, charisma: 10 })).toBe("9 2d6+7");
      expect(swing({ strength: 10, charisma: 18 }, { attuned: false })).toBe("2 2d6");
    });
    it("lends its Charisma to no other weapon", () => {
      const { sheet } = look(["snicker", { id: "PHB_GREATSWORD", equipped: false, attuned: false }], { charisma: 18 });
      expect(sheet.attacksCarried.find((x) => x.name === "Greatsword")).toMatchObject({ bonus: 2, damage: "2d6" });
    });
  });

  describe("initiative", () => {
    const initiative = (item: Item, who: Record<string, unknown> = { dexterity: 14 }) => {
      const { sheet } = look([item], who);
      return [sheet.initiative, sheet.initiativeDice];
    };
    it("takes an item's standing bonus", () => {
      expect(initiative("silverShield")).toEqual([4, undefined]);
      expect(initiative("harkonsBite")).toEqual([3, undefined]);
      expect(initiative("luckstone")).toEqual([3, undefined]);
      if (set === "aurora") return; // Aurora has neither.
      expect(initiative("TOA_SCORPION_ARMOR")).toEqual([7, undefined]);
      expect(initiative("COA_SCOURGE_OF_SHADOW", { dexterity: 14, charisma: 16 })).toEqual([5, undefined]);
    });
    it("rolls the Sword of Kas's d10 beside the number, in both editions", () => {
      for (const sword of ["kas", "kas24"]) {
        expect(initiative(sword), sword).toEqual([2, "1d10"]);
        expect(initiative({ id: sword, attuned: false }), sword).toEqual([2, undefined]);
      }
    });
    it("is not moved by an item that gives advantage on it", () => {
      for (const x of ["sentinelShield", "rodOfAlertness"]) expect(initiative(x), x).toEqual([2, undefined]);
    });
    /** A new name here is an item to read against its text. */
    it("the reviewed list of items that change it is whole", () => {
      const items = reg
        .all()
        .filter((e) => /^(?:Magic Item|Item|Armor|Weapon)$/.test(e.type))
        .flatMap((e) =>
          e.rules.flatMap((x) => (x.kind === "stat" && /^initiative/.test(x.name) ? [`${e.name}: ${x.name} ${x.value}`] : [])),
        );
      expect([...new Set(items)].sort()).toEqual(
        set === "aurora"
          ? [
              "Harkon’s Bite: initiative 1",
              "Shield of the Silver Dragon: initiative 2",
              "Stone of Good Luck: initiative 1",
              "Sword of Kas: initiative:d10 1",
            ]
          : [
              "Harkon's Bite: initiative 1",
              "Scorpion Armor: initiative 5",
              "Scourge of Shadow: initiative charisma:modifier",
              "Shield of the Silver Dragon: initiative 2",
              "Stone of Good Luck: initiative 1",
              "Stone of Ill Luck: initiative -2",
              "Sword of Kas: initiative:d10 1",
            ],
      );
    });
  });
});
