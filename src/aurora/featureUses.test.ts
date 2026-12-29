/**
 * Feature uses read from a feature's text and from the class table (audit 2026-12-24, the "uses" cluster). What was
 * wrong: Indomitable 2 at every level and never 3, Action Surge never 2 (both Player's Handbooks); a Barbarian 20 with
 * six rages and a Druid 20 with two Wild Shapes where the books say unlimited; an Eldritch Cannon's hit points, a
 * Wholeness of Body's healing and a Performance of Creation's gp value shown as uses (100, 33 and 100 a long rest);
 * counters on features with no limit of their own (Read Thoughts, Relentless Rage, Tales from Beyond, Slayer's Prey);
 * one Portent roll for two; no count at all for the 2014 Lay on Hands and Healing Light; no Sneak Attack dice.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import type { ARegistry } from "./registry";
import { autoFill } from "./autofill";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { checkCharacter, type RefClass } from "./rulesCheck";
import { buildSheet } from "./sheet";
import { evalFormula } from "./stats";
import { applyTextUseSteps, applyTextUses, recoveryFromText, UNLIMITED, usesFromText, stepsOfUsesFromText } from "./textMechanics";
import type { AElement, ARule } from "./types";

const el = (id: string, name: string, text: string, rules: ARule[] = []): AElement =>
  ({
    id,
    name,
    type: "Class Feature",
    source: "Test",
    origin: "5etools",
    supports: [],
    description: `<p>${text}</p>`,
    compendiumHidden: false,
    setters: {},
    rules,
  }) as AElement;
/** The feature as `applyTextUses` leaves it: its usage line and its uses rules. */
const read = (name: string, text: string) => {
  const e = el(`ID_T_${name.toUpperCase().replace(/\W+/g, "_")}_1`, name, text);
  applyTextUses([e]);
  return {
    usage: e.sheet?.usage,
    rules: e.rules.filter((r) => r.kind === "stat").map((r) => `${(r as { value: string }).value}${r.level ? `@${r.level}` : ""}`),
  };
};

describe("a count that grows by level in the feature's own text", () => {
  it("Indomitable: once, twice from 13, three times from 17 (PHB 2014 p.72; PHB 2024)", () => {
    const phb =
      "Beginning at 9th level, you can reroll a saving throw that you fail. If you do so, you must use the new roll, and you can't use this feature again until you finish a long rest. You can use this feature twice between long rests starting at 13th level and three times between long rests starting at 17th level.";
    const xphb =
      "If you fail a saving throw, you can reroll it with a bonus equal to your Fighter level. You must use the new roll, and you can't use this feature again until you finish a Long Rest. You can use this feature twice before a Long Rest starting at level 13 and three times before a Long Rest starting at level 17.";
    for (const t of [phb, xphb]) {
      expect(stepsOfUsesFromText(t)).toEqual({
        base: "1",
        steps: [
          [13, 2],
          [17, 3],
        ],
      });
      expect(read("Indomitable", t)).toEqual({ usage: "{{indomitable:uses}}/Long Rest", rules: ["1", "2@13", "3@17"] });
    }
  });
  it("Action Surge: once, twice from 17", () => {
    const phb =
      "On your turn, you can take one additional action. Once you use this feature, you must finish a short or long rest before you can use it again. Starting at 17th level, you can use it twice before a rest, but only once on the same turn.";
    const xphb =
      "Once you use this feature, you can't do so again until you finish a Short or Long Rest. Starting at level 17, you can use it twice before a rest but only once on a turn.";
    for (const t of [phb, xphb])
      expect(read("Action Surge", t)).toEqual({ usage: "{{action surge:uses}}/Short Rest", rules: ["1", "2@17"] });
  });
  it("Harness Divine Power: a list of levels (TCE)", () => {
    const t =
      "The number of times you can use this feature is based on the level you've reached in this class: 3rd level, once; 7th level, twice; and 15th level, thrice. You regain all expended uses when you finish a long rest.";
    expect(read("Harness Divine Power", t).rules).toEqual(["1", "2@7", "3@15"]);
  });
  it("the same feature listed again at a later level has no counter of its own", () => {
    const t =
      "You must use the new roll, and you can't use this feature again until you finish a Long Rest. You can use this feature twice before a Long Rest starting at level 13 and three times before a Long Rest starting at level 17.";
    const a = el("ID_T_FIGHTER_INDOMITABLE_9", "Indomitable", t);
    const b = el("ID_T_FIGHTER_INDOMITABLE_13", "Indomitable", t);
    const cls = el("ID_T_FIGHTER", "Fighter", "", [
      { kind: "grant", type: "Class Feature", id: a.id, level: 9 } as ARule,
      { kind: "grant", type: "Class Feature", id: b.id, level: 13 } as ARule,
    ]);
    applyTextUses([cls, b, a]);
    expect(a.sheet?.usage).toBe("{{indomitable:uses}}/Long Rest");
    expect(b.sheet?.usage).toBeUndefined();
    expect(b.rules).toEqual([]);
  });
  it("a later feature raises the earlier one's count: the 2014 Fighter's rows, Greater Portent", () => {
    const first = el(
      "ID_T_FIGHTER_INDOMITABLE_9",
      "Indomitable",
      "You can reroll a saving throw that you fail, and you can't use this feature again until you finish a long rest.",
    );
    const two = el(
      "ID_T_FIGHTER_INDOMITABLE_TWO_USES_13",
      "Indomitable (two uses)",
      "At 13th level, you can use Indomitable twice between long rests.",
    );
    const portent = el(
      "ID_T_DIVINATION_PORTENT_2",
      "Portent",
      "When you finish a long rest, roll two d20s and record the numbers rolled. Each foretelling roll can be used only once. When you finish a long rest, you lose any unused foretelling rolls.",
    );
    const greater = el(
      "ID_T_DIVINATION_GREATER_PORTENT_14",
      "Greater Portent",
      "You roll three d20s for your Portent feature, rather than two.",
    );
    const out = [first, two, portent, greater];
    applyTextUses(out);
    applyTextUseSteps(out);
    expect(two.rules).toEqual([{ kind: "stat", name: "indomitable:uses", value: "2", bonus: "text uses" }]);
    expect(portent.rules.map((r) => (r as { value: string }).value)).toEqual(["2"]);
    expect(portent.sheet?.usage).toBe("{{portent:uses}}/Long Rest");
    expect(greater.rules).toEqual([{ kind: "stat", name: "portent:uses", value: "3", bonus: "text uses" }]);
  });
  it("unlimited uses from a later feature: the 2014 Archdruid's Wild Shape", () => {
    const shape = el(
      "ID_T_DRUID_WILD_SHAPE_2",
      "Wild Shape",
      "You can use this feature twice. You regain expended uses when you finish a short or long rest.",
    );
    const arch = el("ID_T_DRUID_ARCHDRUID_20", "Archdruid", "At 20th level, you can use your Wild Shape an unlimited number of times.");
    const out = [shape, arch];
    applyTextUses(out);
    applyTextUseSteps(out);
    expect(shape.sheet?.usage).toBe("{{wild shape:uses}}/Short Rest");
    expect(shape.sheet?.descriptions.find((d) => d.level === 20)?.usage).toBe(UNLIMITED);
    // The text below level 20 stays.
    expect(shape.sheet?.descriptions.find((d) => d.level === undefined)?.text).toBe(shape.description);
  });
});

describe("a count sized by an ability or a level", () => {
  it("1 + the Charisma modifier (the 2014 Divine Sense, PHB p.84)", () => {
    const f = usesFromText(
      "You can use this feature a number of times equal to 1 + your Charisma modifier. When you finish a long rest, you regain all expended uses.",
    )!;
    expect(evalFormula(f, () => 2)).toBe(3);
    expect(evalFormula(f, () => -1)).toBe(0);
  });
  it("a total number of times equal to the Wisdom modifier (the 2024 Flurry of Healing and Harm)", () => {
    expect(usesFromText("You can use these benefits a total number of times equal to your Wisdom modifier (minimum of once).")).toBe(
      "max(1, {wisdom:modifier})",
    );
  });
  it("a pool: Lay on Hands (both wordings) and Healing Light", () => {
    const phb =
      "You have a pool of healing power that replenishes when you take a long rest. With that pool, you can restore a total number of hit points equal to your paladin level × 5.";
    const xphb =
      "You have a pool of healing power that replenishes when you finish a Long Rest. With that pool, you can restore a total number of Hit Points equal to five times your Paladin level.";
    for (const t of [phb, xphb])
      expect(read("Lay on Hands", t)).toEqual({ usage: "{{lay on hands:uses}}/Long Rest", rules: ["{level:paladin} * 5"] });
    const light =
      "You have a pool of d6s that you spend to fuel this healing. The number of dice in the pool equals 1 + your warlock level. Your pool regains all expended dice when you finish a long rest.";
    expect(read("Healing Light", light)).toEqual({ usage: "{{healing light:uses}}/Long Rest", rules: ["1 + {level:warlock}"] });
  });
  it("an amount sized by level is not a count: one use each", () => {
    const cannon =
      "Once you create a cannon, you can't do so again until you finish a long rest or until you expend a spell slot of 1st level or higher. Regardless of size, the cannon has an AC of 18 and a number of hit points equal to five times your artificer level.";
    const creation =
      "The gp value of the item can't be more than 20 times your bard level, and the item must be Medium or smaller. Once you create an item with this feature, you can't do so again until you finish a long rest, unless you expend a spell slot of 2nd level or higher to use this feature again.";
    const wholeness =
      "As an action, you can regain hit points equal to three times your monk level. You must finish a long rest before you can use this feature again.";
    const sentinel =
      "You can drop to 1 Hit Point instead, and you regain a number of Hit Points equal to three times your Paladin level. Once you use this feature, you can't do so again until you finish a Long Rest.";
    for (const [name, t] of [
      ["Eldritch Cannon", cannon],
      ["Performance of Creation", creation],
      ["Wholeness of Body", wholeness],
      ["Undying Sentinel", sentinel],
    ])
      expect(read(name, t)).toEqual({ usage: `{{${name.toLowerCase()}:uses}}/Long Rest`, rules: ["1"] });
  });
});

describe("a rest in the text that is no limit on the feature", () => {
  it.each([
    ["Read Thoughts", "If the creature succeeds on the saving throw, you can't use this feature on it again until you finish a long rest."],
    ["Hypnotic Gaze", "Once the effect ends, you can't use this feature on that creature again until you finish a long rest."],
    [
      "Relentless Rage",
      "Each time you use this feature after the first, the DC increases by 5. When you finish a short or long rest, the DC resets to 10.",
    ],
    ["Tales from Beyond", "You retain the tale in mind until you bestow the tale's effect or you finish a short or long rest."],
    ["Slayer's Prey", "This benefit lasts until you finish a short or long rest. It ends early if you designate a different creature."],
    ["Bastion of Law", "The ward lasts until you finish a long rest or until you use this feature again."],
    ["Emissary of Redemption", "If you attack a creature, neither benefit works against that creature until you finish a long rest."],
    ["Celestial Resilience", "You gain Temporary Hit Points whenever you use your Magical Cunning feature or finish a Short or Long Rest."],
    ["Advanced Artifice", "Refreshed Genius When you finish a Short Rest, you regain one expended use of your Flash of Genius feature."],
    [
      "Inspiring Leader",
      "Bolstering Performance When you finish a Short or Long Rest, you can give an inspiring performance: a speech, song, or dance.",
    ],
    ["Healer", "The creature can't regain hit points from this feat again until it finishes a short or long rest."],
    ["Wild Companion", "When you cast the spell in this way, the familiar is Fey and disappears when you finish a Long Rest."],
  ])("%s has no counter", (_name, text) => {
    expect(recoveryFromText(text)).toBeUndefined();
  });
  it.each([
    [
      "Eldritch Master",
      "You can regain all your expended spell slots from your Pact Magic feature. Once you regain spell slots with this feature, you must finish a long rest before you can do so again.",
      "Long Rest",
    ],
    ["Dread Lord", "After activating the aura, the paladin can't do so again until he or she finishes a long rest.", "Long Rest"],
    [
      "Arcane Ward",
      "You create a magical ward on yourself that lasts until you finish a long rest. Once you create the ward, you can't create it again until you finish a long rest.",
      "Long Rest",
    ],
    [
      "Third Eye",
      "Choose one of the following benefits, which lasts until you start a Short or Long Rest. You can't use this feature again until you finish a Short or Long Rest.",
      "Short Rest",
    ],
  ])("%s is still limited", (_name, text, rest) => {
    expect(recoveryFromText(text)).toBe(rest);
  });
});

// The bundled free rules: what a new install has, and what CI can load.
const usageOf = (
  reg: ARegistry,
  cls: string,
  year: string,
  level: number,
  feature: RegExp,
  abilities: Partial<Character["abilityBase"]> = {},
) => {
  const c = reg.ofType("Class").find((x) => x.name === cls && x.source.includes(year))!;
  const base = newCharacter();
  const res = resolve({ ...base, abilityBase: { ...base.abilityBase, ...abilities }, classes: [{ classId: c.id, level }] }, reg);
  const sh = buildSheet(res);
  return sh.features.filter((f) => feature.test(f.name)).map((f) => f.usage ?? "none");
};

describe("uses on the sheet, from the bundled free rules", () => {
  const reg = loadContentSet("", "srd");
  it.each(["2014", "2024"])("a %s Fighter's Indomitable is 1, 2, 3 at 9, 13, 17 and Action Surge 2 from 17, each counted once", (year) => {
    for (const [level, want] of [
      [9, 1],
      [12, 1],
      [13, 2],
      [17, 3],
      [20, 3],
    ]) {
      const have = usageOf(reg, "Fighter", year, level, /^Indomitable/).filter((u) => u !== "none");
      expect(have, `${year} level ${level}`).toEqual([`${want}/Long Rest`]);
    }
    for (const [level, want] of [
      [2, 1],
      [16, 1],
      [17, 2],
      [20, 2],
    ])
      expect(
        usageOf(reg, "Fighter", year, level, /^Action Surge/).filter((u) => u !== "none"),
        `${year} level ${level}`,
      ).toEqual([`${want}/Short Rest`]);
  });
  it("a 2014 Barbarian 20 rages without limit; the 2024 one has six", () => {
    expect(usageOf(reg, "Barbarian", "2014", 19, /^Rage$/)).toEqual(["6/Long Rest"]);
    expect(usageOf(reg, "Barbarian", "2014", 20, /^Rage$/)).toEqual([UNLIMITED]);
    expect(usageOf(reg, "Barbarian", "2024", 20, /^Rage$/)).toEqual(["6/Long Rest (one on a Short Rest)"]);
    expect(usageOf(reg, "Barbarian", "2014", 11, /^Relentless Rage$/)).toEqual(["none"]);
    expect(usageOf(reg, "Barbarian", "2024", 11, /^Relentless Rage$/)).toEqual(["none"]);
  });
  it("a 2014 Druid 20 uses Wild Shape without limit (Archdruid); the 2024 one has four", () => {
    expect(usageOf(reg, "Druid", "2014", 19, /^Wild Shape$/)).toEqual(["2/Short Rest"]);
    expect(usageOf(reg, "Druid", "2014", 20, /^Wild Shape$/)).toEqual([UNLIMITED]);
    expect(usageOf(reg, "Druid", "2024", 20, /^Wild Shape$/)).toEqual(["4/Long Rest (one on a Short Rest)"]);
  });
  it("a 2014 Paladin's Divine Sense is 1 + Charisma and Lay on Hands five times the level", () => {
    expect(usageOf(reg, "Paladin", "2014", 1, /^Divine Sense$/, { charisma: 15 })).toEqual(["3/Long Rest"]);
    expect(usageOf(reg, "Paladin", "2014", 11, /^Lay on Hands$/)).toEqual(["55/Long Rest"]);
    expect(usageOf(reg, "Paladin", "2024", 11, /^Lay on Hands$/)).toEqual(["55/Long Rest"]);
  });
  it("Sneak Attack shows the table's dice", () => {
    for (const year of ["2014", "2024"]) {
      expect(usageOf(reg, "Rogue", year, 1, /^Sneak Attack$/)).toEqual(["1d6"]);
      expect(usageOf(reg, "Rogue", year, 11, /^Sneak Attack$/)).toEqual(["6d6"]);
      expect(usageOf(reg, "Rogue", year, 20, /^Sneak Attack$/)).toEqual(["10d6"]);
    }
  });
  it("the 2014 Warlock's Eldritch Master and the 2024 Monk's Uncanny Metabolism are once a long rest", () => {
    expect(usageOf(reg, "Warlock", "2014", 20, /^Eldritch Master$/)).toEqual(["1/Long Rest"]);
    expect(usageOf(reg, "Monk", "2024", 2, /^Uncanny Metabolism$/)).toEqual(["1/Long Rest"]);
  });
  it("a 2024 Forest Gnome has Speak with Animals from level 1, as many casts as the proficiency bonus", () => {
    const gnome = reg.ofType("Race").find((x) => x.name === "Gnome" && x.source.includes("2024"))!;
    const fighter = reg.ofType("Class").find((x) => x.name === "Fighter" && x.source.includes("2024"))!;
    for (const [level, casts] of [
      [1, 2],
      [5, 3],
    ]) {
      let ch: Character = { ...newCharacter(), race: gnome.id, classes: [{ classId: fighter.id, level }] };
      const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Sub Race")!;
      const forest = slot.options.find((o) => /forest/i.test(o.name))!;
      ch = { ...ch, selections: { ...ch.selections, [slot.key]: [forest.id] } };
      const sh = buildSheet(resolve(ch, reg));
      const spell = sh.casting.flatMap((c) => c.granted).find((p) => /SPEAK_WITH_ANIMALS/.test(p.id));
      expect(spell?.uses, `level ${level}`).toBe(`${casts}/Long Rest`);
    }
  });
  it("the rules check judges Indomitable, Action Surge and an unlimited Rage by the books", () => {
    const fighter = reg.ofType("Class").find((x) => x.name === "Fighter" && x.source.includes("2024"))!;
    const ref = (name: string, source: string, counters: RefClass["counters"]): RefClass =>
      ({
        name,
        source,
        edition: source === "XPHB" ? "one" : "classic",
        hd: 10,
        saves: [],
        features: [],
        subclasses: [],
        asiLevels: [],
        counters,
      }) as unknown as RefClass;
    const res = resolve({ ...newCharacter(), classes: [{ classId: fighter.id, level: 17 }] }, reg);
    const sh = buildSheet(res);
    const uses = (s: typeof sh, r: RefClass[], on = res) => checkCharacter(on, s, r).filter((f) => f.rule === "Feature uses by level");
    expect(uses(sh, [ref("Fighter", "XPHB", {})])).toEqual([]);
    // A sheet that says two (as it did before) is a finding.
    const wrong = { ...sh, features: sh.features.map((f) => (f.name === "Indomitable" && f.usage ? { ...f, usage: "2/Long Rest" } : f)) };
    expect(uses(wrong, [ref("Fighter", "XPHB", {})]).map((f) => f.detail)).toEqual(["Fighter 17: Indomitable 2 (the rules give 3)"]);

    const barbarian = reg.ofType("Class").find((x) => x.name === "Barbarian" && x.source.includes("2014"))!;
    const RAGES = [2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, "Unlimited"];
    const rb = resolve({ ...newCharacter(), classes: [{ classId: barbarian.id, level: 20 }] }, reg);
    const sb = buildSheet(rb);
    expect(uses(sb, [ref("Barbarian", "PHB", { Rages: RAGES })], rb)).toEqual([]);
    const six = { ...sb, features: sb.features.map((f) => (f.name === "Rage" ? { ...f, usage: "6/Long Rest" } : f)) };
    expect(uses(six, [ref("Barbarian", "PHB", { Rages: RAGES })], rb)).toHaveLength(1);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("uses on the sheet, from the full 5e.tools content", () => {
  const reg = C ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : (undefined as unknown as ARegistry);
  /** A character of the class with the subclass, filled in, at the level. */
  const withSub = (
    cls: string,
    clsSource: RegExp,
    sub: string,
    subSource: string,
    level: number,
    abilities: Partial<Character["abilityBase"]> = {},
  ) => {
    const c = reg.ofType("Class").find((x) => x.name === cls && clsSource.test(x.id) && !x.compendiumHidden)!;
    const base = newCharacter();
    let ch: Character = { ...base, abilityBase: { ...base.abilityBase, ...abilities }, classes: [{ classId: c.id, level }] };
    const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Archetype");
    const pick = slot?.options.find((o) => o.name === sub && o.id.includes(`_${subSource}_`));
    if (slot && pick) ch = autoFill({ ...ch, selections: { ...ch.selections, [slot.key]: [pick.id] } }, reg);
    const res = resolve(ch, reg);
    return { res, sh: buildSheet(res) };
  };
  const usage = (sh: ReturnType<typeof buildSheet>, name: string) =>
    sh.features.filter((f) => f.name === name).map((f) => f.usage ?? "none");

  it("an amount is not a count: Eldritch Cannon, Performance of Creation, Wholeness of Body, Undying Sentinel", () => {
    expect(usage(withSub("Artificer", /_TCE_/, "Artillerist", "TCE", 20).sh, "Eldritch Cannon")).toEqual(["1/Long Rest"]);
    expect(usage(withSub("Bard", /_PHB_/, "College of Creation", "TCE", 5).sh, "Performance of Creation")).toEqual(["1/Long Rest"]);
    expect(usage(withSub("Monk", /_PHB_/, "Way of the Open Hand", "PHB", 11).sh, "Wholeness of Body")).toEqual(["1/Long Rest"]);
    expect(usage(withSub("Paladin", /_XPHB_/, "Oath of the Ancients", "XPHB", 20).sh, "Undying Sentinel")).toEqual(["1/Long Rest"]);
  });
  it("no counter where the feature has no limit of its own", () => {
    expect(usage(withSub("Cleric", /_PHB_/, "Knowledge Domain", "PHB", 6).sh, "Channel Divinity: Read Thoughts")).toEqual(["none"]);
    expect(usage(withSub("Bard", /_PHB_/, "College of Spirits", "VRGR", 3).sh, "Tales from Beyond")).toEqual(["none"]);
    expect(usage(withSub("Ranger", /_PHB_/, "Monster Slayer", "XGE", 3).sh, "Slayer's Prey")).toEqual(["none"]);
    expect(usage(withSub("Sorcerer", /_PHB_/, "Clockwork Soul", "TCE", 6).sh, "Bastion of Law")).toEqual(["none"]);
  });
  it("Portent: two rolls, three with Greater Portent (both editions)", () => {
    expect(usage(withSub("Wizard", /_PHB_/, "School of Divination", "PHB", 4).sh, "Portent")).toEqual(["2/Long Rest"]);
    expect(usage(withSub("Wizard", /_PHB_/, "School of Divination", "PHB", 14).sh, "Portent")).toEqual(["3/Long Rest"]);
    expect(usage(withSub("Wizard", /_XPHB_/, "Diviner", "XPHB", 3).sh, "Portent")).toEqual(["2/Long Rest"]);
    expect(usage(withSub("Wizard", /_XPHB_/, "Diviner", "XPHB", 14).sh, "Portent")).toEqual(["3/Long Rest"]);
  });
  it("Harness Divine Power 1, 2, 3 at Paladin 3, 7, 15; Flurry of Healing and Harm by Wisdom; Healing Light 1 + level", () => {
    const name = "Channel Divinity: Harness Divine Power";
    for (const [level, want] of [
      [3, 1],
      [7, 2],
      [15, 3],
    ]) {
      const { res } = withSub("Paladin", /_PHB_/, "Oath of Devotion", "PHB", level);
      // An optional feature: the player takes it (it came by itself with the Sacred Oath).
      const slot = res.slots.find((s) => s.options.some((o) => o.name === name))!;
      const ch = { ...res.character, selections: { ...res.character.selections, [slot.key]: [slot.options[0].id] } };
      expect(usage(buildSheet(resolve(ch, reg)), name), `level ${level}`).toEqual([`${want}/Long Rest`]);
    }
    expect(usage(withSub("Monk", /_XPHB_/, "Warrior of Mercy", "XPHB", 11, { wisdom: 15 }).sh, "Flurry of Healing and Harm")).toEqual([
      "2/Long Rest",
    ]);
    expect(usage(withSub("Warlock", /_PHB_/, "The Celestial", "XGE", 5).sh, "Healing Light")).toEqual(["6/Long Rest"]);
    expect(usage(withSub("Paladin", /_DMG_|_PHB_/, "Oathbreaker", "DMG", 20).sh, "Dread Lord")).toEqual(["1/Long Rest"]);
  });
  it("an Artificer's infused items by the table: 2, 3, 4, 5, 6 at 2, 6, 10, 14, 18", () => {
    for (const [level, want] of [
      [2, 2],
      [6, 3],
      [10, 4],
      [14, 5],
      [18, 6],
    ])
      expect(usage(withSub("Artificer", /_TCE_/, "Artillerist", "TCE", level).sh, "Infuse Item"), `level ${level}`).toEqual([
        `${want} infused items`,
      ]);
  });
  it("Circle of Stars: the Archer rolls 2d8 from Twinkling Constellations (TCE p.38; PHB 2024)", () => {
    for (const [cls, sub, book] of [
      [/_PHB_/, "Circle of Stars", "TCE"],
      [/_XPHB_/, "Circle of the Stars", "XPHB"],
    ] as const) {
      const at = (level: number) => {
        const { sh } = withSub("Druid", cls, sub, book, level, { wisdom: 15 });
        return [...sh.attacks, ...sh.attacksAll].find((a) => a.name === "Archer")?.damage;
      };
      expect(at(9), `${book} 9`).toMatch(/^1d8\+2/);
      expect(at(10), `${book} 10`).toMatch(/^2d8\+2/);
    }
  });
  it("the rules check agrees with the class tables on what was wrong: Rage at 20, Sneak Attack, infused items", () => {
    const ref: RefClass[] = JSON.parse(readFileSync(join(C!, "rules-ref.json"), "utf8"));
    for (const [cls, src, sub, book, level] of [
      ["Barbarian", /_PHB_/, "Path of the Berserker", "PHB", 20],
      ["Rogue", /_PHB_/, "Thief", "PHB", 11],
      ["Rogue", /_XPHB_/, "Thief", "XPHB", 11],
      ["Artificer", /_TCE_/, "Artillerist", "TCE", 10],
      ["Fighter", /_PHB_/, "Champion", "PHB", 17],
      ["Fighter", /_XPHB_/, "Champion", "XPHB", 13],
    ] as const) {
      const { res, sh } = withSub(cls, src, sub, book, level);
      expect(
        checkCharacter(res, sh, ref).filter((f) => f.rule === "Feature uses by level"),
        `${cls} ${book} ${level}`,
      ).toEqual([]);
    }
  });

  /**
   * The sweep: every feature's count at level 20 with every ability at 20. A count above 20 is a pool of points or
   * hit points, or a misreading (an amount of hit points, gold or feet taken for uses). The pools are named here; a
   * new one has to be looked at and added.
   */
  it("no feature has an implausible count", () => {
    const POOLS = new Set([
      // Hit points to hand out (PHB 2014 p.84; PHB 2024): five times the Paladin level.
      "Lay on Hands|Player's Handbook (2014)",
      "Lay on Hands|Player's Handbook (2024)",
      // 1 + the Warlock level d6s (XGE p.54; PHB 2024).
      "Healing Light|Xanathar's Guide to Everything",
      "Healing Light|Player's Handbook (2024)",
      // The playtest Mystic's psi points, by its own table (71 at level 20).
      "Psionics|Unearthed Arcana: The Mystic Class",
      // The ward's hit points, twice the Wizard level + Intelligence (PHB 2024), as 5e.tools' Foundry data counts them.
      "Arcane Ward|Player's Handbook (2024)",
    ]);
    const at20 = (name: string) => (/^level/.test(name) ? 20 : name === "proficiency" ? 6 : /modifier$/.test(name) ? 5 : 0);
    const odd: string[] = [];
    for (const e of reg.all()) {
      if (e.origin !== "5etools") continue;
      const uses = e.rules.filter((r) => r.kind === "stat" && /:uses$/.test(r.name)) as { value: string }[];
      const counts = uses.map((r) =>
        evalFormula(
          String((r as { value: string }).value).replace(/\{\{|\}\}/g, (b) => b[0]),
          at20,
        ),
      );
      if (!counts.length) continue;
      const max = Math.max(...counts);
      const text = (e.description ?? "").replace(/<[^>]+>/g, " ");
      // The count is a number the text gives in feet or hit points, and nowhere as a number of times, dice or charges.
      const amount =
        uses.every((r) => /^\d+$/.test(r.value)) &&
        max > 3 &&
        new RegExp(`\\b${max}(?: |-)(?:feet|foot|hit points?|gp)\\b`, "i").test(text) &&
        !new RegExp(`\\b${max} (?:times|charges|[\\w' ]*dice)\\b`, "i").test(text);
      if ((max > 20 || amount) && !POOLS.has(`${e.name}|${e.source}`)) odd.push(`${e.name} (${e.source}): ${max}`);
    }
    expect(odd).toEqual([]);
  });
});
