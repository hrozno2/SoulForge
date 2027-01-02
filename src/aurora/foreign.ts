/**
 * Importers for characters made elsewhere: Foundry VTT (dnd5e actor JSON, including actors made with
 * the Plutonium module) and Roll20 (D&D 5e OGL sheet attributes as JSON). Both are best effort: the formats
 * change between versions, so this reads what it recognises, matches names against the loaded content, and
 * reports what it could not place.
 */
import { logEvent } from "../logbook";
import { isRoll20Store, storeToAttribs, type Attrib } from "./roll20Store";
import { repeatedPicks } from "./rulesCheck";
import { ABILITY_IDS, itemLabel, newCharacter, uid, type AbilityId, type Character, type InvItem, type PlayState } from "./character";
import type { AElement } from "./types";
import type { ARegistry } from "./registry";
import { isIncrease } from "../engine/timeline";
import { attunedItems, hitDieOf, needsAttunement, resolve, stillToChoose } from "./engine";
import { parseUsage } from "./counters";
import { buildSheet, preparePool } from "./sheet";
import { ItemIndex, resolveChosenTools } from "./startingEquipment";
import { isModern, isPlaytest } from "./edition";
import { conceptOf, nameKey } from "../engine/concepts";
import { FLANG, FTOOL } from "./foundryKeys";
import { readRecord, type ExportRecord } from "./exportRecord";
import { freeCastKey, hitDicePools, withHitDiceCount, withHitDiceSpent } from "./rest";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * A foreign file is somebody else's program's output, and a damaged one holds anything anywhere (importFuzz.test.ts):
 * a number where a list should be, an object where a name should be. These two read a field as what the importer
 * needs it to be, and as nothing when it is not that.
 */
const each = <T = any>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []); // eslint-disable-line @typescript-eslint/no-explicit-any
const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "");

/**
 * Where the file says a pick was made: the part of the character ("class:<id>", "race", "background"), or the file's
 * own item that gave it (a Foundry advancement's class, species or background item, itemRoots), and the class level.
 * `only`: the file is firm about it (Foundry's advancement record), so the pick goes there or is added by hand; a
 * background's feat does not take a class level's place.
 */
type Where = { root?: string; item?: string; level?: number; only?: boolean };

/**
 * The kind of a feat by the 2024 rules: origin, general, epic boon or fighting style (5e.tools' "category O", Aurora's
 * "Origin"). A 2014 feat has none.
 */
type FeatKind = "origin" | "general" | "epic" | "style";
function featKind(el: AElement): FeatKind | undefined {
  for (const s of el.supports) {
    if (/^(category O|Origin)$/i.test(s)) return "origin";
    if (/^(category G|General)$/i.test(s)) return "general";
    if (/^(category EB|Epic Boon)$/i.test(s)) return "epic";
    if (/^(category FS\b.*|Fighting Style)$/i.test(s)) return "style";
  }
  return undefined;
}

export interface ForeignImport {
  character: Character;
  notes: string[];
  matched: string[];
  missing: string[];
  /** Choices the file did not settle, left open for the player: "Build: Skill Proficiency (Rogue), choose 2". */
  todo: string[];
  /** Numbers the file states that Soul Forge works out differently: "AC: the file says 18, Soul Forge 16". */
  differences: string[];
}

export function detectCharacterFormat(data: unknown): "foundry" | "roll20" | "charforge" | "unknown" {
  const d = data as Json;
  if (!d || typeof d !== "object") return "unknown";
  if (d.version === 2 && d.abilityBase) return "charforge";
  if (d.system && Array.isArray(d.items)) return "foundry";
  if (Array.isArray(d.attribs) || Array.isArray(d.character?.attribs) || Array.isArray(d.attributes)) return "roll20";
  // betterR20's own file holds one character or a list.
  if (Array.isArray(d.characters) && Array.isArray(d.characters[0]?.attribs)) return "roll20";
  return "unknown";
}

/** Subclasses the 2024 Player's Handbook renamed: the 2014 name (as the name key) to the 2024 one. */
const RENAMED_2024_SUBCLASS: Record<string, string> = Object.fromEntries(
  (
    [
      ["Aberrant Mind", "Aberrant Sorcery"],
      ["Clockwork Soul", "Clockwork Sorcery"],
      ["Draconic Bloodline", "Draconic Sorcery"],
      ["Wild Magic", "Wild Magic Sorcery"],
      ["Way of the Open Hand", "Warrior of the Open Hand"],
      ["Way of Shadow", "Warrior of Shadow"],
      ["Way of Mercy", "Warrior of Mercy"],
      ["Way of the Four Elements", "Warrior of the Elements"],
      ["School of Abjuration", "Abjurer"],
      ["School of Divination", "Diviner"],
      ["School of Evocation", "Evoker"],
      ["School of Illusion", "Illusionist"],
      ["The Archfey", "Archfey Patron"],
      ["The Celestial", "Celestial Patron"],
      ["The Fiend", "Fiend Patron"],
      ["The Great Old One", "Great Old One Patron"],
    ] as const
  ).map(([a, b]) => [nameKey(a), b]),
);

// The engine's name key (concepts.ts): "Melfs Acid Arrow" (FastCharacter) and "Melf’s Acid Arrow" agree.
const normalize = (s: string) => nameKey(text(s).replace(/\(.*?\)/g, " "));

/** Keeps the words inside parentheses and after a colon: "Magic Initiate: Warlock" and "Magic Initiate (Warlock)" agree. */
const normalizeFull = (s: string) => nameKey(s);

export type Edition = "2014" | "2024";

/** Numbers a file states (Roll20 stores its sheet's results), to compare with what Soul Forge works out. */
export interface FileNumbers {
  ac?: number;
  hpMax?: number;
  proficiency?: number;
  spellDc?: number;
  spellAttack?: number;
  saves?: Partial<Record<AbilityId, number>>;
  skills?: Record<string, number>;
  passivePerception?: number;
  /** Proficiency the file records (Foundry): skill name to 1 (proficient) or 2 (expertise), saves, languages, tools. */
  skillLevels?: Record<string, number>;
  saveProficient?: AbilityId[];
  languages?: string[];
  tools?: string[];
  initiative?: number;
  speed?: number;
  /** Weapon attacks the file lists, by name, with their bonus to hit. */
  attacks?: { name: string; bonus: number }[];
}

/** The characters HTML editors write by name: quotation marks, dashes, signs. A letter with an accent is made from its parts. */
const ENTITIES: Record<string, string> = {
  ...{ nbsp: " ", lt: "<", gt: ">", quot: '"', apos: "'", amp: "&", ensp: " ", emsp: " ", thinsp: " ", shy: "", zwnj: "", zwj: "" },
  ...{ lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", lsaquo: "‹", rsaquo: "›", laquo: "«", raquo: "»" },
  ...{ ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", prime: "′", Prime: "″", minus: "−", times: "×", divide: "÷" },
  ...{ frac12: "½", frac14: "¼", frac34: "¾", deg: "°", plusmn: "±", ne: "≠", le: "≤", ge: "≥", infin: "∞", larr: "←", rarr: "→" },
  ...{ copy: "©", reg: "®", trade: "™", sect: "§", para: "¶", dagger: "†", Dagger: "‡", iexcl: "¡", iquest: "¿", ordf: "ª", ordm: "º" },
  ...{ cent: "¢", pound: "£", yen: "¥", euro: "€", sup1: "¹", sup2: "²", sup3: "³", micro: "µ", not: "¬", acute: "´", macr: "¯" },
  ...{ szlig: "ß", aelig: "æ", AElig: "Æ", oelig: "œ", OElig: "Œ", oslash: "ø", Oslash: "Ø", eth: "ð", ETH: "Ð", thorn: "þ", THORN: "Þ" },
};
const ACCENTS: Record<string, string> = {
  grave: "\u0300",
  acute: "\u0301",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  ring: "\u030a",
};
/** One HTML entity as the character it stands for; one that is not known stays as it is written. */
function entity(whole: string, name: string): string {
  if (name.startsWith("#")) {
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code).replace("\u00a0", " ") : whole;
  }
  const known = ENTITIES[name] ?? ENTITIES[name.toLowerCase()];
  if (Object.hasOwn(ENTITIES, name) || (known !== undefined && /^(nbsp|lt|gt|quot|apos|amp)$/i.test(name))) return known;
  const letter = /^([a-z])(grave|acute|circ|tilde|uml|ring|caron|cedil)$/i.exec(name);
  const mark = letter && { ...ACCENTS, caron: "\u030c", cedil: "\u0327" }[letter[2]];
  return letter && mark ? `${letter[1]}${mark}`.normalize("NFC") : whole;
}

/**
 * A text the other program keeps as HTML (a biography), as plain text: a paragraph, a line break and a list item each
 * end the line, and the whole of it is kept. It was cut at 3000 characters with every break turned into a space.
 */
function plainText(v: unknown): string {
  if (typeof v !== "string") return "";
  // In HTML a line break in the source is only a space; in a text without tags it is a line break.
  const source = /<\s*(p|br|div|li|h[1-6])\b/i.test(v) ? v.replace(/\s+/g, " ") : v;
  return source
    .replace(/\r/g, "")
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(p|div|li|h[1-6]|tr|blockquote)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);/gi, entity)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Every element with this name, by the closest match first: exact, then without parentheses, then without spaces. */
function findAllByName(reg: ARegistry, types: string[], name: string): AElement[] {
  const want = normalize(name);
  if (!want) return [];
  const pool = types.flatMap((t) => reg.ofType(t));
  const full = normalizeFull(name);
  const exact = pool.filter((e) => normalizeFull(e.name) === full);
  if (exact.length) return exact;
  const hits = pool.filter((e) => normalize(e.name) === want);
  if (hits.length) return hits;
  // "Featherfalling" and "Feather Falling", "lightcrossbow" and "Light Crossbow" are the same thing.
  const tight = want.replace(/ /g, "");
  const squeezed = pool.filter((e) => normalize(e.name).replace(/ /g, "") === tight);
  if (squeezed.length) return squeezed;
  // An option named for its effect with the thing in brackets: "Fire’s Burn (Fire Giant)" is the Fire Giant ancestry,
  // "Figurine of Wondrous Power (Bronze Griffon)" the Bronze Griffon. Only a name of two words or more, and only when
  // one element answers to it: "Water" is not the Ring of Elemental Command (Water).
  if (full.split(" ").length < 2 || /\d/.test(full)) return [];
  const bracketed = pool.filter((e) => normalizeFull(/\(([^)]+)\)\s*$/.exec(e.name)?.[1] ?? "") === full);
  return bracketed.length === 1 ? bracketed : [];
}

/**
 * Of several elements for one name, the primary provider's, as the lists show them: Aurora's content where it has
 * the element, 5e.tools' otherwise (docs/ENGINE-PLAN.md 3.1, one primary by a fixed priority).
 */
const primary = (els: AElement[]) => {
  const a = els.filter((e) => e.origin !== "5etools");
  return a.length ? a : els;
};

/** The element of that name from the character's edition when both exist (2024 when the file does not say). */
function findByName(reg: ARegistry, types: string[], name: string, edition?: Edition): AElement | undefined {
  const all = findAllByName(reg, types, name);
  if (!all.length) return undefined;
  const official = all.filter((e) => !isPlaytest(e));
  const pool = official.length ? official : all;
  const same = pool.filter((e) => isModern(e) === ((edition ?? "2024") === "2024"));
  const list = primary(same.length ? same : pool);
  return list[list.length - 1];
}

/** The names of the features an element grants by its own rules, and those they grant in turn. */
function grantedNames(reg: ARegistry, el: AElement, depth = 0, out = new Set<string>()): Set<string> {
  for (const r of el.rules) {
    if (r.kind !== "grant") continue;
    const g = reg.get(r.id);
    if (!g || out.has(featureKey(g.name))) continue;
    out.add(featureKey(g.name));
    if (depth < 1) grantedNames(reg, g, depth + 1, out);
  }
  return out;
}

/** A feature name to compare: the 2024 content writes "Level 1: Divine Order", sheets write "Divine Order". */
const featureKey = (name: string) => normalize(name.replace(/^\s*level\s+\d+\s*:\s*/i, ""));

/**
 * The edition a sheet's traits speak for, when they do: each trait name only one edition's content has is a vote
 * (2024's Luck and Magical Discoveries; 2014's Lucky and Song of Rest). Undefined on a tie or with no such name.
 */
function editionByTraits(reg: ARegistry, names: Set<string>): Edition | undefined {
  if (!names.size) return undefined;
  const seen = new Map<string, { modern: boolean; legacy: boolean }>();
  for (const type of ["Class Feature", "Archetype Feature", "Racial Trait", "Feat", "Feat Feature", "Background Feature"])
    for (const el of reg.ofType(type)) {
      const k = featureKey(el.name);
      if (!names.has(k)) continue;
      const e = seen.get(k) ?? seen.set(k, { modern: false, legacy: false }).get(k)!;
      if (isModern(el)) e.modern = true;
      else e.legacy = true;
    }
  let modern = 0;
  let legacy = 0;
  for (const e of seen.values()) {
    if (e.modern && !e.legacy) modern++;
    if (e.legacy && !e.modern) legacy++;
  }
  return modern > legacy ? "2024" : legacy > modern ? "2014" : undefined;
}

/**
 * Of the versions of a species, the one whose own traits the file lists (MPMM Orc: Adrenaline Rush; Volo's: Menacing).
 * Versions with the same traits (the Lorwyn Elf is the 2024 Elf with other lineages) are told apart by the lineage the
 * file names ("Elf, High": the Elf that has a High Elf lineage), and after that it is the one a search by name gives.
 * The first in the content was taken: a 2024 High Elf became a Lorwyn Elf with its lineage left to choose.
 */
function raceByTraits(
  reg: ARegistry,
  candidates: AElement[],
  traitNames: Set<string>,
  edition?: Edition,
  lineages: string[] = [],
): AElement | undefined {
  if (candidates.length < 2) return candidates[0];
  // The species' own name says nothing about the lineage: the 2024 Elf's is "Drow Lineage", the file's "Drow Elf".
  const GENERIC = new Set(["lineage", "legacy", "descent", "variant", "heritage", "ancestry", "the", "of"]);
  for (const x of normalizeFull(candidates[0].name).split(" ")) GENERIC.add(x);
  const words = (t: string) =>
    normalizeFull(t)
      .split(" ")
      .filter((x) => x && !GENERIC.has(x));
  const named = lineages.map(words).filter((w) => w.length);
  const offers = (c: AElement) => {
    if (!named.length) return false;
    const bare = newCharacter();
    bare.race = c.id;
    const options = resolve(bare, reg)
      .slots.filter((s) => s.root === "race" && /^(Sub Race|Race Variant|Racial Trait)$/.test(s.rule.type))
      .flatMap((s) => s.options.map((o) => new Set(words(o.name))));
    return named.some((w) => options.some((o) => w.every((x) => o.has(x))));
  };
  const byName = findByName(reg, ["Race"], candidates[0].name, edition);
  const score = (c: AElement) => {
    let n = 0;
    for (const name of grantedNames(reg, c)) if (traitNames.has(name)) n++;
    return (
      n -
      (isPlaytest(c) ? 0.5 : 0) +
      (edition && isModern(c) === (edition === "2024") ? 0.25 : 0) +
      (offers(c) ? 0.5 : 0) +
      (c === byName ? 0.01 : 0)
    );
  };
  const scored = new Map(candidates.map((c) => [c, score(c)]));
  return [...candidates].sort((a, b) => scored.get(b)! - scored.get(a)!)[0];
}

/**
 * Of the versions of a class (2014, 2024, playtest), the one whose own features the file lists. The class features
 * of ID_..._CLASS_CLERIC are ID_..._CLASS_FEATURE_CLERIC_..., so their names are counted against the file's.
 */
function classByFeatures(reg: ARegistry, name: string, featureNames: Set<string>, edition?: Edition): AElement | undefined {
  const all = findAllByName(reg, ["Class"], name);
  if (all.length < 2 || !featureNames.size) return findByName(reg, ["Class"], name, edition);
  const score = (c: AElement) => {
    let n = 0;
    for (const name of grantedNames(reg, c)) if (featureNames.has(name)) n++;
    // Tasha's Cauldron reprints the Eberron artificer with changes; the newer one wins a tie.
    return (
      n -
      (isPlaytest(c) ? 0.5 : 0) +
      (edition && isModern(c) === (edition === "2024") ? 0.25 : 0) -
      (/rising from the last war/i.test(c.source) ? 0.1 : 0) +
      (c.origin !== "5etools" ? 0.05 : 0)
    );
  };
  return [...all].sort((a, b) => score(b) - score(a))[0];
}

/** Other ways the same item is named: "Fine Clothes" is "Clothes, Fine"; "+1 Adamantine plate armor" is "Plate Armor". */
function itemNameVariants(name: string, base?: string): string[] {
  const out: string[] = [];
  const add = (n: string | undefined) => {
    const t = text(n).replace(/\s+/g, " ").trim();
    if (t && !out.includes(t)) out.push(t);
  };
  const plus = (n: string) => n.replace(/^\s*[+-]\d+\s+/, "").replace(/\s*,?\s*[+-]\d+\s*$/, "");
  const noParens = (n: string) => n.replace(/\s*\(.*?\)\s*/g, " ");
  const noMaterial = (n: string) => n.replace(/\b(adamantine|mithral|silvered|masterwork|simple|plain|wooden|common)\b/gi, " ");
  const inner = /\((.*?)\)/.exec(name)?.[1] ?? "";
  // A "+1" item is its base item with a bonus, so the base names come first; the named variant ("Shield (+1)") in
  // some content only adds the bonus and would lose the base.
  const bonus = /[+]\d/.test(name);
  const forms = [plus(name), plus(noParens(name)), noMaterial(plus(name)), noMaterial(plus(noParens(name))), plus(inner), noParens(name)];
  for (const n of bonus ? forms : [name, ...forms]) {
    add(n);
    const words = n.trim().split(/\s+/);
    // "Fine Clothes" -> "Clothes, Fine"; "Map or scroll case" -> "Case, Map or Scroll"
    if (words.length >= 2) add(`${words[words.length - 1]}, ${words.slice(0, -1).join(" ")}`);
    if (/\barmor$/i.test(n)) add(n.replace(/\s*armor$/i, ""));
    else add(`${n} Armor`);
  }
  // "Spell Scroll (1st Level) chromatic orb" is a Spell Scroll (Level 1); "Blowgun Needles" a Blowgun Needle;
  // "Slumbering Scaled Ornament" the Scaled Ornament (Slumbering); "Belt Pouch" a Pouch.
  // "Potion of Giant Strength (Fire)" is the Potion of Fire Giant Strength.
  // "Rhythm-Maker's Drum +2" is the content's "Rhythm-Maker's Drum, +2".
  const plusTail = /^(.*\S)\s*,?\s*\+(\d)$/.exec(name.trim());
  if (plusTail) add(`${plusTail[1]}, +${plusTail[2]}`);
  // "Ioun Stone of Reserve" is the Ioun Stone (Reserve).
  const ofKind = /^(.+?) of (\w+)$/i.exec(name.trim());
  if (ofKind) add(`${ofKind[1]} (${ofKind[2]})`);
  const kindOf = /^(.+?) of (.+?) \((\w+)\)$/i.exec(name.trim());
  if (kindOf) add(`${kindOf[1]} of ${kindOf[3]} ${kindOf[2]}`);
  const potion = /^potion of (\w+) resistance$/i.exec(name.trim());
  if (potion) add(`Potion of Resistance (${potion[1]})`);
  const scroll = /spell scroll\s*\(?\s*(cantrip|(\d)(?:st|nd|rd|th)?[- ]?level|level\s*(\d))/i.exec(name);
  if (scroll) add(/cantrip/i.test(scroll[1]) ? "Spell Scroll (Cantrip)" : `Spell Scroll (Level ${scroll[2] ?? scroll[3]})`);
  // Background gear written out in full: "Set of Manacles", "Small Book of Religious Text", "Amulet with a Symbol of
  // Your Chosen God", "Uniform in the Style of Your Unit".
  const lead = (n: string) => n.replace(/^(?:(?:a|an|one|set of|a set of|pair of|small|large|tiny|little)\s+)+/i, "");
  const head = (n: string) => n.replace(/\s+(?:with|from|containing|in the style|of your|of house|that|engraved)\b.*$/i, "");
  add(lead(name));
  add(head(lead(name)));
  // "10 Feet of String" is String (10 feet); "Component: Diamond" a Diamond.
  const feet = /^(\d+)\s*(?:feet|ft\.?)\s+of\s+(.+)$/i.exec(name.trim());
  if (feet) add(`${feet[2]} (${feet[1]} feet)`);
  const tag = /^(?:component|material|gem|ingredient)\s*:\s*(.+)$/i.exec(name.trim());
  if (tag) add(tag[1]);
  for (const n of [...out]) {
    if (/[^s]s$/i.test(n)) add(n.slice(0, -1));
    const w = n.split(/\s+/);
    if (w.length >= 3 && !/\(/.test(n)) add(`${w.slice(1).join(" ")} (${w[0]})`);
    if (/^belt\s+/i.test(n)) add(n.replace(/^belt\s+/i, ""));
  }
  if (base) {
    add(base);
    add(`${base} armor`);
  }
  return out;
}

const ITEM_TYPES = ["Item", "Weapon", "Armor", "Magic Item"];

/** Bonuses in a Roll20 item's modifiers that are not the item's own attack or armor numbers. */
function itemBonuses(mods: string): { stat: string; value: number }[] {
  const out: { stat: string; value: number }[] = [];
  const num = (re: RegExp) => Number(re.exec(mods)?.[1]);
  const dc = num(/Spell DC\s*\+(\d+)/i);
  const atk = num(/Spell Attack\s*\+(\d+)/i);
  const saves = num(/Saving Throws?\s*\+(\d+)/i);
  if (dc) out.push({ stat: "spellcasting:dc", value: dc });
  if (atk) out.push({ stat: "spellcasting:attack", value: atk });
  if (saves) for (const a of ABILITY_IDS) out.push({ stat: `${a}:save:misc`, value: saves });
  // "AC +1" on something that is not armor or a shield (a Ring of Protection).
  const ac = num(/(?:^|,\s*)AC\s*\+(\d+)/i);
  if (ac && !/Item Type:[^,]*(Armor|Shield)/i.test(mods)) out.push({ stat: "ac:misc", value: ac });
  return out;
}

/** Letters only, for names written with different punctuation: "Brewers supplies" and "Brewer’s Supplies". */
const tight = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z]/g, "");

/** One name's words all appear in the other ("dice" and "Dice set"), ignoring punctuation and brackets. */
function sameWords(a: string, b: string): boolean {
  // Singular words, so "Playing cards" is the "Playing card set".
  const words = (x: string) =>
    x
      .toLowerCase()
      .replace(/[’']/g, "")
      .replace(/\(.*?\)/g, " ")
      .split(/[^a-z]+/)
      .filter(Boolean)
      .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
  const [wa, wb] = [words(a), words(b)];
  if (!wa.length || !wb.length) return false;
  const [small, big] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  // Only generic words may be extra: "dice" is the "Dice set", but "flute" is not the "Pan flute".
  const GENERIC = ["set", "kit", "tool", "supplie", "supply", "instrument", "utensil", "game", "gaming", "of", "the"];
  return small.every((w) => big.includes(w)) && big.filter((w) => !small.includes(w)).every((w) => GENERIC.includes(w));
}

/** Edit distance, stopping early past `max`. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * An item name with a typo or cut short: "Cloack of elvenkind", "Travelerth's Clothes", "Armor of Magical Stre".
 * Only a single clear match counts.
 */
function fuzzyItem(reg: ARegistry, name: string, edition?: Edition): AElement | undefined {
  const want = normalizeFull(name);
  if (want.length < 8) return undefined;
  const pool = ITEM_TYPES.flatMap((t) => reg.ofType(t));
  const names = new Map<string, AElement[]>();
  for (const e of pool) {
    const k = normalizeFull(e.name);
    (names.get(k) ?? names.set(k, []).get(k)!).push(e);
  }
  const pickOf = (k: string) => findByName(reg, ITEM_TYPES, names.get(k)![0].name, edition);
  // Cut short: the start of exactly one name.
  if (want.length >= 12) {
    const starts = [...names.keys()].filter((k) => k.startsWith(want));
    if (starts.length === 1) return pickOf(starts[0]);
  }
  const max = want.length >= 14 ? 2 : 1;
  let best: string[] = [];
  let bestD = max + 1;
  for (const k of names.keys()) {
    const d = distance(want, k, max);
    if (d < bestD) {
      bestD = d;
      best = [k];
    } else if (d === bestD) best.push(k);
  }
  return bestD <= max && best.length === 1 ? pickOf(best[0]) : undefined;
}

const COUNT_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twenty: 20,
};
/** A plural noun to its singular: "potions" "potion", "javelins" "javelin", "flasks" "flask", "torches" "torch". */
const singular = (w: string) =>
  /(us|ss|is)$/i.test(w)
    ? w
    : /axes$/i.test(w)
      ? w.slice(0, -1)
      : /(ch|sh|x|ss)es$/i.test(w)
        ? w.slice(0, -2)
        : /ies$/i.test(w)
          ? `${w.slice(0, -3)}y`
          : /[^s]s$/i.test(w)
            ? w.slice(0, -1)
            : w;

/**
 * An item as a sheet writes it in words, to the item and how many: "2 potions of healing" is 2 Potion of Healing,
 * "five (5) javelins" 5 Javelin, "ammunition: arrows (20)" 20 Arrow, "arcane focus: crystal" a Crystal.
 */
export function textItem(raw: string): { name: string; qty: number } {
  let t = raw.trim();
  let qty = 1;
  const focus = /^(?:arcane|druidic|holy) (?:focus|symbol)\s*:\s*(.+)$|^holy symbol\s*:\s*(.+)$|^ammunition\s*:\s*(.+)$/i.exec(t);
  if (focus) t = (focus[1] ?? focus[2] ?? focus[3]).trim();
  const tail = /^(.*\S)\s*\((\d+)\)$/.exec(t);
  if (tail) {
    t = tail[1];
    qty = Number(tail[2]);
  }
  const lead = /^(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twenty)\s+(?:\((\d+)\)\s+)?(.+)$/i.exec(t);
  if (lead) {
    qty = Number(lead[2] ?? (/^\d+$/.test(lead[1]) ? lead[1] : COUNT_WORDS[lead[1].toLowerCase()])) || qty;
    t = lead[3];
  }
  // The head noun is the last word before "of" ("potions of healing"), or the last word.
  const of = /^(.+?)(\s+of\s+.+)$/i.exec(t);
  const head = of ? of[1] : t;
  const words = head.split(/\s+/);
  if (qty > 1 || /s$/i.test(words[words.length - 1])) words[words.length - 1] = singular(words[words.length - 1]);
  t = words.join(" ") + (of ? of[2] : "");
  return { name: t, qty };
}

/** Whether a saving throw proficiency is among the character's elements, under either source's id. */
const hasSave = (ids: ReadonlySet<string>, ability: string): boolean =>
  ids.has(`ID_5ET_SAVE_${ability.toUpperCase()}`) || ids.has(`ID_PROFICIENCY_SAVINGTHROW_${ability.toUpperCase()}`);

/**
 * What an entry the file calls a feat can be: a feat, or a part of a class, a species or a feat the file lists the same
 * way, an Eldritch Invocation, a Metamagic option and a maneuver among them.
 */
const FEATURE_TYPES = ["Feat", "Feat Feature", "Racial Trait", "Class Feature", "Archetype Feature", "Optional Feature"];

class Importer {
  ch: Character = newCharacter();
  notes: string[] = [];
  matched: string[] = [];
  missing: string[] = [];
  /** `early`: placed with the cantrips, before the open choices are filled (a spell a feat's text names). */
  private wantedChoices: {
    types: string[];
    name: string;
    label: string;
    alts?: string[];
    from?: string;
    edition?: Edition;
    early?: boolean;
    exactId?: string;
    where?: Where;
  }[] = [];
  /**
   * The part of the character each of the file's own items stands for (a Foundry class, species or background item, by
   * its id): "class:<class id>", "race" or "background". A pick the file ties to one of them goes to a choice there.
   */
  itemRoots = new Map<string, string>();
  /**
   * What a Soul Forge export says about itself (flags.soulforge on the actor, the "soulforge" attribute of a Roll20
   * file): every choice by its key with what was picked in it, and what each list has prepared.
   */
  record?: ExportRecord;
  /**
   * The file records each level's improvement as scores or as a feat (Foundry's class advancement), so the number of
   * plain score improvements is known (asiTaken) and none is assumed beyond it.
   */
  asiKnown = false;
  /** Levels with an improvement the file reached but records nothing for: assumed to be score improvements, as before. */
  asiUnsaid = 0;
  /**
   * The state of play the file records besides current hit points: what is spent and what is on the character now.
   * Spell slots as what is left of each level (Foundry's spells.spellN.value; Roll20's lvlN_slots_expended, which its
   * sheet counts down from the total), with the file's own total where it states one. `pactInRows`: the file has one
   * row of slots per level and Pact Magic's are in it (Roll20). Hit dice spent by size where the file says (Foundry's
   * classes), else as one number.
   */
  filePlay: {
    tempHp?: number;
    inspiration?: boolean;
    exhaustion?: number;
    deathSaves?: { success: number; fail: number };
    slotsLeft?: Record<string, { left: number; total?: number }>;
    pactLeft?: { left: number; total?: number };
    pactInRows?: boolean;
    hitDiceByDie?: Record<string, number>;
    hitDiceSpent?: number;
    conditions?: string[];
    concentration?: string;
    appearance?: string;
    /** Uses spent (`spent`, or what is `left`) of a feature, a spell cast without a slot, or an item, by name. */
    uses?: { name: string; id?: string; kind: "feature" | "spell" | "item"; spent?: number; left?: number }[];
  } = {};
  /** The character a Soul Forge export was made from (exportRecord.ts), for what the other format has no place for. */
  private own?: Character;

  /**
   * Starts from the character a Soul Forge export carries: everything the file's format has no field for (bonuses and
   * attacks added by hand, companions, counters, the journal, how hit points were settled, a wild shape). What the
   * format does state is left at nothing here and read from the file, so a change made in the other program counts.
   */
  takeOwn(rec: ExportRecord | undefined): void {
    const own = rec?.own;
    if (!own) return;
    this.own = own;
    const fresh = newCharacter();
    const { xp, classes, abilityBase, abilityMethod, selections, extras, prepared, inventory, coins } = fresh;
    this.ch = {
      ...structuredClone(own),
      ...{ name: this.ch.name, xp, classes, abilityBase, abilityMethod, selections, extras, prepared, inventory, coins },
      info: { ...own.info, backstory: "" },
      play: { ...own.play, ...fresh.play, conditions: [...own.play.conditions], featureUses: { ...own.play.featureUses } },
    };
    for (const k of ["race", "background", "declined", "taken"] as const) delete this.ch[k];
    for (const k of ["pactUsed", "hitDiceByDie", "exhaustion"] as const) delete this.ch.play[k];
    if (rec.damaged?.length)
      this.notes.push(
        `Soul Forge's own record in the file is damaged; these parts of it were set to their defaults: ${rec.damaged.join(", ")}.`,
      );
  }

  /** The export's record of its choices does not fit the file: they are read as from any other file, and it is said. */
  otherChoices(): void {
    // Which of a moved character's picks to swap was asked of the choices as they were.
    delete this.ch.moveDecisions;
    this.notes.push(
      "This Soul Forge export's class, species or background is not what it was exported with (changed there, or not in your loaded content), so its choices were found by name.",
    );
  }

  /**
   * An item of a Soul Forge export, put back as it was: its notes, grip, bonus, name of its own, what it is kept in.
   * How many there are, whether it is worn and what it is called are the file's. False when the record does not know it.
   */
  ownItem(
    uidIn: unknown,
    file: {
      name: string;
      qty: number;
      equipped: boolean;
      attuned: boolean;
      description?: string;
      magic?: number;
      weight?: number;
      cost?: string;
    },
  ): boolean {
    const was = typeof uidIn === "string" ? this.own?.inventory.find((x) => x.uid === uidIn) : undefined;
    const el = was?.id ? this.reg.get(was.id) : undefined;
    // Content that is not loaded here: found by name as in any file, and the rest of the entry is put back on it.
    if (!was || (was.id && !el)) return false;
    const it: InvItem = { ...was, uid: this.freeUid(was.uid), qty: file.qty, equipped: file.equipped, attuned: file.attuned };
    const same = (a: string, b: string) => a.replace(/[’‘]/g, "'").trim() === b.replace(/[’‘]/g, "'").trim();
    if (file.name && !same(file.name, itemLabel(was, el?.name))) {
      const bonus = Number(/[+](\d)\b/.exec(file.name)?.[1]) || 0;
      if (el && bonus) it.magic = bonus;
      if (el) it.label = file.name.replace(/\s*[+]\d\b/, "").trim();
      else it.custom = { ...it.custom, name: file.name };
    }
    const squash = (x: string) => x.replace(/\s+/g, "");
    if (!el && file.description !== undefined && squash(file.description) !== squash(was.custom?.description ?? ""))
      it.custom = { ...(it.custom ?? { name: file.name }), description: file.description };
    // The export writes no bonus, weight or price of its own into these fields: one that is there was given there.
    if (el && file.magic && !(Number(el.setters.attackBonus?.value) > 0) && !/[+]\d/.test(el.name)) it.magic = file.magic;
    if (!el && file.weight) it.custom = { ...(it.custom ?? { name: file.name }), weight: file.weight };
    if (!el && file.cost) it.custom = { ...(it.custom ?? { name: file.name }), cost: file.cost };
    this.ch.inventory.push(it);
    this.matched.push(el ? `${el.name} (${el.type})` : `${file.name} (your own item)`);
    if (el?.type === "Weapon") this.carried.add(normalize(el.name).replace(/ /g, ""));
    return true;
  }
  /** The rest of an exported item's entry, for one whose content is found by name here (`ownItem`). */
  ownRest(uidIn: unknown): Partial<InvItem> {
    const was = typeof uidIn === "string" ? this.own?.inventory.find((x) => x.uid === uidIn) : undefined;
    if (!was) return {};
    const { twoHanded, unlocked, container, pending, notes } = was;
    return JSON.parse(JSON.stringify({ uid: this.freeUid(was.uid), twoHanded, unlocked, container, pending, notes })) as Partial<InvItem>;
  }
  /** An entry number no item has yet: an item copied in the other program carries the same one twice. */
  private freeUid(want: string): string {
    return this.ch.inventory.some((x) => x.uid === want) ? uid() : want;
  }
  /** Spells the file has ready outside the prepared list (Foundry's "at will" and "innate": a Mystic Arcanum). */
  atWill = new Set<string>();
  /** Spells left to a class's whole list rather than placed (name key to name): named in a note if not prepared in the end. */
  private onList = new Map<string, string>();
  /** Which rules the character was made with, when the file says. Picks the 2014 or 2024 version of a name. */
  edition?: Edition;
  /** Weapons the character carries, for weapon mastery when the file names none. */
  private carried = new Set<string>();
  private scores: Partial<Record<AbilityId, number>> = {};
  /** Spells the file marks as prepared, by name. */
  prepared = new Set<string>();
  /** The file says which spells are prepared (Foundry and Roll20 do); otherwise every listed spell counts. */
  preparedKnown = false;
  /** Spells the file marks as always prepared (Foundry's 2): had from a feature, not the class's list to prepare from. */
  always = new Set<string>();
  /** Species traits the file lists, to tell versions of a species apart. */
  speciesTraits = new Set<string>();
  private index?: ItemIndex;
  /**
   * What each source in the file chose, by source name (Foundry records it: the Druid took Nature and Survival, the
   * Skilled feat took Insight and Perception). A choice of that source takes from its own picks.
   */
  sourced = new Map<string, Record<"skills" | "expertise" | "tools" | "languages" | "saves", Set<string>>>();
  /** The sources of the choice being filled: its owner, and the class, species or background it belongs to. */
  private slotSources: string[] = [];
  /** The name the file gives a background the content lacks (the Custom Background stands in for it). */
  missingBackground = "";
  /** Records a pick a source made. */
  sourcedPick(source: string, kind: "skills" | "expertise" | "tools" | "languages" | "saves", value: string): void {
    const key = normalize(source);
    if (!key) return;
    const rec =
      this.sourced.get(key) ??
      this.sourced
        .set(key, { skills: new Set(), expertise: new Set(), tools: new Set(), languages: new Set(), saves: new Set() })
        .get(key)!;
    rec[kind].add(value.toLowerCase());
  }
  /** Everything the character has while the choice is being filled. */
  private slotHas: ReadonlySet<string> = new Set();
  /**
   * Whether a feat's saving throw is this one: a save the file is proficient in and the character does not have yet
   * from its class. A Wizard's Resilient took Wisdom, which every Wizard has, for the file's Constitution. What the
   * file records under the feat itself settles it before the plain list of proficient saves.
   */
  private saveFromHere(ab: AbilityId): boolean {
    const had = (a: string) => hasSave(this.slotHas, a);
    const given = this.slotSources.flatMap((x) => [...(this.sourced.get(x)?.saves ?? [])]).filter((a) => !had(a));
    return !had(ab) && (given.length ? given.includes(ab) : this.hints.saves.has(ab));
  }
  /** Option names that, without their brackets, name several options of the choice being filled. */
  private ambiguous = new Set<string>();
  /** How many times the file lists each feat: a repeatable feat (Skilled, Magic Initiate) is taken no more often. */
  private featCount = new Map<string, number>();
  /**
   * A Soul Forge export names a feat twice: among the picks of the class or species that took it, and as an item of
   * its own. Counted apart, and the larger number is how often it was taken (once, for the species' Skilled; counted
   * together it was two, and a level left open took Skilled a second time).
   */
  private featPicked = new Map<string, number>();
  private featListed = new Map<string, number>();
  /** How many level-up improvements the file records as ability scores rather than feats. */
  asiTaken = 0;
  /** The increases a background or species of the file gave, by its name (Foundry: Strength 2, Constitution 1). */
  increases = new Map<string, Partial<Record<AbilityId, number>>>();
  /**
   * An option of increases that is what the file's background or species gave: "+2 Strength" where it gave 2, the
   * "+2, +1" split where it gave those, the set of three abilities that holds them. The highest scores decided it
   * before, and a background that raised Constitution raised Dexterity here (audit 2026-12-25).
   */
  private increaseScore(o: AElement): number {
    const given = this.slotSources.map((x) => this.increases.get(x)).find(Boolean);
    if (!given) return 0;
    const isAbility = (n: string): n is AbilityId => (ABILITY_IDS as readonly string[]).includes(n);
    const stats = o.rules.flatMap((x) => (x.kind === "stat" && isAbility(x.name) ? [[x.name, Number(x.value)] as const] : []));
    if (stats.length) return stats.every(([a, n]) => given[a] === n) ? 50 : 0;
    const shape = (xs: number[]) => xs.sort((a, b) => b - a).join();
    // "+2, +1" (Aurora), "+2 to one score and +1 to another score" and "+1 to 3 scores" (5e.tools).
    const split = [...o.name.matchAll(/\+(\d)(?: to (\d) scores)?/g)].flatMap((m) => Array<number>(Number(m[2] ?? 1)).fill(Number(m[1])));
    if (split.length > 1) return shape(split) === shape(Object.values(given)) ? 50 : 0;
    const named = ABILITY_IDS.filter((a) => o.name.toLowerCase().includes(a));
    return named.length > 1 && Object.keys(given).every((a) => (named as string[]).includes(a)) ? 50 : 0;
  }
  /** Spells no choice can hold yet: tried again once the other choices are made (a Magic Initiate list). */
  private deferring = false;
  private deferred: {
    types: string[];
    name: string;
    label: string;
    alts?: string[];
    from?: string;
    edition?: Edition;
    exactId?: string;
    where?: Where;
  }[] = [];
  /** What the file says the character has, used to fill open choices (skills, languages, tools, expertise, saves). */
  hints = {
    skills: new Set<string>(),
    expertise: new Set<string>(),
    tools: new Set<string>(),
    languages: new Set<string>(),
    saves: new Set<string>(),
    names: new Set<string>(),
    masteries: new Set<string>(),
    size: "",
    armor: new Set<string>(),
    weapons: new Set<string>(),
    spells: new Set<string>(),
    resist: new Set<string>(),
  };

  /**
   * A feature or option name the file lists. "Replicate Bag of Holding" is the Replicate Magic Item infusion with
   * the Bag of Holding; "Channel Divinity: Path to the Grave" is also "Path to the Grave".
   */
  addName(n: string): void {
    const t = n.trim();
    if (!t) return;
    this.hints.names.add(normalizeFull(t));
    // "Elven Lineage, Wood Elf" also names the Wood Elf lineage.
    const comma = /^[^,]+,\s*(.+)$/.exec(t);
    if (comma) this.hints.names.add(normalizeFull(comma[1]));
    const rep = /^replicate\s+(?:magic item\s*)?[:(-]?\s*(.+?)\)?$/i.exec(t);
    if (rep) {
      this.hints.names.add("replicate magic item");
      this.hints.names.add(normalizeFull(rep[1]));
    }
    const colon = /^[^:]+:\s*(.+)$/.exec(t);
    if (colon) this.hints.names.add(normalizeFull(colon[1]));
  }

  /**
   * A background the content lacks (homebrew, or a book not loaded) becomes the Custom Background, so the skills,
   * tools and languages the file lists still have a place; its choices are filled from the file.
   */
  customBackground(): void {
    const name = this.missing.find((m) => / \(background\)$/.test(m));
    if (this.ch.background || !name) return;
    const custom = this.reg.ofType("Background").find((e) => /^custom background$/i.test(e.name));
    if (!custom) return;
    this.ch.background = custom.id;
    this.missingBackground = name.replace(/ \(background\)$/, "");
    this.notes.push(
      `${name.replace(/ \(background\)$/, "")} is not in your loaded content, so the character has a Custom Background with the skills, tools and languages from the file.`,
    );
  }

  /** The 2024 books drop the wizard from some spell names: "Tiny Hut" is Leomund's Tiny Hut, "Arcane Hand" Bigby's Hand. */
  renamedSpell(name: string): AElement[] {
    const RENAMED: Record<string, string> = { "arcane hand": "Bigby’s Hand", "arcane sword": "Mordenkainen’s Sword" };
    const tail = normalize(name);
    if (RENAMED[tail]) return findAllByName(this.reg, ["Spell"], RENAMED[tail]);
    return this.reg.ofType("Spell").filter((e) => {
      const n = normalize(e.name.replace(/^[\w-]+[’']s\s+/, ""));
      return n === tail && n !== normalize(e.name);
    });
  }

  /** A language the file lists; "Any" and blanks say nothing. */
  addLanguage(n: string): void {
    for (const part of text(n).split(/[,;]/)) {
      const l = part
        .replace(/\(.*?\)/g, "")
        .trim()
        .toLowerCase();
      if (l && !/^(any|other|none|-)$/.test(l)) this.hints.languages.add(l);
    }
  }

  constructor(private reg: ARegistry) {}

  /** Remember something to put into whichever choice can hold it once the character is shaped. */
  /** `from` names where the file says it came from ("magic initiate"), to pick the choice that holds it. */
  /** Spells the file marks prepared that were left to the class list (name to element), checked at the end. */
  private leftToPrepare = new Map<string, string>();
  /** `exactId`: the file names the element itself (a Soul Forge export's flags.soulforge.id); no search by name. */
  want(
    types: string[],
    name: string,
    label: string,
    alts: string[] = [],
    from?: string,
    edition?: Edition,
    early?: boolean,
    exactId?: string,
    where?: Where,
  ): void {
    // A subclass the 2024 rules renamed, named the old way on a 2024 character ("Sorcerer 20 (Aberrant Mind)"): the
    // 2024 subclass first, the old name as the fallback (FastCharacter fc141 took Tasha's Aberrant Mind).
    const renamed = types.includes("Archetype") ? RENAMED_2024_SUBCLASS[normalize(name)] : undefined;
    if (renamed && (edition ?? this.edition) === "2024") {
      alts = [name, ...alts];
      name = renamed;
    }
    if (name && label === "spell") this.hints.spells.add(normalize(name));
    if (name && label === "feat") {
      const k = normalize(name);
      const tally = exactId && where?.root ? this.featPicked : this.featListed;
      tally.set(k, (tally.get(k) ?? 0) + 1);
      this.featCount.set(k, Math.max(this.featPicked.get(k) ?? 0, this.featListed.get(k) ?? 0));
    }
    if (name) this.wantedChoices.push({ types, name, label, alts, from, edition, early, exactId, where });
  }

  addItem(
    name: string,
    qty: number,
    equipped: boolean,
    attuned: boolean,
    extra: {
      base?: string;
      magic?: number;
      bonuses?: { stat: string; value: number }[];
      edition?: Edition;
      /** The element itself, when the file names it (a Soul Forge export's flags.soulforge.id). */
      el?: AElement;
      /** What the file says of the item, kept with one the content lacks. */
      custom?: Partial<NonNullable<InvItem["custom"]>>;
      rest?: Partial<InvItem>;
    } = {},
  ): InvItem {
    const edition = extra.edition ?? this.edition;
    // How sheets write a count, a plural or a focus: "2 potions of healing", "five (5) javelins", "ammunition:
    // arrows (20)", "arcane focus: crystal", "holy symbol: amulet". The item itself, and how many.
    // Only when the spoken form names an item: "Bracers" stays Bracers, "10 Feet of String" stays for the rules below.
    const spoken = textItem(name);
    if (
      spoken.name !== name &&
      !findByName(this.reg, ITEM_TYPES, name, edition) &&
      itemNameVariants(spoken.name).some((v) => findByName(this.reg, ITEM_TYPES, v, edition))
    ) {
      name = spoken.name;
      if (qty > 0 && qty <= 1) qty = spoken.qty;
    }
    // "Crossbow Bolts (20)" and "Blowgun Needles (50)" are a count of the item.
    const count = /^(.*\S)\s*\((\d{1,4})\)$/.exec(name);
    // None left of it is none, not one: an item used up keeps its line (audit 2026-12-28).
    const given = Math.max(0, qty);
    if (count && qty <= 1) {
      name = count[1];
      if (qty > 0) qty = Number(count[2]);
    }
    // "Spell Scroll: Detect Poison and Disease" is a scroll of that spell's level.
    const scrollOf = /^spell scroll\s*[:\-–]\s*(.+)$/i.exec(name.trim());
    if (scrollOf && !extra.base) {
      const sp = findByName(this.reg, ["Spell"], scrollOf[1], this.edition) ?? this.renamedSpell(scrollOf[1])[0];
      const lv = Number(sp?.setters.level?.value ?? NaN);
      if (sp && Number.isFinite(lv)) extra = { ...extra, base: lv === 0 ? "Spell Scroll (Cantrip)" : `Spell Scroll (Level ${lv})` };
    }
    let el: AElement | undefined = extra.el;
    for (const c of itemNameVariants(name, extra.base)) {
      if (el) break;
      el = findByName(this.reg, ITEM_TYPES, c, edition);
    }
    // A magic weapon named for its base: "+1 Shortsword of Vengeance" is a shortsword (the Sword of Vengeance), so
    // it is the base weapon with the magic item's name and bonus, and it has an attack.
    const ofMagic = !el ? /^(?:\+(\d)\s+)?(.+?)\s+of\s+(.+)$/i.exec(name.trim()) : null;
    if (ofMagic) {
      const weapon = findByName(this.reg, ["Weapon"], ofMagic[2], edition);
      if (weapon) {
        el = weapon;
        extra = { ...extra, magic: extra.magic || Number(ofMagic[1]) || 0 };
      }
    }
    // The names starting equipment uses ("Holy Symbol" is an Amulet, Emblem or Reliquary), then typos and cut-off names.
    if (!el) el = (this.index ??= new ItemIndex(this.reg)).find(name);
    for (const c of itemNameVariants(name, extra.base).slice(0, 4)) if (!el) el = fuzzyItem(this.reg, c, edition);
    // "Rusty Manacles", "Cracked Hourglass", "Pale Robes": plain adventuring gear with a describing word in front.
    const words = name
      .replace(/^(?:a|an|set of|pair of)\s+/i, "")
      .trim()
      .split(/\s+/);
    const plainWord =
      /^(rusty|cracked|pale|old|worn|broken|battered|tattered|dirty|torn|small|large|little|simple|plain|wooden|iron|steel|leather|silk|black|white|red|blue|green|pink|gr[ae]y|brown|golden|gold|silver|copper|travel|spare|cheap|sturdy)$/i;
    if (!el && words.length === 2 && plainWord.test(words[0]))
      el = findAllByName(this.reg, ["Item"], words[1]).find((e) => !e.compendiumHidden);
    // Ammunition comes in bundles: the content's "Arrows (20)" is twenty arrows as one item of one pound. A file that
    // names the bundle counts bundles (1 "Arrows (20)"); one that counts pieces ("Arrows", 60) has that many arrows,
    // three bundles. The count was multiplied either way: 60 arrows became 60 bundles (60 lb), and Soul Forge's own
    // "Arrows (20)" came back as twenty of them.
    const bundle = Number(/\((\d{1,4})\)\s*$/.exec(el?.name ?? "")?.[1]) || 0;
    if (bundle > 1) {
      const named = count ? Number(count[2]) : 0;
      qty = named === bundle ? given : Math.ceil((named ? given * named : given) / bundle);
    }
    // "+1 Shield", "Rapier +1" and "Requital (+2 The Emerald Blade)" are a base item with a bonus.
    // An element that is already the magic version ("Rhythm-Maker's Drum, +2") carries its own bonus.
    // So does a magic weapon whose bonus is on the element ("+1 Shortsword of Vengeance": 5e.tools' Shortsword of
    // Vengeance has its attack bonus of 1; counted again, the attack was one too high, FastCharacter fc39).
    const ownBonus = !!el && (/[+]\d/.test(el.name) || Number(el.setters.attackBonus?.value) > 0);
    const magic = ownBonus ? 0 : extra.magic || Number(/[+]([1-3])\b/.exec(name)?.[1]) || 0;
    const plain = name
      .replace(/[+]\d\s*/g, "")
      .replace(/\(\s*\)/g, "")
      .replace(/\s+/g, " ")
      .replace(/\s*,\s*$/, "")
      .trim();
    const label = el && normalize(plain) !== normalize(el.name) && normalizeFull(plain) !== normalizeFull(el.name) ? plain : undefined;
    // A custom item's bonuses the file applies (Roll20 item modifiers) become custom bonuses named after it.
    if (!el)
      for (const bo of extra.bonuses ?? [])
        this.ch.customStats.push({ id: uid(), stat: bo.stat, value: bo.value, note: `${name} (from the file)` });
    const it: InvItem = {
      uid: uid(),
      id: el?.id ?? "",
      qty: Math.max(0, qty),
      equipped,
      attuned,
      custom: el ? undefined : { ...extra.custom, name },
      ...(label ? { label } : {}),
      ...(el && magic ? { magic } : {}),
      ...extra.rest,
    };
    this.ch.inventory.push(it);
    (el ? this.matched : this.missing).push(el ? `${el.name} (${el.type})` : `${name} (item, kept as a custom item)`);
    if (el?.type === "Weapon") this.carried.add(normalize(el.name).replace(/ /g, ""));
    return it;
  }

  private score(slotName: string, optionName: string, scores: Partial<Record<AbilityId, number>>, el?: AElement): number {
    const n = optionName.toLowerCase().trim();
    const inner = /\((.*)\)\s*$/.exec(n)?.[1]?.trim() ?? n;
    const h = this.hints;
    // A choice of expertise whose options are named by the bare skill (the 2024 Wizard's Scholar: "Arcana",
    // "Investigation"): the skill the file has expertise in, not merely one it is proficient in. The choice's own name
    // says it (the key in front of it is an element id, and "Expertise" there says nothing).
    const forExpertise = /\bexpertise\b/i.test(slotName.replace(/^\S*#\S*\s/, "")) && SKILL_NAMES.includes(n);
    // A Soul Forge export records every pick (this.record): a choice open there was open, and is not settled by the
    // scores or by a default.
    const guess = !this.record;
    // A choice whose source the file says chose something of this kind takes from those picks only: a class's
    // skill list does not take the skills a feat chose.
    const kind: "skills" | "expertise" | "tools" | "languages" | undefined =
      el?.type === "Language"
        ? "languages"
        : /^tool proficiency/.test(n)
          ? "tools"
          : /^skill expertise/.test(n) || forExpertise
            ? "expertise"
            : /^skill proficiency/.test(n) || SKILL_NAMES.includes(n) || SKILL_NAMES.includes(inner)
              ? "skills"
              : undefined;
    if (kind) {
      const recs = this.slotSources.map((x) => this.sourced.get(x)?.[kind]).filter((x): x is Set<string> => !!x && x.size > 0);
      if (recs.length) {
        const value = kind === "languages" ? n : kind === "tools" ? inner : SKILL_NAMES.includes(n) ? n : inner;
        const hit = recs.some((rec) => [...rec].some((x) => tight(x) === tight(value) || (kind === "tools" && sameWords(x, value))));
        return hit ? 100 : 0;
      }
    }
    if (/^skill expertise/.test(n)) return h.expertise.has(inner) ? 100 : 0;
    if (forExpertise) return h.expertise.has(n) ? 100 : 0;
    if (/^skill proficiency/.test(n)) return h.skills.has(inner) ? 90 : 0;
    if (/^tool proficiency/.test(n)) {
      // The same tool by name first; then a name inside the other one, but only as whole words: "dice" is the "Dice
      // set", while "lute" is not the "Flute" and "flute" is not the "Pan flute".
      if ([...h.tools].some((t) => tight(t) === tight(inner))) return 100;
      return [...h.tools].some((t) => sameWords(t, inner)) ? 60 : 0;
    }
    // Without the brackets only when that names one option: "Cloud's Jaunt" is "Cloud's Jaunt (Cloud Giant)", but
    // "Resilient" names all of "Resilient (Strength)" to "Resilient (Charisma)".
    if (h.names.has(normalizeFull(optionName)) || (h.names.has(normalize(optionName)) && !this.ambiguous.has(normalize(optionName))))
      return 100;
    // "Infernal Legacy" for a file that says "Tiefling, Infernal": the option without its kind word.
    const core = normalize(optionName)
      .replace(/\b(legacy|lineage|ancestry|heritage|descent)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (core && core !== normalize(optionName) && h.names.has(core)) return 100;
    // A one-word option the file names as part of a longer name: "Witherbloom" in "Witherbloom Initiate".
    const word = normalize(optionName);
    if (word.length >= 6 && !word.includes(" ") && [...h.names].some((x) => x.startsWith(`${word} `))) return 60;
    // Weapon mastery options read "Longsword (Sap)".
    const mastery = normalize(optionName).replace(/ /g, "");
    if (
      h.masteries.size
        ? h.masteries.has(mastery)
        : /\((cleave|graze|nick|push|sap|slow|topple|vex)\)/i.test(optionName) && this.carried.has(mastery)
    )
      return 100;
    if (h.size && n === h.size) return 100;
    if (h.languages.has(n) || [...h.languages].some((l) => tight(l) === tight(n))) return 100;
    // "Strength", "Resilient (Strength)" and "Ability Score Increase (Strength)" all name an ability.
    const ab = ABILITY_IDS.find((a) => a === n || (a === inner && /^(resilient|ability score|increase|improvement)/.test(n)));
    if (ab) {
      const total = scores[ab] ?? 0;
      // A feat that grants a saving throw proficiency is best spent on one the class does not already give.
      if (/resilient/i.test(slotName) || /^resilient/.test(n)) return this.saveFromHere(ab) ? 60 - total : -total;
      return guess ? total : 0;
    }
    // A saving throw choice (5e.tools' Resilient: "Saving Throw Proficiency (Constitution)"): a save the file is
    // proficient in. The ones the character already has are not offered.
    const save = /^saving throw proficiency \((\w+)\)$/.exec(n)?.[1] as AbilityId | undefined;
    if (save && (ABILITY_IDS as readonly string[]).includes(save)) return this.saveFromHere(save) ? 100 : 0;
    if (h.skills.has(n)) return h.expertise.has(n) ? 95 : 90;
    // "Strength +1, Dexterity +1" style options: favour the abilities the character is best at.
    const mentioned = ABILITY_IDS.filter((a) => n.includes(a));
    // Resilient's own increase ("+1 Constitution" in "Resilient (+1)") is the ability of the saving throw it gives:
    // the same rule as for "Resilient (Constitution)" above. By the highest score it took Dexterity for a Bard whose
    // file has the Constitution save, and the saving throw, which follows the increase, was left to choose.
    if (mentioned.length === 1 && /[+]\d/.test(n) && /resilient/i.test(slotName)) {
      const total = scores[mentioned[0]] ?? 0;
      return this.saveFromHere(mentioned[0]) ? 60 - total : -total;
    }
    if (guess && mentioned.length && /[+]\d/.test(n)) return 2 + mentioned.reduce((t, a) => t + (scores[a] ?? 0), 0) / 10;
    // Without data, a level choice takes the plain score improvement rather than an arbitrary feat, and Medium size.
    if (guess && (/^ability score improvement/.test(n) || n === "medium")) return 1;
    return 0;
  }

  /**
   * An option that brings armor or weapon training (the Protector divine order: heavy armor, martial weapons) fits
   * when the file lists that training and does not when the file lacks it.
   */
  /**
   * A "choose one set" option ("Two languages", "One language and one tool"): how many of the file's trainings the
   * character does not have yet would find a place in it. The set that holds what the file lists wins; a set asking
   * for more of a kind than the file has left counts against it a little, so an even fit beats an overfull one.
   */
  private setFit(o: AElement, had: Set<string | undefined>): number {
    if (o.type !== "Training Option") return 0;
    const slug = (x: string) =>
      x
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    const left = (kind: string, set: Set<string>) => [...set].filter((x) => !had.has(`${kind}:${slug(x)}`)).length;
    const avail: Record<string, number> = {
      language: left("language", this.hints.languages),
      tool: left("tool", this.hints.tools),
      skill: left("skill", this.hints.skills),
    };
    let sc = 0;
    for (const r of o.rules) {
      if (r.kind !== "select") continue;
      const kind =
        r.type === "Language" ? "language" : /5et tool/.test(r.supports) ? "tool" : /5et skill/.test(r.supports) ? "skill" : undefined;
      if (!kind) continue;
      const fit = Math.min(r.number, avail[kind]);
      avail[kind] -= fit;
      sc += fit * 30 - (r.number - fit) * 5;
    }
    return sc;
  }

  private trainingScore(o: AElement): number {
    const h = this.hints;
    if (!h.armor.size && !h.weapons.size) return 0;
    const names: string[] = [];
    const walk = (el: AElement, depth: number) => {
      for (const r of el.rules) {
        if (r.kind !== "grant") continue;
        const g = this.reg.get(r.id);
        if (!g) continue;
        if (g.type === "Proficiency") names.push(g.name.toLowerCase());
        else if (depth < 2) walk(g, depth + 1);
      }
    };
    walk(o, 0);
    let sc = 0;
    for (const n of names) {
      const armor = /armor proficiency \((light|medium|heavy) armor\)|armor proficiency \((shields?)\)/.exec(n)?.slice(1).find(Boolean);
      const weapon = /weapon proficiency \((simple|martial) weapons\)/.exec(n)?.[1];
      if (armor) sc += [...h.armor].some((a) => a.startsWith(armor.slice(0, 4))) ? 40 : -10;
      if (weapon) sc += h.weapons.has(weapon) ? 40 : -10;
    }
    return sc;
  }

  /**
   * A choice of class spell list (Magic Initiate: Wizard): the class whose list holds the most of the file's spells.
   * Mage Hand, Message and Find Familiar point to the wizard.
   */
  private spellListScore(o: AElement): number {
    const cls = /^(?:magic initiate\s*[:(]\s*)?(artificer|bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard)\)?$/i.exec(
      o.name.trim(),
    )?.[1];
    if (!cls || !this.hints.spells.size) return 0;
    let n = 0;
    // Only spells the character's own classes do not have count: those are the ones a feat brought.
    const own = new Set(this.ch.classes.map((c) => (this.reg.get(c.classId)?.name ?? "").toLowerCase()));
    const offList = (sp: AElement) => !sp.supports.some((x) => own.has(x.toLowerCase()));
    const offNames = new Set(
      this.reg
        .ofType("Spell")
        .filter((sp) => this.hints.spells.has(normalize(sp.name)))
        .filter((sp) => !this.reg.ofType("Spell").some((o) => normalize(o.name) === normalize(sp.name) && !offList(o)))
        .map((sp) => normalize(sp.name)),
    );
    for (const name of offNames)
      if (
        this.reg.ofType("Spell").some((sp) => normalize(sp.name) === name && sp.supports.some((x) => x.toLowerCase() === cls.toLowerCase()))
      )
        n++;
    // The feat may use the character's own class list (a cleric's Magic Initiate: Cleric for two more cleric
    // cantrips). Without spells from outside the class, the own list is the likelier pick, but still a guess.
    if (!n && own.has(cls.toLowerCase())) return 0.4;
    // Counted once per spell name, at most a point each; enough to beat a guess, not a file's named choice.
    return Math.min(n, 20) * 2;
  }

  /**
   * An option that grants a damage resistance the file lists and nothing else gives yet (a draconic sorcerer's
   * Elemental Affinity: poison when the tiefling already covers fire).
   */
  private resistScore(o: AElement, has: Set<string>): number {
    if (!this.hints.resist.size) return 0;
    let sc = 0;
    for (const r of o.rules) {
      if (r.kind !== "grant") continue;
      const m = /DAMAGE_RESISTANCE_([A-Z]+)$/.exec(r.id);
      if (!m) continue;
      sc += this.hints.resist.has(m[1].toLowerCase()) ? (has.has(r.id) ? 5 : 40) : -5;
    }
    return sc;
  }

  /** An option that grants spells the file lists (a Divine Soul's Good affinity brings Cure Wounds). */
  private grantedSpellScore(o: AElement): number {
    if (!this.hints.spells.size) return 0;
    let n = 0;
    for (const r of o.rules) {
      // A spell granted outright, or the spell a choice starts on (Divine Soul: Cure Wounds for Good).
      const id = r.kind === "grant" ? r.id : (r as { default?: string }).default;
      const g = id ? this.reg.get(id) : undefined;
      if (g?.type === "Spell" && this.hints.spells.has(normalize(g.name))) n++;
    }
    return n * 30;
  }

  /**
   * Fills the open choices the file speaks to. A choice the file says nothing about is left open for the player
   * (decision D1): it shows in the import report's to-do list, not filled with a guess. Ability score choices are
   * the exception: the file's scores settle them.
   */
  /**
   * The assignment solver (docs/ENGINE-PLAN.md 3.6): the trainings the file states (skills, expertise, languages,
   * tools) against every open choice that can hold them, matched all at once so each fact finds a place when one
   * exists. One at a time, a broad choice could take a skill that only it could hold for another. Deterministic:
   * facts and choices in sorted order, augmenting paths (Kuhn's algorithm).
   */
  private assignTrainings(start: Character): Character {
    const r = resolve(start, this.reg);
    const slug = (x: string) =>
      x
        .toLowerCase()
        .replace(/['’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
    const had = new Set(r.active.map((a) => conceptOf(a.el)).filter(Boolean) as string[]);
    const facts = [
      ...[...this.hints.skills].map((x) => `skill:${slug(x)}`),
      ...[...this.hints.expertise].map((x) => `expertise:${slug(x)}`),
      ...[...this.hints.languages].map((x) => `language:${slug(x)}`),
      ...[...this.hints.tools].map((x) => `tool:${slug(x)}`),
    ]
      .filter((k, i, a) => a.indexOf(k) === i && !had.has(k))
      // A skill the file also gives expertise in goes first: the expertise needs the proficiency.
      .sort(
        (a, b) =>
          Number(this.hints.expertise.has(b.replace(/^skill:/, "").replace(/-/g, " "))) -
            Number(this.hints.expertise.has(a.replace(/^skill:/, "").replace(/-/g, " "))) || a.localeCompare(b),
      );
    if (!facts.length) return start;
    // One node per open place in a training choice.
    const places: { key: string; options: Map<string, string> }[] = [];
    // The Custom Background standing in for one the content lacks comes last: what the file lists belongs first to the
    // species and class that really give it (a Half-Elf's third language is the Half-Elf's, not the stand-in's).
    const standIn = (s: (typeof r.slots)[number]) => Number(!!this.missingBackground && s.root === "background");
    for (const s of [...r.slots].sort((a, b) => standIn(a) - standIn(b) || a.key.localeCompare(b.key))) {
      if (s.rule.optional || s.defaulted || !["Proficiency", "Language"].includes(s.rule.type)) continue;
      const free = s.rule.number - s.chosen.length;
      if (free <= 0) continue;
      const options = new Map<string, string>();
      for (const o of s.options) {
        const k = conceptOf(o);
        if (k && !s.blocked.has(o.id) && !s.chosen.includes(o.id) && !options.has(k)) options.set(k, o.id);
      }
      for (let i = 0; i < free; i++) places.push({ key: s.key, options });
    }
    const placeOf = new Map<string, number>(); // fact -> place
    const factAt = new Map<number, string>(); // place -> fact
    const tryFact = (f: string, seen: Set<number>): boolean => {
      for (let p = 0; p < places.length; p++) {
        if (!places[p].options.has(f) || seen.has(p)) continue;
        seen.add(p);
        const other = factAt.get(p);
        if (other === undefined || tryFact(other, seen)) {
          factAt.set(p, f);
          placeOf.set(f, p);
          return true;
        }
      }
      return false;
    };
    for (const f of facts) tryFact(f, new Set());
    if (!factAt.size) return start;
    const selections = { ...start.selections };
    for (const [p, f] of [...factAt].sort((a, b) => a[0] - b[0])) {
      const { key, options } = places[p];
      const id = options.get(f)!;
      const now = selections[key] ?? r.slots.find((s) => s.key === key)!.chosen;
      if (!now.includes(id)) selections[key] = [...now, id];
    }
    return { ...start, selections };
  }

  private fillOpen(start: Character, scores: Partial<Record<AbilityId, number>>, skipSpells = false): Character {
    let cur = this.assignTrainings(start);
    // When the file says nothing, an option from the same books as the character beats one from elsewhere
    // (a 2024 fighter's weapon mastery is a longsword, not a firearm from the Dungeon Master's Guide).
    const own = new Set(
      [...start.classes.map((c) => c.classId), start.race ?? "", start.background ?? ""]
        .map((id) => this.reg.get(id)?.source)
        .filter(Boolean) as string[],
    );
    const skip = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const r = resolve(cur, this.reg);
      this.slotHas = r.ids;
      // The narrowest choice first: a class's skill list before a background that takes any skill, so the file's
      // skills land where only they fit.
      const open = r.slots
        .filter(
          (s) =>
            !skip.has(s.key) &&
            !(skipSpells && s.rule.type === "Spell") &&
            // Open in the Soul Forge export this file is: it stays open, to choose.
            !this.record?.open.includes(s.key) &&
            !s.rule.optional &&
            !s.defaulted &&
            s.chosen.length < s.rule.number &&
            s.options.length,
        )
        .sort((a, b) => a.options.length - b.options.length)[0];
      if (!open) break;
      const taken = new Set(open.chosen);
      const feats = new Map<string, number>();
      for (const a of r.active) if (a.el.type === "Feat") feats.set(normalize(a.el.name), (feats.get(normalize(a.el.name)) ?? 0) + 1);
      // A feat the file lists once is taken once, even where the content lets it repeat.
      // The file's list of feats is the whole list: a feat it does not name is not taken (the score improvements it
      // records stay score improvements).
      // A background's feat given as the feat's own part (the Sage's ID_..._MAGIC_INITIATE_WIZARD) counts too.
      for (const a of r.active) {
        if (a.el.type === "Feat") continue;
        const base = this.reg.ofType("Feat").find((f) => a.el.id.startsWith(`${f.id}_`) && !r.active.some((b) => b.el.id === f.id));
        if (base) feats.set(normalize(base.name), (feats.get(normalize(base.name)) ?? 0) + 1);
      }
      // Only when picking a feat: a feat's own choice whose options are stored as feats ("Resilient (Constitution)")
      // is settled by the file's other data.
      const featPick = open.owner.type !== "Feat";
      const spent = (o: AElement) =>
        featPick &&
        o.type === "Feat" &&
        !/^ability score improvement/i.test(o.name) &&
        (this.featCount.size > 0 || this.asiTaken > 0) &&
        (this.featCount.has(normalize(o.name))
          ? (feats.get(normalize(o.name)) ?? 0) >= this.featCount.get(normalize(o.name))!
          : !this.hints.names.has(normalizeFull(o.name)) && !this.hints.names.has(normalize(o.name)));
      // The sources of this choice: the element offering it and the class, species or background it belongs to.
      const rootName = open.root.startsWith("class:")
        ? this.reg.get(open.root.slice(6))?.name
        : open.root === "race"
          ? this.reg.get(cur.race ?? "")?.name
          : open.root === "background"
            ? this.reg.get(cur.background ?? "")?.name
            : undefined;
      // Every source above the choice: the feature offering it, the subclass or feat it belongs to, the class.
      const chain: string[] = [];
      const fromOf = new Map(r.active.map((a) => [a.el.id, a.from]));
      for (let id: string | undefined = open.owner.id, i = 0; id && i < 6; id = fromOf.get(id), i++)
        chain.push(this.reg.get(id)?.name ?? "");
      this.slotSources = [...chain, rootName ?? "", open.root === "background" ? this.missingBackground : ""]
        .map((x) => normalize(x.replace(/^level \d+: /i, "")))
        .filter(Boolean);
      const counts = new Map<string, number>();
      for (const o of open.options) counts.set(normalize(o.name), (counts.get(normalize(o.name)) ?? 0) + 1);
      this.ambiguous = new Set([...counts].filter(([, n]) => n > 1).map(([k]) => k));
      // Something the character already has, under any provider's id (Common from the species and Common offered
      // by the background), is not taken again.
      const hadConcepts = new Set([...r.active].map((a) => conceptOf(a.el)).filter(Boolean));
      // An ability increase is: two feats may each raise Intelligence (Resilient lost its +1 to an Observant's).
      const had = (o: AElement) => !isIncrease(o) && (r.ids.has(o.id) || (!!conceptOf(o) && hadConcepts.has(conceptOf(o))));
      // A feat the file never names is not taken to account for a spell (decision D1: no guesses): a bard's Shield
      // is no reason for Abjuration Adept or Magic Initiate, nor Mage Hand for Telekinetic. A feature's option (a
      // Divine Soul's affinity, a Circle of the Land's terrain) still is.
      // The class list inside a feat already taken (the 2024 Magic Initiate's "Wizard", a feat-type option) is scored.
      const LIST = /^(artificer|bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard)$/i;
      // Nor is an Eldritch Invocation: a Warlock's own prepared Bane is no reason for Thief of Five Fates.
      const invocation = /invocation/i.test(open.rule.name);
      const named = (o: AElement) =>
        (o.type !== "Feat" && !invocation) ||
        LIST.test(o.name.trim()) ||
        this.featCount.has(normalize(o.name)) ||
        this.hints.names.has(normalizeFull(o.name));
      const spellScore = (o: AElement) => (named(o) ? this.spellListScore(o) + this.grantedSpellScore(o) : 0);
      // A Foundry file records each level's improvement as scores or as a feat: no more plain improvements are
      // assumed than it records as scores. A level it records as a feat whose feat found no place stays open, to
      // choose, rather than become a score improvement the file never had.
      const isAsi = (e: AElement | undefined) => !!e && /^ability score (improvement|increase)/i.test(e.name.trim());
      const asiFull =
        this.asiKnown &&
        r.slots.filter((s) => s.rule.type === "Feat").flatMap((s) => s.chosen.filter((id) => isAsi(this.reg.get(id)))).length >=
          this.asiTaken + this.asiUnsaid;
      // Nor is one assumed in a Soul Forge export: it records every pick, so a choice open there was open.
      // A level's improvement comes from the class: a background's own increases ("Ability Score Improvement +2, +1",
      // Aurora's 2024 custom background) are none of them, and were left open (audit 2026-12-25).
      const ofLevel = open.root.startsWith("class:");
      const noAsi = (o: AElement) => (asiFull || !!this.record) && ofLevel && featPick && isAsi(o);
      // An option that may be taken again comes as numbered copies of one name: taken as often as the file lists it. A
      // Warlock whose file has Agonizing Blast once got it for every invocation left (audit 2026-12-25).
      const again = (o: AElement) => {
        // Not Replicate Magic Item, whose copies a file counts in other ways ("Replicate Magic Item (2x)").
        const perPick = o.rules.some((x) => x.kind === "select" && (x.type === "Feat" || / cantrip$/i.test(x.name)));
        if (o.type !== "Optional Feature" || !perPick) return false;
        const held = r.active.filter((a) => a.el.type === o.type && a.el.name === o.name).length;
        if (!held) return false;
        const n = normalizeFull(o.name);
        const listed = [...this.hints.names].filter((x) => x.startsWith(`${n} `)).length;
        return held >= Math.max(1, listed, this.featCount.get(normalize(o.name)) ?? 0);
      };
      const candidates = open.options
        .filter((o) => !taken.has(o.id) && !open.blocked.has(o.id) && !had(o) && !spent(o) && !noAsi(o) && !again(o))
        .map((o) => ({
          o,
          sc:
            this.score(`${open.key} ${open.rule.name}`, o.name, scores, o) +
            this.trainingScore(o) +
            this.increaseScore(o) +
            this.setFit(o, hadConcepts) +
            spellScore(o) +
            this.resistScore(o, r.ids) +
            (own.has(o.source) ? 0.5 : 0),
        }))
        // Of the file's spells that fit a choice equally, the highest level goes first: a low one fits the earlier
        // levels' choices too, a high one only the later ones. An Evoker 17's Savant choices took the file's level 1
        // spells, the level 2 spellbook stayed open and Cone of Cold found no place.
        .map((c) => (c.o.type === "Spell" && c.sc > 0.5 ? { o: c.o, sc: c.sc + Number(c.o.setters.level?.value ?? 0) / 1000 } : c))
        .sort((a, b) => b.sc - a.sc);
      // "Agonizing Blast: cantrip" with one known cantrip that qualifies: there is nothing to choose.
      if (candidates.length === 1 && open.rule.number === 1 && / cantrip$/i.test(open.rule.name) && open.rule.type === "Optional Feature")
        candidates[0].sc = Math.max(candidates[0].sc, 1);
      const best = candidates[0] ?? { o: open.options.find((o) => !taken.has(o.id)), sc: 0 };
      // Every improvement the file records is placed, and no feat of its is left: this level stays open.
      if (!candidates.length && best.o && noAsi(best.o)) {
        skip.add(open.key);
        continue;
      }
      if (!best.o) break;
      // The one guess allowed: a level's improvement with nothing to go on stays the score improvement, never another feat.
      if (
        best.sc <= 0.5 &&
        (!!this.record ||
          !(/^\s*ability score/i.test(open.rule.name) && (best.o.type !== "Feat" || /^ability score improvement/i.test(best.o.name))))
      ) {
        skip.add(open.key);
        continue;
      }
      cur = { ...cur, selections: { ...cur.selections, [open.key]: [...open.chosen, best.o.id] } };
    }
    return cur;
  }

  /**
   * A carried item that adds to armor class (a Cloak or Ring of Protection) is worn, and attuned when it needs it, when
   * the file's own armor class counts it: a sheet that lists the cloak among its gear and states AC 19 where Soul Forge
   * works out 18 without it (W9, FastCharacter). Kept only when the armor class then matches; never past three
   * attuned items.
   */
  private wearForArmorClass(ch: Character, f: FileNumbers | undefined): Character {
    if (f?.ac === undefined || this.own) return ch;
    let cur = ch;
    let ac = buildSheet(resolve(cur, this.reg)).ac.value;
    for (let i = 0; i < cur.inventory.length && ac < f.ac; i++) {
      const it = cur.inventory[i];
      const el = it.id ? this.reg.get(it.id) : undefined;
      if (!el || (it.equipped && it.attuned) || /^(armor|weapon)$/i.test(el.type)) continue;
      if (!el.rules.some((x) => x.kind === "stat" && /^ac(:|$)/i.test(x.name))) continue;
      if (needsAttunement(el) && attunedItems(cur, this.reg).length >= 3 && !it.attuned) continue;
      const inventory = cur.inventory.map((x, j) => (j === i ? { ...x, equipped: true, attuned: x.attuned || needsAttunement(el) } : x));
      const next = { ...cur, inventory };
      const now = buildSheet(resolve(next, this.reg)).ac.value;
      if (now > ac && now <= f.ac) {
        cur = next;
        ac = now;
        this.notes.push(`${el.name}: worn${needsAttunement(el) ? " and attuned" : ""}, as the file's armor class counts it.`);
      }
    }
    return cur;
  }

  /** The file's own numbers against Soul Forge's (plan principle P5: an answer key). Only numbers the file states. */
  private compare(ch: Character, f: FileNumbers | undefined): string[] {
    if (!f) return [];
    const sh = buildSheet(resolve(ch, this.reg));
    const out: string[] = [];
    const diff = (what: string, file: number | undefined, ours: number | undefined) => {
      if (file === undefined || ours === undefined || !Number.isFinite(file) || file === ours) return;
      out.push(`${what}: the file says ${file}, Soul Forge works out ${ours}`);
    };
    diff("Armor class", f.ac, sh.ac.value);
    diff("Hit points", f.hpMax, sh.hp);
    diff("Proficiency bonus", f.proficiency, sh.proficiency);
    diff("Spell save DC", f.spellDc, sh.casting[0]?.dc);
    diff("Spell attack", f.spellAttack, sh.casting[0]?.attack);
    for (const a of sh.abilities) diff(`${a.id.charAt(0).toUpperCase()}${a.id.slice(1)} saving throw`, f.saves?.[a.id], a.save);
    for (const k of sh.skills) diff(`${k.name.charAt(0).toUpperCase()}${k.name.slice(1)}`, f.skills?.[k.name.toLowerCase()], k.bonus);
    diff("Passive Perception", f.passivePerception, sh.skills.find((k) => /^perception$/i.test(k.name))?.passive);
    diff("Initiative", f.initiative, sh.initiative);
    diff("Speed", f.speed, sh.speed);
    for (const at of f.attacks ?? []) {
      // The line of the same name first ("Scimitar" is the plain one, "+2 Magic Scimitar" the magic one).
      // "Martial Arts" is how some sheets name the Unarmed Strike's attack (W9, FastCharacter).
      const bare0 = tight(at.name.replace(/^\+\d\s*(magic\s*)?/i, ""));
      const bare = bare0 === tight("Martial Arts") ? tight("Unarmed Strike") : bare0;
      const named = (x: { name: string }) => tight(x.name.replace(/^\+\d\s*/, ""));
      const magic = /^\+\d/.test(at.name);
      const ours =
        sh.attacksCarried.find((x) => named(x).startsWith(bare) && (x.magic ?? 0) > 0 === magic) ??
        sh.attacksCarried.find((x) => named(x) === bare) ??
        sh.attacksCarried.find((x) => tight(x.name).includes(bare));
      if (ours) diff(`${at.name} attack`, at.bonus, ours.bonus);
      else out.push(`${at.name} attack: in the file, not on the Soul Forge sheet`);
    }
    const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
    const LV = ["no proficiency", "proficiency", "expertise"];
    if (f.skillLevels)
      for (const k of sh.skills) {
        const file = Math.min(2, Math.floor(f.skillLevels[k.name.toLowerCase()] ?? 0));
        const ours = k.level === "expertise" ? 2 : k.level === "proficient" ? 1 : 0;
        if (file !== ours) out.push(`${cap(k.name)}: the file has ${LV[file]}, Soul Forge has ${LV[ours]}`);
      }
    if (f.saveProficient)
      for (const a of sh.abilities) {
        const file = f.saveProficient.includes(a.id);
        if (file !== a.saveProficient)
          out.push(
            `${cap(a.id)} saving throw: the file ${file ? "is" : "is not"} proficient, Soul Forge ${a.saveProficient ? "is" : "is not"}`,
          );
      }
    const has = (list: string[], x: string) => list.some((y) => tight(y) === tight(x) || sameWords(y, x));
    if (f.languages) {
      const ours = sh.proficiencies.languages;
      for (const l of f.languages) if (!has(ours, l)) out.push(`Language ${cap(l)}: in the file, not in Soul Forge`);
      for (const l of ours) if (!has(f.languages, l)) out.push(`Language ${l}: in Soul Forge, not in the file`);
    }
    if (f.tools) {
      // The sheet names them "Tool Proficiency (Thieves' tools)".
      const ours = sh.proficiencies.tools.map((t) => /^Tool Proficiency \((.*)\)$/i.exec(t)?.[1] ?? t);
      for (const t of f.tools) if (!has(ours, t)) out.push(`Tool ${t}: in the file, not in Soul Forge`);
    }
    return out;
  }

  /** Sets rolled hit points for levels 2 and up so the maximum matches the file, staying within each hit die. */
  private matchHitPoints(ch: Character, target: number): Character {
    const now = resolve(ch, this.reg).stats.get("hp");
    let delta = target - now;
    if (!delta) return ch;
    const dice: number[] = [];
    for (const c of ch.classes) for (let i = 0; i < c.level; i++) dice.push(hitDieOf(this.reg.get(c.classId)));
    if (dice.length < 2) return ch;
    const rolls: Record<string, number> = {};
    for (let n = 2; n <= dice.length; n++)
      rolls[String(n)] = ch.hpMode === "roll" && ch.hpRolls[String(n)] ? ch.hpRolls[String(n)] : Math.floor(dice[n - 1] / 2) + 1;
    // Spread the difference one point at a time across the levels, as evenly as the dice allow.
    for (let guard = 0; delta !== 0 && guard < 400; guard++) {
      let moved = false;
      for (let n = 2; n <= dice.length && delta !== 0; n++) {
        const k = String(n);
        if (delta > 0 && rolls[k] < dice[n - 1]) {
          rolls[k]++;
          delta--;
          moved = true;
        } else if (delta < 0 && rolls[k] > 1) {
          rolls[k]--;
          delta++;
          moved = true;
        }
      }
      if (!moved) break;
    }
    if (delta !== 0)
      this.notes.push(`Hit points: the file's maximum of ${target} is outside what the hit dice allow, so it is ${target - delta}.`);
    return { ...ch, hpMode: "roll", hpRolls: rolls };
  }

  /** Takes back picks the rules check calls repeats (repeatedPicks), so the import leaves a choice open, not wasted. */
  private dropRepeats(ch: Character): Character {
    const r = resolve(ch, this.reg);
    let out = ch;
    for (const s of r.slots) {
      const repeats = repeatedPicks(r, s);
      if (!repeats.length) continue;
      const drop = s.chosen.filter((id) => repeats.some((t) => t.includes(`: ${this.reg.get(id)?.name} (`)));
      if (!drop.length) continue;
      out = { ...out, selections: { ...out.selections, [s.key]: s.chosen.filter((id) => !drop.includes(id)) } };
      for (const id of drop)
        this.notes.push(`${this.reg.get(id)?.name} was in ${s.rule.name} and also comes from elsewhere; that choice is left for you.`);
    }
    return out;
  }

  /** Fill choices (subclass, feats, spells) with everything wanted, then derive base scores. */
  /**
   * Sets the species from a name as the file writes it: "Hill Dwarf", "Halfling (Lotusden)", "Aasimar (Fallen)",
   * "Elf; Wood Elf Lineage" or "Half-Elf (Variant; Wood Elf Descent)". The part that is a subrace or lineage
   * becomes a wanted choice.
   */
  setSpecies(raw: string): boolean {
    // Foundry's 2024 species read "Elf, Wood": the Elf with the Wood Elf lineage.
    const flipped = /^([^,;()]+),\s*([^,;()]+)$/.exec(raw.trim());
    if (flipped) raw = `${flipped[1].trim()}; ${flipped[2].trim()} ${flipped[1].trim()}`;
    const parts = raw
      .split(/;(?![^(]*\))/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (!parts.length) return false;
    const main = parts[0];
    const m = /^(.*?)\s*\((.*)\)\s*$/.exec(main);
    const base = (m?.[1] ?? main).trim();
    const inner = (m?.[2] ?? "")
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean);
    const extras = [...inner, ...parts.slice(1)].map((x) => x.replace(/\b(lineage|legacy|descent|variant)\b/gi, "").trim()).filter(Boolean);
    const RACE = ["Race"];
    const SUB = ["Sub Race", "Race Variant"];
    const pick = (n: string) =>
      this.speciesTraits.size
        ? raceByTraits(this.reg, findAllByName(this.reg, RACE, n), this.speciesTraits, this.edition, extras)
        : findByName(this.reg, RACE, n, this.edition);
    let race = pick(main) ?? (inner.length ? pick(`${inner[0]} ${base}`) : undefined);
    let rest = race && race.name.toLowerCase() !== base.toLowerCase() ? [] : extras;
    if (!race) race = pick(base);
    if (!race) {
      // "Hill Dwarf" is the Hill Dwarf subrace of the Dwarf.
      const sub = findByName(this.reg, SUB, main, this.edition);
      const parent =
        sub &&
        this.reg.ofType("Race").filter((r) => new RegExp(`\\b${r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(sub.name));
      const pick = parent?.length ? (parent.find((r) => isModern(r) === isModern(sub!)) ?? parent[0]) : undefined;
      if (sub && pick) {
        race = pick;
        rest = [sub.name];
      }
    }
    if (!race) return false;
    this.ch.race = race.id;
    this.matched.push(`${race.name} (species)`);
    for (const x of rest)
      this.want([...SUB, "Racial Trait"], `${x} ${base}`, "subrace or lineage", [x, `${base} (${x})`, `${x} ${race.name}`]);
    return true;
  }

  /**
   * A feat that comes as one version per spell list ("Magic Initiate (Cleric)", "(Druid)", "(Wizard)"): how well a
   * version's list holds the spells the file says came from the feat (Foundry: Shield, Mage Hand and True Strike from
   * Magic Initiate are the Wizard's). Where the file does not say which spells the feat gave, the list holding most of
   * its spells from outside the character's own classes. The first version in the content was taken, the Cleric's.
   */
  private listFit(e: AElement, feat: string): number {
    const cls = /\(([^)]+)\)\s*$/.exec(e.name)?.[1]?.toLowerCase();
    if (e.type !== "Feat" || !cls || !this.reg.ofType("Class").some((c) => c.name.toLowerCase() === cls)) return 0;
    const from = normalize(feat);
    const own = this.wantedChoices
      .filter((x) => x.label === "spell" && !!x.from && normalize(x.from) === from)
      .map((x) => normalize(x.name));
    if (!own.length) return this.spellListScore(e);
    const onList = (n: string) =>
      this.reg.ofType("Spell").some((sp) => normalize(sp.name) === n && sp.supports.some((x) => x.toLowerCase() === cls));
    return own.filter(onList).length * 10;
  }

  /**
   * Puts back what a Soul Forge export records (exportRecord.ts): each pick into the choice it was made in, by the
   * choice's key. A choice exists only once what offers it is chosen (a subclass's, a feat's own), so this goes round
   * until nothing new opens. A spell the file no longer lists stays out (deleted in the other program), and a pick
   * the loaded content lacks is left to be found by name as before.
   */
  private applyRecord(start: Character): Character {
    const rec = this.record;
    if (!rec) return start;
    const known = (id: string) => {
      const e = this.reg.get(id);
      return !!e && (e.type !== "Spell" || this.hints.spells.has(normalize(e.name)));
    };
    let ch = start;
    const seen = new Set<string>();
    for (let round = 0; round < 20; round++) {
      const r = resolve(ch, this.reg);
      const selections = { ...ch.selections };
      let more = false;
      for (const s of r.slots) {
        const want = rec.picks[s.key];
        if (!want || seen.has(s.key)) continue;
        seen.add(s.key);
        const ids = want.filter((id) => (s.listItems ? s.listItems.some((x) => x.id === id) : known(id)));
        if (!ids.length) continue;
        selections[s.key] = ids;
        more = true;
      }
      if (!more) break;
      ch = { ...ch, selections };
    }
    // Picks of choices the character does not have now (a level taken back): kept as Soul Forge keeps them.
    if (rec.own) {
      const now = new Set(resolve(ch, this.reg).slots.map((s) => s.key));
      const rest = Object.entries(rec.own.selections).filter(([k]) => !now.has(k) && !ch.selections[k]);
      if (rest.length) ch = { ...ch, selections: { ...ch.selections, ...Object.fromEntries(rest) } };
    }
    const extras = rec.extras.filter((id) => known(id) && !ch.extras.includes(id));
    if (extras.length) ch = { ...ch, extras: [...ch.extras, ...extras] };
    if (rec.declined.length) ch = { ...ch, declined: [...new Set([...(ch.declined ?? []), ...rec.declined])] };
    if (rec.taken.length) ch = { ...ch, taken: [...new Set([...(ch.taken ?? []), ...rec.taken])] };
    // What the other format has no field for.
    if (rec.conditions.length) ch = { ...ch, play: { ...ch.play, conditions: [...new Set([...ch.play.conditions, ...rec.conditions])] } };
    if (rec.notes && !ch.notes) ch = { ...ch, notes: rec.notes };
    if (rec.allies && !ch.info.allies) ch = { ...ch, info: { ...ch.info, allies: rec.allies } };
    if (rec.playerName && !ch.playerName) ch = { ...ch, playerName: rec.playerName };
    return ch;
  }

  /**
   * The state of play the file records, on the finished character (filePlay): temporary hit points, inspiration,
   * exhaustion, death saves, conditions, spell slots and hit dice spent. Only current hit points were read, and a
   * character came over from a session with everything else fresh. The report says what was taken over.
   */
  private applyPlay(ch: Character): Character {
    const f = this.filePlay;
    const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
    let play: PlayState = { ...ch.play };
    const took: string[] = [];
    if (whole(f.tempHp)) {
      play.tempHp = whole(f.tempHp);
      took.push(`${play.tempHp} temporary hit points`);
    }
    if (f.inspiration) {
      play.inspiration = true;
      took.push("Heroic Inspiration");
    }
    const exhaustion = Math.min(6, whole(f.exhaustion));
    if (exhaustion) {
      play.exhaustion = exhaustion;
      took.push(`exhaustion level ${exhaustion}`);
    }
    const passed = Math.min(3, whole(f.deathSaves?.success));
    const failed = Math.min(3, whole(f.deathSaves?.fail));
    if (passed || failed) {
      play.deathSaves = { success: passed, fail: failed };
      took.push(`death saves (${passed} passed, ${failed} failed)`);
    }
    const conditions = (f.conditions ?? []).filter((c) => !play.conditions.includes(c));
    if (conditions.length) {
      play.conditions = [...play.conditions, ...conditions];
      took.push(conditions.join(", "));
    }
    if (f.concentration && f.concentration !== play.concentration) {
      play.concentration = f.concentration;
      took.push(`concentrating on ${f.concentration}`);
    }
    const sheet = buildSheet(resolve(ch, this.reg));
    // Spell slots: the shared row of the classes that cast with slots, and Pact Magic's own.
    const ordinary = new Map<number, number>();
    let pact: { level: number; total: number } | undefined;
    for (const line of sheet.casting)
      for (const row of line.slots) {
        if (row.pact) {
          if (!pact || row.level > pact.level) pact = { level: row.level, total: row.total };
        } else ordinary.set(row.level, Math.max(ordinary.get(row.level) ?? 0, row.total));
      }
    const slotsUsed = { ...play.slotsUsed };
    const spent: string[] = [];
    let pactUsed = 0;
    for (const [level, row] of Object.entries(f.slotsLeft ?? {})) {
      const n = Number(level);
      const own = ordinary.get(n) ?? 0;
      const pactHere = f.pactInRows && pact?.level === n ? pact.total : 0;
      const have = own + pactHere;
      if (!have) continue;
      let used = Math.min(have, Math.max(0, (whole(row.total) || have) - whole(row.left)));
      if (!used) continue;
      if (pactHere) {
        // One row for both kinds: the spell slots first, unless a Soul Forge export says how many were Pact Magic's.
        const least = Math.max(0, used - own);
        const most = Math.min(pactHere, used);
        const said = this.record?.pactUsed ?? least;
        pactUsed = Math.min(most, Math.max(least, said));
        used -= pactUsed;
      }
      if (used) {
        slotsUsed[String(n)] = used;
        spent.push(`level ${n}: ${used} of ${own}`);
      }
    }
    if (f.pactLeft && pact) pactUsed = Math.min(pact.total, Math.max(0, (whole(f.pactLeft.total) || pact.total) - whole(f.pactLeft.left)));
    if (pactUsed && pact) spent.push(`Pact Magic: ${pactUsed} of ${pact.total}`);
    if (spent.length) {
      play.slotsUsed = slotsUsed;
      if (pactUsed) play.pactUsed = pactUsed;
      took.push(`spell slots spent (${spent.join(", ")})`);
    }
    // Hit dice: by size where the file keeps them by class; one number is spent from the largest dice, as the app does.
    const pools = hitDicePools(sheet);
    const byDie = f.hitDiceByDie ?? {};
    const total = pools.reduce((t, p) => t + p.total, 0);
    const one = Math.min(total, whole(f.hitDiceSpent));
    if (Object.values(byDie).some((n) => whole(n) > 0)) play = withHitDiceSpent(play, pools, byDie);
    else if (one) {
      const said = this.record?.hitDiceByDie ?? {};
      const fits =
        pools.reduce((t, p) => t + whole(said[String(p.die)]), 0) === one && pools.every((p) => whole(said[String(p.die)]) <= p.total);
      play = fits ? withHitDiceSpent(play, pools, said) : withHitDiceCount(play, pools, one);
    }
    // Uses spent, by the feature or the spell cast without a slot that Soul Forge counts them for. What it has no count
    // for (an item's charges) is named, so nobody finds them full again at the table.
    const uses = { ...play.featureUses };
    const usesTook: string[] = [];
    const noCount: string[] = [];
    const most = (usage: string | undefined) => parseUsage(usage)?.max ?? 0;
    const counted = new Set<string>();
    for (const u of f.uses ?? []) {
      const own = normalize(u.name.replace(/^level \d+:\s*/i, ""));
      const spell = sheet.casting
        .flatMap((l) => [...l.granted, ...l.spells, ...l.cantripsKnown])
        .find((p) => most(p.uses) && (p.id === u.id || normalize(this.reg.get(p.id)?.name ?? "") === own));
      // By its id; or by name, where two classes' features have one name (the 2024 Channel Divinity) each in turn. Of a
      // pool they share, the line that keeps the count.
      const named = sheet.features.filter((x) => most(x.usage) && normalize(x.name.replace(/^level \d+:\s*/i, "")) === own);
      const line = sheet.features.find((x) => x.id === u.id) ?? named.find((x) => !counted.has(x.id)) ?? named[0];
      const feature = line?.sharesUses ? sheet.features.find((x) => x.id === line.sharesUses!.id) : line;
      const max = u.kind === "spell" ? most(spell?.uses) : u.kind === "feature" ? most(feature?.usage) : 0;
      // A file may count a shared pool on each class's feature, as Soul Forge did: both are spent of the one pool.
      let before = 0;
      if (u.kind === "feature" && feature) {
        if (feature.sharedKeys && counted.has(feature.id)) before = uses[feature.id] ?? 0;
        for (const k of feature.sharedKeys ?? []) delete uses[k];
        counted.add(feature.id);
      }
      const key = u.kind === "spell" ? (spell ? freeCastKey(spell.id) : "") : (feature?.id ?? "");
      if (!max || !key) {
        if (u.spent) noCount.push(`${u.name} (${u.spent})`);
        continue;
      }
      const used = Math.min(max, before + (u.spent ?? Math.max(0, max - (u.left ?? max))));
      if (used) {
        uses[key] = used;
        usesTook.push(`${u.name} ${used} of ${max}`);
      } else delete uses[key];
    }
    play.featureUses = uses;
    if (usesTook.length) took.push(`uses spent (${usesTook.join(", ")})`);
    if (noCount.length)
      this.notes.push(
        `The file counts uses spent of things Soul Forge keeps no count for: ${noCount.join(", ")}. A counter on Play can hold them.`,
      );
    if (play.hitDiceUsed) took.push(`${play.hitDiceUsed} hit ${play.hitDiceUsed === 1 ? "die" : "dice"} spent`);
    let out: Character = { ...ch, play };
    // Soul Forge has no free text for the looks (its sheet builds that box from age, height, eyes and so on): the
    // file's description is kept in the notes.
    if (f.appearance) {
      out = { ...out, notes: [out.notes, `Appearance: ${f.appearance}`].filter(Boolean).join("\n\n") };
      this.notes.push("The file's description of the character's appearance is kept in the notes (Soul Forge has no field for it).");
    }
    if (took.length) this.notes.push(`Taken over from the file as it stood in play: ${took.join("; ")}.`);
    return out;
  }

  /** Puts one wanted thing into a choice that can hold it. Spells and feats nothing can hold are added by hand. */
  private place(
    ch: Character,
    w: { types: string[]; name: string; label: string; alts?: string[]; from?: string; edition?: Edition; exactId?: string; where?: Where },
  ): Character {
    // "Magic Initiate: Warlock" is the Magic Initiate feat with Warlock chosen inside it.
    const base = w.name.split(/[:(]/)[0].trim();
    const inner = w.name.slice(base.length).replace(/[:()]/g, " ").trim();
    const clean = w.name.replace(/\s+-\s+(race|class|feat|item)$/i, "").trim();
    const exact = w.exactId ? this.reg.get(w.exactId) : undefined;
    let all = exact ? [exact] : findAllByName(this.reg, w.types, clean);
    for (const alt of w.alts ?? []) if (!all.length) all = findAllByName(this.reg, w.types, alt);
    if (!all.length && base !== clean) all = findAllByName(this.reg, w.types, base);
    // The 2024 books drop the wizard from some spell names: "Tiny Hut" is Leomund's Tiny Hut.
    if (!all.length && w.label === "spell") all = this.renamedSpell(clean);
    // Sheets write a subclass short: "Grave" for the Grave Domain, "Eloquence" for the College of Eloquence.
    if (!all.length && w.label === "subclass") {
      const words = new RegExp(`\\b${normalize(clean).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
      all = this.reg.ofType("Archetype").filter((e) => words.test(normalize(e.name)));
    }
    if (!all.length && w.label === "feat") {
      // Foundry keeps class, subclass and species features as feats: "The Fiend" is the warlock's patron, "Sorcery
      // Points" and "Favored Enemy improvement" come with the class, "Dwarf (Hill)" is the species. The subclass is
      // placed; the others come from the content itself and are only noted.
      const sub = findAllByName(this.reg, ["Archetype"], clean);
      if (sub.length) all = sub;
      else {
        const key = featureKey(clean.replace(/\b(improvements?|upgrades?)\b/gi, "").split(/\s+and\s+/i)[0]);
        const FEATURES = ["Class Feature", "Archetype Feature", "Racial Trait", "Race", "Sub Race"];
        // Or a part a feature of the character describes: Font of Magic tells of Sorcery Points and Flexible Casting.
        const said = clean.toLowerCase();
        const described = () =>
          resolve(ch, this.reg).active.some(
            (a) =>
              /feature|archetype|trait/i.test(a.el.type) &&
              a.el.description
                .replace(/<[^>]+>/g, " ")
                .replace(/\s+/g, " ")
                .toLowerCase()
                .includes(said),
          );
        const known =
          key.length >= 4 &&
          (FEATURES.some((t) => this.reg.ofType(t).some((e) => featureKey(e.name) === key)) || (said.length >= 8 && described()));
        if (known) {
          this.addName(clean);
          this.matched.push(`${w.name} (comes with the class or species)`);
          return ch;
        }
      }
    }
    // A name something on the character already has (an invocation a Soul Forge export's record put back, listed
    // again among the file's traits) is not missing.
    if (!all.length && w.label === "feat") {
      const have = resolve(ch, this.reg).active.find((a) => normalizeFull(a.el.name) === normalizeFull(clean));
      if (have) {
        this.matched.push(`${have.el.name} (already granted)`);
        return ch;
      }
    }
    if (!all.length) {
      this.missing.push(`${w.name} (${w.label})`);
      return ch;
    }
    if (inner) this.hints.names.add(normalizeFull(inner));
    const r = resolve(ch, this.reg);
    // A spell the character already has under this name (a domain spell in the other edition) is not taken twice.
    if (
      all[0].type === "Spell" &&
      [...r.ids].some((id) => {
        const e = this.reg.get(id);
        return e?.type === "Spell" && normalize(e.name) === normalize(all[0].name);
      })
    ) {
      this.matched.push(`${all[0].name} (already granted)`);
      return ch;
    }
    // A spell a Soul Forge export lists only because a class can prepare it (the entire spellbook): it takes no choice
    // and is not added by hand. Ticked in the other program since, it is prepared at the end.
    if (all[0].type === "Spell" && this.record?.listed.length && !this.always.has(normalize(clean))) {
      const id = this.record.listed.find((x) => normalize(this.reg.get(x)?.name ?? "") === normalize(clean));
      if (id) {
        if (this.prepared.has(normalize(clean))) this.leftToPrepare.set(normalize(clean), id);
        this.matched.push(`${clean} (on the class spell list)`);
        return ch;
      }
    }
    // A spell a Soul Forge export has prepared from a class's whole list (in the record's prepared lists, in no
    // choice): it is prepared again at the end and takes no choice now.
    if (exact?.type === "Spell" && Object.values(this.record?.prepared ?? {}).some((ids) => ids.includes(exact.id))) {
      this.onList.set(normalize(exact.name), exact.name);
      this.matched.push(`${exact.name} (on the class spell list)`);
      return ch;
    }
    // Of the elements with this name, the one an open choice can take wins (a 2014 subclass for a 2014 class);
    // otherwise the one from the character's edition.
    let fits = all.filter((e) => r.slots.some((s) => s.chosen.length < s.rule.number && s.options.some((o) => o.id === e.id)));
    // Nothing open takes it by name: an open option of the same kind whose distinctive words are the wanted name's
    // ("Abyssal" is the Abyssal Legacy, "Red Dragon" the Red ancestry, "Fire Giant" the Fire's Burn (Fire Giant)).
    if (!fits.length && /subrace|lineage|subclass/.test(w.label)) {
      const GENERIC = new Set(["legacy", "ancestry", "lineage", "heritage", "dragon", "giant", "the", "of"]);
      const words = (t: string) =>
        new Set(
          normalizeFull(t)
            .split(" ")
            .filter((x) => x && !GENERIC.has(x)),
        );
      const want = words(w.alts?.[0] ?? w.name);
      const open = r.slots.filter((s) => s.chosen.length < s.rule.number && w.types.includes(s.rule.type));
      const near = open.flatMap((s) =>
        s.options.filter((o) => {
          const ow = words(o.name.replace(/^.*?\((.+)\)$/, "$1"));
          return (
            ow.size > 0 && [...ow].every((x) => want.has(x)) && [...want].every((x) => ow.has(x) || [...ow].some((y) => y.startsWith(x)))
          );
        }),
      );
      if (near.length === 1) fits = near;
    }
    const pool = fits.length ? fits : all;
    // The item's own edition when the file says (a 2014 spell on a 2024 character), else the character's.
    const sameEd = pool.filter((e) => isModern(e) === ((w.edition ?? this.edition ?? "2024") === "2024"));
    const list = fits.length ? (sameEd.length ? sameEd : pool) : primary(sameEd.length ? sameEd : pool);
    // Several versions of one feat ("Resilient (Wisdom)", "Resilient (Strength)"): the one the file's data points to.
    const rank = (e: AElement) => {
      const inner = (/\((.*)\)\s*$/.exec(e.name)?.[1] ?? "").toLowerCase();
      const ab = ABILITY_IDS.find((a) => a === inner);
      if (ab && /resilient/i.test(e.name)) return this.hints.saves.has(ab) && !hasSave(r.ids, ab) ? 100 : 0;
      return this.score(w.label, e.name, this.scores) + this.listFit(e, base);
    };
    const el = list.length > 1 ? [...list].sort((x, y) => rank(y) - rank(x))[0] : list[0];
    // What the file marks on a spell under the name it uses ("Tiny Hut", prepared) holds for the spell found for it
    // ("Leomund's Tiny Hut"): the marks were looked up by the found name only, and such a spell counted as not prepared.
    if (el.type === "Spell") {
      const said = normalize(clean),
        found = normalize(el.name);
      if (said !== found) for (const marks of [this.prepared, this.always, this.atWill]) if (marks.has(said)) marks.add(found);
    }
    if (r.ids.has(el.id)) {
      this.matched.push(`${el.name} (already granted)`);
      return ch;
    }
    // A feat the background or species already gives (the 2024 Sage's Magic Initiate) is the one the file lists.
    if (el.type === "Feat") {
      // The Sage grants Magic Initiate (Wizard) as the feat's own part, ID_..._FEAT_MAGIC_INITIATE_WIZARD.
      // Aurora's 2024 Acolyte grants it as ID_WOTC_PHB24_FEAT_MAGIC_INITIATE_CLERIC ("Cleric", a Feat Feature), which
      // is the same feat as 5e.tools' "Magic Initiate (Cleric)": the id after "_FEAT_" spells the feat's full name.
      const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
      const asPart =
        r.active.some(
          (a) =>
            a.el.type !== "Feat" &&
            (a.el.id.startsWith(`${el.id}_`) || letters(/_FEAT_(.+)$/.exec(a.el.id)?.[1] ?? "") === letters(el.name)),
        ) && !r.active.some((a) => a.el.type === "Feat" && normalize(a.el.name) === normalize(el.name));
      const have = r.active.filter((a) => a.el.type === "Feat" && normalize(a.el.name) === normalize(el.name)).length + (asPart ? 1 : 0);
      if (have >= (this.featCount.get(normalize(w.name)) ?? 1)) {
        this.matched.push(`${el.name} (already granted)`);
        return ch;
      }
    }
    // Of the choices that can hold it: the one the file says it came from (Magic Initiate), then the narrowest, so an
    // Evocation Savant or a feat's list is not left empty while the class's own spells take everything.
    const from = w.from ? normalize(w.from) : "";
    // A prepared caster (a 2024 cleric, druid or paladin) chooses its prepared spells; Foundry lists the whole class
    // list as well. Only spells the file marks prepared go into those choices; the rest are simply the class list.
    // A class that prepares its spells: flagged so in the content, or any 2024 class (in the 2024 rules every
    // caster prepares; the content has them choose the prepared spells).
    const prepares = (e: { prepare?: boolean; owner: string } | undefined) => !!e && (!!e.prepare || isModern(this.reg.get(e.owner)));
    const isPrepareChoice = (s: (typeof r.slots)[number]) => {
      const e = s.rule.spellcasting ? r.spellcasting.get(s.rule.spellcasting.toLowerCase()) : undefined;
      // The class's own choices only: a subclass's (the Evoker's Evocation Savant, now under the Wizard's casting) adds
      // to the spellbook, whatever the file marks prepared.
      return (
        prepares(e) &&
        s.owner.type === "Class" &&
        !/spellbook/i.test(s.rule.name) &&
        s.rule.type === "Spell" &&
        Number(el.setters.level?.value ?? 0) > 0
      );
    };
    // A spell the file has ready at will (Foundry's Mystic Arcanum) is the character's own too, not merely on the list.
    const filePrepared = this.prepared.has(normalize(el.name)) || this.atWill.has(normalize(el.name)) || !this.preparedKnown;
    // A wizard's spellbook holds more than the level-up picks (copied spells): those are kept, as additions.
    const spellbookOf = (e: { name: string }) =>
      r.slots.some((s) => /spellbook/i.test(s.rule.name) && (s.rule.spellcasting ?? "").toLowerCase() === e.name.toLowerCase());
    // On the list by name: another book's copy of the spell (Princes of the Apocalypse's Catapult) may lack the tag.
    const copies = el.type === "Spell" ? findAllByName(this.reg, ["Spell"], el.name) : [];
    // A class's own spellcasting only: a feat's list of the same class (Magic Initiate (Wizard), which a 2024 feat
    // "prepares" by this reading) is three chosen spells, not a list the character prepares from. A Fighter with that
    // feat lost every other wizard spell the file listed as "on the class spell list".
    const onListBy = (tagged: AElement[], strict = false) =>
      el.type === "Spell" &&
      [...r.spellcasting.values()].some(
        (e) =>
          e.fromClass &&
          (strict ? !!e.prepare : prepares(e)) &&
          !spellbookOf(e) &&
          e.lists.some((l) => tagged.some((c) => c.supports.includes(l))),
      );
    const onClassList = onListBy([el]);
    // Left to the prepared list only where the sheet keeps one (the class's spellcasting prepares, as the sheet reads
    // it): elsewhere a prepared spell the file lists is kept by hand, as before.
    const onClassListByName = onListBy(copies, true);
    // A spell on the list of a class that prepares from its whole list (a cleric's, a druid's) needs no choice: it is
    // on the list already, and prepared (below, from the file's marks) if the file says so. Adding it by hand would
    // give the character a second copy outside the class.
    const leveled = Number(el.setters.level?.value ?? 0) > 0;
    // Only when the spell does end up prepared (the file marks it): a Roll20 sheet marks nothing, and its spells are
    // kept by hand as before.
    const markedPrepared = this.preparedKnown && this.prepared.has(normalize(el.name));
    // A choice of spells that are always prepared (Magical Discoveries) is not where one of the class's own prepared
    // spells goes: a Lore Bard's prepared Shatter filled it, and the spell the feature did give was left outside.
    // Where the file says the pick was made: a Soul Forge export lists it under its class, species or background,
    // Foundry's advancement record names the item that gave it. Firm (`only`), it goes to a choice there or is added
    // by hand: a feat the file's background gave does not take a class level's improvement.
    const wantRoot = w.where?.root ?? (w.where?.item ? this.itemRoots.get(w.where.item) : undefined);
    const allowed = (s: (typeof r.slots)[number]) => !(wantRoot && w.where?.only) || s.root === wantRoot;
    // A spell the file marks always prepared is the character's own (a Lore Bard's Magical Discoveries, a feat's
    // spell), also when the class's list has it (a Bard's from level 10 has the Wizard's): it is kept, not left to the
    // list.
    const alwaysHad = this.always.has(normalize(el.name));
    const fits2 = r.slots.filter(
      (s) =>
        s.chosen.length < s.rule.number &&
        s.options.some((o) => o.id === el.id) &&
        allowed(s) &&
        (filePrepared || !isPrepareChoice(s)) &&
        !(s.rule.prepared && markedPrepared && onClassListByName) &&
        // Nor one of the class's list that the file has unprepared: it is only on the list. Two of those filled a Lore
        // Bard's Magical Discoveries, and the spells the file marks always prepared were added by hand.
        !(s.rule.prepared && onClassList && !filePrepared && !alwaysHad),
    );
    // A spell of a spellbook's list (a Wizard's Cone of Cold) is in the book or it is not the character's: it is never
    // "simply on the class list", whatever other list of the same name the character has (Magic Initiate's Wizard).
    const inSpellbook =
      el.type === "Spell" && [...r.spellcasting.values()].some((e) => spellbookOf(e) && e.lists.some((l) => el.supports.includes(l)));
    // Unless it is prepared and another class of the character prepares from a list that has it (a Wizard 5/Warlock 3's
    // Mirror Image): with no place left in the book it is that class's, not one added by hand.
    const otherPrepares =
      markedPrepared &&
      [...r.spellcasting.values()].some((e) => e.fromClass && e.prepare && !spellbookOf(e) && e.lists.some((l) => el.supports.includes(l)));
    if (
      !fits2.length &&
      (!inSpellbook || otherPrepares) &&
      ((onClassList && !filePrepared && !alwaysHad) || (onClassListByName && leveled && !this.deferring && markedPrepared))
    ) {
      if (markedPrepared) this.leftToPrepare.set(normalize(el.name), el.id);
      this.onList.set(normalize(el.name), el.name);
      this.matched.push(`${el.name} (on the class spell list)`);
      return ch;
    }
    // The part of the character the named source belongs to ("Elven Lineage" is a species trait): a choice there is the
    // source's own even when its name differs (the High Elf's "Wizard Cantrip" for the Elven Lineage's cantrip).
    const fromRoot = from
      ? r.active.find((a) => normalize(a.el.sheet?.alt ?? a.el.name) === from || normalize(a.el.name) === from)?.root
      : undefined;
    const origin = (s: (typeof fits2)[number]) =>
      from &&
      (normalize(s.owner.name).includes(from) ||
        normalize(s.owner.id.replace(/_/g, " ")).includes(from) ||
        normalize(s.rule.name).includes(from))
        ? 0
        : fromRoot && s.root === fromRoot
          ? 0.5
          : 1;
    // A spell the file says came from a feat whose choice is not open yet (the Magic Initiate list is picked later)
    // waits for it rather than filling the class's own spells.
    if (
      this.deferring &&
      from &&
      el.type === "Spell" &&
      !fits2.some((s) => origin(s) === 0) &&
      !/^(class|race|species|background)\b/.test(from) &&
      !this.reg.ofType("Class").some((c) => normalize(c.name) === from)
    ) {
      this.deferred.push(w);
      return ch;
    }
    // Of those: where the file says it was made, at that class level; then a choice of the feat's own kind (an origin
    // feat in the species' origin feat choice, an epic boon in the Epic Boon choice, a general feat in a level's
    // improvement); then the narrowest. Narrowest alone gave the species' feat choice to an origin feat taken at a
    // class level, and the species' own feat had no place left.
    const there = wantRoot ? fits2.filter((s) => s.root === wantRoot) : [];
    const kind = el.type === "Feat" ? featKind(el) : undefined;
    const kindOf = new Map<string, FeatKind>();
    const slotKind = (s: (typeof r.slots)[number]): FeatKind => {
      const had = kindOf.get(s.key);
      if (had) return had;
      const kinds = new Set(s.options.filter((o) => o.type === "Feat").map(featKind));
      const k: FeatKind = /epic boon/i.test(s.rule.name)
        ? "epic"
        : /fighting style/i.test(s.rule.name)
          ? "style"
          : kinds.size === 1
            ? ([...kinds][0] ?? "general")
            : "general";
      kindOf.set(s.key, k);
      return k;
    };
    const offKind = (s: (typeof r.slots)[number]) => Number(!!kind && slotKind(s) !== kind);
    const offLevel = (s: (typeof r.slots)[number]) => Number(w.where?.level !== undefined && s.at !== w.where.level);
    const slot = [...(there.length ? there : fits2)].sort(
      (a, b) => origin(a) - origin(b) || offLevel(a) - offLevel(b) || offKind(a) - offKind(b) || a.options.length - b.options.length,
    )[0];
    if (slot) {
      this.matched.push(`${el.name} (${w.label})`);
      return { ...ch, selections: { ...ch.selections, [slot.key]: [...slot.chosen, el.id] } };
    }
    // No open choice takes it, but a full one does: an earlier pick there moves to another open choice that takes that
    // pick too, and this one goes in its place (one step of the matching the board's merged choices use). Choices of
    // equal width (one spell list per class, spellChoicePools) no longer guide the first placement, so this keeps an
    // early pick from taking the only choice a later one fits.
    // A feat too, also while the spells still wait their turn: Skilled, whose only choice an earlier feat had taken,
    // was added by hand while that feat fitted the choice still open.
    if (!this.deferring || el.type === "Feat") {
      const takes = (s: (typeof r.slots)[number], id: string) =>
        s.options.some((o) => o.id === id) && !s.blocked.has(id) && allowed(s) && (filePrepared || !isPrepareChoice(s));
      for (const full of r.slots.filter((s) => s.chosen.length >= s.rule.number && !s.defaulted && takes(s, el.id))) {
        for (const moved of full.chosen) {
          const to = r.slots.find(
            (t) => t !== full && t.chosen.length < t.rule.number && !t.defaulted && t.options.some((o) => o.id === moved),
          );
          if (!to) continue;
          this.matched.push(`${el.name} (${w.label})`);
          return {
            ...ch,
            selections: {
              ...ch.selections,
              [full.key]: [...full.chosen.filter((x) => x !== moved), el.id],
              [to.key]: [...to.chosen, moved],
            },
          };
        }
      }
      // For a spell, the same over two or three choices: a Wizard 17's Cone of Cold fits the later levels' choices
      // only, each full; the Fireball in one of them fits an earlier choice, whose level 1 spell fits the one still
      // open. Without this the spell was added by hand while a choice it had a place through stayed open.
      if (el.type === "Spell") {
        type Step = { slot: (typeof r.slots)[number]; add: string; out?: string };
        const fitsIn = (s: (typeof r.slots)[number], id: string) =>
          !s.defaulted && s.rule.type === "Spell" && s.options.some((o) => o.id === id) && !s.blocked.has(id);
        const path = (id: string, depth: number, used: Set<string>): Step[] | undefined => {
          for (const s of r.slots) {
            if (used.has(s.key) || !fitsIn(s, id) || (id === el.id && !takes(s, id))) continue;
            if (s.chosen.length < s.rule.number) return [{ slot: s, add: id }];
            if (depth <= 1) continue;
            for (const out of s.chosen) {
              const rest = path(out, depth - 1, new Set([...used, s.key]));
              if (rest) return [{ slot: s, add: id, out }, ...rest];
            }
          }
          return undefined;
        };
        const steps = path(el.id, 3, new Set()) ?? path(el.id, 4, new Set());
        if (steps) {
          const selections = { ...ch.selections };
          for (const st of steps) selections[st.slot.key] = [...st.slot.chosen.filter((x) => x !== st.out), st.add];
          this.matched.push(`${el.name} (${w.label})`);
          return { ...ch, selections };
        }
      }
    }
    if (el.type === "Spell" && this.deferring) {
      this.deferred.push(w);
      return ch;
    }
    if (el.type === "Spell" || el.type === "Feat") {
      // No open choice can hold it (a racial spell, a Magical Secrets pick): keep it as a manual addition.
      this.matched.push(`${el.name} (${w.label}, added by hand)`);
      return { ...ch, extras: [...ch.extras, el.id] };
    }
    // A species or class trait no choice offers comes from the content itself; it is not added on top of it.
    this.hints.names.add(normalizeFull(el.name));
    if (w.label === "subclass") {
      const lv = ch.classes.map((c) => `${this.reg.get(c.classId)?.name ?? "?"} ${c.level}`).join(", ");
      this.notes.push(
        `${w.name}: the file gives this subclass, but the class does not offer it at this level (${lv}), so it was left out. Add it on the Build tab when the class reaches the subclass level.`,
      );
    }
    return ch;
  }

  /** Fill choices (subclass, feats, spells) with everything wanted, then derive base scores. */
  finish(
    importedScores: Partial<Record<AbilityId, number>>,
    opts: { scoresIncludeItems?: boolean; hpMax?: number; numbers?: FileNumbers } = {},
  ): ForeignImport {
    this.scores = importedScores;
    // A Soul Forge export's record speaks for the character it was made from: the same classes, species and background,
    // in content that has them. Read into other content (an Aurora class where the file's was 5e.tools'), its keys name
    // nothing here, and the file is read like any other.
    const rec = this.record;
    if (
      rec &&
      !(
        rec.classes.length === this.ch.classes.length &&
        rec.classes.every((id, i) => this.ch.classes[i].classId === id) &&
        rec.race === (this.ch.race ?? "") &&
        rec.background === (this.ch.background ?? "")
      )
    ) {
      this.record = undefined;
      this.otherChoices();
    }
    // A Soul Forge export's own record first: every pick back in its choice. What follows then finds them had.
    let ch = this.applyRecord(this.ch);
    // Subclasses and lineages first, so the spell lists and granted spells they bring exist; then feats; then the
    // remaining non-spell choices; spells last, so spells a species or subclass already grants are not picked twice.
    // Cantrips come before the other choices too: invocations such as Agonizing Blast need Eldritch Blast.
    const cantrip = (w: { label: string; name: string }) =>
      w.label === "spell" && findAllByName(this.reg, ["Spell"], w.name).some((e) => Number(e.setters.level?.value) === 0);
    // A spell a feat gives (Magic Initiate's) goes in with the cantrips too, before the open choices are filled, so
    // they see it is had and do not take another feat for it.
    const order = (w: { label: string; name: string; early?: boolean }) =>
      w.label === "subclass" ? 0 : /subrace|lineage/.test(w.label) ? 1 : w.label === "feat" ? 2 : cantrip(w) || w.early ? 3 : 4;
    // Within a step, what the file says came from somewhere first: it claims its own choice before a spell with no
    // origin takes that choice as merely the narrowest one.
    const wanted = [...this.wantedChoices].sort((x, y) => order(x) - order(y) || Number(!x.from) - Number(!y.from));
    this.deferring = true;
    for (const w of wanted.filter((x) => order(x) < 4)) ch = this.place(ch, w);
    this.deferring = false;
    ch = this.fillOpen(ch, importedScores, true);
    for (const w of [...this.deferred, ...wanted.filter((x) => order(x) >= 4)]) ch = this.place(ch, w);
    // Fill what is still open from the file's skills, languages, tools and scores, then with defaults. Spells the
    // file does not list are left for the player to choose rather than guessed.
    ch = this.fillOpen(ch, importedScores, true);
    // A pick that repeats what the character has from elsewhere (a class cantrip taken before the species' own choice,
    // which only opens later, gave the same cantrip by default) is taken back: that choice is left for the player.
    // Not in a Soul Forge export's own picks: a pick made twice there is kept as it was (the rules check names it).
    if (!this.record) ch = this.dropRepeats(ch);
    // What the file leaves open, as a to-do list: spells on the Magic tab, everything else on Build.
    const done = resolve(ch, this.reg);
    const todo = done.slots
      .filter((s) => stillToChoose(s, done))
      .map((s) => `${s.rule.type === "Spell" ? "Magic" : "Build"}: ${s.rule.name}, choose ${s.rule.number - s.chosen.length}`);
    // Imported scores already include species and background bonuses, so remove them to get the base.
    // Foundry keeps the scores without what magic items add (a Headband of Intellect sets 19 on top), so items are left
    // out when working out the bonus; Roll20 shows the score with everything.
    const unworn = { ...ch, inventory: ch.inventory.map((i) => ({ ...i, equipped: false, attuned: false })) };
    const r = resolve(opts.scoresIncludeItems === false ? unworn : ch, this.reg);
    const base = { ...ch.abilityBase };
    for (const a of ABILITY_IDS) {
      const total = importedScores[a];
      if (total === undefined) continue;
      const bonus = r.stats.get(a) - ch.abilityBase[a];
      base[a] = Math.max(1, total - bonus);
    }
    ch = { ...ch, abilityBase: base, abilityMethod: "manual" };
    // A Soul Forge export's own base scores, with how they were made, when they give the scores in the file: a total
    // capped at 20, or set by a worn item, does not say what is under it.
    if (this.own) {
      const made = { ...ch, abilityBase: { ...this.own.abilityBase } };
      const gives = [made, { ...made, inventory: unworn.inventory }].some((c) => {
        const stats = resolve(c, this.reg).stats;
        return ABILITY_IDS.every((a) => importedScores[a] === undefined || stats.get(a) === importedScores[a]);
      });
      if (gives) ch = { ...made, abilityMethod: this.own.abilityMethod };
    }
    // "Gaming Set" and "Musical Instrument" in the inventory are the ones the character is proficient in.
    // An item the player made in Soul Forge stays the player's own.
    const mine = new Set(this.own?.inventory.map((it) => it.uid));
    const generic = ch.inventory.map((it) => (!it.id && it.custom && !mine.has(it.uid) ? { name: it.custom.name } : undefined));
    if (generic.some(Boolean)) {
      const ids = resolve(ch, this.reg).ids;
      const done = resolveChosenTools(
        generic.map((g) => ({ name: g?.name ?? "", el: undefined, qty: 1 })),
        ids,
        this.reg,
      );
      ch = {
        ...ch,
        inventory: ch.inventory.map((it, i) => {
          const el = generic[i] && done[i]?.el;
          if (!el) return it;
          this.missing = this.missing.filter((m) => m !== `${it.custom!.name} (item, kept as a custom item)`);
          this.matched.push(`${el.name} (${it.custom!.name})`);
          return { ...it, id: el.id, custom: undefined };
        }),
      };
    }
    // Hit points: the file's maximum wins. The difference from the average goes into the rolls of levels 2 and up.
    if (opts.hpMax) ch = this.matchHitPoints(ch, opts.hpMax);
    // Prepared spells as the file has them, up to what the rules allow.
    if (this.prepared.size) {
      const rr = resolve(ch, this.reg);
      const prepared: Record<string, string[]> = { ...ch.prepared };
      for (const line of buildSheet(rr).casting) {
        if (!line.prepare) continue;
        // Spells the class or subclass always has prepared (domain spells) are not counted against the limit.
        const always = new Set([
          ...line.granted.map((g) => normalize(rr.reg.get(g.id)?.name ?? "")),
          ...line.spells.filter((p) => p.granted).map((p) => normalize(rr.reg.get(p.id)?.name ?? "")),
        ]);
        // Spells held in a choice (a Mystic Arcanum, a ritual from the Book of Ancient Secrets) are had anyway and do
        // not count against the prepared limit.
        // A spellbook is the other way round: what is in it is what the wizard prepares from, so its spells do count
        // (every spellbook spell was "held in a choice", and a wizard arrived with nothing prepared).
        const inChoice = new Set(
          rr.slots
            .filter((x) => x.rule.type === "Spell" && !/spellbook/i.test(x.rule.name))
            .flatMap((x) => x.chosen)
            .map((id) => normalize(rr.reg.get(id)?.name ?? "")),
        );
        // A Soul Forge export says which list has each spell prepared (two classes can share a spell): those go to
        // their own list, in its order, and are not cut; the file's marks still decide whether they are prepared.
        // (One prepared here that a feature also keeps prepared is marked "always" in the file.)
        const marked = (id: string) => [this.prepared, this.always].some((marks) => marks.has(normalize(rr.reg.get(id)?.name ?? "")));
        const recorded = new Set(
          Object.values(this.record?.prepared ?? {})
            .flat()
            .filter(marked)
            .map((id) => normalize(rr.reg.get(id)?.name ?? "")),
        );
        const own = (this.record?.prepared[line.name] ?? []).filter((id) => !!rr.reg.get(id) && marked(id));
        const ids = preparePool(rr, line, { bookOrList: true })
          .filter(
            (e) =>
              this.prepared.has(normalize(e.name)) &&
              !always.has(normalize(e.name)) &&
              !inChoice.has(normalize(e.name)) &&
              !recorded.has(normalize(e.name)),
          )
          .map((e) => e.id);
        const limit = line.prepareMax > 0 ? line.prepareMax : ids.length + own.length;
        const max = Math.max(0, limit - own.length);
        // More than the rules allow: the first ones are prepared and the rest kept as added by hand, so nothing the
        // file lists is lost (the player can sort it out; the rules check names it).
        if (ids.length > max)
          this.notes.push(
            `${line.name}: the file prepares ${ids.length + own.length} spells; the rules allow ${limit}, so the first ${limit} are prepared and the rest added by hand.`,
          );
        // One per spell name: two books' copies of a spell are one prepared spell.
        const seenName = new Set<string>();
        const uniq = [...new Set(ids)].filter((id) => {
          const n = normalize(rr.reg.get(id)?.name ?? id);
          if (seenName.has(n)) return false;
          seenName.add(n);
          return true;
        });
        if (uniq.length || own.length) prepared[line.name] = [...own, ...uniq.slice(0, max)];
        const over = uniq.slice(max).filter((id) => !ch.extras.includes(id));
        if (over.length) ch = { ...ch, extras: [...ch.extras, ...over] };
      }
      ch = { ...ch, prepared };
      // A prepared spell left to the class list that did not land in it (above the levels the class can prepare yet:
      // a 3rd-level Haste for a 5th-level artificer) is kept by hand: nothing the file lists is lost.
      if (this.leftToPrepare.size) {
        const sh = buildSheet(resolve(ch, this.reg));
        const have = new Set(
          [...sh.casting.flatMap((l) => [...l.cantripsKnown, ...l.spells, ...l.granted].map((p) => p.id)), ...ch.extras].map((id) =>
            normalize(this.reg.get(id)?.name ?? ""),
          ),
        );
        const lost = [...this.leftToPrepare].filter(([n]) => !have.has(n)).map(([, id]) => id);
        if (lost.length) ch = { ...ch, extras: [...ch.extras, ...lost] };
      }
    }
    // Spells the file lists that are only on a class's whole list and not prepared: they are on no list of the sheet,
    // so the report says so (a 2024 Warlock's 18 spells went missing without a word).
    if (this.onList.size) {
      const sh = buildSheet(resolve(ch, this.reg));
      const have = new Set(
        [...sh.casting.flatMap((l) => [...l.cantripsKnown, ...l.spells, ...l.granted].map((p) => p.id)), ...ch.extras].map((id) =>
          normalize(this.reg.get(id)?.name ?? ""),
        ),
      );
      const out = [...this.onList].filter(([n]) => !have.has(n)).map(([, name]) => name);
      if (out.length)
        this.notes.push(
          `${out.length} ${out.length === 1 ? "spell the file lists is" : "spells the file lists are"} on a class's spell list but not prepared, so not on the sheet: ${out.join(", ")}. Prepare them on the Magic tab.`,
        );
    }
    ch = this.wearForArmorClass(ch, opts.numbers);
    ch = this.applyPlay(ch);
    // Full hit points with none written down stay so: the file writes the maximum for them.
    if (this.own && this.own.play.hp === null && ch.play.hp === opts.hpMax) ch = { ...ch, play: { ...ch.play, hp: null } };
    // An item whose container is not in the file any more is carried by itself.
    const held = new Set(ch.inventory.map((it) => it.uid));
    if (ch.inventory.some((it) => it.container && !held.has(it.container)))
      ch = { ...ch, inventory: ch.inventory.map((it) => (it.container && !held.has(it.container) ? { ...it, container: undefined } : it)) };
    if (this.missing.length)
      this.notes.push(`${this.missing.length} things were not found in your loaded content and were skipped or kept as custom items.`);
    this.notes.push(`${this.matched.length} matched.`);
    // The log (A2.11): what an import found, missed and left open.
    logEvent(
      "import",
      `${ch.name || "a character"}: ${this.matched.length} matched, ${this.missing.length} not found${this.missing.length ? ` (${this.missing.slice(0, 8).join("; ")})` : ""}, ${todo.length} left open${todo.length ? ` (${todo.slice(0, 6).join("; ")})` : ""}`,
    );
    return {
      character: ch,
      notes: this.notes,
      matched: this.matched,
      missing: this.missing,
      todo,
      differences: this.compare(ch, opts.numbers),
    };
  }
}

// ---------------------------------------------------------------- Foundry

const cap = (s: unknown) => (typeof s === "string" && s ? s.charAt(0).toUpperCase() + s.slice(1) : "");
const ABBR: Record<string, AbilityId> = {
  str: "strength",
  dex: "dexterity",
  con: "constitution",
  int: "intelligence",
  wis: "wisdom",
  cha: "charisma",
};

const SKILL_NAMES = [
  "acrobatics",
  "animal handling",
  "arcana",
  "athletics",
  "deception",
  "history",
  "insight",
  "intimidation",
  "investigation",
  "medicine",
  "nature",
  "perception",
  "performance",
  "persuasion",
  "religion",
  "sleight of hand",
  "stealth",
  "survival",
];

/** How many of an item the file says there are: none is none, and only a blank is one. */
const countOf = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(0, n) : 1;
};

export function importFoundry(data: Json, reg: ARegistry): ForeignImport {
  const b = new Importer(reg);
  const sys: Json = data.system ?? {};
  b.ch.name = String(data.name ?? "");
  const scores: Partial<Record<AbilityId, number>> = {};
  for (const [k, a] of Object.entries(ABBR)) {
    const v = Number(sys.abilities?.[k]?.value);
    if (Number.isFinite(v)) scores[a] = v;
  }
  // Only what is an item at all: a list entry that is null or a number is nothing to read.
  const items: Json[] = each<Json>(data.items).filter((it) => !!it && typeof it === "object" && !Array.isArray(it));
  // The species traits the file lists tell the versions of a species apart (the Dungeon Master's Guide aasimar has
  // Celestial Legacy, Volo's has a subrace).
  b.speciesTraits = new Set(
    items
      .filter((it) => it.type === "feat" && String(it.system?.type?.value ?? "") === "race")
      .map((it) => featureKey(String(it.name ?? "")))
      .filter(Boolean),
  );
  // The rules a character uses: Foundry marks classes "2014" or "2024"; otherwise the books named say it.
  const ruleOf = (it: Json): Edition | undefined => {
    const src: Json = it.system?.source ?? {};
    const rules = String(src.rules ?? "");
    if (rules === "2014" || rules === "2024") return rules;
    // Where the item came from: dnd5e's 2024 packs end in 24 (spells24, feats24, origins24, classes24,
    // equipment24); Plutonium keeps the 5e.tools source code (XPHB for the 2024 handbook).
    const origin = String(it._stats?.compendiumSource ?? it.flags?.core?.sourceId ?? "");
    const pack = /Compendium\.dnd5e\.([a-z]+?)(24)?\./.exec(origin);
    if (pack) return pack[2] ? "2024" : "2014";
    const pluto = String(it.flags?.plutonium?.source ?? it.flags?.srd5e?.source ?? "");
    if (/^X(PHB|DMG|MM)$/.test(pluto)) return "2024";
    if (pluto) return "2014";
    const book = `${src.book ?? ""} ${src.custom ?? ""}`;
    if (/2024|XPHB|PHB'?24|SRD 5\.2/i.test(book)) return "2024";
    if (/\b(PHB|SRD 5\.1|XGE|TCE|TCoE|VGM|MPMM|SCAG|PHB'?14)\b/i.test(book)) return "2014";
    return undefined;
  };
  const votes = items
    .filter((it) => ["class", "subclass", "race", "background"].includes(it.type))
    .map(ruleOf)
    .filter(Boolean);
  if (votes.length) b.edition = votes.filter((v) => v === "2024").length > votes.length / 2 ? "2024" : "2014";
  const subclasses: { name: string; id?: string }[] = [];
  let speciesSet = false;
  // What a Soul Forge export records about itself: every choice with its picks (exportRecord.ts).
  b.record = readRecord(data.flags?.soulforge);
  b.takeOwn(b.record);
  // The advancements of each item, by the item's id: Foundry records on a feat or spell which one gave it
  // (flags.dnd5e.advancementOrigin, "<item id>.<advancement id>"), and so where it was chosen and at which level.
  const advancementsOf = (it: Json): Json[] => {
    const adv = it.system?.advancement;
    return (Array.isArray(adv) ? adv : Object.values<Json>(adv && typeof adv === "object" ? adv : {})).filter(
      (a) => !!a && typeof a === "object",
    );
  };
  // What is spent of a thing with limited uses: a feature, a spell cast without a slot, an item with charges. dnd5e 4
  // and later keep what is spent, earlier versions what is left. A feat Plutonium gives one use that never comes back
  // is no such thing.
  const usesOf = (it: Json, kind: "feature" | "spell" | "item"): void => {
    const u: Json = it.system?.uses ?? {};
    const whole = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "") ? Number(v) : NaN);
    const spent = whole(u.spent);
    const left = whole(u.value);
    const comesBack = each(u.recovery).length > 0 || (typeof u.per === "string" && u.per !== "");
    if (u.max === undefined || u.max === null || u.max === "" || (kind === "feature" && !comesBack && !sfEl(it))) return;
    const max = whole(u.max);
    const known = Number.isFinite(spent) ? { spent } : Number.isFinite(left) ? (max >= left ? { spent: max - left } : { left }) : undefined;
    if (known) (b.filePlay.uses ??= []).push({ name: String(it.name ?? ""), id: sfEl(it)?.id, kind, ...known });
  };
  const byId = new Map<string, Json>(items.filter((it) => typeof it._id === "string").map((it) => [it._id as string, it]));
  const whereOf = (it: Json): Where | undefined => {
    const origin = it.flags?.dnd5e?.advancementOrigin;
    if (typeof origin !== "string" || !origin.includes(".")) return undefined;
    const [itemId, advId] = origin.split(".");
    const from = byId.get(itemId);
    if (!from || !["class", "subclass", "race", "background"].includes(from.type)) return undefined;
    const level = Number(advancementsOf(from).find((a) => a._id === advId)?.level);
    return { item: itemId, only: true, ...(from.type !== "race" && from.type !== "background" && level > 0 ? { level } : {}) };
  };
  // An item Soul Forge exported names its element (flags.soulforge.id): when the content has it, that is the one.
  const sfEl = (it: Json): AElement | undefined => {
    const id = it.flags?.soulforge?.id;
    return typeof id === "string" ? reg.get(id) : undefined;
  };
  // And the picks made in its own choices (flags.soulforge.choices), each placed exactly.
  const LABEL = (t: string) =>
    t === "Archetype" ? "subclass" : /^(Sub Race|Race Variant)$/.test(t) ? "subrace or lineage" : t === "Spell" ? "spell" : "feat";
  // Under the part of the character the item stands for (`root`): a feat picked at a class's level goes back to that
  // class's choices, the species' own feat to the species' choice.
  const sfChoices = (it: Json, root: string) => {
    for (const id of each(it.flags?.soulforge?.choices)) {
      const c = typeof id === "string" ? reg.get(id) : undefined;
      if (c) b.want([c.type], c.name, LABEL(c.type), [], undefined, c.edition, false, c.id, { root });
    }
  };
  // The items by their id in the file, and what the file says each is kept in.
  const bags = new Map<string, InvItem>();
  const inBag: [InvItem, string][] = [];
  for (const it of items) {
    const name = String(it.name ?? "");
    const isys: Json = it.system ?? {};
    if (!name) continue;
    switch (it.type as string) {
      case "class": {
        const own = sfEl(it);
        const el = own?.type === "Class" ? own : findByName(reg, ["Class"], name, ruleOf(it) ?? b.edition);
        if (own?.type === "Class") {
          sfChoices(it, `class:${own.id}`);
          // A Soul Forge export lists what the class's levels took: its plain score improvements are counted there,
          // and none is assumed beyond them (a level left open stays open).
          const listed = it.flags?.soulforge?.choices;
          if (Array.isArray(listed)) {
            b.asiKnown = true;
            b.asiTaken += listed.filter(
              (id) => typeof id === "string" && /^ability score (improvement|increase)/i.test(reg.get(id)?.name ?? ""),
            ).length;
          }
        }
        if (el) {
          b.ch.classes.push({ classId: el.id, level: Math.max(1, Math.min(20, Number(isys.levels) || 1)) });
          b.matched.push(`${el.name} (class)`);
          if (typeof it._id === "string") b.itemRoots.set(it._id, `class:${el.id}`);
          // Hit dice spent: dnd5e 4 and later keep them as hd.spent, earlier versions as hitDiceUsed.
          const spentDice = Number(isys.hd?.spent ?? isys.hitDiceUsed);
          const die = hitDieOf(el);
          if (die && Number.isFinite(spentDice) && spentDice > 0) {
            const byDie = (b.filePlay.hitDiceByDie ??= {});
            byDie[String(die)] = (byDie[String(die)] ?? 0) + Math.floor(spentDice);
          }
        } else b.missing.push(`${name} (class)`);
        break;
      }
      case "subclass": {
        const own = sfEl(it);
        subclasses.push(own?.type === "Archetype" ? { name: own.name, id: own.id } : { name });
        break;
      }
      case "race": {
        // Exported by Soul Forge: the species and its lineages by id (flags.soulforge).
        const own = sfEl(it);
        if (typeof it._id === "string") b.itemRoots.set(it._id, "race");
        if (own?.type === "Race") {
          b.ch.race = own.id;
          b.matched.push(`${own.name} (species)`);
          for (const id of each(it.flags?.soulforge?.lineages)) {
            const l = typeof id === "string" ? reg.get(id) : undefined;
            if (l)
              b.want(["Sub Race", "Race Variant", "Racial Trait"], l.name, "subrace or lineage", [], undefined, l.edition, false, l.id);
          }
          sfChoices(it, "race");
          speciesSet = true;
          break;
        }
        // "Tiefling, Infernal" also names the legacy to choose.
        b.addName(name);
        speciesSet = b.setSpecies(name);
        if (!speciesSet) b.missing.push(`${name} (species)`);
        break;
      }
      case "background": {
        const own = sfEl(it);
        if (own?.type === "Background") sfChoices(it, "background");
        // Also one the content lacks: the Custom Background stands in for it, and what it gave belongs there.
        if (typeof it._id === "string") b.itemRoots.set(it._id, "background");
        const el =
          own?.type === "Background"
            ? own
            : (findByName(reg, ["Background"], name, ruleOf(it) ?? b.edition) ??
              findByName(reg, ["Background"], name.replace(/^variant\s+/i, "").replace(/\s*\(.*\)\s*$/, ""), b.edition) ??
              findByName(reg, ["Background"], /\((.*)\)/.exec(name)?.[1] ?? "", b.edition));
        if (el) {
          b.ch.background = el.id;
          b.matched.push(`${el.name} (background)`);
        } else b.missing.push(`${name} (background)`);
        break;
      }
      case "feat": {
        // Class, species and background features come from the content itself. Only real feats are choices.
        // Plutonium stores species traits ("Age", "Languages", "Speed") and background features as untyped feats.
        const kind = String(isys.type?.value ?? "");
        const trait =
          /^(age|alignment|size|speed|languages?|creature type|darkvision|feature:|variant feature|optional rule|infusions?:|ability score (increase|improvement)s?$)/i.test(
            name,
          );
        usesOf(it, "feature");
        const ownFeat = sfEl(it);
        if (ownFeat?.type === "Feat") {
          b.want(["Feat"], ownFeat.name, "feat", [], undefined, ownFeat.edition, false, ownFeat.id);
          // Its own choices, exactly (a Soul Forge export lists them): the list Magic Initiate draws from, and so on.
          for (const id of each(it.flags?.soulforge?.choices)) {
            const c = typeof id === "string" ? reg.get(id) : undefined;
            if (c) b.want([c.type], c.name, c.type === "Spell" ? "spell" : "feat", [], undefined, c.edition, false, c.id);
          }
        }
        // Any other element Soul Forge exported (an invocation, a metamagic option, a maneuver, a fighting style):
        // placed exactly into the choice that offers it; one the content grants by itself is just recognised.
        else if (ownFeat) b.want([ownFeat.type], ownFeat.name, "feat", [], undefined, ownFeat.edition, false, ownFeat.id);
        else if (kind === "feat" || (!kind && !trait))
          b.want(FEATURE_TYPES, name, "feat", [], undefined, ruleOf(it), false, undefined, whereOf(it));
        else b.addName(name);
        break;
      }
      case "spell": {
        // Foundry 5 says where a spell came from: "class:wizard", "feat:magic-initiate", "race:gnome-rock".
        const origin = String(isys.sourceItem ?? "")
          .replace(/^\w+:/, "")
          .replace(/-/g, " ");
        const ownSpell = sfEl(it);
        usesOf(it, "spell");
        b.want(
          ["Spell"],
          name,
          "spell",
          [],
          origin || undefined,
          ruleOf(it),
          false,
          ownSpell?.type === "Spell" ? ownSpell.id : undefined,
          whereOf(it),
        );
        const prep = isys.prepared ?? isys.preparation?.prepared;
        // Spells a feature keeps prepared (mode "always", or prepared 2: oath and domain spells) and innate or at-will
        // spells do not count against the prepared limit.
        const mode = String(isys.preparation?.mode ?? isys.method ?? "prepared");
        // Foundry 5 writes 1 for prepared and 2 for always prepared.
        if (prep !== undefined) b.preparedKnown = true;
        // "pact" is how Foundry casts a Warlock's spells (with Pact Magic slots): its prepared spells are prepared like
        // any other class's. They were skipped, and a 2024 Warlock arrived with none of its 14 spells.
        if ((prep === true || Number(prep) === 1) && /^(prepared|spell|pact)$/.test(mode)) b.prepared.add(normalize(name));
        if (Number(prep) === 2 || mode === "always") b.always.add(normalize(name));
        // Cast without a slot from a feature (a Mystic Arcanum is "at will" in Foundry, a species' spell "innate"):
        // the character's own spell, for the choice that gives it.
        if (/^(atwill|innate)$/.test(mode)) b.atWill.add(normalize(name));
        break;
      }
      case "weapon":
      case "equipment":
      case "consumable":
      case "tool":
      case "loot":
      case "container": {
        // The unarmed strike is part of every character, not an item; a quiver's compartments are parts of the quiver.
        if (/^unarmed strike$/i.test(name) || (isys.container && /\bcompartment$/i.test(name))) break;
        const equipped = !!(isys.equipped ?? isys.equipment?.equipped);
        const attuned = isys.attuned === true || isys.attunement === 2 || isys.attuned === 1;
        const magic = Number(isys.magicalBonus ?? isys.armor?.magicalBonus) || 0;
        // Foundry names the base item by its key: "dice" is the Dice Set, "thief" the thieves' tools.
        const baseKey = String(isys.type?.baseItem ?? "");
        const qty = countOf(isys.quantity);
        const description = plainText(isys.description?.value)
          .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1")
          .replace(/&Reference\[([^\]\s]+)[^\]]*\]/gi, "$1");
        const before = b.ch.inventory.length;
        const weight = Number(isys.weight?.value ?? isys.weight) || 0;
        const price = Number(isys.price?.value ?? isys.price) || 0;
        const cost = price > 0 ? `${price} ${text(isys.price?.denomination) || "gp"}` : undefined;
        if (!b.ownItem(it.flags?.soulforge?.uid, { name, qty, equipped, attuned, description, magic, weight, cost })) {
          b.addItem(name, qty, equipped, attuned, {
            base: FTOOL[baseKey] ?? (baseKey || undefined),
            magic,
            edition: ruleOf(it),
            el: sfEl(it),
            custom: {
              ...(description ? { description } : {}),
              ...(weight > 0 ? { weight } : {}),
              ...(cost ? { cost } : {}),
            },
            rest: b.ownRest(it.flags?.soulforge?.uid),
          });
        }
        usesOf(it, "item");
        // What it is kept in is the file's: an item taken out of its bag there is out of it here.
        const added = b.ch.inventory[before];
        delete added.container;
        if (typeof it._id === "string") bags.set(it._id, added);
        if (typeof isys.container === "string" && isys.container) inBag.push([added, isys.container]);
        break;
      }
      default:
        b.notes.push(`Skipped "${name}" (${it.type})`);
    }
  }
  for (const [it, bag] of inBag) {
    const holds = bags.get(bag);
    if (holds && holds !== it) it.container = holds.uid;
  }
  // A subclass's choices are its class's: what its advancements gave belongs under that class.
  for (const it of items) {
    if (it.type !== "subclass" || typeof it._id !== "string") continue;
    const classItems = items.filter((c) => c.type === "class");
    const ident = String(it.system?.classIdentifier ?? "");
    const cls =
      classItems.find((c) => String(c.system?.identifier ?? "") === ident) ?? (classItems.length === 1 ? classItems[0] : undefined);
    const root = cls && typeof cls._id === "string" ? b.itemRoots.get(cls._id) : undefined;
    if (root) b.itemRoots.set(it._id, root);
  }
  // Older exports and Plutonium keep the species and background as text when there is no item for them.
  const det0: Json = sys.details ?? {};
  const textName = (v: unknown) => (typeof v === "string" && v.trim() && !/^[A-Za-z0-9]{16}$/.test(v.trim()) ? v.trim() : "");
  if (!speciesSet && textName(det0.race)) {
    if (!b.setSpecies(textName(det0.race))) b.missing.push(`${textName(det0.race)} (species)`);
  }
  if (!b.ch.background && textName(det0.background)) {
    const n = textName(det0.background);
    const el =
      findByName(reg, ["Background"], n, b.edition) ??
      findByName(reg, ["Background"], n.replace(/^variant\s+/i, "").replace(/\s*\(.*\)\s*$/, ""), b.edition);
    if (el) {
      b.ch.background = el.id;
      b.matched.push(`${el.name} (background)`);
    } else b.missing.push(`${n} (background)`);
  }
  b.customBackground();
  if (!b.ch.classes.length) b.notes.push("No class found in the file.");
  // Subclasses are choices of the class, so place them after the classes are set.
  for (const s of subclasses) b.want(["Archetype"], s.name, "subclass", [], undefined, undefined, false, s.id);
  const FSKILL: Record<string, string> = {
    acr: "acrobatics",
    ani: "animal handling",
    arc: "arcana",
    ath: "athletics",
    dec: "deception",
    his: "history",
    ins: "insight",
    itm: "intimidation",
    inv: "investigation",
    med: "medicine",
    nat: "nature",
    prc: "perception",
    prf: "performance",
    per: "persuasion",
    rel: "religion",
    slt: "sleight of hand",
    ste: "stealth",
    sur: "survival",
  };
  for (const [k, name] of Object.entries(FSKILL)) {
    const v = Number(sys.skills?.[k]?.value);
    if (v >= 1) b.hints.skills.add(name);
    if (v >= 2) b.hints.expertise.add(name);
  }
  for (const [k, a] of Object.entries(ABBR)) if (Number(sys.abilities?.[k]?.proficient) >= 1) b.hints.saves.add(a);
  const SIZE: Record<string, string> = { tiny: "tiny", sm: "small", med: "medium", lg: "large", huge: "huge", grg: "gargantuan" };
  b.hints.size = SIZE[String(sys.traits?.size ?? "")] ?? "";
  for (const it of items) if (it?.name && ["feat", "subclass"].includes(it.type)) b.addName(String(it.name));
  for (const l of each(sys.traits?.languages?.value)) b.addLanguage(FLANG[String(l).toLowerCase()] ?? String(l));
  for (const l of sys.traits?.languages?.custom ? String(sys.traits.languages.custom).split(/[;,]/) : [])
    if (l.trim()) b.hints.languages.add(l.trim().toLowerCase());
  for (const [k, t] of Object.entries<Json>(sys.tools ?? {}))
    if (Number(t?.value) >= 1) b.hints.tools.add(FTOOL[k.toLowerCase()] ?? k.toLowerCase());
  // Instruments and kits the character carries name the kind a generic "music" or "game" proficiency means.
  for (const it of items) {
    const base = String(it.system?.type?.baseItem ?? "").toLowerCase();
    if (it.type === "tool" && base && FTOOL[base]) b.hints.tools.add(FTOOL[base]);
  }
  for (const it of items) {
    if (it.type !== "class") continue;
    const levels = Number(it.system?.levels) || 0;
    for (const a of advancementsOf(it)) {
      if (a.type !== "AbilityScoreImprovement") continue;
      if (a.value?.type === "asi" && Object.keys(a.value?.assignments ?? {}).length) b.asiTaken++;
      // Each level's improvement is recorded as scores or as a feat: then the file says how many were scores, and a
      // level it records as a feat is not made a score improvement when its feat finds no place. A level reached
      // with nothing recorded says nothing, and is assumed as before.
      if (typeof a.value?.type === "string") b.asiKnown = true;
      else if (Number(a.level) > 0 && Number(a.level) <= levels) b.asiUnsaid++;
    }
  }
  // What the background, the species or a feat raised, for its own choice of increases.
  for (const it of items) {
    if (it.type !== "background" && it.type !== "race" && it.type !== "feat") continue;
    const raised: Partial<Record<AbilityId, number>> = {};
    for (const a of advancementsOf(it))
      if (a.type === "AbilityScoreImprovement")
        for (const [k, n] of Object.entries(a.value?.assignments ?? {})) {
          const ab = ABBR[k];
          if (ab && Number(n) > 0) raised[ab] = (raised[ab] ?? 0) + Number(n);
        }
    if (Object.keys(raised).length) b.increases.set(normalize(String(it.name)), raised);
  }
  // The choices the class, species and background items record: "skills:ath", "tool:art:smith", "languages:exotic:draconic".
  for (const it of items) {
    const adv = it.system?.advancement;
    for (const a of (Array.isArray(adv) ? adv : Object.values<Json>(adv ?? {})) as Json[]) {
      if (a?.type !== "Trait") continue;
      for (const c of each<string>(a.value?.chosen)) {
        const [kind, ...rest] = String(c).split(":");
        const last = rest[rest.length - 1] ?? "";
        // Each pick also under the item that made it (the class, the background, a feat), for its own choices.
        // Under the item's name and the record's own title ("Elf, High" and "Keen Senses").
        const source = String(it.name ?? "");
        const title = String(a.title ?? a.name ?? "");
        // Expertise records are their own (a Rogue's Expertise is not its skill choice); mastery is a weapon matter.
        const mode = String(a.configuration?.mode ?? "default");
        if (kind === "skills" && FSKILL[last]) {
          b.hints.skills.add(FSKILL[last]);
          for (const src of [source, title]) {
            if (mode === "expertise") b.sourcedPick(src, "expertise", FSKILL[last]);
            else if (mode === "default") b.sourcedPick(src, "skills", FSKILL[last]);
          }
        } else if (kind === "languages") {
          b.addLanguage(FLANG[last] ?? last);
          for (const src of [source, title]) b.sourcedPick(src, "languages", FLANG[last] ?? last);
        } else if (kind === "tool") {
          b.hints.tools.add(FTOOL[last] ?? last);
          for (const src of [source, title]) b.sourcedPick(src, "tools", FTOOL[last] ?? last);
        } else if (kind === "saves" && ABBR[last]) {
          b.hints.saves.add(ABBR[last]);
          for (const src of [source, title]) b.sourcedPick(src, "saves", ABBR[last]);
        } else if (kind === "armor")
          b.hints.armor.add(({ lgt: "light", med: "medium", hvy: "heavy", shl: "shields" } as Record<string, string>)[last] ?? last);
        else if (kind === "weapon" && /^(sim|mar)$/.test(last)) b.hints.weapons.add(last === "sim" ? "simple" : "martial");
        // "weapon:mar:greataxe" names one weapon: a weapon mastery in the 2024 rules.
        else if (kind === "weapon" && rest.length === 2) b.hints.masteries.add(last.replace(/[^a-z]/g, ""));
      }
    }
  }
  for (const d of each<string>(sys.traits?.dr?.value)) b.hints.resist.add(String(d).toLowerCase());
  for (const a of each<string>(sys.traits?.armorProf?.value))
    b.hints.armor.add(({ lgt: "light", med: "medium", hvy: "heavy", shl: "shields" } as Record<string, string>)[a] ?? a);
  for (const w of each<string>(sys.traits?.weaponProf?.value))
    if (/^(sim|mar)$/.test(w)) b.hints.weapons.add(w === "sim" ? "simple" : "martial");
  for (const m of each(sys.traits?.weaponProf?.mastery?.value))
    b.hints.masteries.add(
      String(m)
        .toLowerCase()
        .replace(/[^a-z]/g, ""),
    );
  // The rest of the state of play (Importer.applyPlay puts it on the finished character).
  const att: Json = sys.attributes ?? {};
  const count = (v: unknown): number | undefined => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    return Number.isFinite(n) ? n : undefined;
  };
  // 0 hit points is a character who is down, not one with none written.
  const hp = count(att.hp?.value);
  if (hp !== undefined) b.ch.play.hp = Math.max(0, hp);
  b.filePlay.tempHp = count(att.hp?.temp);
  b.filePlay.inspiration = att.inspiration === true;
  b.filePlay.exhaustion = count(att.exhaustion);
  b.filePlay.deathSaves = { success: count(att.death?.success) ?? 0, fail: count(att.death?.failure) ?? 0 };
  // Slots as Foundry keeps them: what is left of each level, and a total only where the player set one by hand.
  const slotsLeft: Record<string, { left: number; total?: number }> = {};
  for (let n = 1; n <= 9; n++) {
    const row: Json = sys.spells?.[`spell${n}`] ?? {};
    const left = count(row.value);
    if (left !== undefined) slotsLeft[String(n)] = { left, total: count(row.override) ?? count(row.max) };
  }
  b.filePlay.slotsLeft = slotsLeft;
  const pactRow: Json = sys.spells?.pact ?? {};
  if (count(pactRow.value) !== undefined)
    b.filePlay.pactLeft = { left: count(pactRow.value)!, total: count(pactRow.override) ?? count(pactRow.max) };
  // Conditions and concentration are effects on the actor, named by their status ("poisoned", "concentrating").
  const CONDITION_NAMES =
    "Blinded Charmed Deafened Frightened Grappled Incapacitated Invisible Paralyzed Petrified Poisoned Prone Restrained Stunned Unconscious".split(
      " ",
    );
  const conditions = new Set<string>();
  for (const e of each<Json>(data.effects)) {
    if (!e || typeof e !== "object" || e.disabled === true) continue;
    for (const st of each(e.statuses)) {
      const name = CONDITION_NAMES.find((c) => c.toLowerCase() === String(st).toLowerCase());
      if (name) conditions.add(name);
      const spell = /^concentrating:\s*(.+)$/i.exec(text(e.name).trim())?.[1];
      if (String(st).toLowerCase() === "concentrating" && spell) b.filePlay.concentration = spell;
    }
  }
  b.filePlay.conditions = [...conditions];
  const det: Json = sys.details ?? {};
  const info = b.ch.info;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  info.gender = str(det.gender);
  info.age = str(det.age);
  info.height = str(det.height);
  info.weight = str(det.weight);
  info.eyes = str(det.eyes);
  info.hair = str(det.hair);
  info.skin = str(det.skin);
  info.deity = str(det.faith) === "N/A" ? "" : str(det.faith);
  info.traits = str(det.trait);
  info.ideals = str(det.ideal);
  info.bonds = str(det.bond);
  info.flaws = str(det.flaw);
  const xp = Number(det.xp?.value);
  if (Number.isFinite(xp) && xp > 0) b.ch.xp = xp;
  // The whole biography, with its paragraphs.
  const bio = plainText(sys.details?.biography?.value);
  if (bio) info.backstory = bio;
  const looks = plainText(det.appearance);
  if (looks) b.filePlay.appearance = looks;
  const coins = sys.currency ?? {};
  for (const k of ["cp", "sp", "ep", "gp", "pp"] as const) if (Number.isFinite(Number(coins[k]))) b.ch.coins[k] = Number(coins[k]);
  const alignment = sys.details?.alignment;
  if (typeof alignment === "string") b.ch.info.alignment = alignment;
  const hpMax = Number(sys.attributes?.hp?.max);
  // What the file records as proficient, to compare with Soul Forge's (the generic "any artisan's tools" and
  // "any instrument" keys are left out: they do not say which).
  const numbers: FileNumbers = {
    hpMax: Number.isFinite(hpMax) && hpMax > 0 ? hpMax : undefined,
    skillLevels: Object.fromEntries(Object.entries(FSKILL).map(([k, name]) => [name, Number(sys.skills?.[k]?.value) || 0])),
    saveProficient: Object.entries(ABBR)
      .filter(([k]) => Number(sys.abilities?.[k]?.proficient) >= 1)
      .map(([, a]) => a),
    languages: [...b.hints.languages],
    tools: Object.entries<Json>(sys.tools ?? {})
      .filter(([k, t]) => Number(t?.value) >= 1 && FTOOL[k])
      .map(([k]) => FTOOL[k]),
  };
  return b.finish(scores, { scoresIncludeItems: false, hpMax: Number.isFinite(hpMax) && hpMax > 0 ? hpMax : undefined, numbers });
}

// ---------------------------------------------------------------- Roll20

export function importRoll20(data: Json, reg: ARegistry): ForeignImport {
  const b = new Importer(reg);
  // The character itself: Roll20's and VTTES's file (character), or betterR20's (character, or characters to choose from;
  // it keeps the name in attributes and the bio in blobBio).
  const many = Array.isArray(data.characters) ? (data.characters as Json[]) : [];
  const entry: Json = data.character ?? many[0] ?? data;
  if (many.length > 1) b.notes.push(`This file holds ${many.length} characters; the first was imported.`);
  const raw = entry.attribs ?? entry.attributes;
  const given: Attrib[] = Array.isArray(raw) ? raw : [];
  // The 2024 sheet keeps everything in one attribute: read as the older sheet's attributes, which win if both exist.
  const storeAttr = given.find((a) => a?.name === "store");
  const has2024Store = !!storeAttr && isRoll20Store(storeAttr.current);
  const stated = new Set(given.map((a) => a?.name));
  const attribs: Attrib[] = has2024Store
    ? [...given.filter((a) => a !== storeAttr), ...storeToAttribs(storeAttr!.current).filter((a) => !stated.has(a.name))]
    : given;
  const flat = new Map<string, Attrib>();
  const rows = new Map<string, Map<string, Record<string, string>>>();
  const rowRe = /^repeating_([a-z0-9-]+?)_(-[A-Za-z0-9_-]{19})_(.+)$/;
  const rowFallback = /^repeating_([a-z0-9-]+?)_(-[^_]+)_(.+)$/;
  for (const a of attribs) {
    if (!a || typeof a.name !== "string") continue;
    const m = rowRe.exec(a.name) ?? rowFallback.exec(a.name);
    if (m) {
      const [, section, id, field] = m;
      const sec = rows.get(section) ?? rows.set(section, new Map()).get(section)!;
      const row = sec.get(id) ?? sec.set(id, {}).get(id)!;
      row[field] = String(a.current ?? "");
    } else flat.set(a.name, a);
  }
  const val = (name: string) => String(flat.get(name)?.current ?? "").trim();
  b.ch.name = String(entry.name ?? (Array.isArray(entry.attributes) ? undefined : entry.attributes?.name) ?? val("character_name") ?? "");

  const scores: Partial<Record<AbilityId, number>> = {};
  for (const a of ABILITY_IDS) {
    // Roll20 only saves what was changed; a score that is not in the file is the sheet's default of 10.
    const n = Number(val(a) || val(`${a}_base`) || 10);
    if (Number.isFinite(n) && n > 0) scores[a] = n;
  }
  const className = val("class").replace(/\d+/g, "").trim();
  // The class features the sheet lists tell the 2014 and the 2024 class apart.
  const traitRows = [...(rows.get("traits")?.values() ?? [])];
  const featureNames = new Set(
    traitRows
      .filter((f) => /class/i.test(f.source ?? ""))
      .map((f) => featureKey(f.name ?? ""))
      .filter(Boolean),
  );
  b.speciesTraits = new Set(
    traitRows
      .filter((f) => /rac/i.test(f.source ?? ""))
      .map((f) => featureKey(f.name ?? ""))
      .filter(Boolean),
  );
  // The class's own features first; where they fit both editions' class alike, every trait on the sheet has a say.
  const allTraits = new Set(traitRows.map((f) => featureKey(f.name ?? "")).filter(Boolean));
  const cls = className
    ? classByFeatures(reg, className, featureNames, has2024Store ? "2024" : editionByTraits(reg, allTraits))
    : undefined;
  if (cls) b.edition = isModern(cls) ? "2024" : "2014";
  // Multiclass levels sit in multiclass1..3 with their own level; the main class level is what is left.
  const extraClasses: { name: string; level: number }[] = [];
  const extraSubclasses: string[] = [];
  // The older sheet has three rows; a 2024 store lists every class (roll20Store.ts).
  for (let i = 1; i < 20; i++) {
    const n = val(`multiclass${i}`);
    const l = Number(val(`multiclass${i}_lvl`)) || 0;
    // A class whose box is switched off on the sheet is not counted by it either.
    if (!n || l <= 0 || val(`multiclass${i}_flag`) === "0") continue;
    extraClasses.push({ name: n, level: l });
    if (val(`multiclass${i}_subclass`)) extraSubclasses.push(val(`multiclass${i}_subclass`));
  }
  // A Soul Forge export says which elements its names stand for (the "soulforge" attribute, exportRecord.ts): the
  // classes, species and background themselves, where the content has them. A Roll20 file only names them, and the
  // name alone chose between a 2014 and a 2024 class by the traits listed.
  const rec = readRecord(flat.get("soulforge")?.current);
  b.takeOwn(rec);
  const named = (id: string, type: string) => (reg.get(id)?.type === type ? reg.get(id) : undefined);
  // A class, species or background changed on the sheet since is the sheet's.
  const still = (id: string, type: string, name: string) => !!name && normalize(named(id, type)?.name ?? "") === normalize(name);
  // Classes past the sheet's three rows are only in the record. A fifth class's levels went to the first one, which
  // is what is left of the total (audit 2026-12-28); the sheet's own total leaves them out once it is worked out there.
  const base = Number(val("base_level")) || 0;
  const listed = extraClasses.reduce((t, c) => t + c.level, 0);
  const past = rec && extraClasses.length === 3 ? rec.classes.slice(4) : [];
  if (past.length && [className, ...extraClasses.map((c) => c.name)].every((n, i) => still(rec!.classes[i], "Class", n))) {
    const said = past.map((id) => rec!.own?.classes.find((c) => c.classId === id)?.level ?? 0);
    // An export from before the record held levels: what the total has beyond the listed classes is theirs.
    const over = Number(val("level")) - base - listed;
    if (said.some((n) => !n)) past.forEach((_, i) => (said[i] = i ? 1 : Math.max(1, over - past.length + 1)));
    past.forEach((id, i) => {
      const name = reg.get(id)?.name;
      if (name) extraClasses.push({ name, level: said[i] });
      else b.missing.push(`${id} (class)`);
    });
    if (!rec!.own && past.length > 1)
      b.notes.push("The file does not say how many levels each class past the fourth has: check the levels on Build.");
  }
  // "level" is the sheet's total; "base_level" is the first class alone.
  const others = extraClasses.reduce((t, c) => t + c.level, 0);
  const total = Number(val("level")) || 0;
  const mainLevel = Math.min(
    20,
    Math.max(1, others > listed && total === base + listed ? base : val("level") ? total - others : base || 1),
  );
  const own =
    rec &&
    !!className &&
    rec.classes.length === 1 + extraClasses.length &&
    [className, ...extraClasses.map((c) => c.name)].every((n, i) => still(rec.classes[i], "Class", n))
      ? rec
      : undefined;
  if (rec && !own) b.otherChoices();
  if (own) {
    b.record = own;
    b.edition = isModern(named(own.classes[0], "Class")) ? "2024" : "2014";
    [mainLevel, ...extraClasses.map((c) => c.level)].forEach((level, i) => {
      b.ch.classes.push({ classId: own.classes[i], level });
      b.matched.push(`${named(own.classes[i], "Class")!.name} (class)`);
    });
  } else {
    if (cls) {
      b.ch.classes.push({ classId: cls.id, level: mainLevel });
      b.matched.push(`${cls.name} (class)`);
    } else if (className) b.missing.push(`${className} (class)`);
    else b.notes.push("No class found in the file.");
    for (const c of extraClasses) {
      const el = classByFeatures(reg, c.name, featureNames, b.edition);
      if (el) {
        b.ch.classes.push({ classId: el.id, level: c.level });
        b.matched.push(`${el.name} (class)`);
      } else b.missing.push(`${c.name} (class)`);
    }
  }
  const ownRace = own?.race && still(own.race, "Race", val("race")) ? named(own.race, "Race") : undefined;
  if (ownRace) {
    b.ch.race = ownRace.id;
    b.matched.push(`${ownRace.name} (species)`);
  } else if (val("race") && !b.setSpecies(val("race"))) b.missing.push(`${val("race")} (species)`);
  // "Dark Elf (Drow)" is the Drow subrace in the older content; the match ignores the parenthesis, so try both parts.
  const sub = val("subrace");
  if (sub) {
    const inner = /\((.*?)\)/.exec(sub)?.[1];
    for (const n of [sub, inner ?? ""]) if (n) b.want(["Sub Race", "Race Variant", "Race", "Racial Trait"], n, "subrace or lineage");
  }
  const bg =
    (own?.background && still(own.background, "Background", val("background")) ? named(own.background, "Background") : undefined) ??
    findByName(reg, ["Background"], val("background"), b.edition) ??
    findByName(
      reg,
      ["Background"],
      val("background")
        .replace(/^variant\s+/i, "")
        .replace(/\s*\(.*\)\s*$/, ""),
      b.edition,
    );
  if (bg) {
    b.ch.background = bg.id;
    b.matched.push(`${bg.name} (background)`);
  } else if (val("background")) b.missing.push(`${val("background")} (background)`);
  if (val("subclass")) b.want(["Archetype"], val("subclass"), "subclass");
  for (const n of extraSubclasses) b.want(["Archetype"], n, "subclass");
  if (val("background")) b.customBackground();

  // Only feats are choices. Class, species and background traits come from the content itself.
  for (const [section, byId] of rows) {
    for (const [rowId, f] of byId) {
      if (section.startsWith("spell-") && f.spellname) {
        const spell = f.spellname.replace(/\s*\(.*$/, "").trim();
        b.want(["Spell"], spell, "spell");
        // Roll20 marks spells that do not count against the prepared limit: "Bane (SC)" for a subclass, "(innate)",
        // "(feat)", "(race)", "(item)".
        // "(A)" is always prepared (a Twilight cleric's domain spells).
        const extra = /\((a|always|sc|subclass|domain|innate|feat|race|species|item|background)\b/i.test(f.spellname);
        if (f.spellprepared !== undefined) b.preparedKnown = true;
        if ((f.spellprepared === "1" || f.spellprepared === "on") && !extra) b.prepared.add(normalize(spell));
        // In a Soul Forge export "(A)" is the feature's own mark, as Foundry's "always" is.
        if (own && /\(A\)/.test(f.spellname)) b.always.add(normalize(spell));
      } else if (section === "inventory" && f.itemname) {
        // Roll20 only saves the equipped box when it was changed from its default (ticked), so an item with no value
        // counts as worn when it is a weapon with an attack or armor that gives AC.
        const mods = f.itemmodifiers ?? "";
        const worn =
          f.equipped !== undefined
            ? f.equipped === "1" || f.equipped === "on"
            : f.hasattack === "1" || /Item Type:[^,]*(Armor|Shield)/i.test(mods);
        const magic = Number(/\b(?:AC|Attack(?: Bonus)?|Damage(?: Bonus)?)\s*\+(\d)/i.exec(mods)?.[1]) || 0;
        // Bonuses the sheet applies from this item ("Spell Attack +2, Spell DC +2"): a content item that needs
        // attunement is attuned, so its own rules apply; a custom item's bonuses become custom bonuses.
        const bonuses = itemBonuses(mods);
        const active = bonuses.length > 0 && f.equipped !== "0";
        // The sheet has no box for attunement; a Soul Forge export names its attuned rows, and then those are the
        // attuned ones (a +1 weapon's bonus alone does not make it attuned).
        const attuned = own ? own.attuned.includes(rowId) : active;
        const qty = countOf(f.itemcount);
        const description = plainText(f.itemcontent);
        const entry = rec?.rows[rowId];
        if (b.ownItem(entry, { name: f.itemname, qty, equipped: worn, attuned: !!rec?.attuned.includes(rowId), description })) continue;
        b.addItem(f.itemname, qty, worn || active, attuned, {
          magic,
          bonuses: active ? bonuses : [],
          custom: { ...(description ? { description } : {}), ...(Number(f.itemweight) > 0 ? { weight: Number(f.itemweight) } : {}) },
          rest: b.ownRest(entry),
        });
      } else if (section === "traits" && f.name && /^feat$/i.test(f.source ?? "")) b.want(FEATURE_TYPES, f.name, "feat");
    }
  }

  // What the sheet says the character is proficient in, to settle the open choices.
  const on = (k: string) => !["", "0"].includes(val(k));
  const SKILLS = [
    "acrobatics",
    "animal_handling",
    "arcana",
    "athletics",
    "deception",
    "history",
    "insight",
    "intimidation",
    "investigation",
    "medicine",
    "nature",
    "perception",
    "performance",
    "persuasion",
    "religion",
    "sleight_of_hand",
    "stealth",
    "survival",
  ];
  for (const k of SKILLS) {
    const name = k.replace(/_/g, " ");
    if (on(`${k}_prof`)) b.hints.skills.add(name);
    if (val(`${k}_type`) === "2") {
      b.hints.expertise.add(name);
      b.hints.skills.add(name);
    }
  }
  for (const a of ABILITY_IDS) if (on(`${a}_save_prof`)) b.hints.saves.add(a);
  // The proficiency rows: the type is only saved when it is not the default, LANGUAGE, and one row can hold several
  // names ("Common, Giant, Orc"). Tools sometimes sit here as OTHER ("Brewers supplies").
  for (const f of rows.get("proficiencies")?.values() ?? []) {
    const type = (f.prof_type ?? "").toUpperCase();
    const name = f.name ?? "";
    if (!type || type === "LANGUAGE") b.addLanguage(name);
    else if (type === "ARMOR")
      for (const a of name.split(/[,;]/)) {
        const t = a.trim().toLowerCase();
        if (t) b.hints.armor.add(/^all/.test(t) ? "light medium heavy" : t);
      }
    else if (type === "WEAPON")
      for (const w of name.split(/[,;]/)) {
        const t = w.trim().toLowerCase();
        if (/^(simple|martial)/.test(t)) b.hints.weapons.add(t.split(" ")[0]);
      }
    else if (/tools?|supplies|kit|set|utensils|instrument/i.test(name)) b.hints.tools.add(name.trim().toLowerCase());
  }
  if ([...b.hints.armor].some((a) => a.includes("light medium heavy"))) for (const a of ["light", "medium", "heavy"]) b.hints.armor.add(a);
  for (const f of rows.get("traits")?.values() ?? []) {
    if (f.name) b.addName(f.name);
    // An artificer's infusions: "Replicate Bag of Holding" comes with the source type "Replicate Magic Item".
    if (/infusion/i.test(f.source ?? "") && f.source_type) b.addName(f.source_type);
  }
  for (const f of rows.get("tool")?.values() ?? []) if (f.toolname) b.hints.tools.add(f.toolname.trim().toLowerCase());

  // Details
  const num = (k: string) => (Number(val(k)) > 0 ? Number(val(k)) : 0);
  for (const k of ["cp", "sp", "ep", "gp", "pp"] as const) b.ch.coins[k] = num(k);
  // The rest of the state of play, as the sheet keeps it (Importer.applyPlay puts it on the finished character): a
  // ticked box holds "on"; hit dice and spell slots are what is left, beside the total (the sheet counts its
  // "slots expended" down from the total, and a long rest sets it back to the total).
  const ticked = (k: string) => /^(on|1|true)$/i.test(val(k));
  const count = (v: unknown): number | undefined => {
    const t = String(v ?? "").trim();
    return t !== "" && Number.isFinite(Number(t)) ? Number(t) : undefined;
  };
  // 0 hit points is a character who is down, not one with none written.
  const hp = count(flat.get("hp")?.current);
  if (hp !== undefined) b.ch.play.hp = Math.max(0, hp);
  b.filePlay.tempHp = count(val("hp_temp"));
  b.filePlay.inspiration = ticked("inspiration");
  b.filePlay.exhaustion = count(val("exhaustion_level"));
  b.filePlay.deathSaves = {
    success: [1, 2, 3].filter((i) => ticked(`deathsave_succ${i}`)).length,
    fail: [1, 2, 3].filter((i) => ticked(`deathsave_fail${i}`)).length,
  };
  const slotsLeft: Record<string, { left: number; total?: number }> = {};
  for (let lv = 1; lv <= 9; lv++) {
    const left = count(val(`lvl${lv}_slots_expended`));
    const total = count(val(`lvl${lv}_slots_total`));
    // Only a row the sheet has a total for: without one, what is left says nothing about what was spent.
    if (left !== undefined && total !== undefined && total > 0) slotsLeft[String(lv)] = { left, total };
  }
  b.filePlay.slotsLeft = slotsLeft;
  b.filePlay.pactInRows = true;
  const diceLeft = count(flat.get("hit_dice")?.current);
  const diceTotal = count(flat.get("hit_dice")?.max);
  if (diceLeft !== undefined && diceTotal !== undefined && diceTotal > diceLeft) b.filePlay.hitDiceSpent = diceTotal - diceLeft;
  const info = b.ch.info;
  info.alignment = val("alignment");
  info.age = val("age");
  info.height = val("height");
  info.weight = val("weight");
  info.eyes = val("eyes");
  info.hair = val("hair");
  info.skin = val("skin");
  info.gender = val("gender");
  info.traits = val("personality_traits");
  info.ideals = val("ideals");
  info.bonds = val("bonds");
  info.flaws = val("flaws");
  // The whole biography, with its paragraphs.
  const bio = plainText(String(entry.bio ?? entry.blobBio ?? ""));
  if (bio) info.backstory = bio;
  const xp = Number(val("xp"));
  if (Number.isFinite(xp) && xp > 0) b.ch.xp = xp;
  const hpMax = Number(flat.get("hp")?.max);
  // The sheet's spell DC and attack modifiers add up its items' bonuses and anything typed in by hand. What the items
  // do not explain was typed in (a table ruling, a homebrew effect) and becomes a custom bonus.
  const itemSum = (stat: string) =>
    [...(rows.get("inventory")?.values() ?? [])]
      .filter((f) => f.equipped !== "0")
      .flatMap((f) => itemBonuses(f.itemmodifiers ?? ""))
      .filter((x) => x.stat === stat)
      .reduce((t, x) => t + x.value, 0);
  for (const [attr, stat, label] of [
    ["spell_dc_mod", "spellcasting:dc", "Spell save DC"],
    ["spell_attack_mod", "spellcasting:attack", "Spell attack"],
  ] as const) {
    // A modifier the file does not store says nothing (it is not 0).
    if (val(attr) === "") continue;
    const typed = (Number(val(attr)) || 0) - itemSum(stat);
    if (typed) b.ch.customStats.push({ id: uid(), stat, value: typed, note: `${label} modifier typed into the Roll20 sheet` });
  }
  // AC modifier rows switched on in the Roll20 sheet (a table ruling, a homebrew effect) become custom bonuses.
  for (const f of rows.get("acmod")?.values() ?? []) {
    const v = Number(f.global_ac_val);
    if (f.global_ac_active_flag === "1" && Number.isFinite(v) && v !== 0)
      b.ch.customStats.push({ id: uid(), stat: "ac:misc", value: v, note: `${f.global_ac_name || "AC modifier"} (from the Roll20 sheet)` });
  }
  // The sheet's own results, to compare with Soul Forge's. Roll20 saves them as the sheet last worked them out.
  const n = (k: string) => {
    const v = Number(String(flat.get(k)?.current ?? "").replace(/^\+/, ""));
    return String(flat.get(k)?.current ?? "").trim() !== "" && Number.isFinite(v) ? v : undefined;
  };
  if (has2024Store)
    b.notes.push(
      "Roll20's 2024 sheet: spell slots and hit dice spent, temporary hit points, Heroic Inspiration, exhaustion, death saves, attunement, the backstory and the other personal details are not read from this file. Enter them on Play and in the character's details.",
    );
  const numbers: FileNumbers = {
    ac: n("ac"),
    hpMax: Number.isFinite(hpMax) && hpMax > 0 ? hpMax : undefined,
    proficiency: n("pb"),
    spellDc: n("spell_save_dc"),
    spellAttack: n("spell_attack_bonus"),
    passivePerception: n("passive_wisdom"),
    saves: Object.fromEntries(ABILITY_IDS.map((a) => [a, n(`${a}_save_bonus`)]).filter(([, v]) => v !== undefined)),
    skills: Object.fromEntries(SKILLS.map((k) => [k.replace(/_/g, " "), n(`${k}_bonus`)]).filter(([, v]) => v !== undefined)),
  };
  // A caster's DC and attack only mean something when the character casts.
  return b.finish(scores, { hpMax: Number.isFinite(hpMax) && hpMax > 0 ? hpMax : undefined, numbers });
}

// ---------------------------------------------------------------- FastCharacter

/** True for the text of a FastCharacter (fastcharacter.com) sheet. */
export function isFastCharacterText(text: string): boolean {
  return /fastcharacter\.com/i.test(text) && /Class & Level:/.test(text);
}

/**
 * FastCharacter's own spellings, to the books': "Duelling" is the Dueling style, "Cthonic" the Chthonic tiefling,
 * "Drudic" Druidic, "Thamaturge" the Thaumaturge order; its metamagic drops the "-ed" ("Heighten Spell" is
 * Heightened Spell).
 */
const FC_SPELLING: Record<string, string> = {
  duelling: "Dueling",
  cthonic: "Chthonic",
  drudic: "Druidic",
  thamaturge: "Thaumaturge",
  "heighten spell": "Heightened Spell",
  "quicken spell": "Quickened Spell",
  "extend spell": "Extended Spell",
  "twin spell": "Twinned Spell",
  "empower spell": "Empowered Spell",
};
const fcSpell = (s: string) =>
  s.replace(
    /\b(duelling|cthonic|drudic|thamaturge|(?:heighten|quicken|extend|twin|empower) spell)\b/gi,
    (w) => FC_SPELLING[w.toLowerCase()] ?? w,
  );

/**
 * A FastCharacter sheet (the text format of fastcharacter.com's 2024 generator, saved as text or HTML text). It
 * names the species, class, subclass, background, feats, trainings and spells, and states the numbers it worked
 * out, which become the answer key the import compares against.
 */
export function importFastCharacter(text: string, reg: ARegistry): ForeignImport {
  const b = new Importer(reg);
  b.edition = /PHB 2024/.test(text) ? "2024" : "2014";
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const field = (label: string) =>
    fcSpell(
      lines
        .find((l) => l.startsWith(`${label}:`))
        ?.slice(label.length + 1)
        .trim() ?? "",
    );
  b.ch.name = field("Name");
  b.ch.info.alignment = field("Alignment");
  const xp = Number(field("Experience").replace(/[^\d]/g, ""));
  if (xp > 0) b.ch.xp = xp;

  // Class & Level: "Druid 17 (Circle of the Sea)".
  const cl = /^(.+?)\s+(\d+)\s*(?:\((.+)\))?$/.exec(field("Class & Level"));
  const featureNames = new Set<string>();
  if (cl) {
    const cls = classByFeatures(reg, cl[1], featureNames, b.edition);
    if (cls) {
      b.ch.classes.push({ classId: cls.id, level: Math.min(20, Number(cl[2])) });
      b.matched.push(`${cls.name} (class)`);
    } else b.missing.push(`${cl[1]} (class)`);
    if (cl[3]) b.want(["Archetype"], cl[3], "subclass");
  }
  // Species: "Orc", "Wood Elf", "Tiefling (Abyssal)", "Goliath (Hill Giant Ancestry)", "Dragonborn (Red Dragon Ancestry)".
  let sp = field("Race/Ancestry/Heritage");
  const anc = /^(.+?)\s*\((.+?)\s+ancestry\)$/i.exec(sp);
  if (anc) sp = `${anc[1]} (${anc[2]})`;
  const lead = /^(\w+)\s+(elf|gnome|dwarf|halfling)$/i.exec(sp);
  if (lead) sp = `${lead[2]}; ${sp}`;
  if (sp && !b.setSpecies(sp)) b.missing.push(`${sp} (species)`);
  const bgName = field("Background");
  const bg = findByName(reg, ["Background"], bgName, b.edition);
  if (bg) {
    b.ch.background = bg.id;
    b.matched.push(`${bg.name} (background)`);
  } else if (bgName) {
    b.missing.push(`${bgName} (background)`);
    b.customBackground();
  }

  // Ability scores ("Strength 10") and the numbers FastCharacter worked out.
  const scores: Partial<Record<AbilityId, number>> = {};
  const saves: Partial<Record<AbilityId, number>> = {};
  const skills: Record<string, number> = {};
  const skillLevels: Record<string, number> = {};
  const saveProficient: AbilityId[] = [];
  for (const l of lines) {
    let m = /^(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) (\d+)$/.exec(l);
    if (m) scores[m[1].toLowerCase() as AbilityId] = Number(m[2]);
    // A note may follow the mark: "+9 ... Stealth Skill  * (Disadv.)" (heavy armor), "(adv. vs. poison)".
    m = /^([+-]\d+) \.\.\. (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throws( \*)?(?:\s*\(.*\))?$/.exec(l);
    if (m) {
      const a = m[2].toLowerCase() as AbilityId;
      saves[a] = Number(m[1]);
      if (m[3]) {
        saveProficient.push(a);
        b.hints.saves.add(a);
      }
    }
    m = /^([+-]\d+) \.\.\. (.+?) Skill\s*(\*{1,2})?(?:\s*\(.*\))?$/.exec(l);
    if (m) {
      const k = m[2].toLowerCase();
      skills[k] = Number(m[1]);
      skillLevels[k] = m[3]?.length === 2 ? 2 : m[3] ? 1 : 0;
      if (m[3]) b.hints.skills.add(k);
      if (m[3]?.length === 2) b.hints.expertise.add(k);
    }
  }
  const num = (re: RegExp) => {
    for (const l of lines) {
      const m = re.exec(l);
      if (m) return Number(m[1].replace(/,/g, ""));
    }
    return undefined;
  };

  // Feats: "Lucky Feat [PHB 2024, p. 201]: ..." and the fighting style, "Fighting Style: Duelling [PHB 2024, p. 209]".
  // The sheet repeats a feature's line where it is used (a fighting style under the feats and the class); each feat
  // counts once. A style without a page reference ("Fighting Style: Protection. Use reaction...") is one too.
  const featsSeen = new Set<string>();
  const feat = (types: string[], name: string) => {
    const k = normalize(name);
    if (featsSeen.has(k)) return;
    featsSeen.add(k);
    b.want(types, name, "feat");
  };
  for (const l of lines) {
    let m = /^(.+?) Feat \[/.exec(l);
    if (m) feat(["Feat"], fcSpell(m[1]));
    m = /^Fighting Style: ([A-Za-z' -]+?)\s*[.[:]/.exec(l);
    if (m) feat(["Feat", "Class Feature", "Archetype Feature"], fcSpell(m[1]));
    m = /^• Weapon Mastery \(([^)]+)\)$/.exec(l);
    if (m && !/\d+ weapons/.test(m[1]))
      for (const w of m[1].split(","))
        b.hints.masteries.add(
          w
            .trim()
            .toLowerCase()
            .replace(/[^a-z]/g, ""),
        );
    // Class and species features by name ("• Primal Order (Warden)"): they settle the choices that offer them.
    m = /^• ([^(:]+?)(?: \(([^)]*)\))?$/.exec(l);
    if (m) {
      b.addName(fcSpell(m[1]));
      if (m[2] && !/\d/.test(m[2])) b.addName(fcSpell(m[2]));
    }
    // "• Divine Order: Thaumaturge (...)" names the option taken; "• Hunter's Prey: Colossus Slayer (...) or Horde
    // Breaker (...)" only lists the options, so it settles nothing.
    m = /^• ([^(:]+?): ([^(]+?)(?: \(.*)?$/.exec(l);
    if (m && !/\bor\b/.test(l.replace(/\([^)]*\)/g, ""))) b.addName(fcSpell(`${m[1]}: ${m[2]}`));
  }
  // Trainings and languages, as the sheet lists them.
  const list = (label: string) =>
    fcSpell(
      lines
        .find((l) => l.startsWith(`• ${label}:`))
        ?.slice(label.length + 3)
        .trim() ?? "",
    )
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  for (const t of list("Tools"))
    b.hints.tools.add(
      t
        .replace(/^gaming set \((.+)\)$/i, "$1")
        .replace(/^musical instrument \((.+)\)$/i, "$1")
        .toLowerCase(),
    );
  for (const a of list("Armor"))
    b.hints.armor.add(
      a
        .toLowerCase()
        .replace(/ armor$/, "")
        .replace(/^shields$/, "shield"),
    );
  for (const w of list("Weapons")) b.hints.weapons.add(w.toLowerCase().split(" ")[0]);
  const languages = list("Languages");
  for (const l of languages) b.addLanguage(l);

  // Spells a feat gives, named only in its text: "Magic Initiate (Druid) [...]: Know the Produce Flame and Guidance
  // cantrips, and can cast Cure Wounds once betw. long rests."
  for (const l of lines) {
    const m = /\b[Kk]now (?:the )?(.+?) cantrips?\b(?:, and can cast\s+(.+?) once\b)?/.exec(l);
    if (!m) continue;
    const from = /^(.+?)\s*(?:\[|:)/.exec(l)?.[1].replace(/\s*\(.*$/, "");
    for (const name of [...m[1].split(/,\s*|\s+and\s+/), ...(m[2] ? m[2].split(/\s+and\s+/) : [])].map((x) => x.trim()).filter(Boolean))
      b.want(["Spell"], fcSpell(name), "spell", [], from, undefined, true);
  }

  // A cantrip a species trait gives, named in the trait ("• Elven Lineage (Prestidigitation cantrip; ...)", "• Celestial
  // Legacy (Charisma-based; Light cantrip)"): it claims the trait's own choice before "Cantrips Known" lists it again,
  // so a class choice does not take it too.
  for (const l of lines) {
    const m = /^•\s*([^(]+?)\s*\((?:[^;()]*;\s*)?([A-Z][A-Za-z' ]+?) cantrip\b/.exec(l);
    if (m) b.want(["Spell"], m[2].trim(), "spell", [], m[1].trim(), undefined, true);
  }

  // Spells: every one listed is known or prepared (FastCharacter lists the prepared spells).
  b.preparedKnown = true;
  for (const l of lines) {
    const m = /^(?:Cantrips Known|\d+(?:st|nd|rd|th) Level \(\d+ slots?\)): (.+)$/.exec(l);
    if (!m) continue;
    for (const raw of m[1].split(",")) {
      const name = raw.trim();
      if (!name || /^none$/i.test(name)) continue;
      b.want(["Spell"], name, "spell");
      b.prepared.add(normalize(name));
    }
  }

  // A cantrip the file shows only in its attacks ("Shocking Grasp Cantrip. Melee Spell Attack: ...") while "Cantrips
  // Known" says none (an Eldritch Knight's sheet): known all the same.
  for (const l of lines) {
    const m = /^([A-Z][^.:]{2,40}?) Cantrip\.\s/.exec(l);
    if (!m || b.hints.spells.has(normalize(m[1]))) continue;
    b.want(["Spell"], m[1].trim(), "spell");
    b.prepared.add(normalize(m[1]));
  }

  // Equipment: the armor worn is equipped; carried gear and magic items are carried, attuned when marked "(a)".
  const worn = /^Armor Class \d+ \.\.\. Armor worn: (.+)$/.exec(lines.find((l) => /^Armor Class \d+ \.\.\./.test(l)) ?? "")?.[1] ?? "";
  for (const w of worn
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x && !/^none\b/i.test(x)))
    b.addItem(
      w
        .replace(/^wooden /, "")
        .replace(/\bmagical\s+/i, "")
        .replace(/\bchainmail\b/i, "chain mail"),
      1,
      true,
      false,
    );
  const gear = /^Carried Gear[^:]*:\s*(.+)$/.exec(lines.find((l) => l.startsWith("Carried Gear")) ?? "")?.[1] ?? "";
  // Commas inside brackets belong to a pack's contents; the load note at the end is not an item.
  let depth = 0,
    cur = "";
  const items: string[] = [];
  for (const ch of gear.replace(/\(This load.*$/, "")) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      items.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) items.push(cur.trim().replace(/\.$/, ""));
  const wornNames = new Set(worn.split(",").map((x) => normalize(x.replace(/^wooden /, ""))));
  for (const it of items) {
    // A pack's contents in brackets go; a count in brackets stays for the item reader ("ammunition: arrows (20)").
    const clean = it
      .replace(/\s*\((?!\d+\)$)[^)]*\)\s*$/, "")
      .replace(/^(?:set of)\s+/i, "")
      .trim();
    const qty = 1;
    if (!clean || wornNames.has(normalize(clean))) continue;
    const pair = /^(.+?) and (\d+ .+)$/.exec(clean);
    if (pair) {
      b.addItem(pair[1], qty, false, false);
      b.addItem(pair[2], 1, false, false);
      continue;
    }
    b.addItem(clean, qty, false, false);
  }
  let inMagic = false;
  for (const l of lines) {
    if (/^Magic Items/.test(l)) {
      inMagic = true;
      continue;
    }
    if (inMagic && !l.startsWith("•")) inMagic = false;
    if (!inMagic) continue;
    const name = l.replace(/^•\s*/, "");
    const attuned = /\(a\)$/.test(name);
    b.addItem(
      name
        .replace(/\s*\(a\)$/, "")
        .replace(/\s*\([^)]*\)$/, "")
        .replace(/\bmagic\s+/i, ""),
      1,
      attuned,
      attuned,
    );
  }
  // Coins: "32,505 gold pieces (gp);".
  for (const [k, word] of [
    ["gp", "gold"],
    ["sp", "silver"],
    ["cp", "copper"],
    ["ep", "electrum"],
    ["pp", "platinum"],
  ] as const) {
    const v = num(new RegExp(`^([\\d,]+) ${word} pieces`));
    if (v) b.ch.coins[k] = v;
  }

  const numbers: FileNumbers = {
    ac: num(/^Armor Class (\d+) \.\.\./),
    hpMax: num(/^(\d+) hit points \.\.\./),
    proficiency: num(/^• Proficiency Bonus: \+(\d+)$/),
    spellDc: num(/^Spell Save DC (\d+)$/),
    spellAttack: num(/^Spell Attack Modifier \+(\d+)$/),
    passivePerception: num(/^(\d+) \.\.\. Passive Perception$/),
    initiative: num(/^([+-]\d+) \.\.\. Initiative Modifier$/),
    speed: num(/^(\d+) ft\. Speed \.\.\./),
    saves,
    skills,
    skillLevels,
    saveProficient,
    languages: languages.filter((l) => !/^any/i.test(l)),
    tools: list("Tools").map((t) => t.replace(/^gaming set \((.+)\)$/i, "$1").replace(/^musical instrument \((.+)\)$/i, "$1")),
    attacks: lines
      .map((l) => /^(.+?)\. (?:Melee|Ranged|Melee or Ranged) Weapon Attack: ([+-]\d+) to hit/.exec(l))
      .filter(Boolean)
      .map((m) => ({ name: m![1], bonus: Number(m![2]) })),
  };
  return b.finish(scores, { numbers });
}

export function importForeignCharacter(data: unknown, reg: ARegistry): ForeignImport {
  switch (detectCharacterFormat(data)) {
    case "foundry":
      return importFoundry(data as Json, reg);
    case "roll20":
      return importRoll20(data as Json, reg);
    default:
      throw new Error("Not a recognised Foundry or Roll20 character file.");
  }
}

export { cap };
