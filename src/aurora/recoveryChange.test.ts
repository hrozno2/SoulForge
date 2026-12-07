/**
 * A later feature that changes when an earlier one's uses come back. Found 2026-12-07 on a random Bard 7: Font of
 * Inspiration ("You now regain all your expended uses of Bardic Inspiration when you finish a Short or Long Rest") was
 * given a counter of its own, one use a short rest, and Bardic Inspiration still came back only on a long rest.
 */
import { describe, expect, it } from "vitest";
import { applyRecoveryChanges, applyTextUses, recoveryOfAnother } from "./textMechanics";
import type { AElement, ARule } from "./types";

const el = (id: string, name: string, text: string, rules: ARule[] = []): AElement =>
  ({
    id,
    name,
    type: "Class Feature",
    source: "Test",
    origin: "5etools",
    supports: [],
    description: `<p>${text}</p>`,
    compendiumHidden: false,
    setters: {},
    rules,
  }) as AElement;

const build = (later: string) => {
  const first = el(
    "ID_T_BARD_BARDIC_INSPIRATION_1",
    "Bardic Inspiration",
    "You can confer a Bardic Inspiration die a number of times equal to your Charisma modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.",
  );
  const font = el("ID_T_BARD_FONT_OF_INSPIRATION_5", "Font of Inspiration", later);
  const cls = {
    ...el("ID_T_CLASS_BARD", "Bard", "", [
      { kind: "grant", type: "Class Feature", id: first.id, level: 1 } as ARule,
      { kind: "grant", type: "Class Feature", id: font.id, level: 5 } as ARule,
    ]),
    type: "Class",
  } as AElement;
  const out = [cls, first, font];
  applyTextUses(out);
  applyRecoveryChanges(out);
  return { first, font };
};

describe("a later feature changes an earlier one's rest", () => {
  it.each([
    [
      "2024",
      "You now regain all your expended uses of Bardic Inspiration when you finish a Short or Long Rest. In addition, you can expend a spell slot (no action required) to regain one expended use of Bardic Inspiration.",
    ],
    [
      "2014",
      "Beginning when you reach 5th level, you regain all of your expended uses of Bardic Inspiration when you finish a short or long rest.",
    ],
  ])("%s Font of Inspiration has no counter, and Bardic Inspiration returns on a short rest from level 5", (_n, text) => {
    const { first, font } = build(text);
    expect(font.rules.some((r) => r.kind === "stat" && /:uses$/.test(r.name))).toBe(false);
    expect(font.sheet?.usage).toBeUndefined();
    expect(first.sheet?.usage).toMatch(/\/Long Rest$/);
    const at5 = first.sheet?.descriptions.find((d) => d.level === 5);
    expect(at5?.usage).toMatch(/^\{\{bardic inspiration:uses\}\}\/Short Rest$/);
    expect(at5?.text).toBe(first.sheet?.descriptions.find((d) => d.level === undefined)?.text ?? first.description);
  });

  it("reads the feature named and its rest", () => {
    expect(
      recoveryOfAnother(
        "You regain all expended uses of your Warding Flare when you finish a Short or Long Rest.",
        "Improved Warding Flare",
      ),
    ).toEqual({ feature: "Warding Flare", rest: "Short Rest", sentence: expect.any(String) });
    expect(
      recoveryOfAnother(
        "When you finish a Short Rest, you regain all expended uses of your Flash of Genius if you have Attunement to at least one magic item.",
        "Magic Item Savant",
      )?.feature,
    ).toBe("Flash of Genius");
  });

  it("leaves a feature that speaks of its own uses, or of no rest, alone", () => {
    expect(recoveryOfAnother("You regain all expended uses of it when you finish a long rest.", "X")).toBeUndefined();
    // Persistent Rage: its own once a long rest, and Rage's rest does not change.
    const t =
      "When you roll Initiative, you can regain all expended uses of Rage. After you regain uses of Rage in this way, you can't do so again until you finish a Long Rest.";
    expect(recoveryOfAnother(t, "Persistent Rage")).toBeUndefined();
    const rage = el("ID_T_PERSISTENT_RAGE_15", "Persistent Rage", t);
    applyTextUses([rage]);
    expect(rage.sheet?.usage).toBe("{{persistent rage:uses}}/Long Rest");
  });
});
