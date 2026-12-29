/**
 * The numbers a character fights with, by the books (audit 2026-12-24): what adds to Armor Class and what does not
 * stack, fighting styles, the paladin's aura, speed set by an item or taken by armor, carrying capacity, what a weapon
 * line says, Stealth in noisy armor and the skills kept in a beast's form. The bundled free rules show most of it, so
 * this runs in CI; what only the full 5e.tools content has runs with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import { formStats } from "./forms";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";
import { buildFillData } from "../sheets/data";
import type { AElement } from "./types";

type Abilities = Partial<Character["abilityBase"]>;
interface Build {
  cls: string;
  level?: number;
  race?: string;
  abilities?: Abilities;
  extras?: string[];
  /** Items by ID, all worn or held and attuned; `in` puts one inside the item at that place in the list. */
  items?: (string | { id: string; twoHanded?: boolean; in?: number; equipped?: boolean })[];
}
const character = (b: Build): Character => ({
  ...newCharacter(),
  abilityMethod: "manual",
  abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...b.abilities },
  classes: [{ classId: b.cls, level: b.level ?? 1 }],
  race: b.race,
  extras: b.extras ?? [],
  inventory: (b.items ?? []).map((x, i) => {
    const it = typeof x === "string" ? { id: x } : x;
    return {
      uid: `u${i}`,
      id: it.id,
      qty: 1,
      equipped: it.equipped ?? it.in === undefined,
      attuned: it.in === undefined,
      twoHanded: it.twoHanded,
      container: it.in === undefined ? undefined : `u${it.in}`,
    } as InvItem;
  }),
});
const sheetOf = (reg: ARegistry, b: Build) => buildSheet(resolve(character(b), reg));
const attack = (reg: ARegistry, b: Build, name: string) => sheetOf(reg, b).attacksCarried.find((a) => a.name === name)!;
/** What the rules check says about the character's own numbers. */
const numberFindings = (reg: ARegistry, b: Build) => {
  const r = resolve(character(b), reg);
  return checkCharacter(r, buildSheet(r), [])
    .filter((f) => /^(Saving throw bonus|Weapon attack bonus|Weapon damage|Armor Class)/.test(f.rule))
    .map((f) => `${f.rule}: ${f.detail}`);
};

/** The two rule sets' IDs for the same thing: 5e.tools names the 2014 books PHB and DMG, the 2024 ones XPHB and XDMG. */
const EDITIONS = [
  { rules: "2014", phb: "PHB", dmg: "DMG" },
  { rules: "2024", phb: "XPHB", dmg: "XDMG" },
] as const;

describe("combat numbers on the bundled free rules", () => {
  const reg = loadContentSet("", "srd");

  describe.each(EDITIONS)("$rules rules", ({ rules, phb, dmg }) => {
    const cls = (name: string) => `ID_5ET_CLASS_${phb}_${name}`;
    const item = (name: string) => `ID_5ET_ITEM_${phb}_${name}`;
    const magic = (name: string) => `ID_5ET_ITEM_${dmg}_${name}`;
    const fighter = (b: Omit<Build, "cls">) => ({ cls: cls("FIGHTER"), ...b });
    const ac = (b: Omit<Build, "cls">) => sheetOf(reg, fighter(b)).ac.value;

    it("bonuses to AC from different items add up", () => {
      expect(ac({ items: [item("PLATE_ARMOR"), item("SHIELD")] })).toBe(20);
      // DMG 2014 p.252 / DMG 2024: a +1 armor and a +1 shield are two items, and both count.
      expect(ac({ items: [magic("1_PLATE_ARMOR"), magic("1_SHIELD")] })).toBe(22);
      expect(ac({ items: [magic("RING_OF_PROTECTION"), magic("CLOAK_OF_PROTECTION")] })).toBe(12);
      expect(ac({ items: [magic("1_PLATE_ARMOR"), magic("1_SHIELD"), magic("RING_OF_PROTECTION"), magic("CLOAK_OF_PROTECTION")] })).toBe(
        24,
      );
    });
    it("two of the same item count once", () => {
      expect(ac({ items: [magic("RING_OF_PROTECTION"), magic("RING_OF_PROTECTION")] })).toBe(11);
    });
    it("Bracers of Defense: +2 only with no armor and no shield", () => {
      expect(ac({ items: [magic("BRACERS_OF_DEFENSE")] })).toBe(12);
      expect(ac({ items: [magic("BRACERS_OF_DEFENSE"), item("SHIELD")] })).toBe(12);
      expect(ac({ items: [magic("BRACERS_OF_DEFENSE"), item("LEATHER_ARMOR")] })).toBe(11);
      expect(ac({ items: [magic("BRACERS_OF_DEFENSE"), magic("RING_OF_PROTECTION")] })).toBe(13);
    });
    it("an Arrow-Catching Shield's +2 against ranged attacks is not a standing bonus", () => {
      expect(ac({ items: [magic("ARROW_CATCHING_SHIELD")] })).toBe(12);
    });

    const archery = rules === "2014" ? "ID_5ET_OPT_PHB_ARCHERY" : "ID_5ET_FEAT_XPHB_ARCHERY";
    it("Archery: +2 to attack rolls with ranged weapons, and none with a thrown melee weapon", () => {
      const b = fighter({ abilities: { dexterity: 16 }, items: [item("LONGBOW"), item("DAGGER")] });
      const plain = attack(reg, b, "Longbow").bonus;
      expect(plain).toBe(3 + 2);
      expect(attack(reg, { ...b, extras: [archery] }, "Longbow").bonus).toBe(plain + 2);
      expect(attack(reg, { ...b, extras: [archery] }, "Dagger").bonus).toBe(attack(reg, b, "Dagger").bonus);
      expect(numberFindings(reg, { ...b, extras: [archery] })).toEqual([]);
    });

    it("Aura of Protection: the paladin's own saves gain the Charisma modifier, at least +1, from level 6", () => {
      const saves = (level: number, charisma: number) =>
        sheetOf(reg, { cls: cls("PALADIN"), level, abilities: { charisma } }).abilities.map(
          (a) => a.save - a.mod - (a.saveProficient ? 3 : 0),
        );
      expect(saves(5, 16)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(saves(6, 16)).toEqual([3, 3, 3, 3, 3, 3]);
      expect(saves(6, 8)).toEqual([1, 1, 1, 1, 1, 1]);
      expect(numberFindings(reg, { cls: cls("PALADIN"), level: 6, abilities: { charisma: 16 } })).toEqual([]);
      expect(numberFindings(reg, { cls: cls("PALADIN"), level: 6, abilities: { charisma: 8 } })).toEqual([]);
    });

    it("Boots of Striding and Springing make a slower walking speed 30 feet and leave a faster one", () => {
      const speed = (b: Build) => sheetOf(reg, b).speed;
      const boots = magic("BOOTS_OF_STRIDING_AND_SPRINGING");
      expect(speed(fighter({ race: `ID_5ET_RACE_${phb}_HUMAN`, items: [boots] }))).toBe(30);
      // Barbarian 5: 30 + 10 from Fast Movement; the boots do not bring it down to 30.
      expect(speed({ cls: cls("BARBARIAN"), level: 5, race: `ID_5ET_RACE_${phb}_HUMAN` })).toBe(40);
      expect(speed({ cls: cls("BARBARIAN"), level: 5, race: `ID_5ET_RACE_${phb}_HUMAN`, items: [boots] })).toBe(40);
    });
    it.skipIf(rules !== "2014")("the boots lift a 25 foot dwarf to 30", () => {
      const dwarf = fighter({ race: "ID_5ET_RACE_PHB_DWARF" });
      expect(sheetOf(reg, dwarf).speed).toBe(25);
      expect(sheetOf(reg, { ...dwarf, items: [magic("BOOTS_OF_STRIDING_AND_SPRINGING")] }).speed).toBe(30);
    });
    it("a Ring of Swimming gives a swimming speed of 40 feet", () => {
      const sh = sheetOf(reg, fighter({ race: `ID_5ET_RACE_${phb}_HUMAN`, items: [magic("RING_OF_SWIMMING")] }));
      expect(sh.otherSpeeds.find((x) => /swim/i.test(x.kind))?.value).toBe(40);
    });

    it("Fast Movement: not while wearing heavy armor", () => {
      // Strength 15: plate armor's own requirement is met, so only Fast Movement is in question.
      const speed = (items: string[]) =>
        sheetOf(reg, { cls: cls("BARBARIAN"), level: 5, race: `ID_5ET_RACE_${phb}_HUMAN`, abilities: { strength: 15 }, items }).speed;
      expect(speed([])).toBe(40);
      expect(speed([item("BREASTPLATE")])).toBe(40);
      expect(speed([item("PLATE_ARMOR")])).toBe(30);
    });

    it("Martial Arts: the die and Dexterity only with no armor and no shield", () => {
      const monk = { cls: cls("MONK"), abilities: { strength: 10, dexterity: 16 } };
      const unarmed = (items: string[]) => sheetOf(reg, { ...monk, items }).attacks.find((a) => /unarmed strike/i.test(a.name))!;
      const die = rules === "2014" ? "1d4" : "1d6";
      expect(unarmed([]).damage).toBe(`${die}+3`);
      expect(unarmed([]).bonus).toBe(5);
      for (const worn of [[item("LEATHER_ARMOR")], [item("SHIELD")]]) {
        expect(unarmed(worn).damage).toBe("1");
        expect(unarmed(worn).bonus).toBe(2);
      }
    });

    it("Bracers of Archery: +2 damage with a longbow or shortbow only", () => {
      const b = fighter({ abilities: { dexterity: 16 }, items: [item("LONGBOW"), item("DART")] });
      const withBracers = { ...b, items: [...b.items!, magic("BRACERS_OF_ARCHERY")] };
      expect(attack(reg, b, "Longbow").damage).toBe("1d8+3");
      expect(attack(reg, withBracers, "Longbow").damage).toBe("1d8+5");
      expect(attack(reg, withBracers, "Dart").damage).toBe("1d4+3");
      expect(numberFindings(reg, withBracers)).toEqual([]);
    });

    it("carrying capacity is Strength times 15, and what is inside a Bag of Holding weighs nothing more", () => {
      const strong = fighter({ abilities: { strength: 17 } });
      expect(sheetOf(reg, strong).weight.capacity).toBe(255);
      const bag = sheetOf(reg, { ...strong, items: [{ id: magic("BAG_OF_HOLDING"), equipped: false }] }).weight.carried;
      expect(
        sheetOf(reg, {
          ...strong,
          items: [
            { id: magic("BAG_OF_HOLDING"), equipped: false },
            { id: item("PLATE_ARMOR"), in: 0 },
          ],
        }).weight.carried,
      ).toBe(bag);
      // An ordinary backpack's contents still weigh what they weigh.
      const pack = sheetOf(reg, { ...strong, items: [{ id: item("BACKPACK"), equipped: false }] }).weight.carried;
      expect(
        sheetOf(reg, {
          ...strong,
          items: [
            { id: item("BACKPACK"), equipped: false },
            { id: item("PLATE_ARMOR"), in: 0 },
          ],
        }).weight.carried,
      ).toBe(pack + 65);
    });

    it("a weapon's line says its properties and range", () => {
      const b = fighter({ items: [item("LONGBOW"), item("DAGGER")] });
      const bow = attack(reg, b, "Longbow").properties.toLowerCase();
      for (const word of ["ammunition (150/600)", "heavy", "two-handed"]) expect(bow).toContain(word);
      const dagger = attack(reg, b, "Dagger").properties.toLowerCase();
      for (const word of ["finesse", "light", "thrown (20/60)"]) expect(dagger).toContain(word);
    });

    it("armor that hinders Stealth marks the skill, and mithral does not", () => {
      const stealth = (items: string[]) => sheetOf(reg, fighter({ items })).skills.find((s) => s.name === "stealth")!.disadvantage;
      expect(stealth([])).toBeUndefined();
      expect(stealth([item("LEATHER_ARMOR")])).toBeUndefined();
      expect(stealth([item("PLATE_ARMOR")])).toBe("Plate Armor");
      expect(stealth([item("CHAIN_MAIL")])).toBe("Chain Mail");
      expect(stealth([magic("MITHRAL_PLATE_ARMOR")])).toBeUndefined();
      expect(stealth([magic("MITHRAL_HALF_PLATE_ARMOR")])).toBeUndefined();
    });
    it("the exported sheet says the Stealth disadvantage too", () => {
      const r = resolve(character(fighter({ items: [item("PLATE_ARMOR")] })), reg);
      expect(buildFillData(r, buildSheet(r)).defenses).toContain("Disadvantage on Stealth checks (Plate Armor).");
    });
    it("mithral plate has no Strength requirement: a weak wearer keeps their speed", () => {
      const speed = (items: string[]) =>
        sheetOf(reg, fighter({ race: `ID_5ET_RACE_${phb}_HUMAN`, abilities: { strength: 8 }, items })).speed;
      expect(speed([item("PLATE_ARMOR")])).toBe(20);
      expect(speed([magic("MITHRAL_PLATE_ARMOR")])).toBe(30);
    });
  });

  it("Dueling (2014): +2 damage with a melee weapon in one hand and no other weapon", () => {
    const b = (items: Build["items"], extras = ["ID_5ET_OPT_PHB_DUELING"]): Build => ({
      cls: "ID_5ET_CLASS_PHB_FIGHTER",
      abilities: { strength: 16, dexterity: 14 },
      extras,
      items,
    });
    const sword = "ID_5ET_ITEM_PHB_LONGSWORD";
    expect(attack(reg, b([sword], []), "Longsword").damage).toBe("1d8+3");
    expect(attack(reg, b([sword]), "Longsword").damage).toBe("1d8+5");
    expect(attack(reg, b([sword, "ID_5ET_ITEM_PHB_SHIELD"]), "Longsword").damage).toBe("1d8+5");
    expect(attack(reg, b([{ id: sword, twoHanded: true }]), "Longsword").damage).toBe("1d10+3");
    expect(attack(reg, b([sword, "ID_5ET_ITEM_PHB_DAGGER"]), "Longsword").damage).toBe("1d8+3");
    expect(attack(reg, b(["ID_5ET_ITEM_PHB_LONGBOW"]), "Longbow").damage).toBe("1d8+2");
    expect(numberFindings(reg, b([sword]))).toEqual([]);
  });

  it("2024 Goliath: Powerful Build counts as one size larger for carrying", () => {
    const sh = sheetOf(reg, { cls: "ID_5ET_CLASS_XPHB_FIGHTER", race: "ID_5ET_RACE_XPHB_GOLIATH", abilities: { strength: 17 } });
    expect(sh.weight.capacity).toBe(510);
  });

  it("Wild Shape: a skill or save the druid is proficient in uses the form's ability with the druid's proficiency", () => {
    // PHB 2014 p.67: "You also retain all of your skill and saving throw proficiencies, in addition to gaining those
    // of the creature." A level 4 druid (proficiency +2) trained in Athletics, as a Strength 19 beast: +4 +2.
    const athletics = reg.all().find((e) => e.type === "Proficiency" && /athletics/i.test(e.name))!;
    const trained = {
      id: "ID_TEST_TRAINED",
      name: "Trained",
      type: "Feat",
      source: "test",
      supports: [],
      description: "",
      compendiumHidden: false,
      setters: {},
      rules: [{ kind: "grant", type: "Proficiency", id: athletics.id }],
    } as unknown as AElement;
    const beast = {
      id: "ID_TEST_BEAST",
      name: "Test Bear",
      type: "Companion",
      source: "test",
      supports: [],
      description: "",
      compendiumHidden: false,
      setters: Object.fromEntries(
        Object.entries({
          strength: "19",
          dexterity: "10",
          constitution: "16",
          intelligence: "2",
          wisdom: "13",
          charisma: "7",
          ac: "11",
          hp: "34",
          skills: "Perception +3",
        }).map(([k, value]) => [k, { value }]),
      ),
      rules: [],
    } as unknown as AElement;
    reg.addElements([trained]);
    reg.build();
    const r = resolve(
      character({
        cls: "ID_5ET_CLASS_PHB_DRUID",
        level: 4,
        abilities: { strength: 8, intelligence: 14, wisdom: 16 },
        extras: [trained.id],
      }),
      reg,
    );
    const sh = buildSheet(r);
    expect(sh.skills.find((s) => s.name === "athletics")!.bonus).toBe(-1 + 2);
    const form = formStats(r, beast, "wild shape");
    expect(form.skills.find((s) => s.name === "athletics")!.bonus).toBe(4 + 2);
    // Untrained: the beast's bare modifier. Its Perception is a proficiency the druid gains with the form: Wisdom +3 and
    // the druid's Proficiency Bonus, more than the stat block's +3.
    expect(form.skills.find((s) => s.name === "acrobatics")!.bonus).toBe(0);
    expect(form.skills.find((s) => s.name === "perception")!.bonus).toBe(3 + 2);
    // Saves: Intelligence and Wisdom are the druid's (proficient); Strength is the beast's, with no proficiency.
    expect(form.saves.strength).toBe(4);
    expect(form.saves.wisdom).toBe(3 + 2);
    expect(form.saves.intelligence).toBe(2 + 2);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("combat numbers on the full 5e.tools content", () => {
  const reg = C ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : undefined!;
  const named = (type: string, name: string, source: RegExp) =>
    reg.all().find((e) => e.type === type && e.name === name && source.test(e.id))!.id;
  const fighter14 = "ID_5ET_CLASS_PHB_FIGHTER";
  const fighter24 = "ID_5ET_CLASS_XPHB_FIGHTER";

  it("Thrown Weapon Fighting: +2 damage on a ranged attack with a thrown weapon, in both rule sets", () => {
    for (const [cls, style, p] of [
      [fighter14, named("Optional Feature", "Thrown Weapon Fighting", /_TCE_/), "PHB"],
      [fighter24, named("Feat", "Thrown Weapon Fighting", /_XPHB_/), "XPHB"],
    ] as const) {
      const b: Build = {
        cls,
        abilities: { strength: 16, dexterity: 14 },
        items: [`ID_5ET_ITEM_${p}_DART`, `ID_5ET_ITEM_${p}_HANDAXE`, `ID_5ET_ITEM_${p}_LONGBOW`],
      };
      const styled = { ...b, extras: [style] };
      // A dart is a ranged weapon with the Thrown property: every attack with it is a thrown one.
      // (A dart is also a finesse weapon: Strength +3 is the better modifier here.)
      expect(attack(reg, b, "Dart").damage).toBe("1d4+3");
      expect(attack(reg, styled, "Dart").damage).toBe("1d4+5");
      // A handaxe in the hand deals its plain damage; the line says what a throw adds.
      expect(attack(reg, styled, "Handaxe").damage).toBe("1d6+3");
      expect(attack(reg, styled, "Handaxe").notes).toMatch(/\+2 damage when thrown/);
      expect(attack(reg, styled, "Longbow").damage).toBe(attack(reg, b, "Longbow").damage);
      expect(numberFindings(reg, styled)).toEqual([]);
    }
  });

  it("Unarmed Fighting: d6, or d8 with nothing in either hand, plus Strength, in both rule sets", () => {
    for (const [cls, style, p] of [
      [fighter14, named("Optional Feature", "Unarmed Fighting", /_TCE_/), "PHB"],
      [fighter24, named("Feat", "Unarmed Fighting", /_XPHB_/), "XPHB"],
    ] as const) {
      const unarmed = (items: string[]) =>
        sheetOf(reg, { cls, abilities: { strength: 16 }, extras: [style], items }).attacks.find((a) => /^unarmed strike/i.test(a.name))!;
      expect(unarmed([]).damage).toBe("1d8+3");
      expect(unarmed([`ID_5ET_ITEM_${p}_SHIELD`]).damage).toBe("1d6+3");
      expect(unarmed([`ID_5ET_ITEM_${p}_LONGSWORD`]).damage).toBe("1d6+3");
      // One line for the strike, in both rule sets: the 2024 feat's data named two more.
      const lines = sheetOf(reg, { cls, abilities: { strength: 16 }, extras: [style] }).attacks.filter((a) =>
        /unarmed strike/i.test(a.name),
      );
      expect(lines.map((a) => a.name)).toEqual(["Unarmed Strike"]);
    }
  });

  it("Archery and Dueling give the same in both rule sets", () => {
    const bow = (cls: string, style: string, p: string) =>
      attack(reg, { cls, abilities: { dexterity: 16 }, extras: [style], items: [`ID_5ET_ITEM_${p}_LONGBOW`] }, "Longbow").bonus;
    expect(bow(fighter14, "ID_5ET_OPT_PHB_ARCHERY", "PHB")).toBe(7);
    expect(bow(fighter24, "ID_5ET_FEAT_XPHB_ARCHERY", "XPHB")).toBe(7);
    const duel = (items: Build["items"], cls = fighter24, style = "ID_5ET_FEAT_XPHB_DUELING") =>
      attack(reg, { cls, abilities: { strength: 16, dexterity: 14 }, extras: [style], items }, "Longsword")?.damage;
    const sword = "ID_5ET_ITEM_XPHB_LONGSWORD";
    expect(duel([sword])).toBe("1d8+5");
    expect(duel([sword, "ID_5ET_ITEM_XPHB_SHIELD"])).toBe("1d8+5");
    expect(duel([{ id: sword, twoHanded: true }])).toBe("1d10+3");
    expect(duel([sword, "ID_5ET_ITEM_XPHB_DAGGER"])).toBe("1d8+3");
    expect(duel(["ID_5ET_ITEM_PHB_LONGSWORD"], fighter14, "ID_5ET_OPT_PHB_DUELING")).toBe("1d8+5");
    // A bow in a duelist's hands gains nothing.
    const b: Build = {
      cls: fighter24,
      abilities: { dexterity: 14 },
      extras: ["ID_5ET_FEAT_XPHB_DUELING"],
      items: ["ID_5ET_ITEM_XPHB_LONGBOW"],
    };
    expect(attack(reg, b, "Longbow").damage).toBe("1d8+2");
    expect(numberFindings(reg, { ...b, items: [sword] })).toEqual([]);
  });

  it("Soul of the Forge: +1 AC in heavy armor and resistance to fire damage", () => {
    const soul = named("Archetype Feature", "Soul of the Forge", /_XGE_/);
    const cleric = (items: string[]): Build => ({ cls: "ID_5ET_CLASS_PHB_CLERIC", level: 6, extras: [soul], items });
    expect(sheetOf(reg, cleric(["ID_5ET_ITEM_PHB_PLATE_ARMOR"])).ac.value).toBe(19);
    expect(sheetOf(reg, cleric(["ID_5ET_ITEM_PHB_BREASTPLATE"])).ac.value).toBe(14);
    expect(sheetOf(reg, cleric([])).ac.value).toBe(10);
    expect(sheetOf(reg, cleric([])).defenses.resistances.map((x) => x.toLowerCase())).toContain("fire");
  });

  it("the 2024 Warforged's Integrated Protection: +1 AC", () => {
    const warforged = reg.all().find((e) => e.type === "Race" && e.name === "Warforged" && /_EFA_/.test(e.id))!.id;
    expect(sheetOf(reg, { cls: fighter24, race: warforged }).ac.value).toBe(11);
    expect(sheetOf(reg, { cls: fighter24, race: warforged, items: ["ID_5ET_ITEM_XPHB_PLATE_ARMOR"] }).ac.value).toBe(19);
  });

  it("carrying capacity doubles for Powerful Build and for the Bear totem", () => {
    const orc = reg.all().find((e) => e.type === "Race" && e.name === "Orc" && /_MPMM_/.test(e.id))!.id;
    expect(sheetOf(reg, { cls: fighter14, race: orc, abilities: { strength: 15 } }).weight.capacity).toBe(
      sheetOf(reg, { cls: fighter14, race: orc, abilities: { strength: 15 } }).abilities.find((a) => a.id === "strength")!.score * 30,
    );
    const bear = reg.all().find((e) => e.type === "Archetype Feature" && e.name === "Bear" && /TOTEM_WARRIOR_BEAR_6/.test(e.id))!.id;
    expect(sheetOf(reg, { cls: "ID_5ET_CLASS_PHB_BARBARIAN", level: 6, abilities: { strength: 18 }, extras: [bear] }).weight.capacity).toBe(
      540,
    );
  });

  it("a flying speed equal to the walking speed is that speed, not that speed and its bonuses again", () => {
    // MPMM Fairy: "you have a flying speed equal to your walking speed". Barbarian 5: 30 + 10 walking, so 40 flying.
    const fairy = reg.all().find((e) => e.type === "Race" && e.name === "Fairy" && /_MPMM_/.test(e.id))!.id;
    const sh = sheetOf(reg, { cls: "ID_5ET_CLASS_PHB_BARBARIAN", level: 5, race: fairy });
    expect(sh.speed).toBe(40);
    expect(sh.otherSpeeds.find((x) => x.kind === "fly")?.value).toBe(40);
  });

  it("Aura of Protection on Aurora's content too, in both rule sets", () => {
    const aurora = loadContentSet(`${homedir()}/.soulforge-test`, "aurora");
    for (const cls of ["ID_WOTC_PHB_CLASS_PALADIN", "ID_WOTC_PHB24_CLASS_PALADIN"]) {
      const saves = (level: number, charisma: number) => {
        const sh = sheetOf(aurora, { cls, level, abilities: { charisma } });
        return sh.abilities.map((a) => a.save - a.mod - (a.saveProficient ? sh.proficiency : 0));
      };
      expect(saves(5, 16)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(saves(6, 16)).toEqual([3, 3, 3, 3, 3, 3]);
      expect(saves(6, 8)).toEqual([1, 1, 1, 1, 1, 1]);
      expect(numberFindings(aurora, { cls, level: 6, abilities: { charisma: 16 } })).toEqual([]);
    }
  });

  it("a species' flying, swimming or climbing speed is the book's number, not twice it", () => {
    const speeds = (name: string, book: RegExp) => {
      const race = reg.all().find((e) => e.type === "Race" && e.name === name && book.test(e.id))!.id;
      return Object.fromEntries(sheetOf(reg, { cls: fighter14, race }).otherSpeeds.map((x) => [x.kind, x.value]));
    };
    expect(speeds("Aarakocra", /_EEPC_/)).toEqual({ fly: 50 }); // EEPC p.5
    expect(speeds("Triton", /_VGM_/)).toEqual({ swim: 30 }); // VGM p.115
    expect(speeds("Tabaxi", /_VGM_/)).toEqual({ climb: 20 }); // VGM p.115
    expect(speeds("Owlin", /_SCC_/)).toEqual({ fly: 30 }); // SCC p.29: equal to the walking speed
  });

  it("Wings Unfurled is not a standing flying speed", () => {
    const wings = named("Archetype Feature", "Wings Unfurled", /_FTD_/);
    // FTD p.13: the wings appear when Step of the Wind is used and "vanish at the end of your turn".
    expect(reg.get(wings)!.rules.filter((x) => x.kind === "stat" && /speed/.test(x.name))).toEqual([]);
    const sh = sheetOf(reg, { cls: "ID_5ET_CLASS_PHB_MONK", level: 6, race: "ID_5ET_RACE_PHB_HUMAN", extras: [wings] });
    expect(sh.otherSpeeds.find((x) => /fly/i.test(x.kind))).toBeUndefined();
    expect(sh.speed).toBe(45);
  });
});
