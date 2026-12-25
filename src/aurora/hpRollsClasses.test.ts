/**
 * A hit point roll belongs to a level of a class. The rolls are kept by character level, so a change of the classes
 * must move them: a Fighter 2 / Wizard 2 who took a third Fighter level had the Fighter's new d10 on the Wizard's d6
 * (full check 2026-12-25: "7 rolled on a d6").
 */
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { lastLevelOf, withClasses } from "./hpRolls";

const log = (value: number, die: number) => ({ value, die, by: "app" as const });
const start: Character = {
  ...newCharacter(),
  classes: [
    { classId: "fighter", level: 2 },
    { classId: "wizard", level: 2 },
  ],
  hpMode: "roll",
  hpRolls: { "2": 10, "3": 6, "4": 1 },
  hpRollLog: { "2": log(10, 10), "3": log(6, 6), "4": log(1, 6) },
};
const at = (ch: Character, fighter: number, wizard: number) =>
  withClasses(ch, [
    { classId: "fighter", level: fighter },
    { classId: "wizard", level: wizard },
  ]);

describe("hit point rolls when the classes change", () => {
  it("a level in an earlier class moves the later class's rolls with it", () => {
    const up = at(start, 3, 2);
    expect(up.hpRolls).toEqual({ "2": 10, "4": 6, "5": 1 });
    expect(up.hpRollLog).toEqual({ "2": log(10, 10), "4": log(6, 6), "5": log(1, 6) });
    // The new level's own roll goes to the class that took it.
    expect(lastLevelOf(up, "fighter")).toBe(3);
    expect(lastLevelOf(up, "wizard")).toBe(5);
  });
  it("a level less takes its own roll only", () => {
    expect(at(start, 1, 2).hpRolls).toEqual({ "2": 6, "3": 1 });
    expect(at(start, 2, 1).hpRolls).toEqual({ "2": 10, "3": 6 });
  });
  it("a new class starts without another level's roll", () => {
    const less = at(start, 2, 1);
    expect(withClasses(less, [...less.classes, { classId: "rogue", level: 1 }]).hpRolls).toEqual({ "2": 10, "3": 6 });
  });
  it("the first class removed: the next one's first level is the character's, at its maximum", () => {
    expect(withClasses(start, start.classes.slice(1)).hpRolls).toEqual({ "2": 1 });
  });
  it("a class swapped for another in its place, or for its other version, keeps the rolls where they are", () => {
    const swapped = withClasses(start, [{ classId: "fighter 2024", level: 2 }, start.classes[1]]);
    expect(swapped.hpRolls).toEqual(start.hpRolls);
    expect(swapped.hpRollLog).toEqual(start.hpRollLog);
  });
  it("a character without rolls is changed in its classes only", () => {
    const plain = { ...newCharacter(), classes: start.classes };
    expect(withClasses(plain, [start.classes[0]])).toEqual({ ...plain, classes: [start.classes[0]] });
  });
});
