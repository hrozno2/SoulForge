import { deathSaveOf } from "./deathSave";
import { ownerTitle } from "./titles";
import { senseLines, senseRange } from "./senses";
import { canonicalName, effectsOfKind, tableEffects } from "../engine/effects";
import { conceptOf, conceptOfMarker } from "../engine/concepts";
import type { AElement } from "./types";
import { parseUsage } from "./counters";
import { ownsChannelDivinity } from "./textMechanics";
import { evalFormula } from "./stats";
import {
  FULL_CASTER_SLOTS,
  itemWeight,
  multiclassCasterLevel,
  needsAttunement,
  sharedSlotLevel,
  type ActiveElement,
  type Resolved,
  type SpellPick,
} from "./engine";
import { wornArmor } from "./hands";
import { ABILITY_IDS, SKILL_ABILITY, itemLabel, type AbilityId, type InvItem } from "./character";
import { characterRules, isModern as modern } from "./edition";
import { byEdition, editionOfElement } from "../engine/editionPolicy";

const lc = (s: string) => s.toLowerCase();
const signed = (n: number) => (n >= 0 ? `+${n}` : String(n));

export interface AbilityLine {
  id: AbilityId;
  score: number;
  mod: number;
  save: number;
  saveProficient: boolean;
}

export interface SkillLine {
  name: string;
  ability: AbilityId;
  bonus: number;
  passive: number;
  level: "none" | "proficient" | "expertise";
  /**
   * Why the check is rolled with disadvantage whatever else holds: the worn armor's Stealth column (PHB 2014 p.144,
   * PHB 2024 armor table), named here ("Plate Armor").
   */
  disadvantage?: string;
}

export interface SpellSlotRow {
  level: number;
  total: number;
  used: number;
  /** A Pact Magic slot: spent and returned apart from the spell slots of the same level (src/aurora/rest.ts). */
  pact?: boolean;
}

export interface CastingLine {
  name: string;
  /** The name to show, where it is not the line's own (a subrace's line is named "High"; it reads "High Elf"). */
  title?: string;
  ability: string;
  dc: number;
  attack: number;
  prepare: boolean;
  prepareMax: number;
  slots: SpellSlotRow[];
  /** Pact casters: every slot is cast at this level. */
  pactLevel?: number;
  cantripsKnown: SpellPick[];
  spells: SpellPick[];
  /** Always-prepared spells from features. */
  granted: SpellPick[];
  /** The highest spell level the class may learn or prepare, by its own table (not the shared multiclass slots). */
  maxSpellLevel: number;
}

export interface AttackLine {
  /** Inventory uid for weapons, custom attack uid otherwise. */
  id?: string;
  /** True when the line is worked out from an equipped weapon. */
  auto?: boolean;
  hiddenByEdit?: boolean;
  /** The weapon element, for weapons. */
  elId?: string;
  /** The weapon's +1, +2 or +3. */
  magic?: number;
  name: string;
  bonus: number;
  damage: string;
  damageType: string;
  properties: string;
  notes: string;
}

export interface FeatureLine {
  id: string;
  name: string;
  type: string;
  source: string;
  text: string;
  usage?: string;
  /** What `usage` is the limit of, where the feature's text states a second one (`more`). */
  usageLabel?: string;
  /** Its other limits, each counted apart (counters.ts): "Recover Vitality", "10/Long Rest". */
  more?: { label: string; usage: string }[];
  /** A pool two classes share (the 2014 Channel Divinity): the features whose uses it counts, this one first. */
  sharedKeys?: string[];
  /** The feature that keeps the count of a pool this one shares. */
  sharesUses?: { id: string; name: string };
  action?: string;
  /** Maximum uses if the element has a `:usage` style stat, else 0. */
  level: number;
  /** The feature whose uses this one spends, and how many (Turn Undead spends a Channel Divinity). */
  consumes?: { id: string; name: string; amount: number };
}

export interface SheetData {
  name: string;
  abilities: AbilityLine[];
  skills: SkillLine[];
  proficiency: number;
  level: number;
  hp: number;
  ac: { value: number; parts: string[] };
  speed: number;
  otherSpeeds: { kind: string; value: number }[];
  initiative: number;
  /** Dice rolled beside the d20 and the number for initiative ("1d10", the Sword of Kas); absent without any. */
  initiativeDice?: string;
  /** What is added to a death saving throw, and by what (src/aurora/deathSave.ts); absent when nothing is. */
  deathSave?: { bonus: number; parts: { from: string; value: number }[] };
  passivePerception: number;
  hitDice: { die: number; count: number; classId: string; name: string }[];
  casting: CastingLine[];
  proficiencies: { armor: string[]; weapons: string[]; tools: string[]; languages: string[]; other: string[] };
  /** Damage resistances, immunities and vulnerabilities from any source (species, feats, features, items). */
  defenses: { resistances: string[]; immunities: string[]; vulnerabilities: string[]; conditions: string[] };
  features: FeatureLine[];
  attacks: AttackLine[];
  /** Every attack including ones the player hid, for the editing list. */
  attacksAll: AttackLine[];
  /** The same, counting weapons that are carried but not equipped. Used by sheets when nothing is equipped. */
  attacksCarried: AttackLine[];
  weight: { carried: number; capacity: number };
  attunement: { current: number; max: number };
  size?: string;
  vision: string[];
  /** Chosen text lists such as personality traits and ideals. */
  lists: { name: string; texts: string[] }[];
}

/**
 * The kinds of feature on a sheet, in the groups every view prints them in: the Sheet tab, the print data for every
 * sheet and the feature cards all read this one list (docs/ENGINE-LEGAL-PLAN.md, W4). Each kept its own list before,
 * and 5e.tools' Optional Features (Eldritch Invocations, Metamagic, Maneuvers, Fighting Styles) and Class Feature
 * Options were on none of them: a third of random characters printed without them (found 2026-11-13).
 */
export const FEATURE_GROUPS: { name: string; types: string[] }[] = [
  { name: "Species traits", types: ["Racial Trait"] },
  { name: "Class features", types: ["Class Feature", "Class Feature Option", "Optional Feature"] },
  { name: "Subclass features", types: ["Archetype Feature"] },
  { name: "Feats", types: ["Feat", "Feat Feature"] },
  { name: "Background", types: ["Background Feature"] },
];
export const featureTypesOf = (...groups: string[]): string[] =>
  FEATURE_GROUPS.filter((g) => groups.includes(g.name)).flatMap((g) => g.types);
const SHEET_TYPES = FEATURE_GROUPS.flatMap((g) => g.types);

/** Replace {{stat}} placeholders in sheet text with computed values. */
export function fillTemplate(text: string, r: Resolved): string {
  const MARK = "\u0000";
  const filled = text.replace(/\{\{([^}]+)\}\}/g, (_m, raw: string) => {
    const name = raw.trim().toLowerCase();
    const inline = r.stats.text(name);
    if (inline !== undefined) return inline;
    const v = r.stats.get(name);
    return MARK + (name.endsWith(":modifier") || name.endsWith("modifier") ? signed(v) : String(v));
  });
  // "1d8+{{wisdom:modifier}}" gives one sign, not "1d8++4" or "1d8+-1".
  return filled
    .replace(/\+\u0000([+-])/g, "$1")
    .replace(/-\u0000\+/g, "-")
    .replace(/-\u0000-/g, "+")
    .replace(/\u0000/g, "");
}

export const stripHtml = (s: string): string =>
  s
    // A table's cells keep a mark between them: two columns read "3: Aid, Bless", more read "a | b | c". With none,
    // a printed sheet ran them together ("Cleric LevelPrepared Spells 3Aid", 2026-12-04).
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_, row: string) => {
      const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => c[1].trim());
      return `${cells.join(cells.length === 2 ? ": " : " | ")}\n`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h\d|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** The name of a feature's main limit and its second one, where its text states two (secondLimits.ts). */
function moreUses(a: ActiveElement, r: Resolved): Pick<FeatureLine, "usageLabel" | "more"> {
  const { usageLabel, more } = a.el.sheet ?? {};
  return more?.length ? { usageLabel, more: more.map((m) => ({ ...m, usage: fillTemplate(m.usage, r) })) } : {};
}

function sheetText(a: ActiveElement, r: Resolved): { text: string; usage?: string; action?: string } {
  const sh = a.el.sheet;
  // No sheet text of its own: the description, but still the sheet's uses and action (Aurora's 2014 Channel Divinity
  // has only "{{channel divinity:count}}/Short Rest").
  if (!sh || !sh.descriptions.length)
    return {
      text: withSenses(a, r, stripHtml(a.el.description)),
      usage: sh?.usage ? fillTemplate(sh.usage, r) : undefined,
      action: sh?.action,
    };
  // The description whose level is the highest not above the owner's level, plus level-less ones.
  const plain = sh.descriptions.filter((d) => d.level === undefined);
  const leveled = sh.descriptions.filter((d) => d.level !== undefined && d.level <= a.ownerLevel).sort((x, y) => x.level! - y.level!);
  const best = leveled.length ? leveled[leveled.length - 1] : plain[0];
  const usage = best?.usage ?? sh.usage;
  const action = best?.action ?? sh.action;
  const body = [...(leveled.length ? [] : plain), ...(leveled.length ? [best] : [])].filter(Boolean);
  let text = body.map((d) => stripHtml(fillTemplate(d!.text, r))).join("\n");
  // A sheet text that ends "...the following benefits:" leaves its list in the description. The items that are not
  // features of their own (Dread Ambusher's Initiative Bonus) are added, so nothing it does goes missing.
  if (/:\s*$/.test(text)) {
    const names = new Set(r.active.map((x) => (x.el.sheet?.alt ?? x.el.name).toLowerCase().replace(/^level \d+: /, "")));
    const items = [...a.el.description.matchAll(/<p[^>]*>\s*<b>\s*<i>([^<]+?)\.?<\/i>\s*<\/b>([\s\S]*?)<\/p>/g)]
      .filter((m) => !names.has(m[1].trim().toLowerCase()))
      .map((m) => `${m[1].trim()}. ${stripHtml(m[2]).trim()}`);
    if (items.length) text = `${text}\n${items.join("\n")}`;
  }
  return { text: withSenses(a, r, text), usage: usage ? fillTemplate(usage, r) : undefined, action };
}

/**
 * The one casting ability a feature's text names for its spells. The ways the books write it: "your spellcasting
 * ability for it is Charisma", "your spellcasting ability for the spell is Intelligence" (Tasha's Telekinetic Master),
 * "Charisma is your spellcasting ability for it" (the 2024 Player's Handbook), "using Wisdom as your spellcasting
 * ability for them" (Volo's Firbolg), and a save DC spelled out for the spell: "The saving throw DC for the spell
 * equals 8 + your Wisdom modifier + your proficiency bonus" (the Open Hand's Tranquility).
 * One ability named, not a choice among them: "Intelligence, Wisdom, or Charisma is your spellcasting ability
 * (choose when you select this feat)" names none, and the choice made is the ability element under the giver. With
 * no choice recorded the text is no answer (it read as the first or the last of the three).
 */
export function castingAbilityInText(t: string): string | undefined {
  const m =
    /spellcasting ability for (?:th(?:is|ese)[^.]*?|it|the spells?|them)\s+is\s+(intelligence|wisdom|charisma)(?!\s*,|\s+or\b)/i.exec(t) ??
    /(?<!,\s|\bor\s)(intelligence|wisdom|charisma) is your spellcasting ability/i.exec(t) ??
    /\busing (intelligence|wisdom|charisma) as your spellcasting ability/i.exec(t) ??
    /saving throw DC for (?:the|this|these|those) spells? (?:equals|is) 8 \+ your (intelligence|wisdom|charisma) modifier/i.exec(t);
  return m ? m[1].toLowerCase() : undefined;
}

/** Whether a feature's text already states its darkvision (withSenses adds the line where it does not). */
export const saysDarkvision = (text: string) => /(you have|you gain|grants?) darkvision|darkvision (of |out to )?\d+/i.test(text);

/** A feature that grants darkvision says so, with its range (Umbral Sight's text is only about being unseen). */
function withSenses(a: ActiveElement, r: Resolved, text: string): string {
  const range = a.el.rules.find((x) => x.kind === "stat" && (x as { name?: string }).name === "darkvision:range");
  const grantsVision = a.el.rules.some((x) => x.kind === "grant" && x.type === "Vision");
  if (!range || !grantsVision || saysDarkvision(text)) return text;
  const ft = r.stats.get("darkvision:range");
  return ft > 0 ? `You have Darkvision ${ft} ft.${text ? ` ${text}` : ""}` : text;
}

/**
 * The character's trainings by kind, one entry per concept whichever provider gives it (Aurora's "Light Armor" and
 * 5e.tools' "Armor Proficiency (Light Armor)" are one), named as the primary provider names it. Skills and saves
 * have their own lines on the sheet. A tool the character has expertise in is marked so.
 */
function proficiencyGroups(r: Resolved) {
  const out = { armor: [] as string[], weapons: [] as string[], tools: [] as string[], languages: [] as string[], other: [] as string[] };
  const byId = new Map(r.active.map((a) => [a.el.id, a.el]));
  const named = new Map<string, { name: string; aurora: boolean; kind: keyof typeof out }>();
  const toolExpertise = new Set<string>();
  for (const a of r.active) {
    const { el } = a;
    if (el.type !== "Language" && el.type !== "Proficiency") continue;
    const k = conceptOf(el);
    if (k?.startsWith("tool-expertise:")) {
      toolExpertise.add(k.slice(15));
      continue;
    }
    // Individual weapon/armor proficiencies granted by a category (for example "Martial weapons") are implied by it.
    if (el.type === "Proficiency" && byId.get(a.from)?.type === "Proficiency") continue;
    if (k && /^(skill|expertise|save|size|sense):/.test(k)) continue;
    if (!k && (/_SKILL_|_SAVINGTHROW_|_SAVE_/.test(el.id) || /^ID_INTERNAL_PROFICIENCY/.test(el.id))) continue;
    // By concept; content outside the vocabulary by its id, as before.
    const kind: keyof typeof out =
      k?.startsWith("language:") || el.type === "Language"
        ? "languages"
        : k?.startsWith("armor:") || (!k && /_ARMOR_/.test(el.id))
          ? "armor"
          : k?.startsWith("weapon:") || (!k && /_WEAPON_/.test(el.id))
            ? "weapons"
            : k?.startsWith("tool:") || (!k && /_TOOL|_INSTRUMENT|_GAMING|_ARTISAN|_KIT|_SUPPLIES/.test(el.id))
              ? "tools"
              : "other";
    const key = k ?? `${kind}:${el.name.toLowerCase()}`;
    const had = named.get(key);
    const aurora = el.origin !== "5etools";
    if (!had || (aurora && !had.aurora)) named.set(key, { name: el.name, aurora, kind });
  }
  // Aurora gives tool expertise as a stat ("thieves' tools:proficiency" doubled).
  for (const n of r.stats.names()) {
    const m = /^(.+(?:tools?|supplies|utensils|kit)):proficiency$/.exec(n);
    if (m) toolExpertise.add(m[1].replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-"));
  }
  for (const [key, v] of named) {
    const expert = v.kind === "tools" && toolExpertise.has(key.replace(/^tool:/, ""));
    out[v.kind].push(expert ? `${v.name} (expertise)` : v.name);
  }
  for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] = [...new Set(out[k])].sort();
  return out;
}

const hintTokens = (hint: string | undefined) =>
  (hint ?? "")
    .split(/[,|()]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t && !/^\d+$/.test(t));

/** Which spellcasting entry a pick belongs to: the one it names, or the one whose list matches its filter. */
function castingOf(r: Resolved, p: SpellPick): string | undefined {
  if (p.casting && r.spellcasting.has(lc(p.casting))) return lc(p.casting);
  const tokens = hintTokens(p.hint);
  for (const e of r.spellcasting.values()) if (e.lists.some((l) => tokens.includes(lc(l)))) return lc(e.name);
  // A spell a feature grants without naming the spellcasting: a class whose list has it (a domain spell), or none.
  if (p.granted && !(p.casting && r.spellcasting.has(lc(p.casting)))) {
    const supports = (r.reg.get(p.id)?.supports ?? []).map(lc);
    for (const e of r.spellcasting.values()) if (e.lists.some((l) => supports.includes(lc(l)))) return lc(e.name);
  }
  return undefined;
}

function buildCasting(r: Resolved): CastingLine[] {
  const ch = r.character;
  // A class's own spellcasting first, then a species', feat's or item's: the first line is "the" caster for the header
  // and for a feature's save DC, and a Tiefling Sorcerer's first line was the Tiefling's (found on Play, 2026-11-11).
  const entries = [...r.spellcasting.values()].sort(
    (x, y) =>
      Number(y.fromClass !== false && r.reg.get(y.owner)?.type === "Class") -
      Number(x.fromClass !== false && r.reg.get(x.owner)?.type === "Class"),
  );
  const nonPact = entries.filter((e) => !(r.stats.get(`${lc(e.name)}:spellcasting:slots:count`) > 0));
  const mcLevel = multiclassCasterLevel(r, r.reg);
  // The multiclass table's slots are the classes' (PHB, Multiclassing: "Spell Slots"). A feat's or a species' line is
  // not on it: it kept the shared row, so the 2014 Magic Initiate's and Drow Magic's once-a-day spells were offered
  // every slot of a Wizard/Cleric (audit 2026-12, finding 43; lineSlots.ts gives a line the character's slots where
  // its giver says so).
  const ofClasses = (e: (typeof entries)[number]) => e.fromClass !== false;
  const useShared = nonPact.filter(ofClasses).length > 1 && mcLevel > 0;
  const sharedRow = useShared ? (FULL_CASTER_SLOTS[Math.min(20, mcLevel)] ?? []) : [];

  // Spells from a feat or a species trait whose source says which ability casts them ("Magic Initiate (Wizard)"
  // with Wisdom) get a line of their own; others join the first class's line, or one of their own when there is none.
  const ABIL = ["intelligence", "wisdom", "charisma", "strength", "dexterity", "constitution"];
  const abilityOf = (fromId: string): string | undefined => {
    const child = r.active.find((a) => a.from === fromId && ABIL.includes(lc(a.el.name)));
    if (child) return lc(child.el.name);
    const texts = [r.reg.get(fromId), ...r.active.filter((a) => a.from === fromId).map((a) => a.el)].map(
      (x) => `${x?.description ?? ""} ${x?.sheet?.descriptions.map((d) => d.text).join(" ") ?? ""}`,
    );
    for (const t of texts) {
      const m = castingAbilityInText(t);
      if (m) return m;
    }
    return undefined;
  };
  // Whose a granted spell is: the class's own things lead up to the class; a species trait, a feat or a background on
  // the way means the spell is theirs. `owned` without an entry: a class that does not cast (a Monk's, a Fighter's
  // or a Barbarian's subclass spell).
  const OF_A_CLASS = /^(Class|Archetype|Class Feature|Archetype Feature|Class Feature Option|Optional Feature)$/;
  const ofClass = (fromId: string | undefined): { owned: boolean; classId?: string; entry?: (typeof entries)[number] } => {
    let id = fromId;
    for (let step = 0; id && step < 8; step++) {
      const el = r.reg.get(id);
      if (!el || !OF_A_CLASS.test(el.type)) return { owned: false };
      // The class's own spellcasting: a feat taken at one of its levels is filed under the class too.
      const entry = entries.find((e) => e.owner === id && e.fromClass !== false);
      if (entry) return { owned: true, classId: id, entry };
      if (el.type === "Class") return { owned: true, classId: id };
      id = r.active.find((x) => x.el.id === id)?.from;
    }
    return { owned: false };
  };
  // A spell given under a spellcasting the character has ("Cleric" for a domain spell) is that one's. Named after
  // something that does not cast (a Psi Warrior's Telekinesis is filed under "Fighter"), it is its giver's.
  const named = (p: SpellPick) => !!p.casting && r.spellcasting.has(lc(p.casting));
  /**
   * The casting entry a pick belongs to.
   * A spell a class's own feature gives without naming a spellcasting (the Artificer's Tinker's Magic: "You know the
   * Mending cantrip"; a Warlock's invocation: "cast bestow curse once using a warlock spell slot") is that class's
   * spell: it goes on the class's line, unless the feature casts it with another ability. The giver's class is asked
   * first: asked after the lists, a Wizard/Warlock's invocation spells sat on the Wizard's line with Intelligence,
   * because the Wizard's list has them and the Wizard came first (audit 2026-12, finding 40). A class that does not
   * cast has no line to give: the spell gets its giver's own.
   * Other picks go by castingOf, except that a spell from outside the class is not taken onto a class's line by being
   * on its list when its giver names another ability: a Tiefling's Chill Touch cast with Intelligence is not a
   * Warlock's Charisma cantrip (it showed there with the Warlock's DC until 2026-11-24).
   */
  const lineOf = (p: SpellPick): string | undefined => {
    if (!named(p) && p.from) {
      const c = ofClass(p.from);
      // A spell chosen under the class's own feature too (Pact of the Tome's cantrips "count as warlock spells").
      if (c.owned && (p.granted || c.entry)) {
        if (!c.entry) return undefined;
        const own = abilityOf(p.from);
        return !own || own === lc(c.entry.ability ?? "") ? lc(c.entry.name) : undefined;
      }
    }
    const line = castingOf(r, p);
    if (!line || !p.granted || named(p) || !p.from) return line;
    const own = abilityOf(p.from);
    const entry = entries.find((e) => lc(e.name) === line);
    return own && entry && own !== lc(entry.ability ?? "") ? undefined : line;
  };
  // Granted spells that no class line takes (Light Bearer's Light on a Paladin) always get a line of their own.
  const up = (id: string | undefined) => (id ? r.active.find((x) => x.el.id === id)?.from : undefined);
  const under = (id: string | undefined, ancestor: string) => {
    for (let step = 0, cur = up(id); cur && step < 8; step++, cur = up(cur)) if (cur === ancestor) return true;
    return false;
  };
  const lineless = r.spellPicks.filter((p) => !lineOf(p) && (!entries.length || (p.from && abilityOf(p.from)) || (p.granted && !named(p))));
  // A subclass and its own feature both give the spell (5e.tools lists the Psi Warrior's Telekinesis on the subclass,
  // and Telekinetic Master's text gives it): once, under the feature that says how it is cast.
  const orphans = lineless.filter((p) => !lineless.some((q) => q !== p && q.id === p.id && p.from && under(q.from, p.from)));
  const orphanPicks = new Set(lineless);
  const orphanIds = new Set(orphans.map((p) => p.id));
  const bySource = new Map<string, SpellPick[]>();
  for (const p of orphans) {
    const k = p.from ?? "";
    (bySource.get(k) ?? bySource.set(k, []).get(k)!).push(p);
  }
  /**
   * The ability of a class that does not cast, for a spell its feature gives without naming one: the one its own save
   * DC uses ("Ki save DC = 8 + your proficiency bonus + your Wisdom modifier", 2024 "The save DC equals 8 plus your
   * Wisdom modifier and Proficiency Bonus": the Sun Soul's Burning Hands is a ki
   * feature; the Psi Warrior's powers use Intelligence). A reading, where the book is silent; the highest of
   * Intelligence, Wisdom and Charisma was used, so a Monk with more Charisma cast with it (finding 32).
   */
  const classDcAbility = (fromId: string): string | undefined => {
    const { owned, classId } = ofClass(fromId);
    if (!owned || !classId) return undefined;
    const found = new Set<string>();
    for (const a of r.active) {
      if (!OF_A_CLASS.test(a.el.type)) continue;
      if (a.el.id !== classId && !(r.via.get(a.el.id) ?? []).some((chain) => chain.includes(classId))) continue;
      const text = stripHtml(`${a.el.description ?? ""} ${a.el.sheet?.descriptions.map((d) => d.text).join(" ") ?? ""}`);
      for (const m of text.matchAll(
        /8 (?:\+|plus) your (?:proficiency bonus (?:\+|plus|and) your (intelligence|wisdom|charisma) modifier|(intelligence|wisdom|charisma) modifier (?:\+|plus|and) (?:your )?proficiency bonus)/gi,
      ))
        found.add((m[1] ?? m[2]).toLowerCase());
    }
    return found.size === 1 ? [...found][0] : undefined;
  };
  const prof = r.stats.get("proficiency");
  const extraLines: CastingLine[] = [...bySource.entries()].map(([fromId, picks]) => {
    const src = r.reg.get(fromId);
    const ability =
      abilityOf(fromId) ??
      classDcAbility(fromId) ??
      ["intelligence", "wisdom", "charisma"].sort((a, b) => r.stats.get(b) - r.stats.get(a))[0];
    const mod = r.stats.get(`${ability}:modifier`);
    const lvl = (id: string) => parseInt(r.reg.get(id)?.setters.level?.value ?? "0", 10) || 0;
    const uniq = picks.filter((p, i) => picks.findIndex((q) => q.id === p.id) === i).map((p) => ({ ...p, prepared: true }));
    const childAlt = r.active.find((a) => a.from === fromId && a.el.sheet?.alt)?.el.sheet?.alt;
    const name =
      childAlt ||
      src?.sheet?.alt ||
      (src && /feat feature|racial trait/i.test(src.type) && r.reg.get(r.active.find((a) => a.el.id === fromId)?.from ?? "")?.name) ||
      src?.name ||
      "Other spells";
    return {
      name,
      ability,
      // An item's bonus to all its bearer's spells is for these too; one to a class's spells is not.
      dc: 8 + prof + mod + r.stats.spellBonus("dc", ability),
      attack: prof + mod + r.stats.spellBonus("attack", ability),
      prepare: false,
      prepareMax: 0,
      slots: [],
      cantripsKnown: uniq.filter((p) => lvl(p.id) === 0),
      spells: uniq.filter((p) => lvl(p.id) > 0 && !p.granted),
      granted: uniq.filter((p) => p.granted),
      maxSpellLevel: Math.max(0, ...uniq.map((p) => lvl(p.id))),
    };
  });

  const ordinaryAt = (n: number) =>
    nonPact.some((e) => (useShared && ofClasses(e) ? (sharedRow[n - 1] ?? 0) : r.stats.get(`${lc(e.name)}:spellcasting:slots:${n}`)) > 0);
  return [
    ...entries.map((e) => {
      const key = lc(e.name);
      const slots: SpellSlotRow[] = [];
      const isPact = r.stats.get(`${key}:spellcasting:slots:count`) > 0;
      for (let n = 1; n <= 9; n++) {
        const total = useShared && !isPact && ofClasses(e) ? (sharedRow[n - 1] ?? 0) : r.stats.get(`${key}:spellcasting:slots:${n}`);
        if (total <= 0) continue;
        // Pact Magic's slots are counted apart (rest.ts). A save from before that has them under their spell level:
        // read from there only when no other caster's slots of that level share the count.
        if (isPact)
          slots.push({
            level: n,
            total,
            used: Math.min(total, ch.play.pactUsed ?? (ordinaryAt(n) ? 0 : (ch.play.slotsUsed[String(n)] ?? 0))),
            pact: true,
          });
        else slots.push({ level: n, total, used: ch.play.slotsUsed[String(n)] ?? 0 });
      }
      // Spells with no named entry (racial or feat spells) go to the first entry that can cast from their list.
      // By the pick itself, not the spell: the same spell can come from a class feature and from a species trait.
      const picks = r.spellPicks.filter(
        (p) => !orphanPicks.has(p) && (lineOf(p) ?? (orphanIds.has(p.id) ? undefined : lc(entries[0].name))) === key,
      );
      const prepared = new Set(ch.prepared[e.name] ?? []);
      const spells: SpellPick[] = [];
      const cantrips: SpellPick[] = [];
      const granted: SpellPick[] = [];
      const seen = new Set<string>();
      // A spell picked among the spellbook's (Signature Spells, Spell Mastery) is the spellbook's own spell, on one
      // row: it takes what that choice gives it (always prepared and outside the count, casts without a slot).
      const fromBook = new Map(picks.filter((p) => p.inSpellbook).map((p) => [p.id, p]));
      for (const first of picks) {
        if (seen.has(first.id)) continue;
        seen.add(first.id);
        const more = fromBook.get(first.id);
        const p: SpellPick =
          more && more !== first
            ? {
                ...first,
                granted: first.granted || more.granted,
                ...(more.granted && !first.granted ? { from: more.from } : {}),
                ...(first.uses || !more.uses ? {} : { uses: more.uses }),
              }
            : first;
        const el = r.reg.get(p.id);
        const lvl = parseInt(el?.setters.level?.value ?? "0", 10) || 0;
        const entry = { ...p, prepared: p.granted || prepared.has(p.id) };
        if (p.granted) granted.push(entry);
        if (lvl === 0) cantrips.push(entry);
        else if (!p.granted) spells.push(entry);
      }
      // A class that prepares from its whole list (a Cleric, every 2024 class) has no picks for its spells: the ones
      // prepared in Magic are the line's spells.
      for (const id of prepared) {
        if (seen.has(id) || granted.some((g) => g.id === id)) continue;
        const lvl = parseInt(r.reg.get(id)?.setters.level?.value ?? "0", 10) || 0;
        if (!r.reg.get(id) || lvl === 0) continue;
        seen.add(id);
        spells.push({ id, casting: e.name, granted: false, prepared: true, onlyPrepared: true });
      }
      const maxLevel = slots.length ? slots[slots.length - 1].level : 0;
      // What the class itself may learn and prepare: its own table, as if single-classed (PHB, Multiclassing), not the
      // shared multiclass slots it casts with.
      let ownLevel = 0;
      for (let n = 1; n <= 9; n++) if (r.stats.get(`${key}:spellcasting:slots:${n}`) > 0) ownLevel = n;
      if (isPact) ownLevel = Math.max(ownLevel, r.stats.get(`${key}:spellcasting:slot`));
      const title = ownerTitle(e.name, r.active.find((a) => a.el.spellcasting?.name === e.name)?.el);
      return {
        name: e.name,
        ...(title !== e.name ? { title } : {}),
        ability: e.ability,
        dc: r.stats.get(`${key}:spellcasting:dc`),
        attack: r.stats.get(`${key}:spellcasting:attack`),
        prepare: e.prepare,
        // "Ability modifier + level (minimum of one spell)": a low score never leaves a caster who prepares with none
        // (C7.18; the content's formula has no floor).
        // Nothing to prepare before the first spell slot: the 2014 Paladin gains Spellcasting at 2nd level, and its "at
        // least one" floor gave a level-1 Paladin a prepared spell (found moving characters, 2026-11-16).
        prepareMax: e.prepare
          ? ownLevel > 0 || slots.length
            ? Math.max(1, r.stats.get(`${key}:spellcasting:prepare`))
            : 0
          : r.stats.get(`${key}:spellcasting:prepare`),
        slots,
        pactLevel: isPact ? r.stats.get(`${key}:spellcasting:slot`) || maxLevel : undefined,
        cantripsKnown: cantrips,
        spells,
        granted,
        maxSpellLevel: ownLevel || maxLevel,
      };
    }),
    ...extraLines,
  ];
}

/** Armor training with shields, as the sheet lists it and the rules check reads it. */
const shieldTrained = (r: Resolved): boolean => /shield/i.test(proficiencyGroups(r).armor.join(" "));
/** What an armor or shield adds to armor class by an enchantment of its own ("+1 Plate"'s 1, a +2 set on the item). */
const ownArmorBonus = (r: Resolved, el: AElement, it: InvItem): number =>
  (it.magic ?? 0) +
  r.stats
    .parts("ac:misc")
    .filter((p) => p.fromId === el.id)
    .reduce((t, p) => t + p.value, 0);
/**
 * The character gets nothing from its shield: "You gain the Armor Class benefit of a Shield only if you have training
 * with it" (the 2024 rules, Equipment). In the 2014 rules an untrained shield still gives its 2 (PHB p.144 puts
 * disadvantage and no spellcasting on it instead).
 */
export function idleShield(r: Resolved, shield: AElement | undefined): boolean {
  // One whose own text trains its bearer is never idle.
  if (!shield || shield.setters.trained) return false;
  const first = r.reg.get(r.character.classes[0]?.classId ?? "");
  return !!first && characterRules(first) === "2024" && !shieldTrained(r);
}

function buildAc(r: Resolved): { value: number; parts: string[] } {
  const s = r.stats;
  const dex = s.get("dexterity:modifier");
  const parts: string[] = [];
  const worn = wornArmor(r.character, r.reg);
  const armor = worn.body ? r.reg.get(worn.body.id) : undefined;
  const shield = worn.shield ? r.reg.get(worn.shield.id) : undefined;
  // What stands in the armor class and does not count: the bonus of an armor natural armor is used instead of, a shield
  // without training.
  let lost = 0;
  let value: number;
  const armorBase = s.get("ac:armored:armor");
  if (armor && armorBase > 0) {
    const kind = lc(armor.setters.armor?.value ?? "");
    // Medium armor counts Dexterity up to +2, or more where content raises the cap (Medium Armor Master: +3).
    const mediumCap = Math.max(2, s.get("ac:armored:dexterity:cap"));
    // An armor that sets its own Dexterity cap (5e.tools dexterityMax) uses it.
    const own = armor.setters["dexterity max"]?.value;
    const cap =
      own !== undefined ? Math.min(Number(own) || 0, dex) : kind === "heavy" ? 0 : kind === "medium" ? Math.min(mediumCap, dex) : dex;
    value = armorBase + cap + s.get("ac:armored:enhancement") + s.get("ac:armored:misc");
    // "You can use your natural armor to determine your AC if the armor you wear would leave you with a lower AC"
    // (Lizardfolk, Locathah, Loxodon), or armor that gives no benefit at all (the 2017 Tortle's shell).
    const natural = s.get("ac:calculation:armored");
    const enchanted = ownArmorBonus(r, armor, worn.body!);
    if (natural > 0 && (natural > value + enchanted || s.get("ac:armored:no benefit") > 0)) {
      value = natural;
      lost += enchanted;
      const giver = s.parts("ac:calculation:armored").sort((x, y) => y.value - x.value)[0]?.from;
      parts.push(`${giver || "Natural armor"} ${natural} (in ${armor.name})`);
    } else {
      parts.push(`${armor.name} ${armorBase}`);
      if (cap) parts.push(`Dex ${signed(cap)}`);
    }
  } else {
    const alt = s.get("ac:calculation");
    const base = Math.max(10 + dex, alt);
    value = base;
    // Named after what gives it (Draconic Resilience, Unarmored Defense), not "Alternate calculation".
    const giver = s.parts("ac:calculation").sort((x, y) => y.value - x.value)[0]?.from;
    parts.push(alt > 10 + dex ? `${giver || "Alternate calculation"} ${alt}` : `10 ${signed(dex)} Dex`);
  }
  // +1, +2 and +3 armor and shields from the inventory.
  let enchant = 0;
  for (const it of r.character.inventory) {
    const el = it.equipped && it.magic && it.id && !worn.spare.has(it.uid) ? r.reg.get(it.id) : undefined;
    if (el?.type === "Armor") enchant += it.magic ?? 0;
  }
  const idle = idleShield(r, shield);
  if (idle && shield) lost += ownArmorBonus(r, shield, worn.shield!);
  const shieldAc = idle ? 0 : s.get("ac:shield");
  // `lost` comes off the bonus set on the item first, then off the one its content states: only the lines differ.
  const misc = s.get("ac:misc") + s.get("ac") - Math.max(0, lost - enchant);
  enchant -= Math.min(lost, enchant);
  value += shieldAc + misc + enchant;
  if (shieldAc) parts.push(`Shield ${signed(shieldAc)}`);
  if (idle) parts.push("Shield 0 (no training)");
  if (enchant) parts.push(`Magic armor ${signed(enchant)}`);
  if (misc) parts.push(`Other ${signed(misc)}`);
  return { value, parts };
}

/** The weapons a feature gives the Finesse property, by kind (Revenant Blade: "A double-bladed scimitar has the finesse property when you wield it"). */
export function finesseGiven(r: Resolved): string[] {
  return r.active.flatMap((a) => {
    const m = /\bAn? ([a-z' -]+?) has the finesse property when you wield it/i.exec(a.el.description.replace(/<[^>]+>/g, ""));
    return m ? [m[1].toLowerCase()] : [];
  });
}

/**
 * Features that let a weapon attack use another ability, read from their rules text: "you can use your Charisma
 * modifier, instead of Strength or Dexterity, for the attack and damage rolls" (Hex Warrior, Pact of the Blade), "When
 * you attack with a magic weapon, you can use your Intelligence modifier..." (Battle Ready). The conditions the same
 * sentence or paragraph sets are kept: a magic weapon, a weapon without the two-handed property.
 */
export function weaponAbilityOptions(r: Resolved): WeaponAbilityOption[] {
  return r.active.flatMap((a) => weaponAbilityOf(a.el));
}
export type WeaponAbilityOption = { ability: AbilityId; magicOnly: boolean; notTwoHanded: boolean; meleeOrMagic: boolean; from: string };
/**
 * A book's list of the options a feature offers ("Eldritch Invocation Options", "Metamagic Options"). It is no feature
 * the character has: the options they took are features of their own. One with rules (the Arcane Shot Options' save DC)
 * says more than the list.
 */
export const isOptionList = (el: AElement): boolean => /\boptions$/i.test(el.name) && /Feature$/.test(el.type) && !el.rules.length;
/** What one element's text says of it (weaponAbilityOptions). */
export function weaponAbilityOf(el: AElement): WeaponAbilityOption[] {
  // A list of options is not a feature the character has ("Eldritch Invocation Options" holds every invocation's
  // text, Pact of the Blade's among them): its options are read when taken.
  if (/\boptions$/i.test(el.name) || /options appear in alphabetical order/i.test(el.description)) return [];
  const para = el.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const m =
    /use your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) modifier,? instead of (?:your )?Strength or Dexterity(?: modifiers?)?,? for (?:the )?attack and damage rolls/i.exec(
      para,
    ) ??
    /use your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) modifier for (?:the |its |the weapon's )?attack and damage rolls,? instead of (?:using )?(?:your )?Strength or Dexterity/i.exec(
      para,
    );
  if (!m) return [];
  // The conditions are the granting sentence's ("When you attack with a magic weapon, you can use..."), or the
  // sentence before for a weapon chosen there (Hex Warrior's "lacks the two-handed property").
  const start = para.lastIndexOf(". ", m.index);
  const prev = para.lastIndexOf(". ", Math.max(0, start - 1));
  const sentence = para.slice(start + 1, para.indexOf(".", m.index) + 1 || undefined);
  const around = para.slice(prev + 1, para.indexOf(".", m.index) + 1 || undefined);
  // Only while something is active (Bladesong, a Rage): not the sheet's standing attack.
  if (
    /while (?:your |the )?[\w' ]{0,30}\bis active|while it(?:'s| is) active|while you(?:'re| are) (?:raging|in)/i.test(
      para.slice(Math.max(0, m.index - 120), m.index),
    )
  )
    return [];
  return [
    {
      ability: m[1].toLowerCase() as AbilityId,
      magicOnly: /attack with a magic weapon/i.test(sentence),
      notTwoHanded: /lacks the two-handed property/i.test(around),
      // The 2024 Pact of the Blade: the bonded weapon is "a Simple or Martial Melee weapon" or a magic weapon.
      meleeOrMagic: /\b(?:simple or martial )?melee weapon\b/i.test(para) && /magic weapon/i.test(para),
      from: el.name,
    },
  ];
}

/**
 * The ability a weapon's own text lets its bearer use with it alone (Snicker-Snack: "your Charisma modifier instead of
 * your Strength modifier for attack and damage rolls made with the weapon"). Not weaponAbilityOf's: that one reaches
 * every weapon the character holds.
 */
export function ownWeaponAbility(el: AElement): AbilityId | undefined {
  const m =
    /use your (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) modifier instead of your (?:Strength|Dexterity) modifier for (?:the )?attack and damage rolls (?:made )?with (?:the|this) weapon/i.exec(
      el.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
    );
  return m ? (m[1].toLowerCase() as AbilityId) : undefined;
}

/** Whether another ability a feature allows (weaponAbilityOptions) applies to this weapon; the sheet and the rules check both ask. */
export function weaponAbilityFits(
  o: { magicOnly: boolean; notTwoHanded: boolean; meleeOrMagic: boolean },
  w: { magic: boolean; ranged: boolean; twoHanded: boolean },
): boolean {
  return (!o.magicOnly || w.magic) && (!o.notTwoHanded || !w.twoHanded) && (!o.meleeOrMagic || !w.ranged || w.magic);
}

/** A weapon's properties as 5e.tools tags them (src/aurora/fivetools.ts PROP), apart from its kind and book tags. */
const PROPERTY_WORDS = new Set([
  "ammunition",
  "ammunition (firearm)",
  "burst fire",
  "finesse",
  "heavy",
  "light",
  "loading",
  "reach",
  "reload",
  "special",
  "thrown",
  "two-handed",
  "versatile",
]);

/**
 * The names a bonus to one kind of weapon may go by ("longbow:damage"): the weapon's own, without its +N, and the kind
 * it is. An Oathbow and a Vicious Longbow are longbows (Bracers of Archery: "with the longbow and shortbow"). Each once.
 */
export function weaponBonusNames(el: AElement): string[] {
  const plain = (s: string) =>
    s
      .replace(/^[+-]\d+\s*/, "")
      .replace(/\s*,?\s*[+-]\d+$/, "")
      .replace(/\s*\(.*\)\s*$/, "")
      .toLowerCase();
  return [...new Set([plain(el.name), plain(el.setters["weapon kind"]?.value ?? "")])].filter(Boolean);
}
/** Armor worn or a shield held: what ends Martial Arts and the features like it. */
const wearsArmor = (r: Resolved): boolean => r.character.inventory.some((i) => i.equipped && i.id && r.reg.get(i.id)?.type === "Armor");

/** Attack lines from equipped weapons and custom attacks. With `carried`, weapons that are only carried count too, once per kind. */
function buildAttacks(r: Resolved, carried = false): AttackLine[] {
  const s = r.stats;
  const prof = s.get("proficiency");
  const out: AttackLine[] = [];
  const mods = (a: AbilityId) => s.get(`${a}:modifier`);
  const weaponAbilities = weaponAbilityOptions(r);
  let trained: Set<string> | undefined;
  const trainedConcepts = () =>
    (trained ??= new Set(r.active.map((x) => conceptOf(x.el)).filter((c): c is string => !!c && c.startsWith("weapon:"))));
  // Dueling: +2 damage with a melee weapon held in one hand and no other weapon. The content leaves this to the app.
  const dueling = effectsOfKind(r, "one-hand-melee-damage").reduce((m, x) => Math.max(m, x.effect.value), 0);
  const weaponsHeld = r.character.inventory.filter((i) => i.equipped && i.id && r.reg.get(i.id)?.type === "Weapon").length;
  // Thrown Weapon Fighting: +2 damage on a hit with a ranged attack made with a thrown weapon.
  const thrownFx = effectsOfKind(r, "thrown-damage").sort((x, y) => y.effect.value - x.effect.value)[0]?.effect;
  // Weapons mastered: the chosen Weapon Mastery options, named "Longbow (Slow)".
  const dropped = effectsOfKind(r, "drop-property");
  const mastered = new Set(
    r.active
      .filter((a) => a.el.supports.includes("Weapon Mastery"))
      .map((a) => a.el.name.replace(/\s*\(.*$/, "").toLowerCase())
      .map((n) => (/^(?:wooden )?staff$/.test(n) ? "quarterstaff" : n)),
  );
  // The weapon a feature gives the Finesse property (Revenant Blade: "A double-bladed scimitar has the finesse property
  // when you wield it").
  const madeFinesse = finesseGiven(r);
  // Martial Arts (both rule books, checked against the SRD text): with a monk weapon, Dexterity may stand in for
  // Strength and the Martial Arts die for the weapon's own, while wearing no armor and no shield. Monk weapons are
  // shortswords and simple melee weapons without the two-handed or heavy property (2014), or simple melee weapons
  // and martial melee weapons with the Light property (2024). A Monk's quarterstaff read Strength and 1d6 before.
  const martialDie = s.get("martial arts:dice");
  const monkClass =
    martialDie > 0 ? r.character.classes.map((c) => r.reg.get(c.classId)).find((c) => c && /^monk$/i.test(c.name)) : undefined;
  const armored = wearsArmor(r);
  const isMonkWeapon = (el: AElement, tags: string[], ranged: boolean): boolean => {
    if (!monkClass || armored || ranged) return false;
    const has = (p: string) => tags.some((t) => t === p || t.endsWith(`_${p.replace(/-/g, "_")}`) || t.endsWith(`_${p.replace(/-/g, "")}`));
    // The kind as either provider tags it: "simple" (5e.tools) or "..._weapon_category_simple_melee" (Aurora).
    const kind = (k: string) =>
      tags.some((t) => t === k || new RegExp(`(^|_)${k}(_|$)`).test(t)) ||
      new RegExp(`WEAPON_${k}\\b`, "i").test(el.setters.proficiency?.value ?? "");
    const simple = kind("simple");
    if (monkClass.edition === "2024") return simple || (kind("martial") && has("light"));
    return (
      /^shortsword$/i.test((el.setters["weapon kind"]?.value || el.name).replace(/^[+-]\d+\s*/, "").replace(/\s*,?\s*[+-]\d+$/, "")) ||
      (simple && !has("two-handed") && !has("heavy"))
    );
  };
  for (const it of r.character.inventory) {
    const el = it.id ? r.reg.get(it.id) : undefined;
    if ((!it.equipped && !carried) || !el || el.type !== "Weapon") continue;
    // Carried weapons once per kind, a +1 one apart from a plain one.
    if (carried && !it.equipped && out.some((o) => o.elId === el.id && (o.magic ?? 0) === (it.magic ?? 0))) continue;
    const tags = el.supports.map(lc);
    const ranged = tags.some((t) => t.includes("ranged"));
    const weaponKind = (el.setters["weapon kind"]?.value || el.name).toLowerCase();
    const finesse = tags.some((t) => t.includes("finesse")) || madeFinesse.includes(weaponKind);
    // Finesse (a dart too, which is also ranged): the better of Strength and Dexterity, for the attack and the damage.
    const monkWeapon = isMonkWeapon(el, tags, ranged);
    const usual: AbilityId =
      finesse || monkWeapon ? (mods("dexterity") > mods("strength") ? "dexterity" : "strength") : ranged ? "dexterity" : "strength";
    // Another ability a feature allows for this weapon (Hex Warrior, Battle Ready), when it is better.
    const twoHandedTag = tags.some((t) => /two.?handed/.test(t));
    // A +N, or a weapon with a rarity (a magic weapon: Flame Tongue, the Shortsword of Vengeance).
    const isMagic = (it.magic ?? 0) > 0 || /^\+\d/.test(el.name) || !/^(|none|mundane|unknown)$/i.test(el.setters.rarity?.value ?? "");
    const alt = weaponAbilities
      .filter((o) => weaponAbilityFits(o, { magic: isMagic, ranged, twoHanded: twoHandedTag }))
      .map((o) => o.ability);
    // Until attuned, a weapon that needs it is a plain one of its kind (DMG 2014 p.136; 2024 alike).
    const magical = it.attuned || !needsAttunement(el);
    const own = magical ? ownWeaponAbility(el) : undefined;
    if (own) alt.push(own);
    const ability: AbilityId = [usual, ...alt].reduce((best, x) => (mods(x) > mods(best) ? x : best), usual);
    // Trained by the id the weapon names, or by the same training under the other provider's id: a 5e.tools magic
    // weapon (Frost Brand Longsword) in the hands of an Aurora Paladin asked for 5e.tools' "martial weapons" element,
    // which that Paladin's training is not, and counted as untrained (found by the FastCharacter run, 2026-11-12).
    // Or by the item's own word: "a magic melee weapon with which you're proficient".
    const proficient =
      !!el.setters.trained ||
      (el.setters.proficiency?.value ?? "").split(",").some((id) => {
        const k = id.trim();
        if (r.ids.has(k)) return true;
        const need = r.reg.get(k);
        const c = need ? conceptOf(need) : undefined;
        return !!c && trainedConcepts().has(c);
      });
    const magicAtk = (magical ? Number(el.setters.attackBonus?.value) || 0 : 0) + (it.magic ?? 0);
    const magicDmg = (magical ? Number(el.setters.damageBonus?.value) || 0 : 0) + (it.magic ?? 0);
    const kind = ranged ? "ranged" : "melee";
    // Fighting styles and similar features add to every attack of a kind.
    // Bonuses for this kind of weapon by name (Bracers of Archery: longbow:damage; Fell Handed: handaxe:attack).
    const ofKind = (what: string) => weaponBonusNames(el).reduce((n, w) => n + s.get(`${w}:${what}`), 0);
    const atkExtra = s.get(`${kind}:attack`) + s.get("attack") + magicAtk + ofKind("attack");
    const twoHandedWeapon = tags.some((t) => /two.?handed/.test(t)) || it.twoHanded;
    const duel = dueling && kind === "melee" && !twoHandedWeapon && weaponsHeld <= 1 ? dueling : 0;
    // A weapon with the Thrown property: one that is a ranged weapon (a dart) is always thrown, so the bonus is in its
    // damage; a melee one (a dagger, a javelin) has it only when thrown, which the line's note says.
    const thrown = tags.some((t) => t === "thrown" || /_thrown$/.test(t));
    const thrownExtra = thrownFx && thrown && ranged ? thrownFx.value : 0;
    const dmgExtra = s.get(`${kind}:damage`) + s.get("damage") + magicDmg + duel + thrownExtra + ofKind("damage");
    const ownDmg =
      it.twoHanded && el.setters.versatile
        ? { value: el.setters.versatile.value, attrs: el.setters.damage?.attrs ?? {} }
        : el.setters.damage;
    // The Martial Arts die in place of a smaller die of the weapon's own.
    const ownDie = /^1d(\d+)$/.exec(ownDmg?.value.trim() ?? "");
    const martialUsed = monkWeapon && !!ownDie && martialDie > Number(ownDie[1]);
    const dmg = martialUsed && ownDmg ? { ...ownDmg, value: `1d${martialDie}` } : ownDmg;
    // A 2024 weapon's mastery property applies only when the character has mastered that weapon (issue #3).
    const isMastery = (t: string) => /^ID_WOTC_PHB24_WEAPON_PROPERTY_/.test(t);
    // Properties a feature removes (Crossbow Expert: crossbows lose Loading).
    const lost = dropped
      .filter((d) => d.effect.weapons.test(el.name) || d.effect.weapons.test(weaponKind))
      .map((d) => d.effect.property.toUpperCase());
    const props = el.supports
      .filter(
        (t) => /WEAPON_PROPERTY/.test(t) && (!isMastery(t) || mastered.has(weaponKind)) && !lost.some((p) => t.toUpperCase().endsWith(p)),
      )
      .map(
        (t) =>
          (isMastery(t) ? "mastery: " : "") +
          t
            .replace(/^ID_(INTERNAL|WOTC_PHB24|WOTC_PHB)_WEAPON_PROPERTY_/, "")
            .replace(/_/g, " ")
            .toLowerCase(),
      );
    // 5e.tools states a weapon's properties as plain words ("finesse", "thrown") and its range apart: shown too, the
    // range with the property it belongs to ("thrown (20/60)", "ammunition (150/600)"). Only Aurora's ids were read,
    // so a 5e.tools Longbow's line showed neither its properties nor its range (audit 2026-12-24).
    const range = el.setters.range?.value?.trim();
    let rangeShown = false;
    for (const t of tags) {
      if (!PROPERTY_WORDS.has(t) || lost.some((p) => t.toUpperCase().endsWith(p))) continue;
      const word = t === "ammunition (firearm)" ? "ammunition" : t;
      const withRange = !!range && !rangeShown && (word === "thrown" || word === "ammunition");
      if (withRange) rangeShown = true;
      props.push(withRange ? `${word} (${range})` : word);
    }
    if (madeFinesse.includes(weaponKind) && !props.includes("finesse")) props.push("finesse");
    if (el.origin === "5etools" && range && !rangeShown) props.push(`range ${range}`);
    const versatile = el.setters.versatile?.value;
    const edit = r.character.attackEdits?.[it.uid];
    const line: AttackLine = {
      id: it.uid,
      elId: el.id,
      magic: it.magic ?? 0,
      auto: true,
      name: edit?.name?.trim() || itemLabel(it, el.name),
      bonus: mods(ability) + (proficient ? prof : 0) + atkExtra + (edit?.bonusAdjust ?? 0),
      damage: edit?.damage?.trim() || (dmg ? `${dmg.value}${mods(ability) + dmgExtra ? signed(mods(ability) + dmgExtra) : ""}` : ""),
      damageType: edit?.damageType ?? dmg?.attrs.type ?? "",
      properties: [
        ...new Set(
          [
            ...props.filter((x) => !(versatile && x === "versatile")),
            versatile && !it.twoHanded ? `versatile (${versatile})` : "",
            it.twoHanded ? "two-handed" : "",
          ].filter(Boolean),
        ),
      ].join(", "),
      notes:
        edit?.notes ??
        [
          proficient ? "" : "not proficient",
          monkWeapon && (martialUsed || (ability === "dexterity" && !finesse))
            ? `Martial Arts${martialUsed ? ` d${martialDie}` : ""}${ability === "dexterity" && !finesse ? ", Dexterity" : ""}`
            : "",
          thrownFx && thrown ? (ranged ? thrownFx.note : `+${thrownFx.value} damage when thrown (${thrownFx.note})`) : "",
          el.setters.critRange ? `critical hit on ${el.setters.critRange.value}–20` : "",
        ]
          .filter(Boolean)
          .join("; "),
    };
    if (edit?.hidden) line.hiddenByEdit = true;
    out.push(line);
  }
  // Everyone can make an unarmed strike (proficient): 1 + Strength bludgeoning, or a die from Martial Arts, the
  // Unarmed Fighting style or Tavern Brawler; a monk may use Dexterity. Bonuses to unarmed and melee attacks apply.
  if (!out.some((o) => /unarmed strike/i.test(o.name))) out.push(unarmedStrike(r));
  out.push(...featureAttacks(r));
  for (const c of r.character.attacks) {
    const m = mods(c.ability);
    out.push({
      id: c.uid,
      name: c.name,
      bonus: m + (c.proficient ? prof : 0) + c.bonus,
      damage: `${c.damage}${m ? signed(m) : ""}`,
      damageType: c.damageType,
      properties: "",
      notes: c.notes ?? "",
    });
  }
  return out;
}

/**
 * The numbers a feature's content works out for it and that its text does not show: a stat named after the
 * feature ending in dc, damage or attack ("fighter:psionic power:dc", "barbarian rage:damage", "agonizing blast:
 * damage"). "DC 14", "damage +3", "attack +6".
 */
function featureValues(el: AElement, r: Resolved): string {
  const n = canonicalName(el.name);
  // Two letters only as the whole owner ("ki:dc", the Monk's Ki save DC, was never shown); one is too short to mean it.
  if (n.length < 2) return "";
  const out: string[] = [];
  for (const name of r.stats.names()) {
    const parts = name.split(":");
    const last = parts[parts.length - 1];
    if (!["dc", "damage", "attack"].includes(last) || parts.length < 2) continue;
    const owner = parts.slice(0, -1);
    // The feature's own name, alone or after its class ("barbarian rage" for Rage).
    if (!owner.some((p) => p === n || (n.length > 2 && p.endsWith(` ${n}`)))) continue;
    if (/^(melee|ranged|unarmed|natural|spellcasting|attack|damage)$/.test(owner[owner.length - 1])) continue;
    const v = r.stats.get(name);
    if (!v) continue;
    out.push(last === "dc" ? `DC ${v}` : `${last} ${v >= 0 ? "+" : ""}${v}`);
  }
  // Values a feature's own statistic gives that its text describes without a number (UA2: the 2019 playtest
  // Artificer's "infusions:vanish", the days an infusion lasts after the artificer dies: Intelligence, at least 1).
  for (const [stat, feature, say] of SAID) {
    if (n !== feature || !r.stats.names().includes(stat)) continue;
    const v = r.stats.get(stat);
    if (v) out.push(say(v));
  }
  return [...new Set(out)].join("; ");
}

/**
 * What the character always adds to a cantrip's damage: the Warlock's Agonizing Blast on Eldritch Blast (2014) or on
 * the cantrip chosen for it (2024), and Potent Spellcasting on any cantrip of its class. Features that add to one roll
 * the player picks (Elemental Affinity, Empowered Evocation) stay in their text. `casting` is the line it is cast from.
 */
export function cantripDamageBonus(r: Resolved, spellId: string, casting: string): number {
  const spell = r.reg.get(spellId);
  if (!spell || Number(spell.setters.level?.value ?? 0) !== 0) return 0;
  const name = spell.name.toLowerCase();
  let total = 0;
  const counted = new Set<string>();
  for (const { el } of r.active) {
    const text = stripHtml(el.description ?? "").replace(/\s+/g, " ");
    // The feature itself, not one whose text lists it as an option (Blessed Strikes with Divine Strike chosen).
    const potent = /^potent /i.test(el.name)
      ? /\badd your (\w+) modifier to the damage you deal with any (\w+) cantrip/i.exec(text)
      : undefined;
    const one = /\bwhen you cast ([a-z' ]+), add your (\w+) modifier to the damage it deals/i.exec(text);
    // The 2024 option is an element of its own, named for its cantrip, with the invocation's text.
    const chosen =
      el.type === "Optional Feature" && el.name.toLowerCase() === name
        ? /\badd your (\w+) modifier to that spell's damage rolls/i.exec(text.replace(/’/g, "'"))
        : undefined;
    const ability =
      potent && potent[2].toLowerCase() === casting.toLowerCase()
        ? potent[1]
        : one && one[1].trim().toLowerCase() === name
          ? one[2]
          : chosen?.[1];
    const kind = potent ? "potent" : "agonizing";
    if (!ability || counted.has(kind)) continue;
    counted.add(kind);
    total += r.stats.get(`${ability.toLowerCase()}:modifier`);
  }
  return total;
}

const SAID: [string, string, (v: number) => string][] = [
  ["infusions:vanish", "infuse item", (v) => `infusions last ${v} ${v === 1 ? "day" : "days"} after your death`],
];

/**
 * Where an always-prepared spell comes from, in words ("Life Domain", "Magic Initiate"), for the mark's hover and the
 * exported sheets' brackets (C6.5). A feature named only for its spells ("Domain Spells", "Oath of Devotion Spells")
 * names what it belongs to instead, when that says more.
 */
/**
 * How many spells a line can prepare now: its number by the rules, but never more than it has to prepare from (C7.18,
 * Chris 2026-10-29: a Wizard's higher Intelligence asked for more prepared spells than the spellbook held, so the
 * spellbook's count could never be met). A choice never asks for more than it offers.
 */
export function prepareTarget(r: Resolved, line: CastingLine): number {
  return Math.min(line.prepareMax, preparePool(r, line).length);
}

export function grantSource(r: Resolved, p: Pick<SpellPick, "from">): string | undefined {
  const el = p.from ? r.reg.get(p.from) : undefined;
  if (!el) return undefined;
  if (/^(\w+ )?spells$|spell list$/i.test(el.name)) {
    const parent = r.active.find((a) => a.el.id === el.id)?.from;
    const pe = parent ? r.reg.get(parent) : undefined;
    if (pe) return pe.name;
  }
  return el.name;
}

/**
 * The worn armor that gives disadvantage on Dexterity (Stealth) checks, by name, or nothing: the armor table's Stealth
 * column (PHB 2014 p.144; PHB 2024), which the content keeps on the armor ("stealth": Disadvantage). Not for armor
 * whose own text takes it away (mithral: "the mithral version of the armor doesn't"), nor for medium armor on a
 * character whose feature says so ("Wearing medium armor doesn't impose disadvantage on your Dexterity (Stealth)
 * checks": the 2014 Medium Armor Master). The setter was written and read nowhere (audit 2026-12-24).
 */
export function stealthDisadvantage(r: Resolved): string | undefined {
  const { spare } = wornArmor(r.character, r.reg);
  for (const it of r.character.inventory) {
    const el = it.equipped && it.id && !spare.has(it.uid) ? r.reg.get(it.id) : undefined;
    if (!el || el.type !== "Armor" || !/disadvantage/i.test(el.setters.stealth?.value ?? "")) continue;
    const text = stripHtml(el.description).replace(/\s+/g, " ");
    if (/imposes disadvantage on dexterity \(stealth\) checks[^.]*\bdoesn['’]t\b/i.test(text)) continue;
    // "This armor does not impose disadvantage on your Dexterity (Stealth) checks" (Serpent Scale Armor).
    if (/\barmor (?:also )?(?:does not|doesn['’]t) impose disadvantage on (?:your )?dexterity \(stealth\) checks/i.test(text)) continue;
    const kind = lc(el.setters.armor?.value ?? "");
    if (
      kind &&
      r.active.some((a) =>
        new RegExp(`wearing ${kind} armor doesn['’]t impose disadvantage on your dexterity \\(stealth\\) checks`, "i").test(
          stripHtml(a.el.description),
        ),
      )
    )
      continue;
    return itemLabel(it, el.name);
  }
  return undefined;
}

/**
 * Whether what is put in this item weighs nothing on its bearer: the data says so, or its text does ("weighs 15 pounds,
 * regardless of its contents"; "while never weighing more than 2 pounds"), or it is one of the bags known for it, by
 * its own name. A text that only mentions a bag of holding says nothing of this one's weight (Bag of Devouring).
 */
function weightlessInside(it: InvItem, r: Resolved): boolean {
  const el = it.id ? r.reg.get(it.id) : undefined;
  if (el?.setters.weightless) return true;
  const text = `${stripHtml(el?.description ?? "")} ${it.custom?.description ?? ""}`.replace(/\s+/g, " ");
  return (
    /regardless of (?:its|their) contents|\bnever weigh(?:s|ing) more than\b|\bfunctions as an? bag of holding\b/i.test(text) ||
    /\b(?:bag of holding|handy haversack|portable hole)\b/i.test(
      // What the player wrote of an item of their own is meant for it ("works like a bag of holding").
      `${el?.name ?? ""} ${it.custom?.name ?? ""} ${it.label ?? ""} ${it.custom?.description ?? ""}`,
    )
  );
}

/**
 * Carrying capacity: Strength x 15, doubled for each size above Medium and halved for Tiny (PHB 2014 p.176; PHB 2024,
 * Carrying Capacity), and doubled again by what the content says doubles it ("carrying capacity:doublings": Powerful
 * Build's "one size larger", the Bear's "is doubled"). It was Strength x 15 for everyone (audit 2026-12-24).
 */
function carryingCapacity(r: Resolved, size: string | undefined): number {
  const steps = /tiny/i.test(size ?? "")
    ? -1
    : /large/i.test(size ?? "")
      ? 1
      : /huge/i.test(size ?? "")
        ? 2
        : /gargantuan/i.test(size ?? "")
          ? 3
          : 0;
  return Math.round(r.stats.get("strength") * 15 * 2 ** (steps + Math.max(0, r.stats.get("carrying capacity:doublings"))) * 10) / 10;
}

/** A feature's name without the level Aurora's 2024 content puts before it. */
const plainFeature = (name: string) =>
  name
    .replace(/^level \d+:\s*/i, "")
    .trim()
    .toLowerCase();
const rootOf = (r: Resolved, id: string) => r.active.find((a) => a.el.id === id)?.root;

/**
 * Two classes' features of one name, each counted once. The Channel Divinity of the 2014 Cleric and Paladin is one pool
 * (PHB 2014 p.164: the second class adds its effects and no more uses): the first line keeps the count and the other
 * says whose uses it shares. Two boxes for one pool let a Cleric 6/Paladin 3 spend it twice. Where each class has uses
 * of its own (the 2024 Channel Divinity, Harness Divine Power), each count names its class.
 */
function countPoolsOnce(features: FeatureLine[], r: Resolved): void {
  const className = (f: FeatureLine) => {
    const root = rootOf(r, f.id);
    return root?.startsWith("class:") ? r.reg.get(root.slice(6))?.name : undefined;
  };
  const shared = features.filter(
    (f) =>
      f.type === "Class Feature" &&
      plainFeature(f.name) === "channel divinity" &&
      parseUsage(f.usage) &&
      !ownsChannelDivinity(r.reg.get(f.id)),
  );
  if (shared.length > 1) {
    const [first, ...rest] = shared;
    // Their counts are one statistic; where a content's are not, the pool has the higher number.
    first.usage = [...shared].sort((a, b) => parseUsage(b.usage)!.max - parseUsage(a.usage)!.max)[0].usage;
    first.sharedKeys = shared.map((f) => f.id);
    for (const f of rest) {
      delete f.usage;
      f.sharesUses = { id: first.id, name: className(first) ?? first.name };
    }
  }
  const named = new Map<string, FeatureLine[]>();
  for (const f of features)
    if (parseUsage(f.usage) && className(f)) named.set(plainFeature(f.name), [...(named.get(plainFeature(f.name)) ?? []), f]);
  for (const list of named.values()) {
    if (new Set(list.map(className)).size < 2) continue;
    for (const f of list) f.usageLabel = f.usageLabel ? `${className(f)}: ${f.usageLabel}` : className(f);
  }
}

/**
 * What was chosen in a feature, named at the start of its text: a Ranger's favored enemies and terrains, the Hunter's
 * Prey taken, the mastered weapons. The text offers the whole list and the choice was nowhere on the sheet. First in
 * the text, because a small box cuts its end. Only choices that are no more than a name: an option with uses, an
 * effect or a text of its own is listed or counted by itself, and a dragon the breath weapon names is named there.
 */
function nameChoices(r: Resolved, features: FeatureLine[], saidElsewhere: string | undefined): void {
  const byId = new Map(features.map((f) => [f.id, f]));
  const plainName = (n: string) => n.replace(/^Level \d+:\s*/i, "").replace(/[’‘]/g, "'");
  // The feature a choice belongs to: the one its options are made from, the one that asks it, or, where the class or
  // subclass asks ("Weapon Mastery (Fighter 4)"), its feature of that name.
  const featureOf = (s: Resolved["slots"][number], option: string): FeatureLine | undefined => {
    const made = option.lastIndexOf("_CHOICE_");
    const own = (made > 0 ? byId.get(option.slice(0, made)) : undefined) ?? byId.get(s.owner.id);
    if (own) return own;
    const asked = plainName(s.rule.name.replace(/\s*(?:\(|:).*$/, ""));
    return r.active.flatMap((a) => (a.from === s.owner.id && plainName(a.el.name) === asked ? (byId.get(a.el.id) ?? []) : []))[0];
  };
  // The picks of one choice (the same list, asked at several levels) are named together or not at all: with only the
  // options that are a mere name, an Artificer's infusions or a Ranger's enemies read as fewer than were chosen.
  const chosen = new Map<FeatureLine, Map<string, { names: Set<string>; say: boolean }>>();
  for (const s of r.slots)
    for (const id of s.chosen) {
      const o = r.reg.get(id);
      if (!o || !r.ids.has(id) || id === saidElsewhere) continue;
      const training = o.type === "Training Option" && /_CHOICE_/.test(id);
      if (!training && !/Feature$/.test(o.type)) continue;
      const f = featureOf(s, id);
      if (!f || f.id === id) continue;
      const lists = chosen.get(f) ?? new Map<string, { names: Set<string>; say: boolean }>();
      const list = lists.get(s.rule.supports ?? "") ?? { names: new Set<string>(), say: false };
      list.names.add(plainName(o.name));
      // (Aurora marks some of these "not on the sheet", the Ranger's Humanoids.)
      if (training ? !o.sheet?.usage : !o.sheet?.display && !o.rules.length) list.say = true;
      chosen.set(f, lists.set(s.rule.supports ?? "", list));
    }
  for (const [f, lists] of chosen) {
    const names = new Set([...lists.values()].flatMap((l) => (l.say ? [...l.names] : [])));
    if (names.size) f.text = `Chosen: ${[...names].join(", ")}.${f.text ? `\n${f.text}` : ""}`;
  }
}

export function buildSheet(r: Resolved): SheetData {
  const s = r.stats;
  const prof = s.get("proficiency");
  const abilities: AbilityLine[] = ABILITY_IDS.map((id) => ({
    id,
    score: s.get(id),
    mod: s.get(`${id}:modifier`),
    save: s.get(`${id}:save`),
    saveProficient: s.get(`${id}:save:proficiency`) > 0,
  }));
  const noisy = stealthDisadvantage(r);
  const skills: SkillLine[] = Object.entries(SKILL_ABILITY).map(([name, ability]) => {
    const p = s.get(`${name}:proficiency`);
    return {
      name,
      ability,
      bonus: s.get(name),
      passive: s.get(`${name}:passive`),
      level: p >= prof * 2 && prof > 0 ? "expertise" : p > 0 ? "proficient" : "none",
      ...(name === "stealth" && noisy ? { disadvantage: noisy } : {}),
    };
  });

  const hitDice = r.character.classes.map((c) => {
    const el = r.reg.get(c.classId);
    const m = (el?.setters.hd?.value ?? "").match(/d\s*(\d+)/i);
    return { die: m ? parseInt(m[1], 10) : 0, count: c.level, classId: c.classId, name: el?.name ?? "" };
  });

  const innate = s.get("innate speed");
  const otherSpeeds = (["climb", "fly", "swim", "burrow"] as const)
    .map((kind) => ({ kind, value: s.get(`speed:${kind}`) }))
    .filter((x) => x.value > 0);

  const features: FeatureLine[] = [];
  // A class or subclass option the player chose (the 2024 Cleric's Divine Order: Thaumaturge) shows even when the
  // content hides it from the sheet, named after the choice it was made in.
  const chosenIn = new Map<string, string>();
  for (const sl of r.slots)
    if (/^(Class|Archetype) Feature$/.test(sl.rule.type))
      for (const id of sl.chosen) chosenIn.set(id, (sl.owner.sheet?.alt ?? sl.owner.name).replace(/^Level \d+:\s*/, ""));
  for (const a of r.active) {
    // An option taken from a list in a feature's text shows where it is limited itself (the Simic Hybrid's Acid Spit),
    // among the features of the one that offers it: its uses had nowhere to be counted.
    if (a.el.type === "Training Option" && a.el.sheet?.usage && /_CHOICE_/.test(a.el.id)) {
      const t = sheetText(a, r);
      const parent = r.reg.get(a.el.id.slice(0, a.el.id.lastIndexOf("_CHOICE_")));
      const type = parent && SHEET_TYPES.includes(parent.type) ? parent.type : "Class Feature Option";
      features.push({
        id: a.el.id,
        name: a.el.name,
        type,
        source: a.el.source,
        text: t.text,
        usage: t.usage,
        ...moreUses(a, r),
        level: a.ownerLevel,
      });
      continue;
    }
    if (!SHEET_TYPES.includes(a.el.type) || isOptionList(a.el)) continue;
    if (a.el.sheet && !a.el.sheet.display && a.el.type !== "Feat" && chosenIn.has(a.el.id)) {
      const text = stripHtml(fillTemplate(a.el.description, r)).trim();
      const owner = chosenIn.get(a.el.id)!;
      if (text)
        features.push({
          id: a.el.id,
          // "Ability Score Improvement (+2)" names its choice already.
          name: owner && !a.el.name.startsWith(owner) ? `${owner}: ${a.el.name}` : a.el.name,
          type: a.el.type,
          source: a.el.source,
          text,
          level: a.ownerLevel,
        });
      continue;
    }
    // "Not on the sheet" hides a feature's text. A feat still belongs in the sheet's list of feats by name (Skilled,
    // whose skills already show, is marked that way), so it stays, without its text.
    const hidden = !!a.el.sheet && !a.el.sheet.display;
    if (hidden && a.el.type !== "Feat") continue;
    if (hidden) {
      // Its effect in a sentence, from the description (Archery: +2 to attack rolls with Ranged weapons).
      const summary = stripHtml(a.el.description)
        .replace(/^(Origin|General|Fighting Style|Epic Boon) Feat( \([^)]*\))?\s*/i, "")
        .trim();
      if (!features.some((f) => f.name === a.el.name && f.type === "Feat"))
        features.push({ id: a.el.id, name: a.el.name, type: a.el.type, source: a.el.source, text: summary, level: a.ownerLevel });
      continue;
    }
    const t = sheetText(a, r);
    if (!t.text && !a.el.sheet) continue;
    const values = featureValues(a.el, r);
    // A 5e.tools entry that only marks a level in the class table ("Sorcerous Origin feature", the later "Metamagic"
    // rows) has no text, uses or numbers of its own: it is not a feature to list.
    if (a.el.origin === "5etools" && !t.text && !t.usage && !values && !a.el.attacks?.length && a.el.type !== "Feat") continue;
    features.push({
      id: a.el.id,
      name: a.el.sheet?.alt ?? a.el.name,
      type: a.el.type,
      source: a.el.source,
      text: values && !t.text.includes(values) ? `${t.text}${t.text ? " " : ""}(${values})` : t.text,
      usage: t.usage,
      ...moreUses(a, r),
      action: t.action,
      level: a.ownerLevel,
    });
  }

  // The 2014 Dragonborn's breath by the dragon chosen: its shape, save and damage type ("Your breath weapon is determined
  // by the dragon type"), which the trait itself leaves open.
  const dragon = r.active.find((x) => x.el.type === "Training Option" && /^<p>Breath Weapon: /.test(x.el.description))?.el;
  const breath = dragon && features.find((f) => f.type === "Racial Trait" && f.name === "Breath Weapon");
  if (breath)
    breath.text = `${dragon.name}: ${stripHtml(dragon.description)
      .replace(/^Breath Weapon: /, "")
      .trim()}\n${breath.text}`;
  nameChoices(r, features, breath ? dragon?.id : undefined);

  // Aurora states some pools as a statistic, not as the feature's uses (Ki: "ki:points"; Monk's Focus: "monks
  // focus:points"; Font of Magic: "sorcery-points"): shown as the feature's uses, so Play counts them. Found 2026-11-17
  // by the rules check's own reading of the class tables (W5): on Aurora's content these had no count at all.
  const POOL_STATS: [RegExp, string[], string][] = [
    [/^ki$/i, ["ki:points"], "Short Rest"],
    [/^monk's focus$/i, ["monks focus:points"], "Short Rest"],
    [/^(?:font of magic|sorcery points)$/i, ["sorcery-points", "sorcery points:amount"], "Long Rest"],
  ];
  for (const f of features) {
    if (f.usage) continue;
    const pool = POOL_STATS.find(([re]) => re.test(f.name.replace(/^level \d+:\s*/i, "")));
    const n = pool ? Math.max(...pool[1].map((x) => r.stats.get(x))) : 0;
    if (pool && n > 0) f.usage = `${n}/${pool[2]}`;
  }

  countPoolsOnce(features, r);

  // A feature that spends another's uses: the content says so ("consumes", from 5e.tools), or its name does ("Channel
  // Divinity: Turn Undead" spends Channel Divinity, Aurora's way). Linked to the pool when the sheet has one with uses.
  for (const f of features) {
    const el = r.reg.get(f.id);
    // Aurora also names the pool as the feature's usage ("Turn Undead", usage "Channel Divinity").
    const usageNames = f.usage && !/\d/.test(f.usage) ? f.usage : undefined;
    const named =
      el?.setters.consumes?.value ??
      usageNames ??
      /^([^:]{3,40}):\s*\S/.exec(f.name)?.[1] ??
      /^([^:]{3,40}):\s*\S/.exec(el?.name ?? "")?.[1];
    if (!named) continue;
    // Of two classes' pools of one name (the 2024 Channel Divinity), the one of the class that gives this feature: a
    // Paladin's Abjure Foes spends the Paladin's. A pool two classes share is the one that holds its count.
    const pools = features.filter((p) => p !== f && (p.usage || p.sharesUses) && plainFeature(p.name) === plainFeature(named));
    const near = pools.find((p) => rootOf(r, p.id) === rootOf(r, f.id)) ?? pools[0];
    const pool = near?.sharesUses ? features.find((p) => p.id === near.sharesUses!.id) : near;
    if (pool) f.consumes = { id: pool.id, name: pool.name, amount: Number(el?.setters.consumes?.attrs?.amount) || 1 };
  }

  // What is kept in a Bag of Holding, a Handy Haversack or a Portable Hole adds nothing to the load: the bag "weighs
  // 15 pounds, regardless of its contents" (DMG). The contents were counted (audit 2026-12-24).
  const byUid = new Map(r.character.inventory.map((i) => [i.uid, i]));
  const stowedAway = (i: InvItem): boolean => {
    for (let step = 0, at = i.container ? byUid.get(i.container) : undefined; at && step < 8; step++) {
      if (weightlessInside(at, r)) return true;
      at = at.container ? byUid.get(at.container) : undefined;
    }
    return false;
  };
  const carried =
    r.character.inventory.reduce(
      (n, i) => (stowedAway(i) ? n : n + itemWeight(i.id ? r.reg.get(i.id) : undefined) * i.qty + (i.custom?.weight ?? 0) * i.qty),
      0,
    ) +
    Object.values(r.character.coins).reduce((n, c) => n + c, 0) / 50;

  const sizeEl = r.active.find((a) => /^(ID_INTERNAL_RACIAL_TRAIT|ID_5ET_SIZE)_(SMALL|MEDIUM|LARGE|TINY)$/.test(a.el.id));

  const deathSave = deathSaveOf(r);
  const initiativeDice = s
    .names()
    .flatMap((n) => (/^initiative:d\d+$/.test(n) && s.get(n) > 0 ? [`${s.get(n)}${n.slice("initiative:".length)}`] : []))
    .join("+");

  return {
    name: r.character.name,
    abilities,
    skills,
    proficiency: prof,
    level: r.totalLevel,
    hp: s.get("hp"),
    ac: buildAc(r),
    speed: innate > 0 ? s.get("speed") : 30 + s.get("speed:misc"),
    otherSpeeds,
    initiative: s.get("initiative"),
    ...(initiativeDice ? { initiativeDice } : {}),
    ...(deathSave.parts.length ? { deathSave } : {}),
    passivePerception: s.get("perception:passive"),
    hitDice,
    casting: buildCasting(r),
    proficiencies: proficiencyGroups(r),
    defenses: defensesOf(r),
    features,
    attacks: buildAttacks(r).filter((a) => !a.hiddenByEdit),
    attacksAll: buildAttacks(r),
    attacksCarried: buildAttacks(r, true).filter((a) => !a.hiddenByEdit),
    weight: { carried: Math.round(carried * 10) / 10, capacity: carryingCapacity(r, sizeEl?.el.name) },
    attunement: { current: s.get("attunement:current"), max: s.get("attunement:max") },
    size: sizeEl?.el.name,
    // Every sense once, at its range from its statistic, so a feature that extends it shows (W3) and two sources of
    // one sense are one line (senses.ts).
    vision: senseLines(
      r.active.filter((a) => a.el.type === "Vision").map((a) => ({ name: a.el.name })),
      (sense) => senseRange(sense, r.active, (n) => r.stats.get(n)),
    ),
    lists: r.slots
      .filter((x) => x.listItems && x.chosen.length)
      .map((x) => ({
        name: x.rule.name,
        texts: x.chosen.map((id) => x.listItems!.find((i) => i.id === id)?.text).filter((t): t is string => !!t),
      })),
  };
}

export { sharedSlotLevel };

export interface HeaderInfo {
  species: string;
  classLine: string;
  subclass: string;
  background: string;
  size: string;
  /** Humanoid, Construct...: when the species' content says. */
  creatureType: string;
  alignment: string;
}

/** The text that goes in the header of the sheet. */
export function headerInfo(r: Resolved): HeaderInfo {
  const ch = r.character;
  const race = ch.race ? r.reg.get(ch.race)?.name : undefined;
  const sub = r.active.find((a) => ["Sub Race", "Race Variant"].includes(a.el.type));
  // The 2024 species' lineage, legacy or ancestry, as chosen ("Wood Elf"; "Tiefling (Abyssal Legacy)"; "Dragonborn (Red)").
  const pick = r.slots.find((s) => s.root === "race" && /lineage|legacy|ancestry/i.test(s.rule.name) && s.chosen.length);
  const chosen = pick ? r.reg.get(pick.chosen[0])?.name.replace(/\s*\(.*\)\s*$/, "") : undefined;
  const lineage = chosen && race ? (chosen.toLowerCase().includes(race.toLowerCase()) ? chosen : `${race} (${chosen})`) : undefined;
  const species = [sub?.el.name ?? lineage ?? race].filter(Boolean).join("") || "-";
  return {
    species: sub && race && !sub.el.name.toLowerCase().includes(race.toLowerCase()) ? `${sub.el.name} ${race}` : species,
    classLine: ch.classes.map((c) => `${r.reg.get(c.classId)?.name ?? "?"} ${c.level}`).join(" / ") || "-",
    subclass:
      r.active
        .filter((a) => a.el.type === "Archetype")
        .map((a) => a.el.name)
        .join(", ") || "-",
    background: ch.background ? (r.reg.get(ch.background)?.name ?? "-") : "-",
    // The size by concept, whichever provider names it (Aurora's ID_SIZE_SMALL, 5e.tools' Small).
    size: (() => {
      for (const id of r.ids) {
        const el = r.reg.get(id);
        const k =
          (el ? conceptOf(el) : undefined) ??
          conceptOfMarker(id) ??
          (/^ID_INTERNAL_RACIAL_TRAIT_(TINY|SMALL|MEDIUM|LARGE|HUGE|GARGANTUAN)(_|$)/.exec(id)
            ? `size:${/(TINY|SMALL|MEDIUM|LARGE|HUGE|GARGANTUAN)/.exec(id)![1].toLowerCase()}`
            : undefined);
        if (k?.startsWith("size:")) return k.slice(5).charAt(0).toUpperCase() + k.slice(6);
      }
      return "";
    })(),
    creatureType: (ch.race ? r.reg.get(ch.race)?.setters["creature type"]?.value : undefined) ?? "",
    alignment: ch.info.alignment || "-",
  };
}

/**
 * The spells a prepared caster chooses from: the spells they know (a wizard's spellbook) or, for casters like the
 * Cleric, the whole class list up to the highest slot level, one version of each spell from the class's edition.
 */
/**
 * The spells a casting line has ready: its cantrips, the always-prepared ones, and the prepared ones. When the player
 * has marked none prepared, every spell the line has chosen counts (a 2024 cleric's choices are its prepared
 * spells). The one rule for the sheet's spell table and the spell cards, so the two never disagree.
 */
export function readySpells(line: CastingLine): SpellPick[] {
  const anyPrepared = line.spells.some((s) => s.prepared);
  return [
    ...line.cantripsKnown,
    ...(line.prepare && anyPrepared ? [...line.granted, ...line.spells.filter((s) => s.prepared)] : [...line.spells, ...line.granted]),
  ];
}

/**
 * Every spell a line can use: the ready ones and, for a class that prepares from its whole list (a cleric, a druid,
 * a wizard's spellbook), everything it could prepare. For the sheet's "every spell I can prepare" and the cards.
 */
export function everySpellOf(r: Resolved, line: CastingLine): SpellPick[] {
  const ready = readySpells(line);
  if (!line.prepare) return ready;
  const have = new Set(ready.map((p) => p.id));
  return [
    ...ready,
    ...preparePool(r, line)
      .filter((e) => !have.has(e.id))
      .map((e) => ({ id: e.id, casting: line.name, granted: false, prepared: false })),
  ];
}

/**
 * What a line may prepare from, by the rules: the spellbook for a wizard, else the class's list up to the level it can
 * cast, in the class's own edition. The edition rule is the choices' (editionPolicy): a 2014 class prepares no spell
 * that exists only in the 2024 rules (the 2014 Druid's list has no Revivify: only the 2024 copy names the Druid; a
 * 2014 Paladin has no Divine Smite spell), a 2024 class takes its own version of each spell and may take a 2014 spell
 * that has none. A spell a choice gave the line (Magical Secrets, a domain's pick) or one added by hand is one more on
 * it. A spell that is only ticked as prepared is not: it made itself legal that way, so an off-list or stale tick was
 * never seen (audit 2026-12, findings 25, 39 and 42). Such ticks stay on the character and the sheet, the rules check
 * names them, and Magic shows them so they can be taken off (strayPrepared).
 */
export function preparePool(r: Resolved, line: CastingLine, opts: { bookOrList?: boolean } = {}): AElement[] {
  const entry = r.spellcasting.get(line.name.toLowerCase());
  if (!entry) return [];
  const known = line.spells
    .filter((p) => !p.onlyPrepared)
    .map((p) => r.reg.get(p.id))
    .filter((e): e is AElement => !!e);
  // A wizard prepares from the spellbook. Other prepared casters prepare from the whole class list; a spell a feature
  // lets them pick for the class (a domain or circle choice) is one more on it, not the whole list.
  const book = r.slots.some(
    (s) => s.rule.type === "Spell" && /spellbook/i.test(s.rule.name) && s.rule.name.toLowerCase().includes(line.name.toLowerCase()),
  );
  // An empty spellbook holds nothing to prepare ("choose ... wizard spells from your spellbook", both Player's
  // Handbooks): the whole list stood in for it, and any wizard spell counted as well prepared. An import, which fills
  // the book as it goes, may still ask for the list (`bookOrList`), so nothing a file names is lost.
  if (book && (known.length || !opts.bookOrList)) return known;
  const levels = Array.from({ length: Math.max(1, line.maxSpellLevel) }, (_, i) => i + 1).join("||");
  const owner = r.reg.get(entry.owner);
  const all = byEdition(
    r.reg.find("Spell", `(${entry.lists.join("||")}),(${levels})`),
    owner ? editionOfElement(owner) : "none",
    [],
    r.reg,
  ).options;
  // One version of each spell, from the class's own edition where both exist (the 2024 Fireball for a 2024 class).
  const want = modern(owner);
  const byName = new Map<string, AElement>();
  for (const x of all) {
    const k = x.name.toLowerCase();
    const cur = byName.get(k);
    if (!cur || (modern(cur) !== want && modern(x) === want)) byName.set(k, x);
  }
  for (const k of known) if (!byName.has(k.name.toLowerCase())) byName.set(k.name.toLowerCase(), k);
  return [...byName.values()];
}

/** The spells ticked as prepared on a line that it may not prepare (preparePool): kept, shown, and named by the rules check. */
export function strayPrepared(r: Resolved, line: CastingLine): AElement[] {
  if (!line.prepare) return [];
  const pool = new Set(preparePool(r, line).map((e) => e.id));
  return line.spells
    .filter((p) => p.onlyPrepared && !pool.has(p.id))
    .map((p) => r.reg.get(p.id))
    .filter((e): e is AElement => !!e);
}

/** The content grants damage defenses as markers (ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_FIRE and the like). */
export function defensesOf(r: Resolved): SheetData["defenses"] {
  const of = (kind: string) =>
    [
      ...new Set(
        [...r.ids]
          .map((id) => new RegExp(`^ID_INTERNAL_CONDITION_${kind}_([A-Z]+)$`).exec(id)?.[1]?.toLowerCase())
          .filter((x): x is string => !!x),
      ),
    ].sort();
  const immune = of("DAMAGE_IMMUNITY");
  return {
    // Immune to it, nothing is left to resist.
    resistances: of("DAMAGE_RESISTANCE").filter((x) => !immune.includes(x)),
    immunities: immune,
    vulnerabilities: of("DAMAGE_VULNERABILITY"),
    // The conditions it cannot have (the 2024 Nature's Ward: Poisoned), which showed nowhere.
    conditions: [...new Set(of("CONDITION_IMMUNITY").map((x) => (x === "disease" ? "diseased" : x)))],
  };
}

/** The unarmed strike as the character makes it, from the content's stats (Martial Arts die, Unarmed Fighting). */
/** The line of an attack an item gives (src/aurora/itemAttacks.ts). `die` is a monk's where that is larger. */
function itemAttackLine(r: Resolved, el: AElement, at: NonNullable<AElement["attacks"]>[number], die: string): AttackLine {
  const s = r.stats;
  const modifier = (a: string) => s.get(`${a === "dex" ? "dexterity" : "strength"}:modifier`);
  const line = {
    id: `data-${el.id}-${at.name}`,
    auto: true,
    name: at.name,
    damageType: at.damageType,
    properties: at.properties ?? "",
  };
  if (at.bonus !== undefined) return { ...line, bonus: at.bonus, damage: die, notes: at.notes ?? "" };
  const mod = at.ability && !at.orAbility ? modifier(at.ability) : Math.max(modifier("str"), modifier("dex"));
  if (at.spell)
    return { ...line, bonus: mod + s.get("proficiency") + s.spellBonus("attack", "dexterity"), damage: die, notes: at.notes ?? "" };
  const trained = !at.needs || r.active.some((a) => conceptOf(a.el) === at.needs);
  const kind = at.ranged ? "ranged" : "melee";
  const named = canonicalName(at.name);
  const extra = mod + s.get(`${kind}:damage`) + s.get("damage") + s.get(`${named}:damage`);
  // Archery is for "ranged weapons" (both Player's Handbooks): a shield that is thrown is none.
  const ofKind = s.parts(`${kind}:attack`).reduce((n, p) => n + (/\barchery$/i.test(p.from) ? 0 : p.value), 0);
  return {
    ...line,
    bonus: mod + (trained ? s.get("proficiency") : 0) + ofKind + s.get("attack") + s.get(`${named}:attack`),
    damage: `${die}${extra ? signed(extra) : ""}`,
    notes: [trained ? "" : "not proficient", at.notes].filter(Boolean).join("; "),
  };
}

/**
 * Attacks features give (the mechanics table): natural weapons use the unarmed strike's ability and bonuses; a
 * weapon of the feature's own (Psychic Blades) is finesse, so the better of Strength and Dexterity.
 */
function featureAttacks(r: Resolved): AttackLine[] {
  const s = r.stats;
  // Attacks the content states as data (5e.tools' Foundry activities): ability as given; none means Strength or
  // Dexterity, the better (Foundry's default for a feature's weapon-like attack); "spellcasting", the casting ability.
  const fromData: AttackLine[] = [];
  const seenNames = new Set<string>();
  // One line for the same attack from two elements; two natural weapons that only share a name (a Lizardfolk's Bite and
  // the Path of the Beast's) are two attacks.
  const seenAttacks = new Set<string>();
  const withData = new Set<string>();
  // Martial Arts, Flurry of Blows, Bardic Damage: "while you aren't wearing armor or wielding a Shield" (both Player's
  // Handbooks), as the Unarmed Strike's own line has it.
  const bare = !wearsArmor(r);
  const martialDie = bare ? s.get("martial arts:dice") : 0;
  const strikeBonus = s.get("unarmed:attack") + s.get("unarmed strike:attack") + s.get("natural:attack");
  const strikeDamage = s.get("unarmed:damage") + s.get("unarmed strike:damage") + s.get("natural:damage");
  // The Martial Arts die in place of a smaller one of an unarmed strike or a monk weapon.
  const monkDie = (die: string) => {
    const own = /^1d(\d+)$/.exec(die);
    return own && martialDie > Number(own[1]) ? `1d${martialDie}` : die;
  };
  for (const a of r.active) {
    // A feature that changes the Unarmed Strike's die (the 2024 Unarmed Fighting feat) is on that strike's own line:
    // its data's "Unarmed Strike (Weapon in Hand)" and "(Empty Hand)" would say the same twice more, without the
    // character's other bonuses, and the 2014 option has no such data.
    const onStrike = tableEffects(a.el).some((e) => e.kind === "unarmed-die");
    for (const at of a.el.attacks ?? []) {
      withData.add(a.el.id);
      if (onStrike && /^unarmed strike\b/i.test(at.name)) continue;
      const same = [at.name.toLowerCase(), at.die, at.dieFormula?.count, at.dieFormula?.faces, at.ability, at.ranged].join("|");
      if (seenAttacks.has(same)) continue;
      seenAttacks.add(same);
      seenNames.add(at.name.toLowerCase());
      if (/^(?:Magic Item|Item|Armor)$/.test(a.el.type)) {
        fromData.push(itemAttackLine(r, a.el, at, at.properties?.startsWith("simple") && !at.ranged ? monkDie(at.die) : at.die));
        continue;
      }
      const scale = at.dieFormula?.faces ?? "";
      const strike = !at.ranged && at.ability !== "spellcasting" && /\bunarmed strikes?\b/i.test(a.el.description.replace(/<[^>]+>/g, " "));
      // The unarmed strikes of a Monk's feature (Flurry of Blows, Empowered Strikes, Elemental Attunement) are the
      // character's Unarmed Strike, in armor or behind a shield as well: that line's numbers.
      if (strike && /\{level:monk\}/i.test(scale)) {
        const own = unarmedStrike(r);
        fromData.push({
          ...own,
          id: `data-${a.el.id}-${at.name}`,
          name: at.name,
          damageType: at.damageType,
          properties: at.properties ?? "",
          notes: a.el.name,
        });
        continue;
      }
      // The Dance Bard's strike with the Bardic Inspiration die: only bare; in armor the Unarmed Strike's line is all.
      if (strike && !bare && /\{level:bard\}/i.test(scale)) continue;
      const FULL: Record<string, string> = {
        str: "strength",
        dex: "dexterity",
        con: "constitution",
        int: "intelligence",
        wis: "wisdom",
        cha: "charisma",
      };
      const abil = at.ability === "spellcasting" ? (r.spellcasting.values().next().value?.ability ?? "") : (FULL[at.ability] ?? "");
      const usual = abil
        ? s.get(`${abil}:modifier`)
        : at.ranged
          ? s.get("dexterity:modifier")
          : Math.max(s.get("strength:modifier"), s.get("dexterity:modifier"));
      // An ability the feature allows in its place ("you can add your Intelligence modifier, instead of Strength or
      // Dexterity", the Armorer's special weapons), when it is the higher.
      // A Monk makes an unarmed strike, or uses a simple melee weapon (a monk weapon), with Dexterity for Strength.
      const monkly = martialDie > 0 && !at.ranged && (strike || /^simple\b/.test(at.properties ?? ""));
      const either = monkly && abil === "strength" ? Math.max(usual, s.get("dexterity:modifier")) : usual;
      const mod = at.orAbility && FULL[at.orAbility] ? Math.max(either, s.get(`${FULL[at.orAbility]}:modifier`)) : either;
      const dmgMod = at.damageAbility && FULL[at.damageAbility] ? s.get(`${FULL[at.damageAbility]}:modifier`) : mod;
      const kind = at.ranged ? "ranged" : "melee";
      // What adds to unarmed strikes, or to this weapon by its name (the Armorer's +1 with its special weapon).
      const named = canonicalName(at.name);
      const ownBonus = strike ? strikeBonus : s.get(`${named}:attack`);
      const ownDamage = strike ? strikeDamage : s.get(`${named}:damage`);
      const bonus = mod + s.get("proficiency") + s.get(`${kind}:attack`) + s.get("attack") + ownBonus;
      const extra = dmgMod + s.get(`${kind}:damage`) + s.get("damage") + ownDamage;
      // The missile a 2014 Monk throws back counts as a monk weapon: its Martial Arts die while bare (the data's scale
      // is the 2024 one), and in armor the missile's own damage, which this line cannot know.
      const thrownBack = at.ranged && /\{level:monk\}/i.test(scale);
      // A die that grows with level: worked out from its scale formulas now.
      const stated = at.dieFormula
        ? `${evalFormula(at.dieFormula.count, (n) => s.get(n))}d${evalFormula(at.dieFormula.faces, (n) => s.get(n))}`
        : at.die;
      const die = thrownBack ? `1d${martialDie}` : monkly ? monkDie(stated) : stated;
      fromData.push({
        id: `data-${a.el.id}-${at.name}`,
        auto: true,
        name: at.name,
        bonus,
        damage: thrownBack && !martialDie ? "" : `${die}${extra ? signed(extra) : ""}`,
        damageType: at.damageType,
        properties: at.properties ?? (at.ranged ? "ranged" : ""),
        notes: [
          a.el.name,
          thrownBack && !martialDie ? `the missile's own damage ${signed(extra)}` : "",
          die !== stated && !thrownBack ? `Martial Arts d${martialDie}` : "",
        ]
          .filter(Boolean)
          .join("; "),
      });
    }
  }
  const prof = s.get("proficiency");
  const str = s.get("strength:modifier");
  const dex = s.get("dexterity:modifier");
  const martial = martialDie > 0;
  // The hand-written table only where the data has nothing: no attack of that name, none from that feature.
  return [
    ...fromData,
    ...effectsOfKind(r, "attack")
      .filter(({ effect: e, from }) => !seenNames.has(e.name.toLowerCase()) && !withData.has(from.id))
      .map(({ effect: e, from }) => {
        const mod = e.ability === "finesse" || martial ? Math.max(str, dex) : str;
        const unarmed = e.ability === "unarmed";
        const bonus =
          mod + prof + s.get("melee:attack") + s.get("attack") + (unarmed ? strikeBonus : s.get(`${canonicalName(from.name)}:attack`));
        const extra =
          mod + s.get("melee:damage") + s.get("damage") + (unarmed ? strikeDamage : s.get(`${canonicalName(from.name)}:damage`));
        return {
          id: `feature-${from.id}-${e.name}`,
          auto: true,
          name: e.name,
          bonus,
          damage: `${monkDie(e.die)}${extra ? signed(extra) : ""}`,
          damageType: e.damageType,
          properties: e.properties ?? (unarmed ? "unarmed strike" : ""),
          notes: [from.name, e.notes].filter(Boolean).join("; "),
        };
      }),
  ];
}

function unarmedStrike(r: Resolved): AttackLine {
  const s = r.stats;
  const worn = r.character.inventory.map((i) => (i.equipped && i.id ? r.reg.get(i.id) : undefined)).filter((e): e is AElement => !!e);
  // Martial Arts holds "while you aren't wearing armor or wielding a shield" (PHB 2014 p.78, PHB 2024): in armor or
  // behind a shield the strike is 1 + Strength again, as a monk weapon's line already was (audit 2026-12-24).
  const martial = wearsArmor(r) ? 0 : s.get("martial arts:dice");
  const fighting = s.get("unarmed fighting:size");
  // Unarmed Fighting's d6 is a d8 with no weapon and no shield in hand.
  const handsFull = worn.some(
    (e) => e.type === "Weapon" || (e.type === "Armor" && (/shield/i.test(e.setters.armor?.value ?? "") || /shield/i.test(e.name))),
  );
  const dice = effectsOfKind(r, "unarmed-die").map((x) => ({
    ...x,
    effect: { ...x.effect, die: !handsFull && x.effect.emptyDie ? x.effect.emptyDie : x.effect.die },
  }));
  const brawler = dice.reduce((m, x) => Math.max(m, x.effect.die), 0);
  const die = Math.max(martial, fighting, brawler);
  const str = s.get("strength:modifier");
  const dex = s.get("dexterity:modifier");
  const mod = martial > 0 ? Math.max(str, dex) : str;
  const bonus =
    mod + s.get("proficiency") + s.get("unarmed:attack") + s.get("unarmed strike:attack") + s.get("melee:attack") + s.get("attack");
  const extra = mod + s.get("unarmed:damage") + s.get("unarmed strike:damage") + s.get("melee:damage") + s.get("damage");
  const notes: string[] = [];
  if (martial > 0) notes.push(`Martial Arts d${martial}${dex > str ? ", Dexterity" : ""}; bonus action strike`);
  for (const x of effectsOfKind(r, "unarmed-note")) notes.push(x.effect.text);
  if (fighting > 0) notes.push("Unarmed Fighting");
  if (brawler && die === brawler) notes.push(dice.find((x) => x.effect.die === brawler)!.effect.note);
  return {
    id: "unarmed-strike",
    auto: true,
    name: "Unarmed Strike",
    bonus,
    damage: die > 0 ? `1d${die}${extra ? signed(extra) : ""}` : String(Math.max(1, 1 + extra)),
    damageType: "bludgeoning",
    properties: "",
    notes: [...new Set(notes)].join("; "),
  };
}
