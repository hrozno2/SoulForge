/**
 * The character file every export writes (Chris 2026-11-29): one file that needs nothing else. It holds the
 * character as Soul Forge saves it; `kept`, the rules content it stands on, so Soul Forge opens it whatever content
 * is loaded (src/aurora/keptContent.ts); and `readable`, the character in plain words for anyone and anything else
 * (src/aurora/readable.ts). Aurora's files, 5e.tools data or any other file are not needed to read it.
 */
import type { Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { keptContentOf, lacking, registryWithKept, withGone, type KeptContent } from "../aurora/keptContent";
import { readableCharacter, type ReadableCharacter } from "../aurora/readable";
import type { ARegistry } from "../aurora/registry";

export type CharacterFile = Character & { kept?: KeptContent; readable?: ReadableCharacter };

/** The parts a file carries beside the character, taken off it when it is opened. */
export function takeCarried(raw: unknown): { kept?: unknown; readable?: unknown } {
  const f = raw as { kept?: unknown; readable?: unknown };
  const out = { kept: f?.kept, readable: f?.readable };
  if (f && typeof f === "object") {
    delete f.kept;
    delete f.readable;
  }
  return out;
}

/** The file for a character: whole where its content can be read (loaded, or kept with it), else the character alone. */
export function characterFile(
  ch: Character,
  loaded: ARegistry | undefined,
  keptBefore: KeptContent | undefined,
  version: string,
): CharacterFile {
  try {
    const whole = loaded && !lacking(ch, loaded).length;
    // Whole, with what it names and the content has lost since read from what was kept (an item of deleted homebrew).
    const reg = whole ? withGone(loaded, ch, keptBefore) : keptBefore ? registryWithKept(loaded, [keptBefore]) : undefined;
    if (!reg || lacking(ch, reg).length) return keptBefore ? { ...ch, kept: keptBefore } : ch;
    const r = resolve(ch, reg);
    // Fresh from what is loaded when it can be; else as it was kept.
    return { ...ch, kept: whole ? keptContentOf(r, version, keptBefore) : keptBefore, readable: readableCharacter(r) };
  } catch {
    return keptBefore ? { ...ch, kept: keptBefore } : ch;
  }
}

/** The same, as the text of the file, for a character of the library. */
export async function characterFileText(id: string, ch: Character, loaded: ARegistry | undefined): Promise<string> {
  const { keptStore } = await import("../aurora/storage");
  const { APP_VERSION } = await import("./RulesCheck");
  const kept = await keptStore.get(id).catch(() => undefined);
  return JSON.stringify(characterFile(ch, loaded, kept, APP_VERSION), null, 2);
}
