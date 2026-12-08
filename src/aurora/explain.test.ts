import { describe, expect, it } from "vitest";
import { explainUnmet, type ReqCtx } from "./requirements";

const ctx = (stats: Record<string, number>, ids: string[] = [], level = 1): ReqCtx => ({
  hasId: (i) => ids.includes(i),
  hasType: () => false,
  level,
  stat: (s) => stats[s] ?? 0,
});

describe("explaining unmet requirements", () => {
  it("names only the failing parts", () => {
    expect(explainUnmet("[str:13],[cha:13]", ctx({ strength: 14, charisma: 10 }))).toBe("Needs Charisma 13");
    expect(explainUnmet("[str:13]||[dex:13]", ctx({ strength: 8, dexterity: 10 }))).toBe("Needs Strength 13 or Dexterity 13");
    expect(explainUnmet("[level:4]", ctx({}, [], 2))).toBe("Needs level 4");
    expect(explainUnmet("ID_WOTC_PHB_CLASS_FIGHTER", ctx({}), (id) => (id.endsWith("FIGHTER") ? "Fighter" : undefined))).toBe(
      "Needs Fighter",
    );
  });
  // Play-test, 2026-12-07: Archery read "Needs Fighting Style or Fighting Style or Fighting Style" (three classes'
  // features of one name).
  it("names a thing once", () => {
    expect(explainUnmet("ID_A||ID_B||ID_C", ctx({}), (id) => (id === "ID_C" ? "Pact Magic" : "Fighting Style"))).toBe(
      "Needs Fighting Style or Pact Magic",
    );
  });
  it("a long list names the first few and counts the rest", () => {
    expect(explainUnmet("ID_A||ID_B||ID_C||ID_D||ID_E||ID_F||ID_G", ctx({}), (id) => id.slice(3))).toBe(
      "Needs A, B, C, D or one of 3 others",
    );
  });
  it("what must not be had names what the character has of it", () => {
    expect(explainUnmet("!(ID_A||ID_B||ID_C)", ctx({}, ["ID_B"]), (id) => `Mark ${id.slice(3)}`)).toBe("Needs to be without Mark B");
    expect(explainUnmet("!ID_A", ctx({}, ["ID_A"]), () => "Heavy Armor")).toBe("Needs not having Heavy Armor");
  });
  it("says nothing when the requirement is met", () => {
    expect(explainUnmet("[str:13]", ctx({ strength: 13 }))).toBeUndefined();
    expect(explainUnmet(undefined, ctx({}))).toBeUndefined();
  });
});
