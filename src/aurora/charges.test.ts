/**
 * A thing a feature makes that holds charges (the Artificer's Radiant Weapon infusion: "The weapon has 4 charges. ...
 * The weapon regains 1d4 expended charges daily at dawn."). It read "1/Dawn": one use, all back at dawn.
 */
import { describe, expect, it } from "vitest";
import { recoveryFromText, usesFromText } from "./textMechanics";

const RADIANT =
  "This magic weapon grants a +1 bonus to attack and damage rolls made with it. The weapon has 4 charges. As a reaction immediately after being hit by an attack, the wielder can expend 1 charge and cause the attacker to be blinded. The weapon regains 1d4 expended charges daily at dawn.";

describe("charges a feature's item holds", () => {
  it("the number of charges is the count", () => {
    expect(usesFromText(RADIANT)).toBe("4");
    expect(usesFromText("The wand has 3 charges and regains all expended charges daily at dawn.")).toBe("3");
  });
  it("the recovery says how many come back", () => {
    expect(recoveryFromText(RADIANT)).toBe("Dawn (regains 1d4)");
    expect(recoveryFromText("The wand has 3 charges and regains all expended charges daily at dawn.")).toBe("Dawn");
  });
  it("a sentence about charges of something else gives no count", () => {
    expect(usesFromText("You can expend 1 charge from a magic item you hold.")).toBeUndefined();
  });
});
