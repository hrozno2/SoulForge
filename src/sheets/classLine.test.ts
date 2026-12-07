import { describe, expect, it } from "vitest";
import { classAndLevel, classLine } from "./data";

// Play-test, 2026-12-04: a Cleric 3 / Fighter 1 printed "Cleric / Fighter" and, in the one-box form, "Cleric / Fighter 4".
describe("the class as the sheets write it", () => {
  it("a single class is its name; with the level where they share a box", () => {
    expect(classLine([{ name: "Wizard", level: 4 }])).toBe("Wizard");
    expect(classAndLevel({ className: "Wizard", level: 4 })).toBe("Wizard 4");
    expect(classLine([])).toBe("");
    expect(classAndLevel({ className: "", level: 0 })).toBe("");
  });
  it("a multiclass names each class with its level, and the total is not added after it", () => {
    const line = classLine([
      { name: "Cleric", level: 3 },
      { name: "Fighter", level: 1 },
    ]);
    expect(line).toBe("Cleric 3 / Fighter 1");
    expect(classAndLevel({ className: line, level: 4 })).toBe("Cleric 3 / Fighter 1");
  });
});
