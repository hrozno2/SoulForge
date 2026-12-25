/**
 * Which casting line a spell is on and which ability casts it (audit 2026-12, findings 32, 38, 40, 43 and 55).
 * - A class's own feature's spell goes by its class first: a Wizard/Warlock's invocation spells sat on the Wizard's
 *   line with Intelligence, because the Wizard's list has them (PHB 2014, Sign of Ill Omen: "cast bestow curse once
 *   using a warlock spell slot").
 * - "The spells' spellcasting ability is the ability increased by this feat" (Fey Touched): the feat's own increase,
 *   not the largest the class gave.
 * - A feature's own words: "your spellcasting ability for the spell is Intelligence" (Telekinetic Master), "The
 *   saving throw DC for the spell equals 8 + your Wisdom modifier + your proficiency bonus" (Tranquility); and where the
 *   book names none, the class's own save DC ability (a Monk's ki), not the character's highest score.
 * - A feat's or a species' line has no part in the multiclass slot table.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { convertFiveTools } from "./fivetools";
import { isModern } from "./edition";
import { ARegistry } from "./registry";
import { buildSheet, castingAbilityInText } from "./sheet";
import { checkCharacter } from "./rulesCheck";
import { loadContentSet } from "../engine/testContent";
import type { AElement } from "./types";

const el = (id: string, name: string, type: string, extra: Partial<AElement> = {}): AElement => ({
  id,
  name,
  type,
  source: "Test",
  supports: [],
  description: "",
  compendiumHidden: false,
  setters: {},
  rules: [],
  ...extra,
});
const spell = (id: string, name: string, level: number, lists: string[]) =>
  el(id, name, "Spell", { supports: lists, setters: { level: { value: String(level), attrs: {} } } });
const hd = { hd: { value: "d8", attrs: {} } };

function registry(extra: AElement[] = []) {
  const reg = new ARegistry();
  reg.addElements([
    el("WIZ", "Wizard", "Class", {
      setters: hd,
      spellcasting: { name: "Wizard", ability: "Intelligence", list: ["Wizard"], extendLists: [] },
    }),
    el("LOCK", "Warlock", "Class", {
      setters: hd,
      spellcasting: { name: "Warlock", ability: "Charisma", list: ["Warlock"], extendLists: [] },
      rules: [
        { kind: "grant", type: "Optional Feature", id: "OMEN" },
        { kind: "select", type: "Spell", name: "Tome cantrip", supports: "0", number: 1 },
      ],
    }),
    el("OMEN", "Sign of Ill Omen", "Optional Feature", {
      description: "<p>You can cast bestow curse once using a warlock spell slot.</p>",
      rules: [{ kind: "grant", type: "Spell", id: "CURSE" }],
    }),
    // On both lists, as the real Bestow Curse is.
    spell("CURSE", "Bestow Curse", 3, ["Wizard", "Warlock"]),
    spell("GUIDE", "Guidance", 0, ["Cleric"]),
    el("MONK", "Monk", "Class", {
      setters: hd,
      rules: [
        { kind: "grant", type: "Class Feature", id: "KI" },
        { kind: "grant", type: "Archetype", id: "SUN" },
      ],
    }),
    el("KI", "Ki", "Class Feature", {
      description: "<p><b>Ki save DC</b> = 8 + your proficiency bonus + your Wisdom modifier</p>",
    }),
    // 5e.tools lists the spell on the subclass (filed under the class's name) and the feature's text gives it again.
    el("SUN", "Way of the Sun Soul", "Archetype", {
      rules: [
        { kind: "grant", type: "Spell", id: "HANDS", spellcasting: "Monk" },
        { kind: "grant", type: "Archetype Feature", id: "ARC" },
      ],
    }),
    el("ARC", "Searing Arc Strike", "Archetype Feature", {
      description: "<p>You can spend 2 ki points to cast burning hands as a bonus action.</p>",
      rules: [{ kind: "grant", type: "Spell", id: "HANDS" }],
    }),
    spell("HANDS", "Burning Hands", 1, ["Wizard", "Sorcerer"]),
    el("PSI", "Fighter", "Class", { setters: hd, rules: [{ kind: "grant", type: "Class Feature", id: "MASTER" }] }),
    el("MASTER", "Telekinetic Master", "Class Feature", {
      description:
        "<p>You can cast the telekinesis spell, requiring no components, and your spellcasting ability for the spell is Intelligence.</p>",
      rules: [{ kind: "grant", type: "Spell", id: "TK" }],
    }),
    spell("TK", "Telekinesis", 5, ["Wizard"]),
    // A feat taken at a class's level: the class is its entry's owner.
    el("BRAWLER", "Brawler", "Class", {
      setters: hd,
      rules: [
        { kind: "grant", type: "Feat", id: "FEY" },
        { kind: "grant", type: "Class Feature", id: "MIGHT" },
      ],
    }),
    el("MIGHT", "Might", "Class Feature", { rules: [{ kind: "stat", name: "strength", value: "2" }] }),
    el("FEY", "Fey Touched", "Feat", {
      spellcasting: { name: "Fey Touched", ability: "Inherit", list: [], extendLists: [] },
      rules: [
        { kind: "select", type: "Ability Score Improvement", name: "Fey Touched (+1)", supports: "fey asi", number: 1 },
        { kind: "grant", type: "Spell", id: "STEP", spellcasting: "Fey Touched" },
      ],
    }),
    el("FEY_WIS", "+1 Wisdom", "Ability Score Improvement", {
      supports: ["fey asi"],
      rules: [{ kind: "stat", name: "wisdom", value: "1" }],
    }),
    el("FEY_CHA", "+1 Charisma", "Ability Score Improvement", {
      supports: ["fey asi"],
      rules: [{ kind: "stat", name: "charisma", value: "1" }],
    }),
    spell("STEP", "Misty Step", 2, ["Wizard"]),
    ...extra,
  ]);
  reg.build();
  return reg;
}
const scores = { strength: 10, dexterity: 10, constitution: 10, intelligence: 16, wisdom: 12, charisma: 14 };
const lines = (reg: ARegistry, ch: Partial<Character>) => {
  const r = resolve({ ...newCharacter(), abilityBase: scores, ...ch }, reg);
  const sheet = buildSheet(r);
  return {
    r,
    sheet,
    lines: sheet.casting.map((l) => ({
      name: l.name,
      ability: l.ability,
      spells: [...new Set([...l.granted, ...l.cantripsKnown, ...l.spells].map((p) => reg.get(p.id)!.name))],
    })),
  };
};

describe("a class's own feature's spell", () => {
  const reg = registry();
  it("is on its class's line whichever class comes first", () => {
    for (const classes of [
      [
        { classId: "WIZ", level: 3 },
        { classId: "LOCK", level: 5 },
      ],
      [
        { classId: "LOCK", level: 5 },
        { classId: "WIZ", level: 3 },
      ],
    ]) {
      const got = lines(reg, { classes }).lines;
      expect(got.find((l) => l.name === "Warlock")).toEqual({ name: "Warlock", ability: "charisma", spells: ["Bestow Curse"] });
      expect(got.find((l) => l.name === "Wizard")!.spells).toEqual([]);
    }
  });
  it("chosen under the class's feature is the class's too", () => {
    const base = {
      classes: [
        { classId: "WIZ", level: 3 },
        { classId: "LOCK", level: 5 },
      ],
    };
    const slot = lines(reg, base).r.slots.find((s) => s.rule.name === "Tome cantrip")!;
    const got = lines(reg, { ...base, selections: { [slot.key]: ["GUIDE"] } }).lines;
    expect(got.find((l) => l.name === "Warlock")!.spells).toEqual(["Bestow Curse", "Guidance"]);
    expect(got.find((l) => l.name === "Wizard")!.spells).toEqual([]);
  });
  it("of a class that does not cast has one line, with the class's save DC ability, beside another class's", () => {
    // Charisma is the higher score; the Sorcerer-list spell is not the Wizard's either.
    const got = lines(reg, {
      classes: [
        { classId: "MONK", level: 6 },
        { classId: "WIZ", level: 1 },
      ],
      abilityBase: { ...scores, intelligence: 10 },
    });
    expect(got.lines).toEqual([
      { name: "Wizard", ability: "intelligence", spells: [] },
      { name: "Searing Arc Strike", ability: "wisdom", spells: ["Burning Hands"] },
    ]);
    const line = got.sheet.casting[1];
    expect(line.dc).toBe(8 + got.sheet.proficiency + 1);
  });
  it("uses the ability its feature names", () => {
    const got = lines(reg, { classes: [{ classId: "PSI", level: 18 }], abilityBase: { ...scores, intelligence: 12, wisdom: 16 } });
    expect(got.lines).toEqual([{ name: "Telekinetic Master", ability: "intelligence", spells: ["Telekinesis"] }]);
  });
});

describe("the ability a feature's text names", () => {
  it.each([
    [
      "You can cast the telekinesis spell, requiring no components, and your spellcasting ability for the spell is Intelligence.",
      "intelligence",
    ],
    ["The saving throw DC for the spell equals 8 + your Wisdom modifier + your proficiency bonus.", "wisdom"],
    ["You can cast detect magic and disguise self with this trait, using Wisdom as your spellcasting ability for them.", "wisdom"],
    ["Your spellcasting ability for these spells is Charisma.", "charisma"],
    ["They count as paladin spells for you, and Charisma is your spellcasting ability for them.", "charisma"],
    ["Your spellcasting ability for the spell is the ability increased by this feat.", undefined],
    ["Your spellcasting ability for the invocation is Intelligence, Wisdom, or Charisma (choose when you select this feat).", undefined],
    ["Intelligence, Wisdom, or Charisma is your spellcasting ability for these spells (choose when you select this feat).", undefined],
    ["The save DC equals 8 + your proficiency bonus + your Wisdom modifier.", undefined],
  ])("%s", (text, ability) => {
    expect(castingAbilityInText(text)).toBe(ability);
  });
});

describe("a feat's spells cast with the ability the feat increased", () => {
  const reg = registry();
  const brawler = (pick?: string) => {
    const base = { classes: [{ classId: "BRAWLER", level: 1 }] };
    const slot = lines(reg, base).r.slots.find((s) => s.rule.name === "Fey Touched (+1)")!;
    return lines(reg, pick ? { ...base, selections: { [slot.key]: [pick] } } : base);
  };
  it("use the feat's own increase, not a larger one the class gave", () => {
    for (const [pick, ability] of [
      ["FEY_WIS", "wisdom"],
      ["FEY_CHA", "charisma"],
    ]) {
      const got = brawler(pick);
      expect(got.lines).toEqual([{ name: "Fey Touched", ability, spells: ["Misty Step"] }]);
      expect(got.r.spellcasting.get("fey touched")!.giver).toBe("FEY");
      expect(checkCharacter(got.r, got.sheet, []).filter((f) => /Spellcasting ability/.test(f.rule))).toEqual([]);
    }
  });
  it("the rules check names a line whose ability the feat did not raise", () => {
    const got = brawler("FEY_WIS");
    got.r.spellcasting.get("fey touched")!.ability = "strength";
    expect(
      checkCharacter(got.r, buildSheet(got.r), [])
        .filter((f) => /its feat raised/.test(f.rule))
        .map((f) => f.detail),
    ).toEqual(["Fey Touched: casts with strength, Fey Touched raised wisdom"]);
  });
  it("the converter reads it from the feat's text where the data names no ability (the 2024 Ritual Caster)", () => {
    const feat = (name: string, text: string, ability?: string) => ({
      name,
      source: "X",
      ability: [{ choose: { from: ["int", "wis", "cha"] } }],
      additionalSpells: [{ ...(ability ? { ability } : {}), innate: { _: { daily: { "1": ["sleep"] } } } }],
      entries: [text],
    });
    const els = convertFiveTools({
      files: {
        "feats.json": {
          feat: [
            feat("Rites", "You always have the spells prepared. The spells' spellcasting ability is the ability increased by this feat."),
            feat("Mists", "Your spellcasting ability for the spell is the ability increased by this feat."),
            feat("Touched", "The spells' spellcasting ability is the ability increased by this feat.", "inherit"),
            feat("Plain", "You can cast the spell once."),
          ],
        },
      } as never,
    });
    const ability = (name: string) => els.find((e) => e.type === "Feat" && e.name === name)!.spellcasting!.ability;
    expect(["Rites", "Mists", "Touched"].map(ability)).toEqual(["Inherit", "Inherit", "Inherit"]);
    // None stated anywhere (Servo Crafting, Strixhaven Mascot): the character's own class's, not Intelligence.
    expect(ability("Plain")).toBe("Inherit");
  });
});

describe("the multiclass slot table", () => {
  // The bundled free rules: a Tiefling's Infernal Legacy beside a Wizard 1 / Cleric 5 (SRD 5.1).
  const reg = loadContentSet("", "srd");
  const cls = (name: string) => reg.ofType("Class").find((c) => c.name === name && !isModern(c))!.id;
  const tiefling = reg.ofType("Race").find((e) => e.name === "Tiefling" && !isModern(e))!.id;
  const build = (classes: { classId: string; level: number }[]) =>
    buildSheet(resolve({ ...newCharacter(), race: tiefling, classes, abilityBase: scores }, reg)).casting;
  it("gives its slots to the classes' lines only", () => {
    const multi = build([
      { classId: cls("Wizard"), level: 1 },
      { classId: cls("Cleric"), level: 5 },
    ]);
    const row = (name: string) => multi.find((l) => l.name === name)!.slots.map((s) => `${s.level}:${s.total}`);
    expect(row("Wizard")).toEqual(["1:4", "2:3", "3:3"]);
    expect(row("Cleric")).toEqual(["1:4", "2:3", "3:3"]);
    const species = multi.filter((l) => !["Wizard", "Cleric"].includes(l.name));
    expect(species.length).toBeGreaterThan(0);
    for (const l of species) {
      expect(l.slots, l.name).toEqual([]);
      expect(l.maxSpellLevel <= 2, l.name).toBe(true);
    }
    // As on a single-class character.
    const single = build([{ classId: cls("Cleric"), level: 6 }]);
    for (const l of single.filter((x) => x.name !== "Cleric")) expect(l.slots, l.name).toEqual([]);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("on all the 5e.tools content", () => {
  let reg: ARegistry;
  const load = () => (reg ??= loadContentSet(`${homedir()}/.soulforge-test`, "5etools"));
  const pickAll = (ch: Character, wanted: string[]): Character => {
    // Takes each named option wherever a choice offers it, in order (a subclass, then what it opens).
    let cur = ch;
    for (const name of wanted) {
      const slot = resolve(cur, load()).slots.find((s) => !s.chosen.length && s.options.some((o) => o.name === name));
      expect(slot, name).toBeTruthy();
      cur = { ...cur, selections: { ...cur.selections, [slot!.key]: [slot!.options.find((o) => o.name === name)!.id] } };
    }
    return cur;
  };
  const sheetOf = (ch: Character) => buildSheet(resolve(ch, load()));
  const names = (ps: { id: string }[]) => ps.map((p) => load().get(p.id)!.name);

  it("a 2014 Wizard/Warlock's invocation spell is a Warlock spell, in either order", () => {
    for (const order of [0, 1]) {
      const classes = [
        { classId: "ID_5ET_CLASS_PHB_WIZARD", level: 3 },
        { classId: "ID_5ET_CLASS_PHB_WARLOCK", level: 5 },
      ];
      const ch = pickAll({ ...newCharacter(), classes: order ? classes.reverse() : classes, abilityBase: scores }, ["Sign of Ill Omen"]);
      const casting = sheetOf(ch).casting;
      expect(names(casting.find((l) => l.name === "Warlock")!.granted)).toContain("Bestow Curse");
      expect(names(casting.find((l) => l.name === "Wizard")!.granted)).toEqual([]);
    }
  }, 600000);

  it("the Psi Warrior's Telekinesis, the Open Hand's Sanctuary and the Sun Soul's Burning Hands: one line each, the book's ability", () => {
    const high = { ...scores, intelligence: 12, wisdom: 13, charisma: 16 };
    const one = (classId: string, level: number, sub: string, spellName: string) => {
      const ch = pickAll({ ...newCharacter(), classes: [{ classId, level }], abilityBase: high }, [sub]);
      const sheet = sheetOf(ch);
      const on = sheet.casting.filter((l) => names(l.granted).includes(spellName));
      expect(
        on.map((l) => l.name),
        spellName,
      ).toHaveLength(1);
      return { ability: on[0].ability, dc: on[0].dc, prof: sheet.proficiency };
    };
    const psi = one("ID_5ET_CLASS_PHB_FIGHTER", 18, "Psi Warrior", "Telekinesis");
    expect(psi).toMatchObject({ ability: "intelligence", dc: 8 + psi.prof + 1 });
    const hand = one("ID_5ET_CLASS_PHB_MONK", 11, "Way of the Open Hand", "Sanctuary");
    expect(hand).toMatchObject({ ability: "wisdom", dc: 8 + hand.prof + 1 });
    const sun = one("ID_5ET_CLASS_PHB_MONK", 6, "Way of the Sun Soul", "Burning Hands");
    expect(sun).toMatchObject({ ability: "wisdom", dc: 8 + sun.prof + 1 });
  }, 600000);

  it("Fey Touched and the 2024 Ritual Caster cast with the ability the feat raised, whatever the class raised", () => {
    for (const [featName, modern] of [
      ["Fey-Touched", true],
      ["Ritual Caster", true],
      ["Shadow Touched", false],
    ] as const) {
      const feat = load()
        .ofType("Feat")
        .find((f) => f.name === featName && isModern(f) === modern)!;
      // Wisdom 13 for the Ritual Caster's prerequisite; the class's improvement goes to Strength.
      const base: Character = {
        ...newCharacter(),
        classes: [{ classId: modern ? "ID_5ET_CLASS_XPHB_FIGHTER" : "ID_5ET_CLASS_PHB_FIGHTER", level: 8 }],
        abilityBase: { strength: 15, dexterity: 10, constitution: 12, intelligence: 14, wisdom: 13, charisma: 8 },
      };
      let ch = base;
      const open = () => resolve(ch, load()).slots;
      const take = (slotIs: (s: ReturnType<typeof open>[number]) => boolean, optionIs: (o: AElement) => boolean, label: string) => {
        const slot = open().find((s) => !s.chosen.length && slotIs(s) && s.options.some(optionIs));
        expect(slot, `${featName}: ${label}`).toBeTruthy();
        ch = { ...ch, selections: { ...ch.selections, [slot!.key]: [slot!.options.find(optionIs)!.id] } };
      };
      // Level 4: the feat, with +1 Wisdom. Level 8: an improvement of +2 Strength.
      take(
        (s) => s.rule.type === "Feat",
        (o) => o.id === feat.id,
        "the feat",
      );
      take(
        (s) => s.owner.id === feat.id || s.owner.id.startsWith(feat.id),
        (o) => /^\+1 Wisdom$|^Wisdom$/.test(o.name),
        "+1 Wisdom",
      );
      take(
        (s) => s.rule.type === "Feat",
        (o) => /^Ability Score Improvement$/.test(o.name),
        "an improvement",
      );
      const plusTwo = open().find((s) => !s.chosen.length && s.options.some((o) => /\+2 to one score|\+2 Strength/.test(o.name)));
      if (plusTwo?.options.some((o) => /\+2 to one score/.test(o.name)))
        take(
          (s) => s === plusTwo || s.key === plusTwo.key,
          (o) => /\+2 to one score/.test(o.name),
          "+2",
        );
      take(
        () => true,
        (o) => /^\+2 Strength$/.test(o.name),
        "+2 Strength",
      );
      const r = resolve(ch, load());
      const sheet = buildSheet(r);
      const line = sheet.casting.find((l) => l.name === featName)!;
      expect(line.ability, featName).toBe("wisdom");
      expect(line.dc, featName).toBe(8 + sheet.proficiency + sheet.abilities.find((a) => a.id === "wisdom")!.mod);
    }
  }, 600000);

  it("a 2014 Magic Initiate's line has no slots on a Wizard/Cleric", () => {
    const feat = load()
      .ofType("Feat")
      .find((f) => f.name === "Magic Initiate (Bard)" && !isModern(f))!;
    const ch: Character = {
      ...newCharacter(),
      classes: [
        { classId: "ID_5ET_CLASS_PHB_WIZARD", level: 1 },
        { classId: "ID_5ET_CLASS_PHB_CLERIC", level: 5 },
      ],
      abilityBase: scores,
      extras: [feat.id],
    };
    const casting = sheetOf(ch).casting;
    expect(casting.find((l) => l.name === "Cleric")!.slots.map((s) => s.total)).toEqual([4, 3, 3]);
    expect(casting.find((l) => l.name === "Magic Initiate (Bard)")!.slots).toEqual([]);
  }, 600000);
});
