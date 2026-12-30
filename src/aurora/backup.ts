/** Backing up and restoring every character, by hand or automatically once a day. */
import { keptCardFacts } from "./cardFacts";
import { openCharacter, type Character } from "./character";
import { readKept } from "./keptContent";
import { backupStore, keptStore, listCharacters, saveCharacterRecord, untrash, type CharacterRecord } from "./storage";

export interface BackupFile {
  app: "Soul Forge";
  kind: "backup";
  version: 1;
  created: number;
  characters: { id: string; name: string; summary: string; updated: number; data: Character; card?: unknown }[];
  /**
   * The content the characters stand on (src/aurora/keptContent.ts), each element once: `pool`, and for each
   * character the places of its elements in it. A backup read on a computer without that content can still be read.
   */
  kept?: { pool: unknown[]; of: Record<string, { version: string; at: number[] }> };
}

/** Settings worth carrying along. Anything that holds a key or password is left out. */
const SETTING_KEYS = ["charforge.settings", "charforge.theme"];

/**
 * `onDamage` hears of a character whose kept content is damaged where it is stored: the readable part of it is in the
 * backup, and the character itself is whole.
 */
export async function makeBackup(onDamage?: (name: string) => void): Promise<BackupFile> {
  const list = await listCharacters();
  const pool: unknown[] = [];
  const place = new Map<string, number>();
  const of: Record<string, { version: string; at: number[] }> = {};
  for (const c of list) {
    const { kept, damage } = await keptStore.read(c.id);
    if (damage) onDamage?.(c.name || "an unnamed character");
    if (!kept) continue;
    of[c.id] = {
      version: kept.version,
      at: kept.elements.map((el) => {
        const text = JSON.stringify(el);
        const key = `${el.id}|${text.length}|${text.slice(-64)}`;
        if (!place.has(key)) place.set(key, pool.push(el) - 1);
        return place.get(key)!;
      }),
    };
  }
  return {
    ...(pool.length ? { kept: { pool, of } } : {}),
    app: "Soul Forge",
    kind: "backup",
    version: 1,
    created: Date.now(),
    characters: list.map((c) => ({ id: c.id, name: c.name, summary: c.summary, updated: c.updated, data: c.data, card: c.card })),
  };
}

export function isBackup(v: unknown): v is BackupFile {
  const b = v as BackupFile;
  return !!b && b.app === "Soul Forge" && b.kind === "backup" && Array.isArray(b.characters);
}

export interface RestoreResult {
  added: number;
  updated: number;
  kept: number;
  /** Entries of the file that are no character (not an object, no id, nothing in it): left out. */
  skipped: number;
  /** The characters that had damaged parts, by name: each came back with its repair report (src/aurora/character.ts). */
  repaired: string[];
  /** The characters whose kept rules content was damaged in the file, by name: what could be read of it is back. Absent when none. */
  keptDamaged?: string[];
  /** The characters that could not be written here, by name, and why (the first error). Absent when all were. */
  unwritten?: { names: string[]; why: string };
}

type Entry = { id: string; name?: unknown; summary?: unknown; updated?: unknown; data: object; card?: unknown };
/** An entry of a backup that is a character: it says which (a text id) and holds something. */
const isEntry = (c: unknown): c is Entry => {
  const e = c as Entry | null;
  return (
    !!e && typeof e === "object" && typeof e.id === "string" && !!e.id && !!e.data && typeof e.data === "object" && !Array.isArray(e.data)
  );
};

/**
 * Puts a backup's characters back. With "merge" a character already here is replaced only if the backup's copy is
 * newer; with "replace" every backed-up character overwrites its copy. Nothing is ever deleted.
 *
 * Every readable character is put back, whatever else is in the file (the audit of 2026-12-24: the first entry that
 * was null, or had no id, stopped the restore, and the characters after it never came back): an entry that is no
 * character is left out and counted, a character with damaged parts comes back repaired with its repair report, and
 * one that cannot be written does not stop the ones after it. A library that cannot be read at all still stops it
 * (the audit's S3), and so does a storage that takes nothing.
 */
export async function restoreBackup(file: BackupFile, mode: "merge" | "replace" = "merge"): Promise<RestoreResult> {
  const here = new Map((await listCharacters()).map((c) => [c.id, c] as const));
  const out: RestoreResult = { added: 0, updated: 0, kept: 0, skipped: 0, repaired: [] };
  let failed: unknown;
  for (const c of file.characters as unknown[]) {
    if (!isEntry(c)) {
      out.skipped++;
      continue;
    }
    const existing = here.get(c.id);
    const age = typeof c.updated === "number" && Number.isFinite(c.updated) ? c.updated : undefined;
    // An entry whose age cannot be read is not known to be newer: the copy that is here stays.
    if (existing && mode === "merge" && (age === undefined || existing.updated >= age)) {
      out.kept++;
      continue;
    }
    const { character, repaired } = openCharacter(c.data, "a library backup");
    const rec: CharacterRecord = {
      id: c.id,
      name: typeof c.name === "string" ? c.name : character.name,
      summary: typeof c.summary === "string" ? c.summary : "",
      updated: mode === "replace" || age === undefined ? Date.now() : age,
      data: character,
      card: keptCardFacts(c.card) ?? undefined,
    };
    try {
      await saveCharacterRecord(rec);
    } catch (e) {
      failed ??= e;
      (out.unwritten ??= { names: [], why: ((e as Error)?.message || String(e)).replace(/\.$/, "") }).names.push(
        rec.name || "an unnamed character",
      );
      continue;
    }
    // Back in the library, it is no longer deleted (unless the deleted copy is the newer one: src/aurora/storage.ts).
    // Before what is kept for it is written: a newer deleted copy keeps its own.
    if (age !== undefined) await untrash(c.id, age).catch(() => undefined);
    const k: unknown = file.kept?.of?.[c.id];
    if (k !== undefined) {
      const { version, at } = (k ?? {}) as { version?: unknown; at?: unknown };
      const pool: unknown[] = Array.isArray(file.kept?.pool) ? file.kept.pool : [];
      const { kept, damage } = readKept(Array.isArray(at) ? { version, elements: at.map((i) => pool[Number(i)]) } : "not readable");
      if (kept?.elements.length) await keptStore.put(c.id, kept);
      if (damage) (out.keptDamaged ??= []).push(rec.name || "an unnamed character");
    }
    if (repaired.length) out.repaired.push(rec.name || "an unnamed character");
    if (existing) out.updated++;
    else out.added++;
  }
  // Nothing was written and a write failed: the storage itself is at fault, and says so in its own words.
  if (failed !== undefined && !out.added && !out.updated) throw failed;
  return out;
}

/** What a restore did, for the player: the counts, and whatever of the file did not come back whole. */
export function restoreMessage(r: RestoreResult): string {
  const listed = (names: string[]) =>
    names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
  const out = [`Library restored: ${r.added} added, ${r.updated} updated, ${r.kept} already newer here.`];
  if (r.skipped)
    out.push(
      `${r.skipped} ${r.skipped === 1 ? "entry of the file could not be read and was" : "entries of the file could not be read and were"} left out.`,
    );
  if (r.unwritten) out.push(`Not written here: ${listed(r.unwritten.names)} (${r.unwritten.why}).`);
  if (r.repaired.length)
    out.push(`Parts of ${listed(r.repaired)} could not be read: the repair report on Build says what, and where to put it right.`);
  if (r.keptDamaged)
    out.push(
      `Of the rules content kept with ${listed(r.keptDamaged)}, a part could not be read and was left out: while the books are loaded nothing is missing.`,
    );
  return out.join(" ");
}

/** The local date: a backup made at half past midnight belongs to today, not to UTC's yesterday. */
export const localDate = (d = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => localDate();
export const KEEP_BACKUPS = 7;
/** Files kept on disk: two weeks, since they are the copy that outlives the app's database. */
export const KEEP_DISK_BACKUPS = 14;

/** Where backup files go besides the app's database (the desktop app's data folder; src/diskBackup.ts). */
export interface BackupDisk {
  write(name: string, text: string): Promise<void>;
  names(): Promise<string[]>;
  remove(name: string): Promise<void>;
}
const diskName = (date: string) => `soul-forge-backup-${date}.json`;
const DISK_NAME = /^soul-forge-backup-\d{4}-\d{2}-\d{2}\.json$/;

/**
 * Makes today's backup if there is none yet and there is something to save. Old ones beyond the last week are
 * dropped. With a disk, today's backup is also written there as a file (and the oldest files beyond two weeks
 * removed); a disk that fails does not fail the backup, its error is handed to `onDiskError`.
 */
export async function runAutoBackup(
  enabled: boolean,
  disk?: BackupDisk | null,
  onDiskError?: (e: unknown) => void,
): Promise<string | null> {
  if (!enabled) return null;
  const date = today();
  let json = await backupStore.get(date);
  let made: string | null = null;
  if (!json) {
    const b = await makeBackup();
    if (!b.characters.length) return null;
    json = JSON.stringify(b);
    await backupStore.put(date, json);
    const dates = await backupStore.dates();
    for (const d of dates.slice(KEEP_BACKUPS)) await backupStore.remove(d);
    made = date;
  }
  if (disk) {
    try {
      const names = (await disk.names()).filter((n) => DISK_NAME.test(n));
      if (!names.includes(diskName(date))) {
        await disk.write(diskName(date), json);
        names.push(diskName(date));
      }
      for (const old of names.sort().reverse().slice(KEEP_DISK_BACKUPS)) await disk.remove(old);
    } catch (e) {
      onDiskError?.(e);
    }
  }
  return made;
}

export function backupFileName(): string {
  return `soul-forge-backup-${today()}.json`;
}

export { SETTING_KEYS };
