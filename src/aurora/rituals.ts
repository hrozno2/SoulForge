/**
 * Which of a character's spells can be cast as a ritual, without a spell slot, and how (audit 2026-12-24, finding 73).
 * - The 2024 rules: any prepared spell with the Ritual tag (PHB 2024, "Casting without Slots").
 * - The 2014 rules: "To cast a spell as a ritual, a spellcaster must have a feature that grants the ability to do so"
 *   (PHB p.202): the class's Ritual Casting (Bard, Cleric, Druid, Wizard, Artificer), a feat's ritual book, or a
 *   feature that names the spell. A Sorcerer, Paladin or Ranger has none.
 * - Some spells are cast only as rituals: a 2014 ritual book, the Book of Ancient Secrets, a barbarian's Commune with
 *   Nature.
 * - A Wizard casts a ritual from the spellbook without having it prepared (both editions).
 * Read from the text of the features the character has, so it holds for every provider's content.
 */
import type { Resolved, SpellPick } from "./engine";
import type { CastingLine } from "./sheet";
import { characterRules, isModern } from "./edition";

export type RitualUse = "also" | "only";

const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase();

interface RitualRules {
  /** Classes whose spells can be cast as rituals, lower case. */
  classes: Set<string>;
  /** Those whose spells need only be in the spellbook. */
  books: Set<string>;
  /** Sentences that let a spell they name be cast as a ritual. */
  named: string[];
  /** Elements whose own spells are all cast as rituals and not otherwise, by id and casting name. */
  only: Set<string>;
}

const READ = new WeakMap<Resolved, RitualRules>();
function ritualRules(r: Resolved): RitualRules {
  let out = READ.get(r);
  if (out) return out;
  out = { classes: new Set(), books: new Set(), named: [], only: new Set() };
  for (const a of r.active) {
    if (/^(Spell|Item|Weapon|Armor|Magic Item|Companion)$/.test(a.el.type) || !/ritual/i.test(a.el.description)) continue;
    const text = plain(a.el.description);
    const rootClass = a.root.startsWith("class:") ? r.reg.get(a.root.slice(6))?.name.toLowerCase() : undefined;
    for (const m of text.matchAll(/\bcast (?:an?|any) ((?:\w+ )?)spell(?: you know)? as a ritual if ([^.]*)/g)) {
      const cls = m[1].trim() || rootClass;
      if (!cls) continue;
      out.classes.add(cls);
      if (/\bspellbook\b/.test(m[2])) out.books.add(cls);
    }
    if (/\bspells that you can cast as rituals\b|\bcast the chosen spells as rituals\b/.test(text)) {
      out.only.add(a.el.id);
      if (a.el.spellcasting?.name) out.only.add(a.el.spellcasting.name);
    }
    for (const s of text.split(/(?<=\.)\s/)) if (/\bspells?\b.*\bas (?:a ritual|rituals)\b/.test(s)) out.named.push(s);
  }
  READ.set(r, out);
  return out;
}

/** How this spell of the line can be cast as a ritual: beside its ordinary casting, only so, or not at all. */
export function ritualUse(r: Resolved, line: Pick<CastingLine, "name">, pick: SpellPick): RitualUse | undefined {
  const el = r.reg.get(pick.id);
  if (!el || el.setters.isRitual?.value !== "true") return undefined;
  const rules = ritualRules(r);
  if (rules.only.has(pick.from ?? "") || rules.only.has(line.name)) return "only";
  const name = plain(el.name).trim();
  const said = rules.named.filter((s) => s.includes(name));
  // "but only as a ritual": the barbarian's, whose line has no other use for it.
  if (said.some((s) => /\bbut only as (?:a ritual|rituals)\b/.test(s)) && !classOf(r, line.name)) return "only";
  const cls = classOf(r, line.name);
  const modern = cls ? isModern(cls) : characterRules(r.reg.get(r.character.classes[0]?.classId ?? "")) === "2024";
  if (modern || rules.classes.has(line.name.toLowerCase()) || said.length) return "also";
  return undefined;
}

const classOf = (r: Resolved, name: string) =>
  r.character.classes.map((c) => r.reg.get(c.classId)).find((e) => e?.name.toLowerCase() === name.toLowerCase());

/** The spellbook's ritual spells that are not prepared: a Wizard casts them all the same, as rituals. */
export function bookRituals(r: Resolved, line: CastingLine): SpellPick[] {
  if (!line.prepare || !ritualRules(r).books.has(line.name.toLowerCase())) return [];
  return line.spells.filter((p) => !p.prepared && !p.onlyPrepared && r.reg.get(p.id)?.setters.isRitual?.value === "true");
}
