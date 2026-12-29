/**
 * Faults noticed during the audit and fixed on 2026-12-25, each with the class it stands for. On the free rules where
 * they have the case; the rest on 5e.tools content, where the test cache has it.
 */
import { homedir } from "node:os";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { autoFill } from "../aurora/autofill";
import { cardFacts, shownCardFacts } from "../aurora/cardFacts";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { creatureSpeed } from "../aurora/fivetools";
import { ARegistry } from "../aurora/registry";
import { exportFoundry } from "../aurora/exportForeign";
import { hpAtTable, longRest, withExhaustion } from "../aurora/rest";
import { checkCharacter } from "../aurora/rulesCheck";
import { buildSheet, cantripDamageBonus } from "../aurora/sheet";
import { spellRolls } from "../ui/RollChips";
import { applyArmorBonus, speedFromText, stateOnly } from "../aurora/textMechanics";
import type { AElement } from "../aurora/types";
import { byEdition } from "./editionPolicy";
import { loadContentSet } from "./testContent";

const srd = loadContentSet("", "srd");
const find = (reg: ARegistry, type: string, name: string, source: RegExp) => {
  const e = reg.ofType(type).find((x) => x.name === name && source.test(x.source));
  if (!e) throw new Error(`${type} ${name} ${source} is not in the content`);
  return e;
};
const of = (reg: ARegistry, cls: string, source: RegExp, level: number): Character => ({
  ...newCharacter(),
  classes: [{ classId: find(reg, "Class", cls, source).id, level }],
});

describe("on the free rules", () => {
  it("auto-fill never holds one feat twice under one id", () => {
    for (const level of [4, 8, 12, 20]) {
      const ch = autoFill(of(srd, "Fighter", /2024/, level), srd, (_, name) => (name === "Skilled" ? 50 : 0));
      const feats = resolve(ch, srd)
        .slots.filter((s) => s.rule.type === "Feat")
        .flatMap((s) => s.chosen);
      expect(new Set(feats).size, `level ${level}`).toBe(feats.length);
    }
  });
  it("auto-fill keeps the plain score improvement, which is of no edition, before a dated feat", () => {
    for (const year of [/2014/, /2024/]) {
      const r = resolve(autoFill(of(srd, "Fighter", year, 4), srd), srd);
      const level4 = r.slots.find((s) => s.rule.type === "Feat" && s.options.some((o) => o.name === "Ability Score Improvement"))!;
      expect(
        level4.chosen.map((id) => srd.get(id)!.name),
        String(year),
      ).toEqual(["Ability Score Improvement"]);
    }
  });
  it("a 2014 spell a choice names by its id stays, though a 2024 version exists", () => {
    const old = find(srd, "Spell", "Fog Cloud", /2014|5\.1/);
    expect(byEdition([old], "2024", [], srd).options).toEqual([]);
    expect(byEdition([old], "2024", [], srd, new Set([old.id])).options).toEqual([old]);
  });
  it("an invocation asks Warlock levels, not levels", () => {
    expect(find(srd, "Optional Feature", "Lifedrinker", /2024/).requirements).toContain("[level:warlock:9]");
    expect(find(srd, "Optional Feature", "Ascendant Step", /2014/).requirements).toBe("[level:warlock:9]");
  });
  /** The character with the options of these names taken wherever a choice offers them, one after another. */
  const taking = (reg: ARegistry, start: Character, names: string[]): Character =>
    names.reduce((ch, name) => {
      const s = resolve(ch, reg).slots.find(
        (x) =>
          x.chosen.length < x.rule.number && x.options.some((o) => o.name === name && !x.blocked.has(o.id) && !x.chosen.includes(o.id)),
      );
      if (!s) throw new Error(`${name} is not offered`);
      return { ...ch, selections: { ...ch.selections, [s.key]: [...s.chosen, s.options.find((o) => o.name === name)!.id] } };
    }, start);
  const bonus = (ch: Character, cantrip: string, casting: string, year: RegExp) =>
    cantripDamageBonus(resolve(ch, srd), find(srd, "Spell", cantrip, year).id, casting);
  it("Agonizing Blast adds Charisma to its cantrip's damage, and to no other", () => {
    const strong = (year: RegExp, level: number) => {
      const ch = of(srd, "Warlock", year, level);
      return { ...ch, abilityMethod: "manual" as const, abilityBase: { ...ch.abilityBase, charisma: 16 } };
    };
    const old = taking(srd, strong(/2014/, 2), ["Eldritch Blast", "Poison Spray", "Agonizing Blast"]);
    expect(bonus(old, "Eldritch Blast", "Warlock", /2014/)).toBe(3);
    expect(bonus(old, "Poison Spray", "Warlock", /2014/)).toBe(0);
    // The 2024 one: the cantrip chosen, here not Eldritch Blast.
    let now = taking(srd, strong(/2024/, 2), ["Eldritch Blast", "Poison Spray", "Agonizing Blast"]);
    expect(bonus(now, "Poison Spray", "Warlock", /2024/), "nothing chosen yet").toBe(0);
    const s = resolve(now, srd).slots.find((x) => x.rule.name === "Agonizing Blast: cantrip")!;
    now = { ...now, selections: { ...now.selections, [s.key]: [s.options.find((o) => o.name === "Poison Spray")!.id] } };
    expect(bonus(now, "Poison Spray", "Warlock", /2024/)).toBe(3);
    expect(bonus(now, "Eldritch Blast", "Warlock", /2024/)).toBe(0);
  });
  it("Potent Spellcasting adds Wisdom to the class's cantrips, Divine Strike does not", () => {
    const start = of(srd, "Cleric", /2024/, 7);
    const cleric = { ...start, abilityMethod: "manual" as const, abilityBase: { ...start.abilityBase, wisdom: 16 } };
    const potent = taking(srd, cleric, ["Potent Spellcasting"]);
    expect(bonus(potent, "Sacred Flame", "Cleric", /2024/)).toBe(3);
    expect(bonus(potent, "Sacred Flame", "Magic Initiate", /2024/)).toBe(0);
    expect(bonus(taking(srd, cleric, ["Divine Strike"]), "Sacred Flame", "Cleric", /2024/)).toBe(0);
  });
  it("the bonus is on the damage roll, after the cantrip's own dice", () => {
    const el = find(srd, "Spell", "Sacred Flame", /2024/);
    const ctx = { proficiency: 3, mods: {}, spellDc: 14 };
    const rolls = spellRolls(el.name, el.description, ctx, 6, { level: 0, castLevel: 0, characterLevel: 5, damageBonus: 3 });
    expect(rolls.map((x) => x.expr)).toEqual(["2d8+3"]);
  });
  it("2024 Agonizing Blast asks for its cantrip and may be taken again for another", () => {
    let ch = of(srd, "Warlock", /2024/, 5);
    const slot = (c: Character, name: RegExp) => resolve(c, srd).slots.filter((s) => name.test(s.rule.name));
    const pick = (c: Character, key: string, ids: string[]): Character => ({ ...c, selections: { ...c.selections, [key]: ids } });
    const cantrips = resolve(ch, srd).slots.find((s) => s.rule.type === "Spell" && /cantrip/i.test(s.rule.name))!;
    const spell = (n: string) => cantrips.options.find((o) => o.name === n)!.id;
    ch = pick(ch, cantrips.key, [spell("Eldritch Blast"), spell("Poison Spray")]);
    const take = () => {
      const s = slot(ch, /invocation/i).find(
        (x) =>
          x.chosen.length < x.rule.number &&
          x.options.some((o) => o.name === "Agonizing Blast" && !x.blocked.has(o.id) && !x.chosen.includes(o.id)),
      );
      expect(s, "Agonizing Blast is offered").toBeTruthy();
      const o = s!.options.find((x) => x.name === "Agonizing Blast" && !s!.blocked.has(x.id) && !s!.chosen.includes(x.id))!;
      ch = pick(ch, s!.key, [...s!.chosen, o.id]);
    };
    take();
    const which = slot(ch, /Agonizing Blast: cantrip/)[0];
    const open = which.options.filter((o) => !which.blocked.has(o.id)).map((o) => o.name);
    expect(open.sort()).toEqual(["Eldritch Blast", "Poison Spray"]);
    ch = pick(ch, which.key, [which.options.find((o) => o.name === "Eldritch Blast")!.id]);
    take();
    const second = slot(ch, /Agonizing Blast: cantrip/).find((s) => !s.chosen.length)!;
    expect(second.options.filter((o) => !second.blocked.has(o.id)).map((o) => o.name)).toEqual(["Poison Spray"]);
  });
  it("a 2014 spell is no option of a 2024 choice where the content has its 2024 version", () => {
    const both = new Set(
      srd
        .ofType("Spell")
        .filter((e) => /2024/.test(e.source))
        .map((e) => e.name),
    );
    for (const cls of srd.ofType("Class").filter((c) => /2024/.test(c.source)))
      for (const s of resolve({ ...newCharacter(), classes: [{ classId: cls.id, level: 20 }] }, srd).slots)
        if (s.rule.type === "Spell")
          expect(
            s.options.filter((o) => /2014/.test(o.source) && both.has(o.name)).map((o) => o.name),
            `${cls.name}: ${s.rule.name}`,
          ).toEqual([]);
  });
  it("has the creatures its spells and pacts name", () => {
    for (const [year, names] of [
      ["2014", ["Imp", "Quasit", "Pseudodragon", "Sprite", "Skeleton", "Zombie", "Griffon", "Pegasus"]],
      ["2024", ["Imp", "Quasit", "Pseudodragon", "Sprite", "Skeleton", "Zombie", "Sphinx of Wonder"]],
    ] as const)
      for (const n of names) expect(find(srd, "Companion", n, new RegExp(year)).setters.type?.value, `${n} ${year}`).toBeTruthy();
  });
  it("a staff is a quarterstaff: its mastery, not one of its own", () => {
    const ch = of(srd, "Fighter", /2024/, 1);
    const slot = resolve(ch, srd).slots.find((s) => /Weapon Mastery/.test(s.rule.name))!;
    const names = slot.options.map((o) => o.name);
    expect(names).toContain("Quarterstaff (Topple)");
    expect(names.filter((n) => /^(Wooden )?Staff /.test(n))).toEqual([]);
    const staff = find(srd, "Weapon", "Staff", /2024/);
    const held: Character = {
      ...ch,
      selections: { [slot.key]: [slot.options.find((o) => o.name === "Quarterstaff (Topple)")!.id] },
      inventory: [{ uid: "w", id: staff.id, qty: 1, equipped: true } as never],
    };
    expect(buildSheet(resolve(held, srd)).attacks.find((a) => a.id === "w")!.properties).toContain("mastery: topple");
  });
  it("a magic weapon is mastered and trained as the weapon it is", () => {
    const ch = of(srd, "Fighter", /2024/, 1);
    const slot = resolve(ch, srd).slots.find((s) => /Weapon Mastery/.test(s.rule.name))!;
    const sword = srd.ofType("Weapon").find((w) => /2024/.test(w.source) && /^Flame Tongue Longsword$|^\+1 Longsword$/.test(w.name))!;
    const held: Character = {
      ...ch,
      selections: { [slot.key]: [slot.options.find((o) => o.name === "Longsword (Sap)")!.id] },
      inventory: [{ uid: "w", id: sword.id, qty: 1, equipped: true } as never],
    };
    expect(buildSheet(resolve(held, srd)).attacks.find((a) => a.id === "w")!.properties).toContain("mastery: sap");
    // A 2014 Rogue trains rapiers by name.
    const rapier = srd.ofType("Weapon").find((w) => /2014/.test(w.source) && /^(Flame Tongue|Vicious) Rapier$/.test(w.name))!;
    const rogue: Character = { ...of(srd, "Rogue", /2014/, 1), inventory: [{ uid: "w", id: rapier.id, qty: 1, equipped: true } as never] };
    expect(buildSheet(resolve(rogue, srd)).attacks.find((a) => a.id === "w")!.notes).not.toMatch(/not proficient/);
  });
  it("a magic shortsword is a monk weapon, and the rules check agrees", () => {
    const sword = srd
      .ofType("Weapon")
      .find((w) => /2014/.test(w.source) && w.setters["weapon kind"]?.value.toLowerCase() === "shortsword")!;
    const monk: Character = {
      ...autoFill(of(srd, "Monk", /2014/, 5), srd),
      inventory: [{ uid: "w", id: sword.id, qty: 1, equipped: true, attuned: true } as never],
    };
    const r = resolve(monk, srd);
    const sheet = buildSheet(r);
    expect(sheet.attacks.find((a) => a.id === "w")!.damage, sword.name).toMatch(/^1d6/);
    expect(checkCharacter(r, sheet, []).filter((f) => /attack|damage/i.test(f.rule))).toEqual([]);
  });
  it("condition immunities are on the sheet and in the Foundry file", () => {
    const r = resolve(of(srd, "Paladin", /2014/, 3), srd);
    expect(buildSheet(r).defenses.conditions).toEqual(["diseased"]);
    const actor = JSON.parse(JSON.stringify(exportFoundry(r))) as { system: { traits: { ci: { value: string[] } } } };
    expect(actor.system.traits.ci.value).toEqual(["diseased"]);
  });
  it("a bonus to speed reaches every speed the character has, one to walking speed only that", () => {
    const names = (text: string) => speedFromText(text).flatMap((r) => (r.kind === "stat" ? [r.name] : []));
    expect(names("Your speed increases by 10 feet.")).toContain("innate speed:fly:misc");
    expect(names("Your walking speed increases by 10 feet.")).toEqual(["innate speed:misc"]);
    expect(
      names(
        "Your walking speed increases by 10 feet. If you have a climbing or swimming speed, this increase applies to that speed as well.",
      ).sort(),
    ).toEqual(["innate speed:climb:misc", "innate speed:misc", "innate speed:swim:misc"]);
    // The cloak's 60 feet stand while it is worn (the Wings of Flying used here before last an hour at a time).
    const cloak = srd.ofType("Magic Item").find((x) => x.name === "Cloak of the Manta Ray" && /2014/.test(x.source))!;
    const ch: Character = {
      ...of(srd, "Barbarian", /2014/, 5),
      inventory: [{ uid: "w", id: cloak.id, qty: 1, equipped: true, attuned: true } as never],
    };
    expect(resolve(ch, srd).stats.get("speed:swim")).toBe(70);
  });
  it("a card keeps what was saved when a book it needs is gone", () => {
    const ch = autoFill(of(srd, "Rogue", /2024/, 4), srd);
    const card = cardFacts(ch, srd)!;
    const sub = resolve(ch, srd).active.find((a) => a.el.type === "Archetype")!.el;
    const less = new ARegistry();
    less.addElements(srd.all().filter((e) => e.id !== sub.id));
    less.build();
    const kept = { ...card, hp: 99 };
    expect(shownCardFacts(ch, less, undefined, kept)!.hp).toBe(99);
    // Built on the free rules and still there: worked out, not the old copy.
    expect(shownCardFacts(ch, srd, undefined, kept)!.hp).toBe(card.hp);
    // Saved with the books themselves, and only the free rules are loaded now.
    expect(shownCardFacts(ch, srd, undefined, { ...kept, whole: true })!.hp).toBe(99);
  });
});

describe("2014 exhaustion level 4 halves the hit point maximum", () => {
  const play = { ...newCharacter().play };
  it("in play, not in what the character is built to", () => {
    expect(hpAtTable({ ...play, exhaustion: 3 }, 45, "2014")).toEqual({ hp: 45, max: 45 });
    expect(hpAtTable({ ...play, exhaustion: 4 }, 45, "2014")).toEqual({ hp: 22, max: 22 });
    expect(hpAtTable({ ...play, exhaustion: 4 }, 45, "2024")).toEqual({ hp: 45, max: 45 });
  });
  it("hit points above it are lost and do not return with the maximum", () => {
    const four = withExhaustion({ ...play, hp: 40 }, 4, 45, "2014");
    expect(four.hp).toBe(22);
    expect(withExhaustion(four, 3, 45, "2014").hp).toBe(22);
    expect(withExhaustion({ ...play, hp: 10 }, 4, 45, "2014").hp).toBe(10);
  });
  it("a long rest at level 5 leaves level 4 and half the hit points", () => {
    const ch = { ...newCharacter(), play: { ...play, exhaustion: 5, hp: 3 } };
    const sheet = { hp: 45, hitDice: [{ die: 8, count: 6 }], features: [] } as never;
    expect(longRest(ch, sheet, "2014").play).toMatchObject({ exhaustion: 4, hp: 22 });
    expect(longRest({ ...ch, play: { ...ch.play, exhaustion: 4 } }, sheet, "2014").play).toMatchObject({ exhaustion: 3, hp: 45 });
  });
});

describe("what holds only at times is not standing", () => {
  it("a list of benefits while something is active", () => {
    expect(stateOnly("A spectral form rises, granting you the following benefits while you are using it.")).toBe(true);
    expect(stateOnly("Your Wrath of the Sea confers two more benefits while active, as detailed below.")).toBe(true);
    expect(stateOnly("You gain the following benefits.")).toBe(false);
  });
  it("one form of several, and one benefit chosen at each rest", () => {
    expect(speedFromText("While the Dragon is active, you have a flying speed of 20 feet and can hover.")).toEqual([]);
    expect(
      speedFromText(
        "When you finish a short or long rest, choose one of the following benefits, which lasts until you finish your next short or long rest: You gain a climbing speed equal to your walking speed.",
      ),
    ).toEqual([]);
    expect(speedFromText("You gain a climbing speed equal to your walking speed.")).toHaveLength(1);
  });
  it("an armor class bonus outside heavy armor", () => {
    const el = {
      id: "ID_5ET_X",
      name: "Carapace",
      type: "Training Option",
      source: "GGR",
      origin: "5etools",
      supports: [],
      setters: {},
      rules: [],
      description: "<p>You gain a +1 bonus to AC when you're not wearing heavy armor.</p>",
    } as unknown as AElement;
    applyArmorBonus([el]);
    expect(el.rules).toMatchObject([{ name: "ac:misc", value: "1", equipped: "![armor:heavy]" }]);
  });
});

const cache = process.env.SOULFORGE_RULES ?? join(homedir(), ".soulforge-test");
const has5e = !!process.env.SOULFORGE_RULES && existsSync(join(cache, "5etools-data"));
describe.skipIf(!has5e)("on 5e.tools content", () => {
  // A skipped describe still runs its body: without the data (GitHub) there is nothing to load.
  const reg = has5e ? loadContentSet(cache, "5etools") : srd;
  it("2024 Aspect of the Wilds gives the option taken", () => {
    let ch = of(reg, "Barbarian", /2024/, 6);
    const take = (type: string, name: string) => {
      const s = resolve(ch, reg).slots.find((x) => x.rule.type === type && x.options.some((o) => o.name === name))!;
      ch = { ...ch, selections: { ...ch.selections, [s.key]: [s.options.find((o) => o.name === name)!.id] } };
    };
    take("Archetype", "Path of the Wild Heart");
    const speeds = () => {
      const st = resolve(ch, reg).stats;
      return ["climb", "swim"].map((k) => st.get(`innate speed:${k}`) > 0);
    };
    expect(speeds()).toEqual([false, false]);
    take("Training Option", "Panther");
    expect(speeds()).toEqual([true, false]);
  });
  it("Revenant Blade: armor class and Finesse with the double-bladed scimitar only", () => {
    const feat = find(reg, "Feat", "Revenant Blade", /Last War/);
    expect(feat.rules).toContainEqual(expect.objectContaining({ name: "ac:misc", equipped: "[primary:double-bladed scimitar]" }));
    const blade = find(reg, "Weapon", "Double-Bladed Scimitar", /Last War/);
    let ch = of(reg, "Fighter", /2014/, 4);
    const elf = reg.ofType("Race").find((x) => x.name === "Elf" && /Player/.test(x.source) && !/2024/.test(x.source))!;
    ch = autoFill({ ...ch, race: elf.id }, reg, (_, name) => (name === "Revenant Blade" ? 200 : name === "Feat" ? 150 : 0));
    ch = { ...ch, inventory: [{ uid: "w", id: blade.id, qty: 1, equipped: true } as never] };
    const r = resolve(ch, reg);
    expect(r.ids.has(feat.id), "the feat is held").toBe(true);
    const sheet = buildSheet(r);
    expect(sheet.attacks.find((a) => a.id === "w")!.properties).toContain("finesse");
    expect(checkCharacter(r, sheet, []).filter((f) => /attack|damage|armor class/i.test(f.rule))).toEqual([]);
  });
  it("Moonlight Step is used at least once", () => {
    const e = reg.all().find((x) => x.name === "Moonlight Step" && x.type === "Archetype Feature")!;
    expect(e.rules.find((r) => r.kind === "stat" && /:uses$/.test(r.name))).toMatchObject({ value: "(max(1,{wisdom:modifier}))" });
  });
  it("points and treats a feat gives are counted by their number", () => {
    const uses = (name: string, source: RegExp) =>
      find(reg, "Feat", name, source).rules.find((r) => r.kind === "stat" && /:uses$/.test(r.name));
    expect(uses("Metamagic Adept", /Tasha/)).toMatchObject({ value: "2" });
    expect(uses("Chef", /2024/)).toMatchObject({ value: "{proficiency}" });
  });
  it("a creature's speeds read as the books print them", () => {
    expect(creatureSpeed({ walk: 20, choose: { from: ["climb", "fly"], amount: 20, note: "(DM's choice)" } })).toBe(
      "20 ft., climb or fly 20 ft. (DM's choice)",
    );
    expect(creatureSpeed({ walk: 30, alternate: { walk: [{ number: 40, condition: "(wolf form only)" }] } })).toBe(
      "30 ft., 40 ft. (wolf form only)",
    );
    expect(creatureSpeed({ walk: 5, fly: { number: 40, condition: "(hover)" }, canHover: true })).toBe("5 ft., fly 40 ft.");
    expect(srd.all().find((x) => x.type === "Companion" && x.name === "Imp" && /2024|5\.2/.test(x.source))!.setters.senses.value).toBe(
      "Darkvision 120 ft. (unimpeded by magical Darkness), passive Perception 11",
    );
  });
  it("Spell Subterfuge is used as often as the modifier of the ability it raised", () => {
    const start = of(reg, "Wizard", /2024/, 4);
    const base = { ...start.abilityBase, intelligence: 17, wisdom: 12, charisma: 15 };
    const feat = find(reg, "Feat", "Spell Subterfuge", /./);
    const ch: Character = { ...start, abilityMethod: "manual", abilityBase: base, extras: [feat.id] };
    const s = resolve(ch, reg).slots.find((x) => x.owner.id === feat.id && x.rule.type === "Ability Score Improvement")!;
    const uses = (ability: RegExp) => {
      const id = s.options.find((o) => o.rules.some((r) => r.kind === "stat" && ability.test(r.name)))!.id;
      return resolve({ ...ch, selections: { [s.key]: [id] } }, reg).stats.get("spell subterfuge:uses");
    };
    expect(uses(/^intelligence$/i)).toBe(4);
    expect(uses(/^charisma$/i)).toBe(3);
    expect(uses(/^wisdom$/i)).toBe(1);
  });
  it("a language names its speakers without the data's links", () => {
    const speakers = reg.ofType("Language").map((l) => l.setters.speakers?.value ?? "");
    expect(speakers.filter((t) => t.includes("{@"))).toEqual([]);
    expect(speakers).toContain("mind flayers, beholders");
  });
  it("a speed equal to the walking speed is the whole of it, counted once", () => {
    const winged = reg
      .ofType("Race")
      .filter((x) => x.rules.some((r) => r.kind === "stat" && r.name === "innate speed:fly" && r.value === "speed"));
    expect(winged.map((x) => x.name)).toContain("Owlin");
    for (const race of winged) {
      const st = resolve({ ...of(reg, "Barbarian", /2014/, 5), race: race.id }, reg).stats;
      expect(st.get("speed:fly"), race.name).toBe(st.get("speed"));
    }
  });
  it("an Armorer of level 9 holds more items at once than the class table says", () => {
    const shown = (source: RegExp, held: RegExp, level: number) => {
      const start = of(reg, "Artificer", source, level);
      const slot = resolve(start, reg).slots.find((s) => s.options.some((o) => o.name === "Armorer"))!;
      const armorer = slot.options.find((o) => o.name === "Armorer")!;
      const r = resolve({ ...start, selections: { [slot.key]: [armorer.id] } }, reg);
      const sheet = buildSheet(r);
      const ref = JSON.parse(readFileSync(join(cache, "rules-ref.json"), "utf8"));
      expect(checkCharacter(r, sheet, ref).filter((f) => f.rule === "Feature uses by level")).toEqual([]);
      return sheet.features.find((f) => held.test(f.name))!.usage;
    };
    // TCE p.13: three from the table at level 8, two more at 9, "part of your Arcane Armor".
    expect(shown(/Tasha/, /^Infuse Item/, 8)).toBe("3 infused items");
    expect(shown(/Tasha/, /^Infuse Item/, 9)).toBe("5 infused items");
    // The 2024 Armorer: "you can create an additional item with that feature".
    const before = Number.parseInt(shown(/2024|Artificer|Forge/, /^Replicate Magic Item/, 8)!);
    expect(shown(/2024|Artificer|Forge/, /^Replicate Magic Item/, 9)).toBe(`${before + 1} magic items`);
  });
  it("a feat that states no ability casts with the character's own", () => {
    expect(find(reg, "Feat", "Strixhaven Mascot", /Strixhaven/).spellcasting?.ability).toMatch(/inherit/i);
  });
});
