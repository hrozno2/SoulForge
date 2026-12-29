/**
 * Legality on the full 5e.tools content (audit 2026-12): choices limited at the source and the rules check's word on
 * an existing character that holds an illegal state. SOULFORGE_RULES for the content and the rules reference; what
 * shows on the bundled free rules is in legalityCheck.test.ts and weaponMastery.test.ts.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isModern } from "./edition";
import { buildSheet } from "./sheet";
import { checkCharacter, type RefClass } from "./rulesCheck";
import { autoFill } from "./autofill";
import { loadContentSet } from "../engine/testContent";

const C = process.env.SOULFORGE_RULES;

describe.skipIf(!C)("legality on 5e.tools content", () => {
  const reg = C ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : undefined!;
  const ref: RefClass[] = C ? JSON.parse(readFileSync(join(C, "rules-ref.json"), "utf8")) : [];
  const el = (type: RegExp, name: string, book: string) =>
    reg.all().find((e) => type.test(e.type) && e.name === name && e.source.includes(book))!;
  const cls = (name: string, modern: boolean) => reg.ofType("Class").find((c) => c.name === name && isModern(c) === modern)!;
  const make = (name: string, modern: boolean, level: number, race = "Human", book = modern ? "(2024)" : "(2014)"): Character => ({
    ...newCharacter(),
    race: el(/^Race$/, race, book).id,
    classes: [{ classId: cls(name, modern).id, level }],
    abilityBase: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
  });
  const fill = (ch: Character, want?: RegExp) => autoFill(ch, reg, (_slot, opt) => (want?.test(opt) ? 5 : 0));
  const check = (ch: Character) => {
    const r = resolve(ch, reg);
    return { r, findings: checkCharacter(r, buildSheet(r), ref).map((f) => `${f.rule}: ${f.detail}`) };
  };
  const slot = (ch: Character, name: RegExp, nth = 0) => resolve(ch, reg).slots.filter((s) => name.test(s.rule.name))[nth];
  const pick = (ch: Character, name: RegExp, ids: string[], nth = 0): Character => {
    const s = slot(ch, name, nth);
    return { ...ch, selections: { ...ch.selections, [s.key]: ids }, taken: [...(ch.taken ?? []), s.key] };
  };

  it("a feature an optional feature replaced is not missing (Nature's Veil for Hide in Plain Sight)", () => {
    const ranger = fill(make("Ranger", false, 10), /hunter/i);
    expect(check(ranger).findings.filter((f) => /feature missing/.test(f))).toEqual([]);
    const veil = el(/^Class Feature$/, "Nature's Veil", "Tasha");
    const withVeil = pick(ranger, /Optional class feature: Nature's Veil/, [veil.id]);
    const { r, findings } = check(withVeil);
    expect(r.ids.has(veil.id)).toBe(true);
    expect(r.active.some((a) => a.el.name === "Hide in Plain Sight")).toBe(false);
    expect(findings.filter((f) => /feature missing/.test(f))).toEqual([]);
    // All four of Tasha's replacements at once.
    let all = withVeil;
    for (const n of ["Favored Foe", "Deft Explorer", "Primal Awareness"])
      all = pick(all, new RegExp(`Optional class feature: ${n}`), [el(/^Class Feature$/, n, "Tasha").id]);
    expect(check(fill(all, /hunter/i)).findings.filter((f) => /feature missing/.test(f))).toEqual([]);
  }, 600000);

  describe("feat prerequisites", () => {
    const feat = (name: string, book: string) => el(/^Feat$/, name, book).id;
    const asi = (ch: Character, level: number) => slot(ch, new RegExp(`^Ability Score Improvement or feat \\(level ${level}\\)`));
    const closed = (ch: Character, level: number, id: string) => asi(ch, level).blocked.has(id);
    const unmet = (ch: Character) =>
      check(ch).findings.filter((f) => /^(Feat requirements not met|A choice does not meet|A pick its choice)/.test(f));

    it("a feat that asks one option of another feat is closed without it", () => {
      const wizard = fill(make("Wizard", false, 4));
      const from = (book: string, names: string[]) => names.map((n) => [n, book] as [string, string]);
      const chain: [string, string][] = [
        ...from("Glory of the Giants", [
          "Ember of the Fire Giant",
          "Fury of the Frost Giant",
          "Guile of the Cloud Giant",
          "Keenness of the Stone Giant",
          "Soul of the Storm Giant",
          "Vigor of the Hill Giant",
        ]),
        ...from("Dragon Queen", ["Adept of the Black Robes", "Adept of the Red Robes", "Adept of the White Robes"]),
        ...from("Sigil", ["Agent of Order", "Baleful Scion", "Cohort of Chaos", "Outlands Envoy", "Righteous Heritor"]),
        ...from("Ixalan", ["Vampiric Exultation"]),
      ];
      for (const [n, book] of chain) expect(closed(wizard, 4, feat(n, book)), n).toBe(true);
      // Held from before: kept, and named.
      const ember = pick(wizard, /^Ability Score Improvement or feat \(level 4\)/, [
        feat("Ember of the Fire Giant", "Glory of the Giants"),
      ]);
      expect(check(ember).r.ids.has(feat("Ember of the Fire Giant", "Glory of the Giants"))).toBe(true);
      expect(unmet(ember).join()).toContain("Feat requirements not met: Ember of the Fire Giant");
    }, 600000);

    it("a species named with its place asks that species, not every one from there", () => {
      const need = el(/^Feat$/, "Vampiric Exultation", "Ixalan").requirements ?? "";
      expect(need).toContain("VAMPIRE_IXALAN");
      expect(need).not.toMatch(/GOBLIN|MERFOLK/);
      // "Elf (drow)" is the Drow, not a half-elf of drow descent: XGE names half-elves apart where they qualify.
      expect(el(/^Feat$/, "Drow High Magic", "Xanathar").requirements).toContain("ID_5ET_SUBRACE_PHB_ELF_DROW");
      expect(el(/^Feat$/, "Drow High Magic", "Xanathar").requirements).not.toContain("HALF_ELF");
    });

    it("Strike of the Giants with Fire Strike opens Ember of the Fire Giant and no other giant's feat", () => {
      let ch = make("Fighter", false, 8);
      ch = pick(ch, /^Ability Score Improvement or feat \(level 4\)/, [feat("Strike of the Giants", "Glory of the Giants")]);
      const fire = reg.all().find((e) => e.type === "Training Option" && e.name === "Fire Strike")!;
      ch = pick(ch, /^Strike of the Giants: choose one/, [fire.id]);
      expect(closed(ch, 8, feat("Ember of the Fire Giant", "Glory of the Giants"))).toBe(false);
      expect(closed(ch, 8, feat("Fury of the Frost Giant", "Glory of the Giants"))).toBe(true);
      const both = pick(ch, /^Ability Score Improvement or feat \(level 8\)/, [feat("Ember of the Fire Giant", "Glory of the Giants")]);
      expect(unmet(both)).toEqual([]);
    }, 600000);

    it("Blessed Warrior and Druidic Warrior are the Paladin's and the Ranger's Fighting Style options only", () => {
      const blessed = feat("Blessed Warrior", "(2024)");
      const druidic = feat("Druidic Warrior", "(2024)");
      for (const c of ["Wizard", "Fighter", "Paladin", "Ranger"]) {
        const ch = make(c, true, 4);
        const offered = asi(ch, 4).options.map((o) => o.id);
        expect(offered.includes(blessed), c).toBe(false);
        expect(offered.includes(druidic), c).toBe(false);
      }
      const style = (c: string) => slot(make(c, true, 2), /^Fighting Style \(/);
      expect(style("Paladin").options.some((o) => o.id === blessed)).toBe(true);
      expect(style("Paladin").blocked.has(blessed)).toBe(false);
      expect(style("Paladin").options.some((o) => o.id === druidic)).toBe(false);
      expect(style("Ranger").options.some((o) => o.id === druidic)).toBe(true);
      expect(style("Ranger").blocked.has(druidic)).toBe(false);
      expect(slot(make("Fighter", true, 1), /^Fighting Style \(/).options.some((o) => o.id === blessed || o.id === druidic)).toBe(false);
      // A Paladin who takes it is legal; a Wizard who holds it as a feat keeps it and is told.
      const paladin = pick(fill(make("Paladin", true, 2)), /^Fighting Style \(/, [blessed]);
      expect(unmet(fill(paladin))).toEqual([]);
      const wizard = pick(fill(make("Wizard", true, 4)), /^Ability Score Improvement or feat \(level 4\)/, [blessed]);
      expect(check(wizard).r.ids.has(blessed)).toBe(true);
      expect(unmet(wizard)).toEqual([
        "A pick its choice does not offer: Ability Score Improvement or feat (level 4): Blessed Warrior",
        "Feat requirements not met: Blessed Warrior",
      ]);
    }, 600000);

    it("species the books count as dwarves, elves and gnomes take those feats", () => {
      const MPMM = "Monsters of the Multiverse";
      const open = (race: string, book: string, name: string, featBook = "Xanathar") =>
        expect(closed(make("Fighter", false, 4, race, book), 4, feat(name, featBook)), `${race}: ${name}`).toBe(false);
      open("Duergar", MPMM, "Dwarven Fortitude");
      open("Duergar", MPMM, "Squat Nimbleness");
      for (const elf of ["Eladrin", "Sea Elf", "Shadar-Kai"]) {
        open(elf, MPMM, "Elven Accuracy");
        open(elf, MPMM, "Revenant Blade", "Rising from the Last War");
      }
      open("Deep Gnome", MPMM, "Fade Away");
      open("Deep Gnome", MPMM, "Svirfneblin Magic", "Tome of Foes");
      open("Dwarf", "(2014)", "Dwarven Fortitude");
      // And not the others: a Human, and a Duergar for an elf's feat.
      expect(closed(make("Fighter", false, 4), 4, feat("Dwarven Fortitude", "Xanathar"))).toBe(true);
      expect(closed(make("Fighter", false, 4, "Duergar", MPMM), 4, feat("Elven Accuracy", "Xanathar"))).toBe(true);
      expect(closed(make("Fighter", false, 4, "Deep Gnome", MPMM), 4, feat("Dwarven Fortitude", "Xanathar"))).toBe(true);
    }, 600000);

    it("the Gnome's Deep Gnome subrace takes Svirfneblin Magic; another gnome does not", () => {
      const magic = feat("Svirfneblin Magic", "Tome of Foes");
      const gnome = make("Fighter", false, 4, "Gnome", "(2014)");
      const sub = resolve(gnome, reg).slots.find((s) => s.rule.type === "Sub Race")!;
      for (const name of ["Deep Gnome", "Deep/Svirfneblin Gnome", "Forest Gnome"]) {
        const id = sub.options.find((o) => o.name === name)!.id;
        const ch = { ...gnome, selections: { [sub.key]: [id] } };
        expect(closed(ch, 4, magic), name).toBe(name === "Forest Gnome");
      }
    }, 600000);
  });

  describe("feats with a choice inside", () => {
    const feat = (name: string, book: string) => el(/^Feat$/, name, book).id;
    const lvl = (n: number) => new RegExp(`^Ability Score Improvement or feat \\(level ${n}\\)`);

    for (const modern of [false, true])
      it(`${modern ? 2024 : 2014} Resilient: the saving throw is the one of the ability raised`, () => {
        const base = pick(make("Fighter", modern, 4), lvl(4), [feat("Resilient", modern ? "(2024)" : "(2014)")]);
        const wis = pick(base, /^Resilient \(\+1\)/, [reg.all().find((e) => e.name === "+1 Wisdom" && /ASIONE/.test(e.id))!.id]);
        const save = slot(wis, /^Resilient saving throw/);
        const open = save.options.filter((o) => !save.blocked.has(o.id)).map((o) => o.name);
        expect(open).toEqual(["Saving throw proficiency (Wisdom)"]);
        const cha = save.options.find((o) => /Charisma/.test(o.name))!.id;
        expect(save.whyBlocked?.(cha)).toBe("goes with the ability this feature raises (+1 Wisdom)");
        // A file with the two apart: kept, and reported with the pick to take out.
        const apart = pick(wis, /^Resilient saving throw/, [cha]);
        const { r, findings } = check(apart);
        expect(r.ids.has(cha)).toBe(true);
        expect(findings).toContain("A choice does not meet its requirements: Resilient saving throw: Saving throw proficiency (Charisma)");
        const together = pick(wis, /^Resilient saving throw/, [save.options.find((o) => /Wisdom/.test(o.name))!.id]);
        expect(check(together).findings.filter((f) => /Resilient/.test(f))).toEqual([]);
        // Picked for a character, the two agree.
        const auto = fill(base);
        const raised = slot(auto, /^Resilient \(\+1\)/).chosen[0];
        const saved = slot(auto, /^Resilient saving throw/).chosen[0];
        expect(reg.get(saved)!.name).toContain(reg.get(raised)!.name.replace("+1 ", ""));
      }, 600000);

    it("the 2014 Elemental Adept can be taken again with another damage type", () => {
      const adept = feat("Elemental Adept", "(2014)");
      let ch = pick(fill(make("Wizard", false, 8)), lvl(4), [adept]);
      ch = pick(ch, lvl(8), []);
      // A Fighter casts nothing: the feat is shown, closed, with its reason (not left out of the list).
      const fighter = slot(make("Fighter", false, 4), lvl(4));
      expect(fighter.options.filter((o) => o.name === "Elemental Adept").map((o) => o.id)).toEqual([adept]);
      expect(fighter.blocked.has(adept)).toBe(true);
      const fire = reg.get("ID_5ET_FEAT_PHB_ELEMENTAL_ADEPT_CHOICE_FIRE")!;
      ch = pick(ch, /^Elemental Adept: damage type/, [fire.id]);
      const eight = slot(ch, lvl(8));
      const again = eight.options.filter((o) => o.name === "Elemental Adept" && o.source.includes("(2014)"));
      expect(again).toHaveLength(1);
      expect(again[0].id).not.toBe(adept);
      expect(eight.blocked.has(again[0].id)).toBe(false);
      ch = pick(ch, lvl(8), [again[0].id]);
      const types = resolve(ch, reg).slots.filter((s) => /^Elemental Adept: damage type/.test(s.rule.name));
      expect(types).toHaveLength(2);
      expect(types[1].blocked.has(fire.id)).toBe(true);
      const cold = types[1].options.find((o) => o.name === "Cold")!.id;
      ch = { ...ch, selections: { ...ch.selections, [types[1].key]: [cold] } };
      expect(check(fill(ch)).findings.filter((f) => /feat|Elemental/i.test(f))).toEqual([]);
    }, 600000);

    it("Tough in two choices is reported; hit points count it once", () => {
      const tough = feat("Tough", "(2014)");
      let ch = fill(make("Fighter", false, 8));
      ch = pick(pick(ch, lvl(4), [tough]), lvl(6), [tough]);
      expect(check(ch).findings.filter((f) => /^Same feat twice/.test(f))).toEqual([
        "Same feat twice: Tough: chosen in Ability Score Improvement or feat (level 4) and Ability Score Improvement or feat (level 6); it counts once",
      ]);
    }, 600000);

    it("Tasha's customized increases of a species and its subrace go to different scores", () => {
      const OPTION = "ID_5ET_OPTION_TCE_CUSTOMIZED_ABILITY_SCORE_INCREASES";
      let ch: Character = { ...make("Fighter", false, 1, "Dwarf", "(2014)"), options: [OPTION] };
      const sub = resolve(ch, reg).slots.find((s) => s.rule.type === "Sub Race")!;
      ch = { ...ch, selections: { [sub.key]: [sub.options.find((o) => o.name === "Mountain Dwarf")!.id] } };
      const plus = (n: number, ability: string) => reg.all().find((e) => e.name === `+${n} ${ability}` && /ASIONE/.test(e.id))!.id;
      const own = resolve(ch, reg).slots.filter((s) => /customized increase/.test(s.rule.name));
      expect(own.map((s) => s.rule.name)).toEqual(["Dwarf: customized increase (+2)", "Mountain: customized increase (+2)"]);
      const one = { ...ch, selections: { ...ch.selections, [own[0].key]: [plus(2, "Strength")] } };
      const other = resolve(one, reg).slots.find((s) => s.key === own[1].key)!;
      expect(other.blocked.has(plus(2, "Strength"))).toBe(true);
      expect(other.blocked.has(plus(2, "Constitution"))).toBe(false);
      const both = { ...one, selections: { ...one.selections, [own[1].key]: [plus(2, "Strength")] } };
      expect(check(both).findings.filter((f) => /^Increases of one choice/.test(f))).toEqual([
        "Increases of one choice on the same ability: Dwarf: customized increase (+2) and Mountain Dwarf: customized increase (+2): +2 Strength and +2 Strength; each increase goes to a different score",
      ]);
      const apart = { ...one, selections: { ...one.selections, [own[1].key]: [plus(2, "Constitution")] } };
      expect(check(apart).findings.filter((f) => /^Increases of one choice/.test(f))).toEqual([]);
      // A Variant Human's two +1s likewise.
      const human = make("Fighter", false, 1);
      const kind = resolve(human, reg).slots.find((x) => x.rule.type === "Sub Race")!;
      const vh = { ...human, selections: { [kind.key]: [kind.options.find((o) => o.name === "Variant Human")!.id] } };
      const ones = resolve(vh, reg).slots.find((x) => x.rule.type === "Ability Score Improvement" && x.rule.number === 2)!;
      const twice = { ...vh, selections: { ...vh.selections, [ones.key]: [plus(1, "Strength"), plus(1, "Strength")] } };
      expect(check(twice).findings.filter((f) => /^Increases of one choice/.test(f))).toHaveLength(1);
    }, 600000);
  });

  it("no 2024 Wizard's Savant adds a cantrip to the spellbook", () => {
    for (const school of ["Abjurer", "Diviner", "Evoker", "Illusionist"]) {
      const ch = autoFill(make("Wizard", true, 3), reg, (_slot, opt) => (opt === school ? 5 : 0));
      const savant = resolve(ch, reg).slots.filter((s) => s.rule.type === "Spell" && s.rule.name === `${school} spell`);
      expect(savant.length, school).toBe(2);
      for (const s of savant) {
        expect(s.options.length, school).toBeGreaterThan(4);
        expect(
          s.options.filter((o) => o.setters.level?.value === "0").map((o) => o.name),
          school,
        ).toEqual([]);
      }
    }
  }, 600000);

  it("a weapon mastery needs training with the weapon: no Antimatter Rifle for a 2024 Fighter without firearms", () => {
    const fighter = fill(make("Fighter", true, 1));
    const mastery = slot(fighter, /^Weapon Mastery \(Fighter 1\)/);
    const rifle = mastery.options.find((o) => /^Antimatter Rifle/.test(o.name))!;
    expect(mastery.blocked.has(rifle.id)).toBe(true);
    for (const name of ["Longsword", "Longbow", "Musket", "Pistol"])
      expect(mastery.blocked.has(mastery.options.find((o) => o.name.startsWith(`${name} (`))!.id), name).toBe(false);
    const held = pick(fighter, /^Weapon Mastery \(Fighter 1\)/, [rifle.id, ...mastery.chosen.slice(1)]);
    expect(check(held).r.ids.has(rifle.id)).toBe(true);
    expect(check(held).findings.filter((f) => /Antimatter/.test(f))).toEqual([
      `A choice does not meet its requirements: Weapon Mastery (Fighter 1): ${rifle.name}`,
    ]);
  }, 600000);

  describe("weapon choices offer the weapons their text allows", () => {
    const weapon = (name: string) => reg.ofType("Proficiency").find((e) => e.name === `Weapon Proficiency (${name})`)!;
    const names = (ids: string[]) => ids.map((id) => reg.get(id)!.name.replace(/^Weapon Proficiency \((.*)\)$/, "$1"));
    let made: Character | undefined;
    const monk = () => (made ??= fill(make("Monk", false, 6), /kensei/i));
    const slots = () => resolve(monk(), reg).slots.filter((s) => s.rule.name === "Kensei weapon");

    it("a Kensei is offered every simple and martial weapon without heavy or special, and the longbow", () => {
      const offered = names(slots()[0].options.map((o) => o.id));
      const legal = [
        ...["Battleaxe", "Club", "Dagger", "Flail", "Greatclub", "Handaxe", "Javelin", "Light Hammer", "Longsword", "Mace", "Morningstar"],
        ...["Quarterstaff", "Rapier", "Scimitar", "Shortsword", "Sickle", "Spear", "Trident", "War Pick", "Warhammer", "Whip"],
        ...["Blowgun", "Dart", "Hand Crossbow", "Light Crossbow", "Shortbow", "Sling", "Longbow"],
        // The weapons of the later 2014 books (Tomb of Annihilation, Out of the Abyss).
        ...["Yklwa", "Hooked Shortspear", "Light Repeating Crossbow"],
      ];
      expect([...offered].sort()).toEqual([...legal].sort());
    });
    it("the first two are one melee and one ranged weapon, and the picks made for a character follow that", () => {
      const [first, later] = slots();
      expect(first.rule.number).toBe(2);
      const kinds = first.chosen.map((id) => (reg.get(id)!.supports.includes("5et kensei melee") ? "melee" : "ranged")).sort();
      expect(kinds).toEqual(["melee", "ranged"]);
      // With a melee weapon picked, the other melee weapons are closed and the ranged ones open.
      const one = pick(monk(), /^Kensei weapon$/, [weapon("Longsword").id]);
      const s = slot(one, /^Kensei weapon$/);
      expect(s.blocked.has(weapon("Whip").id)).toBe(true);
      expect(s.whyBlocked?.(weapon("Whip").id)).toBe("this choice already has its melee weapon");
      expect(s.blocked.has(weapon("Longbow").id)).toBe(false);
      expect(later.rule.number).toBe(1);
      expect(check(monk()).findings.filter((f) => /Kensei/.test(f))).toEqual([]);
    });
    it("a Kensei saved with a greatsword and a net, or two melee weapons, keeps them and is told", () => {
      const heavy = pick(monk(), /^Kensei weapon$/, [weapon("Greatsword").id, weapon("Net").id]);
      const { r, findings } = check(heavy);
      expect(r.ids.has(weapon("Greatsword").id)).toBe(true);
      expect(findings.filter((f) => /Kensei/.test(f))).toEqual([
        "A pick its choice does not offer: Kensei weapon: Weapon Proficiency (Greatsword)",
        "A pick its choice does not offer: Kensei weapon: Weapon Proficiency (Net)",
      ]);
      const melee = pick(monk(), /^Kensei weapon$/, [weapon("Longsword").id, weapon("Whip").id]);
      expect(check(melee).findings.filter((f) => /Kensei/.test(f))).toEqual([
        "A choice needs one of each kind: Kensei weapon: Weapon Proficiency (Longsword) and Weapon Proficiency (Whip) are both a melee weapon; one each of melee weapon and ranged weapon",
      ]);
    });
    it("a Hobgoblin's two martial weapons, a Weapon Master's four and a Bladesinger's one-handed melee weapon", () => {
      const options = (owner: RegExp, name: RegExp) => {
        const e = reg
          .all()
          .find((x) => owner.test(`${x.type}:${x.name}:${x.source}`) && x.rules.some((r) => r.kind === "select" && name.test(r.name)))!;
        const rule = e.rules.find((r) => r.kind === "select" && name.test(r.name))!;
        return names(reg.find("Proficiency", (rule as { supports: string }).supports).map((o) => o.id));
      };
      const hob = options(/^Race:Hobgoblin:Volo/, /weapon/i);
      expect(hob).toContain("Whip");
      expect(hob).toContain("Greatsword");
      expect(hob).not.toContain("Dagger");
      // 23 of the Player's Handbook, and the Double-Bladed Scimitar, the Hooked Shortspear and the Hoopak.
      expect(hob).toHaveLength(26);
      const master = options(/^Feat:Weapon Master:.*2014/, / weapon$/i);
      expect(master).toHaveLength(42);
      expect(master).not.toContain("Improvised");
      const blade = options(/Training in War and Song/, /weapon/i);
      expect(blade).toContain("Rapier");
      expect(blade).toContain("Whip");
      for (const w of ["Greatsword", "Longbow", "Shortbow", "Greatclub", "Dart"]) expect(blade, w).not.toContain(w);
    });
  });
});
