/**
 * Whose count a cast is. A feature that gives a spell "once without a spell slot" has one count, and it sits on the
 * spell (Play's Cast button spends it). Found 2026-12-07: such features carried a second counter of their own, which
 * casting the spell never touched; and the 2014 invocations that cast "once using a warlock spell slot" were given a
 * cast that cost no slot.
 */
import { describe, expect, it } from "vitest";
import { applyTextUses } from "./textMechanics";
import type { AElement, ARule } from "./types";

const el = (name: string, text: string, rules: ARule[]): AElement =>
  ({
    id: `ID_TEST_${name.toUpperCase().replace(/\W+/g, "_")}`,
    name,
    type: "Feat",
    source: "Test",
    origin: "5etools",
    supports: [],
    description: `<p>${text}</p>`,
    compendiumHidden: false,
    setters: {},
    rules,
  }) as AElement;
const spell = (uses?: string): ARule =>
  ({ kind: "grant", type: "Spell", id: "ID_TEST_SPELL", spellcasting: "x", ...(uses ? { uses } : {}) }) as ARule;
const counter = (e: AElement) => e.rules.some((r) => r.kind === "stat" && r.bonus === "text uses");
const spellUses = (e: AElement) =>
  e.rules.find((r) => (r.kind === "grant" || r.kind === "select") && r.type === "Spell") as { uses?: string };

describe("one count for one cast", () => {
  it.each([
    [
      "2024 Magic Initiate",
      "You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest.",
    ],
    [
      "2014 Magic Initiate",
      "Using this feat, you can cast the spell once at its lowest level, and you must finish a long rest before you can cast it in this way again.",
    ],
    [
      "Telepathic",
      "You can cast the detect thoughts spell, requiring no spell slot or components, and you must finish a long rest before you can cast it this way again.",
    ],
    ["Aberrant Dragonmark", "Once you cast it, you must finish a short or long rest before you can cast it again through the mark."],
  ])("%s: the spell holds the count, the feature has none of its own", (name, text) => {
    const e = el(name, text, [spell("1/Long Rest")]);
    applyTextUses([e]);
    expect(counter(e)).toBe(false);
    expect(e.sheet?.usage).toBeUndefined();
    expect(spellUses(e).uses).toBe("1/Long Rest");
  });
  it("a set of spells the feature offers holds the count the same way", () => {
    const owner = el("Initiate", "You can cast it once without a spell slot, and regain it when you finish a long rest.", [
      { kind: "select", type: "Spell Set", name: "Initiate spells", supports: "set tag", number: 1 } as ARule,
    ]);
    const set = { ...el("Initiate: one", "", [spell("1/Long Rest")]), type: "Spell Set", supports: ["set tag"] };
    applyTextUses([owner, set]);
    expect(counter(owner)).toBe(false);
  });
  it("a cast that costs a slot and comes once a long rest: the feature counts it, the spell is cast with slots", () => {
    const e = el(
      "Bewitching Whispers",
      "You can cast compulsion once using a warlock spell slot. You can't do so again until you finish a long rest.",
      [spell("1/Long Rest")],
    );
    applyTextUses([e]);
    expect(counter(e)).toBe(true);
    expect(e.sheet?.usage).toMatch(/Long Rest/);
    expect(spellUses(e).uses).toBeUndefined();
  });
  it("a feature with limited uses and a spell that has none keeps its counter", () => {
    const e = el("Other", "You can use this trait once, and regain it when you finish a long rest.", [spell()]);
    applyTextUses([e]);
    expect(counter(e)).toBe(true);
  });
});
