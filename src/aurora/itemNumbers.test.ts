/**
 * What single magic items do to the numbers of the sheet, on both content sets: a dragon mask's immunity, initiative,
 * a weapon wielded with Charisma, death saving throws, the Hammer of Thunderbolts, attacks an item gives, and a
 * proficiency its bearer picks (January 2027). Runs with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { lintContent } from "./contentLint";
import { resolve } from "./engine";
import { exportFoundry, exportRoll20 } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import { readableCharacter } from "./readable";
import { rebuildFromReadable } from "./rebuildFromReadable";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";
import { openChoices } from "../ui/openChoices";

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
        protectionRing: "ID_5ET_ITEM_DMG_RING_OF_PROTECTION",
        protectionCloak: "ID_5ET_ITEM_XDMG_CLOAK_OF_PROTECTION",
        staffOfPower: "ID_5ET_ITEM_DMG_STAFF_OF_POWER",
        staffOfPower24: "ID_5ET_ITEM_XDMG_STAFF_OF_POWER",
        blackstaff: "ID_5ET_ITEM_WDH_BLACKSTAFF",
        loop: "ID_5ET_ITEM_AI_DIMENSIONAL_LOOP",
        monk: "ID_5ET_CLASS_PHB_MONK",
        monk24: "ID_5ET_CLASS_XPHB_MONK",
        gauntlets: "ID_5ET_ITEM_DMG_GAUNTLETS_OF_OGRE_POWER",
        gauntlets24: "ID_5ET_ITEM_XDMG_GAUNTLETS_OF_OGRE_POWER",
        hill: "ID_5ET_ITEM_DMG_BELT_OF_HILL_GIANT_STRENGTH",
        hill24: "ID_5ET_ITEM_XDMG_BELT_OF_HILL_GIANT_STRENGTH",
        cloud24: "ID_5ET_ITEM_XDMG_BELT_OF_CLOUD_GIANT_STRENGTH",
        storm: "ID_5ET_ITEM_DMG_BELT_OF_STORM_GIANT_STRENGTH",
        storm24: "ID_5ET_ITEM_XDMG_BELT_OF_STORM_GIANT_STRENGTH",
        hammer: "ID_5ET_ITEM_DMG_HAMMER_OF_THUNDERBOLTS",
        hammer24: "ID_5ET_ITEM_XDMG_WARHAMMER_OF_THUNDERBOLTS",
        ram: "ID_5ET_ITEM_DMG_RING_OF_THE_RAM",
        ram24: "ID_5ET_ITEM_XDMG_RING_OF_THE_RAM",
        arm: "ID_5ET_ITEM_ERLW_ARCANE_PROPULSION_ARM",
        claws: "ID_5ET_ITEM_POTA_CLAWS_OF_THE_UMBER_HULK",
        delver: "ID_5ET_ITEM_BGG_DELVER_S_CLAWS",
        boomerang: "ID_5ET_ITEM_BMT_BOOMERANG_SHIELD",
        sharp: "ID_5ET_ITEM_BMT_CARD_SHARP_S_DECK",
        tentacles: "ID_5ET_ITEM_DMG_TENTACLE_ROD",
        wizard: "ID_5ET_CLASS_PHB_WIZARD",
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
        protectionRing: "ID_WOTC_DMG_MAGIC_ITEM_RING_OF_PROTECTION",
        protectionCloak: "ID_WOTC_DMG24_MAGIC_ITEM_CLOAK_OF_PROTECTION",
        staffOfPower: "ID_WOTC_DMG_MAGIC_ITEM_STAFF_OF_POWER",
        staffOfPower24: "ID_WOTC_DMG24_MAGIC_ITEM_STAFF_OF_POWER",
        blackstaff: "ID_WOTC_WDH_MAGIC_ITEM_BLACKSTAFF",
        loop: "ID_WOTC_ACQINC_MAGIC_ITEM_DIMENSIONAL_LOOP",
        monk: "ID_WOTC_PHB_CLASS_MONK",
        monk24: "ID_WOTC_PHB24_CLASS_MONK",
        gauntlets: "ID_WOTC_DMG_MAGIC_ITEM_GAUNTLETS_OF_OGRE_POWER",
        gauntlets24: "ID_WOTC_DMG24_MAGIC_ITEM_GAUNTLETS_OF_OGRE_POWER",
        hill: "ID_WOTC_DMG_MAGIC_ITEM_BELT_OF_HILL_GIANT_STRENGTH",
        hill24: "ID_WOTC_DMG24_MAGIC_ITEM_BELT_OF_HILL_GIANT_STRENGTH",
        cloud24: "ID_WOTC_DMG24_MAGIC_ITEM_BELT_OF_CLOUD_GIANT_STRENGTH",
        storm: "ID_WOTC_DMG_MAGIC_ITEM_BELT_OF_STORM_GIANT_STRENGTH",
        storm24: "ID_WOTC_DMG24_MAGIC_ITEM_BELT_OF_STORM_GIANT_STRENGTH",
        hammer: "ID_WOTC_DMG_MAGIC_ITEM_HAMMER_OF_THUNDERBOLTS",
        hammer24: "ID_WOTC_DMG24_MAGIC_ITEM_HAMMER_OF_THUNDERBOLTS",
        ram: "ID_WOTC_DMG_MAGIC_ITEM_RING_OF_THE_RAM",
        ram24: "ID_WOTC_DMG24_MAGIC_ITEM_RING_OF_THE_RAM",
        arm: "ID_WOTC_ERLW_MAGIC_ITEM_ARCANE_PROPULSION_ARM",
        claws: "ID_WOTC_POTA_MAGIC_ITEM_CLAWS_OF_THE_UMBER_HULK",
        delver: "ID_WOTC_GOTG_MAGIC_ITEM_DELVERS_CLAWS",
        boomerang: "ID_WOTC_BOMT_MAGIC_ITEM_BOOMERANG_SHIELD",
        sharp: "ID_WOTC_BOMT_MAGIC_ITEM_CARD_SHARPS_DECK",
        tentacles: "ID_WOTC_DMG_MAGIC_ITEM_TENTACLE_ROD",
        wizard: "ID_WOTC_PHB_CLASS_WIZARD",
        snicker: "ID_WOTC_WBW_MAGIC_ITEM_SNICKER_SNACK",
      });

describe.skipIf(!C).each(["5etools", "aurora"] as const)("%s", (set) => {
  if (!C) return;
  const { look, person, reg } = load(set);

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

  describe("the Hammer of Thunderbolts", () => {
    it("names only belts and gauntlets the content holds", () => {
      expect(lintContent(reg).filter((f) => /Thunderbolts|Living Gloves|Bestiary/.test(f.name))).toEqual([]);
    });
    const strength = (items: Item[], own = 16) => look(items, { strength: own }).sheet.abilities.find((a) => a.id === "strength")!.score;
    it("2014: +4 with a belt of giant strength and gauntlets of ogre power, past 20 and up to 30", () => {
      expect(strength(["hammer"])).toBe(16);
      expect(strength(["hammer", "hill"])).toBe(21);
      expect(strength(["hammer", "gauntlets"])).toBe(19);
      expect(strength(["hammer", "hill", "gauntlets"])).toBe(25);
      expect(strength(["hammer", "storm", "gauntlets"])).toBe(30);
      expect(strength(["hammer", { id: "hill", attuned: false }, "gauntlets"])).toBe(19);
      expect(strength(["hammer", "hill24", "gauntlets24"]), "the other edition's").toBe(25);
    });
    it("2024: the belt or the gauntlets give 4 more, up to 30, and nothing on the bearer's own score", () => {
      expect(strength(["hammer24"])).toBe(16);
      expect(strength(["hammer24", "gauntlets24"])).toBe(23);
      expect(strength(["hammer24", "gauntlets24"], 20)).toBe(23);
      expect(strength(["hammer24", "hill24"])).toBe(25);
      expect(strength(["hammer24", "cloud24"])).toBe(30);
      expect(strength(["hammer24", "storm24", "gauntlets24"])).toBe(30);
      expect(strength(["hammer24", "hill"]), "the other edition's").toBe(25);
      expect(strength([{ id: "hammer24", attuned: false }, "hill24"])).toBe(21);
      if (set === "5etools") expect(strength(["XDMG_MAUL_OF_THUNDERBOLTS", "hill24"])).toBe(25);
    });
  });

  it("the Shard of Xeluan raises Strength by 4, to no more than 22", () => {
    const shard = set === "aurora" ? "ID_WOTC_KFTGV_MAGIC_ITEM_SHARD_OF_XELUAN" : "KFTGV_SHARD_OF_XELUAN";
    const strength = (own: number) => look([shard], { strength: own }).sheet.abilities.find((a) => a.id === "strength")!.score;
    expect([14, 17, 20].map(strength)).toEqual([18, 21, 22]);
  });

  describe("an attack an item gives", () => {
    const attack = (item: Item, who: Record<string, unknown> = { strength: 16, dexterity: 12 }) =>
      look([item], who)
        .sheet.attacks.filter((a) => a.name !== "Unarmed Strike")
        .map((a) => [a.bonus, a.damage, a.damageType.toLowerCase(), a.properties, a.notes].join(" | "));
    it("the Ring of the Ram's is +7, whoever wears it", () => {
      const line = "7 | 2d10 | force | range 60 | 1 to 3 charges: the damage and a push of 5 feet for each";
      for (const ring of ["ram", "ram24"]) {
        expect(attack(ring), ring).toEqual([line]);
        expect(attack(ring, { strength: 20, dexterity: 20, level: 20 }), ring).toEqual([line]);
        expect(attack({ id: ring, attuned: false }), ring).toEqual([]);
      }
      expect(attack("tentacles")).toEqual(["9 | 1d6 | bludgeoning | reach 15 | three tentacles, an attack with each"]);
    });
    it("a weapon that is worn is swung with Strength, or Dexterity where it has finesse", () => {
      expect(attack("arm")).toEqual(["5 | 1d8+3 | force | thrown (20/60) | "]);
      expect(attack("claws")).toEqual(["5 | 1d8+3 | slashing |  | "]);
      expect(attack("delver")).toEqual(["5 | 1d4+3 | slashing | simple, finesse, light | "]);
      expect(attack("delver", { strength: 8, dexterity: 16 })).toEqual(["5 | 1d4+3 | slashing | simple, finesse, light | "]);
    });
    it("a shield and a card that are thrown", () => {
      expect(attack("boomerang")).toEqual(["5 | 1d6+3 | slashing | range 20/60 | "]);
      expect(attack("boomerang", { dexterity: 16 })).toEqual(["5 | 1d6+3 | slashing | range 20/60 | "]);
      expect(attack("sharp", { dexterity: 16 })).toEqual(["5 | 1d8 | force | range 120 | "]);
    });
    it("the Archery fighting style, which is for ranged weapons, does not help a thrown shield", () => {
      const styles =
        set === "aurora"
          ? ["ID_WOTC_PHB_CLASS_FEATURE_FIGHTINGSTYLE_ARCHERY", "ID_WOTC_PHB24_FEAT_ARCHERY"]
          : ["ID_5ET_OPT_PHB_ARCHERY", "ID_5ET_FEAT_XPHB_ARCHERY"];
      for (const style of styles) {
        const r = resolve({ ...person(["boomerang"], { dexterity: 16 }), extras: [style] }, reg);
        expect(r.stats.get("ranged:attack"), style).toBe(2);
        expect(buildSheet(r).attacks.find((a) => a.name === "Boomerang Shield")!.bonus, style).toBe(5);
      }
    });
    it("is not proficient for who has no training with shields", () => {
      const ch = person(["boomerang"], { cls: "wizard", dexterity: 16 });
      const line = buildSheet(resolve(ch, reg)).attacks.find((a) => a.name === "Boomerang Shield");
      expect(line).toMatchObject({ bonus: 3, notes: "not proficient" });
    });
    /** A new name here is an item to read against its text. */
    it("the reviewed list of items that give one is whole", () => {
      const items = reg
        .all()
        .filter((e) => /^(?:Magic Item|Item|Armor)$/.test(e.type))
        .flatMap((e) => (e.attacks ?? []).map((a) => `${e.name}: ${a.bonus ?? (a.ability || "finesse")} ${a.die} ${a.damageType}`));
      const both = [
        "Arcane Propulsion Arm: str 1d8 force",
        "Boomerang Shield: str 1d6 slashing",
        "Card Sharp's Deck: dex 1d8 force",
        "Claws of the Umber Hulk: str 1d8 slashing",
        "Deck of Wild Cards: dex 1d4 slashing",
        "Delver's Claws: finesse 1d4 slashing",
        "Ring of the Ram: 7 2d10 force",
        "Tentacle Rod: 9 1d6 bludgeoning",
        "Tentacle Rod: 9 1d6 psychic",
      ];
      const more =
        set === "aurora"
          ? ["Arcane Propulsion Armor: str 1d8 force", "Quaal’s Feather Token (Whip): 9 1d6+5 force"]
          : ["Quaal's Feather Token, Whip: 9 1d6+5 force"];
      expect([...new Set(items)].sort()).toEqual([...both, ...more].sort());
    });
  });

  describe("a proficiency its bearer picks", () => {
    const gloves = set === "aurora" ? "ID_WOTC_ERLW_MAGIC_ITEM_LIVING_GLOVES" : "ID_5ET_ITEM_ERLW_LIVING_GLOVES";
    const bestiary = "ID_5ET_ITEM_AU_ARCANIST_S_BESTIARY";
    const open = (ch: Character) => resolve(ch, reg).slots.filter((s) => s.root === "item" && s.rule.type === "Proficiency");
    const optionsOf = (ch: Character) => open(ch)[0].options.map((e) => e.name);
    /** The character with this option of the item's choice picked. */
    const picked = (item: string, option: string, more: Record<string, unknown> = {}) => {
      const ch = { ...person([item], { dexterity: 14, intelligence: 14 }), ...more } as Character;
      const [slot] = open(ch);
      const el = slot.options.find((e) => e.name.toLowerCase().includes(option.toLowerCase()))!;
      return { ...ch, selections: { ...ch.selections, [slot.key]: [el.id] } };
    };
    const skill = (ch: Character, name: string) => buildSheet(resolve(ch, reg)).skills.find((x) => x.name.toLowerCase() === name)!.bonus;
    const silent = (ch: Character) =>
      checkCharacter(resolve(ch, reg), buildSheet(resolve(ch, reg)), [])
        .map((f) => `${f.rule}: ${f.detail}`)
        .filter((f) => /gloves|bestiary|skill bonus|no place|sleight/i.test(f));

    it("the Living Gloves offer Sleight of Hand, thieves' tools, each artisan's tool and each instrument", () => {
      const ch = person([gloves]);
      expect(open(ch)).toHaveLength(1);
      expect(open(ch)[0].rule.number).toBe(1);
      const names = optionsOf(ch).join("; ").replace(/’/g, "'").toLowerCase();
      for (const x of ["sleight of hand", "thieves' tools", "smith's tools", "weaver's tools", "lute", "viol"]) expect(names).toContain(x);
      for (const x of ["stealth", "dice set", "disguise kit"]) expect(names).not.toContain(x);
      expect(open(person([{ id: gloves, attuned: false }]))).toEqual([]);
      expect(openChoices(resolve(ch, reg), buildSheet(resolve(ch, reg))).filter((x) => /Living Gloves/.test(x.text))).toMatchObject([
        { kind: "equipment" },
      ]);
    });
    it("the pick waits while the gloves are off", () => {
      const ch = picked(gloves, "Sleight of Hand");
      const off = { ...ch, inventory: ch.inventory.map((i) => ({ ...i, equipped: false, attuned: false })) };
      expect([skill(ch, "sleight of hand") > 2, skill(off, "sleight of hand")]).toEqual([true, 2]);
      expect([silent(ch), silent(off)]).toEqual([[], []]);
    });
    // Aurora's choice is of the plain proficiencies, which cannot double the bonus for the gloves alone.
    it.skipIf(set === "aurora")("with the gloves' pick the proficiency bonus is doubled, for a tool as for the skill", () => {
      expect(skill(picked(gloves, "Sleight of Hand"), "sleight of hand")).toBe(6);
      const tools = (ch: Character) => buildSheet(resolve(ch, reg)).proficiencies.tools.join("; ");
      expect(tools(picked(gloves, "Thieves' Tools"))).toMatch(/^Tool Proficiency \(Thieves' Tools\) \(expertise\)$/i);
      expect(tools(picked(gloves, "(Lute)"))).toMatch(/Lute\) \(expertise\)/);
    });
    it.skipIf(set === "aurora")("a skill trained already is doubled too", () => {
      const ch = picked(gloves, "Sleight of Hand", { extras: ["ID_5ET_SKILL_SLEIGHT_OF_HAND"] });
      expect(skill(ch, "sleight of hand")).toBe(6);
      expect(silent(ch)).toEqual([]);
    });
    it.skipIf(set === "aurora")("the Arcanist's Bestiary gives one of its four skills, not doubled", () => {
      expect(optionsOf(person([bestiary])).sort()).toEqual(["Arcana", "History", "Nature", "Religion"]);
      const ch = picked(bestiary, "History");
      expect([skill(ch, "history"), skill(ch, "arcana"), silent(ch)]).toEqual([4, 2, []]);
    });
    it("the pick comes back from Foundry's file, Roll20's and the plain words", () => {
      const ch = { ...picked(gloves, "Sleight of Hand"), name: "Gloved" };
      const pick = Object.values(ch.selections).flat();
      const r = resolve(ch, reg);
      const file = (x: unknown) => JSON.parse(JSON.stringify(x)) as never;
      const back = {
        foundry: importForeignCharacter(file(exportFoundry(r)), reg),
        roll20: importForeignCharacter(file(exportRoll20(r)), reg),
        words: rebuildFromReadable(file(readableCharacter(r)), reg),
      };
      for (const [from, { character }] of Object.entries(back)) expect(Object.values(character.selections).flat(), from).toEqual(pick);
    });
  });

  describe("a death saving throw", () => {
    const dying = (items: Item[], who: Record<string, unknown> = {}) => look(items, who).sheet.deathSave?.bonus ?? 0;
    it("has the bonuses to every saving throw of what is worn or carried", () => {
      expect(dying([])).toBe(0);
      expect(dying(["protectionRing"])).toBe(1);
      expect(dying(["protectionRing", "protectionCloak"])).toBe(2);
      expect(dying([{ id: "protectionRing", attuned: false }])).toBe(0);
      expect(dying(["luckstone"])).toBe(1);
      expect(look(["protectionRing"]).sheet.deathSave?.parts).toEqual([{ from: "Ring of Protection", value: 1 }]);
    });
    it("has nothing of a staff that falls from the hand, nor of a bonus to one ability's saves", () => {
      for (const x of ["staffOfPower", "staffOfPower24", "blackstaff", "loop"]) expect(dying([x]), x).toBe(0);
    });
    it("has the Ioun Stone of Vitality's own", () => {
      if (set === "5etools") expect(dying(["IMR_IOUN_STONE_OF_VITALITY"])).toBe(1);
    });
    it("has nothing of the paladin's own aura, which needs its paladin conscious", () => {
      for (const cls of ["paladin", "paladin24"]) {
        const who = { cls, level: 6, charisma: 18 };
        expect(dying([], who), cls).toBe(0);
        expect(dying(["protectionRing"], who), cls).toBe(1);
      }
    });
    it("is proficient for a monk of level 14, trained in all saving throws", () => {
      for (const cls of ["monk", "monk24"]) {
        expect(dying([], { cls, level: 13 }), cls).toBe(0);
        expect(dying([], { cls, level: 14 }), cls).toBe(5);
      }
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
