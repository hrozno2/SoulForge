/**
 * Which choices are open, blocked or flagged (review of 2026-12-28, area "legal"): the picker and the rules check go by
 * the same rule, so what one closes the other names on a saved character, and what the books allow neither touches.
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isModern } from "./edition";
import { buildSheet } from "./sheet";
import { checkCharacter, type RefClass } from "./rulesCheck";
import { condenseClassFile } from "./rulesRef";
import { applyFix } from "./findingFix";
import { autoFill } from "./autofill";
import type { ARegistry } from "./registry";
import { loadContentSet } from "../engine/testContent";

const C = process.env.SOULFORGE_RULES;

function tools(reg: ARegistry) {
  const cls = (name: string, modern: boolean) => reg.ofType("Class").find((c) => c.name === name && isModern(c) === modern)!;
  const make = (classes: [string, number][], modern: boolean, more: Partial<Character> = {}): Character => ({
    ...newCharacter(),
    classes: classes.map(([n, level]) => ({ classId: cls(n, modern).id, level })),
    abilityBase: { strength: 15, dexterity: 15, constitution: 15, intelligence: 15, wisdom: 15, charisma: 15 },
    ...more,
  });
  const slot = (ch: Character, name: RegExp, owner?: RegExp) => {
    const s = resolve(ch, reg).slots.find((x) => name.test(x.rule.name) && (!owner || owner.test(x.owner.id)));
    if (!s) throw new Error(`no choice ${name} ${owner ?? ""}`);
    return s;
  };
  const pick = (ch: Character, name: RegExp, ids: string[], owner?: RegExp): Character => ({
    ...ch,
    selections: { ...ch.selections, [slot(ch, name, owner).key]: ids },
  });
  const findings = (ch: Character) => {
    const r = resolve(ch, reg);
    return checkCharacter(r, buildSheet(r), []).filter((f) => f.rule !== "A required choice is not made");
  };
  const said = (ch: Character, rule: RegExp) =>
    findings(ch)
      .filter((f) => rule.test(f.rule))
      .map((f) => `${f.rule}: ${f.detail}`);
  /** Open for the player: offered and not blocked. */
  const open = (ch: Character, name: RegExp, id: string, owner?: RegExp) => {
    const s = slot(ch, name, owner);
    return s.options.some((o) => o.id === id) && !s.blocked.has(id);
  };
  const id = (type: string, name: string, src?: RegExp) => {
    const e = reg.ofType(type).find((x) => x.name === name && (!src || src.test(x.id)));
    if (!e) throw new Error(`no ${type} ${name}`);
    return e.id;
  };
  return { make, slot, pick, findings, said, open, id };
}
const feat = (level: number) => new RegExp(`^Ability Score Improvement(?: or feat)?.*\\(level ${level}\\)`);
const REPEAT = /^A choice repeats something/;
const NO_PLACE = /^Earlier choices with no place now/;

describe("legal choices on the free rules", () => {
  const reg = loadContentSet("", "srd");
  const { make, pick, said, open, slot } = tools(reg);
  for (const modern of [false, true])
    it(`${modern ? 2024 : 2014}: one spell twice in Signature Spells is named`, () => {
      const wiz = autoFill(make([["Wizard", 20]], modern), reg, () => 0.5);
      const s = slot(wiz, /^Signature Spells/);
      expect(said(wiz, REPEAT)).toEqual([]);
      const twice = pick(wiz, /^Signature Spells/, [s.chosen[0], s.chosen[0]]);
      expect(said(twice, REPEAT).join()).toMatch(/Signature Spells.*twice in this choice/);
    });

  it("a favored enemy or terrain taken again is named, two more races of humanoid are not", () => {
    const enemy = (lv: number) => new RegExp(`^Favored Enemy \\(level ${lv}\\)`);
    const base = make([["Ranger", 14]], false);
    const opts = slot(base, enemy(1)).options;
    const of = (n: string) => opts.find((o) => o.name === n)!.id;
    let ch = pick(base, enemy(1), [of("Aberrations")]);
    expect(open(ch, enemy(6), of("Aberrations"))).toBe(false);
    ch = pick(ch, enemy(6), [of("Aberrations")]);
    expect(said(ch, REPEAT).join()).toMatch(/Aberrations \(already chosen in/);
    expect(resolve(ch, reg).ids.has(of("Aberrations"))).toBe(true);
    const terrain = (lv: number) => new RegExp(`^Favored Terrain \\(level ${lv}\\)`);
    const arctic = slot(base, terrain(1)).options.find((o) => o.name === "Arctic")!.id;
    expect(said(pick(pick(base, terrain(1), [arctic]), terrain(6), [arctic]), REPEAT).join()).toMatch(/Arctic/);
    // PHB 2014 p.91: "you can select two races of humanoid", and again as the additional enemy.
    const two = pick(base, enemy(1), [of("Humanoids (two races)")]);
    expect(open(two, enemy(6), of("Humanoids (two races)"))).toBe(true);
    expect(said(pick(two, enemy(6), [of("Humanoids (two races)")]), REPEAT)).toEqual([]);
  });

  it("an Epic Boon and a General feat ask the character's level, not the class's", () => {
    const boon = reg.ofType("Feat").find((f) => f.name === "Boon of Fate")!.id;
    const ch = make(
      [
        ["Wizard", 16],
        ["Fighter", 4],
      ],
      true,
    );
    const at = resolve(ch, reg).slots.filter((s) => s.rule.type === "Feat" && s.options.some((o) => o.id === boon));
    const last = at[at.length - 1];
    expect(last.root).toMatch(/FIGHTER/);
    expect(last.blocked.has(boon)).toBe(false);
    // The Wizard's own 4th, 8th, 12th and 16th levels came before the character's 19th.
    for (const s of at.filter((x) => /WIZARD/.test(x.root))) expect(s.blocked.has(boon)).toBe(true);
    const taken = { ...ch, selections: { ...ch.selections, [last.key]: [boon] } };
    expect(said(taken, /requirement|Epic Boon/i)).toEqual([]);
  });

  it("an invocation still asks a Warlock's level", () => {
    const thirsting = reg.ofType("Optional Feature").find((f) => /Thirsting Blade/.test(f.name) && isModern(f))!;
    const ch = make(
      [
        ["Fighter", 10],
        ["Warlock", 2],
      ],
      true,
    );
    const s = resolve(ch, reg).slots.find((x) => x.options.some((o) => o.id === thirsting.id))!;
    expect(s.blocked.has(thirsting.id)).toBe(true);
  });

  it("the Half-Elf's own +1s may raise Charisma once its +2 is moved, and never two on one score", () => {
    const race = reg.ofType("Race").find((x) => x.name === "Half-Elf")!.id;
    const TCE = "ID_5ET_OPTION_TCE_CUSTOMIZED_ABILITY_SCORE_INCREASES";
    if (!reg.get(TCE)) return;
    const cha = "ID_5ET_ASIONE_1_cha";
    const plain = make([["Fighter", 1]], false, { race });
    expect(slot(plain, /^Half-Elf \(\+1\)/).options.map((o) => o.id)).not.toContain(cha);
    const moved = pick({ ...plain, options: [TCE] }, /customized increase \(\+2\)/, ["ID_5ET_ASIONE_2_dex"]);
    expect(open(moved, /^Half-Elf \(\+1\)/, cha)).toBe(true);
    expect(open(moved, /^Half-Elf \(\+1\)/, "ID_5ET_ASIONE_1_dex")).toBe(false);
    const key = slot(moved, /^Half-Elf \(\+1\)/).key;
    expect(key).toBe(slot(plain, /^Half-Elf \(\+1\)/).key);
    const saved = { ...plain, selections: { [key]: [cha] } };
    expect(said(saved, /does not offer/)).toHaveLength(1);
  });

  it("picks with no place are shown whoever owns them, and what only waits is not", () => {
    const base = make([["Fighter", 3]], true);
    const owner = [...resolve(base, reg).ids].map((i) => reg.get(i)!).find((e) => e?.type === "Class Feature")!;
    const stray = { ...base, selections: { [`${owner.id}#gone`]: ["ID_5ET_SKILL_STEALTH"] } };
    const f = said(stray, NO_PLACE);
    expect(f.join()).toContain(`1 pick from ${owner.name}, which asks no such choice of this character`);
    const fix = tools(reg)
      .findings(stray)
      .find((x) => NO_PLACE.test(x.rule))!.fix!;
    expect(applyFix(stray, fix).selections).toEqual({});
    // Not loaded: said, kept, nothing to clear.
    const unread = { ...base, selections: { "ID_SOME_OTHER_BOOK#x": ["ID_WHATEVER"] } };
    const u = tools(reg)
      .findings(unread)
      .filter((x) => NO_PLACE.test(x.rule));
    expect(u).toHaveLength(1);
    expect(u[0].fix).toBeUndefined();
    expect(u[0].detail).toContain("not in the loaded books");
    // Levelled down: the picks of the levels to come back wait.
    const full = autoFill(make([["Fighter", 12]], true), reg, () => 0.5);
    expect(said({ ...full, classes: [{ ...full.classes[0], level: 2 }] }, NO_PLACE)).toEqual([]);
  });

  it("only an item that asks attunement counts as attuned", () => {
    const sword = reg.ofType("Weapon").find((e) => e.name === "Longsword")!;
    const ring = reg.all().find((e) => e.name === "Ring of Protection" && /Item/.test(e.type))!;
    const inv = (els: { id: string }[]) => els.map((e, i) => ({ uid: `${i}`, id: e.id, qty: 1, equipped: true, attuned: true }));
    const four = make([["Fighter", 3]], true, { inventory: inv([sword, sword, sword, sword]) });
    expect(said(four, /^Attuned to more/)).toEqual([]);
    expect(buildSheet(resolve(four, reg)).attunement).toEqual({ current: 0, max: 3 });
    expect(said({ ...four, inventory: inv([ring, ring, ring, ring, sword]) }, /^Attuned to more/).join()).toMatch(/4 of 3/);
  });

  it("a feature's later improvement does not stand in for the feature", () => {
    const ch = autoFill(make([["Ranger", 20]], false), reg, () => 0.5);
    const r = resolve(ch, reg);
    const ref = [
      {
        name: "Ranger",
        source: "PHB",
        edition: "classic",
        features: ["Favored Enemy", "Natural Explorer"].map((name) => ({ name, optional: false, level: 1, subclass: false })),
        subclasses: [],
        asiLevels: [],
        saves: [],
      },
    ] as unknown as RefClass[];
    const missing = (x: typeof r) =>
      checkCharacter(x, buildSheet(r), ref)
        .filter((f) => f.rule === "Class feature missing")
        .map((f) => f.detail);
    expect(missing(r)).toEqual([]);
    const without = { ...r, active: r.active.filter((a) => a.el.name !== "Favored Enemy") };
    expect(missing(without)).toEqual(["Ranger 1: Favored Enemy"]);
  });

  it("the rules reference asks for a class's own features, and not for the optional ones", () => {
    const [c] = condenseClassFile({
      class: [
        {
          name: "Artificer",
          source: "EFA",
          classFeatures: ["Flash of Genius|Artificer|EFA|7|EFA", "Some Option|Artificer|EFA|7|TCE", "Plain|Artificer|EFA|7"],
        },
        { name: "Cleric", source: "PHB", classFeatures: ["Old|Cleric||1", "Harness|Cleric||2|TCE"] },
      ],
      subclass: [
        {
          name: "Armorer",
          shortName: "Armorer",
          source: "EFA",
          className: "Artificer",
          classSource: "EFA",
          subclassFeatures: ["Armorer|Artificer|EFA|Armorer|EFA|3|EFA", "Variant|Artificer|EFA|Armorer|EFA|5|EFA"],
        },
      ],
      subclassFeature: [{ name: "Variant", level: 5, subclassShortName: "Armorer", isClassFeatureVariant: true }],
    });
    const optional = (fs: { name: string; optional: boolean }[]) => fs.filter((f) => f.optional).map((f) => f.name);
    expect(optional(c.features)).toEqual(["Some Option"]);
    expect(optional(c.subclasses[0].features)).toEqual(["Variant"]);
  });

  it("a 2014 Dragonborn names its dragon, of the damage type of its resistance", () => {
    const race = reg.ofType("Race").find((x) => x.name === "Dragonborn" && !isModern(x))!.id;
    const fire = pick(make([["Fighter", 1]], false, { race }), /^Damage resistance/, ["ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_FIRE"]);
    const s = slot(fire, /^Draconic Ancestry: dragon/);
    expect(s.options).toHaveLength(10);
    expect(s.options.filter((o) => !s.blocked.has(o.id)).map((o) => o.name)).toEqual(["Brass (Fire)", "Gold (Fire)", "Red (Fire)"]);
    expect(s.options.find((o) => o.name === "Red (Fire)")!.description).toContain("15 ft. cone (Dex. save), fire damage");
    const gold = resolve(pick(fire, /^Draconic Ancestry: dragon/, [s.options.find((o) => o.name === "Gold (Fire)")!.id]), reg);
    const text = (r: typeof gold) => buildSheet(r).features.find((f) => f.name === "Breath Weapon")!.text;
    expect(text(gold)).toMatch(/^Gold \(Fire\): 15 ft\. cone \(Dex\. save\), fire damage\./);
    expect(text(resolve(fire, reg))).toMatch(/^You can use your action/);
  });
});

describe.skipIf(!C)("legal choices on all the books", () => {
  const reg = C ? loadContentSet(C, "5etools") : undefined!;
  const t = C ? tools(reg) : undefined!;
  const feat14 = (name: string) => t.id("Feat", name, /_PHB_/);

  it("a weapon trained by name can be mastered, whatever trains it", () => {
    for (const w of ["Flail", "Glaive", "Greataxe", "Halberd", "Longsword", "Pike"]) {
      const mastery = reg.ofType("Class Feature").find((e) => e.id.startsWith(`ID_5ET_MASTERY_XPHB_${w.toUpperCase()}_`))!;
      expect(mastery.requirements, w).toContain(`ID_5ET_PROF_WEAPON_ALL_${w.toUpperCase()}`);
    }
    const hob = reg.ofType("Race").find((x) => x.name === "Hobgoblin" && /_VGM_/.test(x.id))!.id;
    const ch = t.pick(
      t.make([["Rogue", 1]], true, { race: hob }),
      /weapon/i,
      ["ID_5ET_PROF_WEAPON_ALL_FLAIL", "ID_5ET_PROF_WEAPON_ALL_GLAIVE"],
      /HOBGOBLIN/,
    );
    const s = t.slot(ch, /Weapon Mastery/);
    const free = s.options.filter((o) => !s.blocked.has(o.id)).map((o) => o.id);
    expect(free).toContain("ID_5ET_MASTERY_XPHB_FLAIL_SAP");
    expect(free).toContain("ID_5ET_MASTERY_XPHB_GLAIVE_GRAZE");
    expect(free).not.toContain("ID_5ET_MASTERY_XPHB_HALBERD_CLEAVE");
  });

  it("Fighting Initiate asks any one martial weapon, Strike of the Giants the whole group", () => {
    const initiate = t.id("Feat", "Fighting Initiate");
    const strike = reg.ofType("Feat").find((f) => f.name === "Strike of the Giants" && /_BGG_/.test(f.id))!.id;
    const elf = (sub: string) => {
      const race = reg.ofType("Race").find((x) => x.id === "ID_5ET_RACE_PHB_ELF")!.id;
      return t.pick(t.make([["Wizard", 4]], false, { race }), /^Subrace$/, [sub]);
    };
    // A high elf's longsword and longbow are martial weapons; a wizard's own are simple.
    const high = elf("ID_5ET_SUBRACE_PHB_ELF_HIGH");
    expect(t.open(high, feat(4), initiate)).toBe(true);
    expect(t.open(high, feat(4), strike)).toBe(false);
    const human = t.make([["Wizard", 4]], false);
    expect(t.open(human, feat(4), initiate)).toBe(false);
    expect(t.said(t.pick(high, feat(4), [initiate]), /requirement/i)).toEqual([]);
    expect(t.said(t.pick(human, feat(4), [initiate]), /requirement/i).length).toBeGreaterThan(0);
  });

  it("a 2014 feat with a version per spell list is taken once", () => {
    for (const name of ["Magic Initiate", "Spell Sniper", "Ritual Caster"])
      for (const modern of [false, true]) {
        const [bard, cleric] = [feat14(`${name} (Bard)`), feat14(`${name} (Cleric)`)];
        const one = t.pick(t.make([["Wizard", 8]], modern), feat(4), [bard]);
        expect(t.open(one, feat(8), cleric), `${name} ${modern}`).toBe(false);
        const both = t.pick(one, feat(8), [cleric]);
        expect(t.said(both, /^Same feat twice/)).toHaveLength(1);
        expect(resolve(both, reg).ids.has(cleric)).toBe(true);
      }
    const [c24, w24] = ["Cleric", "Wizard"].map((l) => t.id("Feat", `Magic Initiate (${l})`, /_XPHB_/));
    const one = t.pick(t.make([["Fighter", 8]], true), feat(4), [c24]);
    expect(t.open(one, feat(8), w24)).toBe(true);
    expect(t.said(t.pick(one, feat(8), [w24]), /^Same feat twice/)).toEqual([]);
  });

  it("Elemental Adept twice with one damage type is named, in and across the editions", () => {
    for (const modern of [false, true]) {
      const src = modern ? "XPHB" : "PHB";
      const [first, second] = [`ID_5ET_FEAT_${src}_ELEMENTAL_ADEPT`, `ID_5ET_FEAT_${src}_ELEMENTAL_ADEPT_2`];
      const [fire, cold] = ["FIRE", "COLD"].map((d) => `${first}_CHOICE_${d}`);
      let ch = t.pick(t.pick(t.make([["Wizard", 8]], modern), feat(4), [first]), feat(8), [second]);
      const type = /^Elemental Adept: damage type/;
      ch = t.pick(ch, type, [fire], new RegExp(`${first}$`));
      expect(t.open(ch, type, fire, new RegExp(`${second}$`))).toBe(false);
      expect(t.said(t.pick(ch, type, [cold], new RegExp(`${second}$`)), REPEAT)).toEqual([]);
      expect(t.said(t.pick(ch, type, [fire], new RegExp(`${second}$`)), REPEAT).join()).toMatch(/Fire/);
    }
    const [a, b] = ["ID_5ET_FEAT_PHB_ELEMENTAL_ADEPT", "ID_5ET_FEAT_XPHB_ELEMENTAL_ADEPT"];
    let ch = t.pick(t.make([["Wizard", 8]], true), feat(4), [a]);
    ch = { ...ch, selections: { ...ch.selections, [t.slot(ch, feat(8)).key]: [b] } };
    ch = t.pick(ch, /^Elemental Adept: damage type/, [`${a}_CHOICE_FIRE`], new RegExp(`${a}$`));
    expect(t.open(ch, /^Elemental Adept: damage type/, `${b}_CHOICE_FIRE`, new RegExp(`${b}$`))).toBe(false);
  });

  it("the 2024 Resilient closes what the character has, the 2014 one is wasted on it, and a later save changes neither", () => {
    const id = (src: string) => `ID_5ET_FEAT_${src}_RESILIENT`;
    const plus = (a: string) => [`ID_5ET_ASIONE_1_${a}`];
    const save = (a: string) => [`ID_5ET_SAVE_${a}`];
    const f24 = t.pick(t.make([["Fighter", 4]], true), feat(4), [id("XPHB")]);
    expect(t.open(f24, /^Resilient \(\+1\)/, plus("str")[0])).toBe(false);
    expect(t.open(f24, /^Resilient \(\+1\)/, plus("con")[0])).toBe(false);
    expect(t.open(f24, /^Resilient \(\+1\)/, plus("wis")[0])).toBe(true);
    const bad = t.pick(t.pick(f24, /^Resilient \(\+1\)/, plus("str")), /^Resilient saving throw/, save("STRENGTH"));
    expect(t.said(bad, /does not meet its requirements/).length).toBeGreaterThan(0);
    const good = t.pick(t.pick(f24, /^Resilient \(\+1\)/, plus("wis")), /^Resilient saving throw/, save("WISDOM"));
    expect(t.said(good, /requirement|repeats/)).toEqual([]);

    const f14 = t.pick(t.make([["Fighter", 4]], false), feat(4), [id("PHB")]);
    expect(t.open(f14, /^Resilient \(\+1\)/, plus("str")[0])).toBe(true);
    const wasted = t.pick(t.pick(f14, /^Resilient \(\+1\)/, plus("str")), /^Resilient saving throw/, save("STRENGTH"));
    expect(t.said(wasted, REPEAT).join()).toMatch(/Strength.*already from Fighter/);

    // Slippery Mind gives a Rogue the Wisdom save at 15th level, long after the feat was right to take.
    for (const [src, modern] of [
      ["PHB", false],
      ["XPHB", true],
    ] as const) {
      let rogue = t.pick(t.make([["Rogue", 15]], modern), feat(4), [id(src)]);
      rogue = t.pick(t.pick(rogue, /^Resilient \(\+1\)/, plus("wis")), /^Resilient saving throw/, save("WISDOM"));
      expect(t.said(rogue, /requirement|repeats/), src).toEqual([]);
    }
  });

  it("a spell a school writes into the spellbook may be a Signature Spell", () => {
    const sub = (n: string) => reg.ofType("Archetype").find((a) => a.id.startsWith(`ID_5ET_SUBCLASS_PHB_WIZARD_${n}`))!.id;
    for (const [school, spell, modern] of [["NECROMANCY", "ID_5ET_SPELL_PHB_ANIMATE_DEAD", false]] as const) {
      const plain = t.make([["Wizard", 20]], modern);
      expect(t.slot(plain, /^Signature Spells/).options.map((o) => o.id)).not.toContain(spell);
      const arch = resolve(plain, reg).slots.find((s) => s.rule.type === "Archetype")!;
      const ch = { ...plain, selections: { [arch.key]: [sub(school)] } };
      expect(t.open(ch, /^Signature Spells/, spell)).toBe(true);
      const taken = t.pick(ch, /^Signature Spells/, [spell]);
      expect(t.said(taken, /requirement|repeats|offer/)).toEqual([]);
    }
  });

  it("a half-elf of drow or wood elf descent is no elf for the feats of the drow and the wood elf", () => {
    for (const [name, descent] of [
      ["Drow High Magic", "DROW"],
      ["Wood Elf Magic", "WOOD_ELF"],
    ]) {
      const f = t.id("Feat", name, /_XGE_/);
      const half = t.pick(t.make([["Fighter", 4]], false, { race: "ID_5ET_RACE_PHB_HALF_ELF" }), /^Subrace$/, [
        `ID_5ET_SUBRACE_SCAG_HALF_ELF_VARIANT_${descent}_DESCENT`,
      ]);
      expect(t.open(half, feat(4), f), name).toBe(false);
      expect(t.said(t.pick(half, feat(4), [f]), /Feat requirements not met/)).toHaveLength(1);
      const accuracy = t.id("Feat", "Elven Accuracy", /_XGE_/);
      expect(t.open(half, feat(4), accuracy)).toBe(true);
    }
    const drow = t.pick(t.make([["Fighter", 4]], false, { race: "ID_5ET_RACE_PHB_ELF" }), /^Subrace$/, ["ID_5ET_SUBRACE_PHB_ELF_DROW"]);
    expect(t.open(drow, feat(4), t.id("Feat", "Drow High Magic", /_XGE_/))).toBe(true);
  });

  it("a Draconblood or Ravenite Dragonborn is asked for its dragon and gets no resistance", () => {
    for (const sub of ["DRACONBLOOD", "RAVENITE"]) {
      const ch = t.pick(t.make([["Fighter", 1]], false, { race: "ID_5ET_RACE_PHB_DRAGONBORN" }), /^Subrace$/, [
        `ID_5ET_SUBRACE_EGW_DRAGONBORN_${sub}`,
      ]);
      const s = t.slot(ch, /^Draconic Ancestry: dragon/);
      expect(s.options).toHaveLength(10);
      expect(s.blocked.size).toBe(0);
      expect(resolve(ch, reg).slots.filter((x) => /^Draconic Ancestry: dragon/.test(x.rule.name))).toHaveLength(1);
      const red = s.options.find((o) => o.name === "Red (Fire)")!.id;
      const r = resolve(t.pick(ch, /^Draconic Ancestry: dragon/, [red]), reg);
      expect([...r.ids].filter((i) => /DAMAGE_RESISTANCE/.test(i))).toEqual([]);
      const breath = buildSheet(r).features.filter((f) => f.name === "Breath Weapon");
      expect(breath).toHaveLength(1);
      expect(breath[0].text).toMatch(/^Red \(Fire\): 15 ft\. cone \(Dex\. save\), fire damage\./);
    }
  });

  it("a resistance chosen before the Draconblood had none is shown as a pick with no place", () => {
    const plain = t.pick(t.make([["Fighter", 5]], false, { race: "ID_5ET_RACE_PHB_DRAGONBORN" }), /^Damage resistance/, [
      "ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_ACID",
    ]);
    expect(t.said(plain, NO_PLACE)).toEqual([]);
    const blood = t.pick(plain, /^Subrace$/, ["ID_5ET_SUBRACE_EGW_DRAGONBORN_DRACONBLOOD"]);
    expect(t.said(blood, NO_PLACE).join()).toMatch(/1 pick from Dragonborn, which asks no such choice/);
  });

  it("a feat's own increase does not meet the score it asks", () => {
    const low = t.make([["Fighter", 4]], true, {
      abilityBase: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
    });
    const keen = t.id("Feat", "Keen Mind", /_XPHB_/);
    expect(t.open(low, feat(4), keen)).toBe(false);
    expect(t.said(t.pick(low, feat(4), [keen]), /does not meet its requirements/)).toHaveLength(1);
    const smart = { ...low, abilityBase: { ...low.abilityBase, intelligence: 13 } };
    expect(t.said(t.pick(smart, feat(4), [keen]), /requirement/i)).toEqual([]);
  });

  it("a sixth Elemental Adept has no damage type left", () => {
    const id = (n: number) => `ID_5ET_FEAT_XPHB_ELEMENTAL_ADEPT${n > 1 ? `_${n}` : ""}`;
    let ch = t.make(
      [
        ["Wizard", 12],
        ["Fighter", 8],
      ],
      true,
    );
    const free = () => resolve(ch, reg).slots.filter((s) => s.options.some((o) => /ELEMENTAL_ADEPT/.test(o.id)) && s.rule.type === "Feat");
    const types = ["ACID", "COLD", "FIRE", "LIGHTNING", "THUNDER"];
    for (let n = 1; n <= 5; n++) {
      const s = free().find((x) => !x.chosen.length && x.options.some((o) => o.id === id(n) && !x.blocked.has(o.id)))!;
      ch = { ...ch, selections: { ...ch.selections, [s.key]: [id(n)] } };
      ch = t.pick(ch, /^Elemental Adept: damage type/, [`${id(1)}_CHOICE_${types[n - 1]}`], new RegExp(`${id(n)}$`));
    }
    const last = free().find((x) => !x.chosen.length)!;
    const six = last.options.find((o) => /ELEMENTAL_ADEPT/.test(o.id))!;
    expect(last.blocked.has(six.id)).toBe(true);
    expect(last.whyBlocked?.(six.id)).toBe("you have every option of this feat");
  });

  it("Magic Connoisseur gives the list of the Magic Initiate the character has", () => {
    const mi = t.id("Feat", "Magic Initiate (Druid)", /_XPHB_/);
    const conn = t.id("Feat", "Magic Connoisseur");
    const ch = t.pick(t.pick(t.make([["Fighter", 8]], true), feat(4), [mi]), feat(8), [conn]);
    const s = t.slot(ch, /^Magic Connoisseur spells/);
    expect(s.options.filter((o) => !s.blocked.has(o.id)).map((o) => o.name)).toEqual(["Magic Connoisseur: Druid Spells"]);
  });
});
