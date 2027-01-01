/**
 * Storage and backups with damaged parts (F59, F60, F62, and what was left of finding 94): what can be read is never
 * lost with what cannot, and the player hears of it. In memory (fake-indexeddb), never the app's own storage.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { makeBackup, restoreBackup, restoreMessage, type BackupFile } from "./backup";
import { shownCardFacts } from "./cardFacts";
import { looksLikeCharacter, newCharacter, openCharacter } from "./character";
import { keptAsSource, keptDamageNote, readKept, withDamageNote, type KeptContent } from "./keptContent";
import { buildRegistry } from "./content";
import {
  closeDb,
  idbFileCache,
  keptStore,
  listCharacters,
  listTrash,
  metaStore,
  purgeTrashed,
  restoreTrashed,
  saveCharacterRecord,
  trashCharacter,
} from "./storage";

const rec = (id: string, updated = 100) => ({ id, name: id, summary: "", updated, data: { ...newCharacter(), name: id } });
const kept = (...ids: string[]) =>
  ({
    version: "t",
    elements: ids.map((id) => ({ id, name: id, type: "Feat", source: "Homebrew", supports: [], setters: {}, rules: [], description: id })),
  }) as unknown as KeptContent;
const keptIds = async (id: string) => (await keptStore.get(id))?.elements.map((e) => e.id);
const stored = (key: string) => metaStore.get<unknown[]>(key);

beforeEach(async () => {
  await closeDb();
  await new Promise((done, fail) => {
    const req = indexedDB.deleteDatabase("charforge");
    req.onsuccess = done;
    req.onerror = fail;
  });
});

describe("kept content with a damaged element (F59)", () => {
  it("keeps the elements that can be read and says how many could not", () => {
    const k = kept("A", "B");
    expect(readKept(k)).toEqual({ kept: k });
    expect(readKept(undefined)).toEqual({});
    const bad = readKept({ version: "t", elements: [k.elements[0], null, {}, "x", { id: 5 }, k.elements[1]] });
    expect(bad.kept?.elements.map((e) => e.id)).toEqual(["A", "B"]);
    expect(bad.damage).toMatch(/4 of its 6 parts could not be read/);
    for (const v of ["x", 5, {}, { elements: "none" }, { elements: [null] }])
      expect(readKept(v).damage, JSON.stringify(v)).toMatch(/none of it/);
  });

  it("a backup with a damaged element in the pool brings the rest back and names the character", async () => {
    for (const id of ["Ada", "Bo"]) {
      await saveCharacterRecord(rec(id));
      await keptStore.put(id, kept(id, `${id}2`));
    }
    const backup = JSON.parse(JSON.stringify(await makeBackup())) as BackupFile;
    backup.kept!.of.Ada.at.push(backup.kept!.pool.push({}) - 1, 999);
    for (const id of ["Ada", "Bo"]) {
      await trashCharacter(id);
      await purgeTrashed(id);
    }
    expect(await keptIds("Ada")).toBeUndefined();
    const r = await restoreBackup(backup);
    expect(r).toMatchObject({ added: 2, keptDamaged: ["Ada"] });
    expect(restoreMessage(r)).toContain("rules content kept with Ada");
    expect(await keptIds("Ada")).toEqual(["Ada", "Ada2"]);
    expect(await keptIds("Bo")).toEqual(["Bo", "Bo2"]);
  });

  it.each([null, "x", {}, { at: "x" }])("a backup whose entry for it is %j names the character too", async (entry) => {
    const backup = {
      app: "Soul Forge",
      kind: "backup",
      version: 1,
      created: 1,
      characters: [rec("Ada")],
      kept: { pool: [], of: { Ada: entry } },
    };
    const r = await restoreBackup(backup as unknown as BackupFile);
    expect(r).toMatchObject({ added: 1, keptDamaged: ["Ada"] });
  });

  it("a damaged element in storage leaves the others for the character and for the next backup", async () => {
    await saveCharacterRecord(rec("Bo"));
    await metaStore.put("kept:Bo", { version: "t", elements: [kept("A").elements[0], null, kept("B").elements[0]] });
    expect(await keptIds("Bo")).toEqual(["A", "B"]);
    expect((await keptStore.read("Bo")).damage).toMatch(/1 of its 3/);
    const named: string[] = [];
    const backup = await makeBackup((n) => named.push(n));
    expect(backup.kept!.of.Bo.at.length).toBe(2);
    expect(named).toEqual(["Bo"]);
  });

  it("kept content put back as a source loads what can be read of it, and says what cannot", async () => {
    const back = keptAsSource("Bo", "Bo", { version: "t", elements: [kept("A").elements[0], null as never] });
    await idbFileCache.put(back.file, back.text, back.source.url);
    const { reg, errors } = await buildRegistry([back.source as never]);
    expect(reg.get("A")?.name).toBe("A");
    expect(errors.join(" ")).toMatch(/Kept with Bo: 1 of its 2 parts/);
  });
});

describe("damage the player was told of and dismissed", () => {
  const broken = { version: "t", elements: [kept("A").elements[0], null, kept("B").elements[0]] };
  /** What opening the character does: the note joins its repair report when it has something new to say. */
  const open = async (report?: string) => {
    const { damage, told } = await keptStore.read("Bo");
    return withDamageNote(report, damage, told);
  };
  const note = keptDamageNote("1 of its 3 parts could not be read; the others are kept");

  it("is named once, beside what the report says already", async () => {
    await metaStore.put("kept:Bo", broken);
    expect(await open()).toBe(note);
    expect(await open("Strength was missing")).toBe(`${note}\n\nStrength was missing`);
    expect(await open(note)).toBe(note);
    await metaStore.put("kept:Bo", kept("A"));
    expect(await open()).toBeUndefined();
  });

  it("is not named again after the report was dismissed, and the record stays as it was", async () => {
    await saveCharacterRecord(rec("Bo"));
    await metaStore.put("kept:Bo", broken);
    await keptStore.dismissed("Bo", (await open())!);
    expect(await open()).toBeUndefined();
    expect(await open("Strength was missing")).toBe("Strength was missing");
    expect(await keptIds("Bo")).toEqual(["A", "B"]);
    expect(await metaStore.get("kept:Bo")).toEqual(broken);
    expect([...(await keptStore.ids())]).toEqual(["Bo"]);
    // A backup names it every time: the loss is in that file too.
    const named: string[] = [];
    const backup = await makeBackup((n) => named.push(n));
    expect([named, backup.kept!.of.Bo.at.length]).toEqual([["Bo"], 2]);
  });

  it("is named when it is other damage, or new damage after a good copy was kept", async () => {
    await metaStore.put("kept:Bo", broken);
    await keptStore.dismissed("Bo", note);
    await metaStore.put("kept:Bo", { ...broken, elements: [...broken.elements, {}] });
    expect(await open()).toMatch(/2 of its 4/);
    await keptStore.put("Bo", kept("A", "B"));
    await metaStore.put("kept:Bo", broken);
    expect(await open()).toBe(note);
  });

  it("is forgotten with a character deleted for good", async () => {
    await saveCharacterRecord(rec("Bo"));
    await metaStore.put("kept:Bo", broken);
    await keptStore.dismissed("Bo", note);
    await trashCharacter("Bo");
    await purgeTrashed("Bo");
    expect([await metaStore.get("kept:Bo"), await metaStore.get("told-kept:Bo")]).toEqual([undefined, undefined]);
  });

  it("a dismissed report that does not speak of it leaves it to be named", async () => {
    await metaStore.put("kept:Bo", broken);
    await keptStore.dismissed("Bo", "Strength was missing");
    expect(await open()).toBe(note);
  });
});

describe("what is kept for a deleted character (F60)", () => {
  it("a restored older copy does not write over what the newer deleted one stands on", async () => {
    await saveCharacterRecord(rec("y", 100));
    await keptStore.put("y", kept("Y1"));
    const backup = await makeBackup();
    await saveCharacterRecord(rec("y", 200));
    await keptStore.put("y", kept("Y1", "Y2"));
    await trashCharacter("y");
    await restoreBackup(backup);
    expect([(await listCharacters())[0].updated, await keptIds("y")]).toEqual([100, ["Y1"]]);
    await restoreTrashed("y");
    expect([(await listCharacters())[0].updated, await keptIds("y")]).toEqual([200, ["Y1", "Y2"]]);
    // The two changed places, each with its own; and back again.
    await restoreTrashed("y");
    expect([(await listCharacters())[0].updated, await keptIds("y")]).toEqual([100, ["Y1"]]);
  });

  it("nor for one deleted before what is kept went along with it", async () => {
    await saveCharacterRecord(rec("y", 100));
    await keptStore.put("y", kept("Y1"));
    const backup = await makeBackup();
    await trashCharacter("y");
    // As an older version left it: the entry, and what is kept under the id alone.
    await metaStore.put("trash", [{ rec: rec("y", 200), deleted: Date.now() }]);
    await metaStore.put("trashed-kept:y", undefined);
    await keptStore.put("y", kept("Y2"));
    await restoreBackup(backup);
    await restoreTrashed("y");
    expect([(await listCharacters())[0].updated, await keptIds("y")]).toEqual([200, ["Y2"]]);
  });

  it("goes with the deleted character when that is forgotten for good, and not before", async () => {
    await saveCharacterRecord(rec("y", 100));
    await keptStore.put("y", kept("Y1"));
    await trashCharacter("y");
    expect(await stored("trashed-kept:y")).toBeDefined();
    await purgeTrashed("y");
    expect([await stored("trashed-kept:y"), await keptIds("y")]).toEqual([undefined, undefined]);
  });
});

describe("a damaged entry in Recently deleted (F62)", () => {
  it.each([null, "x", {}, { rec: null, deleted: 5 }, { rec: { id: "q" }, deleted: 5 }])("%j is skipped, the rest works", async (bad) => {
    for (const id of ["Ada", "Bo", "Cy"]) await saveCharacterRecord(rec(id));
    await trashCharacter("Ada");
    await metaStore.put("trash", [bad, ...(await stored("trash"))!]);
    expect((await listTrash()).map((t) => t.rec.id)).toEqual(["Ada"]);
    await trashCharacter("Bo");
    await metaStore.put("trash", [bad, ...(await stored("trash"))!]);
    await restoreTrashed("Ada");
    await metaStore.put("trash", [bad, ...(await stored("trash"))!]);
    await purgeTrashed("Bo");
    await restoreBackup({ app: "Soul Forge", kind: "backup", version: 1, created: 1, characters: [rec("Di")] });
    expect((await listCharacters()).map((c) => c.id).sort()).toEqual(["Ada", "Cy", "Di"]);
    expect(await listTrash()).toEqual([]);
  });

  it("an entry that lost only its number or its date can still be restored", async () => {
    await metaStore.put("trash", [{ rec: { ...rec("Ada"), id: undefined }, deleted: "?" }]);
    const [t] = await listTrash();
    expect(t.rec.name).toBe("Ada");
    await restoreTrashed(t.rec.id);
    expect((await listCharacters()).map((c) => c.name)).toEqual(["Ada"]);
    expect(await listTrash()).toEqual([]);
  });

  it("a list that is no list is an empty one", async () => {
    await saveCharacterRecord(rec("Ada"));
    await metaStore.put("trash", "broken");
    expect(await listTrash()).toEqual([]);
    await trashCharacter("Ada");
    expect((await listTrash()).map((t) => t.rec.id)).toEqual(["Ada"]);
  });
});

describe("a character file with only its format number damaged", () => {
  it("is still a character, and the report says so", () => {
    const { version: _v, ...lost } = newCharacter();
    for (const raw of [lost, { ...lost, version: "2" }, { ...lost, version: null }]) {
      expect(looksLikeCharacter(raw)).toBe(true);
      expect(openCharacter(raw, "a file").repaired).toEqual(["the file's format"]);
    }
    for (const raw of [null, [], "x", {}, { version: 1, abilityBase: {}, selections: {} }, { name: "Ada" }])
      expect(looksLikeCharacter(raw)).toBe(false);
  });
});

// Q-table-7: the summary and card facts a backup carries stay as last saved also when the character was repaired. The
// card is worked out from the character itself wherever its content is loaded; what was last saved shows only without.
it("a repaired character's card is worked out afresh where its content is loaded", async () => {
  const { loadContentSet } = await import("../engine/testContent");
  const srd = loadContentSet("", "srd");

  const cls = srd.ofType("Class").find((c) => c.name === "Fighter")!;
  const old = {
    classes: "Fighter 3",
    firstClass: "Fighter",
    species: "",
    background: "",
    level: 3,
    hp: 28,
    ac: 10,
    speed: 30,
    abilities: [],
  };
  const data = { ...newCharacter(), classes: [{ classId: cls.id, level: "many" }] };
  const file = { app: "Soul Forge", kind: "backup", version: 1, created: 1, characters: [{ ...rec("Una"), data, card: old }] };
  expect((await restoreBackup(file as unknown as BackupFile)).repaired).toEqual(["Una"]);
  const una = (await listCharacters())[0];
  expect(shownCardFacts(una.data, srd, undefined, una.card)?.level).toBe(1);
  expect(shownCardFacts(una.data, undefined, undefined, una.card)?.level).toBe(3);
});
