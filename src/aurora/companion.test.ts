import { describe, expect, it } from "vitest";
import { loadRegistry } from "./fixture";
import { companionHtml } from "./companion";
import { companionFill } from "../sheets/data";

const CONTENT = process.env.AURORA_FIXTURES_2014;

describe("companion stat blocks", () => {
  it("leaves plain text alone and drops unknown ids quietly", () => {
    expect(companionHtml("<p>Keen smell.</p>", undefined)).toBe("<p>Keen smell.</p>");
    expect(companionHtml("ID_NOT_THERE", undefined)).toBe("");
  });
});

describe.skipIf(!CONTENT)("companions from real content", () => {
  it("shows the traits and actions of a black bear by name, not by id", () => {
    const reg = loadRegistry(CONTENT!);
    const bear = reg.ofType("Companion").find((e) => e.name === "Black Bear");
    expect(bear).toBeTruthy();
    const html = companionHtml(bear!.setters.traits?.value, reg) + companionHtml(bear!.setters.actions?.value, reg);
    expect(html).not.toMatch(/ID_[A-Z]/);
    expect(html).toMatch(/Keen Smell/);
    expect(html).toMatch(/Multiattack/);
    const fill = companionFill(bear!, "Bruno", reg);
    expect(fill.traits).not.toMatch(/ID_[A-Z]/);
    expect(fill.actions.length).toBeGreaterThan(0);
  });
});

// Found by clicking around (2026-12-07): "Add a companion by hand" listed saddles, barding, feed and stabling.
describe("the mounts offered as a companion", () => {
  it("are mounts and vehicles, not the tack and services sold with them", async () => {
    const { loadContentSet } = await import("../engine/testContent");
    const { mountsToOffer } = await import("./companion");
    const reg = loadContentSet("", "srd");
    const names = mountsToOffer(reg).map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(["Cart", "Rowboat"]));
    expect(names.filter((n) => /saddle|bridle|barding|feed|stabling/i.test(n))).toEqual([]);
    // A mount the free rules have as a creature is offered as that, with its numbers, and not a second time as an
    // item (the bundle has the SRD's creatures since 2026-12-24; before, these three were listed as items).
    const creatures = reg.ofType("Companion").map((c) => c.name);
    for (const mount of ["Warhorse", "Camel", "Mastiff"]) {
      expect(creatures, mount).toContain(mount);
      expect(names, mount).not.toContain(mount);
    }
  });
});
