/**
 * What an item gives only to some bearers, or only after a deed (owner's decision, January 2027): a lasting bonus for
 * one alignment, species or faith counts when the character's own matches, and the 2014 Rings of Elemental Command
 * have a switch for what comes after the slaying. On the bundled free rules; with SOULFORGE_RULES=<test content folder>
 * also on every book, and on Aurora's files.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { clearTimelineCache } from "../engine/timeline";
import { newCharacter, sanitizeCharacter, type Character, type InvItem } from "./character";
import { bearerLacks, resolve } from "./engine";
import { exportFoundry, exportRoll20 } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import { readableCharacter } from "./readable";
import { rebuildFromReadable } from "./rebuildFromReadable";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

interface Who {
  cls?: string;
  race?: string;
  alignment?: string;
  deity?: string;
}
const person = (item: Partial<InvItem> | undefined, { cls = "PHB_FIGHTER", race = "PHB_HUMAN", alignment = "", deity = "" }: Who = {}) => {
  const ch = newCharacter();
  const id = (kind: string, x: string) => (x.startsWith("ID_") ? x : `ID_5ET_${kind}_${x}`);
  return {
    ...ch,
    info: { ...ch.info, alignment, deity },
    abilityMethod: "manual",
    abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    classes: [{ classId: id("CLASS", cls), level: 1 }],
    race: id("RACE", race),
    inventory: item ? [{ uid: "u", qty: 1, equipped: true, attuned: true, ...item, id: id("ITEM", item.id!) }] : [],
  } as Character;
};
/** The numbers an item can move here, and that the rules check finds nothing the item brought. */
const facts = (reg: ARegistry, ch: Character) => {
  const r = resolve(ch, reg);
  const s = buildSheet(r);
  const findings = (c: Character) => {
    const x = resolve(c, reg);
    return checkCharacter(x, buildSheet(x), [])
      .map((f) => `${f.rule}: ${f.detail}`)
      .sort();
  };
  expect(findings(ch)).toEqual(findings({ ...ch, inventory: ch.inventory.map((i) => ({ ...i, equipped: false, attuned: false })) }));
  return {
    attack: s.casting[0]?.attack,
    saves: s.abilities.map((a) => a.save - a.mod),
    resist: s.defenses.resistances.join(", "),
    immune: s.defenses.immunities.join(", "),
    conditions: s.defenses.conditions.join(", "),
    vision: s.vision.join(", "),
    languages: s.proficiencies.languages.join(", "),
    tools: s.proficiencies.tools.join(", "),
    fly: r.stats.get("speed:fly"),
    swim: r.stats.get("speed:swim"),
  };
};

/** The switch of an item and the requirement ids, on a made-up item: no content needs to be converted for these. */
describe("the engine, on made-up items", () => {
  const reg = loadContentSet("", "srd");
  const some = reg.all().find((e) => e.id === "ID_5ET_ITEM_DMG_CLOAK_OF_PROTECTION")!;
  const save = (requirements: string) => ({ kind: "stat", name: "wisdom:save:misc", value: "2", bonus: "item x", requirements }) as const;
  reg.addElements([
    { ...some, id: "ID_TEST_GOOD", name: "Good Charm", description: "", rules: [save("ID_INTERNAL_ALIGNMENT_GOOD,[level:cleric:1]")] },
    { ...some, id: "ID_TEST_SEA", name: "Sea Charm", description: "", rules: [save("ID_INTERNAL_WORSHIPS_THASSA")] },
    {
      ...some,
      id: "ID_TEST_DEED",
      name: "Deed Ring",
      description: "",
      rules: [save("ID_INTERNAL_ITEM_UNLOCKED")],
      setters: { ...some.setters, unlock: { value: "Did it", attrs: {} } },
    },
  ]);
  reg.build();
  const wis = (ch: Character) => resolve(ch, reg).stats.get("wisdom:save:misc");

  it("a kept level is not read again after the alignment or the faith changed", () => {
    clearTimelineCache(reg);
    const good = (alignment: string) => wis(person({ id: "ID_TEST_GOOD" }, { cls: "PHB_CLERIC", alignment }));
    expect([good(""), good("Lawful Good"), good("Lawful Evil"), good("LG"), good("")]).toEqual([0, 2, 0, 2, 0]);
    const sea = (deity: string) => wis(person({ id: "ID_TEST_SEA" }, { deity }));
    expect([sea(""), sea("Thassa"), sea("Heliod"), sea("Thassa")]).toEqual([0, 2, 0, 2]);
  });
  it("the switch counts on its own item, worn and attuned", () => {
    const deed = { id: "ID_TEST_DEED" };
    expect(wis(person(deed))).toBe(0);
    expect(wis(person({ ...deed, unlocked: true }))).toBe(2);
    expect(wis(person({ ...deed, unlocked: true, attuned: false }))).toBe(0);
    expect(wis(person({ ...deed, unlocked: true, equipped: false }))).toBe(0);
    // Another item's switch is its own.
    const two = person(deed);
    two.inventory.push({ uid: "v", id: some.id, qty: 1, equipped: true, attuned: true, unlocked: true });
    expect(wis(two)).toBe(1);
  });
  it("says why a bonus does not count", () => {
    const line = (ch: Character) => bearerLacks(resolve(ch, reg), reg.get(ch.inventory[0].id));
    expect(line(person({ id: "ID_TEST_GOOD" }, { cls: "PHB_CLERIC" }))).toBe(
      "Some of its benefits do not count: needs good alignment; your alignment is not set.",
    );
    expect(line(person({ id: "ID_TEST_GOOD" }, { alignment: "good-ish" }))).toMatch(
      /Cleric level 1; your alignment "good-ish" is not plain/,
    );
    expect(line(person({ id: "ID_TEST_GOOD" }, { cls: "PHB_CLERIC", alignment: "NE" }))).toMatch(/needs good alignment\.$/);
    expect(line(person({ id: "ID_TEST_GOOD" }, { cls: "PHB_CLERIC", alignment: "NG" }))).toBeUndefined();
    expect(line(person({ id: "ID_TEST_SEA" }))).toMatch(/worship of Thassa; your deity is not set/);
    expect(line(person({ id: "ID_TEST_DEED" }))).toBeUndefined();
  });
});

describe("the switch in a saved character", () => {
  const reg = loadContentSet("", "srd");
  const ring = { id: "DMG_RING_OF_FIRE_ELEMENTAL_COMMAND", unlocked: true };
  const clean = <T>(x: T) => JSON.parse(JSON.stringify(x)) as T;

  it("opens as saved; without it, nothing is added; a wrong kind is repaired and named", () => {
    const on = sanitizeCharacter(clean(person(ring)));
    expect([on.character.inventory[0].unlocked, on.repaired]).toEqual([true, []]);
    const off = sanitizeCharacter(clean(person({ id: ring.id })));
    expect(["unlocked" in off.character.inventory[0], off.repaired]).toEqual([false, []]);
    const odd = sanitizeCharacter(clean({ ...person(ring), inventory: [{ ...person(ring).inventory[0], unlocked: "yes" }] }));
    expect(odd.character.inventory[0].unlocked).toBe(true);
    expect(JSON.stringify(odd.repaired)).toMatch(/inventory/);
  });
  it("comes back from the plain words and from both exports", () => {
    const r = resolve(person(ring), reg);
    const plain = clean(readableCharacter(r));
    expect(plain.gear[0].unlocked).toBe(true);
    expect("unlocked" in readableCharacter(resolve(person({ id: ring.id }), reg)).gear[0]).toBe(false);
    expect(rebuildFromReadable(plain, reg).character.inventory[0].unlocked).toBe(true);
    for (const file of [exportFoundry(r), exportRoll20(r)])
      expect(importForeignCharacter(clean(file) as never, reg).character.inventory[0].unlocked).toBe(true);
  });
});

/** As the free rules and the books' data both have them. */
const bothSets = (load: () => ARegistry) => {
  const reg = load();
  const plain = facts(reg, person(undefined));

  it.each([
    ["DMG_TALISMAN_OF_PURE_GOOD", "Lawful Good", "Lawful Evil"],
    ["DMG_TALISMAN_OF_ULTIMATE_EVIL", "CE", "chaotic good"],
  ])("%s: +2 to spell attacks for a cleric of its alignment only", (id, its, other) => {
    const attack = (who: Who) => facts(reg, person({ id }, who)).attack;
    const bare = facts(reg, person(undefined, { cls: "PHB_CLERIC" })).attack!;
    expect(attack({ cls: "PHB_CLERIC", alignment: its })).toBe(bare + 2);
    expect(attack({ cls: "PHB_CLERIC", alignment: other })).toBe(bare);
    expect(attack({ cls: "PHB_CLERIC" })).toBe(bare);
    expect(attack({ cls: "PHB_CLERIC", alignment: "Neutral" })).toBe(bare);
    expect(attack({ cls: "PHB_WIZARD", alignment: its })).toBe(facts(reg, person(undefined, { cls: "PHB_WIZARD" })).attack);
  });
  it("the 2024 talisman asks no alignment", () => {
    const bare = facts(reg, person(undefined, { cls: "XPHB_CLERIC" })).attack!;
    expect(facts(reg, person({ id: "XDMG_TALISMAN_OF_PURE_GOOD" }, { cls: "XPHB_CLERIC" })).attack).toBe(bare + 2);
  });

  it("a 2014 Ring of Elemental Command gives its later benefits once the deed is done", () => {
    const ring = (kind: string, more: Partial<InvItem> = {}) =>
      facts(reg, person({ id: `DMG_RING_OF_${kind}_ELEMENTAL_COMMAND`, ...more }));
    for (const kind of ["AIR", "EARTH", "FIRE", "WATER"]) {
      const fire = kind === "FIRE" ? "fire" : "";
      const off = ring(kind);
      expect([off.resist.toLowerCase(), off.immune, off.fly, off.swim], kind).toEqual([fire, "", plain.fly, plain.swim]);
      expect(off.languages, kind).toMatch(/Primordial/);
      expect(ring(kind, { unlocked: true, attuned: false }), kind).toEqual(plain);
      expect(reg.get(`ID_5ET_ITEM_DMG_RING_OF_${kind}_ELEMENTAL_COMMAND`)!.setters.unlock.value).toMatch(
        new RegExp(`^Helped slay an? ${kind.toLowerCase()} elemental while attuned$`),
      );
    }
    const on = (kind: string) => ring(kind, { unlocked: true });
    expect([on("AIR").resist, on("AIR").fly]).toEqual([expect.stringMatching(/^lightning$/i), 30]);
    expect(on("EARTH").resist).toMatch(/^acid$/i);
    expect(on("FIRE").immune).toMatch(/^fire$/i);
    expect(on("WATER").swim).toBe(30);
  });
  it("the 2024 rings have no switch, and the water ring teaches Aquan as the others teach theirs", () => {
    for (const kind of ["AIR", "EARTH", "FIRE", "WATER"]) {
      const id = `XDMG_RING_OF_ELEMENTAL_COMMAND_${kind}`;
      expect(reg.get(`ID_5ET_ITEM_${id}`)!.setters.unlock, kind).toBeUndefined();
      expect(facts(reg, person({ id })).languages, kind).toMatch(/Primordial/);
    }
  });
  it("a Belt of Dwarvenkind speaks Dwarvish", () => {
    for (const id of ["DMG_BELT_OF_DWARVENKIND", "XDMG_BELT_OF_DWARVENKIND"])
      expect(facts(reg, person({ id })).languages, id).toMatch(/Dwarvish/);
  });
};
// Needs public/srd rebuilt after a change of the converter (srdBundle.test.ts).
describe("items of the free rules", () => bothSets(() => loadContentSet("", "srd")));

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("items of every book", () => {
  if (!C) return;
  const load = () => (reg ??= loadContentSet(`${homedir()}/.soulforge-test`, "5etools"));
  let reg: ARegistry | undefined;
  bothSets(load);
  const look = (id: string, who?: Who, more: Partial<InvItem> = {}) => facts(load(), person({ id, ...more }, who));

  it("the 2014 Axe of the Dwarvish Lords blesses a dwarf, a duergar with them, and nobody else", () => {
    const axe = "DMG_AXE_OF_THE_DWARVISH_LORDS";
    for (const race of ["PHB_DWARF", "MPMM_DUERGAR"]) {
      const it_ = look(axe, { race });
      expect(it_.immune, race).toMatch(/poison/i);
      expect(it_.vision, race).toMatch(race === "PHB_DWARF" ? /120/ : /180/);
      expect(it_.tools, race).toMatch(/Brewer.*Mason.*Smith/);
    }
    expect(look(axe)).toEqual(facts(load(), person(undefined)));
  });
  it("Nightbringer's blessings are an evil bearer's", () => {
    const evil = look("MCV2DC_NIGHTBRINGER", { alignment: "Neutral Evil" });
    expect(evil.conditions).toMatch(/charmed.*frightened/i);
    expect(evil.vision).toMatch(/Darkvision\D+60/);
    expect(look("MCV2DC_NIGHTBRINGER", { alignment: "evil", race: "PHB_DWARF" }).vision).toMatch(/120/);
    // The damage type is the bearer's choice: text.
    expect(evil.immune).toBe("");
    for (const alignment of ["", "Lawful Good", "evil-ish"])
      expect(look("MCV2DC_NIGHTBRINGER", { alignment })).toEqual(facts(load(), person(undefined)));
  });
  it("the Statuette of Saint Markovia guards the good", () => {
    const saves = (alignment: string) => look("COS_STATUETTE_OF_SAINT_MARKOVIA", { alignment }).saves;
    const plain = facts(load(), person(undefined)).saves;
    expect(saves("NG")).toEqual(plain.map((x) => x + 1));
    for (const a of ["", "LN", "CE"]) expect(saves(a), a).toEqual(plain);
  });
  it("Dekella's swimming speed takes the faith and the piety", () => {
    const swim = (deity: string, unlocked?: boolean) => look("MOT_DEKELLA_BIDENT_OF_THASSA", { deity }, unlocked ? { unlocked } : {}).swim;
    const plain = facts(load(), person(undefined)).swim;
    expect([swim("Thassa"), swim("Heliod", true), swim("", true), swim("Thassa", true)]).toEqual([plain, plain, plain, 60]);
    expect(load().get("ID_5ET_ITEM_MOT_DEKELLA_BIDENT_OF_THASSA")!.setters.unlock.value).toBe("Piety 10 or more");
  });
  /** A new name here is an item to read against its text. */
  it("the reviewed list of items that ask something of their bearer is whole", () => {
    const asks = [...load().all()]
      .filter((e) => e.id.startsWith("ID_5ET_ITEM_"))
      .flatMap((e) => {
        const reqs = new Set(
          e.rules.map((r) => r.requirements ?? "").filter((x) => /ALIGNMENT_|WORSHIPS_|UNLOCKED|_RACE_|\[level:/.test(x)),
        );
        return reqs.size ? [e.id.slice(12)] : [];
      });
    expect(asks.sort()).toEqual([
      "COS_STATUETTE_OF_SAINT_MARKOVIA",
      "DMG_AXE_OF_THE_DWARVISH_LORDS",
      "DMG_RING_OF_AIR_ELEMENTAL_COMMAND",
      "DMG_RING_OF_EARTH_ELEMENTAL_COMMAND",
      "DMG_RING_OF_FIRE_ELEMENTAL_COMMAND",
      "DMG_RING_OF_WATER_ELEMENTAL_COMMAND",
      "DMG_TALISMAN_OF_PURE_GOOD",
      "DMG_TALISMAN_OF_ULTIMATE_EVIL",
      "MCV2DC_NIGHTBRINGER",
      "MOT_DEKELLA_BIDENT_OF_THASSA",
    ]);
  });
});

describe.skipIf(!C)("Aurora's items", () => {
  if (!C) return;
  let reg: ARegistry | undefined;
  const load = () => (reg ??= loadContentSet(`${homedir()}/.soulforge-test`, "aurora"));
  const byName = (type: string, name: string) =>
    load()
      .all()
      .find((e) => e.type === type && e.name === name && /^ID_(?:WOTC_)?(?:PHB|MCV2|COS)/.test(e.id))!.id;
  const person_ = (item: Partial<InvItem>, alignment = "", cls = "Fighter") =>
    person(item, { cls: byName("Class", cls), race: byName("Race", "Human"), alignment });
  const id = (kind: string) => `ID_WOTC_DMG_MAGIC_ITEM_RING_OF_${kind}_ELEMENTAL_COMMAND`;
  const see = (ch: Character) => {
    const r = resolve(ch, load());
    const s = buildSheet(r);
    return {
      resist: s.defenses.resistances.join().toLowerCase(),
      immune: s.defenses.immunities.join().toLowerCase(),
      fly: r.stats.get("speed:fly"),
      swim: r.stats.get("speed:swim"),
      vision: s.vision.join(),
      attack: s.casting[0]?.attack,
      spells: r.spellPicks.map((p) => p.id),
    };
  };

  it("the rings wait for the deed", () => {
    const off = (k: string) => see(person_({ id: id(k) }));
    const on = (k: string) => see(person_({ id: id(k), unlocked: true }));
    expect([off("AIR").resist, off("AIR").fly, off("EARTH").resist, off("WATER").swim]).toEqual(["", 0, "", off("AIR").swim]);
    expect([off("FIRE").resist, off("FIRE").immune]).toEqual(["fire", ""]);
    expect([on("AIR").resist, on("AIR").fly, on("EARTH").resist, on("WATER").swim, on("FIRE").immune]).toEqual([
      "lightning",
      30,
      "acid",
      30,
      "fire",
    ]);
  });
  it("Nightbringer, the talismans and the Lost Sword read the alignment", () => {
    const night = load()
      .all()
      .find((e) => e.name === "Nightbringer")!.id;
    for (const a of ["LE", "NE", "Chaotic Evil"]) expect(see(person_({ id: night }, a)).vision, a).toMatch(/Darkvision/i);
    expect(see(person_({ id: night }, "CG")).vision).not.toMatch(/Darkvision/i);
    const talisman = load()
      .all()
      .find((e) => e.name === "Talisman of Pure Good" && /^ID_WOTC_DMG_/.test(e.id))!.id;
    const attack = (a: string) => see(person_({ id: talisman }, a, "Cleric")).attack!;
    expect(attack("LG") - attack("")).toBe(2);
    expect(attack("LE")).toBe(attack(""));
    const sword = load()
      .all()
      .find((e) =>
        e.rules.some((r) => r.kind === "grant" && r.id === "ID_PHB_SPELL_CRUSADERS_MANTLE" && /LAWFUL_GOOD/.test(r.requirements ?? "")),
      )!.id;
    const mantle = (a: string) => see(person_({ id: sword }, a)).spells.includes("ID_PHB_SPELL_CRUSADERS_MANTLE");
    expect([mantle("Lawful Good"), mantle("Good"), mantle("")]).toEqual([true, false, false]);
  });
});
