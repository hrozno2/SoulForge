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
    expect(findings(ch).filter((f) => !bare.has(f) && !/attun/i.test(f))).toEqual([]);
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
      });

describe.skipIf(!C).each(["5etools", "aurora"] as const)("%s", (set) => {
  if (!C) return;
  const { look } = load(set);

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
});
