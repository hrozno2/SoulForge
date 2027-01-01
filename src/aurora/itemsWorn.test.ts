/**
 * What a magic item gives the character who wears it, by the item's own text (last fix round, December 2026): a bonus
 * that holds only for a while, against something or for others is not on the sheet; an armor formula, a proficiency, a
 * speed or a sense the text gives outright is; a bonus to a kind of weapon goes by the weapon's kind; and one worn suit
 * and one shield count. On the bundled free rules where they hold the item, so it runs in CI; the rest runs with
 * SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet, stealthDisadvantage } from "./sheet";

interface Build {
  cls?: string;
  level?: number;
  race?: string;
  abilities?: Partial<Character["abilityBase"]>;
  items: (string | Partial<InvItem>)[];
}
const item = (x: string) => `ID_5ET_ITEM_${x}`;
const character = (b: Build): Character => ({
  ...newCharacter(),
  abilityMethod: "manual",
  abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...b.abilities },
  classes: [{ classId: `ID_5ET_CLASS_${b.cls ?? "PHB_FIGHTER"}`, level: b.level ?? 1 }],
  race: b.race,
  inventory: b.items.map((x, i) => {
    const given = typeof x === "string" ? { id: x } : x;
    return { uid: `u${i}`, qty: 1, equipped: true, attuned: true, ...given, id: item(given.id!) } as InvItem;
  }),
});
const look = (reg: ARegistry, b: Build) => {
  const r = resolve(character(b), reg);
  const sheet = buildSheet(r);
  return { r, sheet, findings: checkCharacter(r, sheet, []).map((f) => `${f.rule}: ${f.detail}`) };
};
const ac = (reg: ARegistry, items: Build["items"], more: Partial<Build> = {}) => look(reg, { items, ...more }).sheet.ac.value;
const saves = (reg: ARegistry, items: Build["items"]) => {
  const with_ = look(reg, { items }).sheet.abilities;
  const without = look(reg, { items: [] }).sheet.abilities;
  return with_.map((a, i) => a.save - without[i].save);
};
const numbers = (f: string[]) => f.filter((x) => /^(?:Weapon|Armor class|Saving throw|Wearing armor)/.test(x));
const stat = (reg: ARegistry, items: Build["items"], name: string, more: Partial<Build> = {}) =>
  look(reg, { items, ...more }).r.stats.get(name);
const speeds = (reg: ARegistry, items: Build["items"]) => {
  const { r, sheet } = look(reg, { items, race: HUMAN });
  const of = (kind: string) => r.stats.get(`speed:${kind}`);
  return { speed: sheet.speed, speeds: { fly: of("fly"), swim: of("swim"), climb: of("climb"), burrow: of("burrow") } };
};
const noisy = (reg: ARegistry, id: string) => stealthDisadvantage(look(reg, { items: [id] }).r);
const HUMAN = "ID_5ET_RACE_PHB_HUMAN";

describe("magic items on the bundled free rules", () => {
  const reg = loadContentSet("", "srd");

  describe.each(["DMG", "XDMG"])("%s", (dmg) => {
    const phb = dmg === "DMG" ? "PHB" : "XPHB";

    it("a Defender's bonus is not a standing bonus to AC", () => {
      expect(ac(reg, [`${dmg}_DEFENDER_LONGSWORD`])).toBe(10);
      expect(ac(reg, [`${dmg}_DEFENDER_LONGSWORD`, `${dmg}_RING_OF_PROTECTION`])).toBe(11);
    });
    it("a Rod of Alertness gives nothing until it is planted", () => {
      expect(ac(reg, [`${dmg}_ROD_OF_ALERTNESS`])).toBe(10);
      expect(saves(reg, [`${dmg}_ROD_OF_ALERTNESS`])).toEqual([0, 0, 0, 0, 0, 0]);
    });
    it("a standing bonus stays: Ring and Cloak of Protection, Staff of Power, Stone of Good Luck", () => {
      expect(ac(reg, [`${dmg}_RING_OF_PROTECTION`, `${dmg}_CLOAK_OF_PROTECTION`])).toBe(12);
      expect(saves(reg, [`${dmg}_RING_OF_PROTECTION`, `${dmg}_CLOAK_OF_PROTECTION`])).toEqual([2, 2, 2, 2, 2, 2]);
      expect(ac(reg, [`${dmg}_STAFF_OF_POWER`])).toBe(12);
      expect(saves(reg, [`${dmg}_STONE_OF_GOOD_LUCK`])).toEqual([1, 1, 1, 1, 1, 1]);
    });
    it("Bracers of Archery count for every longbow and shortbow, and train their bearer", () => {
      const line = (bow: string, cls = `${phb}_FIGHTER`) => {
        const { sheet, findings } = look(reg, { cls, abilities: { dexterity: 16 }, items: [bow, `${dmg}_BRACERS_OF_ARCHERY`] });
        expect(numbers(findings), bow).toEqual([]);
        return sheet.attacks.find((a) => a.elId === item(bow))!;
      };
      for (const bow of [`${dmg}_OATHBOW`, `${phb}_LONGBOW`].filter((x) => reg.get(item(x)))) expect(line(bow).damage, bow).toBe("1d8+5");
      expect(line(`${phb}_SHORTBOW`).damage).toBe("1d6+5");
      expect(line(`${phb}_LIGHT_CROSSBOW`).damage).toBe("1d8+3");
      const wizard = line(`${phb}_LONGBOW`, `${phb}_WIZARD`);
      expect(wizard.bonus).toBe(5);
      expect(wizard.notes).not.toMatch(/not proficient/);
    });
    it("Boots of Striding and Springing: heavy armor costs no speed", () => {
      const heavy = [`${phb}_PLATE_ARMOR`];
      expect(speeds(reg, heavy).speed).toBe(20);
      expect(speeds(reg, [...heavy, `${dmg}_BOOTS_OF_STRIDING_AND_SPRINGING`]).speed).toBe(30);
    });
    it("a quiver and the known bags hold their contents weightless", () => {
      const holder = [...reg.all()].find((e) => new RegExp(`ID_5ET_ITEM_${dmg}_(?:QUIVER_OF_EHLONNA|EFFICIENT_QUIVER)$`).test(e.id))!;
      const quiver = holder.id.replace("ID_5ET_ITEM_", "");
      const load = (items: Build["items"]) => look(reg, { items }).sheet.weight.carried;
      expect(load([quiver, { id: `${phb}_JAVELIN`, qty: 18, equipped: false, container: "u0" }])).toBe(load([quiver]));
      const bag = `${dmg}_BAG_OF_HOLDING`;
      expect(load([bag, { id: `${phb}_CHAIN_MAIL`, equipped: false, container: "u0" }])).toBe(load([bag]));
      const pack = `${phb}_BACKPACK`;
      expect(load([pack, { id: `${phb}_CHAIN_MAIL`, equipped: false, container: "u0" }])).toBe(load([pack]) + 55);
    });
    it("two suits or two shields worn: the better one counts, and the check names the other", () => {
      const plate = `${phb}_PLATE_ARMOR`;
      const leather = `${phb}_LEATHER_ARMOR`;
      for (const both of [
        [plate, leather],
        [leather, plate],
      ]) {
        const { sheet, findings } = look(reg, { abilities: { dexterity: 14 }, items: both });
        expect(sheet.ac.value).toBe(18);
        expect(findings.filter((f) => /^More than one suit/.test(f))).toHaveLength(1);
        expect(numbers(findings)).toEqual([]);
      }
      expect(ac(reg, [`${dmg}_1_PLATE_ARMOR`, `${dmg}_2_LEATHER_ARMOR`])).toBe(19);
      const shields = look(reg, { items: [`${phb}_SHIELD`, `${dmg}_2_SHIELD`] });
      expect(shields.sheet.ac.value).toBe(14);
      expect(shields.findings.filter((f) => /^More than one shield/.test(f))).toHaveLength(1);
      expect(look(reg, { items: [plate, `${phb}_SHIELD`] }).findings.filter((f) => /^More than one/.test(f))).toEqual([]);
    });
  });

  it("armor that needs attunement is plain armor until attuned", () => {
    const worn = (id: string) => look(reg, { items: [{ id, attuned: false }] });
    const plate = worn("DMG_ARMOR_OF_INVULNERABILITY");
    expect(plate.sheet.ac.value).toBe(18);
    expect(numbers(plate.findings)).toEqual([]);
    expect(plate.sheet.defenses.resistances).toEqual([]);
    // Its own +2 waits for attunement.
    expect(worn("XDMG_SHIELD_OF_THE_CAVALIER").sheet.ac.value).toBe(12);
    expect(ac(reg, ["XDMG_SHIELD_OF_THE_CAVALIER"])).toBe(14);
  });
  it("the same ring from both books counts once", () => {
    const both = ["DMG_RING_OF_PROTECTION", "XDMG_RING_OF_PROTECTION"];
    expect(ac(reg, both)).toBe(11);
    expect(saves(reg, both)).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it("Elven Chain is worn without training, other medium armor is not", () => {
    const untrained = (id: string) =>
      look(reg, { cls: "PHB_WIZARD", items: [id] }).findings.filter((f) => /^Wearing armor without training/.test(f)).length;
    for (const e of [...reg.all()].filter((x) => /^Elven Chain/.test(x.name) && x.type === "Armor"))
      expect(untrained(e.id.replace("ID_5ET_ITEM_", "")), e.id).toBe(0);
    expect(untrained("PHB_CHAIN_SHIRT")).toBe(1);
  });
  it("2024 speeds: the swimming gloves add none, the water ring gives 60 feet", () => {
    const swim = (items: Build["items"]) => stat(reg, items, "innate speed:swim", { race: HUMAN });
    expect(speeds(reg, ["XDMG_GLOVES_OF_SWIMMING_AND_CLIMBING"]).speeds).toEqual(speeds(reg, []).speeds);
    expect(stat(reg, ["XDMG_GLOVES_OF_SWIMMING_AND_CLIMBING"], "innate speed:climb:misc")).toBe(0);
    expect(swim(["XDMG_RING_OF_ELEMENTAL_COMMAND_WATER"])).toBe(60);
  });
  it("a potion, a figurine or a card changes nothing for being carried in hand", () => {
    const plain = speeds(reg, []).speeds;
    for (const e of [...reg.all()].filter(
      (x) => x.id.startsWith("ID_5ET_ITEM_") && /^(?:Potion of|Figurine of Wondrous Power|Deck of)/.test(x.name),
    ))
      expect(speeds(reg, [e.id.replace("ID_5ET_ITEM_", "")]).speeds, e.name).toEqual(plain);
  });
});

describe.skipIf(!process.env.SOULFORGE_RULES)("magic items of every book", () => {
  const reg = process.env.SOULFORGE_RULES ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : undefined!;

  it("bonuses that depend on allies, riders, an action or a transformation are not standing", () => {
    const shield = ac(reg, ["PHB_SHIELD"]);
    expect(ac(reg, ["GGR_PARIAH_S_SHIELD"])).toBe(shield);
    for (const id of [
      "FTD_PLATINUM_SCARF",
      "BGG_WAR_HORN_OF_VALOR",
      "SKT_BANNER_OF_THE_KRIG_RUNE",
      "MOT_FLYING_CHARIOT",
      "TCE_TASHA_S_CREEPING_KEELBOAT",
      "TCE_TEETH_OF_DAHLVER_NAR",
    ])
      expect(ac(reg, [id]), id).toBe(10);
    // "Becomes a +2 shield" only once the ruidium is destroyed.
    expect(ac(reg, ["CRCOTN_RUIDIUM_SHIELD"])).toBe(shield);
    expect(ac(reg, ["CRCOTN_RUIDIUM_PLATE_ARMOR"])).toBe(18);
  });
  it("Barrier Tattoos give their armor class to a wearer without armor", () => {
    const tattoo = (size: string, more: Build["items"] = []) =>
      ac(reg, [`TCE_BARRIER_TATTOO_${size}`, ...more], { abilities: { dexterity: 16 } });
    expect(tattoo("LARGE")).toBe(18);
    expect(tattoo("MEDIUM")).toBe(17);
    expect(tattoo("SMALL")).toBe(15);
    // Only while wearing no armor.
    expect(tattoo("LARGE", ["PHB_LEATHER_ARMOR"])).toBe(14);
  });
  it("Dragon Masks add Charisma to AC without armor", () => {
    const cha = { abilities: { charisma: 16 } };
    for (const id of ["HOTDQ_BLACK_DRAGON_MASK", "ROTOS_BLUE_DRAGON_MASK", "ROTOS_WHITE_DRAGON_MASK"]) {
      expect(ac(reg, [id], cha), id).toBe(13);
      expect(ac(reg, [id, "PHB_LEATHER_ARMOR"], cha), id).toBe(11);
    }
  });
  it("a bonus to one kind of save is that save's alone, at the number the text gives", () => {
    expect(saves(reg, ["LLK_IOUN_STONE_SELF_PRESERVATION"])).toEqual([0, 0, 0, 1, 0, 0]);
    const one = (name: string) => {
      const e = [...reg.all()].find((x) => x.name === name && x.id.startsWith("ID_5ET_ITEM_"))!;
      return saves(reg, [e.id.replace("ID_5ET_ITEM_", "")]);
    };
    expect(one("Dimensional Loop")).toEqual([1, 0, 0, 0, 0, 0]);
    expect(one("Timepiece of Travel")).toEqual([0, 1, 0, 0, 0, 0]);
    expect(one("Rotor of Return")).toEqual([0, 0, 1, 0, 0, 0]);
    expect(one("Chronolometer")).toEqual([0, 0, 0, 1, 0, 0]);
    expect(one("Wheel of Stars")).toEqual([0, 0, 0, 0, 1, 0]);
    expect(one("Far Gear")).toEqual([0, 0, 0, 0, 0, 1]);
    // Against spells only; its bonus to AC stands.
    expect(one("Leather Golem Armor")).toEqual([0, 0, 0, 0, 0, 0]);
    expect(one("Netherese Ring of Protection")).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it("speeds: Wayfarer's Boots add 10 feet, the Vind pennant none, and what lasts an hour is not there", () => {
    const plain = speeds(reg, []);
    // "A Swim Speed equal to your Speed", also on a species that swims already.
    for (const book of ["DMG", "XDMG"])
      for (const race of [HUMAN, "ID_5ET_RACE_VGM_TRITON"])
        expect(look(reg, { race, items: [`${book}_MARINER_S_LEATHER_ARMOR`] }).r.stats.get("speed:swim"), `${book} ${race}`).toBe(30);
    expect(speeds(reg, ["BGG_WAYFARER_S_BOOTS"]).speed).toBe(40);
    for (const name of [
      "Pennant of the Vind Rune",
      "Medal of the Conch",
      "Potion of Flying",
      "Potion of Climbing",
      "Amethyst Lodestone",
      "Crown of Whirling Comets",
      "Eagle Whistle",
      "The Infernal Machine of Lum the Mad",
    ])
      for (const e of [...reg.all()].filter((x) => x.name === name && x.id.startsWith("ID_5ET_ITEM_"))) {
        const s = speeds(reg, [e.id.replace("ID_5ET_ITEM_", "")]);
        expect([s.speed, s.speeds], e.id).toEqual([plain.speed, plain.speeds]);
      }
    const boots = speeds(reg, ["DMG_WINGED_BOOTS", "SKT_PENNANT_OF_THE_VIND_RUNE"]);
    expect([boots.speed, boots.speeds.fly, boots.speeds.swim ?? 0]).toEqual([30, 30, 0]);
  });
  it("Serpent Scale Armor is quiet, scale mail is not; a Bag of Devouring is no weightless bag", () => {
    const e = [...reg.all()].find((x) => x.name === "Serpent Scale Armor")!;
    expect(noisy(reg, e.id.replace("ID_5ET_ITEM_", ""))).toBeUndefined();
    expect(noisy(reg, "PHB_SCALE_MAIL")).toBeTruthy();
    const load = (items: Build["items"]) => look(reg, { items }).sheet.weight.carried;
    const bag = "DMG_BAG_OF_DEVOURING";
    expect(load([bag, { id: "PHB_CHAIN_MAIL", equipped: false, container: "u0" }])).toBe(load([bag]) + 55);
  });
  it("every magic bow of the two kinds gets the bracers' damage, and the check agrees", () => {
    const wrong: string[] = [];
    for (const e of reg.all()) {
      if (e.type !== "Weapon" || !e.id.startsWith("ID_5ET_ITEM_")) continue;
      const kind = (e.setters["weapon kind"]?.value ?? e.name).toLowerCase();
      if (!/^(?:longbow|shortbow)$/.test(kind)) continue;
      const id = e.id.replace("ID_5ET_ITEM_", "");
      const flat = (items: string[]) =>
        Number(/([+-]\d+)$/.exec(look(reg, { items }).sheet.attacks.find((a) => a.elId === e.id)?.damage ?? "")?.[1] ?? 0);
      if (flat([id, "DMG_BRACERS_OF_ARCHERY"]) - flat([id]) !== 2) wrong.push(e.id);
    }
    expect(wrong).toEqual([]);
  });

  /**
   * Every item with a standing AC, save or speed value, apart from armor and shields named for their +N: each read
   * against its text. A new name here is an item to read; a bonus that holds only for a time does not belong.
   * One that holds only for some bearers, or after a deed, is here with its condition (itemConditions.test.ts).
   */
  it("the reviewed list of standing values is whole", () => {
    const names = new Set<string>();
    for (const e of reg.all()) {
      if (!e.id.startsWith("ID_5ET_ITEM_") || /(?:^|\s)\+\d\s/.test(e.name)) continue;
      const own = e.rules.some(
        (r) => r.kind === "stat" && /^(?:ac:misc|ac:calculation|\w+:save:misc|speed:misc|innate speed(?::\w+)?)$/i.test(r.name),
      );
      const variant =
        /^(Demon|Dwarven|Efreeti|Elven|Last Stand|Living|Tramontane|Mariner's|Luck|Luck Blade|Ruidium|Aquatic Wave-Swept|Ascendant Wave-Swept)\s/.exec(
          e.name,
        );
      if (own) names.add(variant ? `${variant[1]} *` : /Dragon Scale Mail$/.test(e.name) ? "* Dragon Scale Mail" : e.name);
    }
    expect([...names].sort()).toMatchInlineSnapshot(`
      [
        "* Dragon Scale Mail",
        "Aquatic Wave-Swept *",
        "Ascendant Scaled Ornament",
        "Ascendant Wave-Swept *",
        "Badge of the Watch",
        "Barrier Tattoo (Large)",
        "Barrier Tattoo (Medium)",
        "Barrier Tattoo (Small)",
        "Battering Shield",
        "Black Dragon Mask",
        "Blackstaff",
        "Blue Dragon Mask",
        "Boots of Striding and Springing",
        "Bracers of Asmodeus",
        "Bracers of Defense",
        "Calimemnon Crystal",
        "Chronolometer",
        "Claws of the Umber Hulk",
        "Cloak of Arachnida",
        "Cloak of Protection",
        "Cloak of the Manta Ray",
        "Dekella, Bident of Thassa",
        "Delver's Claws",
        "Demon *",
        "Dimensional Loop",
        "Dragonguard",
        "Dwarven *",
        "Efreeti *",
        "Elven *",
        "Far Gear",
        "Glamoured Studded Leather",
        "Golden Idol of Good Fortunes",
        "Green Dragon Mask",
        "Grovelthrash (Awakened)",
        "Grovelthrash (Exalted)",
        "Harkon's Bite",
        "Helm of Underwater Action",
        "Heward's Hireling Armor",
        "Hide of the Feral Guardian (Awakened)",
        "Hide of the Feral Guardian (Dormant)",
        "Hide of the Feral Guardian (Exalted)",
        "Hunter's Coat",
        "Infernal Plate Armor",
        "Ingot of the Skold Rune",
        "Ioun Stone of Vitality",
        "Ioun Stone, Protection",
        "Ioun Stone, Self-Preservation",
        "Jewel of Three Prayers (Awakened)",
        "Jewel of Three Prayers (Dormant)",
        "Jewel of Three Prayers (Exalted)",
        "Last Stand *",
        "Leather Golem Armor",
        "Living *",
        "Luck *",
        "Mariner's *",
        "Netherese Ring of Protection",
        "Obsidian Flint Dragon Plate",
        "Orb of Damara",
        "Orrery of the Wanderer",
        "Peregrine Mask",
        "Powered Armor",
        "Pride Silk Outfit",
        "Red Dragon Mask",
        "Repulsion Shield",
        "Ring of Air Elemental Command",
        "Ring of Elemental Command (Air)",
        "Ring of Elemental Command (Water)",
        "Ring of Protection",
        "Ring of Red Fury",
        "Ring of Swimming",
        "Ring of Water Elemental Command",
        "Robe of Stars",
        "Robe of the Archmagi",
        "Rotor of Return",
        "Ruidium *",
        "Scarab of Protection",
        "Shield of the Cavalier",
        "Shield of the Hidden Lord",
        "Shield of the Silver Dragon",
        "Shield of the Tortoise",
        "Silken Spite (Awakened)",
        "Silken Spite (Dormant)",
        "Silken Spite (Exalted)",
        "Slippers of Spider Climbing",
        "Staff of Defense",
        "Staff of Power",
        "Statuette of Saint Markovia",
        "Stirring Scaled Ornament",
        "Stone of Good Luck",
        "Stone of Ill Luck",
        "Sword of Zariel",
        "Tarnished Idol of Good Fortunes",
        "Timepiece of Travel",
        "Tramontane *",
        "True-Ice Shards (Dagger)",
        "Verminshroud (Exalted)",
        "Wakened Scaled Ornament",
        "Wand of Orcus",
        "Watchful Helm",
        "Wayfarer's Boots",
        "Wheel of Stars",
        "White Dragon Mask",
        "Winged Boots",
        "Wrought-Iron Tower",
      ]
    `);
  });
});
