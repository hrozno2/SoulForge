/**
 * The names of Aurora's elements by id (elementNames.ts): made from the test cache with RULES_TIER=element-names, and
 * with them a character that has nothing else is rebuilt on 5e.tools: its class, species, background, levels, and
 * most of what it picked.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isAuroraElement } from "./auroraLeft";
import { normalizeCharacter } from "./character";
import { isElementNames, makeElementNames, namedStandIns, registryWithNames, type ElementNames } from "./elementNames";
import { resolve } from "./engine";
import { lacking } from "./keptContent";
import { moveAndCompare } from "../engine/migrateReport";
import { loadContentSet } from "../engine/testContent";

const CACHE = process.env.SOULFORGE_RULES;
const FILE = "public/element-names.json";

it.skipIf(!CACHE || process.env.RULES_TIER !== "element-names")("writes the index from the test cache", () => {
  const aurora = loadContentSet(CACHE!, "aurora");
  const names = makeElementNames(
    aurora
      .all()
      .filter(isAuroraElement)
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
  writeFileSync(FILE, JSON.stringify(names));
  expect(Object.keys(names.elements).length).toBeGreaterThan(10000);
});

describe("the index that ships", () => {
  const names = (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : undefined) as ElementNames | undefined;
  it("is there, holds names and no text, and knows the Player's Handbook's classes", () => {
    expect(isElementNames(names)).toBe(true);
    expect(names!.elements.ID_WOTC_PHB_CLASS_FIGHTER?.[0]).toBe("Fighter");
    expect(names!.types[names!.elements.ID_WOTC_PHB_CLASS_FIGHTER[1]]).toBe("Class");
    // Names only: nothing in it is longer than a title.
    expect(Math.max(...Object.values(names!.elements).map((e) => e[0].length))).toBeLessThan(160);
    // A name every object inherits finds nothing.
    expect(namedStandIns(names!, [{ ...normalizeCharacter({}), race: "__proto__" } as never], undefined)).toEqual([]);
  });

  it.skipIf(!CACHE)(
    "rebuilds each saved test character on 5e.tools from names alone: what it is, and most of what it picked",
    () => {
      const five = loadContentSet(CACHE!, "5etools");
      const both = loadContentSet(CACHE!, "both");
      let kept = 0,
        all = 0;
      for (const f of readdirSync("fixtures/move").filter((x) => x.endsWith(".json"))) {
        const ch = normalizeCharacter(JSON.parse(readFileSync(join("fixtures/move", f), "utf8")));
        const reg = registryWithNames(five, namedStandIns(names!, [ch], five));
        expect(lacking(ch, reg), `${f}: known by name`).toEqual([]);
        const res = moveAndCompare(ch, reg, five, [], { namesOnly: true });
        const moved = res.migration.ch;
        expect(lacking(moved, five), `${f}: rebuilt on 5e.tools`).toEqual([]);
        // What it is: the same classes at the same levels, species and background, as the full move gives them.
        const full = moveAndCompare(ch, both, five, []).migration.ch;
        expect(moved.classes, f).toEqual(full.classes);
        expect(moved.background, f).toBe(full.background);
        expect(moved.race, f).toBe(full.race);
        // What it picked: the names the full move ends with, as far as names alone bring them.
        const picks = (c: typeof moved) => new Set(resolve(c, five).slots.flatMap((s) => s.chosen.map((id) => five.get(id)?.name ?? id)));
        const [got, want] = [picks(moved), picks(full)];
        for (const n of want) {
          all++;
          if (got.has(n)) kept++;
        }
        expect(res.explained.join(" ")).toContain("Rebuilt from names alone");
      }
      // Most of the picks come across (the rest are listed for the player); this may only rise.
      expect(kept / all).toBeGreaterThan(0.85);
      writeFileSync(join(CACHE!, "engine", "names-only.txt"), `${kept} of ${all} picks kept from names alone`);
    },
    900_000,
  );
});
