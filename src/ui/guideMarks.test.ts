/** The guide's scope: while it runs, the board's lists hold what the guide offers, and what is picked. */
import { afterEach, describe, expect, it } from "vitest";
import { guideScope, guideScoped, setGuideScope } from "./guideMarks";

afterEach(() => setGuideScope(null));

describe("the guide's lists", () => {
  const el = (id: string, type: string) => ({ id, type });
  const classes = [el("f24", "Class"), el("f14", "Class"), el("art", "Class")];
  it("hold what the guide offers, and what is already picked", () => {
    const offered = new Set(["f24"]);
    expect(guideScoped(classes, new Set(), offered).map((e) => e.id)).toEqual(["f24"]);
    expect(guideScoped(classes, new Set(["art"]), offered).map((e) => e.id)).toEqual(["f24", "art"]);
    // After "Show all options" the guide offers more, and so do the lists.
    expect(guideScoped(classes, new Set(), new Set(["f24", "art"])).map((e) => e.id)).toEqual(["f24", "art"]);
  });
  it("are left whole with the guide closed, with nothing the guide offers, or when not classes, species or backgrounds", () => {
    expect(guideScoped(classes, new Set(), null)).toBe(classes);
    expect(guideScoped(classes, new Set(), new Set(["other"]))).toBe(classes);
    const spells = [el("s", "Spell"), el("t", "Spell")];
    expect(guideScoped(spells, new Set(), new Set(["s"]))).toBe(spells);
  });
  it("the scope is set while the guide runs and gone when it closes", () => {
    setGuideScope(new Set(["a"]));
    expect(guideScope()?.has("a")).toBe(true);
    setGuideScope(null);
    expect(guideScope()).toBeNull();
  });
});
