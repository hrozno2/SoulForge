/**
 * The SRD bundle (Stage D2): the 5e.tools entries marked `srd` (SRD 5.1) or `srd52` (SRD 5.2), converted to elements, so
 * a character can be built with nothing imported. Ids stay those of the user's own 5e.tools copy, so loading both gives
 * one entry of each. Names follow the SRD where it names a thing differently ("Melf's Acid Arrow" is "Acid Arrow").
 */
import { ADDITIONS_SOURCE } from "./additions";
import { convertFiveTools } from "./fivetools";
import { followSrd, type FollowReport } from "./srdFollow";
import type { SrdSection } from "./srdPdf";
import { OWN_TEXT_TYPES, srdDescription } from "./srdText";
import type { AElement } from "./types";

export type SrdEdition = "5.1" | "5.2";
type Files = Record<string, Record<string, unknown>>;

const FLAG: Record<SrdEdition, "srd" | "srd52"> = { "5.1": "srd", "5.2": "srd52" };
/** Tables the converter reads to understand entries; they hold no entries of their own. */
const STRUCTURE = new Set(["itemProperty", "itemType", "itemTypeAdditionalEntries", "itemEntry", "itemMastery", "languageScript"]);
/** The label a bundled element shows as its source. The year is what the app reads an element's edition from. */
export const SRD_SOURCE: Record<SrdEdition, string> = { "5.1": "SRD 5.1 (2014)", "5.2": "SRD 5.2.1 (2024)" };
/** Names the SRD does not license. Nothing bundled may mention them (the guard in srdBundle.test.ts). */
export const NOT_IN_SRD =
  /player'?s handbook|dungeon master'?s guide|monster manual|forgotten realms|faer[uû]n|strahd|tiamat|bahamut|beholder|mind flayer|illithid|displacer beast|githyanki|xanathar|tasha|mordenkainen|bigby|tenser|otiluke|evard|leomund|drawmij|nystul|\bmelf\b|\brary\b/i;

const flagOf = (x: Record<string, unknown>, flag: string): unknown =>
  x[flag] ?? (x.inherits as Record<string, unknown> | undefined)?.[flag];

/** Only the marked entries of one edition, and the SRD's own name of each that it renames. */
export function srdFiles(files: Files, edition: SrdEdition): { files: Files; renames: Map<string, string> } {
  const flag = FLAG[edition];
  const renames = new Map<string, string>();
  const out: Files = {};
  // 5e.tools keeps mechanics its text does not state as data in side files ("foundry.json": the choices, uses and
  // effects of an entry, by the entry's name and book). Their entries carry no SRD mark of their own, so all of them
  // were dropped, and with them a Rogue's and a Bard's Expertise choice (found 2026-11-11). A side entry is kept when
  // the entry it belongs to is marked.
  const identity = (kind: string, x: Record<string, unknown>) =>
    `${kind}|${String(x.name).toLowerCase()}|${String(x.source).toLowerCase()}|${String(x.className ?? "").toLowerCase()}|${String(x.subclassShortName ?? "").toLowerCase()}|${String(x.level ?? "")}`;
  const isSide = (file: string) => /(^|\/)foundry[^/]*\.json$/i.test(file);
  const markedIds = new Set<string>();
  for (const [file, data] of Object.entries(files)) {
    if (isSide(file)) continue;
    for (const [kind, list] of Object.entries(data))
      if (Array.isArray(list)) for (const x of list) if (x && typeof x === "object" && flagOf(x, flag)) markedIds.add(identity(kind, x));
  }
  for (const [file, data] of Object.entries(files)) {
    const kept: Record<string, unknown> = {};
    for (const [kind, list] of Object.entries(data)) {
      if (!Array.isArray(list)) kept[kind] = list;
      else if (STRUCTURE.has(kind)) kept[kind] = list;
      else if (isSide(file)) {
        const mine = list.filter((x) => x && typeof x === "object" && markedIds.has(identity(kind, x as Record<string, unknown>)));
        if (mine.length) kept[kind] = mine;
      } else {
        const marked = list.filter((x) => x && typeof x === "object" && flagOf(x, flag));
        for (const x of marked) {
          const f = flagOf(x, flag);
          if (typeof f === "string" && typeof x.name === "string" && f !== x.name) renames.set(x.name, f);
        }
        if (marked.length) kept[kind] = marked;
      }
    }
    out[file] = kept;
  }
  return { files: out, renames };
}

const swapNames = (text: string, renames: [string, string][]) =>
  renames.reduce((t, [from, to]) => t.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), to), text);

/** The bundle's elements for one edition: converted, labelled as the SRD, with the SRD's names and only its words. */
/**
 * Tasha's optional additions to the 2014 classes' spell lists are no part of the SRD (the converter adds them from
 * 5e.tools' notes on the spells): the option, the classes' choice of it and the spells' mark all stay out.
 */
function withoutTasha(els: AElement[]): AElement[] {
  const gone = new Set(els.filter((e) => e.id.startsWith("ID_SF_ADD_TCE_EXPANDED_")).map((e) => e.id));
  if (!gone.size) return els;
  return els
    .filter((e) => !gone.has(e.id))
    .map((e) => ({
      ...e,
      supports: e.supports.filter((t) => !t.startsWith("5et tce expanded ")),
      rules: e.rules.filter((r) => !(r.kind === "select" && gone.has(r.supports))),
    }));
}

/**
 * Where 5e.tools' copy of a 2024 stat block words a line otherwise than the SRD's PDF: the Bat's Bite says "+4 to
 * hit", the Draconic Spirit's Rend "Melee Attack:", an Owl's Flyby "Opportunity Attacks". Put as the SRD has them, so
 * the word check below keeps the line; whatever else differs is dropped and listed, as everywhere in the bundle.
 */
const SRD_52_WORDING: [RegExp, string][] = [
  [/(Attack Roll:<\/i> [+-]\d+) to hit,/g, "$1,"],
  [/<i>Melee Attack:<\/i> (?=Bonus equals)/g, "<i>Melee Attack Roll:</i> "],
  [/doesn't provoke Opportunity Attacks when it/g, "doesn't provoke an Opportunity Attack when it"],
];
/** The 2014 ones: the Ghast's "Turning Defiance" and the Quasit's "Claws", which 5e.tools has otherwise. */
const SRD_51_WORDING: [RegExp, string][] = [
  [/\bTurn Defiance\./g, "Turning Defiance."],
  [/\bClaw \(Bite in Beast Form\)/g, "Claws (Bite in Beast Form)"],
];
/** The parts of a creature's stat block that are sentences. */
const STAT_BLOCK_TEXT = ["traits", "actions"];

export function srdElements(
  files: Files,
  edition: SrdEdition,
  corpus?: string,
  dropped?: string[],
  sections?: SrdSection[],
  follow?: { report?: FollowReport },
  tableRows?: string[],
): AElement[] {
  const { files: marked, renames } = srdFiles(files, edition);
  // Longest first, so a name inside a longer one is not swapped half way.
  const swaps = [...renames].sort((a, b) => b[0].length - a[0].length);
  const named = withoutTasha(convertFiveTools({ files: marked as never })).map((el) => ({
    ...el,
    name: swapNames(el.name, swaps),
    ...(el.description ? { description: swapNames(el.description, swaps).replace(/, from X?PHB\./, ".") } : {}),
  }));
  // The SRD decides: what the PDF has replaces what 5e.tools' copy says, before the word check reads the rest.
  let following = named;
  let fromPdf = new Set<AElement>();
  if (sections) {
    const f = followSrd(named, sections, edition, corpus, tableRows);
    following = f.elements;
    fromPdf = f.report.fromPdf;
    if (follow) follow.report = f.report;
  }
  const text = (el: AElement, html: string) => {
    // The generic Ability Score Improvement feat is the app's own wording of a rule, as are the types in OWN_TEXT_TYPES.
    if (!corpus || OWN_TEXT_TYPES.has(el.type) || el.name === "Ability Score Improvement") return html;
    const r = srdDescription(html, corpus, NOT_IN_SRD);
    for (const d of r.dropped) dropped?.push(`${el.type} | ${el.name} | ${d}`);
    return r.html;
  };
  // A creature's words are in its stat block, which gets the same check as a description.
  const statBlock = (el: AElement) => {
    if (el.type !== "Companion" || !corpus) return {};
    const setters = { ...el.setters };
    for (const k of STAT_BLOCK_TEXT) {
      const was = setters[k]?.value;
      if (!was) continue;
      const worded = (edition === "5.2" ? SRD_52_WORDING : SRD_51_WORDING).reduce((t, [from, to]) => t.replace(from, to), was);
      setters[k] = { ...setters[k], value: text(el, worded) };
    }
    return { setters };
  };
  return following.map((el) => ({
    ...el,
    ...statBlock(el),
    // What came from the PDF is the SRD's by definition.
    description: el.description && !fromPdf.has(el) ? text(el, el.description) : el.description,
    ...(el.sheet
      ? { sheet: { ...el.sheet, descriptions: el.sheet.descriptions?.map((d) => ({ ...d, text: d.text ? text(el, d.text) : d.text })) } }
      : {}),
    source: SRD_SOURCE[edition],
    ...ownOption(el),
  }));
}

/**
 * The options that let an older species' ability scores, languages and proficiencies be swapped are no rule of the
 * SRD (the converter offers them from a later book). They stay in the bundle, so a character that uses one keeps its
 * swap, filed as Soul Forge's own with a text of its own.
 */
export const OWN_OPTIONS: Record<string, string> = {
  ID_5ET_OPTION_TCE_CUSTOMIZED_ABILITY_SCORE_INCREASES:
    "The ability score increases your species gives you can be moved to other ability scores of your choice.",
  ID_5ET_OPTION_TCE_CUSTOMIZED_LANGUAGE: "Each language your species gives you can be replaced by another language of your choice.",
  ID_5ET_OPTION_TCE_CUSTOMIZED_PROFICIENCY:
    "Each skill proficiency your species gives you can be replaced by another skill, and each tool proficiency by another tool.",
};
function ownOption(el: AElement): Partial<AElement> {
  // Its own entry only: an id that is "__proto__" or "constructor" finds nothing (contentFixes.ts `own`).
  const text = Object.hasOwn(OWN_OPTIONS, el.id) ? OWN_OPTIONS[el.id] : undefined;
  return text
    ? { source: ADDITIONS_SOURCE, description: `<p>${text}</p><p><em>An optional rule of Soul Forge's own, not part of the SRD.</em></p>` }
    : {};
}
