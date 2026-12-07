import { describe, expect, it } from "vitest";
import { parseRollInfo, scaleDamage, upcastOf } from "./rollInfo";

// 2026-12-07: every spell's chips were compared with what 5e.tools' data tags as its dice, saves and scaling
// (rollInfo.sweep.test.ts). These are the wordings the reader missed or misread, one spell for each.
const ctx = { spellDc: 15, proficiency: 3, mods: { dexterity: 2 } };
const dmg = (t: string) => parseRollInfo(t, ctx).damage;
const cast = (t: string, spellLevel: number, castLevel: number) => {
  const i = parseRollInfo(t, ctx);
  return i.damage.map((d) =>
    scaleDamage(d.expr, { cantrip: false, cantripScaling: false, characterLevel: 9, castLevel, spellLevel, upcast: upcastOf(i, d) }),
  );
};

describe("the wordings of damage", () => {
  it("damage equal to dice plus the spellcasting modifier (Spiritual Weapon, Flame Blade, Magic Stone)", () => {
    expect(dmg("On a hit, the target takes force damage equal to 1d8 + your spellcasting ability modifier.")).toEqual([
      { expr: "1d8+4", type: "force" },
    ]);
    expect(dmg("On a hit, the target takes Fire damage equal to 3d6 plus your spellcasting ability modifier.")).toEqual([
      { expr: "3d6+4", type: "fire" },
    ]);
    // No casting ability known here: the dice alone.
    expect(
      parseRollInfo("It takes bludgeoning damage equal to 1d6 + your spellcasting ability modifier.", { proficiency: 2, mods: {} }).damage,
    ).toEqual([{ expr: "1d6", type: "bludgeoning" }]);
  });
  it("a choice of damage types (Glyph of Warding, Forbiddance, Alter Self)", () => {
    expect(dmg("A creature takes 5d8 acid, cold, fire, lightning, or thunder damage on a failed saving throw.")).toEqual([
      { expr: "5d8", type: "acid, cold, fire, lightning, or thunder" },
    ]);
    expect(dmg("the creature takes 5d10 radiant or necrotic damage")).toEqual([{ expr: "5d10", type: "radiant or necrotic" }]);
    expect(dmg("the target takes 3d8 nonmagical bludgeoning damage")).toEqual([{ expr: "3d8", type: "bludgeoning" }]);
  });
  it("extra damage is the spell's own damage (Spirit Shroud), but not the dice a higher slot adds (Chaos Bolt)", () => {
    expect(dmg("any attack you make deals 1d8 extra damage when you hit a creature within 10 feet of you.")).toEqual([
      { expr: "1d8", type: "" },
    ]);
    expect(
      dmg(
        "On a hit, the target takes 2d8 + 1d6 damage. When you cast this spell using a spell slot of 2nd level or higher, each target takes 1d6 extra damage of the type rolled for each slot level above 1st.",
      ),
    ).toEqual([{ expr: "2d8+1d6", type: "" }]);
  });
  it("two kinds of damage in one sentence are two rolls (Ice Storm, Melf's Acid Arrow)", () => {
    expect(dmg("A creature takes 2d8 bludgeoning damage and 4d6 cold damage on a failed save, or half as much.")).toEqual([
      { expr: "2d8", type: "bludgeoning" },
      { expr: "4d6", type: "cold" },
    ]);
  });
  it("a base damage stated on its own (Delayed Blast Fireball)", () => {
    expect(dmg("The spell's base damage is 12d6, and the damage increases by 1d6 whenever your turn ends.")).toEqual([
      { expr: "12d6", type: "" },
    ]);
  });
});

describe("the wordings of a higher slot", () => {
  it("set steps, not a rise by level (Elemental Weapon)", () => {
    const old =
      "the weapon deals an extra 1d4 damage of the chosen type when it hits. When you cast this spell using a spell slot of 5th or 6th level, the bonus to attack rolls increases to +2 and the extra damage increases to 2d4. When you use a spell slot of 7th level or higher, the bonus increases to +3 and the extra damage increases to 3d4.";
    expect([3, 4, 5, 6, 7, 9].map((slot) => cast(old, 3, slot)[0])).toEqual(["1d4", "1d4", "2d4", "2d4", "3d4", "3d4"]);
    const now =
      "the weapon deals an extra 1d4 damage of the chosen type when it hits. If you use a level 5–6 spell slot, the bonus to attack rolls increases to +2, and the extra damage increases to 2d4. If you use a level 7+ spell slot, the bonus increases to +3, and the extra damage increases to 3d4.";
    expect([3, 4, 5, 6, 7, 9].map((slot) => cast(now, 3, slot)[0])).toEqual(["1d4", "1d4", "2d4", "2d4", "3d4", "3d4"]);
  });
  it("every two slot levels (2014 Spiritual Weapon, Flame Blade, Spirit Shroud)", () => {
    const t =
      "On a hit, the target takes 3d6 fire damage. When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for every two slot levels above 2nd.";
    expect(cast(t, 2, 3)).toEqual(["3d6"]);
    expect(cast(t, 2, 4)).toEqual(["4d6"]);
    expect(cast(t, 2, 7)).toEqual(["5d6"]);
  });
  it("'for each slot above the 2nd', 'an additional 1d6 ... for each slot level above', 'for each spell slot level above 3, ... increases by'", () => {
    expect(
      cast("taking 2d6 necrotic damage on a failed save. The damage increases by 1d6 for each slot above the 2nd, and more.", 2, 4),
    ).toEqual(["4d6"]);
    expect(
      cast(
        "it takes 1d6 fire damage from your trail of heat. The spell deals an additional 1d6 fire damage for each slot level above 3rd.",
        3,
        5,
      ),
    ).toEqual(["3d6"]);
    expect(
      cast(
        "On a hit, the target takes 1d6 Force damage. For each spell slot level above 3, the number of Temporary Hit Points increases by 5, and the damage of Venomous Bite increases by 1d6.",
        3,
        4,
      ),
    ).toEqual(["2d6"]);
  });
  it("two rolls raised apart, each by its own dice (Wall of Ice, Bigby's Hand)", () => {
    const wall =
      "On a failed save, the creature takes 10d6 cold damage. That creature takes 5d6 cold damage on a failed save. When you cast this spell using a spell slot of 7th level or higher, the damage the wall deals when it appears increases by 2d6, and the damage from passing through the sheet of frigid air increases by 1d6, for each slot level above 6th.";
    expect(cast(wall, 6, 7)).toEqual(["12d6", "6d6"]);
    const hand =
      "On a hit, the target takes 5d8 Force damage. The hand crushes it, dealing Bludgeoning damage to the target equal to 4d6 plus your spellcasting ability modifier. The damage of the Clenched Fist increases by 2d8 and the damage of the Grasping Hand increases by 2d6 for each spell slot level above 5.";
    expect(cast(hand, 5, 6)).toEqual(["7d8", "6d6+4"]);
  });
  it("dice of another size are added to their own term (Chaos Bolt: 2d8 + 1d6, one more d6 a level)", () => {
    const t =
      "On a hit, the target takes 2d8 + 1d6 damage. When you cast this spell using a spell slot of 2nd level or higher, each target takes 1d6 extra damage of the type rolled for each slot level above 1st.";
    expect(cast(t, 1, 3)).toEqual(["2d8+3d6"]);
  });
});

describe("saving throws and cantrips", () => {
  it("a save the text only gives advantage or a penalty on is not a save the spell asks (Haste, Slow, Beacon of Hope)", () => {
    expect(parseRollInfo("it has advantage on Dexterity saving throws", ctx).saves).toEqual([]);
    expect(parseRollInfo("You make Constitution saving throws with advantage.", ctx).saves).toEqual([]);
    expect(
      parseRollInfo(
        "Each target must succeed on a Wisdom saving throw. An affected target takes a -2 penalty to AC and Dexterity saving throws.",
        ctx,
      ).saves.map((s) => s.ability),
    ).toEqual(["Wisdom"]);
  });
  it("saves in the plural that the creatures do make (Bane)", () => {
    expect(
      parseRollInfo("Up to three creatures of your choice must make Charisma saving throws.", ctx).saves.map((s) => s.ability),
    ).toEqual(["Charisma"]);
  });
  it("Mind Sliver's dice rise with the character ('when you reach certain levels: 5th level (2d6)')", () => {
    const t =
      "The target must succeed on an Intelligence saving throw or take 1d6 psychic damage. This spell's damage increases by 1d6 when you reach certain levels: 5th level (2d6), 11th level (3d6), and 17th level (4d6).";
    const i = parseRollInfo(t, ctx);
    expect(
      i.damage.map((d) =>
        scaleDamage(d.expr, { cantrip: true, cantripScaling: i.cantripScaling, characterLevel: 11, castLevel: 0, spellLevel: 0 }),
      ),
    ).toEqual(["3d6"]);
  });
  it("a cantrip whose range, not its damage, grows is not scaled (2024 Spare the Dying)", () => {
    expect(parseRollInfo("The range doubles when you reach levels 5 (30 feet), 11 (60 feet), and 17 (120 feet).", ctx).cantripScaling).toBe(
      false,
    );
  });
});
