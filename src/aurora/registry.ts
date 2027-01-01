import { soundElements } from "./elementShape";
import { giantsBane } from "./giantsBane";
import type { AAppend, AElement, ParsedFile } from "./types";
import { applySecondLimits } from "./secondLimits";
import { ownChannelDivinity } from "./textMechanics";
import { markComingSoon } from "./comingSoon";
import { background2024Choices } from "../engine/backgroundOptions";
import { soulForgeAdditions } from "./additions";
import { alignClassSkills } from "../engine/classSkills";
import { applyContentFixes } from "./contentFixes";
import { stampEditions } from "./edition";
import { bookKey } from "./books";
import { borrowMechanics, checksIncludeInitiative, proficiencyCheckGroups, type MechanicsReport } from "../engine/mechanics";
import { applyEditionPolicy } from "../engine/editionPolicy";
import { optionalFeatureChoices } from "../engine/optionalFeatures";
import { wildShapeChoices } from "../engine/wildShape";
import { twinKey } from "../engine/timeline";

/** A `supports` filter: `A,B` is AND, `A||B` is OR, `A|B` is any of these ids, `!A` is NOT, parentheses group. */
type SNode = { t: "and" | "or"; a: SNode[] } | { t: "any"; words: string[] } | { t: "not"; n: SNode };

function tokenizeSupports(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  let word = "";
  const flush = () => {
    if (word.trim()) out.push(word.trim());
    word = "";
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "|" && src[i + 1] === "|") {
      flush();
      out.push("||");
      i += 2;
    } else if (c === "," || c === "(" || c === ")") {
      flush();
      out.push(c);
      i++;
    } else {
      word += c;
      i++;
    }
  }
  flush();
  return out;
}

const supportsCache = new Map<string, SNode | null>();

function parseSupports(src: string): SNode | null {
  const hit = supportsCache.get(src);
  if (hit !== undefined) return hit;
  const toks = tokenizeSupports(src);
  let pos = 0;
  const parseOr = (): SNode => {
    const parts = [parseAnd()];
    while (toks[pos] === "||") {
      pos++;
      parts.push(parseAnd());
    }
    return parts.length === 1 ? parts[0] : { t: "or", a: parts };
  };
  const parseAnd = (): SNode => {
    const parts = [parseAtom()];
    while (toks[pos] === ",") {
      pos++;
      parts.push(parseAtom());
    }
    return parts.length === 1 ? parts[0] : { t: "and", a: parts };
  };
  const parseAtom = (): SNode => {
    const t = toks[pos++];
    // "!Dexterity": everything except what carries that tag (Mark of Detection's free ability increase).
    if (t && t.startsWith("!")) {
      if (t === "!" && toks[pos] === "(") {
        pos++;
        const n = parseOr();
        if (toks[pos] === ")") pos++;
        return { t: "not", n };
      }
      return {
        t: "not",
        n: {
          t: "any",
          words: t
            .slice(1)
            .split("|")
            .map((w) => w.trim().toLowerCase())
            .filter(Boolean),
        },
      };
    }
    if (t === "(") {
      const n = parseOr();
      if (toks[pos] === ")") pos++;
      return n;
    }
    return {
      t: "any",
      words: (t ?? "")
        .split("|")
        .map((w) => w.trim().toLowerCase())
        .filter(Boolean),
    };
  };
  const node = toks.length ? parseOr() : null;
  supportsCache.set(src, node);
  return node;
}

/** The words an element offers to `supports` filters: its tags, its id, and for spells the level. */
function offered(el: AElement): Set<string> {
  const s = new Set<string>(el.supports.map((x) => x.toLowerCase()));
  s.add(el.id.toLowerCase());
  const lvl = el.setters?.level?.value;
  if (el.type === "Spell" && lvl !== undefined) s.add(lvl.trim());
  // A spell's school works as a tag too, so "Evocation" in a filter finds evocation spells.
  if (el.type === "Spell" && el.setters?.school?.value) s.add(el.setters.school.value.trim().toLowerCase());
  // "Ritual" and "Concentration" in a filter (Ritual Caster) find spells by those properties.
  if (el.type === "Spell" && el.setters.isRitual?.value === "true") s.add("ritual");
  if (el.type === "Spell" && el.setters.isConcentration?.value === "true") s.add("concentration");
  // A spell cast with an action ("that have a casting time of an action": the 2024 Spell Mastery), alone or as one of
  // its casting times ("Action or 8 hours").
  if (el.type === "Spell" && (el.setters.time?.value ?? "").split(/\s+or\s+/i).some((t) => /^(?:1 )?action\b/i.test(t.trim())))
    s.add("action casting time");
  // Creatures: their type, size and challenge rating work as tags ("Beast,(Tiny||Small||Medium),(1/4||1/8||0)").
  if (el.type === "Companion" || el.type === "Monster")
    for (const k of ["type", "size", "challenge", "cr"]) {
      const v = el.setters[k]?.value?.trim().toLowerCase();
      if (v) {
        s.add(v);
        s.add(v.split(/[\s(]/)[0]);
      }
    }
  return s;
}

function matchNode(n: SNode, have: Set<string>): boolean {
  if (n.t === "any") return n.words.some((w) => have.has(w));
  if (n.t === "not") return !matchNode(n.n, have);
  if (n.t === "and") return n.a.every((x) => matchNode(x, have));
  return n.a.some((x) => matchNode(x, have));
}

export function matchesSupports(el: AElement, filter: string): boolean {
  const node = parseSupports(filter);
  return !node || matchNode(node, offered(el));
}

/** A requirement's top-level parts, split at the commas outside brackets. */
function andParts(req: string): string[] {
  const parts: string[] = [];
  let depth = 0,
    cur = "";
  for (const ch of req) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts;
}

/** True when a requirement holds with nothing switched on: every top-level part is a "not" ("!X", "!(X||Y)"). */
const byDefault = (req: string): boolean => andParts(req).every((p) => p.trim().startsWith("!"));

/**
 * The numbered copies of something that may be taken again (Ability Score Improvement_2, _3, Aurora's _REPEATABLE)
 * each require the copy before, in both providers' content. That only puts them in order, and no rule says it: the
 * copies of a multiclass character are not in order of level (a Fighter 10 / Sorcerer 5 who gains two more Fighter
 * levels needs the fifth copy at character level 12, with the fourth at 14), and the 12th-level improvement was closed
 * ("Needs Ability Score Improvement"). A copy asks what the first one asks; one copy at a time is offered anyway
 * (timeline.ts).
 */
function unchainCopies(byId: Map<string, AElement>): void {
  const COPY = /^(.+)_(?:\d+|REPEATABLE)$/;
  const sameThing = (a: AElement, b: AElement | undefined): b is AElement =>
    !!b && b.id !== a.id && a.name === b.name && a.type === b.type && a.source === b.source;
  for (const el of byId.values()) {
    const first = el.requirements ? byId.get(COPY.exec(el.id)?.[1] ?? "") : undefined;
    if (!sameThing(el, first)) continue;
    const parts = andParts(el.requirements!).map((p) => p.trim());
    const own = (p: string) => (p === first.id || COPY.exec(p)?.[1] === first.id) && sameThing(el, byId.get(p));
    if (!parts.some(own)) continue;
    const rest = parts.filter((p) => !own(p));
    const asked = first.requirements?.trim();
    if (asked) {
      if (!rest.length) el.requirements = asked;
      else
        el.requirements = [
          ...rest,
          ...(/\|\|/.test(asked)
            ? [`(${asked})`]
            : andParts(asked)
                .map((p) => p.trim())
                .filter((p) => !rest.includes(p))),
        ].join(",");
    } else el.requirements = rest.length ? rest.join(",") : undefined;
  }
}

export class ARegistry {
  private byId = new Map<string, AElement>();
  private byType = new Map<string, AElement[]>();
  private appends: AAppend[] = [];
  private raw: AElement[] = [];
  private queryCache = new Map<string, AElement[]>();
  /** Skills added to class lists from 5e.tools at the last build (classSkills.ts). */
  skillFixes: string[] = [];
  /** What the mechanics table borrowed at the last build. */
  mechanics: MechanicsReport = { borrowed: [] };

  /** Later files override earlier elements with the same id. */
  addFile(file: ParsedFile): void {
    this.addElements(file.elements);
    for (const ap of file.appends ?? [])
      if (ap && typeof ap.id === "string")
        this.appends.push({
          id: ap.id,
          rules: soundElements([{ id: ap.id, type: "Append", rules: ap.rules }]).elements[0]?.rules ?? [],
          supports: Array.isArray(ap.supports) ? ap.supports.filter((x) => typeof x === "string") : [],
        });
  }

  /** How many elements the door repaired or left out since the registry was made (elementShape.ts). */
  shape = { repaired: 0, dropped: 0 };

  /** Every element enters here, through the door for content: sound ones as they are, damaged ones repaired. */
  addElements(elements: AElement[]): void {
    const sound = soundElements(Array.isArray(elements) ? elements : []);
    this.shape.repaired += sound.repaired;
    this.shape.dropped += sound.dropped;
    for (const e of sound.elements) this.raw.push(e);
  }

  /** Call once after all files are added. Applies overrides and `append` patches. */
  build(): void {
    this.byId.clear();
    this.byType.clear();
    this.queryCache.clear();
    for (const el of this.raw) {
      const copy = { ...el, rules: [...el.rules] };
      applyContentFixes(copy);
      // A converted 5e.tools entry never replaces one from other content with the same id.
      const had = this.byId.get(el.id);
      if (had && el.origin === "5etools" && had.origin !== "5etools") continue;
      this.byId.set(el.id, copy);
    }
    for (const ap of this.appends) {
      const target = this.byId.get(ap.id);
      if (!target) continue;
      target.rules = [...target.rules, ...ap.rules];
      if (ap.supports.length) target.supports = [...target.supports, ...ap.supports];
    }
    // Every element's edition, from its book's release date.
    const release = new Map<string, number>();
    for (const el of this.byId.values())
      if (el.type === "Source") {
        const r = parseInt(el.setters.release?.value ?? "", 10);
        if (r > 19000000 && !release.has(bookKey(el.name))) release.set(bookKey(el.name), r);
      }
    stampEditions(this.byId.values(), (src) => release.get(bookKey(src)));
    // 5e.tools features whose mechanics are only prose take them from the same feature in Aurora's content.
    this.mechanics = borrowMechanics(this.byId);
    giantsBane(this.byId);
    checksIncludeInitiative(this.byId);
    proficiencyCheckGroups(this.byId);
    applyEditionPolicy(this.byId);
    unchainCopies(this.byId);
    // Lore (5e.tools' fluff) and the attacks a feature gives (from Foundry data or its text) are the same for both
    // providers' copy of one thing: Aurora's copy, the one the lists show, takes the 5e.tools copy's.
    const lore = new Map<string, string>();
    const attacks = new Map<string, NonNullable<AElement["attacks"]>>();
    for (const el of this.byId.values()) {
      if (el.lore) lore.set(twinKey(el), el.lore);
      if (el.attacks?.length) attacks.set(twinKey(el), el.attacks);
    }
    // Sci-fi and modern technology are marked from 5e.tools' item ages; Aurora's items of the same name (any book) share it.
    const TECH = ["scifi", "modern"];
    const tech = new Map(
      TECH.map((t) => [t, new Set([...this.byId.values()].filter((e) => e.supports.includes(t)).map((e) => e.name.toLowerCase()))]),
    );
    for (const el of this.byId.values()) {
      if (/item|weapon|armor/i.test(el.type))
        for (const t of TECH)
          if (tech.get(t)!.size && !el.supports.includes(t) && tech.get(t)!.has(el.name.toLowerCase())) el.supports = [...el.supports, t];
      if (!el.lore) {
        const l = lore.get(twinKey(el));
        if (l) el.lore = l;
      }
      // Never from one 5e.tools element to another of the same name: each holds its own (the Longtooth shifter's fangs
      // were on the Beasthide, Swiftstride and Wildhunt too, whose trait is a "Shifting Feature" as well).
      if (!el.attacks?.length && el.origin !== "5etools") {
        const a = attacks.get(twinKey(el));
        if (a) el.attacks = a;
      }
    }
    resolveCreatureRefs(this.byId);
    markComingSoon(this.byId);
    background2024Choices(this.byId);
    soulForgeAdditions(this.byId);
    this.skillFixes = alignClassSkills(this.byId);
    optionalFeatureChoices(this.byId);
    wildShapeChoices(this.byId);
    spellSchoolTags(this.byId);
    spellChoicePools(this.byId);
    requiredChoices(this.byId);
    for (const el of improvementOptions([...this.byId.values()])) if (!this.byId.has(el.id)) this.byId.set(el.id, el);
    for (const el of classAsiChoices([...this.byId.values()])) if (!this.byId.has(el.id)) this.byId.set(el.id, el);
    for (const el of plusTwoChoices([...this.byId.values()])) if (!this.byId.has(el.id)) this.byId.set(el.id, el);
    // Here and not in the converter, so both content sets, the bundled rules and a character's kept content are read alike.
    ownChannelDivinity(this.byId.values());
    applySecondLimits([...this.byId.values()]);
    for (const el of this.byId.values()) {
      const key = el.type.toLowerCase();
      (this.byType.get(key) ?? this.byType.set(key, []).get(key)!).push(el);
    }
    // What each species and background can raise, for the lists' "Ability increase" filter.
    for (const el of this.byId.values()) if (/^(race|sub race|background)$/i.test(el.type)) el.abilityTags = this.abilitiesRaised(el);
  }

  /**
   * The abilities an element can raise: its own increases, and those of the choices it offers (a Half-Elf's two +1s,
   * a 2024 background's three abilities, the custom lineage's "+2 and +1 to any") and of the subraces and traits it
   * grants or offers, a few levels down. A choice of any ability gives all six; a rule on a condition counts for none.
   */
  private abilitiesRaised(el: AElement, depth = 0, seen = new Set<string>()): string[] {
    if (seen.has(el.id) || depth > 3) return [];
    seen.add(el.id);
    const out = new Set<string>();
    const ABIL = /^(strength|dexterity|constitution|intelligence|wisdom|charisma)$/i;
    for (const r of el.rules) {
      // What applies by default counts: no requirement, or only "not" conditions (the Dwarf's +2 Constitution applies
      // unless Tasha's "Customizing Your Origin" is on). A rule that needs an option switched on does not.
      if ("requirements" in r && r.requirements && !byDefault(r.requirements)) continue;
      if (r.kind === "stat" && ABIL.test(r.name) && Number(r.value) > 0) out.add(r.name.slice(0, 3).toUpperCase());
      else if (r.kind === "grant" && r.id) {
        const g = this.byId.get(r.id);
        if (g) for (const a of this.abilitiesRaised(g, depth + 1, seen)) out.add(a);
      } else if (r.kind === "select" && /ability score|sub race|race variant|racial trait|feat feature|option/i.test(r.type)) {
        for (const o of this.find(r.type, r.supports).slice(0, 60)) for (const a of this.abilitiesRaised(o, depth + 1, seen)) out.add(a);
      }
    }
    return [...out];
  }

  get(id: string): AElement | undefined {
    return this.byId.get(id);
  }

  get size(): number {
    return this.byId.size;
  }

  all(): AElement[] {
    return [...this.byId.values()];
  }

  ofType(type: string): AElement[] {
    return this.byType.get(type.toLowerCase()) ?? [];
  }

  types(): string[] {
    return [...this.byType.keys()];
  }

  /** Elements of a type that satisfy a `supports` filter. */
  find(type: string, supports: string): AElement[] {
    const key = `${type}\u0000${supports}`;
    const hit = this.queryCache.get(key);
    if (hit) return hit;
    const list = this.ofType(type).filter((e) => !supports.trim() || matchesSupports(e, supports));
    this.queryCache.set(key, list);
    return list;
  }

  /** Name search across everything that shows in the compendium. */
  search(q: string, type?: string, limit = 60): AElement[] {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    const pool = type ? this.ofType(type) : this.all();
    const out: AElement[] = [];
    for (const e of pool) {
      if (e.compendiumHidden) continue;
      if (e.name.toLowerCase().includes(needle)) out.push(e);
      if (out.length >= limit) break;
    }
    return out;
  }
}

const ABILITIES = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];

/** The six abilities as +1 or +2 options of one improvement, with their own tag so other choices do not block them. */
function abilityOptions(tag: string, n: 1 | 2, key: string): AElement[] {
  return ABILITIES.map((a) => ({
    id: `ID_INTERNAL_${key}_${a.toUpperCase()}_PLUS_${n}`,
    name: a,
    type: "Ability Score Improvement",
    source: "Internal",
    supports: [tag],
    description: `<p>Your ${a} increases by ${n}. You can't raise a score above 20 this way.</p>`,
    compendiumHidden: true,
    sheet: { display: false, descriptions: [] },
    setters: {},
    rules: [{ kind: "stat", name: a.toLowerCase(), value: String(n), alt: "Ability Score Improvement" } as never],
  }));
}

/**
 * The original Aurora app builds the choices behind "Improvement Option" selects itself (the 2014 classes' Ability
 * Score Improvement levels); the content only declares the select. This makes them: +2 to one score, +1 to two
 * scores, or a feat. The +1 and +2 elements come from the content's internal file when it has them.
 */
function improvementOptions(all: AElement[]): AElement[] {
  const out: AElement[] = [];
  const have = new Set(all.map((e) => e.id));
  const tagged = (tag: string) => all.some((e) => e.supports.some((x) => x.trim().toLowerCase() === tag.toLowerCase()));
  for (const [n, tag] of [
    [1, "Custom Ability Score Increase 1"],
    [2, "Custom Ability Score Increase 2"],
  ] as const) {
    if (tagged(tag)) continue;
    for (const a of ABILITIES) {
      const id = `ID_INTERNAL_ASI_${a.toUpperCase()}_PLUS_${n}`;
      if (!have.has(id))
        out.push({
          id,
          name: a,
          type: "Ability Score Improvement",
          source: "Internal",
          supports: [tag],
          description: `<p>Your ${a} increases by ${n}.</p>`,
          compendiumHidden: true,
          setters: {},
          rules: [{ kind: "stat", name: a.toLowerCase(), value: String(n), alt: "Ability Score Improvement" } as never],
        });
    }
  }
  // ID_INTERNAL_ASI_STRENGTH and its kin: referenced by species (Changeling, Warforged) but made by the original app.
  for (const a of ABILITIES) {
    const id = `ID_INTERNAL_ASI_${a.toUpperCase()}`;
    if (!have.has(id))
      out.push({
        id,
        name: a,
        type: "Ability Score Improvement",
        source: "Internal",
        supports: [],
        description: `<p>Your ${a} increases by 1.</p>`,
        compendiumHidden: true,
        setters: {},
        rules: [{ kind: "stat", name: a.toLowerCase(), value: "1", alt: "Ability Score Increase" } as never],
      });
  }
  const seen = new Set<string>();
  for (const el of all) {
    for (const r of el.rules) {
      if (r.kind !== "select" || !/^\s*Improvement Option\s*,/i.test(r.supports) || seen.has(r.supports)) continue;
      seen.add(r.supports);
      const parts = r.supports
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      // Content that ships its own options for this select keeps them.
      if (all.some((e) => e.type === r.type && parts.every((p) => e.supports.some((x) => x.trim().toLowerCase() === p.toLowerCase()))))
        continue;
      const key = parts
        .join("_")
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "_");
      // Hidden from the sheet: the increase shows in the scores, and a feat taken here shows under feats.
      const make = (suffix: string, name: string, text: string, rules: AElement["rules"]): AElement => ({
        id: `ID_INTERNAL_IMPROVEMENT_${key}_${suffix}`,
        name,
        type: r.type,
        source: "Internal",
        supports: parts,
        description: `<p>${text}</p>`,
        compendiumHidden: true,
        sheet: { display: false, descriptions: [] },
        setters: {},
        rules,
      });
      const t2 = `Improvement ${key} +2`;
      const t1 = `Improvement ${key} +1`;
      out.push(
        make("PLUS2", "Ability Score Improvement (+2)", "Increase one ability score by 2. You can't raise a score above 20 this way.", [
          { kind: "select", type: "Ability Score Improvement", name: "Ability Score Improvement +2", supports: t2, number: 1 },
        ]),
        make(
          "PLUS1",
          "Ability Score Improvement (+1, +1)",
          "Increase two different ability scores by 1. You can't raise a score above 20 this way.",
          [{ kind: "select", type: "Ability Score Improvement", name: "Ability Score Improvement +1", supports: t1, number: 2 }],
        ),
        make("FEAT", "Feat", "Take a feat instead of increasing your ability scores.", [
          { kind: "select", type: "Feat", name: "Feat", supports: "", number: 1 },
        ]),
        ...abilityOptions(t2, 2, key),
        ...abilityOptions(t1, 1, key),
      );
    }
  }
  return out;
}

/**
 * "Increase one ability score by 2, or two ability scores by 1" written as a choice of two +1s (the 2024 Ability Score
 * Improvement feat in Aurora and 5e.tools, boons and feats like it): one choice cannot take the same +1 twice, so the
 * +2 was impossible (A1.9). Such a choice becomes one pick of "+2 to one ability" or "+1 to two abilities", over the
 * same abilities, the way the class improvements already are. Only where the element's text says so ("by 2, or").
 */
/**
 * "CREATUREREF:<name>|<book>" (a summon in Plutonium's Foundry data, src/aurora/foundry.ts) to the creature's element:
 * the named book's, else that name from any provider (Aurora's Steel Defender for 5e.tools' Battle Smith, whose
 * creature the 5e.tools data may not include). A creature found nowhere is dropped, so nothing points at nothing.
 */
export function resolveCreatureRefs(byId: Map<string, AElement>): void {
  let creatures: Map<string, AElement[]> | undefined;
  const find = (ref: string): string | undefined => {
    creatures ??= (() => {
      const m = new Map<string, AElement[]>();
      for (const e of byId.values())
        if (e.type === "Companion") {
          const k = e.name.toLowerCase();
          (m.get(k) ?? m.set(k, []).get(k)!).push(e);
        }
      return m;
    })();
    const [name, book] = ref.slice("CREATUREREF:".length).split("|");
    const list = creatures.get(name) ?? [];
    // 5e.tools creatures carry the book in their id (ID_5ET_CREATURE_<BOOK>_<NAME>); else any provider's of that name.
    return (list.find((e) => book && e.id.toLowerCase().startsWith(`id_5et_creature_${book}_`)) ?? list[0])?.id;
  };
  for (const el of byId.values()) {
    if (
      !el.rules.some(
        (r) =>
          (r.kind === "grant" && String(r.id).startsWith("CREATUREREF:")) ||
          (r.kind === "select" && String(r.supports ?? "").includes("CREATUREREF:")),
      )
    )
      continue;
    el.rules = el.rules.flatMap((r) => {
      if (r.kind === "grant" && String(r.id).startsWith("CREATUREREF:")) {
        const id = find(String(r.id));
        return id ? [{ ...r, id }] : [];
      }
      // A choice among named creatures ("CREATUREREF:beast of the land|tce|CREATUREREF:…"): split before each ref, so a
      // ref's own "|book" stays with it, and each creature found brings its twin of the other provider, so the lists'
      // one-copy rule keeps the copy it shows (the 5e.tools copy alone left Primal Companion empty with Aurora loaded).
      if (r.kind === "select" && String(r.supports ?? "").includes("CREATUREREF:")) {
        const withTwins = (id: string | undefined) => {
          const e = id ? byId.get(id) : undefined;
          return e
            ? (creatures!.get(e.name.toLowerCase()) ?? []).filter((x) => x.id === id || twinKey(x) === twinKey(e)).map((x) => x.id)
            : [];
        };
        const ids = [
          ...new Set(
            String(r.supports)
              .split(/\|(?=CREATUREREF:)/)
              .flatMap((x) => (x.startsWith("CREATUREREF:") ? withTwins(find(x)) : x.split("|")))
              .filter((x): x is string => !!x),
          ),
        ];
        return ids.length ? [{ ...r, supports: ids.join("|") }] : [];
      }
      return [r];
    });
  }
}

/**
 * A class's spells known or prepared are one pool (Chris, 2026-10-28; Plutonium counts them as one total, each pick
 * of any level the caster has slots for). Some content writes the first choice as "1st-level spells" and the later
 * ones as "levels you have slots for", which split the pool into two lists: at the level the first choice comes, the
 * two mean the same, and later the spells can be swapped for any level with slots. So a class spell choice fixed at
 * level 1 becomes "levels you have slots for". A Wizard's spellbook keeps its six 1st-level spells (they are written
 * in the book and stay), and Mystic Arcanum and the like (a fixed level above 1) keep their level.
 */
/**
 * Choices the content marks optional that the rules require (C7.5, Chris 2026-10-29). The Armorer's Armor Model
 * (Guardian or Infiltrator) is the core of the subclass, not something to leave out. Each entry says why.
 */
const REQUIRED_DESPITE_FLAG: { name: RegExp; why: string }[] = [
  { name: /^(power )?armor model\b/i, why: "Armorer: the armor's model is chosen when the subclass is taken (Tasha's, Eberron)" },
];
export function requiredChoices(byId: Map<string, AElement>): number {
  let n = 0;
  for (const el of byId.values()) {
    if (!el.rules.some((r) => r.kind === "select" && r.optional && REQUIRED_DESPITE_FLAG.some((x) => x.name.test(r.name)))) continue;
    el.rules = el.rules.map((r) =>
      r.kind === "select" && r.optional && REQUIRED_DESPITE_FLAG.some((x) => x.name.test(r.name)) ? (n++, { ...r, optional: false }) : r,
    );
  }
  return n;
}

/**
 * Every spell carries its school as a tag ("Evocation School"), from either provider, so a choice can be limited by
 * school (a 5e.tools Eldritch Knight's abjuration and evocation picks).
 */
export function spellSchoolTags(byId: Map<string, AElement>): void {
  for (const el of byId.values()) {
    if (el.type !== "Spell") continue;
    const school = (el.setters.school?.value ?? "").trim();
    if (!school) continue;
    const tag = `${school.charAt(0).toUpperCase()}${school.slice(1).toLowerCase()} School`;
    if (!el.supports.includes(tag)) el.supports = [...el.supports, tag];
  }
}

const CLASS_OWNED = new Set(["Class", "Archetype", "Class Feature", "Archetype Feature"]);

export function spellChoicePools(byId: Map<string, AElement>): number {
  let n = 0;
  for (const el of byId.values()) {
    // A class's or subclass's own spells only: a feat, species trait or other feature that grants spells (Magic
    // Initiate and every one like it) keeps its own list with its own level (C7.1).
    if (!CLASS_OWNED.has(el.type) || !el.rules.some((r) => r.kind === "select" && r.type === "Spell")) continue;
    el.rules = el.rules.map((r) => {
      // (A choice among the spellbook's spells names its level: Spell Mastery's "1st-level wizard spell" is one.)
      if (r.kind !== "select" || r.type !== "Spell" || !r.spellcasting || /^spellbook/i.test(r.name) || r.inSpellbook) return r;
      const m = /^(\s*\$\(spellcasting:list\)\s*,\s*)1\s*$/.exec(r.supports ?? "");
      if (!m) return r;
      n++;
      return { ...r, supports: `${m[1]}$(spellcasting:slots)` };
    });
  }
  return n;
}

function plusTwoChoices(all: AElement[]): AElement[] {
  const out: AElement[] = [];
  const asi = all.filter((e) => e.type === "Ability Score Improvement");
  const ABIL = new Set(ABILITIES.map((a) => a.toLowerCase()));
  // The one ability a +1 option raises, or nothing when it does anything else.
  const plusOne = (e: AElement) => {
    const st = e.rules.filter((x) => x.kind === "stat");
    const r = st[0] as { name: string; value: string } | undefined;
    return st.length === 1 && e.rules.length === 1 && r && ABIL.has(r.name.toLowerCase()) && r.value === "1"
      ? r.name.toLowerCase()
      : undefined;
  };
  for (const el of all) {
    const text = el.description.replace(/<[^>]+>/g, " ");
    if (!/\bby 2,? or\b[^.]*\bby 1\b/i.test(text)) continue;
    el.rules = el.rules.map((r, i) => {
      if (r.kind !== "select" || r.type !== "Ability Score Improvement" || r.number !== 2) return r;
      const opts = asi.filter((e) => matchesSupports(e, r.supports));
      const abilities = [...new Set(opts.map(plusOne))];
      if (!opts.length || abilities.some((x) => !x)) return r;
      const key = `PLUS_TWO_${el.id}_${i}`.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
      const tag = `Plus two ${el.id} ${i}`,
        t2 = `${tag} +2`;
      const make = (suffix: string, name: string, text: string, rules: AElement["rules"]): AElement => ({
        id: `ID_INTERNAL_${key}_${suffix}`,
        name,
        type: "Ability Score Improvement",
        source: "Internal",
        supports: [tag],
        description: `<p>${text}</p>`,
        compendiumHidden: true,
        sheet: { display: false, descriptions: [] },
        setters: {},
        rules,
      });
      out.push(
        make("PLUS2", "+2 to one ability", "Increase one ability score by 2. You can't raise a score above 20 this way.", [
          { kind: "select", type: "Ability Score Improvement", name: `${r.name} +2`, supports: t2, number: 1 },
        ]),
        make("PLUS1", "+1 to two abilities", "Increase two different ability scores by 1. You can't raise a score above 20 this way.", [
          { ...r, name: `${r.name} +1` },
        ]),
        ...abilityOptions(t2, 2, key).filter((e) => abilities.includes(e.name.toLowerCase())),
      );
      return { ...r, supports: tag, number: 1 };
    });
  }
  return out;
}

/**
 * Some classes (the Eberron and Tasha's Artificer) ask for two "Ability Score Improvement, Class" picks, options the
 * original app made up itself. Such a choice becomes one pick of: +2 to one score, +1 to two scores, or a feat.
 * The element's rule is changed in place; the returned elements are the options.
 */
function classAsiChoices(all: AElement[]): AElement[] {
  const out: AElement[] = [];
  for (const el of all) {
    el.rules = el.rules.map((r) => {
      if (
        r.kind !== "select" ||
        r.type !== "Ability Score Improvement" ||
        !/^\s*ability score improvement\s*,\s*class\s*$/i.test(r.supports)
      )
        return r;
      if (all.some((e) => e.type === r.type && matchesSupports(e, r.supports))) return r;
      const tag = `Class ASI ${el.id} ${r.level ?? 0}`;
      const key = tag.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
      const make = (suffix: string, name: string, text: string, rules: AElement["rules"]): AElement => ({
        id: `ID_INTERNAL_${key}_${suffix}`,
        name,
        type: "Class Feature",
        source: "Internal",
        supports: [tag],
        description: `<p>${text}</p>`,
        compendiumHidden: true,
        sheet: { display: false, descriptions: [] },
        setters: {},
        rules,
      });
      const t2 = `Improvement ${key} +2`;
      const t1 = `Improvement ${key} +1`;
      out.push(
        make("PLUS2", "Ability Score Improvement (+2)", "Increase one ability score by 2. You can't raise a score above 20 this way.", [
          { kind: "select", type: "Ability Score Improvement", name: "Ability Score Improvement +2", supports: t2, number: 1 },
        ]),
        make(
          "PLUS1",
          "Ability Score Improvement (+1, +1)",
          "Increase two different ability scores by 1. You can't raise a score above 20 this way.",
          [{ kind: "select", type: "Ability Score Improvement", name: "Ability Score Improvement +1", supports: t1, number: 2 }],
        ),
        make("FEAT", "Feat", "Take a feat instead of increasing your ability scores.", [
          { kind: "select", type: "Feat", name: "Feat", supports: "", number: 1 },
        ]),
        ...abilityOptions(t2, 2, key),
        ...abilityOptions(t1, 1, key),
      );
      return { ...r, type: "Class Feature", supports: tag, number: 1 };
    });
  }
  return out;
}
