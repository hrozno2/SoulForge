/**
 * Weapons a feature's own text makes (audit 2026-12-24): the Armorer's Thunder Gauntlets and Lightning Launcher had no
 * attack line, so the subclass's only weapons were missing from the sheet and from Play. The same sentence ("counts
 * as a simple melee weapon ... deals 1d8 thunder damage on a hit") gives the 2025 Armorer's Thunder Pulse, Lightning
 * Launcher and Force Demolisher, a Path of the Beast's bite, claws and tail, and a Dhampir's bite. The converter's
 * part runs on data written here, so CI covers it; the sweep over every feature runs with SOULFORGE_RULES.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { convertFiveTools } from "./fivetools";
import { ARegistry } from "./registry";
import { buildSheet } from "./sheet";
import { weaponsFromText } from "./textMechanics";

const GAUNTLETS =
  "Each of the armor's gauntlets counts as a simple melee weapon while you aren't holding anything in it, and it deals {@damage 1d8} thunder damage on a hit. A creature hit by the gauntlet has disadvantage on attack rolls against targets other than you until the start of your next turn, as the armor magically emits a distracting pulse when the creature attacks someone else.";
const LAUNCHER =
  "A gemlike node appears on one of your armored fists or on the chest (your choice). It counts as a simple ranged weapon, with a normal range of 90 feet and a long range of 300 feet, and it deals {@damage 1d6} lightning damage on a hit. Once on each of your turns when you hit a creature with it, you can deal an extra {@damage 1d6} lightning damage to that target.";
const MODEL_2014 =
  "You can customize your Arcane Armor. When you do so, choose one of the following armor models: Guardian or Infiltrator. The model you choose gives you special benefits while you wear it. Each model includes a special weapon. When you attack with that weapon, you can add your Intelligence modifier, instead of Strength or Dexterity, to the attack and damage rolls.";
const MODEL_2024 =
  "You can customize your Arcane Armor. When you do so, choose one of the following armor models: Dreadnaught, Guardian, or Infiltrator. The model you choose gives you special benefits while you wear it. Each model includes a special weapon. When you attack with that weapon, you can add your Intelligence modifier, instead of your Strength or Dexterity modifier, to the attack and damage rolls.";

const feature = (source: string, name: string, level: number, entries: unknown[]) => ({
  name,
  source,
  className: "Artificer",
  classSource: source,
  subclassShortName: "Armorer",
  subclassSource: source,
  level,
  entries,
});
const ref = (source: string, name: string, level = 3) => ({
  type: "refSubclassFeature",
  subclassFeature: `${name}|Artificer|${source}|Armorer|${source}|${level}`,
});
const item = (name: string, text: string) => ({ type: "item", name, entries: [text] });
const artificer = (source: string) => ({
  class: [
    {
      name: "Artificer",
      source,
      hd: { number: 1, faces: 8 },
      classFeatures: [{ classFeature: `Artificer Specialist|Artificer|${source}|3`, gainSubclassFeature: true }],
      subclassTitle: "Artificer Specialist",
    },
  ],
  classFeature: [
    { name: "Artificer Specialist", source, className: "Artificer", classSource: source, level: 3, entries: ["Choose a specialist."] },
  ],
  subclass: [
    {
      name: "Armorer",
      shortName: "Armorer",
      source,
      className: "Artificer",
      classSource: source,
      subclassFeatures: [`Armorer|Artificer|${source}|Armorer|${source}|3`],
    },
  ],
});
const files = {
  "class/class-artificer.json": {
    class: [...artificer("TCE").class, ...artificer("EFA").class],
    classFeature: [...artificer("TCE").classFeature, ...artificer("EFA").classFeature],
    subclass: [...artificer("TCE").subclass, ...artificer("EFA").subclass],
    subclassFeature: [
      feature("TCE", "Armorer", 3, ["An Armorer.", ref("TCE", "Armor Model")]),
      feature("TCE", "Armor Model", 3, [
        MODEL_2014,
        {
          type: "entries",
          entries: [
            { type: "entries", name: "Guardian", entries: ["Front line.", { type: "list", items: [ref("TCE", "Thunder Gauntlets")] }] },
            { type: "entries", name: "Infiltrator", entries: ["Subtle.", { type: "list", items: [ref("TCE", "Lightning Launcher")] }] },
          ],
        },
      ]),
      feature("TCE", "Thunder Gauntlets", 3, [GAUNTLETS]),
      feature("TCE", "Lightning Launcher", 3, [LAUNCHER]),
      feature("EFA", "Armorer", 3, ["An Armorer.", ref("EFA", "Armor Model")]),
      feature("EFA", "Armor Model", 3, [MODEL_2024, ref("EFA", "Dreadnaught"), ref("EFA", "Guardian"), ref("EFA", "Infiltrator")]),
      feature("EFA", "Dreadnaught", 3, [
        "You design your armor to become a towering juggernaut in battle. It has the following features:",
        {
          type: "list",
          style: "list-hang-notitle",
          items: [
            item(
              "Force Demolisher",
              "An arcane wrecking ball or sledgehammer projects from your armor. The demolisher counts as a Simple Melee weapon with the Reach property, and it deals {@damage 1d10} Force damage on a hit. If you hit a creature that is at least one size smaller than you with the demolisher, you can push the creature up to 10 feet straight away from yourself or pull the creature up to 10 feet toward yourself.",
            ),
            item("Giant Stature", "As a Bonus Action, you transform and enlarge your armor for 1 minute."),
          ],
        },
      ]),
      feature("EFA", "Guardian", 3, [
        "You design your armor to be in the front line of conflict. It has the following features:",
        {
          type: "list",
          style: "list-hang-notitle",
          items: [
            item(
              "Thunder Pulse",
              "You can discharge concussive blasts with strikes from your armor. The pulse counts as a Simple Melee weapon and deals {@damage 1d8} Thunder damage on a hit. A creature hit by the pulse has Disadvantage on attack rolls against targets other than you until the start of your next turn.",
            ),
            item(
              "Defensive Field",
              "While Bloodied, you can take a Bonus Action to gain Temporary Hit Points equal to your Artificer level.",
            ),
          ],
        },
      ]),
      feature("EFA", "Infiltrator", 3, [
        "You customize your armor for subtler undertakings. It has the following features:",
        {
          type: "list",
          style: "list-hang-notitle",
          items: [
            item(
              "Lightning Launcher",
              "A gemlike node appears on your armor, from which you can shoot bolts of lightning. The launcher counts as a Simple Ranged weapon with a normal range of 90 feet and a long range of 300 feet, and it deals {@damage 1d6} Lightning damage on a hit. Once on each of your turns when you hit a creature with the launcher, you can deal an extra {@damage 1d6} Lightning damage to that target.",
            ),
            item("Powered Steps", "Your Speed increases by 5 feet."),
          ],
        },
      ]),
    ],
  },
  "class/class-barbarian.json": {
    class: [
      {
        name: "Barbarian",
        source: "PHB",
        hd: { number: 1, faces: 12 },
        classFeatures: [{ classFeature: "Primal Path|Barbarian|PHB|3", gainSubclassFeature: true }],
        subclassTitle: "Primal Path",
      },
    ],
    classFeature: [
      { name: "Primal Path", source: "PHB", className: "Barbarian", classSource: "PHB", level: 3, entries: ["Choose a path."] },
    ],
    subclass: [
      {
        name: "Path of the Beast",
        shortName: "Beast",
        source: "TCE",
        className: "Barbarian",
        classSource: "PHB",
        subclassFeatures: ["Form of the Beast|Barbarian|PHB|Beast|TCE|3"],
      },
    ],
    subclassFeature: [
      {
        name: "Form of the Beast",
        source: "TCE",
        className: "Barbarian",
        classSource: "PHB",
        subclassShortName: "Beast",
        subclassSource: "TCE",
        level: 3,
        entries: [
          "When you enter your rage, you can transform, revealing the bestial power within you. Until the rage ends, you manifest a natural weapon. It counts as a simple melee weapon for you, and you add your Strength modifier to the attack and damage rolls when you attack with it, as normal.",
          "You choose the weapon's form each time you rage:",
          {
            type: "list",
            style: "list-hang-notitle",
            items: [
              {
                type: "item",
                name: "Bite",
                entry:
                  "Your mouth transforms into a bestial muzzle or great mandibles (your choice). It deals {@damage 1d8} piercing damage on a hit. Once on each of your turns when you damage a creature with this bite, you regain a number of hit points equal to your proficiency bonus, provided you have less than half your hit points when you hit.",
              },
              {
                type: "item",
                name: "Claws",
                entry:
                  "Each of your hands transforms into a claw, which you can use as a weapon if it's empty. It deals {@damage 1d6} slashing damage on a hit. Once on each of your turns when you attack with a claw using the {@action Attack} action, you can make one additional claw attack as part of the same action.",
              },
              {
                type: "item",
                name: "Tail",
                entry:
                  "You grow a lashing, spiny tail, which deals {@damage 1d8} piercing damage on a hit and has the reach property. If a creature you can see within 10 feet of you hits you with an attack roll, you can use your reaction to swipe your tail and roll a {@dice d8}, applying a bonus to your AC equal to the number rolled, potentially causing the attack to miss you.",
              },
            ],
          },
        ],
      },
    ],
  },
  "races.json": {
    race: [
      {
        name: "Dhampir",
        source: "VRGR",
        size: ["M"],
        speed: 35,
        entries: [
          {
            type: "entries",
            name: "Vampiric Bite",
            entries: [
              "Your fanged bite is a natural weapon, which counts as a simple melee weapon with which you are proficient. You add your Constitution modifier, instead of your Strength modifier, to the attack and damage rolls when you attack with this bite. It deals {@damage 1d4} piercing damage on a hit. While you are missing half or more of your hit points, you have advantage on attack rolls you make with this bite.",
            ],
          },
        ],
      },
    ],
  },
};

describe("a weapon a feature's text makes is an attack line", () => {
  const reg = new ARegistry();
  reg.addElements(convertFiveTools({ files: files as never }));
  reg.build();
  const cls = (name: string, source: string) => reg.ofType("Class").find((c) => c.name === name && c.id.includes(`_${source}_`))!;
  /** A level 3 character of the class with the subclass and each further choice named. */
  const build = (className: string, source: string, scores: Partial<Character["abilityBase"]>, picks: RegExp[]): Character => {
    let ch: Character = {
      ...newCharacter(),
      abilityMethod: "manual",
      classes: [{ classId: cls(className, source).id, level: 3 }] as Character["classes"],
    };
    ch = { ...ch, abilityBase: { ...ch.abilityBase, ...scores } };
    for (const p of picks) {
      const slot = resolve(ch, reg).slots.find((s) => s.options.some((o) => p.test(o.name)));
      expect(slot, String(p)).toBeTruthy();
      ch = { ...ch, selections: { ...ch.selections, [slot!.key]: [slot!.options.find((o) => p.test(o.name))!.id] } };
    }
    return ch;
  };
  const attacks = (ch: Character) =>
    buildSheet(resolve(ch, reg))
      .attacks.filter((a) => a.name !== "Unarmed Strike")
      .map((a) => `${a.name} ${a.bonus >= 0 ? "+" : ""}${a.bonus} ${a.damage} ${a.damageType} [${a.properties}] (${a.notes})`);

  it("reads the sentence: a simple melee or ranged weapon, its die and damage type, its range and reach", () => {
    expect(weaponsFromText("Thunder Gauntlets", `<p>${GAUNTLETS.replace(/\{@damage ([^}]+)\}/g, "$1")}</p>`)).toEqual([
      { name: "Thunder Gauntlets", die: "1d8", damageType: "thunder", ability: "str", ranged: false, properties: "simple" },
    ]);
    expect(weaponsFromText("Lightning Launcher", `<p>${LAUNCHER.replace(/\{@damage ([^}]+)\}/g, "$1")}</p>`)).toEqual([
      { name: "Lightning Launcher", die: "1d6", damageType: "lightning", ability: "dex", ranged: true, properties: "simple, range 90/300" },
    ]);
    // Extra damage on a hit, a save's damage and a spell's are not weapons of the feature's own.
    expect(
      weaponsFromText(
        "Divine Strike",
        "<p>Once on each of your turns when you hit a creature with a weapon attack, you can cause the attack to deal an extra 1d8 radiant damage to the target.</p>",
      ),
    ).toEqual([]);
    expect(
      weaponsFromText(
        "Shadow Blade",
        "<p>You weave together threads of shadow to create a sword. It counts as a simple melee weapon with which you are proficient.</p>",
      ),
    ).toEqual([]);
  });

  it("Tasha's Armorer: Thunder Gauntlets and Lightning Launcher, with Intelligence when it is higher (TCE p.15-16)", () => {
    // Intelligence 16, Strength 8, Dexterity 14: +2 proficiency at level 3.
    const scores = { intelligence: 16, strength: 8, dexterity: 14 };
    expect(attacks(build("Artificer", "TCE", scores, [/^Armorer$/, /^Guardian$/]))).toEqual([
      "Thunder Gauntlets +5 1d8+3 thunder [simple] (Thunder Gauntlets)",
    ]);
    expect(attacks(build("Artificer", "TCE", scores, [/^Armorer$/, /^Infiltrator$/]))).toEqual([
      "Lightning Launcher +5 1d6+3 lightning [simple, range 90/300] (Lightning Launcher)",
    ]);
    // Strength above Intelligence: the weapon's usual ability stays (the text says "can").
    expect(attacks(build("Artificer", "TCE", { intelligence: 10, strength: 18, dexterity: 12 }, [/^Armorer$/, /^Guardian$/]))).toEqual([
      "Thunder Gauntlets +6 1d8+4 thunder [simple] (Thunder Gauntlets)",
    ]);
    // A simple ranged weapon is Dexterity's, not the better of Strength and Dexterity.
    expect(attacks(build("Artificer", "TCE", { intelligence: 8, strength: 18, dexterity: 12 }, [/^Armorer$/, /^Infiltrator$/]))).toEqual([
      "Lightning Launcher +3 1d6+1 lightning [simple, range 90/300] (Lightning Launcher)",
    ]);
  });

  it("the 2025 Armorer: each model's weapon under its own name (EFA)", () => {
    const scores = { intelligence: 16, strength: 8, dexterity: 14 };
    expect(attacks(build("Artificer", "EFA", scores, [/^Armorer$/, /^Guardian$/]))).toEqual([
      "Thunder Pulse +5 1d8+3 thunder [simple] (Guardian)",
    ]);
    expect(attacks(build("Artificer", "EFA", scores, [/^Armorer$/, /^Infiltrator$/]))).toEqual([
      "Lightning Launcher +5 1d6+3 lightning [simple, range 90/300] (Infiltrator)",
    ]);
    expect(attacks(build("Artificer", "EFA", scores, [/^Armorer$/, /^Dreadnaught$/]))).toEqual([
      "Force Demolisher +5 1d10+3 force [simple, reach] (Dreadnaught)",
    ]);
  });

  it("a Path of the Beast's natural weapons: bite, claws and tail, with Strength (TCE p.24)", () => {
    expect(attacks(build("Barbarian", "PHB", { strength: 16, dexterity: 18 }, [/Path of the Beast/]))).toEqual([
      "Bite +5 1d8+3 piercing [simple] (Form of the Beast)",
      "Claws +5 1d6+3 slashing [simple] (Form of the Beast)",
      "Tail +5 1d8+3 piercing [simple, reach] (Form of the Beast)",
    ]);
  });

  it("a Dhampir's bite uses Constitution (VRGR p.16)", () => {
    const race = reg.ofType("Race").find((r) => r.name === "Dhampir")!;
    const ch: Character = {
      ...newCharacter(),
      abilityMethod: "manual",
      race: race.id,
      classes: [{ classId: cls("Barbarian", "PHB").id, level: 1 }] as Character["classes"],
    };
    expect(attacks({ ...ch, abilityBase: { ...ch.abilityBase, strength: 16, constitution: 14 } })).toEqual([
      "Vampiric Bite +4 1d4+2 piercing [simple] (Vampiric Bite)",
    ]);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("every feature of the full content that counts as a simple weapon", () => {
  it("has an attack line", () => {
    const reg = loadContentSet(homedir() + "/.soulforge-test", "5etools");
    const TYPES = /^(Class Feature|Archetype Feature|Racial Trait|Feat|Feat Feature|Background Feature|Optional Feature)$/;
    const without = reg
      .all()
      .filter((e) => e.origin === "5etools" && TYPES.test(e.type))
      .filter((e) => /\bcounts as an? simple (?:melee|ranged) weapon\b/i.test(e.description.replace(/<[^>]+>/g, " ")))
      .filter((e) => !e.attacks?.length)
      .map((e) => `${e.name} (${e.source})`);
    expect(without).toEqual([]);
    const named = (id: string) =>
      reg.get(id)?.attacks?.map((a) => `${a.name} ${a.die || "by level"} ${a.damageType} ${a.ability}/${a.orAbility ?? ""}`);
    expect(named("ID_5ET_SF_TCE_ARMORER_THUNDER_GAUNTLETS_3")).toEqual(["Thunder Gauntlets 1d8 thunder str/int"]);
    expect(named("ID_5ET_SF_TCE_ARMORER_LIGHTNING_LAUNCHER_3")).toEqual(["Lightning Launcher 1d6 lightning dex/int"]);
    // The 2025 weapons' dice grow at level 15, so each is a formula; bodyNumbers.test.ts reads the sheet at each level.
    for (const [model, line] of [
      ["GUARDIAN", "Thunder Pulse by level thunder str/int"],
      ["INFILTRATOR", "Lightning Launcher by level lightning dex/int"],
      ["DREADNAUGHT", "Force Demolisher by level force str/int"],
    ]) {
      const id = `ID_5ET_SF_EFA_ARMORER_${model}_3`;
      expect(named(id)).toEqual([line]);
      expect(reg.get(id)?.attacks?.[0].dieFormula, model).toBeTruthy();
    }
  }, 600_000);
});
