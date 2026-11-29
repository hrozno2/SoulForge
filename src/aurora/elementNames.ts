/**
 * The last way back for a character (Chris 2026-11-29: "the widest most robust recovery options"): the names of the
 * elements of Aurora's content, by id. A character saved before its content was kept with it (keptContent.ts), whose
 * Aurora files are gone from the computer, is ids nobody here can read. This index says what each id is called, what
 * kind of thing it is and which book it is from: enough to find its version in the loaded content and rebuild the
 * character there (src/engine/migrate.ts, names only). It holds names, kinds and book titles, no rules and no text.
 *
 * The file (public/element-names.json) is made from the test cache: RULES_TIER=element-names (elementNames.test.ts).
 */
import type { Character } from "./character";
import { ARegistry } from "./registry";
import type { AElement } from "./types";

export interface ElementNames {
  version: 1;
  sources: string[];
  types: string[];
  /** id -> [name, place in `types`, place in `sources`]. */
  elements: Record<string, [string, number, number]>;
}

export function makeElementNames(elements: Iterable<AElement>): ElementNames {
  const sources: string[] = [];
  const types: string[] = [];
  const at = (list: string[], v: string) => (list.includes(v) ? list.indexOf(v) : list.push(v) - 1);
  const out: ElementNames["elements"] = {};
  for (const e of elements) out[e.id] = [e.name, at(types, e.type), at(sources, e.source)];
  return { version: 1, sources, types, elements: out };
}

export const isElementNames = (v: unknown): v is ElementNames => {
  const n = v as ElementNames | undefined;
  return !!n && n.version === 1 && Array.isArray(n.sources) && Array.isArray(n.types) && !!n.elements && typeof n.elements === "object";
};

/** Every id a character names: what it stands on, the owners of its choices, its picks, its gear and the rest. */
export function idsOf(ch: Character): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number): void => {
    if (depth > 6 || v == null) return;
    if (typeof v === "string") {
      if (v.startsWith("ID_")) out.add(v);
    } else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    else if (typeof v === "object")
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === "portrait") continue;
        if (k.startsWith("ID_")) out.add(k.split("#")[0]);
        walk(x, depth + 1);
      }
  };
  walk(ch, 0);
  return out;
}

/** The elements the characters name that `loaded` lacks, as far as the index knows them: by name, kind and book only. */
export function namedStandIns(names: ElementNames, chars: readonly Character[], loaded: ARegistry | undefined): AElement[] {
  const out = new Map<string, AElement>();
  for (const ch of chars)
    for (const id of idsOf(ch)) {
      if (out.has(id) || loaded?.get(id) || !Object.hasOwn(names.elements, id)) continue;
      const [name, type, source] = names.elements[id];
      out.set(id, {
        id,
        name,
        type: names.types[type] ?? "",
        source: names.sources[source] ?? "",
        description: "",
        supports: [],
        rules: [],
        setters: {},
        compendiumHidden: false,
      });
    }
  return [...out.values()];
}

/** The loaded content with those stand-ins under it. */
export function registryWithNames(loaded: ARegistry | undefined, standIns: AElement[]): ARegistry {
  const reg = new ARegistry();
  reg.addElements(standIns);
  if (loaded) reg.addElements(loaded.all());
  reg.build();
  return reg;
}
