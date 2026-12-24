/**
 * Species, subraces, replaced traits and class features replaced by Tasha's optional ones (audit 2026-12-24).
 * A subrace's own senses, a subrace that replaces a species trait, the choices of a "Variant" subrace, options a trait
 * only lists, corrections to 5e.tools' own data, and the later parts of an optional class feature. The converter's
 * part runs on small data written here and on the bundled free rules, so CI covers it; the sweeps over every species
 * run with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { autoFill } from "./autofill";
import { newCharacter, type Character } from "./character";
import { resolve, skippable, stillToChoose } from "./engine";
import { additionalSpellRules, convertFiveTools } from "./fivetools";
import { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";
import { speedFromText } from "./textMechanics";
import type { AElement, ARule } from "./types";

const trait = (name: string, text: string, overwrite?: string) => ({
  type: "entries",
  name,
  entries: [text],
  ...(overwrite ? { data: { overwrite } } : {}),
});
const spell = (name: string, level: number) => ({
  name,
  source: "PHB",
  level,
  school: "E",
  time: [{ number: 1, unit: "action" }],
  range: { type: "point", distance: { type: "feet", amount: 30 } },
  components: { v: true },
  duration: [{ type: "instant" }],
  entries: [`${name}.`],
});
const INFERNAL = [
  {
    innate: { "3": { daily: { "1": ["hellish rebuke#2"] } }, "5": { daily: { "1": ["darkness"] } } },
    ability: "cha",
    known: { "1": ["thaumaturgy#c"] },
  },
];
const files = {
  "languages.json": { language: ["Common", "Elvish", "Infernal", "Draconic"].map((name) => ({ name, source: "PHB", type: "standard" })) },
  "spells/spells-phb.json": {
    spell: [
      spell("Thaumaturgy", 0),
      spell("Hellish Rebuke", 1),
      spell("Darkness", 2),
      spell("Ray of Sickness", 1),
      spell("Crown of Madness", 2),
      spell("Gust", 0),
      spell("Gust of Wind", 2),
      spell("Alarm", 1),
      spell("Mage Armor", 1),
      spell("Arcane Lock", 2),
    ],
  },
  "races.json": {
    race: [
      {
        name: "Human",
        source: "PHB",
        size: ["M"],
        speed: 30,
        ability: [{ str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }],
        languageProficiencies: [{ common: true, anyStandard: 1 }],
        entries: [],
      },
      {
        name: "Elf",
        source: "PHB",
        size: ["M"],
        speed: 30,
        darkvision: 60,
        languageProficiencies: [{ common: true, elvish: true }],
        entries: [trait("Darkvision", "You can see in dim light within 60 feet of you as if it were bright light.")],
      },
      {
        name: "Genasi",
        source: "EEPC",
        size: ["M"],
        speed: 30,
        languageProficiencies: [{ common: true }],
        entries: [],
      },
      {
        name: "Tiefling",
        source: "PHB",
        size: ["M"],
        speed: 30,
        darkvision: 60,
        ability: [{ cha: 2, int: 1 }],
        resist: ["fire"],
        additionalSpells: INFERNAL,
        languageProficiencies: [{ common: true, infernal: true }],
        entries: [
          trait("Hellish Resistance", "You have resistance to fire damage."),
          trait("Infernal Legacy", "You know the {@spell thaumaturgy} cantrip."),
        ],
      },
      {
        name: "Dragonborn",
        source: "PHB",
        size: ["M"],
        speed: 30,
        resist: [{ choose: { from: ["acid", "cold", "fire", "lightning", "poison"] } }],
        languageProficiencies: [{ common: true, draconic: true }],
        entries: [
          trait("Draconic Ancestry", "You have draconic ancestry. Choose one type of dragon from the Draconic Ancestry table."),
          trait("Breath Weapon", "You can use your action to exhale destructive energy."),
          trait("Damage Resistance", "You have resistance to the damage type associated with your draconic ancestry."),
        ],
      },
      {
        name: "Half-Elf",
        source: "PHB",
        size: ["M"],
        speed: 30,
        darkvision: 60,
        skillProficiencies: [{ any: 2 }],
        languageProficiencies: [{ common: true, elvish: true }],
        entries: [trait("Skill Versatility", "You gain proficiency in two skills of your choice.")],
      },
      {
        name: "Dwarf",
        source: "PHB",
        size: ["M"],
        speed: 25,
        darkvision: 60,
        languageProficiencies: [{ common: true }],
        entries: [],
      },
      {
        name: "Simic Hybrid",
        source: "GGR",
        size: ["M"],
        speed: 30,
        darkvision: 60,
        languageProficiencies: [{ common: true }],
        entries: [
          {
            type: "entries",
            name: "Animal Enhancement",
            entries: [
              "Your body has been altered to incorporate certain animal characteristics.",
              "At 1st level, choose one of the following options:",
              {
                type: "list",
                style: "list-hang-notitle",
                items: [
                  { type: "item", name: "Manta Glide", entry: "You have ray-like fins that you can use as wings to slow your fall." },
                  { type: "item", name: "Nimble Climber", entry: "You have a climbing speed equal to your walking speed." },
                  {
                    type: "item",
                    name: "Underwater Adaptation",
                    entry: "You can breathe air and water, and you have a swimming speed equal to your walking speed.",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        name: "Tiefling",
        source: "XPHB",
        size: ["M"],
        speed: 30,
        darkvision: 60,
        entries: [trait("Darkvision", "You have {@sense Darkvision|XPHB} with a range of 60 feet.")],
        _versions: [
          { name: "Tiefling; Abyssal Legacy", source: "XPHB", darkvision: 120, resist: ["poison"] },
          { name: "Tiefling; Infernal Legacy", source: "XPHB", resist: ["fire"] },
        ],
      },
    ],
    subrace: [
      { raceName: "Human", raceSource: "PHB", source: "PHB" },
      {
        name: "Variant",
        raceName: "Human",
        raceSource: "PHB",
        source: "PHB",
        ability: [{ choose: { from: ["str", "dex", "con", "int", "wis", "cha"], count: 2 } }],
        skillProficiencies: [{ any: 1 }],
        overwrite: { ability: true },
        entries: [trait("Skills", "You gain proficiency in one skill of your choice.")],
      },
      {
        name: "Drow",
        raceName: "Elf",
        raceSource: "PHB",
        source: "PHB",
        darkvision: 120,
        entries: [trait("Superior Darkvision", "Your darkvision has a radius of 120 feet.", "Darkvision")],
      },
      {
        name: "Fire",
        raceName: "Genasi",
        raceSource: "EEPC",
        source: "EEPC",
        darkvision: 60,
        resist: ["fire"],
        entries: [trait("Darkvision", "You can see in dim light within 60 feet of you as if it were bright light.")],
      },
      {
        name: "Baalzebul",
        raceName: "Tiefling",
        raceSource: "PHB",
        source: "MTF",
        additionalSpells: [
          {
            innate: { "3": { daily: { "1": ["ray of sickness#2"] } }, "5": { daily: { "1": ["crown of madness"] } } },
            ability: "cha",
            known: { "1": ["thaumaturgy#c"] },
          },
        ],
        entries: [trait("Legacy of Maladomini", "You know the {@spell thaumaturgy} cantrip.", "Infernal Legacy")],
      },
      {
        name: "Variant; Winged",
        raceName: "Tiefling",
        raceSource: "PHB",
        source: "SCAG",
        speed: { walk: 30, fly: 30 },
        ability: [{ int: 1, choose: { from: ["dex", "cha"], count: 1, amount: 2 } }],
        additionalSpells: null,
        overwrite: { ability: true },
        entries: [
          trait(
            "Winged",
            "You have bat-like wings sprouting from your shoulder blades. You have a flying speed of 30 feet.",
            "Infernal Legacy",
          ),
        ],
      },
      {
        name: "Draconblood",
        raceName: "Dragonborn",
        raceSource: "PHB",
        source: "EGW",
        darkvision: 60,
        resist: null,
        entries: [
          trait("Darkvision", "You can see in dim light within 60 feet of you as if it were bright light."),
          trait(
            "Forceful Presence",
            "When you make a Charisma (Intimidation or Persuasion) check, you can do so with advantage.",
            "Damage Resistance",
          ),
          trait(
            "Draconic Ancestry",
            "You have draconic ancestry. Choose one type of dragon from the Draconic Ancestry table.",
            "Draconic Ancestry",
          ),
        ],
      },
      {
        name: "Variant; Mark of Storm",
        raceName: "Half-Elf",
        raceSource: "PHB",
        source: "ERLW",
        skillProficiencies: null,
        resist: ["lightning"],
        additionalSpells: [{ expanded: { s2: ["gust of wind"] }, ability: "cha", known: { "1": ["gust#c"] } }],
        entries: [
          trait("Windwright's Intuition", "When you make a Dexterity (Acrobatics) check, you can roll a d4.", "Skill Versatility"),
          trait(
            "Headwinds",
            "You know the {@spell gust} cantrip. Starting at 3rd level, you can cast the {@spell gust of wind} spell once with this trait, and you regain the ability to cast it when you finish a long rest.",
          ),
        ],
      },
      {
        name: "Mark of Warding",
        raceName: "Dwarf",
        raceSource: "PHB",
        source: "ERLW",
        additionalSpells: [{ expanded: { s1: ["alarm"], s2: ["arcane lock"] }, ability: "int", known: { "1": ["alarm", "mage armor"] } }],
        entries: [
          trait(
            "Wards and Seals",
            "You can cast the {@spell alarm} and {@spell mage armor} spells with this trait. Starting at 3rd level, you can also cast the {@spell arcane lock} spell with it. Once you cast any of these spells with this trait, you can't cast that spell with it again until you finish a long rest.",
          ),
        ],
      },
    ],
  },
};

describe("species and subraces, on data written here", () => {
  const reg = new ARegistry();
  reg.addElements(convertFiveTools({ files: files as never }));
  reg.build();
  const race = (name: string, source = "PHB") => reg.ofType("Race").find((r) => r.name === name && r.id.includes(`_${source}_`))!;
  const withSub = (raceName: string, sub?: RegExp, source = "PHB", picks: RegExp[] = []): Character => {
    let ch: Character = { ...newCharacter(), race: race(raceName, source).id };
    for (const p of [sub, ...picks]) {
      if (!p) continue;
      const slot = resolve(ch, reg).slots.find((s) => s.options.some((o) => p.test(o.name)))!;
      ch = { ...ch, selections: { ...ch.selections, [slot.key]: [slot.options.find((o) => p.test(o.name))!.id] } };
    }
    return ch;
  };
  const built = (ch: Character) => {
    const r = resolve(autoFill(ch, reg), reg);
    return { r, sheet: buildSheet(r), traits: r.active.filter((a) => a.el.type === "Racial Trait").map((a) => a.el.name) };
  };
  const spellsOf = (el: AElement) =>
    el.rules
      .filter((x) => x.kind === "grant" && x.type === "Spell")
      .map((x) => reg.get((x as { id: string }).id)?.name)
      .sort();

  it("a subrace's own darkvision counts: a Drow sees 120 feet, a Fire Genasi and a Draconblood 60", () => {
    // PHB p.24 (Superior Darkvision), EEPC p.9, EGW p.168.
    expect(built(withSub("Elf", /^Drow/)).sheet.vision).toEqual(["Darkvision 120 ft"]);
    expect(built(withSub("Genasi", /^Fire/, "EEPC")).sheet.vision).toEqual(["Darkvision 60 ft"]);
    expect(built(withSub("Dragonborn", /Draconblood/)).sheet.vision).toEqual(["Darkvision 60 ft"]);
    // The trait the subrace's replaces is not listed beside it.
    expect(built(withSub("Elf", /^Drow/)).traits).toEqual(["Superior Darkvision"]);
  });

  it("the choices of a Variant subrace are required once it is taken", () => {
    // PHB p.31, Variant Human Traits: two different scores +1 and one skill, with the feat.
    const r = resolve(withSub("Human", /^Variant Human/), reg);
    const mine = r.slots.filter((s) => s.owner.name === "Variant Human" && !/CUSTOMIZED/.test(s.rule.requirements ?? ""));
    expect(mine.map((s) => s.rule.name).sort()).toEqual(["Variant (+1)", "Variant skill"]);
    expect(mine.every((s) => !s.declined && stillToChoose(s))).toBe(true);
    const open = checkCharacter(r, buildSheet(r), [])
      .filter((f) => /required choice/i.test(f.rule))
      .map((f) => f.detail);
    expect(open.some((d) => /^Variant.*\(\+1\): 0 of 2/.test(d))).toBe(true);
    expect(open.some((d) => /^Variant.*skill: 0 of 1/.test(d))).toBe(true);
    // Filled in, the two increases are on the sheet.
    const before = buildSheet(r).abilities.reduce((t, a) => t + a.score, 0);
    const after = built(withSub("Human", /^Variant Human/)).sheet.abilities.reduce((t, a) => t + a.score, 0);
    expect(after - before).toBe(2);
  });

  it("skippable: a species' own choice is turned down only when it is marked optional", () => {
    expect(skippable({ name: "Variant (+1)" }, { type: "Sub Race", name: "Variant Human" })).toBe(false);
    expect(skippable({ name: "Variant; Winged (+2)" }, { type: "Sub Race", name: "Variant; Winged Tiefling" })).toBe(false);
    expect(skippable({ name: "Variant feature (choose 1)" }, { type: "Racial Trait", name: "Variant; Drow Descent Half-Elf" })).toBe(false);
    expect(skippable({ name: "Anything", optional: true }, { type: "Sub Race", name: "Variant Human" })).toBe(true);
    // What was a variant choice before still is.
    expect(skippable({ name: "Variant Feature" }, { type: "Background", name: "Noble" })).toBe(true);
    expect(skippable({ name: "Optional class feature: Favored Foe (Ranger 1)" }, { type: "Class", name: "Ranger" })).toBe(true);
  });

  it("a subrace that replaces a species trait takes the trait and what it gave", () => {
    // MTF p.21: Legacy of Maladomini replaces Infernal Legacy. The species' own spells go with it.
    const baal = built(withSub("Tiefling", /Baalzebul/));
    expect(baal.traits).toEqual(["Hellish Resistance", "Legacy of Maladomini"]);
    const baalSub = reg.ofType("Sub Race").find((e) => /Baalzebul/.test(e.name))!;
    const tiefling = race("Tiefling");
    const speciesSpells = tiefling.rules.filter((x) => x.kind === "grant" && x.type === "Spell");
    expect(speciesSpells.length).toBe(3);
    expect(speciesSpells.every((x) => (x.requirements ?? "").includes(`!${baalSub.id}`))).toBe(true);
    expect(spellsOf(baalSub)).toEqual(["Crown of Madness", "Ray of Sickness", "Thaumaturgy"]);
    // SCAG p.118: a winged tiefling has no racial spells at all, and flies 30 feet.
    const winged = built(withSub("Tiefling", /Winged/));
    expect(winged.traits).toEqual(["Hellish Resistance", "Winged"]);
    const wingedSub = reg.ofType("Sub Race").find((e) => /Winged/.test(e.name))!;
    expect(spellsOf(wingedSub)).toEqual([]);
    expect(speciesSpells.every((x) => (x.requirements ?? "").includes(`!${wingedSub.id}`))).toBe(true);
    expect(winged.sheet.otherSpeeds).toEqual([{ kind: "fly", value: 30 }]);
    expect(winged.sheet.defenses.resistances).toEqual(["fire"]);
    // A tiefling of no such subrace keeps Infernal Legacy.
    expect(resolve({ ...newCharacter(), race: tiefling.id }, reg).active.map((a) => a.el.name)).toContain("Infernal Legacy");
  });

  it("a subrace that sets a field to nothing takes the species' away: no Damage Resistance for a Draconblood", () => {
    // EGW p.168: Forceful Presence in place of Damage Resistance.
    const d = built(withSub("Dragonborn", /Draconblood/));
    expect(d.sheet.defenses.resistances).toEqual([]);
    expect(d.r.slots.some((s) => /Damage resistance/.test(s.rule.name))).toBe(false);
    expect(d.traits.sort()).toEqual(["Breath Weapon", "Darkvision", "Draconic Ancestry", "Forceful Presence"]);
  });

  it("a trait's list of options is not the trait's own text: Manta Glide gives no swimming speed", () => {
    // GGR p.20: the climbing and swimming speeds belong to Nimble Climber and Underwater Adaptation.
    expect(built(withSub("Simic Hybrid", undefined, "GGR", [/Manta Glide/])).sheet.otherSpeeds).toEqual([]);
    expect(built(withSub("Simic Hybrid", undefined, "GGR", [/Nimble Climber/])).sheet.otherSpeeds).toEqual([{ kind: "climb", value: 30 }]);
    expect(built(withSub("Simic Hybrid", undefined, "GGR", [/Underwater Adaptation/])).sheet.otherSpeeds).toEqual([
      { kind: "swim", value: 30 },
    ]);
  });

  it("the 2024 Tiefling's Abyssal legacy has the species' Darkvision, 60 feet", () => {
    // PHB 2024 p.197: Darkvision 60 feet for every legacy; 5e.tools' data gives the Abyssal one 120.
    expect(built(withSub("Tiefling", /Abyssal/, "XPHB")).sheet.vision).toEqual(["Darkvision 60 ft"]);
    expect(built(withSub("Tiefling", /Infernal/, "XPHB")).sheet.vision).toEqual(["Darkvision 60 ft"]);
  });

  it("dragonmark spells the trait's text gives and 5e.tools' data leaves out", () => {
    const rulesOf = (re: RegExp) =>
      reg
        .ofType("Sub Race")
        .find((e) => re.test(e.name))!
        .rules.filter((x): x is Extract<ARule, { kind: "grant" }> => x.kind === "grant" && x.type === "Spell")
        .map((x) => `${reg.get(x.id)?.name} ${x.level ?? 1} ${(x as { uses?: string }).uses ?? ""}`.trim())
        .sort();
    // ERLW p.50, Headwinds: gust of wind once a long rest from 3rd level.
    expect(rulesOf(/Mark of Storm/)).toEqual(["Gust 1", "Gust of Wind 3 1/Long Rest"]);
    // ERLW p.51, Wards and Seals: alarm and mage armor, arcane lock from 3rd level, each once a long rest.
    expect(rulesOf(/Mark of Warding/)).toEqual(["Alarm 1 1/Long Rest", "Arcane Lock 3 1/Long Rest", "Mage Armor 1 1/Long Rest"]);
  });
});

describe("readers", () => {
  it("a spell set with no spells is no choice: the one real set is given outright", () => {
    // TCE p.57, Primal Awareness: the five spells, nothing to choose.
    const out: AElement[] = [];
    const got = additionalSpellRules(
      [{ name: "Primeval Awareness" }, { name: "Primal Awareness", prepared: { "3": ["speak with animals"], "5": ["beast sense"] } }],
      "Primal Awareness",
      "TCE",
      out,
    );
    expect(got.rules.map((r) => r.kind)).toEqual(["grant", "grant"]);
    expect(out.filter((e) => e.type === "Spell Set")).toEqual([]);
    // Two real sets stay a choice of one.
    const two = additionalSpellRules([{ known: { "1": ["light#c"] } }, { known: { "1": ["guidance#c"] } }], "Two", "PHB", []);
    expect(two.rules).toEqual([expect.objectContaining({ kind: "select", type: "Spell Set", number: 1 })]);
  });

  it("'your walking speed increases by 5' without the word feet (Roving, TCE p.56)", () => {
    const rules = speedFromText(
      "Your walking speed increases by 5, and you gain a climbing speed and a swimming speed equal to your walking speed.",
    );
    expect(rules).toContainEqual(expect.objectContaining({ kind: "stat", name: "innate speed:misc", value: "5" }));
    expect(rules).toContainEqual(expect.objectContaining({ kind: "stat", name: "innate speed:climb" }));
    expect(rules).toContainEqual(expect.objectContaining({ kind: "stat", name: "innate speed:swim" }));
  });
});

describe("the bundled free rules (2024)", () => {
  const reg = loadContentSet("", "srd");
  const P = "XPHB";
  const build = (cls: string, level: number, raceName: string, picks: RegExp[] = [], fill = true) => {
    let ch: Character = {
      ...newCharacter(),
      race: reg.ofType("Race").find((r) => r.name === raceName && r.id.includes(`_${P}_`))!.id,
      classes: [{ classId: `ID_5ET_CLASS_${P}_${cls}`, level }],
    };
    for (const p of picks) {
      const slot = resolve(ch, reg).slots.find((s) => s.options.some((o) => p.test(o.name)))!;
      ch = { ...ch, selections: { ...ch.selections, [slot.key]: [slot.options.find((o) => p.test(o.name))!.id] } };
    }
    const r = resolve(fill ? autoFill(ch, reg) : ch, reg);
    return { r, sheet: buildSheet(r) };
  };

  it("a Tiefling of the Abyssal legacy has Darkvision 60 feet", () => {
    expect(build("FIGHTER", 1, "Tiefling", [/Abyssal Legacy/]).sheet.vision).toEqual(["Darkvision 60 ft"]);
  });

  it("a Rogue knows Thieves' Cant and one other language of the player's choice", () => {
    // PHB 2024, Rogue 1, Thieves' Cant; SRD 5.2 the same.
    const { r } = build("ROGUE", 1, "Human", [], false);
    const slot = r.slots.find((s) => s.owner.name === "Thieves' Cant" && s.rule.type === "Language")!;
    expect(slot.rule.number).toBe(1);
    expect(stillToChoose(slot)).toBe(true);
    const filled = build("ROGUE", 1, "Human");
    // Common, the species' two, Thieves' Cant and the Rogue's one more.
    expect(filled.sheet.proficiencies.languages.length).toBe(5);
    expect(filled.sheet.proficiencies.languages).toContain("Thieves' Cant");
  });

  it("Nature's Ward: immune to the Poisoned condition, and the resistance of the land chosen", () => {
    // PHB 2024 p.85: Arid fire, Polar cold, Temperate lightning, Tropical poison; no immunity to poison damage.
    for (const [land, type] of [
      ["Arid", "fire"],
      ["Polar", "cold"],
      ["Temperate", "lightning"],
      ["Tropical", "poison"],
    ]) {
      const { r, sheet } = build("DRUID", 10, "Human", [/Circle of the Land/, new RegExp(`${land} Land`)]);
      expect(sheet.defenses.resistances, land).toEqual([type]);
      expect(sheet.defenses.immunities, land).toEqual([]);
      expect(r.ids.has("ID_INTERNAL_CONDITION_CONDITION_IMMUNITY_POISONED"), land).toBe(true);
      expect(r.ids.has("ID_INTERNAL_CONDITION_CONDITION_IMMUNITY_POISON"), land).toBe(false);
      expect(
        r.slots.some((s) => s.owner.name === "Nature's Ward"),
        land,
      ).toBe(false);
    }
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("the full 5e.tools content", () => {
  const reg = C ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : new ARegistry();
  const data = C
    ? (JSON.parse(readFileSync(`${homedir()}/.soulforge-test/5etools-data/races.json`, "utf8")) as {
        race: Record<string, unknown>[];
        subrace: Record<string, unknown>[];
      })
    : { race: [], subrace: [] };
  const fighter = (level: number, edition = "PHB") => [{ classId: `ID_5ET_CLASS_${edition}_FIGHTER`, level }];
  const pick = (ch: Character, picks: RegExp[]) => {
    for (const p of picks) {
      const slot = resolve(ch, reg).slots.find((s) => s.options.some((o) => p.test(o.name)));
      if (!slot) throw new Error(`no choice offers ${p}`);
      ch = { ...ch, selections: { ...ch.selections, [slot.key]: [slot.options.find((o) => p.test(o.name))!.id] } };
    }
    return ch;
  };
  const species = (name: string, source: string, picks: RegExp[] = [], level = 1, fill = true) => {
    const race = reg.ofType("Race").find((r) => r.name === name && r.id.startsWith(`ID_5ET_RACE_${source}_`))!;
    const ch = pick({ ...newCharacter(), race: race.id, classes: fighter(level, source === "XPHB" ? "XPHB" : "PHB") }, picks);
    const r = resolve(fill ? autoFill(ch, reg) : ch, reg);
    const sheet = buildSheet(r);
    const spells = (line: RegExp) =>
      sheet.casting
        .filter((c) => line.test(c.name))
        .flatMap((c) => [...c.cantripsKnown, ...c.spells, ...c.granted])
        .map((p) => reg.get(p.id)?.name)
        .filter((n, i, all) => all.indexOf(n) === i)
        .sort();
    return { r, sheet, spells, traits: r.active.filter((a) => a.el.type === "Racial Trait").map((a) => a.el.name) };
  };

  it("subraces with senses of their own", () => {
    for (const [race, source, sub, range] of [
      ["Elf", "PHB", /^Drow Elf/, 120],
      ["Dwarf", "PHB", /^Duergar/, 120],
      ["Gnome", "PHB", /^Deep Gnome/, 120],
      ["Gnome", "PHB", /Svirfneblin/, 120],
      ["Dragonborn", "PHB", /Draconblood/, 60],
      ["Dragonborn", "PHB", /Ravenite/, 60],
      ["Genasi", "EEPC", /^Fire/, 60],
      ["Human", "PHB", /Mark of Finding/, 60],
      ["Elf (Zendikar)", "PSZ", /Mul Daya/, 120],
    ] as const)
      expect(species(race, source, [sub]).sheet.vision, `${race} ${sub}`).toEqual([`Darkvision ${range} ft`]);
  });

  it("every subrace shows the darkvision its data states, or its species'", () => {
    const wrong: string[] = [];
    for (const s of data.subrace) {
      if (!s.name || !s.raceName) continue;
      const base = data.race.find((r) => r.name === s.raceName && r.source === (s.raceSource ?? r.source));
      const race = reg.ofType("Race").find(
        (r) =>
          r.id ===
          `ID_5ET_RACE_${String(s.raceSource)}_${String(s.raceName)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "_")
            .replace(/^_|_$/g, "")}`,
      );
      if (!base || !race) continue;
      const sub = reg
        .ofType("Sub Race")
        .find((e) => e.name === `${s.name} ${s.raceName}` && e.supports.includes(`5et subrace of ${race.id}`));
      if (!sub) continue;
      const slot = resolve({ ...newCharacter(), race: race.id }, reg).slots.find((x) => x.options.some((o) => o.id === sub.id));
      if (!slot) continue;
      const r = resolve({ ...newCharacter(), race: race.id, selections: { [slot.key]: [sub.id] } }, reg);
      const want = Number("darkvision" in s ? s.darkvision : base.darkvision) || 0;
      const got = Number(/Darkvision (\d+)/.exec(buildSheet(r).vision.join(","))?.[1]) || 0;
      if (got !== want) wrong.push(`${sub.name} (${String(s.source)}): ${got}, data ${want}`);
    }
    expect(wrong).toEqual([]);
  });

  it("every species' other speeds are its data's", () => {
    const wrong: string[] = [];
    for (const race of data.race) {
      const el = reg.ofType("Race").find((r) => r.name === race.name && r.id.startsWith(`ID_5ET_RACE_${String(race.source)}_`));
      // Species whose versions or options set a speed are asked about one by one below.
      if (!el || race._versions || race._copy || race.name === "Simic Hybrid") continue;
      const sp = race.speed as number | Record<string, number | boolean>;
      const walk = typeof sp === "number" ? sp : Number(sp?.walk ?? 30);
      const want = Object.entries(typeof sp === "object" ? sp : {})
        .filter(([k]) => k !== "walk")
        .map(([kind, v]) => ({ kind, value: v === true ? walk : Number(v) }))
        .sort((a, b) => a.kind.localeCompare(b.kind));
      const got = [...buildSheet(resolve({ ...newCharacter(), race: el.id }, reg)).otherSpeeds].sort((a, b) =>
        a.kind.localeCompare(b.kind),
      );
      if (JSON.stringify(got) !== JSON.stringify(want))
        wrong.push(`${String(race.name)} (${String(race.source)}): ${JSON.stringify(got)}, data ${JSON.stringify(want)}`);
    }
    expect(wrong).toEqual([]);
  });

  it("Simic Hybrid: the speed of the enhancement taken, and no other", () => {
    expect(species("Simic Hybrid", "GGR", [/Manta Glide/]).sheet.otherSpeeds).toEqual([]);
    expect(species("Simic Hybrid", "GGR", [/Manta Glide/, /Nimble Climber/], 5).sheet.otherSpeeds).toEqual([{ kind: "climb", value: 30 }]);
  });

  it("a Variant Human's increases, skill and feat are asked for", () => {
    const { r, sheet } = species("Human", "PHB", [/^Variant Human/], 1, false);
    const open = checkCharacter(r, sheet, [])
      .filter((f) => /required choice/i.test(f.rule))
      .map((f) => f.detail);
    for (const name of ["Variant Human (+1)", "Variant Human skill", "Origin feat"])
      expect(
        open.some((d) => d.startsWith(name)),
        name,
      ).toBe(true);
    expect(species("Human", "PHB", [/^Variant Human/]).r.slots.some((s) => s.declined && s.owner.type === "Sub Race")).toBe(false);
  });

  it("variant tieflings and dragonmarked half-elves take their increases; a half-elf descent takes one variant feature", () => {
    for (const sub of [/Variant; Winged/, /Devil's Tongue/, /Hellfire/, /Variant; Infernal Legacy/]) {
      const { r } = species("Tiefling", "PHB", [sub], 1, false);
      const slot = r.slots.find((s) => /\(\+2\)$/.test(s.rule.name) && !/CUSTOMIZED/.test(s.rule.requirements ?? ""))!;
      expect(slot.declined, String(sub)).toBeFalsy();
      expect(stillToChoose(slot), String(sub)).toBe(true);
    }
    const detection = species("Half-Elf", "PHB", [/Mark of Detection/], 1, false).r.slots.find((s) =>
      /Mark of Detection \(\+1\)$/.test(s.rule.name),
    )!;
    expect(stillToChoose(detection)).toBe(true);
    // SCAG p.116: Skill Versatility or the elf trait, one of them.
    const drow = species("Half-Elf", "PHB", [/Drow Descent/, /^Drow Magic$/], 5);
    expect(drow.spells(/Drow Descent/)).toEqual(["Dancing Lights", "Darkness", "Faerie Fire"]);
    const aquatic = species("Half-Elf", "PHB", [/Aquatic Elf Descent/, /^Swim$/]);
    expect(aquatic.sheet.otherSpeeds).toEqual([{ kind: "swim", value: 30 }]);
    const open = species("Half-Elf", "PHB", [/Aquatic Elf Descent/], 1, false).r.slots.find((s) => /Variant feature/.test(s.rule.name))!;
    expect(stillToChoose(open)).toBe(true);
  });

  it("tiefling subraces replace Infernal Legacy and its spells", () => {
    // MTF p.21-23 and SCAG p.118.
    const baal = species("Tiefling", "PHB", [/Baalzebul/], 5);
    expect(baal.spells(/./)).toEqual(["Crown of Madness", "Ray of Sickness", "Thaumaturgy"]);
    expect(baal.traits).not.toContain("Infernal Legacy");
    expect(baal.traits).toContain("Legacy of Maladomini");
    expect(species("Tiefling", "PHB", [/Zariel/], 5).spells(/./)).toEqual(["Branding Smite", "Searing Smite", "Thaumaturgy"]);
    expect(species("Tiefling", "PHB", [/Devil's Tongue/], 5).spells(/./)).toEqual(["Charm Person", "Enthrall", "Vicious Mockery"]);
    expect(species("Tiefling", "PHB", [/Variant; Winged/], 5).spells(/./)).toEqual([]);
    const legacy = species("Tiefling", "PHB", [/Variant; Infernal Legacy/], 5);
    expect(legacy.sheet.casting.filter((c) => [...c.cantripsKnown, ...c.spells, ...c.granted].length).length).toBe(1);
    expect(legacy.spells(/./)).toEqual(["Darkness", "Hellish Rebuke", "Thaumaturgy"]);
    // No subrace replaces it for these: every line of the list the subrace choice offers.
    const plain = species("Tiefling", "PHB", [/Tiefling \(standard\)/], 5);
    expect(plain.spells(/./)).toEqual(["Darkness", "Hellish Rebuke", "Thaumaturgy"]);
  });

  it("Draconblood and Ravenite Dragonborn have no Damage Resistance", () => {
    for (const sub of [/Draconblood/, /Ravenite/]) {
      const d = species("Dragonborn", "PHB", [sub]);
      expect(d.sheet.defenses.resistances, String(sub)).toEqual([]);
      expect(d.traits, String(sub)).not.toContain("Damage Resistance");
      expect(d.traits.filter((t) => t === "Draconic Ancestry").length, String(sub)).toBe(1);
    }
    expect(species("Dragonborn", "PHB", [/Dragonborn \(standard\)/]).sheet.defenses.resistances.length).toBe(1);
  });

  it("no subrace keeps a species trait its own trait replaces", () => {
    const wrong: string[] = [];
    for (const s of data.subrace) {
      const replaced = ((s.entries as { name?: string; data?: { overwrite?: string } }[]) ?? [])
        .filter((e) => e?.data?.overwrite)
        .map((e) => String(e.data!.overwrite));
      if (!s.name || !replaced.length) continue;
      const race = reg.ofType("Race").find((r) => r.name === s.raceName && r.id.startsWith(`ID_5ET_RACE_${String(s.raceSource)}_`));
      const sub =
        race &&
        reg.ofType("Sub Race").find((e) => e.name === `${s.name} ${s.raceName}` && e.supports.includes(`5et subrace of ${race.id}`));
      if (!race || !sub) continue;
      const slot = resolve({ ...newCharacter(), race: race.id }, reg).slots.find((x) => x.options.some((o) => o.id === sub.id))!;
      const r = resolve({ ...newCharacter(), race: race.id, selections: { [slot.key]: [sub.id] } }, reg);
      const mine = new Set(((s.entries as { name?: string }[]) ?? []).map((e) => e?.name));
      for (const name of replaced) {
        const n = r.active.filter((a) => a.el.type === "Racial Trait" && a.el.name === name).length;
        if (n > (mine.has(name) ? 1 : 0)) wrong.push(`${sub.name}: ${name} x${n}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("Mark of Storm: Gust of Wind once a long rest from 3rd level", () => {
    const at5 = species("Half-Elf", "PHB", [/Mark of Storm/], 5);
    expect(at5.spells(/Mark of Storm/)).toEqual(["Gust", "Gust of Wind"]);
    const line = at5.sheet.casting.find((c) => /Mark of Storm/.test(c.name))!;
    const gust = [...line.spells, ...line.granted].find((p) => reg.get(p.id)?.name === "Gust of Wind")!;
    expect((gust as { uses?: string }).uses).toBe("1/Long Rest");
    expect(species("Half-Elf", "PHB", [/Mark of Storm/], 2).spells(/Mark of Storm/)).toEqual(["Gust"]);
  });

  describe("a Ranger with Tasha's optional features", () => {
    const ranger = (picks: RegExp[], level = 10) => {
      const race = reg.ofType("Race").find((r) => r.id === "ID_5ET_RACE_PHB_HUMAN")!;
      const ch = pick({ ...newCharacter(), race: race.id, classes: [{ classId: "ID_5ET_CLASS_PHB_RANGER", level }] }, picks);
      const r = resolve(autoFill(ch, reg), reg);
      return { r, sheet: buildSheet(r), features: r.active.filter((a) => a.el.type === "Class Feature").map((a) => a.el.name) };
    };

    it("Deft Explorer brings Roving at 6 and Tireless at 10, and the improvements it replaced go", () => {
      // TCE p.56-57.
      const both = ranger([/^Favored Foe$/, /^Deft Explorer$/]);
      expect(both.sheet.speed).toBe(35);
      expect([...both.sheet.otherSpeeds].sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
        { kind: "climb", value: 35 },
        { kind: "swim", value: 35 },
      ]);
      expect(both.features.filter((n) => n === "Deft Explorer Improvement").length).toBe(2);
      expect(both.features.filter((n) => /improvement/i.test(n) && !/Deft/.test(n))).toEqual([]);
      expect(both.r.slots.some((s) => /improvement/i.test(s.owner.name) && s.rule.type === "Language")).toBe(false);
      // Tireless: as many times as the proficiency bonus (4 at level 10), back on a long rest.
      const tireless = both.sheet.features.find((f) => /Deft Explorer Improvement/.test(f.name) && f.usage);
      expect(tireless?.usage).toMatch(/^4\/Long Rest/i);
      expect(ranger([/^Favored Foe$/, /^Deft Explorer$/], 5).sheet.speed).toBe(30);
    });

    it("with one of the two, the other feature's improvements stay", () => {
      const deft = ranger([/^Deft Explorer$/], 14);
      expect(deft.features).toContain("Favored Enemy and Natural Explorer improvements");
      expect(deft.features).toContain("Favored Enemy improvement");
      expect(deft.features).not.toContain("Natural Explorer improvement");
      expect(deft.r.slots.some((s) => /Favored Enemy and Natural/.test(s.owner.name) && s.rule.type === "Language")).toBe(true);
      const foe = ranger([/^Favored Foe$/], 14);
      expect(foe.features).toContain("Favored Enemy and Natural Explorer improvements");
      expect(foe.features).toContain("Natural Explorer improvement");
      expect(foe.features).not.toContain("Favored Enemy improvement");
      expect(foe.r.slots.some((s) => /improvement/i.test(s.owner.name) && s.rule.type === "Language")).toBe(false);
      expect(foe.sheet.speed).toBe(30);
      // Neither taken: the Player's Handbook ranger as it was.
      const plain = ranger([], 14);
      expect(plain.features.filter((n) => /improvement/i.test(n)).length).toBe(3);
      expect(plain.features).not.toContain("Deft Explorer Improvement");
    });

    it("Primal Awareness gives its spells with nothing to choose", () => {
      const r = ranger([/^Primal Awareness$/], 9);
      expect(r.r.slots.some((s) => s.rule.type === "Spell Set")).toBe(false);
      const line = r.sheet.casting.find((c) => c.name === "Ranger")!;
      const names = line.granted.map((p) => reg.get(p.id)?.name);
      for (const n of ["Speak with Animals", "Beast Sense", "Speak with Plants"]) expect(names).toContain(n);
    });
  });

  it("the 2024 Rogue's extra language, on the full content too", () => {
    const ch: Character = {
      ...newCharacter(),
      race: "ID_5ET_RACE_XPHB_HUMAN",
      classes: [{ classId: "ID_5ET_CLASS_XPHB_ROGUE", level: 1 }],
    };
    const slot = resolve(ch, reg).slots.find((s) => s.owner.name === "Thieves' Cant" && s.rule.type === "Language");
    expect(slot?.rule.number).toBe(1);
  });

  it("no feature offers a set of spells named after the feature it replaces", () => {
    expect(reg.ofType("Spell Set").filter((e) => /Primeval Awareness/.test(e.name))).toEqual([]);
  });
});
