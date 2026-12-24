import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import { isBackup, localDate, makeBackup, restoreBackup, restoreMessage, runAutoBackup, type BackupDisk, type BackupFile } from "./backup";
import { newCharacter } from "./character";
import {
  backupStore,
  closeDb,
  deleteCharacterRecord,
  keptStore,
  listCharacters,
  listTrash,
  purgeTrashed,
  restoreTrashed,
  saveCharacterRecord,
  trashCharacter,
} from "./storage";

const rec = (id: string, name: string, updated: number) => ({ id, name, summary: "", updated, data: { ...newCharacter(), name } });

describe("backups", () => {
  it("round-trips characters and never deletes anything on restore", async () => {
    await saveCharacterRecord(rec("a", "Ada", 100));
    await saveCharacterRecord(rec("b", "Bo", 100));
    const backup = await makeBackup();
    expect(isBackup(backup)).toBe(true);
    expect(backup.characters.map((c) => c.name).sort()).toEqual(["Ada", "Bo"]);

    await deleteCharacterRecord("a");
    await saveCharacterRecord(rec("b", "Bo (newer)", 500));
    const r = await restoreBackup(backup, "merge");
    expect(r).toEqual({ added: 1, updated: 0, kept: 1, skipped: 0, repaired: [] });
    const names = (await listCharacters()).map((c) => c.name).sort();
    expect(names).toEqual(["Ada", "Bo (newer)"]);

    const r2 = await restoreBackup(backup, "replace");
    expect(r2.updated).toBe(2);
    expect((await listCharacters()).map((c) => c.name).sort()).toEqual(["Ada", "Bo"]);
  });

  it("refuses files that are not backups", () => {
    expect(isBackup({ kind: "backup" })).toBe(false);
    expect(isBackup(null)).toBe(false);
  });

  it("makes one automatic backup a day and keeps a week", async () => {
    expect(await runAutoBackup(false)).toBeNull();
    const first = await runAutoBackup(true);
    expect(first).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await runAutoBackup(true)).toBeNull();
    for (let i = 1; i <= 9; i++) await backupStore.put(`2020-01-0${i}`, "{}");
    await backupStore.remove(first!);
    await runAutoBackup(true);
    expect((await backupStore.dates()).length).toBeLessThanOrEqual(7);
  });

  it("files a backup under the local date", () => {
    // Half past midnight on the 2nd, local time, whatever the zone: UTC's date may still be the 1st.
    expect(localDate(new Date(2026, 10, 2, 0, 30))).toBe("2026-11-02");
  });

  it("also writes today's backup as a file, once, and keeps two weeks of files", async () => {
    const files = new Map<string, string>();
    for (let i = 1; i <= 16; i++) files.set(`soul-forge-backup-2020-01-${String(i).padStart(2, "0")}.json`, "{}");
    files.set("notes.txt", "mine");
    const disk: BackupDisk = {
      write: async (n, t) => void files.set(n, t),
      names: async () => [...files.keys()],
      remove: async (n) => void files.delete(n),
    };
    await runAutoBackup(true, disk);
    const today = `soul-forge-backup-${localDate()}.json`;
    expect(isBackup(JSON.parse(files.get(today)!))).toBe(true);
    expect([...files.keys()].filter((n) => n.startsWith("soul-forge-backup-")).length).toBe(14);
    expect(files.has("soul-forge-backup-2020-01-01.json")).toBe(false);
    // Files that are not backups are never touched.
    expect(files.get("notes.txt")).toBe("mine");
    // oxlint-disable-next-line typescript/unbound-method -- a plain object's function, no `this`
    const write = vi.fn(disk.write);
    await runAutoBackup(true, { ...disk, write });
    expect(write).not.toHaveBeenCalled();
  });

  it("a disk that fails does not fail the backup", async () => {
    const errors: unknown[] = [];
    const disk: BackupDisk = {
      write: async () => {
        throw new Error("read-only");
      },
      names: async () => [],
      remove: async () => undefined,
    };
    await expect(runAutoBackup(true, disk, (e) => errors.push(e))).resolves.toBeNull();
    expect(errors.length).toBe(1);
  });

  // The audit's S3: an unreadable library read as empty, so a merge restore wrote older copies over newer ones.
  it("stops a restore when the library cannot be read, and reads again afterwards", async () => {
    await saveCharacterRecord(rec("n", "Newer here", 900));
    const backup = {
      app: "Soul Forge" as const,
      kind: "backup" as const,
      version: 1 as const,
      created: 1,
      characters: [rec("n", "Older in the file", 100)],
    };
    await closeDb();
    const spy = vi.spyOn(indexedDB, "open").mockImplementation(() => {
      const req = { error: new Error("storage broken") } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => (req.onerror as unknown as () => void)?.());
      return req;
    });
    await expect(listCharacters()).rejects.toThrow("storage broken");
    await expect(restoreBackup(backup, "merge")).rejects.toThrow("storage broken");
    spy.mockRestore();
    expect((await listCharacters()).find((c) => c.id === "n")?.name).toBe("Newer here");
  });

  // The audit of 2026-12-24 (finding 94): the first damaged entry stopped the restore with "Cannot read properties of
  // null (reading 'id')", or with IndexedDB's "Data provided to an operation does not meet requirements", and the
  // characters after it were never put back.
  const file = (characters: unknown[]): BackupFile =>
    ({ app: "Soul Forge", kind: "backup", version: 1, created: 1, characters }) as unknown as BackupFile;
  const names = async () => (await listCharacters()).map((c) => c.name);

  it("restores every readable character of a damaged backup, and counts the entries it left out", async () => {
    const damaged = file([
      rec("r1", "Rae", 100),
      null,
      { name: "noid", data: {} },
      "Fighter",
      { id: 7, name: "A number for an id", updated: 100, data: newCharacter() },
      { id: "r2", name: "Nothing in it", updated: 100, data: null },
      rec("r3", "Sol", 100),
    ]);
    const r = await restoreBackup(damaged, "merge");
    expect(r).toEqual({ added: 2, updated: 0, kept: 0, skipped: 5, repaired: [] });
    expect(await names()).toEqual(expect.arrayContaining(["Rae", "Sol"]));
    expect((await names()).some((n) => /noid|Nothing in it|A number/.test(n))).toBe(false);
    expect(restoreMessage(r)).toBe(
      "Library restored: 2 added, 0 updated, 0 already newer here. 5 entries of the file could not be read and were left out.",
    );
  });

  it("never writes an entry with nothing readable in it over a character that is here", async () => {
    await saveCharacterRecord(rec("r4", "Tam, whole", 100));
    const r = await restoreBackup(
      file([
        { id: "r4", name: "Tam", updated: 900, data: null },
        { id: "r4", name: "Tam", updated: 900, data: [] },
      ]),
      "replace",
    );
    expect(r).toEqual({ added: 0, updated: 0, kept: 0, skipped: 2, repaired: [] });
    expect((await listCharacters()).find((c) => c.id === "r4")?.name).toBe("Tam, whole");
  });

  it("a character with damaged parts comes back with its repair report, and the restore says whose", async () => {
    const r = await restoreBackup(
      file([{ id: "r5", name: "Una", summary: "", updated: 100, data: { ...newCharacter(), name: "Una", xp: "lots" } }]),
    );
    expect(r).toEqual({ added: 1, updated: 0, kept: 0, skipped: 0, repaired: ["Una"] });
    expect((await listCharacters()).find((c) => c.id === "r5")?.data.repairReport).toMatch(
      /Repair report: a library backup[\s\S]*Experience/,
    );
    expect(restoreMessage(r)).toBe(
      "Library restored: 1 added, 0 updated, 0 already newer here. Parts of Una could not be read: the repair report on Build says what, and where to put it right.",
    );
  });

  it("an entry whose age cannot be read is added when it is not here, and never replaces the copy that is", async () => {
    const aged = (name: string) => ({ id: "r6", name, updated: "yesterday", data: { ...newCharacter(), name } });
    expect(await restoreBackup(file([aged("Vee")]))).toEqual({ added: 1, updated: 0, kept: 0, skipped: 0, repaired: [] });
    const here = (await listCharacters()).find((c) => c.id === "r6")!;
    expect(here.name).toBe("Vee");
    expect(Number.isFinite(here.updated)).toBe(true);
    expect(await restoreBackup(file([aged("Vee, from the file")]))).toEqual({ added: 0, updated: 0, kept: 1, skipped: 0, repaired: [] });
    expect((await listCharacters()).find((c) => c.id === "r6")?.name).toBe("Vee");
    // A name or summary that is not text is read from the character itself.
    await restoreBackup(file([{ id: "r7", name: 5, summary: {}, updated: 100, data: { ...newCharacter(), name: "Wyn" } }]));
    expect((await listCharacters()).find((c) => c.id === "r7")).toMatchObject({ name: "Wyn", summary: "" });
  });

  it("a character that cannot be written is left out, and the ones after it are still restored", async () => {
    const unwritable = { id: "r8", name: "Xan", updated: 100, data: { ...newCharacter(), name: "Xan", cannotBeStored: () => 1 } };
    const r = await restoreBackup(file([unwritable, rec("r9", "Yul", 100)]));
    expect(r).toEqual({ added: 1, updated: 0, kept: 0, skipped: 0, repaired: [], unwritten: { names: ["Xan"], why: expect.any(String) } });
    expect(await names()).toContain("Yul");
    expect(await names()).not.toContain("Xan");
    expect(restoreMessage(r)).toMatch(/^Library restored: 1 added, 0 updated, 0 already newer here\. Not written here: Xan \(.+\)\.$/);
    // When nothing at all could be written the storage itself is at fault, and the restore says so in its own words.
    await expect(restoreBackup(file([{ ...unwritable, id: "r10" }]))).rejects.toThrow();
  });

  // Finding 96: a character deleted, then put back by a restore, was in the library and in "Recently deleted" at once;
  // deleting the entry there for good took the content kept for the character in the library with it.
  const kept = {
    version: "t",
    elements: [{ id: "ID_X", name: "X", type: "Feat", source: "A book", rules: [], supports: [], setters: {} }],
  };
  it("a character put back by a restore leaves Recently deleted, and keeps the content kept for it", async () => {
    await saveCharacterRecord(rec("z1", "Zed", 100));
    await keptStore.put("z1", kept as never);
    const backup = file([rec("z1", "Zed", 100)]);
    await trashCharacter("z1");
    expect((await listTrash()).map((t) => t.rec.id)).toContain("z1");
    await restoreBackup(backup, "merge");
    expect(await names()).toContain("Zed");
    expect((await listTrash()).map((t) => t.rec.id)).not.toContain("z1");
    await purgeTrashed("z1");
    expect(await names()).toContain("Zed");
    expect((await keptStore.get("z1"))?.elements.length).toBe(1);
  });

  it("a deleted copy newer than the one a restore put back stays restorable, and changes places with it", async () => {
    await saveCharacterRecord(rec("z2", "Zoe, older", 100));
    await keptStore.put("z2", kept as never);
    const backup = file([rec("z2", "Zoe, older", 100)]);
    await saveCharacterRecord(rec("z2", "Zoe, newer", 500));
    await trashCharacter("z2");
    await restoreBackup(backup, "merge");
    expect((await listCharacters()).find((c) => c.id === "z2")?.name).toBe("Zoe, older");
    expect((await listTrash()).find((t) => t.rec.id === "z2")?.rec.name).toBe("Zoe, newer");
    // Putting the deleted one back does not write over the one in the library: that one is the deleted one now.
    await restoreTrashed("z2");
    expect((await listCharacters()).find((c) => c.id === "z2")?.name).toBe("Zoe, newer");
    expect((await listTrash()).find((t) => t.rec.id === "z2")?.rec.name).toBe("Zoe, older");
    // Deleting the entry for good leaves the character in the library with what was kept for it.
    await purgeTrashed("z2");
    expect((await listTrash()).some((t) => t.rec.id === "z2")).toBe(false);
    expect((await listCharacters()).find((c) => c.id === "z2")?.name).toBe("Zoe, newer");
    expect((await keptStore.get("z2"))?.elements.length).toBe(1);
  });

  it("a character deleted for good takes what was kept for it along, as before", async () => {
    await saveCharacterRecord(rec("z3", "Zac", 100));
    await keptStore.put("z3", kept as never);
    await trashCharacter("z3");
    expect((await keptStore.get("z3"))?.elements.length).toBe(1);
    await purgeTrashed("z3");
    expect(await keptStore.get("z3")).toBeUndefined();
  });
});
