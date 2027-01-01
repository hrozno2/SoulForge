/**
 * A feature whose text states two limits: Boon of Recovery's Last Stand (once a long rest) and Recover Vitality (ten
 * dice a long rest), Light Bringer's sunlight (a long rest) and healing (a short one). The sheet kept one count for the
 * feature, so one of the two could not be marked as used. Nobody's data names the second limit, so it is read from the
 * feature's own text, one section at a time, for both content sets alike.
 *
 * Only a limit the text states for the feature itself counts: not a spell's casts without a slot (counted on the
 * spell), not one on a creature, not one limit worded twice, not an option that is an element with its own count.
 */
import { FREE_CAST, note, plain, readable, recoveryFromText, restKind, spellsCarryUses, textOf, usesFromText } from "./textMechanics";
import type { AElement, ARule } from "./types";

interface Section {
  /** The heading the section stands under ("Last Stand"), where the text has one. */
  heading?: string;
  text: string;
}
interface Limit {
  label: string;
  /** How many, as a stat formula. */
  count: string;
  rest: string;
}

/** "You can regain one expended Psionic Energy die, but you can't do so again until ...", beside the dice themselves. */
const REGAIN_ONE =
  /(?:In addition, )?[^.]*\byou can regain one expended [\w' ]+?(?:die|use|point),? but you can't do so again until [^.]*\./i;

/** The words that limit the feature's own use, as opposed to a rest that is only mentioned. */
const STATED =
  /\b(?:can't|cannot) (?:do so|use (?:it|this \w+)) again until you (?:finish|complete)\b|\byou must finish [^.]*\brest before you (?:can )?(?:do so|use (?:it|this \w+)) again\b|\bregain all (?:of )?(?:the |your )?expended\b|\bthen immediately loses its magic\b/i;
/** More of one limit at a later level: "twice between rests, and beginning at 18th level ... three times". */
const GROWS = /\b(?:twice|(?:two|three|four|five) times) (?:between|before) (?:a )?(?:(?:short|long) )?rests?\b/i;

/** The heading a block begins with: a heading of its own, or the bold words that open a paragraph or a list item. */
function headingOf(block: string): string | undefined {
  const m =
    /^<h\d[^>]*>([\s\S]*?)<\/h\d>/i.exec(block) ??
    /^(?:<(?:p|li)\b[^>]*>\s*)+(?:<(?:em|i)>\s*)?<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/i.exec(block);
  return m ? plain(m[1]).trim().replace(/[.:]$/, "") : undefined;
}

/** The text in its parts: what stands under each heading, and each paragraph before the first. */
export function sectionsOf(html: string): Section[] {
  const out: Section[] = [];
  let heading: string | undefined;
  for (const block of html.replace(/<table[\s\S]*?<\/table>/gi, " ").split(/(?=<(?:p|li|h\d)\b)/i)) {
    const text = plain(block).replace(/[‘’]/g, "'").trim();
    if (!text) continue;
    const opens = headingOf(block.trim());
    if (opens) {
      heading = opens;
      out.push({ heading, text });
    } else if (heading) out[out.length - 1].text += ` ${text}`;
    else out.push({ text });
  }
  return out.flatMap((s) => {
    const regain = REGAIN_ONE.exec(s.text)?.[0];
    return regain ? [{ ...s, text: s.text.replace(regain, " ") }, { text: regain }] : [s];
  });
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a limit is of, in a few words. */
function labelOf({ heading, text }: Section): string {
  if (heading) return heading;
  const regained = /\byou can regain one expended [\w' ]*?(die|use|point)\b/i.exec(text);
  if (regained) return `Regain a ${regained[1].toLowerCase()}`;
  const once = /\bonce you ((?!use\b|do\b)[a-z]+ [\w' ]+?)(?: with this (?:feature|trait|feat))?, you (?:can't|cannot|must)\b/i.exec(text);
  if (once) return capital(once[1]);
  const from = /\bas if you were in (the [\w' ]+ space)\b/i.exec(text);
  if (from) return `Cast from ${from[1]}`;
  if (/\bwithout (?:expending|using) a spell slot\b/i.test(text)) return "Cast without a slot";
  const pool = /\bregain all (?:of )?(?:the |your )?expended ([\w' ]*?dice)\b/i.exec(text);
  return pool ? capital(pool[1]) : "Other use";
}

/** The limits a feature's text states for the feature itself, in the text's order. */
function limitsOf(el: AElement, out: AElement[], others: (heading: string) => boolean): Limit[] {
  const sections = sectionsOf(textOf(el)).filter((s) => STATED.test(s.text) && !GROWS.test(s.text) && !(s.heading && others(s.heading)));
  if (sections.length < 2) return [];
  // A species' spells stand on the species, not on the trait that speaks of them.
  const casts =
    el.type === "Racial Trait" ||
    el.rules.some((r) => (r.kind === "grant" || r.kind === "select") && /^Spell$/.test(r.type)) ||
    spellsCarryUses(el, out);
  return sections.flatMap((s) => {
    const rest = casts && FREE_CAST.test(s.text) ? undefined : recoveryFromText(s.text);
    // "A number of times per day equal to your proficiency bonus" (Manifest Mind).
    return rest
      ? [{ label: labelOf(s), count: usesFromText(s.text.replace(/\btimes per day equal\b/gi, "times equal")) ?? "1", rest }]
      : [];
  });
}

/**
 * Gives each feature that states two limits its second counter (`sheet.more`), and names both. The count the sheet has
 * stays the main one, so nothing a saved character has spent changes its meaning: it is the limit of the same rest and
 * number, the first one where both are alike. A text whose limits do not fit that count is left as it is. Run once the
 * elements are complete. Returns how many it gave.
 */
export function applySecondLimits(out: AElement[]): number {
  let n = 0;
  const squash = (s: string) => s.replace(/[{}\s]/g, "").toLowerCase();
  let counted: Map<string, AElement[]> | undefined;
  for (const el of out) {
    const usage = el.sheet?.usage;
    if (!usage || !readable(el)) continue;
    const at = /^(.*?)\/([^/]*)$/.exec(usage);
    if (!at) continue;
    // An option the feature gives that is an element with its own count (Aurora's Telekinetic Movement).
    const others = (heading: string): boolean => {
      if (!counted) {
        counted = new Map();
        for (const o of out)
          if (o.sheet?.usage && readable(o)) counted.set(o.name.toLowerCase(), [...(counted.get(o.name.toLowerCase()) ?? []), o]);
      }
      return !!counted.get(heading.toLowerCase())?.some((o) => o !== el && o.source === el.source && o.origin === el.origin);
    };
    const limits = limitsOf(el, out, others);
    if (limits.length !== 2) continue;
    const stat = /^\{\{([^}]+)\}\}$/.exec(at[1])?.[1].toLowerCase();
    const own = stat && el.rules.find((r) => r.kind === "stat" && r.name.toLowerCase() === stat && r.level === undefined);
    const count = squash(own && own.kind === "stat" ? String(own.value) : at[1]);
    const same = limits.filter((l) => restKind(`/${l.rest}`) === restKind(`/${at[2]}`));
    // The number beside the rest, where several limits share the rest; alone on its rest, a limit is the count's even
    // where the two word the number differently ("{{amount}}d{{size}}").
    const main = same.find((l) => squash(l.count) === count) ?? (same.length === 1 ? same[0] : undefined);
    note("a second limit of one feature", el, !!main);
    if (!main) continue;
    const second = limits.find((l) => l !== main)!;
    let number = second.count;
    if (!/^\d+$/.test(number)) {
      const name = `${el.id.toLowerCase()}:uses:2`;
      if (!el.rules.some((r) => r.kind === "stat" && r.name === name))
        el.rules = [...el.rules, { kind: "stat", name, value: number, bonus: "text uses" } as ARule];
      number = `{{${name}}}`;
    }
    el.sheet = { ...el.sheet!, usageLabel: main.label, more: [{ label: second.label, usage: `${number}/${second.rest}` }] };
    n++;
  }
  return n;
}
