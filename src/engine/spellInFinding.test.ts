import { expect, it } from "vitest";
import { spellInFinding } from "./migrateReport";

/** The move's report matched a prepared spell with a wrong pick by its first word (review 2026-12, Q-spells-2). */
it("a finding names one spell, with or without its book", () => {
  expect(spellInFinding("Cleric: Shield of Faith")).toBe("shield of faith");
  expect(spellInFinding("Wizard: Shield (Player's Handbook)")).toBe("shield");
  expect(spellInFinding("Bard: False Life (Player's Handbook (2014))")).toBe("false life");
});
