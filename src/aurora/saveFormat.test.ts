/**
 * The save file's promise (Chris 2026-11-29): a character file is readable and understood by Soul Forge in every
 * version, old files included, and from now on by anything else. Three parts carry it: the character as saved
 * (`version` 2 since the first release; fields are only ever added), `kept` (the content it stands on) and `readable`
 * (itself in plain words, from which it can be built again).
 *
 * fixtures/saves holds files exactly as released versions wrote them. THEY ARE NEVER EDITED OR REMOVED: every later
 * version must open each of them. When the file gains something, a new golden file is added beside the old ones
 * (SAVE_GOLDEN=<name> writes one from the free rules), and this test goes on opening them all.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { autoFill } from "./autofill";
import { newCharacter, normalizeCharacter, openCharacter, sanitizeCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { isKeptContent, registryWithKept, type KeptContent } from "./keptContent";
import { randomCharacter } from "./randomCharacter";
import { isReadable, readableCharacter, type ReadableCharacter } from "./readable";
import { rebuildFromReadable } from "./rebuildFromReadable";
import { buildSheet } from "./sheet";
import { characterFile, takeCarried } from "../ui/characterFile";
import { sheetFacts } from "../engine/migrateReport";
import { loadContentSet } from "../engine/testContent";

const DIR = "fixtures/saves";
const reg = loadContentSet("", "srd");
const FILTERS = { legacy: true, playtest: false, unusual: false, scifi: false };
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

if (process.env.SAVE_GOLDEN) {
  it("writes a golden file", () => {
    const rng = seeded(20261129);
    const ch = normalizeCharacter(JSON.parse(JSON.stringify(randomCharacter(reg, 9, FILTERS, rng))));
    writeFileSync(
      join(DIR, `${process.env.SAVE_GOLDEN}.json`),
      JSON.stringify(characterFile({ ...ch, name: "Golden" }, reg, undefined, process.env.SAVE_GOLDEN!), null, 1),
    );
  });
}

describe("every character file a release ever wrote still opens", () => {
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith(".json")) : [];
  it("there are golden files, one at least with all three parts", () => {
    expect(files.length).toBeGreaterThan(1);
    expect(files.some((f) => "readable" in JSON.parse(readFileSync(join(DIR, f), "utf8")))).toBe(true);
  });
  it.each(files)("%s opens whole, with nothing repaired", (f) => {
    const file = JSON.parse(readFileSync(join(DIR, f), "utf8")) as Record<string, unknown>;
    const carried = takeCarried(file);
    const { character, repaired } = sanitizeCharacter(file);
    expect(repaired, f).toEqual([]);
    expect(character.version).toBe(2);
    if (!carried.kept) return; // a file from before the content was kept: read on the content it names (Aurora's)
    // With what it carries and nothing else, it works out to the numbers its own plain words state.
    expect(isKeptContent(carried.kept)).toBe(true);
    expect(isReadable(carried.readable)).toBe(true);
    const plain = carried.readable as ReadableCharacter;
    const alone = registryWithKept(undefined, [carried.kept as KeptContent]);
    const sh = buildSheet(resolve(character, alone));
    expect([sh.level, sh.hp, sh.ac.value, sh.speed, sh.proficiency]).toEqual([
      plain.level,
      plain.hitPoints,
      plain.armorClass,
      plain.speed,
      plain.proficiencyBonus,
    ]);
    for (const a of sh.abilities)
      expect([a.score, a.mod, a.save], `${f}: ${a.id}`).toEqual([
        plain.abilities[a.id].score,
        plain.abilities[a.id].modifier,
        plain.abilities[a.id].save,
      ]);
    expect(sh.features.map((x) => x.name)).toEqual(plain.features.map((x) => x.name));
  });
});

describe("a character can be built again from its plain words alone", () => {
  // Many, on several seeds: which characters a seed gives differs between Node versions (CI's found a Dagger that came
  // back as the other edition's, 2026-11-29), so no one sample is leaned on.
  const made = [31, 77, 1234, 9001].flatMap((seed) => {
    const rng = seeded(seed);
    return [1, 3, 5, 9, 13, 17, 20].map((level) =>
      normalizeCharacter(JSON.parse(JSON.stringify(randomCharacter(reg, level, FILTERS, rng)))),
    );
  });
  it("on the same content: what it is, what it chose and its numbers come back", () => {
    for (const ch of made) {
      const r = resolve(ch, reg);
      // As any outside reader would have it: the plain words, through a file.
      const plain = JSON.parse(JSON.stringify(readableCharacter(r))) as ReadableCharacter;
      const { character, notPlaced } = rebuildFromReadable(plain, reg);
      expect(notPlaced, plain.classes.map((c) => `${c.name} ${c.level}`).join("/")).toEqual([]);
      expect(character.classes).toEqual(ch.classes);
      expect([character.race, character.background]).toEqual([ch.race, ch.background]);
      const again = resolve(character, reg);
      const facts = (x: ReturnType<typeof sheetFacts>) => ({ ...x, gear: undefined });
      expect(facts(sheetFacts(again, reg))).toEqual(facts(sheetFacts(r, reg)));
      const [a, b] = [buildSheet(r), buildSheet(again)];
      expect([b.hp, b.abilities, b.skills]).toEqual([a.hp, a.abilities, a.skills]);
      expect(character.inventory.map((i) => [i.id, i.qty, i.equipped])).toEqual(ch.inventory.map((i) => [i.id, i.qty, i.equipped]));
    }
  });
  it("one ability raised by several feats comes back raised by each of them", () => {
    // Both improvements are named alike and hold the same words: the first place's pick, seen again each round, was
    // struck off the second place's list as well, and the increase was lost without a word (2026-12-30).
    const fighter = reg.ofType("Class").find((c) => c.name === "Fighter" && /5\.1/.test(c.source))!;
    const start = { ...newCharacter(), classes: [{ classId: fighter.id, level: 14 }] };
    const ch = autoFill(start, reg, (_slot, name) => (name === "Ability Score Improvement" ? 200 : /Strength/.test(name) ? 150 : 0));
    const strength = (c: Character) => buildSheet(resolve(c, reg)).abilities.find((a) => a.id === "strength")!.score;
    const r = resolve(ch, reg);
    expect(r.slots.filter((s) => s.chosen.some((id) => /^ID_5ET_ASI_2_str$/.test(id))).length).toBeGreaterThan(2);
    const { character, notPlaced } = rebuildFromReadable(JSON.parse(JSON.stringify(readableCharacter(r))) as ReadableCharacter, reg);
    expect(notPlaced).toEqual([]);
    expect(strength(character)).toBe(strength(ch));
  });
  it("plain words written by hand are taken as far as they go, and what has no place is named", () => {
    const { character, notPlaced } = rebuildFromReadable(
      {
        name: "By hand",
        classes: [
          { name: "Fighter", level: 3 },
          { name: "Chronomancer", level: 2 },
        ],
        species: "Human",
        background: "Soldier",
        gear: [{ name: "Moon-touched spoon", quantity: 2, text: "It glows." }],
      } as never,
      reg,
    );
    expect(character.name).toBe("By hand");
    expect(character.classes.map((c) => [reg.get(c.classId)!.name, c.level])).toEqual([["Fighter", 3]]);
    expect(reg.get(character.race!)!.name).toBe("Human");
    expect(notPlaced).toEqual(["class: Chronomancer 2"]);
    expect(character.inventory[0]).toMatchObject({ id: "", qty: 2, custom: { name: "Moon-touched spoon", description: "It glows." } });
  });
});

// On other content than it was made on: an Aurora-built character's plain words, built again on 5e.tools alone.
describe.skipIf(!process.env.SOULFORGE_RULES)("plain words carry a character to other content", () => {
  it("each saved test character comes back as the same classes and levels on 5e.tools, with most of its choices", () => {
    const cache = process.env.SOULFORGE_RULES!;
    const both = loadContentSet(cache, "both");
    const five = loadContentSet(cache, "5etools");
    let placed = 0,
      all = 0;
    for (const f of readdirSync("fixtures/move").filter((x) => x.endsWith(".json"))) {
      const ch = normalizeCharacter(JSON.parse(readFileSync(join("fixtures/move", f), "utf8")));
      const plain = JSON.parse(JSON.stringify(readableCharacter(resolve(ch, both)))) as ReadableCharacter;
      const { character, notPlaced } = rebuildFromReadable(plain, five);
      expect(
        character.classes.map((c) => [five.get(c.classId)!.name, c.level]),
        f,
      ).toEqual(plain.classes.map((c) => [c.name, c.level]));
      expect(character.background ? five.get(character.background)!.name : "", f).toBe(plain.background);
      const n = plain.choices.reduce((t, c) => t + c.picked.length, 0);
      all += n;
      placed += n - notPlaced.filter((x) => !/^(species|background|class):/.test(x)).length;
    }
    // What it is always comes across. Its choices only where both contents call a thing the same (Aurora's "Skill
    // Proficiency (Stealth)" is 5e.tools' "Stealth"): about two in five here, the rest named for the player. Matching
    // names more loosely was tried and put picks in wrong places on the content they came from, so it is exact.
    // (Between contents the move is the way: by id, kept content or the names index. Plain words are the last resort.)
    writeFileSync(join(cache, "engine", "plain-words.txt"), `${placed} of ${all} choices placed from plain words`);
    expect(placed / all).toBeGreaterThan(0.35);
  }, 900_000);
});

describe("a file from a newer Soul Forge", () => {
  it("is opened as far as this version understands it, says so, and keeps what it does not know", () => {
    const newer = { ...newCharacter(), name: "From the future", version: 3, somethingNew: { a: 1 } };
    const { character, repaired } = openCharacter(JSON.parse(JSON.stringify(newer)), "future.json");
    expect(character.name).toBe("From the future");
    expect(repaired).toEqual(["the file's format"]);
    expect(character.repairReport).toContain("saved by a newer Soul Forge (format 3)");
    expect((character as unknown as { somethingNew: unknown }).somethingNew).toEqual({ a: 1 });
  });
});
