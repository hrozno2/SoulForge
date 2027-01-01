/** The counters of a feature: reading a usage line, a second limit, a pool two classes share, and their keys. */
import { describe, expect, it } from "vitest";
import { countersOf, mapUseKey, parseUsage, spentOf, usageText, useKeyId, withSpent } from "./counters";

describe("reading a usage line", () => {
  it.each([
    ["2/Long Rest", 2, "Long Rest"],
    ["3/Long Rest (one on a Short Rest)", 3, "Long Rest (one on a Short Rest)"],
    ["1/1d4 Long Rests", 1, "1d4 Long Rests"],
    ["4/Dawn (regains 1d4)", 4, "Dawn (regains 1d4)"],
    ["4d6/Long Rest", 4, "Long Rest"],
    ["25 HP/Long Rest", 25, "Long Rest"],
    ["1/Turn — 2/Long Rest", 2, "Long Rest"],
    ["5 Focus Points — 1/Long Rest", 1, "Long Rest"],
    ["2/Long Rest.", 2, "Long Rest"],
  ])("%s", (usage, max, when) => {
    expect(parseUsage(usage)).toEqual({ max, when });
  });
  it.each([
    "1/Turn",
    "1/Round",
    "1/Turn — Psionic Energy Die",
    "Unlimited",
    "Channel Divinity",
    "0/Long Rest",
    "2 infused items",
    "",
    undefined,
  ])("nothing to count in %s", (usage) => {
    expect(parseUsage(usage)).toBeUndefined();
  });
});

const boon = {
  id: "BOON",
  usage: "1/Long Rest",
  usageLabel: "Last Stand",
  more: [{ label: "Recover Vitality", usage: "10/Long Rest" }],
};

describe("a feature's counters", () => {
  it("keeps the main limit under the feature's id, as older saves have it", () => {
    expect(countersOf(boon).map((c) => [c.key, c.label, c.max])).toEqual([
      ["BOON", "Last Stand", 1],
      ["BOON#2", "Recover Vitality", 10],
    ]);
    expect(countersOf({ id: "RAGE", usage: "2/Long Rest" })).toEqual([
      { key: "RAGE", keys: ["RAGE"], max: 2, when: "Long Rest", usage: "2/Long Rest" },
    ]);
    expect(countersOf({ id: "X" })).toEqual([]);
  });
  it("words both limits", () => {
    expect(usageText(boon)).toBe("Last Stand 1/Long Rest; Recover Vitality 10/Long Rest");
    expect(usageText({ usage: "2/Long Rest" })).toBe("2/Long Rest");
    expect(usageText({})).toBe("");
  });
  it("counts each limit apart", () => {
    const [stand, dice] = countersOf(boon);
    const play = withSpent({ featureUses: { BOON: 1, OTHER: 2 } }, dice, 3);
    expect(play.featureUses).toEqual({ BOON: 1, OTHER: 2, "BOON#2": 3 });
    expect([spentOf(play, stand), spentOf(play, dice)]).toEqual([1, 3]);
    expect(withSpent(play, stand, 0).featureUses).toEqual({ OTHER: 2, "BOON#2": 3 });
  });
  it("a pool two classes share is the sum of both keys, and is kept under the first", () => {
    const [pool] = countersOf({ id: "C", usage: "2/Short Rest", sharedKeys: ["C", "P"] });
    const spent = (featureUses: Record<string, number>) => spentOf({ featureUses }, pool);
    expect([spent({ C: 1 }), spent({ P: 1 }), spent({ C: 1, P: 1 }), spent({ C: 2, P: 2 }), spent({})]).toEqual([1, 1, 2, 2, 0]);
    expect(withSpent({ featureUses: { P: 1 } }, pool, 2).featureUses).toEqual({ C: 2 });
  });
});

describe("keys", () => {
  it("name their element, and follow it to another id", () => {
    expect(["A", "A#2", "spell:B"].map(useKeyId)).toEqual(["A", "A", "B"]);
    expect(["A", "A#2", "spell:B"].map((k) => mapUseKey(k, (id) => `NEW_${id}`))).toEqual(["NEW_A", "NEW_A#2", "spell:NEW_B"]);
  });
});
