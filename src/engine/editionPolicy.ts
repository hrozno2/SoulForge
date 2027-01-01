/**
 * The edition rule for choices (docs/ENGINE-PLAN.md, edition handling). A choice belongs to the edition of its owner,
 * or of the class, species or background it comes from when the owner is an internal or neutral entry. Then:
 * 1. Versions: where an option exists in the choice's edition, only that version is offered (Fireball, Careful
 *    Spell, Commander's Strike, the Champion, a familiar's Cat).
 * 2. No forward mixing: a 2014 choice offers no option that exists only in the 2024 rules; they did not exist yet.
 * 3. Backward mixing is allowed: a 2024 choice may take a 2014-only option, as the 2024 Player's Handbook allows older
 *    content. (The Legacy content filter can still hide it from lists.)
 * Edition-neutral options (skills, languages, tools, sizes, internal entries) are never touched. A pick already made
 * that the rule leaves out stays visible and is marked as against the rules.
 */
import { BACKGROUND_2024_ID } from "./backgroundOptions";
import type { AElement } from "../aurora/types";
import type { Character } from "../aurora/character";
import type { ARegistry } from "../aurora/registry";
import { isModern } from "../aurora/edition";
import { filterNeutral } from "../aurora/books";
import { ONCE_EACH } from "./replace";

export type Ed = "2014" | "2024" | "none";

const ED = new WeakMap<object, Ed>();
/**
 * The converter's own entries for a score increase ("Ability Score Improvement" as the other pick of a 2014 class's
 * "improvement or feat"). They are no book's: on all the content their source says so, in the free rules both
 * bundles carry them under one ID with the bundle's label, and the copy read last (2024) was then left out of every
 * 2014 choice. A 2014 class on the free rules could take no score increase at all (play-test, 2026-12-04).
 */
const OWN_ENTRY = /^ID_5ET_ASI_/;
export function editionOfElement(e: Pick<AElement, "id" | "source" | "type">): Ed {
  let v = ED.get(e);
  if (v === undefined) {
    v =
      filterNeutral(e.type, e.source) || OWN_ENTRY.test(e.id) || /^(Grants|Information|Rule|Item|Weapon|Armor)$/.test(e.type)
        ? "none"
        : isModern(e)
          ? "2024"
          : "2014";
    ED.set(e, v);
  }
  return v;
}

/**
 * The edition a choice belongs to: that of the class, species or background it comes from, the rules the character
 * is built under there (a 2014 subclass on a 2024 class chooses under the 2024 rules: Aurora gives it 2024 options for
 * that case); the owner's own edition only when the root has none (a feat added on its own).
 */
export function choiceEdition(owner: AElement, root: string, ch: Character, reg: ARegistry): Ed {
  const rootId = root.startsWith("class:") ? root.slice(6) : root === "race" ? ch.race : root === "background" ? ch.background : undefined;
  const el = rootId ? reg.get(rootId) : undefined;
  const fromRoot = el ? editionOfElement(el) : "none";
  // A 2014 background taken with the 2024 rules (backgroundOptions.ts) chooses under them: its origin feat is a 2024
  // one, and its own 2014 options stay (a 2024 choice keeps options that have no 2024 version).
  if (root === "background" && fromRoot === "2014" && Object.values(ch.selections).some((ids) => ids.includes(BACKGROUND_2024_ID)))
    return "2024";
  // A 2024 element taken under a 2014 background (Aurora's "Origin Feat" variant feature, written for 2014
  // backgrounds) makes its own choices under its rules: the origin feat is a 2024 one.
  if (root === "background" && fromRoot === "2014" && editionOfElement(owner) === "2024") return "2024";
  return fromRoot !== "none" ? fromRoot : editionOfElement(owner);
}

/**
 * Options written to be offered in a choice of the other edition: a background feature (Aurora's 2024 "Origin Feat"
 * as a 2014 background's variant feature). The one place the policy, the rules check and the edition gate read it.
 */
export const offeredAcrossEditions = (o: AElement) => o.type === "Background Feature";

const versionName = (n: string) =>
  n
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/\s*\((?:20\d\d|legacy|2014|2024)\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

/** A Fighting Style, as either provider and either edition tags it: a feature's option in 2014, a feat in 2024. */
const isStyle = (e: AElement) =>
  (e.type === "Feat" || ONCE_EACH.test(e.type)) && e.supports.some((t) => /^(?:category FS\b.*|opt-FS:.*|fighting style)$/i.test(t));
const styleName = (e: AElement) => versionName(e.name).replace(/^fighting style:\s*/, "");
/** An option the rules let a character take again: marked so, or by its own sentence (the 2024 Agonizing Blast). */
const mayRepeat = (e: AElement) =>
  e.setters["allow duplicate"]?.value === "true" || /(?:gain|take|choose|select|learn) this \w+ more than once/i.test(e.description ?? "");
/**
 * Two elements that are one option in two versions, so a character has one of them: Archery as the 2014 Fighter's
 * option and as the 2024 feat, Devil's Sight of both Player's Handbooks. PHB 2014 p.72: "You can't take a Fighting
 * Style option more than once, even if you later get to choose again". The ids differ, and for a style the types do
 * too, so nothing closed the second one and an archer of two classes had +4 (full check 2026-12-25). Two feats are
 * compared by name elsewhere ("Same feat twice").
 */
export function sameOption(a: AElement, b: AElement): boolean {
  if (a.id === b.id || (a.type === "Feat" && b.type === "Feat")) return false;
  if (isStyle(a) && isStyle(b)) return styleName(a) === styleName(b);
  if (a.type !== b.type || !ONCE_EACH.test(a.type) || versionName(a.name) !== versionName(b.name)) return false;
  const [x, y] = [editionOfElement(a), editionOfElement(b)];
  return x !== "none" && y !== "none" && x !== y && !mayRepeat(a) && !mayRepeat(b);
}

/**
 * A named option of one feature under two ids: the 2014 and the 2024 Elemental Adept each have a Fire of their own, and
 * "each time you do so, you must choose a different damage type". The same feat's same choice, by name. Only a feat's:
 * a 2014 Rogue's Expertise at 1st and at 6th level each offer "two skills", and taking that twice is right. Its other
 * set gives expertise with thieves' tools, which is had once: at 6th level it asks "two more of your proficiencies".
 */
export function sameTraining(
  a: { rule: { type: string; name: string }; owner: AElement },
  x: AElement | undefined,
  b: { rule: { type: string; name: string }; owner: AElement },
  y: AElement | undefined,
): boolean {
  if (!x || !y || x.type !== "Training Option" || y.type !== "Training Option") return false;
  if (x.id === y.id) return true;
  const toolExpertise = (e: AElement) => e.rules.flatMap((r) => (r.kind === "grant" && /^ID_5ET_EXPERTISE_TOOL_/.test(r.id) ? [r.id] : []));
  const mine = toolExpertise(x);
  if (mine.length && toolExpertise(y).some((id) => mine.includes(id))) return true;
  const feats = a.owner.type === "Feat" && b.owner.type === "Feat" && a.owner.id !== b.owner.id && a.owner.name === b.owner.name;
  return feats && x.name === y.name && a.rule.name === b.rule.name;
}

/** The versions a registry has of the 2024 rules, by type and name; counted again when content is added. */
const modernNames = new WeakMap<ARegistry, { size: number; names: Set<string> }>();
function has2024Version(reg: ARegistry, o: AElement): boolean {
  let at = modernNames.get(reg);
  if (!at || at.size !== reg.size) {
    const names = new Set<string>();
    for (const e of reg.all()) if (editionOfElement(e) === "2024") names.add(`${e.type}|${versionName(e.name)}`);
    modernNames.set(reg, (at = { size: reg.size, names }));
  }
  return at.names.has(`${o.type}|${versionName(o.name)}`);
}

/**
 * A choice's default in the choice's own edition: Aurora gives both Sorcerers one choice with Tasha's Summon Construct as
 * its default, and a 2024 choice holds no 2014 spell that has a 2024 version. The default itself where it has none.
 */
export function defaultIn(reg: ARegistry, id: string, ed: Ed): string {
  const el = reg.get(id);
  if (!el || ed === "none") return id;
  const own = editionOfElement(el);
  if (own === "none" || own === ed) return id;
  return (
    reg.ofType(el.type).find((e) => editionOfElement(e) === ed && !e.compendiumHidden && versionName(e.name) === versionName(el.name))
      ?.id ?? id
  );
}

/**
 * The options a choice of edition `ed` offers, and the picks already made that the rule leaves out. With `reg`, a 2014
 * spell whose 2024 version the content has is no option of a 2024 choice, though the 2024 one is not among the options
 * itself: the 2024 Dancing Lights is an Illusion, and an Evoker was offered the 2014 one, an Evocation (2026-12-25).
 * Not one of the ids the choice itself names (`named`): Rune Shaper's list is thirteen 2014 spells, and a 2024
 * character was left with none.
 */
export function byEdition<T extends AElement>(
  options: T[],
  ed: Ed,
  chosen: string[],
  reg?: ARegistry,
  named?: Set<string>,
): { options: T[]; outOfEdition: Set<string> } {
  const outOfEdition = new Set<string>();
  if (ed === "none") return { options, outOfEdition };
  const inEdition = new Set(options.filter((o) => editionOfElement(o) === ed).map((o) => `${o.type}|${versionName(o.name)}`));
  const keep = options.filter((o) => {
    const oe = editionOfElement(o);
    if (oe === "none" || oe === ed) return true;
    if (offeredAcrossEditions(o)) return true;
    const ok =
      !inEdition.has(`${o.type}|${versionName(o.name)}`) &&
      ed === "2024" &&
      !(reg && o.type === "Spell" && !named?.has(o.id) && has2024Version(reg, o));
    if (!ok && chosen.includes(o.id)) {
      outOfEdition.add(o.id);
      return true;
    }
    return ok;
  });
  return { options: keep, outOfEdition };
}

const ABILITY_STATS = new Set(["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]);
const SPECIES_TYPES = /^(Race|Sub Race|Race Variant|Racial Trait)$/;

/**
 * Edition rules applied to the content when it loads. Under the 2024 rules a species gives no ability score
 * increase; the background does (PHB 2024, Character Origins). Content that bridges the editions by letting a 2024
 * species raise scores when the background does not (Aurora's "Ability Score Improvement Option") loses that choice.
 * Returns the ids changed.
 */
export function applyEditionPolicy(byId: Map<string, AElement>): string[] {
  const changed: string[] = [];
  for (const el of byId.values()) {
    if (!SPECIES_TYPES.test(el.type) || editionOfElement(el) !== "2024") continue;
    const rules = el.rules.filter(
      (r) =>
        !(
          (r.kind === "select" && r.type === "Ability Score Improvement") ||
          (r.kind === "stat" && ABILITY_STATS.has(r.name.toLowerCase()))
        ),
    );
    if (rules.length !== el.rules.length) {
      el.rules = rules;
      changed.push(el.id);
    }
  }
  return changed;
}
