/**
 * Content read for looking, not for building (Chris 2026-11-28). The release app loads no Aurora content (D7), so a
 * character built on it had a dark card: no numbers, only "needs content". Aurora's files are still on the computer
 * until the player removes them, so they are read here, once and only when a character needs them: for the numbers
 * on its card, for its read-only sheet, and for the move to 5e.tools. Nothing built here is ever edited on.
 */
import type { Character } from "../aurora/character";
import { isElementNames, namedStandIns, registryWithNames, type ElementNames } from "../aurora/elementNames";
import { lacking, registryWithKept, type KeptContent } from "../aurora/keptContent";
import type { ARegistry } from "../aurora/registry";

let both: Promise<ARegistry | undefined> | undefined;
let five: Promise<ARegistry> | undefined;

/** Aurora's files are among the sources on this computer. False where the sources cannot be read. */
export async function auroraOnDisk(): Promise<boolean> {
  try {
    const { listSources } = await import("../aurora/storage");
    const { holdsAurora } = await import("../aurora/sourceFamily");
    return holdsAurora(await listSources());
  } catch {
    return false;
  }
}

/** Everything on this computer, Aurora's content included; undefined where there is none of Aurora's to read. */
export function readingRegistry(): Promise<ARegistry | undefined> {
  both ??= (async () => {
    const { listSources } = await import("../aurora/storage");
    const { holdsAurora } = await import("../aurora/sourceFamily");
    const sources = await listSources();
    if (!holdsAurora(sources)) return undefined;
    const { buildRegistry } = await import("../aurora/content");
    return (await buildRegistry(sources)).reg;
  })().catch(() => {
    both = undefined;
    return undefined;
  });
  return both;
}

/** 5e.tools' content and the player's own, without Aurora's: what a moved character is built on. */
export function fiveToolsRegistry(): Promise<ARegistry> {
  five ??= (async () => {
    const { listSources } = await import("../aurora/storage");
    const { withoutAurora } = await import("../aurora/sourceFamily");
    const sources = withoutAurora(await listSources());
    if (!sources.some((s) => s.format === "5etools")) throw new Error("No 5e.tools content is loaded. Add it on the Content tab first.");
    const { buildRegistry } = await import("../aurora/content");
    return (await buildRegistry(sources)).reg;
  })();
  five.catch(() => (five = undefined));
  return five;
}

/**
 * Content on which the given characters can be read although the loaded content lacks what they stand on (Chris
 * 2026-11-29: no character is ever unrecoverable). Best first: the files still on this computer (Aurora's); then
 * the content kept with each character at its last save (src/aurora/keptContent.ts), put under what is loaded.
 * Undefined when neither helps any of them. For looking and for moving only: nothing is ever edited on it.
 */
export async function readingFor(chars: readonly { id: string; data: Character }[], loaded: ARegistry): Promise<ARegistry | undefined> {
  const files = await readingRegistry().catch(() => undefined);
  const base = files ?? loaded;
  const still = chars.filter((c) => lacking(c.data, base).length > 0);
  if (!still.length) return files;
  const { keptStore } = await import("../aurora/storage");
  const kept: KeptContent[] = [];
  for (const c of still) {
    const k = await keptStore.get(c.id).catch(() => undefined);
    if (k) kept.push(k);
  }
  return kept.length ? registryWithKept(base, kept) : files;
}

let names: Promise<ElementNames | undefined> | undefined;
/** The names of Aurora's elements by id, which ship with the app (src/aurora/elementNames.ts). */
function elementNames(): Promise<ElementNames | undefined> {
  names ??= fetch(`${import.meta.env.BASE_URL}element-names.json`)
    .then((r) => (r.ok ? (r.json() as Promise<unknown>) : undefined))
    .then((v) => (isElementNames(v) ? v : undefined))
    .catch(() => {
      names = undefined;
      return undefined;
    });
  return names;
}

/**
 * The last way: content on which the characters are known by name only (nothing of theirs on the computer, nothing
 * kept with them). Good for one thing, rebuilding them on the loaded content (the move, `namesOnly`): never for
 * showing numbers, which names do not give. Undefined when the names cover none of them.
 */
export async function namesFor(chars: readonly { id: string; data: Character }[], loaded: ARegistry): Promise<ARegistry | undefined> {
  const index = await elementNames();
  if (!index) return undefined;
  const standIns = namedStandIns(
    index,
    chars.map((c) => c.data),
    loaded,
  );
  if (!standIns.length) return undefined;
  const reg = registryWithNames(loaded, standIns);
  return chars.some((c) => !lacking(c.data, reg).length) ? reg : undefined;
}

/** After the sources change (Content tab), what was read is read again when next needed. */
export function forgetReadingContent(): void {
  both = undefined;
  five = undefined;
}
