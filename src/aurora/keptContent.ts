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
    // A choice's key is its owner's id and a mark after "#" (`taken` lists them).
    if (v.startsWith("ID_")) out.add(v.split("#")[0]);
  } else if (Array.isArray(v)) for (const x of v) idsIn(x, out, depth + 1);
  else if (typeof v === "object")
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k === "kept" || k === "portrait") continue;
      if (k.startsWith("ID_")) out.add(k.split("#")[0]);
      idsIn(x, out, depth + 1);
    }
};

/** Every id the character itself names: picks, gear, prepared spells, companions, favorites, what Play counts by id. */
export function namedIds(ch: Character): Set<string> {
  const out = new Set<string>();
  idsIn(ch, out);
  return out;
}

/**
 * The ids an element's own rules lead to, every way the engine follows a rule (src/aurora/engine.ts): what it grants,
 * what a choice takes when nothing is picked (its default), and the options a choice lists by id. Only grants were
 * followed (the audit of 2026-12-24): a subclass of a removed book came back without the default of its own choice
 * (Gloom Stalker's Iron Mind: no Wisdom saving throw), and the next save forgot it.
 */
function leadsTo(el: AElement): string[] {
  const out: string[] = [];
  // Kept content is read as it was stored or carried in a file: a damaged element leads nowhere, and breaks nothing.
  const rules = (v: unknown): Partial<Record<"kind" | "id" | "default" | "supports", unknown>>[] =>
    Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
  for (const rule of [...rules(el.rules), ...rules(el.multiclass?.rules)])
    if (rule.kind === "grant") {
      if (typeof rule.id === "string" && rule.id) out.push(rule.id);
    } else if (rule.kind === "select") {
      if (typeof rule.default === "string" && rule.default) out.push(rule.default);
      if (typeof rule.supports === "string") out.push(...(rule.supports.match(/ID_[^\s,|()!]+/g) ?? []));
    }
  return out;
}

/** `first` and everything its elements lead to, as `get` has them. */
function withAllTheyLeadTo(first: Iterable<string>, get: (id: string) => AElement | undefined): Map<string, AElement> {
  const out = new Map<string, AElement>();
  const add = (id: string) => {
    const el = out.has(id) ? undefined : get(id);
    if (el) out.set(id, el);
    return el;
  };
  let layer: AElement[] = [];
  for (const id of first) {
    const el = add(id);
    if (el) layer.push(el);
  }
  // What those grant or name in their own rules, so that nothing they lead to is missing when worked out again. To
  // the end, however long the chain: each element is taken once, so it ends.
  while (layer.length) {
    const next: AElement[] = [];
    for (const el of layer)
      for (const id of leadsTo(el)) {
        const got = add(id);
        if (got) next.push(got);
      }
    layer = next;
  }
  return out;
}

/** The free rules that come with the app: their elements carry "SRD 5.1 (2014)" or "SRD 5.2.1 (2024)" as the book. */
const isFree = (el: AElement): boolean => /^SRD \d/.test(el.source);

/**
 * Whether the copy of an element kept with a character has the last word over the loaded one. It has where nothing
 * loaded has the id. And where the loaded copy is only the free rules' cut of a book's entry that the character
 * kept whole: the Player's Handbook's Monk asks for four optional features of Tasha's that the free rules' Monk does
 * not, and read on the latter a Monk who had them lost all four and an attack with no word said, and the next save
 * kept the smaller class (the audit of 2026-12-24). Everywhere else what is loaded has the last word, so that a
 * correction to the content reaches every character.
 */
const stands = (kept: AElement, loaded: AElement | undefined): boolean => !loaded || (isFree(loaded) && !isFree(kept));

/**
 * What a character stands on that its kept content has the last word on (`stands`): an item of homebrew that was
 * deleted, a spell of a book that was removed, its class as the book had it where only the free rules are loaded.
 * Everything the character names and all that leads to, each element followed as the copy the character will be
 * worked out on, so that what a kept element leads to comes with it; and their books.
 */
export function goneButKept(ch: Character, reg: ARegistry, kept: KeptContent | undefined): AElement[] {
  if (!kept?.elements.length) return [];
  const was = new Map<string, AElement>();
  for (const e of kept.elements) if (stands(e, reg.get(e.id))) was.set(e.id, e);
  if (!was.size) return [];
  const out = new Map<string, AElement>();
  for (const [id, el] of withAllTheyLeadTo(namedIds(ch), (id) => was.get(id) ?? reg.get(id))) if (was.get(id) === el) out.set(id, el);
  if (!out.size) return [];
  const books = new Set([...out.values()].map((e) => e.source));
  for (const el of kept.elements) if (el.type === "Source" && books.has(el.name) && !reg.get(el.id)) out.set(el.id, el);
  return [...out.values()];
}

/**
 * The loaded content, with what the character stands on and its kept content has the last word on (`goneButKept`)
 * put in from there. `loaded` itself where there is nothing of the kind. Only what this character names, and what
 * that leads to, comes back: the rest of what was removed stays out.
 */
export function withGone(loaded: ARegistry, ch: Character, kept: KeptContent | undefined): ARegistry {
  const gone = goneButKept(ch, loaded, kept);
  return gone.length ? registryWithKept(loaded, [{ version: kept!.version, elements: gone }]) : loaded;
}

/**
 * Whether the content kept with a character has to be read to work the character out on `reg`, as a text that
 * changes when the answer may ("" when it need not be read): the ids the character names that `reg` lacks, and a mark
 * when anything it names is there only as the free rules have it, since the kept content may hold the book's own.
 */
export function keptMatters(ch: Character, reg: ARegistry): string {
  const gone: string[] = [];
  let free = false;
  for (const id of namedIds(ch)) {
    const el = reg.get(id);
    if (!el) gone.push(id);
    else free ||= isFree(el);
  }
  return [...(free ? ["free rules"] : []), ...gone.sort()].join(" ");
}

/**
 * Every element the resolved character uses, as the loaded content has it. `before` is what was kept at the last
 * save: what the character still names and the content has lost since is carried on from it, so a save never
 * forgets a thing the character holds.
 */
export function keptContentOf(r: Resolved, version: string, before?: KeptContent): KeptContent {
  const reg = r.reg;
  const ids = new Set<string>(r.ids);
  for (const a of r.active) ids.add(a.el.id);
  for (const s of r.slots) {
    ids.add(s.owner.id);
    for (const id of s.chosen) ids.add(id);
  }
  for (const id of namedIds(r.character)) ids.add(id);
  const out = withAllTheyLeadTo(ids, (id) => reg.get(id));
  // What was kept before has the last word on these (`stands`), also where `reg` has a copy of its own.
  for (const el of goneButKept(r.character, reg, before)) out.set(el.id, el);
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
 * Kept content as far as it can be read: every element that is one, and in words what could not be read (`damage`,
 * absent when it is whole). One damaged element took the whole of it along, with no word (F59), and with it the
 * character's way back when its book is gone. `size`: how many elements there should be, where the source says.
 */
export function readKept(v: unknown, size?: number): { kept?: KeptContent; damage?: string } {
  if (v === undefined || v === null) return {};
  const k = v as { version?: unknown; elements?: unknown };
  if (typeof v !== "object" || !Array.isArray(k.elements)) return { damage: "none of it could be read" };
  const elements = (k.elements as (AElement | null)[]).filter(
    (e): e is AElement => !!e && typeof e === "object" && typeof e.id === "string" && !!e.id,
  );
  const all = size ?? k.elements.length;
  const lost = all - elements.length;
  return {
    ...(elements.length || !lost
      ? { kept: { ...(v as KeptContent), version: typeof k.version === "string" ? k.version : "", elements } }
      : {}),
    ...(lost > 0
      ? { damage: elements.length ? `${lost} of its ${all} parts could not be read; the others are kept` : "none of it could be read" }
      : {}),
  };
}

/** The same for the repair report of the character it was kept with. */
export const keptDamageNote = (damage: string): string =>
  `The rules content kept with this character is damaged: ${damage}. A thing whose book is not loaded and that shows no name or numbers is one of them; load its book again, or take the character from a backup.`;

/**
 * The character's repair report with the damage of its kept content named in it: once, and not again when the player
 * dismissed a report that named this same damage (`told`). The damaged content itself is left as it is.
 */
export function withDamageNote(report: string | undefined, damage: string | undefined, told: string | undefined): string | undefined {
  if (!damage || damage === told) return report;
  const note = keptDamageNote(damage);
  return report?.includes(note) ? report : [note, report].filter(Boolean).join("\n\n");
}

/**
 * The loaded content with kept content under it: what is loaded now has the last word on an id both hold, and the
 * kept elements fill in what is gone. But for a book's entry of which only the free rules' cut is loaded: there the
 * kept copy has the last word (`stands`). `loaded` may be empty (no content at all).
 */
export function registryWithKept(loaded: ARegistry | undefined, kept: readonly KeptContent[]): ARegistry {
  const reg = new ARegistry();
  for (const k of kept) reg.addElements(k.elements);
  if (loaded) {
    reg.addElements(loaded.all());
    // Once more after what is loaded, which the later of two with one id replaces.
    const over = new Map<string, AElement>();
    for (const k of kept)
      for (const el of k.elements) {
        const now = loaded.get(el.id);
        if (now && stands(el, now)) over.set(el.id, el);
      }
    if (over.size) reg.addElements([...over.values()]);
  }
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
