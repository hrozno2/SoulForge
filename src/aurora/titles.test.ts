import { describe, expect, it } from "vitest";
import { ownerTitle } from "./titles";

// Play-test, 2026-12-04 and 2026-12-07: a High Elf's choices read "High spell" and "High language", its sheet
// "Spellcasting: High".
describe("the name a subrace's choice is shown under", () => {
  const high = { name: "High Elf", type: "Sub Race" };
  it("reads the subrace's full name", () => {
    expect(ownerTitle("High spell", high)).toBe("High Elf spell");
    expect(ownerTitle("High language", high)).toBe("High Elf language");
    expect(ownerTitle("High", high)).toBe("High Elf");
    expect(ownerTitle("High: customized increase (+1)", high)).toBe("High Elf: customized increase (+1)");
    expect(ownerTitle("Lightfoot: customized increase (+1)", { name: "Lightfoot Halfling", type: "Sub Race" })).toBe(
      "Lightfoot Halfling: customized increase (+1)",
    );
  });
  it("leaves every other name as it is", () => {
    expect(ownerTitle("High Elf spell", high)).toBe("High Elf spell");
    expect(ownerTitle("Highlander skill", high)).toBe("Highlander skill");
    expect(ownerTitle("Subrace", high)).toBe("Subrace");
    expect(ownerTitle("Cleric cantrip", { name: "Cleric", type: "Class" })).toBe("Cleric cantrip");
    expect(ownerTitle("Magic Initiate spell", { name: "Magic Initiate (Cleric)", type: "Feat" })).toBe("Magic Initiate spell");
    expect(ownerTitle("x", undefined)).toBe("x");
  });
});
