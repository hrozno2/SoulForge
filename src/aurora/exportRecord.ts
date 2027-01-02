/**
 * What a Soul Forge export says about itself, for Soul Forge to read back: where every pick was made and what each
 * list has prepared. Foundry and Roll20 files name things; a name does not say which choice held it. Read back by
 * name alone, an origin feat taken at 8th level took the species' own feat choice, the species' feat was added by
 * hand, and the last choice was filled with a guess (foundryRoundTrip.test.ts, a Rogue 19). The record travels as
 * flags.soulforge on a Foundry actor and as the "soulforge" attribute of a Roll20 character; other tools ignore it.
 *
 * It only says where things belong. What the character has is still what the file lists: a spell deleted in Foundry
 * stays deleted, a spell unprepared there stays unprepared.
 *
 * `own` is the character itself, for everything the other format has no field for: item notes and grips, bonuses and
 * attacks added by hand, companions, counters, the journal, uses spent, a wild shape. Those came back as nothing, and
 * no note said so. What the file does state still comes from the file.
 */
import { sanitizeCharacter, type Character } from "./character";
import type { Resolved } from "./engine";

export interface ExportRecord {
  v: 1;
  /** The classes in order, the species and the background, by element id (a Roll20 file only names them). */
  classes: string[];
  race: string;
  background: string;
  /** Each choice by its key (engine.ts, choiceKey) with what was picked in it. */
  picks: Record<string, string[]>;
  /** The choices that were not full: open there, they are not settled from the file's other data on the way back. */
  open: string[];
  /** What each casting list has prepared, by the list's name. */
  prepared: Record<string, string[]>;
  /** Spells the file lists only because a class can prepare them (the entire spellbook): not the character's own. */
  listed: string[];
  /** Feats and spells added by hand. */
  extras: string[];
  /** Optional choices turned down, and those opted into. */
  declined: string[];
  taken: string[];
  /** Inventory rows that are attuned, by the row's id in the file (the Roll20 sheet has no box for it). */
  attuned: string[];
  /** What the other format has no field for. */
  conditions: string[];
  notes: string;
  allies: string;
  playerName: string;
  /**
   * How what is spent divides, where the other format keeps one number: Pact Magic slots among a level's slots, hit
   * dice by size (the Roll20 sheet has one row of slots a level and one count of hit dice).
   */
  pactUsed: number;
  hitDiceByDie: Record<string, number>;
  /** The character as it was exported (without the report of an earlier import); older exports lack it. */
  own?: Character;
  /** Which inventory entry each row of the file is (its `uid`), by the row's id: a Roll20 row has no place for it. */
  rows: Record<string, string>;
  /** The parts of `own` that could not be read, when the file was damaged. */
  damaged?: string[];
}

export function buildRecord(r: Resolved, attuned: string[] = [], rows: Record<string, string> = {}, listed: string[] = []): ExportRecord {
  const c = r.character;
  const own = { ...c };
  delete own.importReport;
  const picks: Record<string, string[]> = {};
  // The picks as the character keeps them, of the choices it has now: a default nobody chose is not a pick.
  // Under the key they are saved by: a choice may read them from its other form (selections.ts, picksOfOtherForm).
  for (const s of r.slots) {
    const key = s.savedAs ?? s.key;
    const own = c.selections[key];
    if (own?.length) picks[key] = [...own];
  }
  const prepared: Record<string, string[]> = {};
  for (const [line, ids] of Object.entries(c.prepared)) if (ids.length) prepared[line] = [...ids];
  return {
    v: 1,
    classes: c.classes.map((k) => k.classId),
    race: c.race ?? "",
    background: c.background ?? "",
    picks,
    open: r.slots.filter((s) => s.chosen.length < s.rule.number).map((s) => s.key),
    prepared,
    listed,
    extras: [...c.extras],
    declined: [...(c.declined ?? [])],
    taken: [...(c.taken ?? [])],
    attuned,
    conditions: [...c.play.conditions],
    notes: c.notes ?? "",
    allies: c.info.allies ?? "",
    playerName: c.playerName ?? "",
    pactUsed: c.play.pactUsed ?? 0,
    hitDiceByDie: { ...(c.play.hitDiceByDie ?? {}) },
    own,
    rows,
  };
}

/** The record as a file holds it (an object, or its JSON text in a Roll20 attribute); nothing when it is not one. */
export function readRecord(v: unknown): ExportRecord | undefined {
  let d: unknown = v;
  if (typeof d === "string") {
    try {
      d = JSON.parse(d);
    } catch {
      return undefined;
    }
  }
  if (!d || typeof d !== "object" || Array.isArray(d)) return undefined;
  const o = d as Record<string, unknown>;
  if (o.v !== 1 || !o.picks || typeof o.picks !== "object" || Array.isArray(o.picks)) return undefined;
  const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : []);
  const lists = (x: unknown): Record<string, string[]> => {
    const out: Record<string, string[]> = {};
    if (!x || typeof x !== "object" || Array.isArray(x)) return out;
    for (const [k, ids] of Object.entries(x as Record<string, unknown>)) {
      const list = strings(ids);
      if (list.length) out[k] = list;
    }
    return out;
  };
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  const counts = (x: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!x || typeof x !== "object" || Array.isArray(x)) return out;
    for (const [k, n] of Object.entries(x as Record<string, unknown>))
      if (typeof n === "number" && Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
    return out;
  };
  const own = o.own && typeof o.own === "object" && !Array.isArray(o.own) ? sanitizeCharacter(o.own) : undefined;
  return {
    v: 1,
    classes: strings(o.classes),
    race: str(o.race),
    background: str(o.background),
    picks: lists(o.picks),
    open: strings(o.open),
    prepared: lists(o.prepared),
    listed: strings(o.listed),
    extras: strings(o.extras),
    declined: strings(o.declined),
    taken: strings(o.taken),
    attuned: strings(o.attuned),
    conditions: strings(o.conditions),
    notes: str(o.notes),
    allies: str(o.allies),
    playerName: str(o.playerName),
    pactUsed: typeof o.pactUsed === "number" && Number.isFinite(o.pactUsed) && o.pactUsed > 0 ? Math.floor(o.pactUsed) : 0,
    hitDiceByDie: counts(o.hitDiceByDie),
    ...(own ? { own: own.character } : {}),
    rows: Object.fromEntries(Object.entries(o.rows && typeof o.rows === "object" ? o.rows : {}).filter(([, x]) => typeof x === "string")),
    ...(own?.repaired.length ? { damaged: own.repaired } : {}),
  };
}
