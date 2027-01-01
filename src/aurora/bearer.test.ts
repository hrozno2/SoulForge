/** What a free text in the details says of a character's alignment and faith (bearer.ts), and what it does not. */
import { describe, expect, it } from "vitest";
import { alignmentOf, bearerHas, bearerKey, faithsOf } from "./bearer";
import { newCharacter } from "./character";
import { meets, type ReqCtx } from "./requirements";

const who = (alignment: string, deity = "") => {
  const ch = newCharacter();
  return { ...ch, info: { ...ch.info, alignment, deity } };
};

describe("the alignment a text names", () => {
  it.each([
    ["Lawful Good", "lawful", "good"],
    [" lawful-good. ", "lawful", "good"],
    ["LG", "lawful", "good"],
    ["CE", "chaotic", "evil"],
    ["True Neutral", "neutral", "neutral"],
    ["Neutral", "neutral", "neutral"],
    ["neutral evil", "neutral", "evil"],
    ["Good", undefined, "good"],
    ["chaotic", "chaotic", undefined],
    ["", undefined, undefined],
    ["unaligned", undefined, undefined],
    ["good-ish", undefined, undefined],
    ["Good or Evil", undefined, undefined],
    ["not evil", undefined, undefined],
    ["constructor", undefined, undefined],
  ])("%j", (text, order, moral) => expect(alignmentOf(text)).toEqual({ ...(order ? { order } : {}), ...(moral ? { moral } : {}) }));

  it("answers the requirement ids of both content sets", () => {
    expect(bearerHas("ID_INTERNAL_ALIGNMENT_GOOD", who("Chaotic Good"))).toBe(true);
    expect(bearerHas("ID_INTERNAL_ALIGNMENT_GOOD", who("Good"))).toBe(true);
    expect(bearerHas("ID_INTERNAL_ALIGNMENT_EVIL", who("Chaotic Good"))).toBe(false);
    expect(bearerHas("ID_INTERNAL_ALIGNMENT_GOOD", who(""))).toBe(false);
    expect(bearerHas("ID_ALIGNMENT_LAWFUL_GOOD", who("LG"))).toBe(true);
    // One side of it is not the whole of it.
    expect(bearerHas("ID_ALIGNMENT_LAWFUL_GOOD", who("Good"))).toBe(false);
    expect(bearerHas("ID_ALIGNMENT_NEUTRAL", who("True Neutral"))).toBe(true);
    expect(bearerHas("ID_ALIGNMENT_NEUTRAL", who("Neutral Good"))).toBe(false);
    expect(bearerHas("ID_PROFICIENCY_SKILL_ARCANA", who("LG"))).toBeUndefined();
  });
});

describe("the gods a text names", () => {
  it.each([
    ["Thassa", true],
    ["thassa, god of the sea", true],
    ["Heliod and Thassa", true],
    ["Thassa (Theros)", true],
    ["Thassander", false],
    ["", false],
    ["None", false],
  ])("%j: %s", (text, yes) => expect(bearerHas("ID_INTERNAL_WORSHIPS_THASSA", who("", text))).toBe(yes));
  it("none at all from no faith", () => {
    for (const t of ["", "none", "No god", "N/A", undefined]) expect(faithsOf(t)).toEqual([]);
  });
});

it("what a kept level depends on does not move with a text that says the same", () => {
  expect(bearerKey(who("LG", "Thassa"))).toEqual(bearerKey(who("lawful good", "thassa")));
  expect(bearerKey(who("LG"))).not.toEqual(bearerKey(who("LE")));
});

it("one bar in a requirement means either, as two do", () => {
  const ctx = { hasId: (id: string) => id === "ID_C", hasType: () => false, level: 1, stat: () => 0 } as ReqCtx;
  for (const req of ["ID_A|ID_B|ID_C", "ID_A||ID_B||ID_C", "ID_C|ID_A"]) expect(meets(req, ctx), req).toBe(true);
  expect(meets("!(ID_A|ID_C)", ctx)).toBe(false);
  expect(meets("ID_A|ID_B", ctx)).toBe(false);
});
