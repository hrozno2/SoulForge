import { describe, expect, it } from "vitest";
import { prepareNotes } from "./levelUpNotes";

describe("the level-up dialog says when more spells can be prepared", () => {
  it("names the class and the new limit", () => {
    expect(prepareNotes([{ name: "Cleric", prepare: true, prepareMax: 4 }], [{ name: "Cleric", prepare: true, prepareMax: 5 }])).toEqual([
      "Cleric: you can prepare 5 spells now (1 more than before). Mark the new one in your spell list.",
    ]);
  });
  it("says nothing when the limit stays, and nothing for a caster who knows spells", () => {
    expect(prepareNotes([{ name: "Cleric", prepare: true, prepareMax: 4 }], [{ name: "Cleric", prepare: true, prepareMax: 4 }])).toEqual(
      [],
    );
    expect(prepareNotes([], [{ name: "Sorcerer", prepare: false, prepareMax: 0 }])).toEqual([]);
  });
  it("a class that starts to prepare at this level (Paladin 2)", () => {
    expect(prepareNotes([], [{ name: "Paladin", prepare: true, prepareMax: 3 }])).toEqual([
      "Paladin: you can prepare 3 spells. Mark them in your spell list.",
    ]);
  });
});
