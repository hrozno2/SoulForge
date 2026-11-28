/**
 * Content read for looking, not for building (Chris 2026-11-28). The release app loads no Aurora content (D7), so a
 * character built on it had a dark card: no numbers, only "needs content". Aurora's files are still on the computer
 * until the player removes them, so they are read here, once and only when a character needs them: for the numbers
 * on its card, for its read-only sheet, and for the move to 5e.tools. Nothing built here is ever edited on.
 */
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

/** After the sources change (Content tab), what was read is read again when next needed. */
export function forgetReadingContent(): void {
  both = undefined;
  five = undefined;
}
