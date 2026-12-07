/**
 * How many uses a feature has, on the bundled SRD content. Found 2026-11-10 on the Play screen: a Monk 9 had 1 ki
 * point, and Spellcasting showed as "1 use a long rest", because any text that mentions finishing a rest was given
 * one use. Pools are sized by the class table's column; a pool nothing sizes gets no use count.
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter } from "./character";
import { resolve } from "./engine";
import { buildSheet } from "./sheet";
import { additionalSpellRules } from "./fivetools";
import { freeCastKey, shortRest } from "./rest";

const reg = loadContentSet("", "srd");
function features(cls: string, year: "2014" | "2024", level: number) {
  const c = reg.ofType("Class").find((x) => x.name === cls && x.source.includes(year));
  if (!c) throw new Error(`${cls} (${year}) is not in the SRD bundle`);
  const sheet = buildSheet(resolve({ ...newCharacter(), classes: [{ classId: c.id, level }] }, reg));
  return (name: string) => sheet.features.find((f) => f.name === name);
}

describe("pools follow the class table", () => {
  it.each([
    ["Monk", "2014", "Ki", 9, "9/Short Rest"],
    ["Monk", "2014", "Ki", 2, "2/Short Rest"],
    ["Monk", "2024", "Monk's Focus", 9, "9/Short Rest"],
    ["Sorcerer", "2024", "Font of Magic", 7, "7/Long Rest"],
  ] as const)("%s (%s) %s at level %i", (cls, year, name, level, usage) => {
    expect(features(cls, year, level)(name)?.usage).toBe(usage);
  });

  // Found by the rules check's own reading of the class table (W5), 2026-11-17: both stayed at 2 at every level.
  it.each([
    ["Fighter", "Second Wind", 1, "2/"],
    ["Fighter", "Second Wind", 4, "3/"],
    ["Fighter", "Second Wind", 10, "4/"],
    ["Druid", "Wild Shape", 2, "2/"],
    ["Druid", "Wild Shape", 6, "3/"],
    ["Druid", "Wild Shape", 17, "4/"],
  ] as const)("2024 %s's %s at level %i follows its column", (cls, name, level, usage) => {
    expect(features(cls, "2024", level)(name)?.usage).toMatch(new RegExp(`^${usage}`));
  });

  it("a Barbarian's rages still follow their column", () => {
    expect(features("Barbarian", "2014", 1)("Rage")?.usage).toBe("2/Long Rest");
    expect(features("Barbarian", "2014", 6)("Rage")?.usage).toBe("4/Long Rest");
  });
});

describe("what is not a use count gets none", () => {
  it.each([
    ["Wizard", "2014"],
    ["Cleric", "2014"],
    ["Ranger", "2014"],
    ["Wizard", "2024"],
    ["Paladin", "2024"],
  ] as const)("%s (%s): Spellcasting", (cls, year) => {
    const f = features(cls, year, 5)("Spellcasting");
    expect(f?.usage ?? "").toBe("");
  });

  it("no feature of any SRD class at any level claims one use because its text mentions spell slots", () => {
    const bad: string[] = [];
    for (const c of reg.ofType("Class")) {
      const sheet = buildSheet(resolve({ ...newCharacter(), classes: [{ classId: c.id, level: 20 }] }, reg));
      for (const f of sheet.features)
        if (/^1\//.test(f.usage ?? "") && /^(Spellcasting|Pact Magic)$/.test(f.name))
          bad.push(`${c.name} (${c.source}): ${f.name} ${f.usage}`);
    }
    expect(bad).toEqual([]);
  });
});

describe("when uses come back", () => {
  it("Arcane Recovery is once a day, used on a short rest", () => {
    expect(features("Wizard", "2014", 1)("Arcane Recovery")?.usage).toBe("1/Long Rest");
  });
  it("a 2014 Druid's Wild Shape: twice a short rest", () => {
    expect(features("Druid", "2014", 2)("Wild Shape")?.usage).toBe("2/Short Rest");
  });
  // A later feature raises an earlier one's count: "Beginning at 6th level, you can use your Channel Divinity twice
  // between rests." A 2014 Cleric stayed at one use.
  it.each([
    [2, "1/Short Rest"],
    [6, "2/Short Rest"],
    [18, "3/Short Rest"],
  ] as const)("a 2014 Cleric's Channel Divinity at level %i", (level, usage) => {
    expect(features("Cleric", "2014", level)("Channel Divinity")?.usage).toBe(usage);
  });
  it("a 2024 Cleric's Channel Divinity returns one on a short rest, all on a long rest", () => {
    expect(features("Cleric", "2024", 6)("Channel Divinity")?.usage).toBe("3/Long Rest (one on a Short Rest)");
  });
});

// A spell its giver lets the character cast without a slot. Play showed "No slots" for a Tiefling's Hellish Rebuke.
describe("spells cast without a slot", () => {
  it("5e.tools' nesting is read: how often, and the level the spell is cast at", () => {
    const { rules } = additionalSpellRules(
      [
        {
          innate: {
            "3": { daily: { "1": ["hellish rebuke#2"] } },
            "5": { rest: { "2e": ["misty step"] } },
            "1": { will: ["detect magic"] },
          },
          known: { "1": ["thaumaturgy#c"] },
          ability: "cha",
        },
      ],
      "Tiefling",
      "PHB",
    );
    const of = (name: string) =>
      rules.find((r) => r.kind === "grant" && r.id.includes(name)) as { uses?: string; castAt?: number; level?: number };
    expect(of("hellish rebuke")).toMatchObject({ uses: "1/Long Rest", castAt: 2, level: 3 });
    expect(of("misty step")).toMatchObject({ uses: "2/Short Rest", level: 5 });
    expect(of("detect magic").uses).toBeUndefined();
    expect(of("thaumaturgy").uses).toBeUndefined();
    expect(of("thaumaturgy").castAt).toBeUndefined();
  });

  it("a 2014 Tiefling's Hellish Rebuke: once a long rest, as a 2nd-level spell", () => {
    const tiefling = reg.ofType("Race").find((x) => x.name === "Tiefling" && x.source.includes("2014"))!;
    const fighter = reg.ofType("Class").find((x) => x.name === "Fighter" && x.source.includes("2014"))!;
    const sheet = buildSheet(resolve({ ...newCharacter(), race: tiefling.id, classes: [{ classId: fighter.id, level: 5 }] }, reg));
    const picks = sheet.casting.flatMap((c) => [...c.granted, ...c.spells]);
    const rebuke = picks.find((p) => reg.get(p.id)?.name === "Hellish Rebuke")!;
    expect(rebuke).toMatchObject({ uses: "1/Long Rest", castAt: 2 });
    expect(picks.find((p) => reg.get(p.id)?.name === "Darkness")?.uses).toBe("1/Long Rest");
    // A short rest does not return a once-a-long-rest cast.
    const ch = { ...newCharacter(), play: { ...newCharacter().play, featureUses: { [freeCastKey(rebuke.id)]: 1 } } };
    expect(shortRest(ch, sheet).play.featureUses).toEqual({ [freeCastKey(rebuke.id)]: 1 });
  });
});

// Initiate of High Sorcery (Dragonlance): "choose two of these four spells" is {choose: {from: [...], count: 2}}; only the
// "level=0|class=Wizard" form was read, so a moon gave its cantrip and none of its spells (found 2026-11-17).
describe("a choice among named spells", () => {
  it("offers exactly the listed spells, as many as it says", () => {
    const { rules } = additionalSpellRules(
      [
        {
          known: { _: [{ choose: "level=0|class=Wizard" }] },
          innate: {
            _: { daily: { "1e": [{ choose: { from: ["color spray", "disguise self", "feather fall", "longstrider"], count: 2 } }] } },
          },
        },
      ],
      "Initiate of High Sorcery",
      "DSotDQ",
    );
    const listed = rules.find((r) => r.kind === "select" && String(r.supports).includes("SPELLREF:"));
    expect(listed).toMatchObject({ kind: "select", type: "Spell", number: 2 });
    expect(String((listed as { supports: string }).supports).split("|SPELLREF:").length).toBe(4);
    expect(String((listed as { supports: string }).supports)).toContain("SPELLREF:feather fall");
  });
});

// Play-test, 2026-12-07: Magic Initiate's "cast it once without a spell slot" was a counter on the feat ("1 of 1"),
// not tied to the spell: casting the spell spent a slot and left the free cast unused. The data states it on the
// choice ("daily": {"1": [{"choose": "level=1|class=Cleric"}]}), and the choice's uses were dropped.
describe("a chosen spell's free cast", () => {
  it("the converter keeps the uses of a spell chosen by a filter", () => {
    const { rules } = additionalSpellRules(
      [{ innate: { _: { daily: { "1": [{ choose: "level=1|class=Cleric" }] } } }, ability: "wis" }],
      "Magic Initiate",
      "XPHB",
    );
    expect(rules.find((r) => r.kind === "select" && r.type === "Spell")).toMatchObject({ uses: "1/Long Rest" });
  });
  it("2024 Magic Initiate: the chosen level 1 spell is cast once a long rest without a slot, and the feat has no counter of its own", () => {
    const fighter = reg.ofType("Class").find((x) => x.name === "Fighter" && x.source.includes("2024"))!;
    const feat = reg.ofType("Feat").find((x) => /^Magic Initiate/.test(x.name) && x.source.includes("2024"))!;
    const bless = reg.ofType("Spell").find((x) => x.name === "Bless" && x.source.includes("2024"))!;
    const base = { ...newCharacter(), classes: [{ classId: fighter.id, level: 1 }], extras: [feat.id] };
    // Fill the feat's choices: the first spell set, then Bless wherever a level 1 spell is asked.
    let ch = base;
    for (let i = 0; i < 6; i++) {
      const r = resolve(ch, reg);
      const open = r.slots.find(
        (c) => !c.chosen.length && (c.rule.type === "Spell Set" || (c.rule.type === "Spell" && c.options.some((o) => o.id === bless.id))),
      );
      if (!open) break;
      const pick = open.rule.type === "Spell" ? bless.id : open.options[0].id;
      ch = { ...ch, selections: { ...ch.selections, [open.key]: [pick] } };
    }
    const sheet = buildSheet(resolve(ch, reg));
    const pick = sheet.casting.flatMap((c) => [...c.granted, ...c.spells]).find((p) => p.id === bless.id);
    expect(pick?.uses).toBe("1/Long Rest");
    expect(sheet.features.find((f) => /^Magic Initiate/.test(f.name))?.usage ?? "").toBe("");
  });
});

// Play-test, 2026-12-07: a random Lore Bard 7 chose Goodberry and Major Image with Magical Discoveries ("You always
// have the chosen spells prepared") and neither was in Play's spell list: the data files the choice under "prepared",
// and the choice lost that, so the spells were only known, and a class that prepares shows what is prepared.
describe("a chosen spell that is always prepared", () => {
  it("the converter keeps that the choice is filed under prepared", () => {
    const { rules } = additionalSpellRules(
      [
        { prepared: { "6": [{ choose: "level=0;1;2;3|class=Cleric;Druid;Wizard" }] } },
        { known: { "6": [{ choose: "level=0|class=Druid" }] } },
      ],
      "College of Lore",
      "XPHB",
    );
    const picks = rules.filter((r) => r.kind === "select" && r.type === "Spell") as { prepared?: boolean }[];
    expect(picks.map((p) => !!p.prepared)).toEqual([true, false]);
  });
  it("2024 College of Lore: the Magical Discoveries spells are on the Bard's line as always prepared, outside the count", () => {
    const bard = reg.ofType("Class").find((x) => x.name === "Bard" && x.source.includes("2024"))!;
    const goodberry = reg.ofType("Spell").find((x) => x.name === "Goodberry" && x.source.includes("2024"))!;
    let ch = { ...newCharacter(), classes: [{ classId: bard.id, level: 6 }] };
    const sub = resolve(ch, reg).slots.find((c) => c.rule.type === "Archetype")!;
    ch = { ...ch, selections: { ...ch.selections, [sub.key]: [sub.options.find((o) => /Lore/.test(o.name))!.id] } };
    const open = resolve(ch, reg).slots.find((c) => c.rule.type === "Spell" && /Lore/.test(c.rule.name))!;
    ch = { ...ch, selections: { ...ch.selections, [open.key]: [goodberry.id] } };
    const line = buildSheet(resolve(ch, reg)).casting.find((c) => c.name === "Bard")!;
    expect(line.granted.some((p) => p.id === goodberry.id)).toBe(true);
    expect(line.spells.some((p) => p.id === goodberry.id)).toBe(false);
  });
});
