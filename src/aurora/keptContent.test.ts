/**
 * No character is ever unrecoverable (Chris 2026-11-29). The content a character stands on is kept with it; with only
 * that, and whatever content is loaded now, the character works out to the same sheet as on the content it was built on.
 */
import "fake-indexeddb/auto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeCharacter } from "./character";
import { resolve } from "./engine";
import { makeBackup, restoreBackup } from "./backup";
import { newCharacter } from "./character";
import { isKeptContent, keptAsSource, keptContentOf, lacking, registryWithKept, withGone } from "./keptContent";
import { closeDb, keptStore, listCharacters, purgeTrashed, saveCharacterRecord, trashCharacter } from "./storage";
import { randomCharacter } from "./randomCharacter";
import { buildSheet } from "./sheet";
import { sheetFacts } from "../engine/migrateReport";
import { loadContentSet, loadTestContent } from "../engine/testContent";

const CACHE = process.env.SOULFORGE_RULES;

describe.skipIf(!CACHE)("a character with its content kept", () => {
  const files = readdirSync("fixtures/move").filter((f) => f.endsWith(".json"));
  it("works out the same with the content gone: on nothing else, and on 5e.tools alone", () => {
    const both = loadTestContent(CACHE!);
    const five = loadContentSet(CACHE!, "5etools");
    const sizes: number[] = [];
    for (const f of files) {
      const ch = normalizeCharacter(JSON.parse(readFileSync(join("fixtures/move", f), "utf8")));
      const r = resolve(ch, both);
      const kept = keptContentOf(r, "test");
      // As it is stored and read back.
      const back: unknown = JSON.parse(JSON.stringify(kept));
      expect(isKeptContent(back)).toBe(true);
      sizes.push(JSON.stringify(kept).length);
      expect(lacking(ch, five).length, `${f} stands on content 5e.tools alone lacks`).toBeGreaterThan(0);
      const before = buildSheet(r);
      for (const [where, loaded] of [
        ["nothing", undefined],
        ["5e.tools", five],
      ] as const) {
        const reg = registryWithKept(loaded, [back as typeof kept]);
        expect(lacking(ch, reg), `${f} on ${where}`).toEqual([]);
        const again = resolve(ch, reg);
        expect(sheetFacts(again, reg), `${f} on ${where}: what the sheet holds`).toEqual(sheetFacts(r, both));
        const sh = buildSheet(again);
        expect([sh.hp, sh.ac.value, sh.speed, sh.proficiency, sh.passivePerception], `${f} on ${where}`).toEqual([
          before.hp,
          before.ac.value,
          before.speed,
          before.proficiency,
          before.passivePerception,
        ]);
        expect(sh.abilities, `${f} on ${where}`).toEqual(before.abilities);
        expect(sh.skills, `${f} on ${where}`).toEqual(before.skills);
        expect(
          sh.attacks.map((a) => [a.name, a.bonus, a.damage]),
          `${f} on ${where}`,
        ).toEqual(before.attacks.map((a) => [a.name, a.bonus, a.damage]));
        expect(sh.features.map((x) => x.name).sort(), `${f} on ${where}`).toEqual(before.features.map((x) => x.name).sort());
      }
    }
    // Small enough to keep with every character: well under a megabyte each.
    if (existsSync(join(CACHE!, "engine"))) writeFileSync(join(CACHE!, "engine", "kept-sizes.txt"), sizes.join("\n"));
    expect(Math.max(...sizes)).toBeLessThan(3_000_000);
  }, 900_000);
});

// On the free rules, so everywhere: the same promise, and how the kept content is stored and carried.
describe("kept content on the free rules", () => {
  const reg = loadContentSet("", "srd");
  let seed = 7;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const FILTERS = { legacy: true, playtest: false, unusual: false, scifi: false };
  const made = [1, 5, 11, 20].map((level) => normalizeCharacter(JSON.parse(JSON.stringify(randomCharacter(reg, level, FILTERS, rng)))));

  it("a character works out the same on its kept content alone, with nothing loaded", () => {
    for (const ch of made) {
      const r = resolve(ch, reg);
      const kept = JSON.parse(JSON.stringify(keptContentOf(r, "test"))) as ReturnType<typeof keptContentOf>;
      const alone = registryWithKept(undefined, [kept]);
      expect(lacking(ch, alone)).toEqual([]);
      const again = resolve(ch, alone);
      expect(sheetFacts(again, alone)).toEqual(sheetFacts(r, reg));
      const [a, b] = [buildSheet(r), buildSheet(again)];
      expect([b.hp, b.ac.value, b.speed, b.abilities, b.skills]).toEqual([a.hp, a.ac.value, a.speed, a.abilities, a.skills]);
      expect(b.features.map((f) => [f.name, f.text])).toEqual(a.features.map((f) => [f.name, f.text]));
    }
  });

  it("is stored beside the character, carried by a backup with each element once, and gone when the character is deleted for good", async () => {
    const recs = made.slice(0, 2).map((data, i) => ({ id: `k${i}`, name: `K${i}`, summary: "", updated: 10 + i, data }));
    for (const rec of recs) {
      await saveCharacterRecord(rec);
      await keptStore.put(rec.id, keptContentOf(resolve(rec.data, reg), "test"));
    }
    expect([...(await keptStore.ids())].sort()).toEqual(["k0", "k1"]);
    const one = (await keptStore.get("k0"))!;
    const backup = await makeBackup();
    // Each element once: two characters share most of the rules they stand on.
    const both = one.elements.length + (await keptStore.get("k1"))!.elements.length;
    expect(backup.kept!.pool.length).toBeLessThan(both);
    // On another computer: the library is empty, the backup brings the characters and what they stand on.
    for (const rec of recs) {
      await trashCharacter(rec.id);
      await purgeTrashed(rec.id);
    }
    expect((await keptStore.ids()).size).toBe(0);
    await restoreBackup(JSON.parse(JSON.stringify(backup)), "replace");
    expect((await listCharacters()).map((r) => r.id).sort()).toEqual(["k0", "k1"]);
    expect((await keptStore.get("k0"))!.elements.map((e) => e.id)).toEqual(one.elements.map((e) => e.id));
    expect(await keptStore.get("nobody")).toBeUndefined();
    await closeDb();
  });

  // Chris 2026-11-29: the save file is system neutral and universally readable. One file: the character, the content
  // it stands on, and itself in plain words.
  it("an exported file needs nothing else: this app opens it on no content, and anyone can read it", async () => {
    const { characterFile, takeCarried } = await import("../ui/characterFile");
    const ch = made[2];
    const r = resolve(ch, reg);
    const sheet = buildSheet(r);
    const file = JSON.parse(JSON.stringify(characterFile(ch, reg, undefined, "test"))) as ReturnType<typeof characterFile>;
    // In plain words: no ids, only names, numbers and texts.
    const plain = file.readable!;
    expect(plain.level).toBe(sheet.level);
    expect(plain.classes.map((c) => c.name)).toEqual(ch.classes.map((c) => reg.get(c.classId)!.name));
    expect(plain.species).toBe(reg.get(ch.race!)!.name);
    expect(plain.hitPoints).toBe(sheet.hp);
    expect(plain.armorClass).toBe(sheet.ac.value);
    expect(Object.keys(plain.abilities)).toHaveLength(6);
    expect(plain.abilities.strength.score).toBe(sheet.abilities.find((a) => a.id === "strength")!.score);
    expect(plain.features.length).toBe(sheet.features.length);
    expect(plain.features.every((f) => f.name && !/^ID_/.test(f.name))).toBe(true);
    expect(plain.features.some((f) => f.text.length > 20)).toBe(true);
    expect(JSON.stringify(plain)).not.toMatch(/"ID_[A-Z0-9_]+"/);
    // Opened where nothing is loaded: the carried content is taken off the file and the character works out the same.
    const carried = takeCarried(file);
    expect("kept" in file || "readable" in file).toBe(false);
    expect(isKeptContent(carried.kept)).toBe(true);
    const alone = registryWithKept(undefined, [carried.kept as ReturnType<typeof keptContentOf>]);
    const again = resolve(normalizeCharacter(file), alone);
    expect(sheetFacts(again, alone)).toEqual(sheetFacts(r, reg));
    // A character whose content is gone and that kept nothing is still written, as it is.
    const lost = { ...ch, classes: [{ classId: "ID_GONE_CLASS", level: 3 }] };
    expect(characterFile(lost, reg, undefined, "test")).toEqual(lost);
    // With its content kept, it is whole again in the file.
    expect(characterFile(ch, undefined, file.kept ?? (carried.kept as never), "test").readable?.hitPoints).toBe(sheet.hp);
  });

  it("can be put back as a source of its own, which names the character", () => {
    const kept = keptContentOf(resolve(made[0], reg), "test");
    const back = keptAsSource("abc", "Ora", kept);
    expect(back.source.format).toBe("kept");
    expect(back.source.kind).toBe("local");
    expect(back.source.name).toBe("Kept with Ora");
    expect(back.source.tree.files).toEqual([back.file]);
    expect(isKeptContent(JSON.parse(back.text))).toBe(true);
    expect(isKeptContent({ elements: [{ name: "no id" }] })).toBe(false);
    expect(isKeptContent(null)).toBe(false);
    expect(newCharacter().classes).toEqual([]);
  });
});

// Found by clicking around (2026-12-07): a homebrew sword was deleted while a character carried it. The class, species
// and background were all still there, so the character counted as whole: the next save kept its content afresh,
// without the sword, and the inventory showed "ID_HB_WEAPON_…" where its name had been.
describe("a thing the character carries, whose content was removed", () => {
  const srd = loadContentSet("", "srd");
  const sword = srd.ofType("Weapon").find((e) => e.name === "Longsword")!;
  const blade = { ...sword, id: "ID_HB_WEAPON_TESTBLADE", name: "Test Blade", source: "My homebrew" };
  const withBlade = registryWithKept(srd, [{ version: "test", elements: [blade] }]);
  let seed = 11;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ch = normalizeCharacter(
    JSON.parse(JSON.stringify(randomCharacter(srd, 3, { legacy: true, playtest: false, unusual: false, scifi: false }, rng))),
  );
  ch.inventory.push({ uid: "blade", id: blade.id, qty: 1, equipped: true, attuned: false });
  const kept = keptContentOf(resolve(ch, withBlade), "test");

  it("is kept with it while it is loaded", () => {
    expect(kept.elements.find((e) => e.id === blade.id)?.name).toBe("Test Blade");
  });

  it("stays kept at every later save, though nothing loaded has it any more", () => {
    expect(lacking(ch, srd), "the character still counts as whole").toEqual([]);
    const later = keptContentOf(resolve(ch, srd), "test", kept);
    expect(later.elements.find((e) => e.id === blade.id)?.name).toBe("Test Blade");
    // And a save after that one.
    const last = keptContentOf(resolve(ch, srd), "test", later);
    expect(last.elements.find((e) => e.id === blade.id)?.name).toBe("Test Blade");
    // Nothing else is carried from before: what is loaded has the last word.
    expect(last.elements.length).toBe(keptContentOf(resolve(ch, srd), "test").elements.length + 1);
  });

  it("is read from what was kept: its name, and its attack on the sheet", () => {
    const reg = withGone(srd, ch, kept);
    expect(reg.get(blade.id)?.name).toBe("Test Blade");
    expect(buildSheet(resolve(ch, reg)).attacks.map((a) => a.name)).toContain("Test Blade");
    // It is the character's alone: nothing else of what was kept comes back, and with nothing gone the content is as loaded.
    expect(reg.all().length).toBe(srd.all().length + 1);
    ch.inventory.pop();
    expect(withGone(srd, ch, kept)).toBe(srd);
    ch.inventory.push({ uid: "blade", id: blade.id, qty: 1, equipped: true, attuned: false });
    expect(withGone(srd, ch, undefined)).toBe(srd);
  });
});
