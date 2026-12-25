/**
 * No character is ever unrecoverable (Chris 2026-11-29). The content a character stands on is kept with it; with only
 * that, and whatever content is loaded now, the character works out to the same sheet as on the content it was built on.
 */
import "fake-indexeddb/auto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { makeBackup, restoreBackup } from "./backup";
import { newCharacter } from "./character";
import {
  isKeptContent,
  keptAsSource,
  keptContentOf,
  keptMatters,
  lacking,
  registryWithKept,
  withGone,
  type KeptContent,
} from "./keptContent";
import { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import type { AElement } from "./types";
import { seeded } from "../engine/fuzzKit";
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

// Found by the audit of 2026-12-24 (90, 93): a book is removed, and the free rules have the character's class,
// species and background under the same ids, so it still counts as whole.
describe("a character of a removed book, on the free rules that have its class", () => {
  const srd = loadContentSet("", "srd");
  const stored = (k: KeptContent) => JSON.parse(JSON.stringify(k)) as KeptContent;
  const MONK = "ID_5ET_CLASS_PHB_MONK";
  const base = (id: string, type: string, rules: AElement["rules"]): AElement => ({
    ...srd.get(MONK)!,
    id,
    name: id,
    type,
    source: "Gone Book",
    supports: [],
    description: "",
    setters: {},
    multiclass: undefined,
    rules,
  });
  const gift = base("ID_5ET_TEST_GIFT", "Class Feature", [{ kind: "stat", name: "wisdom:save:proficiency", value: "1" } as never]);
  const option = base("ID_5ET_TEST_OPTION", "Class Feature", [{ kind: "grant", type: gift.type, id: gift.id } as never]);
  const other = base("ID_5ET_TEST_OTHER", "Class Feature", []);
  const choice = {
    kind: "select",
    type: "Class Feature",
    name: "Test choice",
    supports: `${option.id}|${other.id}`,
    number: 1,
    default: option.id,
  } as never;
  const bookMonk: AElement = { ...srd.get(MONK)!, source: "Player's Handbook (2014)", rules: [...srd.get(MONK)!.rules, choice] };
  const full = new ARegistry();
  full.addElements([...srd.all(), gift, option, other, bookMonk]);
  full.build();
  const ch = normalizeCharacter({ ...newCharacter(), classes: [{ classId: MONK, level: 5 }] });
  const names = (r: ReturnType<typeof resolve>) => r.active.map((a) => a.el.id).sort();

  it("keeps the default nobody picked, the choice's other options, and the class as the book had it", () => {
    const r = resolve(ch, full);
    expect(names(r)).toContain(gift.id);
    const kept = stored(keptContentOf(r, "test"));
    expect(kept.elements.map((e) => e.id)).toEqual(expect.arrayContaining([option.id, other.id, gift.id]));
    expect(lacking(ch, srd)).toEqual([]);
    for (const reg of [withGone(srd, ch, kept), registryWithKept(srd, [kept])]) {
      expect(names(resolve(ch, reg))).toEqual(names(r));
      // The next saves forget nothing either.
      const again = keptContentOf(resolve(ch, reg), "test", kept);
      expect(again.elements.map((e) => e.id).sort()).toEqual(kept.elements.map((e) => e.id).sort());
      expect(again.elements.find((e) => e.id === MONK)!.rules).toHaveLength(bookMonk.rules.length);
    }
    // Also a save made on the free rules alone, before the kept content was read into the page.
    const blind = keptContentOf(resolve(ch, srd), "test", kept);
    expect(names(resolve(ch, withGone(srd, ch, blind)))).toEqual(names(r));
  });

  it("the loaded book has the last word over what was kept, and free rules over free rules", () => {
    const kept = stored(keptContentOf(resolve(ch, full), "test"));
    const corrected = new ARegistry();
    corrected.addElements([...full.all(), { ...bookMonk, name: "Corrected Monk" }]);
    corrected.build();
    expect(withGone(corrected, ch, kept)).toBe(corrected);
    expect(registryWithKept(corrected, [kept]).get(MONK)!.name).toBe("Corrected Monk");
    expect(withGone(srd, ch, stored(keptContentOf(resolve(ch, srd), "test")))).toBe(srd);
  });

  it("says when the kept content has to be read", () => {
    expect(keptMatters(ch, full)).toBe("");
    expect(keptMatters(ch, srd)).not.toBe("");
    // A taken choice is named by its key: its owner is there, so nothing is missing.
    expect(keptMatters({ ...ch, taken: [`${MONK}#abc`] }, full)).toBe("");
    expect(keptMatters({ ...ch, race: "ID_GONE" }, full)).toBe("ID_GONE");
  });

  it("a damaged kept element leads nowhere and breaks nothing", () => {
    const kept = stored(keptContentOf(resolve(ch, full), "test"));
    for (const e of kept.elements) if (e.id === option.id) (e as { rules: unknown }).rules = [null, 5, { kind: "grant", id: 7 }];
    expect(() => resolve(ch, withGone(srd, ch, kept))).not.toThrow();
  });
});

describe.skipIf(!CACHE)("a 5e.tools character opened on the free rules", () => {
  const FILTERS = { legacy: true, playtest: false, unusual: false, scifi: false };
  const onKept = (ch: Character, five: ARegistry, srd: ARegistry) => {
    const r = resolve(ch, five);
    const kept = JSON.parse(JSON.stringify(keptContentOf(r, "test"))) as KeptContent;
    const reg = lacking(ch, srd).length ? registryWithKept(srd, [kept]) : withGone(srd, ch, kept);
    return { r, kept, reg, again: resolve(ch, reg) };
  };
  const shown = (r: ReturnType<typeof resolve>) => {
    const sh = buildSheet(r);
    return {
      numbers: [sh.hp, sh.ac.value, sh.speed, sh.abilities, sh.skills],
      attacks: sh.attacks.map((a) => [a.name, a.bonus, a.damage]),
      features: sh.features.map((f) => [f.name, f.text]),
      findings: checkCharacter(r, sh, []).map((f) => `${f.rule}: ${f.detail}`),
    };
  };
  const five = CACHE ? loadContentSet(CACHE, "5etools") : new ARegistry();
  const srd = loadContentSet("", "srd");
  const human = { raceId: "ID_5ET_RACE_PHB_HUMAN", backgroundId: "ID_5ET_BG_PHB_ACOLYTE" };

  it("a Gloom Stalker keeps Iron Mind's Wisdom saving throw, at this save and the next", () => {
    const made = randomCharacter(five, 7, FILTERS, seeded(11), { classId: "ID_5ET_CLASS_PHB_RANGER", ...human, prefer: ["Gloom Stalker"] });
    const ch = normalizeCharacter(JSON.parse(JSON.stringify(made)));
    const { r, kept, reg, again } = onKept(ch, five, srd);
    expect(lacking(ch, srd)).toEqual([]);
    const wis = (x: typeof r) => buildSheet(x).abilities.find((a) => a.id === "wisdom");
    expect(JSON.stringify(wis(r))).toMatch(/true/);
    expect(wis(again)).toEqual(wis(r));
    expect(shown(again)).toEqual(shown(r));
    const next = keptContentOf(again, "test", kept);
    expect(next.elements.map((e) => e.id).sort()).toEqual(kept.elements.map((e) => e.id).sort());
    expect(shown(resolve(ch, reg))).toEqual(shown(r));
  });

  it("a Monk keeps the optional class features of Tasha's", () => {
    const c = randomCharacter(five, 5, FILTERS, seeded(5), { classId: "ID_5ET_CLASS_PHB_MONK", ...human });
    const taken = [...(c.taken ?? [])];
    const selections = { ...c.selections };
    for (const s of resolve(c, five).slots)
      if (/optional class feature/i.test(s.rule.name ?? "")) {
        taken.push(s.key);
        selections[s.key] = [s.options.find((x) => !s.blocked.has(x.id))!.id];
      }
    const ch = normalizeCharacter(JSON.parse(JSON.stringify({ ...c, taken, selections })));
    const { r, again } = onKept(ch, five, srd);
    const has = buildSheet(again).features.map((f) => f.name);
    expect(has).toEqual(expect.arrayContaining(["Dedicated Weapon", "Focused Aim", "Ki-Fueled Attack", "Quickened Healing"]));
    expect(shown(again)).toEqual(shown(r));
  });

  it("every class of either edition works out the same", () => {
    const bad: string[] = [];
    for (const cls of five.ofType("Class").filter((c) => !/UA|Unearthed|playtest/i.test(c.source)))
      for (const level of [4, 9, 20]) {
        const made = randomCharacter(five, level, FILTERS, seeded(level * 31 + 1), { classId: cls.id });
        const { r, again } = onKept(normalizeCharacter(JSON.parse(JSON.stringify(made))), five, srd);
        const [a, b] = [shown(r), shown(again)];
        for (const k of Object.keys(a) as (keyof typeof a)[])
          if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) bad.push(`${cls.name} (${cls.source}) ${level}: ${k}`);
      }
    expect(bad).toEqual([]);
  }, 600_000);
});
