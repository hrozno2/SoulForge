/**
 * Soul Forge's own Foundry and Roll20 exports lose nothing: the whole character comes back, also what those formats
 * have no field for (item notes, a hand-made attack, the journal, a fifth class's levels), what was changed in the
 * other program stays changed, and the export names what the other program does not show.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import { exportFoundry, exportNotes, exportRoll20, listSpells } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import { randomCharacter } from "./randomCharacter";
import type { ARegistry } from "./registry";
import { buildSheet } from "./sheet";

const reg = loadContentSet("", "srd");
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const FORMATS = [
  ["Foundry", exportFoundry],
  ["Roll20", exportRoll20],
] as const;
const clean = (x: unknown): Json => JSON.parse(JSON.stringify(x)) as Json;
const byName = (type: string, name: string) => reg.ofType(type).find((e) => e.name === name && e.id.includes("_PHB_"))!.id;

const item = (uid: string, id: string, more: Partial<InvItem> = {}): InvItem => ({
  uid,
  id,
  qty: 1,
  equipped: false,
  attuned: false,
  ...more,
});

/** A character with something in every corner the other formats have no place for. */
function full(): Character {
  const base = newCharacter();
  return {
    ...base,
    name: "Whole",
    playerName: "A Player",
    xp: 34000,
    race: "ID_5ET_RACE_PHB_HUMAN",
    classes: [
      { classId: "ID_5ET_CLASS_PHB_WARLOCK", level: 5 },
      { classId: "ID_5ET_CLASS_PHB_CLERIC", level: 3 },
    ],
    abilityBase: { strength: 13, dexterity: 14, constitution: 12, intelligence: 8, wisdom: 13, charisma: 15 },
    abilityMethod: "manual",
    abilityBases: { standard: { strength: 8, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 13, charisma: 15 } },
    hpChosen: true,
    hpMode: "roll",
    hpRolls: { "2": 3, "3": 8, "4": 1, "5": 5, "6": 6, "7": 7, "8": 2 },
    inventory: [
      item("sword", byName("Weapon", "Longsword"), {
        label: "Requital",
        magic: 2,
        equipped: true,
        notes: "Taken from the crypt.",
        twoHanded: true,
        unlocked: true,
      }),
      item("bag", byName("Item", "Backpack")),
      item("torch", byName("Item", "Torch"), { qty: 4, container: "bag" }),
      item("used", byName("Item", "Rations (1 day)"), { qty: 0 }),
      item("own", "", {
        attuned: true,
        custom: { name: "Grandmother’s locket", description: "It hums.\nWarm to the touch.", weight: 0.5, cost: "12 gp", type: "Wondrous" },
      }),
    ],
    coins: { cp: 1, sp: 2, ep: 3, gp: 4, pp: 5 },
    customStats: [{ id: "b1", stat: "ac:misc", value: 1, note: "The duke's blessing" }],
    attacks: [
      { uid: "a1", name: "Thrown chair", ability: "strength", proficient: false, damage: "1d6", damageType: "bludgeoning", bonus: 1 },
    ],
    attackEdits: { sword: { bonusAdjust: 1, notes: "Glows near undead" } },
    companions: [{ uid: "c1", id: "", name: "Bramble", hp: 7, notes: "A goat" }],
    resources: [{ id: "r1", name: "Luck of the duke", current: 1, max: 3, refresh: "long" }],
    journal: [{ uid: "j1", date: "2026-10-10", title: "The crypt", text: "We went down." }],
    favorites: [{ uid: "f1", kind: "weapon", ref: "sword" }],
    info: { ...base.info, deity: "Tymora", allies: "The Harpers", backstory: "Born.\n\nRaised." },
    notes: "A note.",
    portrait: "data:image/png;base64,AAAA",
    priceMultiplier: 1.5,
    play: {
      ...base.play,
      hp: 0,
      tempHp: 2,
      conditions: ["Unconscious"],
      concentration: "Hex",
      deathSaves: { success: 1, fail: 2 },
      slotsUsed: { "1": 2 },
      pactUsed: 1,
      companionHp: { c1: 4 },
      featureUses: { ID_SOMETHING: 1 },
    },
  };
}

/** With a counted feature's uses spent (Channel Divinity). */
function played(): Character {
  const ch = full();
  const f = buildSheet(resolve(ch, reg)).features.find((x) => /channel divinity/i.test(x.name) && /^\d+\//.test(x.usage ?? ""))!;
  return { ...ch, play: { ...ch.play, featureUses: { [f.id]: 1 } } };
}

describe("a character with everything, out and back", () => {
  for (const [name, write] of FORMATS) {
    it(`${name}: is the same character`, () => {
      const ch = played();
      const res = importForeignCharacter(clean(write(resolve(ch, reg))), reg);
      expect(clean(res.character)).toEqual({ ...clean(ch), declined: res.character.declined, taken: res.character.taken });
      expect(res.missing).toEqual([]);
      const attack = buildSheet(resolve(res.character, reg)).attacks.find((a) => a.name.includes("Requital"));
      expect(attack?.bonus).toBe(buildSheet(resolve(ch, reg)).attacks.find((a) => a.name.includes("Requital"))!.bonus);
    });

    it(`${name}: full hit points stay full, not a number`, () => {
      const ch = { ...full(), play: newCharacter().play };
      expect(importForeignCharacter(clean(write(resolve(ch, reg))), reg).character.play).toEqual(ch.play);
    });

    it(`${name}: a class changed there drops the picks, not what the player wrote`, () => {
      const ch = played();
      const file = clean(write(resolve(ch, reg)));
      if (name === "Foundry") file.items.find((x: Json) => x.type === "class" && x.name === "Cleric").flags = {};
      if (name === "Foundry") file.items.find((x: Json) => x.type === "class" && x.name === "Cleric").name = "Druid";
      else file.character.attribs.find((x: Json) => x.name === "multiclass1").current = "Druid";
      const res = importForeignCharacter(file, reg);
      expect(res.character.classes.map((c) => reg.get(c.classId)!.name)).toEqual(["Warlock", "Druid"]);
      for (const k of ["attacks", "companions", "resources", "journal", "notes", "playerName", "customStats", "inventory"] as const)
        expect(clean({ x: res.character[k] }), k).toEqual(clean({ x: ch[k] }));
      expect(res.character.info.allies).toBe("The Harpers");
      expect(res.notes.join("\n")).toMatch(/choices were found by name/);
    });
  }

  it("the five classes of a Roll20 file keep their levels", () => {
    for (const book of ["PHB", "XPHB"]) {
      const ch: Character = {
        ...newCharacter(),
        race: `ID_5ET_RACE_${book}_HUMAN`,
        classes: ["FIGHTER", "ROGUE", "CLERIC", "BARD", "WIZARD", "MONK"].map((c, i) => ({
          classId: `ID_5ET_CLASS_${book}_${c}`,
          level: [1, 2, 3, 4, 5, 3][i],
        })),
      };
      const file = clean(exportRoll20(resolve(ch, reg)));
      expect(importForeignCharacter(file, reg).character.classes).toEqual(ch.classes);
      // Worked out again on the sheet, the total is of the four classes it knows.
      const total = file.character.attribs.find((x: Json) => x.name === "level");
      expect(total.current).toBe(18);
      total.current = 10;
      expect(importForeignCharacter(file, reg).character.classes).toEqual(ch.classes);
      expect(exportNotes(resolve(ch, reg), "Roll20").join("\n")).toMatch(/Wizard 5, Monk 3/);
      expect(exportNotes(resolve(ch, reg), "Foundry").join("\n")).not.toMatch(/Wizard/);
    }
  });

  it("an older export without the levels gives the fifth class its own", () => {
    const ch: Character = {
      ...newCharacter(),
      classes: ["FIGHTER", "ROGUE", "CLERIC", "BARD", "WIZARD"].map((c) => ({ classId: `ID_5ET_CLASS_PHB_${c}`, level: 2 })),
    };
    const file = clean(exportRoll20(resolve(ch, reg)));
    const rec = file.character.attribs.find((x: Json) => x.name === "soulforge");
    rec.current = JSON.stringify({ ...JSON.parse(rec.current), own: undefined, rows: undefined });
    expect(importForeignCharacter(file, reg).character.classes).toEqual(ch.classes);
  });

  it("both classes' subclasses are in the file", () => {
    let ch: Character = {
      ...newCharacter(),
      classes: [
        { classId: "ID_5ET_CLASS_PHB_FIGHTER", level: 3 },
        { classId: "ID_5ET_CLASS_PHB_CLERIC", level: 3 },
      ],
    };
    for (const s of resolve(ch, reg).slots.filter((x) => x.rule.type === "Archetype"))
      ch = { ...ch, selections: { ...ch.selections, [s.key]: [s.options[0].id] } };
    const r = resolve(ch, reg);
    const names = r.active.filter((a) => a.el.type === "Archetype").map((a) => a.el.name);
    expect(names).toHaveLength(2);
    for (const [name, write] of FORMATS) {
      const file = clean(write(r));
      // Without Soul Forge's record: what any other reader of the file finds.
      delete file.flags;
      if (file.character) file.character.attribs = file.character.attribs.filter((x: Json) => x.name !== "soulforge");
      const back = resolve(importForeignCharacter(file, reg).character, reg);
      expect(
        back.active
          .filter((a) => a.el.type === "Archetype")
          .map((a) => a.el.name)
          .sort(),
        name,
      ).toEqual([...names].sort());
    }
  });
});

describe("what was changed in the other program stays changed", () => {
  it("Foundry: a renamed, taken out, used up and copied item", () => {
    const file = clean(exportFoundry(resolve(played(), reg)));
    const of = (n: RegExp) => file.items.find((x: Json) => n.test(x.name) && x.flags.soulforge?.uid);
    of(/Requital/).name = "Oathkeeper +3";
    delete of(/^Torch/).system.container;
    of(/^Torch/).system.quantity = 0;
    of(/locket/).name = "Silver locket";
    file.items.push({ ...clean(of(/^Backpack/)), _id: "copycopycopycopy" });
    const cd = file.items.find((x: Json) => /Channel Divinity/.test(x.name) && x.system.uses);
    expect(cd.system.uses.spent).toBe(1);
    cd.system.uses.spent = 0;
    const back = importForeignCharacter(file, reg).character;
    const inv = (n: string) => back.inventory.find((x) => x.uid === n)!;
    expect(inv("sword")).toMatchObject({ label: "Oathkeeper", magic: 3, notes: "Taken from the crypt.", twoHanded: true, unlocked: true });
    expect(inv("torch").qty).toBe(0);
    expect(inv("torch").container).toBeUndefined();
    expect(inv("own").custom).toMatchObject({ name: "Silver locket", cost: "12 gp", weight: 0.5 });
    expect(back.inventory).toHaveLength(6);
    expect(new Set(back.inventory.map((x) => x.uid)).size).toBe(6);
    expect(back.play.featureUses).toEqual({});
  });

  it("Roll20: the bag deleted there leaves its contents carried", () => {
    const file = clean(exportRoll20(resolve(played(), reg)));
    const row = /^repeating_inventory_(.+)_itemname$/.exec(
      file.character.attribs.find((x: Json) => /_itemname$/.test(x.name) && x.current === "Backpack").name,
    )![1];
    file.character.attribs = file.character.attribs.filter((x: Json) => !x.name.includes(row));
    const back = importForeignCharacter(file, reg).character;
    expect(back.inventory.map((x) => x.uid)).toEqual(["sword", "torch", "used", "own"]);
    expect(back.inventory[1].container).toBeUndefined();
  });

  it("an export from before the record held the character still finds the renamed weapon", () => {
    const file = clean(exportFoundry(resolve(played(), reg)));
    delete file.flags.soulforge.own;
    const sword = importForeignCharacter(file, reg).character.inventory.find((x) => x.label === "Requital")!;
    expect(reg.get(sword.id)?.name).toBe("Longsword");
    expect(sword.magic).toBe(2);
  });

  it("a damaged record is said, and the rest of it kept", () => {
    const file = clean(exportFoundry(resolve(played(), reg)));
    file.flags.soulforge.own.journal = 7;
    const res = importForeignCharacter(file, reg);
    expect(res.notes.join("\n")).toMatch(/record in the file is damaged.*journal/);
    expect(res.character.attacks).toHaveLength(1);
  });
});

describe("the export names what the other program does not show", () => {
  it("each thing the format has no field for", () => {
    const r = resolve(played(), reg);
    const foundry = exportNotes(r, "Foundry").join("\n");
    const roll20 = exportNotes(r, "Roll20").join("\n");
    for (const re of [
      /notes on items: Requital \+2/,
      /two-handed grip/,
      /bonus added by hand/,
      /Bramble/,
      /Luck of the duke/,
      /journal/,
      /Hex/,
      /Unconscious/,
      /allies/,
    ])
      for (const t of [foundry, roll20]) expect(t).toMatch(re);
    expect(foundry).toMatch(/Thrown chair/);
    expect(roll20).toMatch(/kept in: Torch/);
    expect(roll20).toMatch(/deity: Tymora/);
    expect(roll20).toMatch(/uses spent: .*Channel Divinity/);
    expect(foundry).not.toMatch(/uses spent|Tymora|kept in/);
    expect(
      exportNotes(resolve({ ...newCharacter(), classes: [{ classId: "ID_5ET_CLASS_PHB_FIGHTER", level: 1 }] }, reg), "Foundry"),
    ).toEqual([]);
  });
});

/** Random characters whole: every field, not only the picks (exportRoundTrip.test.ts). */
const whole = (content: ARegistry, count: number, start: number) => {
  let seed = start;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sorted = (c: Character) => {
    const x = clean(c);
    delete x.checkedWith;
    for (const k of Object.keys(x.prepared))
      if (x.prepared[k].length) x.prepared[k].sort();
      else delete x.prepared[k];
    for (const k of Object.keys(x.selections)) if (!x.selections[k].length) delete x.selections[k];
    x.extras.sort();
    return x;
  };
  for (let i = 0; i < count; i++) {
    const filters = { legacy: true, playtest: false, unusual: false, scifi: false };
    const ch = randomCharacter(content, 1 + Math.floor(rng() * 20), filters, rng, { randomGear: true });
    const r = resolve(ch, content);
    // Also with every spell it can prepare in the file (exportSpellbook.test.ts).
    for (const allSpells of listSpells(r).length ? [false, true] : [false])
      for (const [name, write] of FORMATS) {
        const back = importForeignCharacter(clean(write(r, { allSpells })), content).character;
        expect(sorted(back), `${name} ${i} ${allSpells} ${ch.classes.map((c) => c.classId).join()}`).toEqual(sorted(ch));
      }
  }
};
describe("random characters come back whole", () => {
  it("on the bundled rules", () => whole(reg, 25, 5), 600000);
  const C = process.env.SOULFORGE_RULES;
  it.skipIf(!C)("on the full content", () => whole(loadContentSet(homedir() + "/.soulforge-test", "5etools"), 25, 9), 600000);
});
