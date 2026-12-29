/**
 * F61: a part of a character that every release has written and that is not in the file was lost, and the repair report
 * says so; a part added later is not missed. Q-table-1: a value of the wrong kind that says plainly what it is, is read
 * as that, and named.
 */
import { describe, expect, it } from "vitest";
import { newCharacter, openCharacter, type Character } from "./character";
import { loadContentSet } from "../engine/testContent";
import { randomCharacter } from "./randomCharacter";

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const filters = { legacy: true, playtest: false, unusual: false, scifi: false };
type Obj = Record<string, unknown>;
const whole = (): Obj => JSON.parse(JSON.stringify(randomCharacter(loadContentSet("", "srd"), 5, filters, seeded(5)))) as Obj;
const without = (path: string): Obj => {
  const ch = whole();
  const keys = path.split(".");
  const last = keys.pop()!;
  delete keys.reduce<Obj>((x, k) => x[k] as Obj, ch)[last];
  return ch;
};

/** The parts of v0.3.0's newCharacter(), the first release of this format. */
const FIRST =
  "name playerName xp classes abilityBase abilityMethod selections options extras hpMode hpRolls prepared inventory coins attacks companions info notes play sources";
const INNER = [
  ...["strength", "charisma"].map((a) => `abilityBase.${a}`),
  "coins.gp",
  "info.backstory",
  ...["hp", "tempHp", "inspiration", "slotsUsed", "hitDiceUsed", "conditions", "deathSaves", "deathSaves.fail", "featureUses"].map(
    (k) => `play.${k}`,
  ),
];

describe("a character with a part missing", () => {
  it.each([...FIRST.split(" "), ...INNER])("without %s it opens, and the report names it", (path) => {
    const { character, repaired } = openCharacter(without(path), "a damaged file");
    expect(repaired.length, path).toBe(1);
    expect(character.repairReport).toMatch(/missing from the file/);
    expect(openCharacter(JSON.parse(JSON.stringify(character)), "again").repaired).toEqual([]);
  });

  it("names each score of an empty set of scores", () => {
    const { character } = openCharacter({ ...whole(), abilityBase: {} }, "a damaged file");
    for (const a of ["Strength", "Constitution", "Charisma"])
      expect(character.repairReport).toContain(`${a} was missing from the file; set to 8`);
  });

  it("a part added after the first release of the format is not missed", () => {
    for (const later of ["customStats", "resources", "equipmentAdded", "equipmentLedger", "hpChosen", "race", "background"]) {
      const { character, repaired } = openCharacter(without(later), "an older file");
      expect(repaired, later).toEqual([]);
      expect(character.repairReport, later).toBeUndefined();
    }
  });

  it("names what an item or an attack lacks", () => {
    const { character } = openCharacter(
      {
        ...newCharacter(),
        inventory: [{ uid: "a", id: "", custom: { name: "Lute" }, equipped: false, attuned: false }],
        attacks: [{ uid: "b", name: "Bite" }],
      },
      "a damaged file",
    );
    expect(character.inventory[0].qty).toBe(1);
    expect(character.repairReport).toContain("Lute: its quantity was missing from the file; set to 1");
    expect(character.repairReport).toContain("Bite: its ability was missing from the file; set to Strength");
  });
});

describe("a value of the wrong kind that says what it is", () => {
  const read = (part: Obj) => openCharacter({ ...newCharacter(), ...part }, "a damaged file").character;

  it("is read, and named", () => {
    const ch = read({
      classes: { "0": { classId: "ID_A", level: "5" }, "1": { classId: "ID_B", level: 3 } },
      abilityBase: { ...newCharacter().abilityBase, strength: "16" },
      selections: { "ID_A|0": "ID_PICK", "ID_A|1": { "0": "ID_X", "1": "ID_Y" } },
      hpRolls: { "2": "7" },
      play: { ...newCharacter().play, hp: "0", slotsUsed: { "1": "2" } },
      inventory: [{ uid: "a", id: "ID_SWORD", qty: "3", equipped: true, attuned: false, magic: "2" }],
      customStats: [{ id: "c", stat: "ac:misc", value: "1" }],
      resources: [{ id: "r", name: "Ki", current: "2", max: "5", refresh: "short" }],
    } as Obj);
    expect(ch.classes).toEqual([
      { classId: "ID_A", level: 5 },
      { classId: "ID_B", level: 3 },
    ]);
    expect(ch.abilityBase.strength).toBe(16);
    expect(ch.selections).toEqual({ "ID_A|0": ["ID_PICK"], "ID_A|1": ["ID_X", "ID_Y"] });
    expect(ch.hpRolls).toEqual({ "2": 7 });
    expect([ch.play.hp, ch.play.slotsUsed]).toEqual([0, { "1": 2 }]);
    expect(ch.inventory[0]).toMatchObject({ qty: 3, magic: 2 });
    expect(ch.customStats[0].value).toBe(1);
    expect(ch.resources[0]).toMatchObject({ current: 2, max: 5 });
    const report = ch.repairReport!;
    for (const said of [
      'ID_A: level was "5"; set to 5',
      'Strength was the text "16"; read as 16',
      'read as ["ID_PICK"]',
      "read as a list of 2",
    ])
      expect(report).toContain(said);
  });

  it("is not guessed where it does not say", () => {
    const ch = read({ abilityBase: { ...newCharacter().abilityBase, strength: "strong" }, selections: { "ID_A|0": "Archery" } });
    expect(ch.abilityBase.strength).toBe(8);
    expect((ch as Character).selections).toEqual({});
  });
});
