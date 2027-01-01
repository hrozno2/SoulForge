import { describe, expect, it } from "vitest";
import {
  afterDeathSave,
  applyDamage,
  applyHealing,
  formKindsFor,
  hitDieHeal,
  isBeastForm,
  savesAfterDamage,
  statBlockHp,
  trackedHp,
} from "./hpModel";

describe("hit points", () => {
  it("takes temporary hit points first", () => {
    expect(applyDamage({ hp: 10, tempHp: 4 }, 6)).toMatchObject({ hp: 8, tempHp: 0 });
  });
  it("never goes below zero", () => {
    expect(applyDamage({ hp: 3, tempHp: 0 }, 9).hp).toBe(0);
  });
  it("wild shape absorbs damage and carries the rest over", () => {
    const s = applyDamage({ hp: 20, tempHp: 0, wildShape: { name: "Wolf", hp: 5, maxHp: 11 } }, 8);
    expect(s.wildShape).toBeUndefined();
    expect(s.hp).toBe(17);
  });
  it("keeps the form while it has hit points left", () => {
    expect(applyDamage({ hp: 20, tempHp: 0, wildShape: { name: "Wolf", hp: 11, maxHp: 11 } }, 4)).toMatchObject({
      hp: 20,
      wildShape: { hp: 7 },
    });
  });
  it("heals the form while shaped, the character otherwise", () => {
    expect(applyHealing({ hp: 5, tempHp: 0, wildShape: { name: "Wolf", hp: 2, maxHp: 11 } }, 20, 30).wildShape?.hp).toBe(11);
    expect(applyHealing({ hp: 5, tempHp: 0 }, 99, 30).hp).toBe(30);
  });
  it("reads stat block hit points and defaults trackers to full", () => {
    expect(statBlockHp("11 (2d8 + 2)")).toBe(11);
    expect(statBlockHp(undefined)).toBe(0);
    expect(trackedHp({}, "a", 9)).toBe(9);
    expect(trackedHp({ a: 4 }, "a", 9)).toBe(4);
  });

  it("leaves a 2024 Wild Shape (own hit points) alone: damage takes temporary, then real hit points, and never reverts it", () => {
    const ws = { name: "Wolf", hp: 0, maxHp: 0, ownHp: true };
    const s = applyDamage({ hp: 20, tempHp: 5, wildShape: ws }, 8);
    expect(s).toMatchObject({ hp: 17, tempHp: 0, wildShape: ws });
    expect(applyHealing({ hp: 17, tempHp: 0, wildShape: ws }, 2, 20)).toMatchObject({ hp: 19, wildShape: ws });
  });
});

describe("the kinds of form offered", () => {
  it("Wild Shape only for a character who has it", () => {
    expect(formKindsFor(false).map((k) => k.kind)).toEqual(["polymorph", "truepoly", "other"]);
    expect(formKindsFor(true).map((k) => k.kind)[0]).toBe("wildshape");
  });
  it("a form already taken as Wild Shape keeps its kind", () => {
    expect(formKindsFor(false, "wildshape").map((k) => k.kind)).toContain("wildshape");
  });
});

/** The rules of dying Play left to the player (audit 2026-12-24, finding 76): PHB p.197, PHB 2024 chapter 1. */
describe("death saves", () => {
  const none = { success: 0, fail: 0 };
  it("10 or higher is a success, lower a failure, a 1 two failures, a 20 one hit point back", () => {
    expect(afterDeathSave(none, 10, 10)).toEqual({ success: 1, fail: 0 });
    expect(afterDeathSave(none, 9, 10)).toEqual({ success: 1, fail: 0 }); // with a Ring of Protection
    expect(afterDeathSave(none, 1, 3)).toEqual({ success: 0, fail: 2 });
    expect(afterDeathSave({ success: 1, fail: 1 }, 9, 9)).toEqual({ success: 1, fail: 2 });
    expect(afterDeathSave({ success: 0, fail: 2 }, 1, 1)).toEqual({ success: 0, fail: 3 });
    expect(afterDeathSave({ success: 2, fail: 2 }, 20, 20)).toEqual({ success: 0, fail: 0, hp: 1 });
    expect(afterDeathSave(none, 18, 18, 18)).toMatchObject({ hp: 1 }); // the 2024 Champion's Defy Death
  });
  it("damage at 0 is a failure; the drop to 0 is none; a stable character starts again", () => {
    expect(savesAfterDamage({ hp: 0, tempHp: 0 }, 3, 20, { success: 1, fail: 1 })).toEqual({ success: 1, fail: 2 });
    expect(savesAfterDamage({ hp: 5, tempHp: 0 }, 8, 20, { success: 1, fail: 1 })).toEqual(none);
    expect(savesAfterDamage({ hp: 0, tempHp: 0 }, 1, 20, { success: 3, fail: 0 })).toEqual({ success: 0, fail: 1 });
    expect(savesAfterDamage({ hp: 9, tempHp: 0 }, 8, 20, none)).toEqual(none);
  });
  it("damage left over of the hit point maximum kills outright (12 of 12, 6 left, 18 damage)", () => {
    expect(savesAfterDamage({ hp: 6, tempHp: 0 }, 18, 12, none).fail).toBe(3);
    expect(savesAfterDamage({ hp: 6, tempHp: 0 }, 17, 12, none).fail).toBe(0);
    expect(savesAfterDamage({ hp: 6, tempHp: 5 }, 18, 12, none).fail).toBe(0);
    // A form's hit points take their part first.
    expect(savesAfterDamage({ hp: 6, tempHp: 0, wildShape: { name: "Wolf", hp: 11, maxHp: 11 } }, 18, 12, none).fail).toBe(0);
  });
  it("a hit die heals at least 0 in the 2014 rules, 1 in the 2024 ones", () => {
    expect(hitDieHeal(-1, "2014")).toBe(0);
    expect(hitDieHeal(-1, "2024")).toBe(1);
    expect(hitDieHeal(7, "2014")).toBe(7);
  });
});

it("beasts only: a beast, or a hand-made creature without a type, not converted content without one", () => {
  expect(isBeastForm({ origin: "5etools", setters: { type: { value: "beast" } } })).toBe(true);
  expect(isBeastForm({ origin: "5etools", setters: { type: { value: "dragon" } } })).toBe(false);
  expect(isBeastForm({ origin: "5etools", setters: {} })).toBe(false);
  expect(isBeastForm({ origin: "mine", setters: {} })).toBe(true);
});
