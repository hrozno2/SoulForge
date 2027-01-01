/**
 * The timeline resolver (docs/ENGINE-PLAN.md, 3.4): the character is built the way the rules build it, one level at
 * a time in the order the classes were taken, and each choice is judged against the character as it was when the
 * choice was made. It returns the same `Resolved` shape as the old resolver, so the sheet, the checker and the UI
 * can use either, and the two can be compared on every saved character.
 *
 * What it fixes by construction, not by more passes:
 * - No pass limit. Each level settles on its own, starting from the previous level's state, and a requirement
 *   loop that never settles is reported as a finding instead of being cut off.
 * - No future knowledge. An ASI from level 8 cannot make a level-4 feat legal; a feature gained at level 14 cannot
 *   block or allow a choice made at level 4. The state of each level is computed, not approximated.
 * - Character level and class level are separate in requirements (requirements.ts).
 */
import { makeCtx, resolveSupports, sharedSlotLevel, walk, type Pass, type Resolved, type SelectSlot } from "../aurora/engine";
import { explainUnmet, meets } from "../aurora/requirements";
import { totalLevel, type Character } from "../aurora/character";
import type { ARegistry } from "../aurora/registry";
import type { AElement } from "../aurora/types";
import { HAD_ONCE, ONCE_EACH, replaceable } from "./replace";
import { byEdition, choiceEdition, defaultIn, sameOption, sameTraining } from "./editionPolicy";
import { sameFeat } from "./featVersions";
import { bookKey } from "../aurora/books";
import { bearerKey } from "../aurora/bearer";

export interface LevelState {
  /** Character level after this step (0 for a character without a class). */
  level: number;
  pass: Pass;
}

export interface TimelineResolved extends Resolved {
  /** The settled state after each character level, in order. */
  timeline: LevelState[];
  /** Problems the resolver itself found (a requirement loop that does not settle). */
  findings: string[];
}

const lc = (s: string) => s.toLowerCase();

/** The character as it stood at character level `n`: classes filled in the order they were taken. */
export function atLevel(ch: Character, n: number): Character {
  let left = n;
  const classes = [];
  for (const c of ch.classes) {
    if (left <= 0) break;
    const take = Math.min(c.level, left);
    classes.push({ ...c, level: take });
    left -= take;
  }
  return { ...ch, classes };
}

/**
 * Walks one level until it settles. The previous level's state is the starting point, so a level usually settles in
 * one or two walks. A state seen before means a loop (two requirements that switch each other off); it is reported.
 */
function settle(ch: Character, reg: ARegistry, seed: Pass | null, findings: string[], level: number): Pass {
  let pass = walk(ch, reg, seed);
  const seen = new Set([pass.signature]);
  for (let i = 0; i < 64; i++) {
    const next = walk(ch, reg, pass);
    if (next.signature === pass.signature) return next;
    if (seen.has(next.signature)) {
      const a = new Set(pass.ids);
      const flipping = [...next.ids].filter((id) => !a.has(id)).concat([...a].filter((id) => !next.ids.has(id)));
      findings.push(`Level ${level}: requirements switch each other on and off (${flipping.slice(0, 6).join(", ")})`);
      return next;
    }
    seen.add(next.signature);
    pass = next;
  }
  findings.push(`Level ${level}: did not settle after 64 walks`);
  return pass;
}

/**
 * Settled levels, reused between calls (the UI resolves on every click). A level's result depends on the character
 * apart from its choices, on the level before it, and on the choices that level read; a change at level 10 leaves
 * levels 1 to 9 untouched. Entries are per content registry.
 */
interface Cached {
  used: [string, string][];
  pass: Pass;
  findings: string[];
}
const CACHE = new WeakMap<ARegistry, Map<string, Cached[]>>();
const CACHE_LIMIT = 400;

/** Forgets the settled levels kept for a registry (tests compare a kept resolve with a fresh one). */
export function clearTimelineCache(reg: ARegistry): void {
  CACHE.delete(reg);
}

// The character's details are no part of the key (editing a backstory resolves nothing anew) but for the alignment and
// the faith, as far as an item's bonus can ask for them (bearer.ts).
function settleCached(chN: Character, reg: ARegistry, seed: Pass | null, findings: string[], level: number): Pass {
  const byKey = CACHE.get(reg) ?? CACHE.set(reg, new Map()).get(reg)!;
  const key = `${JSON.stringify({ ...chN, selections: undefined, play: undefined, info: undefined, notes: undefined, portrait: undefined })}\u0000${JSON.stringify(bearerKey(chN))}\u0000${seed?.signature ?? ""}`;
  const sel = (k: string) => JSON.stringify(chN.selections[k] ?? null);
  const hit = byKey.get(key)?.find((c) => c.used.every(([k, v]) => sel(k) === v));
  if (hit) {
    findings.push(...hit.findings);
    return hit.pass;
  }
  const own: string[] = [];
  const pass = settle(chN, reg, seed, own, level);
  findings.push(...own);
  const list = byKey.get(key) ?? [];
  // What a choice read, its other form's picks included (selections.ts, picksOfOtherForm).
  const read = pass.rawSlots.flatMap((r) => (r.otherKey ? [r.key, r.otherKey] : [r.key]));
  list.unshift({ used: read.map((k) => [k, sel(k)]), pass, findings: own });
  byKey.set(key, list.slice(0, 4));
  if (byKey.size > CACHE_LIMIT) byKey.delete(byKey.keys().next().value!);
  return pass;
}

/** One element of one book, whichever provider has it: type, name and book. */
const TWIN = new WeakMap<object, string>();
export const twinKey = (e: { type: string; name: string; source: string }) => {
  let k = TWIN.get(e);
  if (k === undefined)
    TWIN.set(e, (k = `${e.type}|${e.name.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim()}|${bookKey(e.source ?? "")}`));
  return k;
};

/** Options without the second provider's copy of an element the primary provider has (Aurora's, then 5e.tools'). */
function primaryOptions<T extends { id: string; type: string; name: string; source: string; origin?: string }>(
  options: T[],
  chosen: string[],
): T[] {
  if (!options.some((e) => e.origin === "5etools")) return options;
  const primary = new Set(options.filter((e) => e.origin !== "5etools").map(twinKey));
  return options.filter((e) => e.origin !== "5etools" || chosen.includes(e.id) || !primary.has(twinKey(e)));
}

/** The kept options per registry and (kind, filter, edition, books): they do not depend on the character's picks. */
const OPTIONS = new WeakMap<ARegistry, Map<string, { kept: AElement[]; keptIds: Set<string>; primary: Set<string> }>>();
function optionsFor(
  reg: ARegistry,
  type: string,
  filter: string,
  ed: string,
  books: string,
  build: () => { kept: AElement[]; primary: Set<string> },
) {
  const byReg = OPTIONS.get(reg) ?? OPTIONS.set(reg, new Map()).get(reg)!;
  const key = `${type}\u0000${filter}\u0000${ed}\u0000${books}`;
  let hit = byReg.get(key);
  if (!hit) {
    const b = build();
    hit = { ...b, keptIds: new Set(b.kept.map((e) => e.id)) };
    byReg.set(key, hit);
  }
  return hit;
}

/**
 * A plain ability increase ("+1 Wisdom"): any number of features may give the same one, and each of them counts. Every
 * other option is had once. (A level's whole improvement, which asks for its increases, is not one.)
 */
export const isIncrease = (el?: AElement): boolean =>
  !!el &&
  /^ability score (improvement|increase)$/i.test(el.type) &&
  el.rules.some((x) => x.kind === "stat") &&
  el.rules.every((x) => x.kind === "stat");

/** The ability an option names, as three letters: "+1 Wisdom" (ID_5ET_ASIONE_1_wis), a saving throw's (ID_5ET_SAVE_WISDOM). */
export const abilityKey = (id: string): string | undefined =>
  (/^ID_5ET_ASIONE_\d_(\w+)$/.exec(id)?.[1] ?? /^ID_5ET_SAVE_(\w+)$/.exec(id)?.[1])?.slice(0, 3).toLowerCase();

/** Tasha's "Customized Ability Score Increases" (5e.tools content): the species' increases go where the player says. */
const CUSTOM_ORIGIN_ASI = "ID_5ET_OPTION_TCE_CUSTOMIZED_ABILITY_SCORE_INCREASES";

/** An increase a species or its subrace gives, which Tasha's option moves. */
const speciesIncrease = (s: Pick<SelectSlot, "rule" | "owner" | "root">) =>
  s.root === "race" &&
  /^(Race|Sub Race|Race Variant)$/.test(s.owner.type) &&
  s.rule.type === "Ability Score Improvement" &&
  /^5et asi one\b/i.test(s.rule.supports);

/**
 * The choices of single increases that are one improvement together, so each raises a different ability: the slots
 * of one owner at one level (+2 to one score and +1 to another), and, with Tasha's customized origin, every increase
 * of the species and its subrace together (TCE p.8: "If you gain more than one increase, you can't apply those
 * increases to the same ability score"; a mountain dwarf's two +2 both went to Strength).
 */
export function increaseGroups<T extends Pick<SelectSlot, "rule" | "owner" | "root" | "ownerLevel">>(slots: T[], ids: Set<string>): T[][] {
  const groups = new Map<string, T[]>();
  const origin = ids.has(CUSTOM_ORIGIN_ASI);
  for (const s of slots)
    if (s.rule.type === "Ability Score Improvement" && /^5et asi one\b/i.test(s.rule.supports)) {
      const k = origin && speciesIncrease(s) ? "species" : `${s.owner.id}|${s.root}|${s.ownerLevel}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
    }
  return [...groups.values()];
}

export function resolveTimeline(ch: Character, reg: ARegistry): TimelineResolved {
  const findings: string[] = [];
  const total = totalLevel(ch);
  const timeline: LevelState[] = [];
  let seed: Pass | null = null;
  for (let n = total === 0 ? 0 : 1; n <= total; n++) {
    const pass = settleCached(atLevel(ch, n), reg, seed, findings, n);
    timeline.push({ level: n, pass });
    seed = pass;
  }
  const final = timeline[timeline.length - 1].pass;
  // Statistics that refer to each other (src/aurora/stats.ts): each has one value whoever asks, and the loop is said.
  for (const loop of final.stats.cycles) findings.push(`Statistics refer to each other: ${loop}`);

  // Each choice belongs to the first level at which it opened, and is judged against that level's state.
  const openedAt = new Map<string, LevelState>();
  for (const st of timeline) for (const s of st.pass.rawSlots) if (!openedAt.has(s.key)) openedAt.set(s.key, st);

  const restricted = new Set(ch.sources.map(bookKey));
  const restrictedKey = [...restricted].sort().join("|");
  // Feats had, by twin key and provider: the same feat from the other provider counts as had, but a provider's own
  // copies of one feat (Aurora's Ability Score Improvement, _2, _3, taken again by design) do not block each other.
  const featsHad = new Map<string, Set<boolean>>();
  for (const a of final.active)
    if (a.el.type === "Feat")
      (featsHad.get(twinKey(a.el)) ?? featsHad.set(twinKey(a.el), new Set()).get(twinKey(a.el))!).add(a.el.origin === "5etools");
  const hadAsTwin = (e: { type: string; name: string; source: string; origin?: string }) =>
    featsHad.get(twinKey(e))?.has(e.origin !== "5etools") ?? false;
  const shared = sharedSlotLevel(final);
  // Where each option of a feature is picked: one taken in another choice is not offered again (HAD_ONCE).
  const pickedBy = new Map<string, Set<string>>();
  for (const s of final.rawSlots)
    if (HAD_ONCE.test(s.rule.type)) for (const id of s.chosen) (pickedBy.get(id) ?? pickedBy.set(id, new Set()).get(id)!).add(s.key);
  const pickedIn = (id: string, notKey: string) => [...(pickedBy.get(id) ?? [])].some((k) => k !== notKey);
  // The same option in the other edition's version, picked in another choice (a 2024 Fighting Style is a feat).
  const optionPicks = final.rawSlots
    .filter((s) => ONCE_EACH.test(s.rule.type) || s.rule.type === "Feat")
    .flatMap((s) => s.chosen.map((id) => ({ key: s.key, el: reg.get(id) })))
    .filter((p): p is { key: string; el: AElement } => !!p.el);
  const trainings = final.rawSlots.filter((s) => s.rule.type === "Training Option" && s.chosen.length);
  // The spells of a spellbook, by its spellcasting: what the class's own spell choices hold (its picks at each level;
  // not a choice made among the spellbook's spells, nor one whose spells are always prepared), a spell a feature of the
  // class writes into it (Undead Thralls: animate dead), and a spell added by hand that its list has (one copied into
  // the book).
  const books = new Map<string, Set<string>>();
  const spellbook = (casting: string | undefined): Set<string> => {
    const key = lc(casting ?? "");
    let book = books.get(key);
    if (!book) {
      book = new Set(
        final.rawSlots
          .filter((o) => o.rule.type === "Spell" && !o.rule.inSpellbook && !o.rule.prepared && lc(o.rule.spellcasting ?? "") === key)
          .flatMap((o) => o.chosen),
      );
      const owner = final.spellcasting.get(key)?.owner;
      for (const a of final.active)
        if (owner && a.root === `class:${owner}`)
          for (const r of a.el.rules)
            if (r.kind === "grant" && r.toSpellbook && final.spellPicks.some((p) => p.id === r.id && p.from === a.el.id)) book.add(r.id);
      const lists = (final.spellcasting.get(key)?.lists ?? []).map(lc);
      for (const id of ch.extras ?? []) {
        const el = reg.get(id);
        if (el?.type === "Spell" && el.supports.some((t) => lists.includes(lc(t)))) book.add(id);
      }
      books.set(key, book);
    }
    return book;
  };
  const slots: SelectSlot[] = final.rawSlots.map((s) => {
    if (s.rule.type === "List") return { ...s, options: [], blocked: new Set<string>(), filter: "", listItems: s.rule.items ?? [] };
    const st = openedAt.get(s.key) ?? timeline[timeline.length - 1];
    const then = st.pass;
    const thenSlot = then.rawSlots.find((x) => x.key === s.key) ?? s;
    // A choice the rules let the character change later (spells known, invocations...) may hold what the current
    // level allows; anything else must have been legal when it was made.
    const changeable = replaceable(s);
    const asked = resolveSupports(s.rule.supports, s.rule.spellcasting, changeable ? final : then, shared);
    // With Tasha's customized origin an increase the species lets the player place goes to any score too (TCE p.8: "you
    // can change it to an ability score of your choice"): the Half-Elf's +1s exclude Charisma only because its +2 is
    // there. The same choice, so what is picked in it stays; two on one score are closed below (increaseGroups).
    const filter = final.ids.has(CUSTOM_ORIGIN_ASI) && speciesIncrease(s) ? asked.replace(/,\([A-Z]{3}(?:\|\|[A-Z]{3})*\)$/, "") : asked;
    // The options for this kind, filter, edition and book restriction, the same on every resolve, so kept: one
    // option per element of one book (the primary provider's, as in the lists), and the edition rule (the choice's own
    // edition's version of each option; no 2024-only option in a 2014 choice). Picks already made are added back;
    // one the edition rule leaves out is marked against the rules.
    const ed = choiceEdition(s.owner, s.root, ch, reg);
    const all = reg.find(s.rule.type, filter);
    const base = optionsFor(reg, s.rule.type, filter, ed, restrictedKey, () => {
      const inBooks = restricted.size ? all.filter((e) => !e.source || restricted.has(bookKey(e.source))) : all;
      const primary = primaryOptions(inBooks, []);
      return {
        kept: byEdition(primary, ed, [], reg, new Set(filter.split(/[^\w-]+/))).options,
        primary: new Set(primary.map((e) => e.id)),
      };
    });
    let options = base.kept;
    // What the content presets is always among the choice's options, in the choice's edition: Aurora names Tasha's Summon
    // Construct for both Sorcerers, and its 2024 version carries none of the tags the choice filters by.
    const preset = s.rule.default ? reg.get(defaultIn(reg, s.rule.default, ed)) : undefined;
    if (preset && preset.id !== s.rule.default && !base.keptIds.has(preset.id) && all.some((e) => e.id === s.rule.default))
      options = [...options, preset];
    const edition = { outOfEdition: new Set<string>() };
    if (s.chosen.some((id) => !base.keptIds.has(id))) {
      const extra = all.filter((e) => s.chosen.includes(e.id) && !base.keptIds.has(e.id));
      for (const e of extra) if (base.primary.has(e.id)) edition.outOfEdition.add(e.id);
      options = [...options, ...extra];
    }
    const ctx = makeCtx(then, thenSlot.ownerLevel, atLevel(ch, st.level), reg, then.stats);
    const blocked = new Set<string>(edition.outOfEdition);
    const why = new Map<string, string | (() => string)>([...edition.outOfEdition].map((id) => [id, "from the other edition's rules"]));
    const nowCtx = changeable ? makeCtx(final, s.ownerLevel, ch, reg, final.stats) : undefined;
    // A choice among the spellbook's spells (Signature Spells, Spell Mastery): only those are offered. A pick the
    // spellbook does not hold stays on the character, closed, for the rules check to name.
    if (s.rule.inSpellbook) {
      const book = spellbook(s.rule.spellcasting);
      options = options.filter((e) => book.has(e.id) || s.chosen.includes(e.id));
      for (const e of options)
        if (!book.has(e.id)) {
          blocked.add(e.id);
          why.set(e.id, "not in your spellbook");
        }
    }
    // A feat's "Level 19+" is the character's level (PHB 2024 p.199), whichever class gives the choice: a Wizard 16 /
    // Fighter 4 has an Epic Boon at 20th level. A feature's other options name a level of their class.
    const featCtx =
      s.rule.type === "Feat" ? makeCtx(then, Math.max(st.level, thenSlot.ownerLevel), atLevel(ch, st.level), reg, then.stats) : ctx;
    // Each option is judged as itself: "Draconic, unless you have Draconic" is not blocked by this pick of it.
    for (const e of options) {
      if (!e.requirements) continue;
      let asked = e.type === "Feat" ? featCtx : ctx;
      // A feat's score is asked before it is taken: Keen Mind (Intelligence 13) raises Intelligence, and met its own
      // requirement at 12 once picked, so a file holding it so passed while the picker had it closed.
      if (
        e.type === "Feat" &&
        s.chosen.includes(e.id) &&
        /\[(?:str|dex|con|int|wis|cha):/.test(e.requirements) &&
        meets(e.requirements, asked)
      ) {
        const at = timeline.indexOf(st);
        const before = atLevel({ ...ch, selections: { ...ch.selections, [s.key]: s.chosen.filter((id) => id !== e.id) } }, st.level);
        const pass = settleCached(before, reg, timeline[at - 1]?.pass ?? null, [], st.level);
        asked = makeCtx(pass, Math.max(st.level, thenSlot.ownerLevel), before, reg, pass.stats);
      }
      if (!meets(e.requirements, asked.as?.(e.id) ?? asked) && !(nowCtx && meets(e.requirements, nowCtx.as?.(e.id) ?? nowCtx))) {
        blocked.add(e.id);
        const c = asked.as?.(e.id) ?? asked;
        const req = e.requirements;
        why.set(e.id, () => explainUnmet(req, c, (x) => reg.get(x)?.name) ?? "requirements not met");
      }
    }
    // A feat the character has from another choice or grant, at any level, is not offered again.
    // The same feat from the other provider counts as had too.
    // A feat the rules let a character take again (5e.tools "repeatable") stays open.
    if (s.rule.type === "Feat")
      for (const e of options)
        if (
          (final.ids.has(e.id) ||
            hadAsTwin(e) ||
            final.active.some((a) => sameFeat(a.el, e) && !s.chosen.includes(a.el.id)) ||
            final.active.some((a) => a.el.type === "Feat" && a.el.id !== e.id && a.el.name === e.name && a.el.source !== e.source)) &&
          !s.chosen.includes(e.id) &&
          e.setters["allow duplicate"]?.value !== "true"
        ) {
          blocked.add(e.id);
          why.set(e.id, "you already have this feat");
        }
    // One taken again each time with another option of its own (Elemental Adept: "a different damage type") ends when
    // none is left: a sixth had no type to choose.
    if (s.rule.type === "Feat")
      for (const e of options)
        if (
          !s.chosen.includes(e.id) &&
          !blocked.has(e.id) &&
          e.rules.some((x) => x.kind === "select" && x.type === "Training Option" && x.supports.split("|").every((id) => final.ids.has(id)))
        ) {
          blocked.add(e.id);
          why.set(e.id, "you have every option of this feat");
        }
    // A training option the character already has from another choice is not offered again (Simic Hybrid's 5th-level
    // enhancement offers the 1st-level ones too: "one of the options you didn't take").
    if (s.rule.type === "Training Option")
      for (const e of options)
        if (
          (final.ids.has(e.id) || trainings.some((p) => p.key !== s.key && p.chosen.some((id) => sameTraining(p, reg.get(id), s, e)))) &&
          !s.chosen.includes(e.id) &&
          e.setters["allow duplicate"]?.value !== "true"
        ) {
          blocked.add(e.id);
          why.set(e.id, "you already have this");
        }
    // An option of a feature already taken in another choice (a Fighting Style, a maneuver, an invocation, metamagic,
    // an infusion) is not offered again: an element is had once, so the second pick would give nothing (PHB 2014 p.72,
    // "You can't take a Fighting Style option more than once, even if you later get to choose again"). What may be
    // taken again has numbered copies with their own ids, or says so.
    if (HAD_ONCE.test(s.rule.type))
      for (const e of options)
        if (!s.chosen.includes(e.id) && e.setters["allow duplicate"]?.value !== "true" && pickedIn(e.id, s.key)) {
          blocked.add(e.id);
          why.set(e.id, "you already have this");
        }
    if (ONCE_EACH.test(s.rule.type) || s.rule.type === "Feat")
      for (const e of options)
        if (!s.chosen.includes(e.id) && !blocked.has(e.id) && optionPicks.some((p) => p.key !== s.key && sameOption(p.el, e))) {
          blocked.add(e.id);
          why.set(e.id, "you already have this");
        }
    // One of each kind (a Kensei's first two weapons: one melee, one ranged): a kind already picked is closed.
    if (s.rule.oneOfEach) {
      const kinds = Object.keys(s.rule.oneOfEach);
      const kindOf = (e: AElement | undefined) => kinds.find((k) => e?.supports.includes(k));
      const taken = new Set(s.chosen.map((id) => kindOf(reg.get(id))).filter(Boolean));
      for (const e of options) {
        const k = kindOf(e);
        if (k && taken.has(k) && !s.chosen.includes(e.id) && !blocked.has(e.id)) {
          blocked.add(e.id);
          why.set(e.id, `this choice already has its ${s.rule.oneOfEach[k]}`);
        }
      }
    }
    // Repeat copies (Aurora's Skilled and Skilled_2, its several Replicate Magic Item infusions, one name each): one
    // copy is offered at a time, the first the character can take and does not have; chosen ones stay.
    const byKey = new Map<string, typeof options>();
    for (const e of options) (byKey.get(twinKey(e)) ?? byKey.set(twinKey(e), []).get(twinKey(e))!).push(e);
    const dropped = new Set<string>();
    for (const group of byKey.values()) {
      if (group.length < 2) continue;
      const sameProvider = group.filter((e) => (e.origin === "5etools") === (group[0].origin === "5etools"));
      if (sameProvider.length < 2) continue;
      const free = sameProvider.filter((e) => !s.chosen.includes(e.id) && !final.ids.has(e.id) && !blocked.has(e.id));
      // The first free copy, while the choice has room for it: copies exist so an option can be taken again (an
      // Artificer learns Replicate Magic Item more than once in one choice). A copy already picked stays as well.
      const room = s.chosen.length < s.rule.number;
      const pickedHere = sameProvider.some((e) => s.chosen.includes(e.id));
      // With none free (a caster's feat for a character who casts nothing), the next one not had is shown, closed,
      // with its reason, as an option without copies is.
      const next = free[0] ?? sameProvider.find((e) => !s.chosen.includes(e.id) && !final.ids.has(e.id));
      const keep = !pickedHere || room ? next : undefined;
      for (const e of sameProvider) if (!s.chosen.includes(e.id) && e !== keep) dropped.add(e.id);
    }
    if (dropped.size) options = options.filter((e) => !dropped.has(e.id));
    const whyBlocked = (id: string) => {
      const w = why.get(id);
      return typeof w === "function" ? w() : w;
    };
    return { ...s, options, blocked, whyBlocked, filter };
  });

  // One improvement is one choice with several slots (+2 to one ability, +1 to another): an ability taken in one slot
  // is not offered in its sibling slots, so the increases land on different abilities (the check-box grid's rule).
  const abilityOf = (id: string) => /^ID_5ET_ASIONE_\d_(\w+)$/.exec(id)?.[1];
  for (const group of increaseGroups(slots, final.ids)) {
    if (group.length < 2) continue;
    for (const s of group) {
      const taken = new Set(
        group
          .filter((o) => o !== s)
          .flatMap((o) => o.chosen.map(abilityOf))
          .filter(Boolean),
      );
      if (!taken.size) continue;
      const prev = s.whyBlocked;
      for (const o of s.options) if (taken.has(abilityOf(o.id)) && !s.chosen.includes(o.id)) s.blocked.add(o.id);
      s.whyBlocked = (id) =>
        taken.has(abilityOf(id)) && !s.chosen.includes(id) ? "already raised by the other increase of this choice" : prev?.(id);
    }
  }

  // A choice that shares its ability with the feature's increase (Resilient's saving throw): with the increase picked,
  // only that ability's option is open, and a pick of another is against the feat (the rules check reports it); with
  // the saving throw picked first, the increase is offered for that ability only.
  for (const s of slots) {
    if (!s.rule.sameAbilityAs) continue;
    const lead = slots.find((o) => o !== s && o.owner.id === s.owner.id && o.root === s.root && o.rule.name === s.rule.sameAbilityAs);
    if (!lead) continue;
    // What the character had from elsewhere when the choice was made (a save a later level gives does not count).
    const st = openedAt.get(s.key) ?? timeline[timeline.length - 1];
    const elsewhere = makeCtx(st.pass, s.ownerLevel, atLevel(ch, st.level), reg, st.pass.stats, s.owner.id);
    s.hadThen = s.options.filter((o) => elsewhere.hasId(o.id)).map((o) => o.id);
    const raised = lead.chosen.map(abilityKey).find(Boolean);
    const saved = s.chosen.map(abilityKey).find(Boolean);
    if (raised) {
      const prev = s.whyBlocked;
      const off = (id: string) => abilityKey(id) !== raised;
      for (const o of s.options) if (off(o.id)) s.blocked.add(o.id);
      s.whyBlocked = (id) =>
        off(id) ? `goes with the ability this feature raises (${reg.get(lead.chosen[0])?.name ?? raised})` : prev?.(id);
    } else if (saved) {
      const prev = lead.whyBlocked;
      const off = (id: string) => abilityKey(id) !== saved && !lead.chosen.includes(id);
      for (const o of lead.options) if (off(o.id)) lead.blocked.add(o.id);
      lead.whyBlocked = (id) => (off(id) ? `the increase goes to the ability chosen for ${s.rule.name}` : prev?.(id));
    }
    // "Choose one ability in which you lack saving throw proficiency" (the 2024 feat): neither its increase nor its
    // saving throw goes to one the character had.
    if (s.rule.lacking && s.hadThen.length) {
      const had = new Set(s.hadThen.map(abilityKey));
      for (const x of [lead, s]) {
        const prev = x.whyBlocked;
        for (const o of x.options) if (had.has(abilityKey(o.id))) x.blocked.add(o.id);
        x.whyBlocked = (id) => (had.has(abilityKey(id)) ? "you already have this saving throw proficiency" : prev?.(id));
      }
    }
  }

  const classLevels: Record<string, number> = {};
  for (const c of ch.classes) {
    const el = reg.get(c.classId);
    if (el) classLevels[lc(el.name)] = (classLevels[lc(el.name)] ?? 0) + c.level;
  }
  return {
    ...final,
    warnings: [...final.warnings, ...findings],
    character: ch,
    slots,
    totalLevel: total,
    classLevels,
    reg,
    timeline,
    findings,
  };
}
