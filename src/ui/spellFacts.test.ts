import { expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { spellFacts } from "./spellFacts";

const reg = loadContentSet("", "srd");
const facts = (name: string, year: string) =>
  Object.fromEntries(spellFacts(reg.ofType("Spell").find((x) => x.name === name && x.source.includes(year))!));

it("a spell's card names its components, its material and that it is a ritual", () => {
  expect(facts("Identify", "2014")).toMatchObject({
    Level: "1",
    "Casting time": "1 minute or ritual",
    Range: "Touch",
    Components: "V, S, M (a pearl worth at least 100 gp and an owl feather)",
    Duration: "Instantaneous",
  });
  expect(facts("Cure Wounds", "2024").Components).toBe("V, S");
  expect(facts("Bless", "2014")["Casting time"]).toBe("Action");
  expect(facts("Bless", "2014").Duration).toBe("Concentration, up to 1 minute");
  expect(facts("Fire Bolt", "2024").Level).toBe("Cantrip");
});
