/**
 * What a library card shows of a character: what it is and its main numbers. Worked out from the rules content, and
 * kept with the saved record (Chris 2026-11-28), so that a character whose content is no longer loaded (Aurora's, or
 * a book that was removed) still shows what it was when it was last saved instead of going dark.
 */
import type { AbilityId, Character } from "./character";
import { characterRules, type Edition } from "./edition";
import { resolve, type Resolved } from "./engine";
import { keptMatters } from "./keptContent";
import type { ARegistry } from "./registry";
import { buildSheet } from "./sheet";

export interface CardFacts {
  classes: string;
  firstClass: string;
  species: string;
  background: string;
  level: number;
  hp: number;
  ac: number;
  speed: number;
  abilities: { id: AbilityId; score: number; mod: number }[];
  /** The rules the character plays by, for what exhaustion does to the hit points shown. */
  rules?: Edition;
  /** Everything the character names was there from its own books, none of it as the free rules have it. */
  whole?: boolean;
}

/** Which of a character's species, background and classes the loaded content lacks, in words. */
export function missingContent(ch: Character, reg: ARegistry): string[] {
  const out: string[] = [];
  if (ch.race && !reg.get(ch.race)) out.push("its species");
  if (ch.background && !reg.get(ch.background)) out.push("its background");
  if (ch.classes.some((c) => !reg.get(c.classId))) out.push(ch.classes.length > 1 ? "a class" : "its class");
  return out;
}

/**
 * The card's facts, or null where they cannot be worked out: a species, background or class is not in this content
 * (the numbers would be wrong: "?" and "HP 0 / -1" before), or the character does not resolve.
 */
export function cardFacts(ch: Character, reg: ARegistry, resolved?: Resolved): CardFacts | null {
  if (missingContent(ch, reg).length) return null;
  try {
    const r = resolved ?? resolve(ch, reg);
    const sh = buildSheet(r);
    const name = (id?: string) => (id ? reg.get(id)?.name : undefined);
    return {
      classes: ch.classes.map((k) => `${name(k.classId) ?? "?"} ${k.level}`).join(" / "),
      firstClass: name(ch.classes[0]?.classId) ?? "",
      species: name(ch.race) ?? "",
      background: name(ch.background) ?? "",
      level: r.totalLevel,
      hp: sh.hp,
      ac: sh.ac.value,
      speed: sh.speed,
      abilities: sh.abilities.map((a) => ({ id: a.id, score: a.score, mod: a.mod })),
      rules: characterRules(reg.get(ch.classes[0]?.classId ?? "")),
      whole: keptMatters(ch, reg) === "",
    };
  } catch {
    return null;
  }
}

/**
 * The facts a card shows. As last saved, where the loaded content has lost something the character names (a book was
 * removed: its subclass or feat silently counted for nothing), or has it only as the free rules do while it was saved
 * with the books themselves; else worked out on the loaded content (or on `readReg`, what the character was built on).
 */
export function shownCardFacts(ch: Character, reg: ARegistry | undefined, readReg: ARegistry | undefined, card: unknown): CardFacts | null {
  const kept = keptCardFacts(card);
  if (reg && kept) {
    const lacks = keptMatters(ch, reg);
    if (lacks && (lacks !== "free rules" || kept.whole)) return kept;
  }
  return (reg ? (cardFacts(ch, reg) ?? (readReg ? cardFacts(ch, readReg) : null)) : null) ?? kept;
}

/** A kept record's facts, if they are whole: a hand-edited or older file is not trusted to be. */
export function keptCardFacts(v: unknown): CardFacts | null {
  const c = v as CardFacts | undefined;
  if (!c || typeof c !== "object") return null;
  const num = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  const str = (s: unknown) => typeof s === "string";
  if (![c.classes, c.firstClass, c.species, c.background].every(str)) return null;
  if (![c.level, c.hp, c.ac, c.speed].every(num)) return null;
  if (!Array.isArray(c.abilities) || !c.abilities.every((a) => a && str(a.id) && num(a.score) && num(a.mod))) return null;
  return c;
}
