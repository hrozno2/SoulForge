/**
 * The guided first character (Chris 2026-11-28): the player picks a class, a species and a background from the latest
 * Player's Handbook, each with a line that says what it is; "all options" adds the other official books and nothing
 * else. With only the free rules loaded, the list is theirs.
 */
import { describe, expect, it } from "vitest";
import { BookIndex, bookKind } from "./books";
import { ABILITY_IDS } from "./character";
import { GUIDE_CLASSES, GUIDE_LINES, guideLine, guideOptions, mainScore, recommendedScores, type GuideKind } from "./guide";
import { loadContentSet } from "../engine/testContent";

const KINDS: GuideKind[] = ["Class", "Race", "Background"];
const CACHE = process.env.SOULFORGE_RULES;

describe("the guide on the free rules", () => {
  const reg = loadContentSet("", "srd-5.2");
  const books = new BookIndex(reg);

  it("offers the free 2024 rules' options, each with a line of its own", () => {
    for (const kind of KINDS) {
      const few = guideOptions(reg, books, kind, false);
      expect(few.length, kind).toBeGreaterThan(0);
      for (const e of few) {
        expect(e.source, `${kind} ${e.name}`).toMatch(/^SRD 5\.2/);
        expect(GUIDE_LINES[kind][e.name], `${kind} ${e.name} has a line`).toBeTruthy();
        expect(guideLine(kind, e)).toBe(GUIDE_LINES[kind][e.name]);
      }
      expect(few.map((e) => e.name)).toEqual(few.map((e) => e.name).sort((a, b) => a.localeCompare(b)));
    }
    expect(guideOptions(reg, books, "Class", false).map((e) => e.name)).toEqual(GUIDE_CLASSES);
  });

  it("places the standard array for each class, every score once", () => {
    for (const c of GUIDE_CLASSES) {
      const s = recommendedScores(c)!;
      expect(Object.keys(s).sort()).toEqual([...ABILITY_IDS].sort());
      expect(Object.values(s).sort((a, b) => b - a)).toEqual([15, 14, 13, 12, 10, 8]);
      expect(s[mainScore(c)!]).toBe(15);
    }
    expect(recommendedScores("Wizard")!.intelligence).toBe(15);
    expect(recommendedScores("Nobody")).toBeUndefined();
    expect(mainScore(undefined)).toBeUndefined();
  });

  it("lines are short, and one sentence or two", () => {
    for (const kind of KINDS)
      for (const [name, line] of Object.entries(GUIDE_LINES[kind])) expect(line.length, name).toBeLessThanOrEqual(90);
  });
});

describe.skipIf(!CACHE)("the guide on every book", () => {
  const reg = CACHE ? loadContentSet(CACHE, "5etools") : undefined!;
  const books = CACHE ? new BookIndex(reg) : undefined!;

  it("offers the latest Player's Handbook only: 12 classes, 10 species, 16 backgrounds, each with a line", () => {
    const sizes = { Class: 12, Race: 10, Background: 16 };
    for (const kind of KINDS) {
      const few = guideOptions(reg, books, kind, false);
      expect(few.length, kind).toBe(sizes[kind]);
      for (const e of few) {
        expect(e.source).toBe("Player's Handbook (2024)");
        expect(GUIDE_LINES[kind][e.name], `${kind} ${e.name} has a line`).toBeTruthy();
      }
      // Every line belongs to an option: none is left over from a renamed one.
      expect(Object.keys(GUIDE_LINES[kind]).sort()).toEqual(few.map((e) => e.name).sort());
    }
  });

  it("with all options: every official book, one entry per name, never playtest, third-party or homebrew", () => {
    for (const kind of KINDS) {
      const few = guideOptions(reg, books, kind, false);
      const all = guideOptions(reg, books, kind, true);
      expect(all.length, kind).toBeGreaterThanOrEqual(few.length);
      for (const e of all) {
        const k = bookKind(books.info(e.source), e.source);
        expect(k === "official" || k === "setting", `${kind} ${e.name} (${e.source}: ${k})`).toBe(true);
        expect(e.source).not.toMatch(/unearthed arcana/i);
      }
      // The handbook's own version stands for its name.
      const byName = new Map(all.map((e) => [e.name, e]));
      for (const e of few) expect(byName.get(e.name)?.source, e.name).toBe("Player's Handbook (2024)");
      const keys = all.map((e) => e.name.toLowerCase().replace(/\s*\((?:20\d\d|legacy)\)\s*$/, ""));
      expect(new Set(keys).size).toBe(keys.length);
    }
    const artificer = guideOptions(reg, books, "Class", true).find((e) => e.name === "Artificer")!;
    expect(guideLine("Class", artificer)).toMatch(/magic/);
    // Another book's species has no line of the guide's: it is shown with its book's name, not with a rules sentence.
    const tortle = guideOptions(reg, books, "Race", true).find((e) => e.name === "Tortle")!;
    expect(guideLine("Race", tortle)).toBe("");
  });
});

describe("the standard array as first laid out", () => {
  it("puts a class's best number where the class needs it, and falls back to the abilities' order", async () => {
    const { standardArrayFor } = await import("./guide");
    expect(standardArrayFor("Wizard")).toMatchObject({ intelligence: 15, strength: 8 });
    expect(standardArrayFor("Fighter").strength).toBe(15);
    for (const c of ["Wizard", "Homebrew Class", undefined])
      expect(Object.values(standardArrayFor(c)).sort((a, b) => b - a)).toEqual([15, 14, 13, 12, 10, 8]);
    expect(standardArrayFor(undefined).strength).toBe(15);
  });
});
