/**
 * The content a character stands on, kept with the character (Chris 2026-11-29: "we cannot ever have an unrecoverable
 * character"). A saved character is ids and picks; what they mean is in the rules content. When that content leaves
 * (Aurora's, with the release that stopped reading it; a book the player removes; homebrew that is deleted) the
 * character could not be read any more: no numbers, no sheet, no move to other content.
 *
 * So every save keeps, beside the character, the elements it uses: its class, species, background and everything they
 * grant, every option picked, its spells, items and companions, and the books they come from. With them the
 * character can be worked out exactly as it was, on any later version and whatever content is loaded: to show it, to
 * export it, and to move it to the content that is loaded now.
 */
import type { Character } from "./character";
import type { Resolved } from "./engine";
import { ARegistry } from "./registry";
import type { AElement } from "./types";

export interface KeptContent {
  /** The app version that kept it. */
  version: string;
  elements: AElement[];
}

const idsIn = (v: unknown, out: Set<string>, depth = 0): void => {
  if (depth > 6 || v == null) return;
  if (typeof v === "string") {
    if (v.startsWith("ID_")) out.add(v);
  } else if (Array.isArray(v)) for (const x of v) idsIn(x, out, depth + 1);
  else if (typeof v === "object")
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === "kept" || k === "portrait") continue;
      if (k.startsWith("ID_")) out.add(k.split("#")[0]);
      idsIn(x, out, depth + 1);
    }
};

/** Every element the resolved character uses, as the loaded content has it. */
export function keptContentOf(r: Resolved, version: string): KeptContent {
  const reg = r.reg;
  const ids = new Set<string>(r.ids);
  for (const a of r.active) ids.add(a.el.id);
  for (const s of r.slots) {
    ids.add(s.owner.id);
    for (const id of s.chosen) ids.add(id);
  }
  // Whatever else the character names: gear, prepared spells, companions, favorites, what Play counts by id.
  idsIn(r.character, ids);
  const out = new Map<string, AElement>();
  const add = (id: string) => {
    const el = reg.get(id);
    if (el && !out.has(id)) out.set(id, el);
    return el;
  };
  for (const id of ids) add(id);
  // What those grant or name in their own rules, so that nothing they lead to is missing when worked out again.
  let layer = [...out.values()];
  for (let depth = 0; depth < 12 && layer.length; depth++) {
    const next: AElement[] = [];
    for (const el of layer)
      for (const rule of [...el.rules, ...(el.multiclass?.rules ?? [])])
        if (rule.kind === "grant" && rule.id && !out.has(rule.id)) {
          const got = add(rule.id);
          if (got) next.push(got);
        }
    layer = next;
  }
  // The books, for each element's edition and kind.
  const books = new Set([...out.values()].map((e) => e.source));
  for (const el of reg.ofType("Source")) if (books.has(el.name)) out.set(el.id, el);
  return { version, elements: [...out.values()] };
}

/** True when it looks like kept content: a hand-edited or damaged file is not trusted further than this. */
export function isKeptContent(v: unknown): v is KeptContent {
  const k = v as KeptContent | undefined;
  return (
    !!k &&
    typeof k === "object" &&
    Array.isArray(k.elements) &&
    k.elements.every((e) => e && typeof e === "object" && typeof e.id === "string")
  );
}

/**
 * The loaded content with kept content under it: what is loaded now has the last word on an id both hold, and the
 * kept elements fill in what is gone. `loaded` may be empty (no content at all).
 */
export function registryWithKept(loaded: ARegistry | undefined, kept: readonly KeptContent[]): ARegistry {
  const reg = new ARegistry();
  for (const k of kept) reg.addElements(k.elements);
  if (loaded) reg.addElements(loaded.all());
  reg.build();
  return reg;
}

/** The ids a character stands on that `reg` lacks. */
export function lacking(ch: Character, reg: ARegistry): string[] {
  return [...ch.classes.map((c) => c.classId), ch.race ?? "", ch.background ?? ""].filter((id) => id && !reg.get(id));
}

/** Where the kept content of a character lives once it is put back as a source. */
export const KEPT_PREFIX = "local://kept/";

/**
 * Kept content as a source of its own: for a character whose content has no version in what is loaded (homebrew that
 * was deleted, a book that is gone for good). Put back, the character opens and edits as it always did. The files
 * and the source are returned for the caller to store (src/aurora/storage.ts) and load.
 */
export function keptAsSource(id: string, name: string, kept: KeptContent) {
  const root = `${KEPT_PREFIX}${id}`;
  const file = `${root}/kept.json`;
  return {
    file,
    text: JSON.stringify(kept),
    source: {
      url: root,
      name: `Kept with ${name || "a character"}`,
      kind: "local" as const,
      format: "kept" as const,
      tree: {
        url: root,
        name: `Kept with ${name || "a character"}`,
        description: "The content this character was built on",
        version: "kept",
        files: [file],
        children: [],
      },
      disabled: [],
      versions: {},
      lastChecked: Date.now(),
      fileCount: 1,
    },
  };
}
