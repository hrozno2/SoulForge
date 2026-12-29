/**
 * Which feature a limit belongs to, and what counts it (review 2026-12, findings 16, 18, 34, 56 and F1 to F10): the
 * counter stands on what the text limits, once. Synthetic sentences for the readers, then named features on the local
 * books.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { applyTextUses, recoveryFromText, separateClassUses, stepsOfUsesFromText, usesFromText } from "./textMechanics";
import { longRest } from "./rest";
import { loadContentSet } from "../engine/testContent";
import { ARegistry } from "./registry";
import { resolve } from "./engine";
import { buildSheet, type SheetData } from "./sheet";
import type { AElement, ARule } from "./types";

const el = (id: string, name: string, type: string, text: string, rules: ARule[] = []): AElement => ({
  id,
  name,
  type,
  source: "Test",
  origin: "5etools",
  supports: [],
  description: `<p>${text}</p>`,
  compendiumHidden: false,
  setters: {},
  rules,
});
const spell = (name: string, uses?: string) =>
  ({ kind: "grant", type: "Spell", id: `SPELLREF:${name}`, ...(uses ? { uses } : {}) }) as ARule;
const usesOf = (e: AElement) => e.rules.filter((r) => r.kind !== "stat" && r.type === "Spell").map((r) => (r as { uses?: string }).uses);

describe("reading a limit", () => {
  it.each([
    ["You can't use this trait again until you finish 1d4 long rests.", "1d4 Long Rests"],
    ["You have one use of this feature, and you regain any expended use of it with a long rest.", "Long Rest"],
    ["Once you perform the ritual, you can't do so again until you start a long rest.", "Long Rest"],
    ["You can't use the feature again until you finish a rest.", "Short Rest"],
    ["Once you use this benefit, you can't use it again until you finish a Long Rest or Short Rest.", "Short Rest"],
    ["Once you cast it, you can't cast it again until you finish long rest.", "Long Rest"],
    [
      "When you finish a long rest, you can touch one object and store a spell in it. The spell stays in the object until it's been used a number of times equal to twice your Intelligence modifier.",
      "Long Rest",
    ],
  ])("%s", (text, rest) => {
    expect(recoveryFromText(text)).toBe(rest);
  });
  it.each([
    // Reaching for a rest as the moment, or a price that rises until one, is no limit.
    "In addition, when you finish a Short Rest, you can regain focus.",
    "When you finish a Short Rest or use Uncanny Metabolism, you can change the cantrip.",
    "The first time you do so, you suffer no effect. If you use this feature again before you finish a long rest, you take 2d12 necrotic damage.",
    "You regain one expended use of Bloodthirst when you finish a Short Rest.",
  ])("no counter: %s", (text) => {
    expect(recoveryFromText(text)).toBeUndefined();
  });
  it("a pool of dice, by number and by level", () => {
    const zealot =
      "You have a pool of four d12s that you can spend to heal yourself. Your pool regains all expended dice when you finish a Long Rest.";
    expect(usesFromText(zealot)).toBe("4");
    const balm =
      "You have a pool of fey energy represented by a number of d6s equal to your druid level. You regain all expended dice when you finish a long rest.";
    expect(usesFromText(balm)).toBe("{level:druid}");
  });
  it("one more use at each named level", () => {
    const text = "You have one use of this feature. You gain one additional use of this feature at 13th, 15th, and 17th level.";
    const steps = stepsOfUsesFromText(text)!;
    expect(steps.base).toBe("1");
    expect(steps.steps).toEqual([
      [13, 2],
      [15, 3],
      [17, 4],
    ]);
  });
  it("a limit of several nights is not over after one", () => {
    const sheet = {
      features: [
        { id: "WISH", usage: "1/1d4 Long Rests" },
        { id: "NIGHT", usage: "1/Long Rest" },
      ],
      hitDice: [],
      casting: [],
    } as unknown as SheetData;
    const base = newCharacter();
    const ch = { ...base, play: { ...base.play, featureUses: { WISH: 1, NIGHT: 1 } } };
    expect(longRest(ch, sheet, "2014").play.featureUses).toEqual({ WISH: 1 });
  });
});

describe("a limit on casts stands on the spells", () => {
  it("each of two spells has its own cast, and the feature none", () => {
    const e = el(
      "A",
      "Two Tricks",
      "Racial Trait",
      "You can cast fog cloud and gust of wind with this trait. Once you cast either of these spells with this trait, you can't cast that spell with it again until you finish a long rest.",
      [spell("fog cloud"), spell("gust of wind")],
    );
    applyTextUses([e]);
    expect(usesOf(e)).toEqual(["1/Long Rest", "1/Long Rest"]);
    expect(e.sheet?.usage).toBeUndefined();
  });
  it("a feat's other benefit keeps its counter beside the counted spell", () => {
    const e = el(
      "B",
      "Red Adept",
      "Feat",
      "</p><p><b>Magic.</b> You learn sleep. You can cast it once without a spell slot, and you regain the ability to do so when you finish a long rest.</p><p><b>Focus.</b> You can reroll a die a number of times equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.",
      [spell("sleep", "1/Long Rest")],
    );
    applyTextUses([e]);
    expect(e.sheet?.usage).toBe("{{red adept:uses}}/Long Rest");
    expect(e.rules.find((r) => r.kind === "stat")).toMatchObject({ value: "{proficiency}" });
  });
  it("two classes' features of one name count apart; Channel Divinity is one pool", () => {
    const cf = (cls: string, name: string) => {
      const e = el(`ID_5ET_CF_TST_${cls}_${name.toUpperCase().replace(/ /g, "_")}_2`, name, "Class Feature", "");
      e.rules = [{ kind: "stat", name: `${name.toLowerCase()}:uses`, value: "1" } as ARule];
      e.sheet = { display: true, descriptions: [], usage: `{{${name.toLowerCase()}:uses}}/Long Rest` };
      return e;
    };
    const all = [
      cf("PRIEST", "Holy Power"),
      cf("KNIGHT", "Holy Power"),
      cf("PRIEST", "Channel Divinity"),
      cf("KNIGHT", "Channel Divinity"),
    ];
    expect(separateClassUses(all)).toBe(2);
    expect(new Set(all.map((e) => e.sheet!.usage)).size).toBe(3);
    for (const e of all) expect(e.sheet!.usage).toBe(`{{${(e.rules[0] as { name: string }).name}}}/Long Rest`);
  });
});

const rules = process.env.SOULFORGE_RULES;
describe.skipIf(!rules)("named features on the local books", () => {
  const reg = rules ? loadContentSet(homedir() + "/.soulforge-test", "5etools") : new ARegistry();
  const start = (classes: [string, number][], more: Partial<Character> = {}): Character => ({
    ...newCharacter(),
    abilityBase: { strength: 10, dexterity: 10, constitution: 16, intelligence: 16, wisdom: 14, charisma: 14 },
    classes: classes.map(([id, level]) => ({ classId: `ID_5ET_CLASS_${id}`, level })),
    ...more,
  });
  const take = (ch: Character, type: string, name: RegExp): Character => {
    const slot = resolve(ch, reg).slots.find(
      (s) => s.rule.type === type && s.chosen.length < s.rule.number && s.options.some((o) => name.test(o.name)),
    );
    if (!slot) throw new Error(`no ${type} choice offers ${name}`);
    const id = slot.options.find((o) => name.test(o.name) && !(ch.selections[slot.key] ?? []).includes(o.id))!.id;
    return { ...ch, selections: { ...ch.selections, [slot.key]: [...(ch.selections[slot.key] ?? []), id] } };
  };
  const usage = (ch: Character, name: RegExp) =>
    buildSheet(resolve(ch, reg))
      .features.filter((f) => name.test(f.name))
      .map((f) => f.usage ?? "none");
  const race = (name: string, book: string) => reg.ofType("Race").find((e) => e.name === name && e.id.includes(`_${book}_`))!.id;
  const casts = (ch: Character) =>
    Object.fromEntries(
      buildSheet(resolve(ch, reg))
        .casting.flatMap((l) => l.granted)
        .map((p) => [reg.get(p.id)!.name, p.uses]),
    );

  it("Harness Divine Power: the Cleric's and the Paladin's by their own levels, and the Paladin's by choice", () => {
    let ch = start([
      ["PHB_CLERIC", 6],
      ["PHB_PALADIN", 3],
    ]);
    const harness = /Harness Divine Power/;
    expect(usage(ch, harness)).toEqual([]);
    ch = take(take(ch, "Class Feature", harness), "Class Feature", harness);
    expect(usage(ch, harness).sort()).toEqual(["1/Long Rest", "2/Long Rest"]);
  });
  it("Warrior of the Gods 4, 5, 6, 7 and Balm of the Summer Court by the druid level", () => {
    for (const [level, want] of [
      [3, 4],
      [6, 5],
      [12, 6],
      [17, 7],
    ])
      expect(usage(take(start([["XPHB_BARBARIAN", level]]), "Archetype", /^Path of the Zealot/), /^Warrior of the Gods/)).toEqual([
        `${want}/Long Rest`,
      ]);
    expect(usage(take(start([["PHB_DRUID", 10]]), "Archetype", /^Circle of Dreams/), /^Balm of the Summer Court/)).toEqual([
      "10/Long Rest",
    ]);
  });
  it("no counter where nothing is limited: Overchannel, the 2024 Step of the Wind, Dread Incarnate, Mystic Focus", () => {
    for (const e of ["PHB_WIZARD", "XPHB_WIZARD"])
      expect(usage(take(start([[e, 14]]), "Archetype", /Evo(?:cation|ker)/), /^Overchannel/)).toEqual(["none"]);
    expect(new Set(usage(start([["XPHB_MONK", 5]]), /^Step of the Wind/))).toEqual(new Set(["none"]));
    for (const name of ["Dread Incarnate", "Mystic Focus"])
      for (const e of reg.all().filter((x) => x.name === name)) expect(e.sheet?.usage, e.id).toBeUndefined();
  });
  it("The Third Eye comes back on any rest", () => {
    expect(usage(take(start([["PHB_WIZARD", 10]]), "Archetype", /Divination/), /Third Eye/)).toEqual(["1/Short Rest"]);
  });
  it("Master of Runes gives each rune two uses and has none of its own", () => {
    let ch = take(start([["PHB_FIGHTER", 15]]), "Archetype", /^Rune Knight/);
    for (const r of [/Cloud Rune/, /Fire Rune/, /Frost Rune/, /Hill Rune/, /Stone Rune/]) ch = take(ch, "Optional Feature", r);
    expect(usage(ch, /(Cloud|Fire|Frost|Hill|Stone) Rune/)).toEqual(Array(5).fill("2/Short Rest"));
    expect(usage(ch, /^Master of Runes/)).toEqual(["none"]);
  });
  it("the Simic Hybrid's Acid Spit counts by Constitution", () => {
    // Constitution 16, and the Simic Hybrid's own +2.
    const simic = take(start([["PHB_FIGHTER", 5]], { race: race("Simic Hybrid", "GGR") }), "Training Option", /Acid Spit/);
    expect(usage(simic, /Acid Spit/)).toEqual(["4/Long Rest"]);
  });
  it("a species' counted spell has one counter, on the spell", () => {
    const elf = take(start([["XPHB_FIGHTER", 5]], { race: race("Elf", "XPHB") }), "Sub Race", /High/);
    expect(casts(elf)).toMatchObject({ "Detect Magic": "1/Long Rest", "Misty Step": "1/Long Rest" });
    expect(usage(elf, /Lineage|High Elf/).filter((u) => u !== "none")).toEqual([]);
  });
  it("two spells of one trait are counted each", () => {
    const firbolg = start([["PHB_WIZARD", 5]], { race: race("Firbolg", "MPMM") });
    expect(casts(firbolg)).toMatchObject({ "Detect Magic": "1/Long Rest", "Disguise Self": "1/Long Rest" });
    expect(usage(firbolg, /Firbolg Magic/)).toEqual(["none"]);
    const mark = take(start([["PHB_WIZARD", 5]], { race: race("Halfling", "PHB") }), "Sub Race", /Hospitality/);
    expect(casts(mark)).toMatchObject({ "Purify Food and Drink": "1/Long Rest", "Unseen Servant": "1/Long Rest" });
  });
  it("a feat's limited benefit is counted beside its free cast", () => {
    for (const id of ["DSOTDQ_ADEPT_OF_THE_RED_ROBES", "FTD_GIFT_OF_THE_METALLIC_DRAGON"])
      expect(usage(start([["PHB_WIZARD", 8]], { extras: [`ID_5ET_FEAT_${id}`] }), /Red Robes|Metallic Dragon/), id).toContain(
        "3/Long Rest",
      );
  });
  it("the Monsters of the Multiverse Shifter shifts as often as its parent text says", () => {
    const all = reg.all().filter((e) => /^Shifting\b/.test(e.name) && e.id.includes("MPMM"));
    expect(all.length).toBeGreaterThan(0);
    for (const e of all) expect(e.sheet?.usage, e.id).toMatch(/\/Long Rest$/);
  });
});
