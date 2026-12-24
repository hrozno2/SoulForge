import { describe, expect, it } from "vitest";
import { combine, conditionText, effectsFor, exhaustionText, speedAfterExhaustion } from "./conditions";

describe("conditions on rolls", () => {
  it("poison hurts attacks and checks, not saves", () => {
    expect(effectsFor("attack", undefined, ["Poisoned"], 0).mode).toBe("dis");
    expect(effectsFor("check", "wisdom", ["Poisoned"], 0).mode).toBe("dis");
    expect(effectsFor("save", "wisdom", ["Poisoned"], 0).mode).toBe("none");
  });
  it("advantage and disadvantage cancel, however many there are", () => {
    expect(effectsFor("attack", undefined, ["Invisible", "Poisoned", "Prone"], 0).mode).toBe("none");
    expect(combine(3, 1)).toBe("none");
    expect(combine(0, 2)).toBe("dis");
  });
  it("restrained only matters for Dexterity saves", () => {
    expect(effectsFor("save", "dexterity", ["Restrained"], 0).mode).toBe("dis");
    expect(effectsFor("save", "strength", ["Restrained"], 0).mode).toBe("none");
  });
  it("paralysis fails Strength and Dexterity saves outright", () => {
    expect(effectsFor("save", "dexterity", ["Paralyzed"], 0).autoFail).toMatch(/Dexterity/);
    expect(effectsFor("save", "wisdom", ["Paralyzed"], 0).autoFail).toBeUndefined();
  });
  it("exhaustion takes 2 per level off d20 tests and 5 feet per level off speed", () => {
    expect(effectsFor("check", "strength", [], 3).penalty).toBe(-6);
    expect(effectsFor("damage", undefined, [], 3).penalty).toBe(0);
    expect(speedAfterExhaustion(30, 2)).toBe(20);
    expect(speedAfterExhaustion(30, 6)).toBe(0);
  });
  // PHB 2014 p.291: 1 disadvantage on ability checks, 2 speed halved, 3 disadvantage on attack rolls and saving
  // throws, 4 hit point maximum halved, 5 speed 0, 6 death. A 2014 character had the 2024 rule (audit 2026-12-24).
  it("2014 exhaustion: disadvantage by level, no number off the roll", () => {
    const fx = (kind: "check" | "attack" | "save", level: number) => effectsFor(kind, "strength", [], level, "2014");
    expect(fx("check", 1)).toMatchObject({ mode: "dis", penalty: 0 });
    expect(fx("attack", 1)).toMatchObject({ mode: "none", penalty: 0 });
    expect(fx("save", 2)).toMatchObject({ mode: "none", penalty: 0 });
    expect(fx("attack", 3)).toMatchObject({ mode: "dis", penalty: 0 });
    expect(fx("save", 3)).toMatchObject({ mode: "dis", penalty: 0 });
    expect(fx("check", 3).notes.join(" ")).toMatch(/Exhaustion 3: disadvantage/);
    // The 2024 rule is unchanged, and is the one used when no rules are named.
    expect(effectsFor("attack", undefined, [], 3, "2024")).toMatchObject({ mode: "none", penalty: -6 });
  });
  it("2014 exhaustion: speed halved from level 2 and 0 from level 5; 2024: 5 feet a level, on any speed", () => {
    expect([1, 2, 3, 4, 5].map((n) => speedAfterExhaustion(30, n, "2014"))).toEqual([30, 15, 15, 15, 0]);
    expect(speedAfterExhaustion(25, 2, "2014")).toBe(12);
    expect([1, 2, 5].map((n) => speedAfterExhaustion(60, n, "2024"))).toEqual([55, 50, 35]);
  });
  it("the words say what the level does under each rule set", () => {
    expect(exhaustionText(1, "2014")).toBe("Disadvantage on ability checks.");
    expect(exhaustionText(4, "2014")).toBe(
      "Disadvantage on ability checks, speed halved, disadvantage on attack rolls and saving throws, hit point maximum halved.",
    );
    expect(exhaustionText(5, "2014")).toMatch(/speed 0/);
    expect(exhaustionText(5, "2014")).not.toMatch(/d20|5 feet/);
    expect(exhaustionText(2, "2024")).toBe("−4 on d20 tests, −10 feet of speed.");
    expect(exhaustionText(6, "2014")).toBe("Level 6 is death.");
  });
  it("Grappled is speed 0 only under the 2014 rules", () => {
    // PHB 2014 p.290; the disadvantage on attacks against anyone but the grappler came with the 2024 rules.
    expect(effectsFor("attack", undefined, ["Grappled"], 0, "2014").notes.join(" ")).not.toMatch(/grappl/i);
    expect(effectsFor("attack", undefined, ["Grappled"], 0, "2024").notes.join(" ")).toMatch(/unless you attack the grappler/);
    expect(conditionText("Grappled", "2014")).toBe("Your speed is 0.");
    expect(conditionText("Grappled", "2024")).toMatch(/disadvantage/i);
    expect(conditionText("Poisoned", "2014")).toBe(conditionText("Poisoned", "2024"));
  });
});
