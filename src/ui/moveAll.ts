/**
 * The move to 5e.tools for every character at once (Chris 2026-11-28): after Aurora's content left the app, a library
 * full of characters built on it needed one click each, and then the old ones deleted by hand. Every character gets
 * what the single move gives it: a 5e.tools version under its own name, with the move's findings in its import notes.
 * The caller's `save` decides what becomes of the original: replaced (it goes to Recently deleted) or kept beside the
 * new one. A character that already has a kept copy is left alone, and one that fails does not stop the rest.
 */
import type { CardFacts } from "../aurora/cardFacts";
import type { Character } from "../aurora/character";
import type { CharacterRecord } from "../aurora/storage";

export interface MoveAllResult {
  made: string[];
  /** Already moved: a copy made from it is in the library. */
  skipped: string[];
  failed: { name: string; why: string }[];
}

export interface MoveAllDeps {
  /** The moved copy of a character, with its import notes. */
  move: (ch: Character) => Promise<Character> | Character;
  /** Saves a copy as a new character of the library. */
  save: (copy: Character, from: CharacterRecord) => Promise<void>;
  onStep?: (text: string) => void;
}

/** The characters of `candidates` that have no copy in `library` yet. */
export const notYetMoved = (candidates: CharacterRecord[], library: CharacterRecord[]): CharacterRecord[] => {
  const moved = new Set(library.map((r) => r.data?.movedFrom).filter(Boolean));
  return candidates.filter((r) => !moved.has(r.id));
};

export async function moveAll(candidates: CharacterRecord[], library: CharacterRecord[], deps: MoveAllDeps): Promise<MoveAllResult> {
  const out: MoveAllResult = { made: [], skipped: [], failed: [] };
  const todo = notYetMoved(candidates, library);
  out.skipped = candidates.filter((r) => !todo.includes(r)).map((r) => r.name || "Unnamed character");
  let n = 0;
  for (const rec of todo) {
    const name = rec.name || rec.data.name || "Unnamed character";
    deps.onStep?.(`Updating ${++n} of ${todo.length}: ${name}...`);
    // The page gets a turn between characters: the step is shown, and the app stays responsive.
    await new Promise((ok) => setTimeout(ok, 0));
    try {
      const moved = await deps.move(rec.data);
      await deps.save({ ...moved, name: rec.data.name, movedFrom: rec.id }, rec);
      out.made.push(name);
    } catch (e) {
      out.failed.push({ name, why: (e as Error)?.message || String(e) });
    }
  }
  return out;
}

/**
 * The library record of an updated character. It keeps the time its original was last edited: an update is no edit
 * by the player, and a library sorted by "most recent" must not be reshuffled by updating everything at once.
 */
export function updatedRecord(id: string, copy: Character, from: CharacterRecord, card: CardFacts | undefined): CharacterRecord {
  const summary = card ? [card.species, card.classes].filter(Boolean).join(" ") : from.summary;
  return { id, name: copy.name, summary, updated: from.updated, data: copy, ...(card ? { card } : {}) };
}

const count = (n: number) => `${n} ${n === 1 ? "character" : "characters"}`;

/** What happened, for the player. */
export function moveAllMessage(r: MoveAllResult, replaced: boolean): string {
  const parts: string[] = [];
  if (r.made.length)
    parts.push(
      `Updated ${count(r.made.length)} to 5e.tools: ${r.made.join(", ")}. ${
        replaced
          ? "The versions from before are in Recently deleted, where they can be restored."
          : "The versions from before are still in the library, unchanged."
      } Each character's import notes say what the update changed.`,
    );
  if (r.skipped.length) parts.push(`${count(r.skipped.length)} already had an updated copy.`);
  if (r.failed.length) parts.push(`Could not be updated: ${r.failed.map((f) => `${f.name} (${f.why})`).join("; ")}.`);
  return parts.join(" ") || "Nothing to update.";
}
