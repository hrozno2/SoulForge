import { readKept } from "./keptContent";
import { browserXml, parseElementsXml, type XmlApi } from "./parse";
import { logEvent } from "../logbook";
import { ARegistry } from "./registry";
import {
  crawlIndex,
  countFiles,
  flatten,
  syncFiles,
  type IndexNode,
  type Progress,
  type SourceConfig,
  type SyncResult,
  type TextFetcher,
} from "./sources";
import { idbFileCache, readFiles, saveSource } from "./storage";
import type { AElement } from "./types";
import { FIVETOOLS_CORE_FILES, FIVETOOLS_EXTRA_FILES, resolveCopies, statless } from "./fivetools";
import { convertOffThread } from "./convertOffThread";

export const DEFAULT_LINK = "https://raw.githubusercontent.com/AuroraLegacy/elements/master/AuroraLegacy.index";

export const fetchText: TextFetcher = async (url) => {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.text();
};

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
/** Waits until the page has drawn (two frames), so a progress label shows before a long step starts. */
const painted = () =>
  new Promise<void>((r) =>
    typeof requestAnimationFrame === "function" ? requestAnimationFrame(() => requestAnimationFrame(() => r())) : setTimeout(r, 0),
  );

/** Parses every cached file of every enabled index, in load order, into one registry. */
declare const __BUILD_ID__: string;
/** A hash of the converter's code (vite.config.ts): converted content is kept while it is the same (C1.7). */
declare const __CONVERTER_ID__: string;

/** A short hash of a text (FNV-1a), for cache keys. */
function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** The time each step of the last content load took, in milliseconds. */
export let lastLoadTimes: Record<string, number> = {};

/** Reads the bundled SRD rules into the registry. Returns what went wrong; outside a page (tests) there is nothing to read. */
export async function addSrdBundle(
  reg: ARegistry,
  get: typeof fetch | undefined = typeof window === "undefined" ? undefined : window.fetch.bind(window),
): Promise<string[]> {
  if (!get) return [];
  const errors: string[] = [];
  for (const name of ["srd-5.1.json", "srd-5.2.json"]) {
    try {
      const r = await get(`${import.meta.env.BASE_URL}srd/${name}`);
      if (!r.ok) throw new Error(`status ${r.status}`);
      reg.addElements(((await r.json()) as { elements: AElement[] }).elements);
    } catch (e) {
      errors.push(`The built-in rules (${name}) could not be read: ${(e as Error).message}`);
    }
  }
  return errors;
}

export async function buildRegistry(
  sources: SourceConfig[],
  xml: XmlApi = browserXml(),
  onProgress?: (done: number, total: number, step?: string) => void,
): Promise<{ reg: ARegistry; errors: string[] }> {
  const reg = new ARegistry();
  const errors: string[] = [];
  // How long each step takes, for the launch-time budget (printed to the console, kept in lastLoadTimes).
  const t0 = performance.now();
  const times = { read: 0, parse: 0, convert: 0, build: 0 };
  // Where each conversion ran, for the log (a worker that cannot start falls back to the main thread).
  const wheres: string[] = [];
  const plan: { source: SourceConfig; urls: string[] }[] = [];
  let total = 0;
  for (const s of sources) {
    if (!s.tree) continue;
    const urls = flatten(s.tree, new Set(s.disabled)).flatMap((i) => i.files);
    plan.push({ source: s, urls });
    total += urls.length;
  }
  let n = 0;
  // The free SRD rules (Stage D2), first: a later element with the same id wins, so the user's own copy replaces them.
  errors.push(...(await addSrdBundle(reg)));
  for (const { source, urls } of plan) {
    if (source.format === "kept") {
      // The content kept with a character and put back (Chris 2026-11-29): elements as they were, nothing to convert.
      const texts = await readFiles(urls);
      for (const u of urls) {
        try {
          const { kept, damage } = readKept(JSON.parse(texts.get(u) ?? ""));
          if (kept) reg.addElements(kept.elements);
          if (damage || !kept) errors.push(`${source.name}: ${damage ?? "not kept content"}`);
        } catch (e) {
          errors.push(`${u}: ${(e as Error).message}`);
        }
        n++;
      }
      onProgress?.(n, total);
      continue;
    }
    if (source.format === "5etools") {
      // The converted elements are kept, and reused while the source, its files and the app build are the same:
      // converting is most of a launch's work (a few seconds), reading the kept result a fraction of it.
      const cacheUrl = `${source.url}#converted`;
      const cacheKey = `${typeof __CONVERTER_ID__ === "string" ? __CONVERTER_ID__ : __BUILD_ID__}|${source.lastChecked}|${source.fileCount}|${urls.length}|${hashText(urls.join("\n"))}`;
      let t = performance.now();
      const kept = await idbFileCache.get(cacheUrl).catch(() => undefined);
      if (kept) {
        try {
          const saved = JSON.parse(kept) as { key: string; elements: AElement[] };
          if (saved.key === cacheKey) {
            reg.addElements(saved.elements);
            times.read += performance.now() - t;
            n += urls.length;
            onProgress?.(n, total);
            continue;
          }
        } catch {
          /* a damaged copy is converted again */
        }
      }
      // 5etools files are converted together, because classes refer to features and spell lists in other files.
      t = performance.now();
      const texts = await readFiles(urls);
      times.read += performance.now() - t;
      const prefix = `${source.url}/`;
      const named: Record<string, string> = {};
      for (const u of urls) {
        const text = texts.get(u);
        if (text) named[u.startsWith(prefix) ? u.slice(prefix.length) : u] = text;
        n++;
      }
      // The one long step (seconds, after an update or a new import): said so, as it has no count of its own, and that
      // it is a one-off (C1.7). It runs in a worker (audit E4), so the window stays alive while it does.
      onProgress?.(
        n,
        total,
        `Rebuilding the rules database for ${source.name} after an update or a new import. This happens once; later launches are faster.`,
      );
      await painted();
      t = performance.now();
      const converted = await convertOffThread(named);
      wheres.push(`${source.name} converted ${converted.offThread ? "in a worker" : "on the main thread"}`);
      errors.push(...converted.errors);
      if (converted.failed) errors.push(`${source.name}: ${converted.failed}`);
      else {
        // Kept before the registry's build passes change them; written after the launch, off the critical path.
        const copy = JSON.stringify({ key: cacheKey, elements: converted.elements });
        globalThis.setTimeout(() => void idbFileCache.put(cacheUrl, copy, source.url).catch(() => undefined), 3000);
        reg.addElements(converted.elements);
      }
      times.convert += performance.now() - t;
      continue;
    }
    for (let i = 0; i < urls.length; i += 40) {
      const batch = urls.slice(i, i + 40);
      let t = performance.now();
      const texts = await readFiles(batch);
      times.read += performance.now() - t;
      t = performance.now();
      for (const u of batch) {
        const text = texts.get(u);
        if (!text) continue;
        try {
          reg.addFile(parseElementsXml(text, xml, u));
        } catch (e) {
          errors.push(`${u.split("/").pop()}: ${(e as Error).message}`);
        }
        n++;
      }
      times.parse += performance.now() - t;
      onProgress?.(n, total);
      await tick();
    }
  }
  onProgress?.(total, total, "Putting it together");
  await tick();
  const tb = performance.now();
  reg.build();
  times.build = performance.now() - tb;
  lastLoadTimes = { ...times, total: performance.now() - t0 };
  console.info(
    `[load] ${Object.entries(lastLoadTimes)
      .map(([k, v]) => `${k} ${Math.round(v)} ms`)
      .join(", ")}`,
  );
  // The log (A2.11): what was loaded, how long it took, and what the build passes fixed or could not use.
  logEvent(
    "content",
    `loaded ${reg.all().length} elements from ${plan.length} sources (${plan.map((p) => `${p.source.name}: ${p.urls.length} files`).join("; ")}) in ${Math.round(lastLoadTimes.total)} ms (${Object.entries(
      times,
    )
      .map(([k, v]) => `${k} ${Math.round(v)}`)
      .join(", ")})`,
  );
  if (wheres.length) logEvent("content", wheres.join("; "));
  if (errors.length) logEvent("content", `${errors.length} files could not be read: ${errors.slice(0, 10).join("; ")}`);
  if (reg.skillFixes.length) logEvent("content", `class skill lists aligned with 5e.tools: ${reg.skillFixes.join(", ")}`);
  return { reg, errors };
}

export interface UpdateSummary extends SyncResult {
  config: SourceConfig;
  indexChanged: boolean;
}

/** Fetches the index tree for a link and brings the cached files up to date. */
export async function updateSource(
  cfg: SourceConfig,
  opts: { force?: boolean; onProgress?: (p: Progress) => void; xml?: XmlApi } = {},
): Promise<UpdateSummary> {
  if (cfg.kind !== "link") throw new Error("Only link sources can be updated");
  const xml = opts.xml ?? browserXml();
  const tree: IndexNode = await crawlIndex(cfg.url, fetchText, xml, opts.onProgress);
  const res = await syncFiles({
    root: tree,
    disabled: cfg.disabled,
    previousVersions: cfg.versions,
    cache: idbFileCache,
    fetchText,
    force: opts.force,
    onProgress: opts.onProgress,
  });
  const next: SourceConfig = {
    ...cfg,
    name: tree.name || cfg.name,
    tree,
    versions: res.versions,
    lastChecked: Date.now(),
    fileCount: countFiles(tree, new Set(cfg.disabled)),
  };
  await saveSource(next);
  const indexChanged = res.downloaded > 0;
  return { ...res, config: next, indexChanged };
}

export function newLinkSource(url: string): SourceConfig {
  return { url, name: url.split("/").pop() ?? url, kind: "link", disabled: [], versions: {}, lastChecked: 0, fileCount: 0 };
}

/** Auto-update is due when it has been this long since the last check. */
export const AUTO_UPDATE_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------- 5etools data

const trimSlash = (u: string) => u.replace(/\/+$/, "");

/** Where the text of what a character has names a creature: classes, options, feats, species, backgrounds and spells. */
const NAMES_CREATURES = /^(?:class\/class-|spells\/spells-|optionalfeatures\.json$|feats\.json$|races\.json$|backgrounds\.json$)/;

/**
 * The bestiary of a whole import cut down to what a character uses: beasts (Wild Shape's forms, familiars, steeds,
 * companions), the creatures a class feature or spell calls (5e.tools' "summonedByClass" and "summonedBySpell": the
 * Battle Smith's Steel Defender, the Homunculus Servant, the Wildfire Spirit, the summon spells' spirits; before
 * 2026-11-17 only beasts were kept, and a Battle Smith's companion card had no creature to show), and the creatures
 * the text of a class, option, feat, species, background or spell names ("{@creature imp}": Pact of the Chain's
 * special forms, Animate Dead's skeleton and zombie, Find Greater Steed's griffon). The rest of the bestiary is for
 * the DM and would only fill the cache. The files are read together and every copy ("_copy") is resolved first: its
 * original is often in another book's file and decides what the copy is. Cut file by file as each arrived, with every
 * copy kept, a copy outlived its original and was a creature with no statistics (801 of 1,478), and none of the named
 * creatures was kept (audit 2026-12-24). A copy of a beast or of a called creature stays whatever it became (a
 * Skeletal Rat is undead): it had its numbers before, and a character may have it. Changes `files` in place.
 */
export function trimBestiary(files: Map<string, string>): void {
  type Monster = {
    name?: unknown;
    source?: unknown;
    type?: unknown;
    summonedByClass?: unknown;
    summonedBySpell?: unknown;
    _copy?: { name?: unknown; source?: unknown };
  };
  const lists: Record<string, { monster: Monster[] }> = {};
  for (const [path, text] of files) {
    if (!path.startsWith("bestiary/")) continue;
    try {
      const json = JSON.parse(text) as { monster?: unknown };
      if (Array.isArray(json?.monster)) lists[path] = json as { monster: Monster[] };
    } catch {
      /* not JSON: left as it is */
    }
  }
  if (!Object.keys(lists).length) return;
  const key = (name: unknown, source: unknown) => `${String(name).trim()}|${String(source ?? "").trim()}`.toLowerCase();
  // "{@creature name|book|shown}": the book is the Monster Manual when none is given (5e.tools' rule for the tag).
  const named = new Set<string>();
  for (const [path, text] of files) {
    if (!NAMES_CREATURES.test(path)) continue;
    for (const m of text.matchAll(/\{@creature ([^|}]+)(?:\|([^|}]*))?/g)) named.add(key(m[1], m[2]?.trim() || "MM"));
  }
  // What each copy copies, read before the copies are resolved (a resolved entry no longer says).
  const copyOf = new Map<string, string>();
  for (const d of Object.values(lists))
    for (const m of d.monster) if (m?._copy) copyOf.set(key(m.name, m.source), key(m._copy.name, m._copy.source));
  const resolved = resolveCopies(lists) as Record<string, { monster?: Monster[] }>;
  const all = new Map<string, Monster>();
  for (const d of Object.values(resolved)) for (const m of d.monster ?? []) all.set(key(m.name, m.source), m);
  const kind = (m: Monster) => String(typeof m.type === "object" && m.type ? (m.type as { type?: unknown }).type : m.type);
  // A beast or a called creature, or a copy of one however far back.
  const usual = (k: string, seen = new Set<string>()): boolean => {
    const m = all.get(k);
    if (!m || statless(m) || seen.has(k)) return false;
    if (/^beast$/i.test(kind(m)) || !!m.summonedByClass || !!m.summonedBySpell) return true;
    const from = copyOf.get(k);
    return !!from && usual(from, seen.add(k));
  };
  const keep = (m: Monster) => !statless(m) && (named.has(key(m.name, m.source)) || usual(key(m.name, m.source)));
  for (const [path, json] of Object.entries(resolved)) files.set(path, JSON.stringify({ monster: (json.monster ?? []).filter(keep) }));
}

/** Fetches the files of a 5etools `data` folder from an address. Missing optional files are skipped. */
export async function fetchFiveTools(
  baseUrl: string,
  onProgress?: (p: Progress) => void,
): Promise<{ files: Map<string, string>; failed: string[] }> {
  const base = trimSlash(baseUrl.trim());
  const files = new Map<string, string>();
  const failed: string[] = [];
  const get = async (path: string, required = false) => {
    try {
      const text = await fetchText(`${base}/${path}`);
      files.set(path, text);
      return true;
    } catch (e) {
      if (required) throw e;
      // The extra files are not in every copy of the data (older mirrors, trimmed sets): missing is fine.
      if (!FIVETOOLS_EXTRA_FILES.includes(path) && !/(^|\/)fluff-|^bestiary\//.test(path)) failed.push(path);
      return false;
    }
  };
  // The class and spell files are listed by index files, one entry per book.
  await get("races.json", true);
  const queue: string[] = [...FIVETOOLS_CORE_FILES.filter((f) => f !== "races.json"), ...FIVETOOLS_EXTRA_FILES];
  for (const idx of ["class/index.json", "spells/index.json", "class/fluff-index.json", "spells/fluff-index.json", "bestiary/index.json"]) {
    try {
      const list = JSON.parse(await fetchText(`${base}/${idx}`)) as Record<string, string>;
      const dir = idx.split("/")[0];
      for (const f of Object.values(list)) queue.push(`${dir}/${f}`);
    } catch {
      if (!/fluff-|bestiary/.test(idx)) failed.push(idx);
    }
  }
  let done = 0;
  const workers = Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const path = queue.shift()!;
      await get(path);
      onProgress?.({ phase: "files", done: ++done, total: done + queue.length, note: path });
    }
  });
  await Promise.all(workers);
  // Once every file is in: what a creature copies, and who names it, is in the other files.
  trimBestiary(files);
  return { files, failed };
}

/** Stores 5etools files in the cache and returns the source entry for them. */
export async function storeFiveTools(name: string, files: Map<string, string>, baseUrl?: string): Promise<SourceConfig> {
  const root = `5etools://${name}`;
  const urls: string[] = [];
  const groups = new Map<string, string[]>();
  for (const [path, text] of files) {
    const url = `${root}/${path}`;
    await idbFileCache.put(url, text, root);
    urls.push(url);
    const g = path.includes("/") ? path.split("/")[0] : "core lists";
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(url);
  }
  const children: IndexNode[] = [...groups.entries()].map(([g, list]) => ({
    url: `${root}#${g}`,
    name: g,
    description: "",
    version: "local",
    files: list,
    children: [],
  }));
  const tree: IndexNode = { url: root, name, description: "5etools data", version: "local", files: [], children };
  return {
    url: root,
    name,
    kind: "local",
    format: "5etools",
    importFormat: FIVETOOLS_IMPORT_FORMAT,
    baseUrl,
    tree,
    disabled: [],
    versions: {},
    lastChecked: Date.now(),
    fileCount: urls.length,
  };
}

/**
 * The 5e.tools importer's format. Raise it when the importer starts fetching files it did not before; a full import
 * of an older format is then out of date, and the app asks the user to import it again.
 *   2: magic variants, lore (fluff), bestiary beasts and Plutonium's Foundry files (2026-10-22)
 *   3: adventures.json, the adventures' names and dates (2026-11-17)
 *   4: the bestiary keeps the creatures class features and spells call, not beasts alone (2026-11-17)
 *   5: the bestiary also keeps the creatures features and spells name (a familiar's special forms, Animate Dead's
 *      skeleton and zombie), and copies are resolved before the cut (2026-12-24)
 */
export const FIVETOOLS_IMPORT_FORMAT = 5;

/**
 * Full 5e.tools imports made by an older importer: they lack files this version reads. A source without a stamp
 * (imported before stamps existed) counts as current when it already holds the format 2 files. Picked entries
 * (single items from the 5e.tools picker) are not full imports.
 */
export function outdatedFiveTools(sources: SourceConfig[]): SourceConfig[] {
  const files = (s: SourceConfig) => {
    const out: string[] = [];
    const walk = (n?: IndexNode) => {
      if (!n) return;
      out.push(...n.files);
      n.children.forEach(walk);
    };
    walk(s.tree);
    return out;
  };
  return sources.filter((s) => {
    if (s.format !== "5etools" || s.disabled.includes(s.url)) return false;
    const list = files(s);
    if (!list.some((f) => /\/races\.json$/.test(f))) return false;
    const format =
      s.importFormat ??
      (list.some((f) => /\/magicvariants\.json$/.test(f)) && list.some((f) => /\/foundry-races\.json$/.test(f))
        ? list.some((f) => /\/adventures\.json$/.test(f))
          ? 3
          : 2
        : 1);
    return format < FIVETOOLS_IMPORT_FORMAT;
  });
}
