/**
 * The creatures a character uses (audit 2026-12-24). What was wrong: the importer cut each bestiary file to its beasts
 * alone and kept every "_copy" entry, so a copy whose original was cut became a creature with an empty stat block
 * (801 of 1,478), and the creatures features and spells name were gone: a Pact of the Chain warlock had no imp,
 * pseudodragon, quasit or sprite, Animate Dead no skeleton or zombie. The converter's and the importer's parts run on
 * data written here, so CI covers them; the sweep over the test cache runs with SOULFORGE_RULES.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { FIVETOOLS_IMPORT_FORMAT, trimBestiary } from "./content";
import { resolve } from "./engine";
import { convertFiveTools } from "./fivetools";
import { ARegistry } from "./registry";

const monster = (name: string, source: string, type: string, extra: Record<string, unknown> = {}) => ({
  name,
  source,
  size: ["T"],
  type,
  ac: [13],
  hp: { average: 10, formula: "3d4 + 3" },
  speed: { walk: 20 },
  str: 6,
  dex: 17,
  con: 13,
  int: 11,
  wis: 12,
  cha: 14,
  passive: 11,
  cr: "1",
  action: [{ name: "Bite", entries: ["{@atk mw} {@hit 5} to hit, reach 5 ft., one target."] }],
  ...extra,
});
const copy = (name: string, source: string, of: string, ofSource: string, extra: Record<string, unknown> = {}) => ({
  name,
  source,
  _copy: { name: of, source: ofSource },
  ...extra,
});
const pact = (source: string, forms: string, featureType: string) => ({
  name: "Pact of the Chain",
  source,
  featureType: [featureType],
  entries: [
    "You learn the {@spell find familiar} spell and can cast it as a ritual.",
    `When you cast the spell, you can choose one of the normal forms for your familiar or one of the following special forms: ${forms}.`,
    "Additionally, when you take the {@action Attack} action, you can forgo one of your own attacks to allow your familiar to use its reaction to make one attack of its own.",
  ],
});
const spell = (name: string, source: string, level: number, text: string) => ({
  name,
  source,
  level,
  school: "N",
  time: [{ number: 1, unit: "action" }],
  range: { type: "point", distance: { type: "feet", amount: 10 } },
  components: { v: true },
  duration: [{ type: "instant" }],
  entries: [text],
});
const data = (): Record<string, unknown> => ({
  "races.json": { race: [] },
  "bestiary/bestiary-mm.json": {
    monster: [
      monster("Wolf", "MM", "beast"),
      monster("Giant Rat", "MM", "beast"),
      monster("Imp", "MM", "fiend"),
      monster("Pseudodragon", "MM", "dragon"),
      monster("Quasit", "MM", "fiend"),
      monster("Sprite", "MM", "fey"),
      monster("Skeleton", "MM", "undead"),
      monster("Zombie", "MM", "undead"),
      monster("Lich", "MM", "undead"),
    ],
  },
  "bestiary/bestiary-xmm.json": {
    monster: [
      monster("Imp", "XMM", "fiend"),
      monster("Pseudodragon", "XMM", "dragon"),
      monster("Quasit", "XMM", "fiend"),
      monster("Skeleton", "XMM", "undead"),
      monster("Slaad Tadpole", "XMM", "aberration"),
      monster("Sphinx of Wonder", "XMM", "celestial"),
      monster("Sprite", "XMM", "fey"),
      monster("Venomous Snake", "XMM", "beast"),
      monster("Lich", "XMM", "undead"),
    ],
  },
  "bestiary/bestiary-other.json": {
    monster: [
      // A copy of a beast in another book's file, a copy of a creature that is cut, and one whose original is nowhere.
      copy("Diseased Giant Rat", "LMoP", "Giant Rat", "MM", { hp: { average: 9, formula: "2d6 + 2" } }),
      copy("Lich Variant", "XX", "Lich", "MM"),
      // A copy of a beast that is no beast itself, and a copy of that copy: both had their numbers before.
      copy("Skeletal Rat", "XX", "Giant Rat", "MM", { type: "undead" }),
      copy("Skeletal Rat King", "XX", "Skeletal Rat", "XX", { cr: "2" }),
      copy("Orphan", "XX", "Nothing", "ZZZ"),
      monster("Steel Defender", "TCE", "construct", { summonedByClass: "Artificer|TCE" }),
      monster("Fey Spirit", "TCE", "fey", { summonedBySpell: "Summon Fey|TCE" }),
    ],
  },
  "optionalfeatures.json": {
    optionalfeature: [
      pact("PHB", "{@creature imp}, {@creature pseudodragon}, {@creature quasit}, or {@creature sprite}", "PB"),
      pact(
        "XPHB",
        "{@creature Imp|XMM}, {@creature Pseudodragon|XMM}, {@creature Quasit|XMM}, {@creature Skeleton|XMM}, {@creature Slaad Tadpole|XMM}, {@creature Sphinx of Wonder|XMM}, {@creature Sprite|XMM}, or {@creature Venomous Snake|XMM} (see appendix B for the familiar's stat block)",
        "EI",
      ),
    ],
  },
  "spells/spells-phb.json": {
    spell: [
      spell(
        "Animate Dead",
        "PHB",
        3,
        "Your spell imbues the target with a foul mimicry of life, raising it as an undead creature. The target becomes a {@creature skeleton} if you chose bones or a {@creature zombie} if you chose a corpse.",
      ),
    ],
  },
});
const asText = (d: Record<string, unknown>) => new Map(Object.entries(d).map(([k, v]) => [k, JSON.stringify(v)]));
const names = (files: Map<string, string>, path: string) => (JSON.parse(files.get(path)!).monster as { name: string }[]).map((m) => m.name);

describe("the importer's bestiary", () => {
  it("keeps beasts, summoned creatures and the creatures features and spells name; a copy is resolved first", () => {
    const files = asText(data());
    trimBestiary(files);
    // PHB p.107 (imp, pseudodragon, quasit, sprite) and p.212 (skeleton, zombie); the Lich is the DM's.
    expect(names(files, "bestiary/bestiary-mm.json")).toEqual([
      "Wolf",
      "Giant Rat",
      "Imp",
      "Pseudodragon",
      "Quasit",
      "Sprite",
      "Skeleton",
      "Zombie",
    ]);
    // PHB 2024 p.157: the eight special forms.
    expect(names(files, "bestiary/bestiary-xmm.json")).toEqual([
      "Imp",
      "Pseudodragon",
      "Quasit",
      "Skeleton",
      "Slaad Tadpole",
      "Sphinx of Wonder",
      "Sprite",
      "Venomous Snake",
    ]);
    // The copy of a beast stays, whole; the copy of a cut creature and the copy of nothing go.
    expect(names(files, "bestiary/bestiary-other.json")).toEqual([
      "Diseased Giant Rat",
      "Skeletal Rat",
      "Skeletal Rat King",
      "Steel Defender",
      "Fey Spirit",
    ]);
    const king = (JSON.parse(files.get("bestiary/bestiary-other.json")!).monster as Record<string, unknown>[])[2];
    expect(king).toMatchObject({ type: "undead", cr: "2", str: 6 });
    const rat = (JSON.parse(files.get("bestiary/bestiary-other.json")!).monster as Record<string, unknown>[])[0];
    expect(rat).toMatchObject({ type: "beast", str: 6, hp: { average: 9 } });
    expect(rat._copy).toBeUndefined();
    // Nothing else is touched.
    expect(files.get("optionalfeatures.json")).toBe(JSON.stringify(data()["optionalfeatures.json"]));
  });
  it("leaves a file that is not a list of creatures as it is, and text that is not JSON", () => {
    const files = new Map([
      ["bestiary/legendarygroups.json", JSON.stringify({ legendaryGroup: [{ name: "Lich" }] })],
      ["bestiary/bestiary-broken.json", "{ not json"],
    ]);
    trimBestiary(files);
    expect(files.get("bestiary/legendarygroups.json")).toBe(JSON.stringify({ legendaryGroup: [{ name: "Lich" }] }));
    expect(files.get("bestiary/bestiary-broken.json")).toBe("{ not json");
  });
  it("is format 5: an import made before it lacks the creatures features and spells name", () => {
    expect(FIVETOOLS_IMPORT_FORMAT).toBe(5);
  });
});

describe("creatures in the converted content", () => {
  const convert = (d: Record<string, unknown>) => {
    const reg = new ARegistry();
    reg.addElements(convertFiveTools({ files: d as never }));
    reg.build();
    return reg;
  };
  it("a copy whose original is missing is no creature: none has an empty stat block", () => {
    // An import of the older format: the Lich was cut, its copy and the orphan kept.
    const d = data();
    (d["bestiary/bestiary-mm.json"] as { monster: { name: string }[] }).monster = (
      d["bestiary/bestiary-mm.json"] as { monster: { name: string }[] }
    ).monster.filter((m) => m.name !== "Lich");
    const creatures = convert(d).ofType("Companion");
    expect(creatures.map((c) => c.name)).not.toContain("Lich Variant");
    expect(creatures.map((c) => c.name)).not.toContain("Orphan");
    expect(creatures.map((c) => c.name)).toContain("Diseased Giant Rat");
    expect(creatures.filter((c) => !c.setters.type?.value || !c.setters.hp?.value).map((c) => c.name)).toEqual([]);
  });
  it("a type the summoner chooses reads as its options (the 2024 Find Steed's Otherworldly Steed)", () => {
    const steed = monster("Otherworldly Steed", "XPHB", "x", {
      type: { type: { choose: ["celestial", "fey", "fiend"] } },
      summonedBySpell: "Find Steed|XPHB",
    });
    const el = convert({ "bestiary/bestiary-xphb.json": { monster: [steed] } }).ofType("Companion")[0];
    expect(el.setters.type.value).toBe("celestial or fey or fiend");
    expect(el.supports.join(" ")).not.toContain("object");
  });
  it("a 2024 stat block reads as the book prints it: attack rolls, saving throws, recharge", () => {
    const spider = monster("Giant Spider", "XMM", "beast", {
      action: [
        { name: "Bite", entries: ["{@atkr m} {@hit 5}, reach 5 ft. {@h}7 ({@damage 1d8 + 3}) Piercing damage."] },
        {
          name: "Web {@recharge 5}",
          entries: [
            "{@actSave dex} {@dc 13}, one creature the spider can see within 60 feet. {@actSaveFail} The target has the {@condition Restrained|XPHB} condition. {@actSaveSuccess} Half damage.",
          ],
        },
        { name: "Spit {@recharge}", entries: ["{@atkr m,r} {@hit 5}, reach 5 ft. or range 30 ft. {@hom}The spider moves."] },
        {
          name: "Rend",
          entries: ["{@atkr r} {@hitYourSpellAttack}, range 30 ft. {@h}{@damage 1d6 + 4 + summonSpellLevel} Piercing damage."],
        },
      ],
      trait: [{ name: "Deflect", entries: ["{@actTrigger} A creature attacks. {@actResponse} The attack has Disadvantage."] }],
    });
    const el = convert({ "bestiary/bestiary-xmm.json": { monster: [spider] } }).ofType("Companion")[0];
    const text = (k: string) => el.setters[k].value.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    expect(text("actions")).toBe(
      "Bite. Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Piercing damage." +
        "Web (Recharge 5–6). Dexterity Saving Throw: DC 13, one creature the spider can see within 60 feet. Failure: The target has the Restrained condition. Success: Half damage." +
        "Spit (Recharge 6). Melee or Ranged Attack Roll: +5, reach 5 ft. or range 30 ft. Hit or Miss: The spider moves." +
        "Rend. Ranged Attack Roll: your spell attack modifier, range 30 ft. Hit: 1d6 + 4 + the spell's level Piercing damage.",
    );
    expect(text("traits")).toBe("Deflect. Trigger: A creature attacks. Response: The attack has Disadvantage.");
    expect(`${el.setters.actions.value}${el.setters.traits.value}`).not.toMatch(/\{@/);
  });
  it("Pact of the Chain offers its special forms, each rule book its own (PHB p.107; PHB 2024 p.157)", () => {
    const files = asText(data());
    trimBestiary(files);
    const reg = convert(Object.fromEntries([...files].map(([k, v]) => [k, JSON.parse(v)])));
    const forms = (id: string) => {
      const el = reg.get(id)!;
      const ch: Character = { ...newCharacter(), extras: [el.id] };
      const slot = resolve(ch, reg).slots.find((s) => s.owner.id === el.id && s.rule.type === "Companion");
      return {
        name: slot?.rule.name,
        optional: slot?.rule.optional,
        options: slot?.options.map((o) => `${o.name} ${/_XMM_/.test(o.id) ? "2024" : "2014"}`).sort(),
      };
    };
    expect(forms("ID_5ET_OPT_PHB_PACT_OF_THE_CHAIN")).toEqual({
      name: "Pact of the Chain: companion",
      optional: true,
      options: ["Imp 2014", "Pseudodragon 2014", "Quasit 2014", "Sprite 2014"],
    });
    expect(forms("ID_5ET_OPT_XPHB_PACT_OF_THE_CHAIN")).toEqual({
      name: "Pact of the Chain: companion",
      optional: true,
      options: [
        "Imp 2024",
        "Pseudodragon 2024",
        "Quasit 2024",
        "Skeleton 2024",
        "Slaad Tadpole 2024",
        "Sphinx of Wonder 2024",
        "Sprite 2024",
        "Venomous Snake 2024",
      ],
    });
  });
});

describe("the creatures of the free rules", () => {
  // The SRD has its beasts (5.1 "Creatures", 5.2.1 "Animals") and the creatures its spells call; the bundle had none,
  // so a Druid of a new install had no form to take and a familiar no stat block.
  for (const [set, label] of [
    ["srd-5.1", "SRD 5.1 (2014)"],
    ["srd-5.2", "SRD 5.2.1 (2024)"],
  ] as const) {
    it(`${label} has its creatures, each with a stat block in the SRD's words`, () => {
      const reg = loadContentSet("", set);
      const creatures = reg.ofType("Companion");
      expect(creatures.length).toBeGreaterThanOrEqual(90);
      expect([...new Set(creatures.map((c) => c.source))]).toEqual([label]);
      expect(creatures.filter((c) => !c.setters.type?.value || !c.setters.hp?.value || !c.setters.ac?.value).map((c) => c.name)).toEqual(
        [],
      );
      expect(creatures.filter((c) => /\{@/.test(JSON.stringify(c.setters))).map((c) => c.name)).toEqual([]);
      for (const name of ["Wolf", "Brown Bear", "Giant Spider", "Owl", "Rat", "Warhorse"])
        expect(
          creatures.some((c) => c.name === name),
          name,
        ).toBe(true);
      // The bat's bite says how it attacks and what it does: no sentence of a stat block is missing.
      const bat = creatures.find((c) => c.name === "Bat")!;
      expect(bat.setters.actions.value.replace(/<[^>]+>/g, "")).toMatch(/^Bite\. Melee (?:Weapon Attack|Attack Roll): \+\d.* damage\.$/);
    });
    it(`a Druid of ${label} has forms to take`, () => {
      const reg = loadContentSet("", set);
      const druid = reg.ofType("Class").find((c) => c.name === "Druid")!;
      const r = resolve({ ...newCharacter(), classes: [{ classId: druid.id, level: 2 }] }, reg);
      const forms = r.slots.find((s) => s.rule.type === "Companion" && /^Wild Shape forms/.test(s.rule.name));
      expect(forms?.options.map((o) => o.name)).toContain("Wolf");
      // Challenge 1/4 at most, and no flying or swimming speed yet (PHB p.66; PHB 2024 p.81).
      expect(forms?.options.map((o) => o.name)).not.toContain("Brown Bear");
      expect(forms?.options.map((o) => o.name)).not.toContain("Owl");
    });
  }
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("the creatures of the full content", () => {
  it("each have a stat block", () => {
    const reg = loadContentSet(homedir() + "/.soulforge-test", "5etools");
    const creatures = reg.ofType("Companion").filter((c) => c.origin === "5etools");
    expect(creatures.length).toBeGreaterThan(300);
    const empty = creatures.filter((c) => !c.setters.type?.value || !c.setters.hp?.value || !c.setters.ac?.value);
    expect(empty.map((c) => `${c.name} (${c.source})`)).toEqual([]);
  }, 600_000);
});
