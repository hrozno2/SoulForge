import type { ARegistry } from "./registry";
import type { Character } from "./character";
import { resolve, stillToChoose } from "./engine";
import { totalLevel } from "./character";
import { atLevel, isIncrease, twinKey } from "../engine/timeline";
import { conceptOf } from "../engine/concepts";
import { choiceEdition, editionOfElement } from "../engine/editionPolicy";
import { buildSheet, preparePool } from "./sheet";
import { featRepeatable, noPlaceKeys, repeatedPicks } from "./rulesCheck";
import { sameFeat } from "../engine/featVersions";

/**
 * Fills every open choice with the first sensible option. Used for random characters and tests.
 * `prefer` can steer picks, for example by element name.
 */
export function autoFill(
  ch: Character,
  reg: ARegistry,
  prefer: (slotName: string, optionName: string) => number = () => 0,
  allow: (el: import("./types").AElement) => boolean = () => true,
): Character {
  let cur = ch;
  // Picks that made an earlier choice illegal (2014 Alert at level 4 after 2024 Alert at level 5), not tried again.
  const bad = new Set<string>();
  // A pick that makes an earlier choice illegal, or opens a choice with no legal option left (Resilient for a
  // monk who already has every saving throw), or that makes an earlier pick a repeat (the Survivalist feat after
  // Expertise in Survival), is a dead end.
  const blockedCount = (r: ReturnType<typeof resolve>) =>
    r.slots.reduce((n, s) => {
      const dead =
        !s.rule.optional &&
        s.chosen.length < s.rule.number &&
        s.options.length > 0 &&
        // (A choice among the spellbook's spells is made from what the character has.)
        s.options.every(
          (o) => s.chosen.includes(o.id) || s.blocked.has(o.id) || (!s.rule.inSpellbook && r.ids.has(o.id) && !isIncrease(o)),
        );
      return n + s.chosen.filter((id) => s.blocked.has(id)).length + (dead ? 1 : 0) + repeatedPicks(r, s).length;
    }, 0);
  // Level by level, the way a player builds: origin and level 1 first, then each level's new choices, judged against
  // the character at that level. Each pick then only touches the level being built (the timeline reuses the levels
  // below it), and no choice is filled with something only a later level allows.
  const total = totalLevel(ch);
  // Lookahead: what the character's later choices will require (Scholar's options need proficiency in their skill).
  // Among options equally preferred, one that something later needs comes first, so an early pick does not leave a
  // later choice with nothing to take.
  const needed = demanded(resolve(ch, reg), reg);
  for (let n = total === 0 ? 0 : 1; n <= total; n++) cur = fillLevel(cur, n);
  // A pick a later level makes a repeat (Resilient's Wisdom save at 4th level, then Slippery Mind gives it at 15th):
  // building level by level cannot see it coming. Taken back and chosen again with the whole character in view.
  for (let round = 0; round < 3 && total > 0; round++) {
    const r = resolve(cur, reg);
    let dropped = false;
    for (const s of r.slots) {
      // Repeats, and any pick the finished character's rules rule out (the same feat from the species and a
      // background's choice: Skilled twice).
      const repeats = repeatedPicks(r, s);
      const drop = s.chosen.filter((id) => s.blocked.has(id) || repeats.some((t) => t.includes(`: ${reg.get(id)?.name} (`)));
      if (!drop.length) continue;
      // A choice with another option the character does not have yet, under any provider's id (one concept, two ids:
      // a background's 5e.tools Insight is the Wizard's Aurora Insight).
      const heldConcepts = new Set(r.active.map((a) => conceptOf(a.el)).filter(Boolean));
      const held = (o: (typeof r.slots)[number]["options"][number]) =>
        !isIncrease(o) && (r.ids.has(o.id) || (!!conceptOf(o) && heldConcepts.has(conceptOf(o))));
      const roomIn = (x: (typeof r.slots)[number], id: string) =>
        x.options.some((o) => o.id !== id && !held(o) && !x.chosen.includes(o.id) && !x.blocked.has(o.id) && !bad.has(`${x.key} ${o.id}`));
      for (const id of drop) {
        // A repeat (not a blocked pick) whose choice has nowhere else to go is taken from the other choice that holds it,
        // when that one has (a Wizard's skills all held elsewhere, and Skilled, which offers any skill, holding Arcana).
        const other =
          !s.blocked.has(id) && !roomIn(s, id)
            ? r.slots.find((x) => x !== s && x.chosen.includes(id) && !x.listItems && roomIn(x, id))
            : undefined;
        const from = other ?? s;
        const now = cur.selections[from.key] ?? from.chosen;
        cur = { ...cur, selections: { ...cur.selections, [from.key]: now.filter((x) => x !== id) } };
        bad.add(`${from.key} ${id}`);
      }
      dropped = true;
    }
    if (!dropped) break;
    cur = fillLevel(cur, total);
  }
  // A pick made here for a choice a later pick took away (the Zendikar Merfolk's language, until a creed is chosen) goes
  // with it; one the character came with is the player's, and the rules check names it.
  const stray = noPlaceKeys(cur, resolve(cur, reg)).filter((k) => !ch.selections[k]?.length);
  if (stray.length) cur = { ...cur, selections: Object.fromEntries(Object.entries(cur.selections).filter(([k]) => !stray.includes(k))) };
  return prepareSpells(cur);

  /**
   * Prepared casters prepare up to what the rules allow, from the list they prepare from (a wizard's spellbook, a
   * cleric's class list), keeping what is already prepared. The same order as every other pick.
   */
  function prepareSpells(start: Character): Character {
    const r = resolve(start, reg);
    let prepared = { ...start.prepared };
    let changed = false;
    for (const line of buildSheet(r).casting) {
      if (!line.prepare || line.prepareMax <= 0) continue;
      const always = new Set([...line.granted.map((g) => g.id), ...line.spells.filter((p) => p.granted).map((p) => p.id)]);
      const have = (prepared[line.name] ?? []).filter((id) => !always.has(id));
      if (have.length >= line.prepareMax) continue;
      // Each spell is scored once (a caller's preference may be dice: asked inside the sort, it would be asked as often
      // as the sort compares, which differs between JavaScript engines' versions).
      const open = preparePool(r, line).filter((e) => !always.has(e.id) && !have.includes(e.id) && allow(e));
      const score = new Map(open.map((e) => [e.id, prefer(`Prepared (${line.name})`, e.name)]));
      const pool = open.sort((a, b) => score.get(b.id)! - score.get(a.id)!);
      prepared = { ...prepared, [line.name]: [...have, ...pool.slice(0, line.prepareMax - have.length).map((e) => e.id)] };
      changed = true;
    }
    return changed ? { ...start, prepared } : start;
  }

  function fillLevel(start: Character, n: number): Character {
    let cur = start;
    // What the finished character's choices hold, at every level: only choices it has (a leftover pick under a key with
    // no place is not had; counted, it left a Wizard no skill to take but one it held).
    const heldLater = new Set(resolve(start, reg).slots.flatMap((x) => x.chosen));
    // A choice whose last pick did not count (the engine did not keep it: content whose count of picks makes no
    // sense) is left alone; picking for it again would only be the same work, up to the loop's limit, at every level.
    const stuck = new Set<string>();
    let last: { key: string; count: number } | undefined;
    for (let i = 0; i < 600; i++) {
      const r = resolve(atLevel(cur, n), reg);
      const again = last && r.slots.find((s) => s.key === last!.key);
      if (again && again.chosen.length <= last!.count) stuck.add(again.key);
      last = undefined;
      const open = r.slots.find((s) => !s.defaulted && !stuck.has(s.key) && stillToChoose(s, r));
      if (!open) break;
      const taken = new Set(open.chosen);
      // Not what the character already has, under any provider's id.
      const hadConcepts = new Set(r.active.map((a) => conceptOf(a.el)).filter(Boolean));
      // What the character's later choices already hold, too, for what is never had twice (spells, skills and other
      // training, languages): built level by level, the 1st-level cantrips cannot see the Guidance chosen at 4th (a
      // moved War Domain cleric), nor a Dhampir's Ancestral Legacy the Animal Handling of a later Bard level.
      const once = /^(Spell|Proficiency|Language)$/.test(open.rule.type);
      const later = once ? heldLater : new Set<string>();
      const laterConcepts = new Set([...later].map((id) => (reg.get(id) ? conceptOf(reg.get(id)!) : undefined)).filter(Boolean));
      // A feat another choice holds, at any level, by name (as "Same feat twice" counts), unless it may repeat: a
      // background switched to the 2024 rules took Savage Attacker as its origin feat while a level's feat held it.
      const laterFeats =
        open.rule.type === "Feat"
          ? new Set(
              [...heldLater]
                .map((id) => reg.get(id))
                .filter((e) => e?.type === "Feat")
                .map((e) => e!.name),
            )
          : new Set<string>();
      // A choice among the spellbook's spells (Signature Spells) picks from what the character has.
      const had = (o: (typeof open.options)[number]) =>
        !open.rule.inSpellbook &&
        !isIncrease(o) &&
        (r.ids.has(o.id) ||
          later.has(o.id) ||
          // The very element, too, though the feat may repeat: each time is a numbered copy with an id of its own
          // (Skilled was taken twice under one id, full check 2026-12-25).
          (o.type === "Feat" &&
            (heldLater.has(o.id) ||
              (laterFeats.has(o.name) && !featRepeatable(reg, o.name)) ||
              [...heldLater].some((id) => sameFeat(reg.get(id), o)))) ||
          (!!conceptOf(o) && (hadConcepts.has(conceptOf(o)) || laterConcepts.has(conceptOf(o)))));
      // The choice offers one numbered copy at a time, the next one the character lacks at this level. One a later
      // level's choice holds gives way to the next copy after it: a Fighter 10 / Sorcerer 5 gaining Fighter levels took
      // the improvement of the 4th Sorcerer level again, and one of the two gave nothing (full check 2026-12-26).
      const nextCopy = (o: (typeof open.options)[number]) =>
        !had(o) || open.blocked.has(o.id) || !heldLater.has(o.id) || r.ids.has(o.id)
          ? o
          : (reg
              .find(open.rule.type, open.filter)
              .find((e) => e.id !== o.id && twinKey(e) === twinKey(o) && e.origin === o.origin && !open.chosen.includes(e.id) && !had(e)) ??
            o);
      const free = open.options
        .map(nextCopy)
        .filter((o) => !taken.has(o.id) && !open.blocked.has(o.id) && !o.comingSoon && !had(o) && !bad.has(`${open.key} ${o.id}`));
      // Options from books the player shows come first; the others only when nothing else fits.
      const shown = free.filter(allow);
      // How many later choices need an option: the most needed first, then the caller's preference (random builds).
      const wanted = (o: { id: string }) => Math.max(needed.get(o.id) ?? 0, needed.get(conceptOf(o as never) ?? "") ?? 0);
      const score = new Map(free.map((o) => [o.id, prefer(open.rule.name, o.name)]));
      // A language choice takes one of the Standard Languages before a rare or a setting's own (the choice offers every
      // language, since a DM may allow any).
      const standard = (o: (typeof free)[number]) => (o.type === "Language" && o.supports.includes("standard") ? 1 : 0);
      // Nothing else between them: one of the choice's own edition. A 2024 choice may take an option only the 2014 rules
      // have (Beast Speech), but that is the player's to decide.
      const edition = choiceEdition(open.owner, open.root, cur, reg);
      // What has no edition is of both (the plain Ability Score Improvement, which lost its place to the first dated feat).
      const ownEdition = (o: (typeof free)[number]) => (["none", edition].includes(editionOfElement(o)) ? 1 : 0);
      // An increase of a score at its maximum gives nothing: the last thing to take, a half wasted one before it.
      const spare = (o: (typeof free)[number]) =>
        isIncrease(o) ? o.rules.filter((x) => x.kind === "stat" && r.stats.get(x.name) >= 20).length / o.rules.length : 0;
      const candidates = (shown.length ? shown : free).sort(
        (a, b) =>
          wanted(b) - wanted(a) ||
          Number(score.get(b.id)! >= 100) - Number(score.get(a.id)! >= 100) ||
          spare(a) - spare(b) ||
          standard(b) - standard(a) ||
          score.get(b.id)! - score.get(a.id)! ||
          ownEdition(b) - ownEdition(a),
      );
      // If every allowed option leads to a dead end somewhere else, the best allowed one is still better than none;
      // an option the rules rule out is never picked (with none allowed, stillToChoose leaves the choice alone).
      // Last resort, in order: any legal option the character does not have yet, then any legal option at all.
      const legal = open.options.filter((o) => !taken.has(o.id) && !open.blocked.has(o.id) && !o.comingSoon);
      const pick = candidates[0] ?? legal.find((o) => !had(o)) ?? legal[0];
      if (!pick) break;
      const next = { ...cur, selections: { ...cur.selections, [open.key]: [...open.chosen, pick.id] } };
      if (candidates.length > 1 && blockedCount(resolve(atLevel(next, n), reg)) > blockedCount(r)) {
        bad.add(`${open.key} ${pick.id}`);
        continue;
      }
      cur = next;
      last = { key: open.key, count: open.chosen.length };
    }
    return cur;
  }
}

/**
 * Ids (and their concepts) that options of the character's choices require, through everything its classes, species
 * and background grant at their full level, without following choices: what later picks will need.
 */
function demanded(r: ReturnType<typeof resolve>, reg: ARegistry): Map<string, number> {
  const out = new Map<string, number>();
  const bump = (k: string, seenHere: Set<string>) => {
    if (seenHere.has(k)) return;
    seenHere.add(k);
    out.set(k, (out.get(k) ?? 0) + 1);
  };
  const seen = new Set<string>();
  const roots = [r.character.race, r.character.background, ...r.character.classes.map((c) => c.classId)].filter(Boolean) as string[];
  const visit = (id: string, depth: number) => {
    const e = reg.get(id);
    if (!e || seen.has(id) || depth > 6) return;
    seen.add(id);
    for (const rule of e.rules) {
      if (rule.kind === "grant" && rule.id) visit(rule.id, depth + 1);
      if (rule.kind !== "select") continue;
      // Each choice counts once per thing it needs.
      const here = new Set<string>();
      for (const o of reg.find(rule.type, rule.supports).slice(0, 60)) {
        for (const m of (o.requirements ?? "").matchAll(/(?<![!\w])(ID_[A-Z0-9_]+)/g)) {
          bump(m[1], here);
          const t = reg.get(m[1]);
          const k = t ? conceptOf(t) : undefined;
          if (k) bump(k, here);
        }
      }
    }
  };
  for (const id of roots) visit(id, 0);
  return out;
}
