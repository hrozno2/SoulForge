/**
 * Saved characters move to 5e.tools ids (docs/PLAN-5ETOOLS.md, D6). Every Aurora id a character holds maps to its
 * 5e.tools twin: the same type, name and book (twinKey), else the same concept (a skill, language, tool or sense,
 * whoever names it: concepts.ts), else a spell of that name. Root ids (species, background, classes, options, extras,
 * gear, spells prepared, companions) are replaced directly. Picks cannot be: a choice's key follows its owner's rules,
 * which differ between providers. So the character is rebuilt on 5e.tools content and each choice it opens is filled
 * with the old picks it offers, the owner's twin's picks first, until nothing more lands. What finds no place is
 * reported, as is every id with no twin.
 */
import type { Character, MoveDecision } from "../aurora/character";
import { autoFill } from "../aurora/autofill";
import { noPlaceKeys, repeatedPicks } from "../aurora/rulesCheck";
import { resolve, type SelectSlot } from "../aurora/engine";
import { ABILITY_IDS } from "../aurora/character";
import { buildSheet, stripHtml } from "../aurora/sheet";
import { itemWeight } from "../aurora/engine";
import { mapUseKey } from "../aurora/counters";
import type { ARegistry } from "../aurora/registry";
import type { AElement } from "../aurora/types";
import { conceptOf, nameKey } from "./concepts";
import { twinKey } from "./timeline";
import { bookKey } from "../aurora/books";

export interface Migration {
  ch: Character;
  /** Ids replaced by their twin. */
  moved: number;
  /** Ids with no 5e.tools twin, by name; they stay as they are. */
  noTwin: { id: string; name: string; type: string }[];
  /** Old picks whose twin no choice of the rebuilt character offers. */
  unplaced: { id: string; name: string; choice: string }[];
  /** Choices the rebuilt character leaves open, with a few of their options: where the unplaced picks should go. */
  open: string[];
  /** Picks kept although 5e.tools' rules rule them out, as "choice: pick (why)". */
  againstRules: string[];
  /** Choices the move left open or made repeats, filled by the auto-fill: "choice: pick". The player may change them. */
  filled: string[];
  /**
   * The player's picks that no 5e.tools choice offers, kept all the same so that nothing is lost: in a choice of the
   * same kind that had room ("in <choice>"), else as a manual addition (Manage). "name (where)".
   */
  kept: string[];
  /** Subclasses kept as built where the newer rules have their own version: the player's call (moveDecisions). */
  decisions: MoveDecision[];
  /** Items 5e.tools has no version of, kept as custom items with their weight, cost and text. */
  customItems: string[];
  /**
   * Other content 5e.tools has no version of (an old Unearthed Arcana spell): its id stays in the file, and its text is
   * given here so the player's note holds it whatever content is loaded later.
   */
  textKept: { name: string; type: string; text: string }[];
  /** The species changed to the one 5e.tools files the sub race under (Aurora's Joraga Elf: "Elf (Zendikar)"). */
  speciesSwitched?: { from: string; to: string };
  /** Picks the original made twice, kept as built (the rules check names them; they are not the move's doing). */
  ownRepeats?: string[];
}

const isFive = (e: AElement | undefined) => !!e && (e.origin === "5etools" || e.id.startsWith("ID_5ET"));

const GEAR = /^(item|armor|weapon|magic item|ammunition|tool)/i;
function gearNames(el: AElement): string[] {
  const n = el.name.replace(/[’‘]/g, "'");
  const out = [n];
  const m = /^([^,(]+),\s*([^(]+?)(\s*\(.*\))?$/.exec(n);
  if (m) out.push(`${m[2].trim()} ${m[1].trim()}${m[3] ?? ""}`);
  if (/^armor$/i.test(el.type) && !/armor|shield|mail|plate/i.test(n)) out.push(`${n} Armor`);
  return out;
}

/** The 5e.tools twin of an element, by twin key, then concept, then (spells, items) name and type. */
const SUBRACE_ALIASES: Record<string, string> = { [nameKey("Dark Elf")]: "Drow Elf" };

export function fiveToolsTwins(reg: ARegistry): (id: string) => string | undefined {
  const byTwin = new Map<string, string>();
  const byConcept = new Map<string, string>();
  const byName = new Map<string, AElement[]>();
  // Feats 5e.tools holds as versions, by the plain name ("magic initiate" -> "Magic Initiate (Cleric)", ...).
  const versioned = new Map<string, AElement[]>();
  for (const e of reg.all()) {
    if (!isFive(e)) continue;
    const v = e.type === "Feat" ? /^(.+?) \(([^)]+)\)$/.exec(e.name) : null;
    if (v) {
      const k = nameKey(v[1]);
      (versioned.get(k) ?? versioned.set(k, []).get(k)!).push(e);
    }
    if (!byTwin.has(twinKey(e))) byTwin.set(twinKey(e), e.id);
    const c = conceptOf(e);
    if (c && !byConcept.has(c)) byConcept.set(c, e.id);
    const k = `${e.type}|${nameKey(e.name)}`;
    (byName.get(k) ?? byName.set(k, []).get(k)!).push(e);
    if (GEAR.test(e.type)) {
      const g = `gear|${nameKey(e.name)}`;
      (byName.get(g) ?? byName.set(g, []).get(g)!).push(e);
    }
  }
  const memo = new Map<string, string | undefined>();
  return (id: string) => {
    if (memo.has(id)) return memo.get(id);
    const el = reg.get(id);
    let hit: string | undefined;
    if (!el) hit = undefined;
    else if (isFive(el)) hit = id;
    else {
      hit = byTwin.get(twinKey(el));
      const c = hit ? undefined : conceptOf(el);
      if (!hit && c) hit = byConcept.get(c);
      if (!hit) {
        // Another book's copy of the same thing (a spell or an item reprinted): the same edition's first.
        // Gear by the names either writes: Aurora's "Rope, Hempen (50 feet)", "Clothes, Fine" and "Leather" are
        // 5e.tools' "Hempen Rope (50 feet)", "Fine Clothes" and "Leather Armor", whatever kind of item each calls it.
        const gear = GEAR.test(el.type) ? gearNames(el).flatMap((n) => byName.get(`gear|${nameKey(n)}`) ?? []) : [];
        const same = [...(byName.get(`${el.type}|${nameKey(el.name)}`) ?? []), ...gear];
        // The same book first: the Tome of Foes' Eladrin (Charisma +1, seasons), not the Dungeon Master's Guide's
        // (Intelligence +1), both 5e.tools sub races of the Player's Handbook Elf (fresh 80, 2026-11-17).
        hit = (
          same.find((e) => bookKey(e.source) === bookKey(el.source)) ??
          same.find((e) => e.edition && e.edition === el.edition) ??
          same[0]
        )?.id;
        // A species' subrace the two name apart: the Player's Handbook's "Dark Elf (Drow)" is Aurora's "Dark Elf" and
        // 5e.tools' "Drow Elf" (a player's added Dark Elf lost its +1 Charisma in the move, 2026-11-17).
        const alias = el.type === "Sub Race" ? SUBRACE_ALIASES[nameKey(el.name)] : undefined;
        if (!hit && alias) {
          const named = byName.get(`Sub Race|${nameKey(alias)}`) ?? [];
          hit = (named.find((e) => e.edition && e.edition === el.edition) ?? named[0])?.id;
        }
        // The elemental languages folded into Primordial (2024; the converter points them there too): Aquan is Primordial.
        if (!hit && el.type === "Language" && /^(aquan|auran|ignan|terran)$/i.test(el.name.trim()))
          hit = byName.get(`Language|${nameKey("Primordial")}`)?.[0]?.id;
      }
    }
    // A feat its own edition holds only as versions (2014 Magic Initiate, Ritual Caster) is not the other edition's
    // feat of that name: no twin, and the pick's versions are matched by name where it is placed. Paired with the 2024
    // feat, a 2014 character's Magic Initiate landed in another level's choice and its own was filled anew.
    if (hit && el && el.type === "Feat" && el.edition) {
      const h = reg.get(hit);
      if (h && h.edition && h.edition !== el.edition && (versioned.get(nameKey(el.name)) ?? []).some((v) => v.edition === el.edition))
        hit = undefined;
    }
    memo.set(id, hit);
    return hit;
  };
}

/** "+2, +1" and "+2 to one score and +1 to another" are one shape; "+1, +1, +1" and "+1 to three different scores". */
function shapeOf(name: string): string {
  const n = name.toLowerCase();
  if (/\+2/.test(n)) return /\+1/.test(n) ? "2-1" : "2";
  const ones = (n.match(/\+1/g) ?? []).length;
  return /three|\bto 3\b/.test(n) || ones >= 3 ? "1-1-1" : /two|another|\bto 2\b/.test(n) || ones === 2 ? "1-1" : "1";
}

const ABILITY = /\b(strength|dexterity|constitution|intelligence|wisdom|charisma)\b/i;
/** Player's Handbook, Draconic Ancestry table (both editions): each dragon's damage type. */
const DRAGON_DAMAGE: Record<string, string> = {
  black: "acid",
  copper: "acid",
  blue: "lightning",
  bronze: "lightning",
  brass: "fire",
  gold: "fire",
  red: "fire",
  green: "poison",
  silver: "cold",
  white: "cold",
};

/**
 * How the old side is read. `namesOnly`: `from` knows the old elements by name, type and book only, not by their rules
 * (a character cut off from its content with nothing kept: src/ui/readingContent.ts `namesFor`). Its choices cannot be
 * worked out then, so each stored pick stands for itself: under the element that held it, as the kind of thing it is.
 */
export interface MoveOptions {
  namesOnly?: boolean;
}

const ABILITY_IN_ID = /(STRENGTH|DEXTERITY|CONSTITUTION|INTELLIGENCE|WISDOM|CHARISMA)(?:_PLUS_(\d))?/;

/** `ch` built on `from` (both providers) moved onto `to` (5e.tools without Aurora). */
export function migrateToFiveTools(ch: Character, from: ARegistry, to: ARegistry, opts: MoveOptions = {}): Migration {
  const twin = fiveToolsTwins(from);
  const noTwin = new Map<string, { id: string; name: string; type: string }>();
  const customItems: string[] = [];
  let moved = 0;
  // `keep`: an id the character holds; one with no twin is reported. Choice owners are only mapped to match picks.
  const map = (id: string | undefined, keep = true): string | undefined => {
    if (!id) return id;
    // Soul Forge's own elements (the 2024 rules for a 2014 background) have one id in both content sets.
    if (to.get(id) && from.get(id)?.source === "Internal" && to.get(id)?.source === "Internal") return id;
    const t = twin(id);
    if (!t) {
      const el = from.get(id);
      if (el && keep) noTwin.set(id, { id, name: el.name, type: el.type });
      return id;
    }
    if (t !== id && keep) moved++;
    return t;
  };

  // The old picks, each with the twin of the element whose choice held it. Ability increases are not carried as
  // picks: the two providers build them differently, so they are filled below to give the old scores.
  const old = resolve(ch, from);
  // The old choices: as worked out on the old content, or (names only) one stand-in per stored pick list.
  const oldSlots: SelectSlot[] = !opts.namesOnly
    ? old.slots
    : Object.entries(ch.selections).flatMap(([key, chosen]): SelectSlot[] => {
        const owner = from.get(key.split("#")[0]);
        const ids = (chosen ?? []).filter((id) => typeof id === "string" && from.get(id));
        if (!owner || !ids.length) return [];
        const type = from.get(ids[0])!.type;
        return [
          {
            key,
            owner,
            rule: { kind: "select", type, name: type, supports: "", number: ids.length },
            ownerLevel: 1,
            root: owner.id,
            chosen: ids,
            defaulted: false,
            options: [],
            blocked: new Set<string>(),
            filter: "",
            at: 0,
          },
        ];
      });
  // The old scores. Names only: the base scores and each increase picked, read off the pick's id ("..._WISDOM_PLUS_2");
  // what a species gave by itself is not known, and the move's notes say so.
  const target = opts.namesOnly
    ? ABILITY_IDS.map(
        (a) =>
          ch.abilityBase[a] +
          oldSlots
            .flatMap((x) => x.chosen)
            .filter((id) => from.get(id)?.type === "Ability Score Improvement")
            .reduce((t, id) => {
              const m = ABILITY_IN_ID.exec(id);
              return m && m[1].toLowerCase() === a ? t + (Number(m[2]) || 1) : t;
            }, 0),
      )
    : buildSheet(old).abilities.map((a) => a.score);
  type Pick = {
    id: string;
    name: string;
    owner: string;
    ownerName: string;
    ownerType: string;
    ruleType: string;
    choice: string;
    ability: boolean;
    spell: boolean;
    casting?: string;
    concept?: string;
    at: number;
  };
  const pool: Pick[] = [];
  const BARE_SCORE = /^(strength|dexterity|constitution|intelligence|wisdom|charisma)$/i;
  const lists: { owner: string; name: string; values: string[] }[] = [];
  const isAbility = (name: string, type: string) =>
    type === "Ability Score Improvement" ||
    /^ability score (improvement|increase)/i.test(name) ||
    (ABILITY.test(name) && /\+\d|increase|improvement/i.test(name));
  for (const s of oldSlots) {
    if (s.rule.type === "List") {
      if (s.chosen.length) lists.push({ owner: map(s.owner.id, false)!, name: s.rule.name, values: s.chosen });
      continue;
    }
    for (const id of s.chosen) {
      const el = from.get(id);
      // Aurora's structure, not a pick of the player's: "Feat" under an improvement (the feat itself is the next pick).
      if (el && el.type === "Class Feature" && /^feat$/i.test(el.name)) continue;
      // Nor a background's switch to take an origin feat (Aurora's "Variant Feature: Origin Feat"): the feat itself is a
      // pick of its own.
      if (el && /^variant feature$/i.test(s.rule.name) && /^origin feat$/i.test(el.name)) continue;
      // By what the pick is, not by its choice's name: Aurora's "Ability Score Improvement (Barbarian 4)" holds feats.
      // A bare score's name under an increase's choice is an increase too (Aurora's 2024 Ritual Caster: "Ability Score
      // Increase (Ritual Caster)" holds a Feat Feature named "Intelligence"). Carried as an ordinary pick it went to the
      // first choice offering "+1 Intelligence", the Half-Elf's, and pushed the Constitution chosen there out.
      const bareScore = /^ability score (improvement|increase)/i.test(s.rule.name) && BARE_SCORE.test(el?.name ?? "");
      const ability =
        el?.type !== "Feat" && (s.rule.type === "Ability Score Improvement" || bareScore || isAbility(el?.name ?? "", el?.type ?? ""));
      const t = ability ? id : map(id, false);
      pool.push({
        id: t ?? id,
        name: el?.name ?? id,
        owner: map(s.owner.id, false)!,
        ownerName: nameKey(s.owner.name),
        ownerType: s.owner.type,
        ruleType: s.rule.type,
        choice: s.rule.name,
        ability,
        spell: el?.type === "Spell",
        casting: s.rule.spellcasting,
        concept: el ? conceptOf(el) : undefined,
        at: s.at ?? 0,
      });
    }
  }
  const picks = pool.filter((p) => !p.ability);

  // A sub race 5e.tools files under another species (Aurora's Joraga Elf is a Player's Handbook Elf's sub race; 5e.tools'
  // "Joraga Nation" is "Elf (Zendikar)"'s): the species becomes that one, so the sub race has its place (fresh 358,
  // 2026-11-17: the move filled a Drow instead).
  const raceFor = (): string | undefined => {
    const mapped = map(ch.race);
    const sub = picks.find((p) => /^sub ?race$/i.test(p.ruleType));
    if (!sub || !mapped) return mapped;
    const offered = (raceId: string) =>
      resolve({ ...ch, race: raceId, selections: {}, classes: [], extras: [], options: [] }, to)
        .slots.filter((x) => /sub ?race/i.test(x.rule.type + x.rule.name))
        .flatMap((x) => x.options);
    const words = nameKey(sub.name)
      .split(" ")
      .filter(
        (w) =>
          w.length > 2 &&
          !nameKey(to.get(mapped)?.name ?? "")
            .split(" ")
            .includes(w),
      );
    const fits = (o: AElement) => words.length > 0 && words.every((w) => nameKey(o.name).split(" ").includes(w));
    if (offered(mapped).some((o) => o.id === sub.id || nameKey(o.name) === nameKey(sub.name) || fits(o))) return mapped;
    const base = nameKey(to.get(mapped)?.name ?? "").split(" ")[0];
    for (const r of to.ofType("Race").filter((x) => nameKey(x.name).split(" ")[0] === base && x.id !== mapped))
      if (offered(r.id).some(fits)) return r.id;
    return mapped;
  };
  const speciesNow = raceFor();
  const speciesSwitched = speciesNow && speciesNow !== map(ch.race) ? { from: map(ch.race)!, to: speciesNow } : undefined;
  const next: Character = {
    ...ch,
    race: speciesNow,
    background: map(ch.background),
    classes: ch.classes.map((c) => ({ ...c, classId: map(c.classId)! })),
    options: ch.options.map((x) => map(x)!),
    extras: ch.extras.map((x) => map(x)!),
    // An item with no 5e.tools version becomes a custom item of the same name, weight, cost and text, so it stays on
    // the sheet and in print (a Wooden Stake from Curse of Strahd, the 2014 "String (10 feet)").
    inventory: ch.inventory.map((it) => {
      if (!it.id) return it;
      const el = from.get(it.id);
      if (el && !twin(it.id) && to.get(it.id) === undefined && /item|armor|weapon/i.test(el.type)) {
        customItems.push(el.name);
        const cost = el.setters.cost;
        return {
          ...it,
          id: "",
          custom: {
            name: el.name,
            ...(itemWeight(el) ? { weight: itemWeight(el) } : {}),
            ...(cost?.value ? { cost: `${cost.value} ${cost.attrs.currency ?? "gp"}`.trim() } : {}),
            ...(el.description ? { description: stripHtml(el.description).trim() } : {}),
            ...(it.custom ?? {}),
          },
        };
      }
      return { ...it, id: map(it.id)! };
    }),
    prepared: Object.fromEntries(Object.entries(ch.prepared ?? {}).map(([k, v]) => [k, v.map((x) => map(x)!)])),
    companions: (ch.companions ?? []).map((c) => (c.id ? { ...c, id: map(c.id)! } : c)),
    // Everything else that names content by id: pinned favorites (a spell, feature or item), uses spent per feature,
    // companions' hit points and the wild shape creature. Unmapped, Play listed "A spell you no longer have".
    favorites: (ch.favorites ?? []).map((f) => (from.get(f.ref) ? { ...f, ref: map(f.ref, false)! } : f)),
    play: {
      ...ch.play,
      // A second limit ("ID#2") and a spell's free casts ("spell:ID") follow their element too: they were left behind.
      featureUses: Object.fromEntries(
        Object.entries(ch.play?.featureUses ?? {}).map(([k, v]) => [mapUseKey(k, (id) => (from.get(id) ? map(id, false)! : id)), v]),
      ),
      ...(ch.play?.companionHp
        ? { companionHp: Object.fromEntries(Object.entries(ch.play.companionHp).map(([k, v]) => [from.get(k) ? map(k, false)! : k, v])) }
        : {}),
      ...(ch.play?.wildShape?.creatureId
        ? { wildShape: { ...ch.play.wildShape, creatureId: map(ch.play.wildShape.creatureId, false) } }
        : {}),
    },
    selections: {},
    declined: [],
    taken: [],
  };

  // A subclass the newer rules replace with their own version (a 2014 Knowledge Domain on a 2024 Cleric: the edition
  // rule offers only the 2024 one) is kept as built, so the character does not change under the player; the newer
  // version is offered as a decision on Build (Chris, 2026-11-13). Set before the other picks are placed, so the kept
  // subclass's own choices take its old picks.
  const decisions: MoveDecision[] = [];
  const ownRepeats: string[] = [];
  {
    const r = resolve(next, to);
    for (const s of oldSlots) {
      if (s.rule.type !== "Archetype") continue;
      for (const id of s.chosen) {
        const t = map(id, false);
        const el = t ? to.get(t) : undefined;
        if (!t || !el) continue;
        // The class's subclass choice, by the class it belongs to (the two contents name its owner differently:
        // Aurora's "Level 3: Cleric Subclass", 5e.tools' Cleric).
        const root = s.root.startsWith("class:") ? `class:${map(s.root.slice(6), false)}` : s.root;
        const slot = r.slots.find(
          (x) => x.rule.type === "Archetype" && x.root === root && x.options.some((o) => nameKey(o.name) === nameKey(el.name)),
        );
        if (!slot || slot.options.some((o) => o.id === t)) continue;
        const newer = slot.options.find((o) => nameKey(o.name) === nameKey(el.name))!;
        // The same subclass from the same book is 5e.tools' copy for the other version of the class (Circle of Stars
        // for the 2014 and the 2024 Druid): no decision, the class's own copy.
        if (newer.source === el.source) {
          next.selections[slot.key] = [newer.id];
          continue;
        }
        next.selections[slot.key] = [t];
        decisions.push({ key: slot.key, older: t, newer: newer.id, what: `${el.name}: ${el.source} as built, or ${newer.source}` });
      }
    }
  }

  // Which option of a choice an old pick is: the same id; the same name (another book's copy of a spell, Aurora's
  // infusion Class Features for 5e.tools' Optional Features); or the owner's name with the pick's ("Magic Initiate
  // (Bard)" for Magic Initiate's "Bard").
  type Slot = ReturnType<typeof resolve>["slots"][number];
  // Kinds both providers type the same way: a pick of one is never an option of another kind by its name alone.
  const STRICT_KIND = /^(Feat|Spell|Language|Archetype|Class|Background)$/;
  // By name only for the same kind of owner: Magic Initiate's spell list "Druid" (a feat's option) is not the Druid class;
  // taken for it, the feat's cantrips went to the class's places and pushed the class's own pick out (fresh 40,
  // 2026-11-17). The two providers type features differently (Class Feature, Optional Feature), so by family.
  const family = (t: string) =>
    /^(Class|Archetype|Multiclass)$/.test(t)
      ? "class"
      : /^(Race|Sub Race|Species)$/.test(t)
        ? "species"
        : /^(Background|Feat)$/.test(t)
          ? t
          : "feature";
  const ownerOf = (s: Slot, p: Pick) =>
    p.owner === s.owner.id || (p.ownerName === nameKey(s.owner.name) && family(p.ownerType) === family(s.owner.type));
  const fits = (s: Slot, p: Pick, anyway = false): string | undefined => {
    // A spell stays with its spellcasting: a Warlock's spells known are not a Sorcerer's.
    // The owner's own choice takes it whatever each provider calls the casting (Blessed Warrior's cantrips: Aurora says
    // the Paladin's, 5e.tools Blessed Warrior's).
    if (p.spell && p.casting && s.rule.spellcasting && p.casting.toLowerCase() !== s.rule.spellcasting.toLowerCase() && !ownerOf(s, p))
      return undefined;
    // `anyway`: the player's pick that 5e.tools' rules rule out (Polearm Master at 4th level without Strength or
    // Dexterity 13, which Aurora's copy did not ask) is kept, marked against the rules as any such pick is.
    // An option that is another concept is never the pick: the skill Perception is not "Perception (expertise)" (a
    // Rogue's skill went to its Expertise choice, its real expertise was lost and the skill's place filled anew).
    const open = (anyway ? s.options : s.options.filter((o) => !s.blocked.has(o.id))).filter((o) => {
      const oc = p.concept ? conceptOf(o) : undefined;
      return !oc || oc === p.concept;
    });
    // A skill is never an expertise choice's: a 2024 Human's Skillful Investigation went into the Scholar's expertise
    // set (an option with no concept of its own, matched by name), and the skill became expertise (fresh 191).
    if (/^skill:/.test(p.concept ?? "") && /expertise/i.test(`${s.rule.name} ${s.owner.name}`)) return undefined;
    const byId = open.find((o) => o.id === p.id);
    if (byId) return byId.id;
    // A feat 5e.tools has as the very same feat (name and book) is that feat or nothing: its other edition's version
    // under the same name is another feat (the 2024 Grappler and Charger add +1 to a score, the 2014 ones do not), and
    // taking it changed the scores. The choice's own rules may rule the old one out; it is then kept as it was
    // (`anyway`: the engine keeps a pick a choice no longer offers and marks it).
    const self = to.get(p.id);
    if (self?.type === "Feat" && s.rule.type === "Feat")
      return anyway && to.find(s.rule.type, "").some((o) => o.id === self.id) ? self.id : undefined;
    const n = nameKey(p.name);
    // The same concept, whoever names it: Aurora's "Skill Expertise (Acrobatics)" Class Feature is 5e.tools' expertise.
    const c = p.concept;
    const byConcept = c ? open.find((o) => conceptOf(o) === c) : undefined;
    if (byConcept) return byConcept.id;
    // Or the owner's name with the pick's, either owner: "Magic Initiate (Druid)" for Magic Initiate's "Druid" (the
    // feat's own choice under Aurora, its versions under 5e.tools), "Light Bringer: Light" for Light Bringer's "Light".
    const withOwner = new Set([nameKey(`${s.owner.name} ${p.name}`), `${p.ownerName} ${n}`]);
    const kind = (to.get(p.id) ?? from.get(p.id))?.type;
    // A feat only for a feat, a spell only for a spell: the class chosen inside Aurora's Ritual Caster ("Warlock") is
    // not the feat "Ritual Caster (Warlock)" (it took the level-4 feat choice and pushed the increases a level on).
    // Nor a language for a subclass, by the exact name or a near one (`same` below): the Warlock's "The Celestial" is
    // not the language Celestial (it took one of an Orc's two language places and pushed the Vedalken chosen there
    // out, 2026-11-28).
    const sameKind = (o: (typeof open)[number]) => !((STRICT_KIND.test(o.type) || STRICT_KIND.test(kind ?? "")) && kind && kind !== o.type);
    const exact = open.find((o) => nameKey(o.name) === n && sameKind(o)) ?? open.find((o) => withOwner.has(nameKey(o.name)) && sameKind(o));
    if (exact) return exact.id;
    // A feat 5e.tools holds as versions ("Spell Sniper (Wizard)" and five more): the version its own old pick names
    // (the class Aurora's copy asked), else the first.
    const versions = open.filter((o) => o.type === kind && nameKey(o.name).startsWith(`${n} `) && /\)$/.test(o.name));
    if (kind === "Feat" && versions.length > 1) {
      const own = new Set(pool.filter((q) => q.ownerName === n).map((q) => nameKey(q.name)));
      const named = versions.find((o) => own.has(nameKey(/\(([^)]+)\)$/.exec(o.name)?.[1] ?? "")));
      if (named) return named.id;
      // Else the version whose own choices offer the feat's old picks: the 2014 Spell Sniper's cantrip Primal Savagery is
      // the Druid version's (Aurora's copy asks no class; the first version, the Bard's, did not offer it).
      const offers = (o: (typeof open)[number]) =>
        o.rules
          .filter((r) => r.kind === "select")
          .reduce((k, r) => {
            const ids = new Set(to.find(r.type, String(r.supports ?? "")).map((e) => nameKey(e.name)));
            return k + [...own].filter((x) => ids.has(x)).length;
          }, 0);
      return ([...versions].sort((x, y) => offers(y) - offers(x))[0] ?? versions[0]).id;
    }
    // Near names never fill a choice of increases: those are set to the old scores below ("Resilient (Strength)" is
    // the saving throw, not Resilient's "+1 Strength").
    // Only a pick that is an ability's bare name does (Fey Touched's "Intelligence" is its "+1 Intelligence").
    if (s.rule.type === "Ability Score Improvement") {
      if (!/^(strength|dexterity|constitution|intelligence|wisdom|charisma)$/.test(n)) return undefined;
      // And only its own owner's choice, never as the ability a feat casts with: Magic Initiate's "Intelligence"
      // (its spellcasting ability) took Poisoner's "+1" and the Dexterity chosen there was lost (2026-11-28).
      if (!ownerOf(s, p) || /spellcasting/i.test(p.choice)) return undefined;
      const hit = open.filter(
        (o) =>
          new RegExp(`^\\+\\d ${n}$`).test(nameKey(o.name).replace(/^(\d)/, "+$1")) ||
          nameKey(o.name) === `1 ${n}` ||
          nameKey(o.name) === `2 ${n}`,
      );
      return hit.length === 1 ? hit[0].id : undefined;
    }
    // A near name, when only one option has it: "Rock Gnome" is "Rock Gnome Lineage", "Wisdom" is "+1 Wisdom";
    // "Resilient (Strength)" is "Saving throw proficiency (Strength)" by what the brackets name. Never across kinds:
    // the spell Light is not the feat Light Bringer (it took a Cleric's 4th-level feat).
    // A spell may be a spell set's (5e.tools offers "Astral Elf: Known, Sacred Flame" where Aurora asked the cantrip; a
    // Witherbloom student's cantrips are "Strixhaven Initiate: Witherbloom 1"): kept as manual additions before.
    // A spell's near name never makes another spell (Circle of Death is not Spirit of Death, Suggestion is not Mass
    // Suggestion): for a spell, only a spell set, which names spells inside it.
    const same = (o: (typeof open)[number]) =>
      !kind ||
      (o.type === kind && kind !== "Spell") ||
      (kind === "Spell" && o.type === "Spell Set") ||
      (!STRICT_KIND.test(kind) && !STRICT_KIND.test(o.type));
    // Several of one name: the one from the pick's own book (two "Eladrin Elf" sub races, the Dungeon Master's Guide's
    // and the Tome of Foes'; the first by order was taken, fresh 80, 2026-11-17).
    const oldBook = bookKey(from.get(p.id)?.source ?? "");
    const one = (xs: typeof open) => {
      const ys = xs.filter(same);
      if (ys.length === 1) return ys[0].id;
      const mine = ys.filter((o) => bookKey(o.source) === oldBook);
      return mine.length === 1 ? mine[0].id : undefined;
    };
    const inName = n.length > 3 ? one(open.filter((o) => ` ${nameKey(o.name)} `.includes(` ${n} `))) : undefined;
    if (inName) return inName;
    // The other way round: the original's name holds the option's whole name (Aurora's "Fist of Unbroken Air" is
    // 5e.tools' "Unbroken Air"; unplaced, its place was filled with another discipline, 2026-12-07). Two words or
    // more, and only one such option.
    const holds = one(
      open.filter((o) => {
        const k = nameKey(o.name);
        return k.includes(" ") && k.length > 6 && ` ${n} `.includes(` ${k} `);
      }),
    );
    if (holds) return holds;
    // The distinctive words, when only one option has them all: Aurora's "Underdark Circle" (Circle Spells) is
    // 5e.tools' "Circle of the Land: Underdark"; words both owners' names and the choice's name share say nothing.
    const common = new Set([
      ...nameKey(`${s.owner.name} ${p.ownerName} ${s.rule.name} ${p.choice}`).split(" "),
      "the",
      "of",
      "a",
      "an",
      "and",
      "spells",
      "spell",
      "circle",
    ]);
    const own = n.split(" ").filter((w) => w.length > 2 && !common.has(w));
    if (own.length) {
      const hits = open
        .filter((o) => {
          const ws = new Set(nameKey(o.name).split(" "));
          return own.every((w) => ws.has(w));
        })
        .filter(same);
      // Numbered versions of one option ("Strixhaven Initiate: Witherbloom 1", "... 2"): each grants its own set (a pair
      // of the college's cantrips). The one whose grants are most of the old character's picks; before, two hits meant
      // none and the auto-fill picked another college.
      const base = (o: (typeof open)[number]) => nameKey(o.name).replace(/ \d+$/, "");
      if (hits.length === 1) return hits[0].id;
      if (hits.length > 1 && hits.every((o) => base(o) === base(hits[0]))) {
        const picked = new Set(pool.map((q) => nameKey(q.name)));
        const score = (o: (typeof open)[number]) =>
          o.rules.filter((x) => x.kind === "grant" && x.id && picked.has(nameKey(to.get(x.id)?.name ?? ""))).length;
        const book = (o: (typeof open)[number]) => (bookKey(o.source) === oldBook ? 1 : 0);
        return [...hits].sort((x, y) => score(y) - score(x) || book(y) - book(x))[0].id;
      }
    }
    // What the brackets name, as an option's brackets, its name, or inside its name: "Cloud's Jaunt (Cloud Giant)"
    // is "Cloud Giant Ancestry"; Scholar's "Skill Expertise (Medicine)" is its option "Medicine".
    const br = /\(([^)]+)\)\s*$/.exec(p.name)?.[1];
    // A dragon's colour is its damage type where 5e.tools asks the type: "Draconic Ancestry (Bronze)" is "Lightning".
    const dragon = br ? DRAGON_DAMAGE[nameKey(br)] : undefined;
    if (dragon && /dragon|draconic/i.test(`${p.name} ${p.choice} ${s.owner.name}`)) {
      const hit = one(open.filter((o) => new RegExp(`\\b${dragon}\\b`).test(nameKey(o.name))));
      if (hit) return hit;
    }
    // The pick's whole name in an option's brackets: Resilient's "Constitution" is "Saving throw proficiency
    // (Constitution)".
    const inBrackets = one(open.filter((o) => nameKey(/\(([^)]+)\)\s*$/.exec(o.name)?.[1] ?? "") === n));
    if (inBrackets) return inBrackets;
    if (!br) return undefined;
    const b = nameKey(br);
    return (
      one(open.filter((o) => nameKey(/\(([^)]+)\)\s*$/.exec(o.name)?.[1] ?? "") === b)) ??
      one(open.filter((o) => nameKey(o.name) === b)) ??
      (b.length > 3 ? one(open.filter((o) => ` ${nameKey(o.name)} `.includes(` ${b} `))) : undefined)
    );
  };
  const room = (s: Slot) => s.rule.type !== "List" && (next.selections[s.key]?.length ?? 0) < s.rule.number;
  // The owner's picks go first, to a fixed point (an invocation chosen opens its own feat choice, which its feat
  // must take before any other choice can); only then may a pick go to a choice of another owner. An owner is matched
  // by twin or by name (Aurora's Lessons of the First Ones is a Class Feature, 5e.tools' an Optional Feature). The
  // narrowest choices go first, so a choice of any skill does not take the picks a class's short list needs.
  type Mode = { owner?: boolean; level?: boolean; anyway?: boolean };
  const pass = (mode: Mode): boolean => {
    const r = resolve(next, to);
    let placed = false;
    for (const s of r.slots) {
      if (s.rule.type !== "List" || next.selections[s.key]?.length) continue;
      const l = lists.findIndex((x) => x.owner === s.owner.id && x.name === s.rule.name);
      if (l >= 0) {
        next.selections[s.key] = lists[l].values;
        lists.splice(l, 1);
        placed = true;
      }
    }
    // A maximum matching of picks to the places choices have (Kuhn's algorithm, as the importer matches trainings):
    // greedy order let 1st-level spells fill the spellbook's last places, leaving its 9th-level picks nowhere.
    const rooms = r.slots.filter(room);
    const places: { s: Slot; id?: string }[] = rooms.flatMap((x) =>
      Array.from({ length: x.rule.number - (next.selections[x.key]?.length ?? 0) }, () => ({ s: x })),
    );
    // Every allowed edge at once, the preferred first (owner and level, owner, level, then a pick the rules now rule
    // out kept at its own level, then anywhere): augmenting paths may move an earlier pick to make room for another.
    // The highest spell level a casting has slots for, on the finished character.
    const maxLevel = (casting: string) => {
      let n = 0;
      for (let k = 1; k <= 9; k++) if (r.stats.get(`${casting.toLowerCase()}:spellcasting:slots:${k}`) > 0) n = k;
      return Math.max(n, r.stats.get(`${casting.toLowerCase()}:spellcasting:slot`) || 0);
    };
    const rank = (pl: { s: Slot }, p: Pick): { rank: number; id: string } | undefined => {
      const own = ownerOf(pl.s, p),
        lvl = p.at === pl.s.at;
      // A spell the finished character can cast, in its own casting's choice whose level does not offer it yet: Aurora
      // lets a Wizard's 1st-level spellbook choice hold 2nd-level spells (the spellbook as a whole is legal at 3rd
      // level). Unplaced, they were wrongly prepared outside the spellbook and the places filled with other spells.
      const sp = to.get(p.id);
      if (
        p.spell &&
        sp?.type === "Spell" &&
        pl.s.rule.type === "Spell" &&
        p.casting &&
        pl.s.rule.spellcasting?.toLowerCase() === p.casting.toLowerCase() &&
        !pl.s.options.some((o) => o.id === p.id)
      ) {
        const level = Number(sp.setters.level?.value ?? 0);
        const sameKind = (level === 0) === /cantrip/i.test(pl.s.rule.name);
        // Only the level is waived, nothing else the choice asks: a choice of one school (the 2024 Evoker's Evocation
        // Savant) offers no spell of the pick's school, and it took Enlarge/Reduce and Arcane Vigor from the spellbook.
        const school = (e: { setters: Record<string, { value: string } | undefined> }) => (e.setters.school?.value ?? "").toLowerCase();
        const schoolOk = !school(sp) || pl.s.options.some((o) => o.type === "Spell" && school(o) === school(sp));
        // And only upward: a spell above the levels a choice offers yet, never below them (Ray of Enfeeblement, a
        // 2nd-level spell, took a warlock's 6th-level Mystic Arcanum choice).
        const offered = pl.s.options.filter((o) => o.type === "Spell").map((o) => Number(o.setters.level?.value ?? 0));
        const notBelow = !offered.length || level >= Math.min(...offered);
        if (
          level > 0 &&
          sameKind &&
          notBelow &&
          schoolOk &&
          level <= maxLevel(p.casting) &&
          fits({ ...pl.s, options: [...pl.s.options, sp] } as Slot, p)
        )
          return { rank: 3, id: p.id };
      }
      const ok = fits(pl.s, p);
      // A feat goes only to its owner's choice or its own level's: an old pick whose choice 5e.tools no longer asks
      // (a background feat it now gives outright) must not take another level's feat (it pushed Spell Sniper out).
      if ((ok && !own && !lvl && from.get(p.id)?.type === "Feat") || (ok && !own && !lvl && to.get(p.id)?.type === "Feat"))
        return undefined;
      if (ok) return { rank: own && lvl ? 0 : own ? 1 : lvl ? 2 : 4, id: ok };
      // Kept against the rules, at its own level: in its own owner's choice before another owner's (the Pact of the
      // Tome's Magic Stone, a repeat of the Warlock's own, took the Warlock's cantrip place and pushed the rest on).
      const anyway = lvl ? fits(pl.s, p, true) : undefined;
      return anyway ? { rank: own ? 1 : 3, id: anyway } : undefined;
    };
    void mode;
    // A pick whose owner is itself a pick still waiting (the Tome's cantrips before Pact of the Tome is placed) waits for
    // it: placed at once, the Tome's Magic Stone took the Warlock's own cantrip place before the Tome's choice existed.
    // The owner by name and kind: Magic Initiate's list "Druid" is not active because the Druid class is.
    const activeNames = new Set(r.active.map((a) => `${family(a.el.type)}|${nameKey(a.el.name)}`));
    // And a pick inside a subclass or sub race waits while one of those is still to place: the 2024 Evoker's
    // Evocation Savant spells went to the spellbook in the pass that placed the Evoker, before its own choice existed.
    const structural = (q: Pick) => /^(Archetype|Sub Race)$/.test(q.ruleType ?? "");
    const waiting = (p: Pick) =>
      waitForOwner &&
      ((!activeNames.has(`${family(p.ownerType)}|${p.ownerName}`) && picks.some((q) => q !== p && nameKey(q.name) === p.ownerName)) ||
        (!structural(p) && family(p.ownerType) !== "class" && picks.some((q) => q !== p && structural(q))));
    const edges = picks.map((p) =>
      waiting(p)
        ? []
        : places
            .map((pl, j) => ({ j, ...(rank(pl, p) ?? { rank: 9, id: "" }) }))
            .filter((e) => e.id && !(next.selections[places[e.j].s.key] ?? []).includes(e.id))
            // Equal rank: the narrowest choice first (the 2024 Evoker's Evocation Savant before the spellbook, which
            // offers the same spell among many; the spellbook took Snilloc's Snowball Swarm and pushed Arcane Lock out).
            .sort((x, y) => x.rank - y.rank || places[x.j].s.options.length - places[y.j].s.options.length),
    );
    const owner = new Array<number>(places.length).fill(-1);
    const take = (i: number, seen: Set<number>): boolean => {
      for (const e of edges[i]) {
        if (seen.has(e.j)) continue;
        seen.add(e.j);
        if (owner[e.j] < 0 || take(owner[e.j], seen)) {
          owner[e.j] = i;
          places[e.j].id = e.id;
          return true;
        }
      }
      return false;
    };
    // The picks with the best places first, so a pick on its own owner's choice keeps it against one from elsewhere.
    const byRank = picks
      .map((_, i) => i)
      .filter((i) => edges[i].length)
      .sort((x, y) => edges[x][0].rank - edges[y][0].rank);
    for (const i of byRank) take(i, new Set());
    const used = new Set<number>();
    // A feat is had once (an element counts once): taken in one place per round. A repeatable one (the 2024 Ability
    // Score Improvement) has copies, and the next round offers the next copy; given the same copy in four places at
    // once, three improvements and their increases were lost.
    const featTaken = new Set(
      Object.values(next.selections)
        .flat()
        .filter((x) => to.get(x)?.type === "Feat"),
    );
    for (let j = 0; j < places.length; j++) {
      const i = owner[j];
      if (i < 0) continue;
      const have = (next.selections[places[j].s.key] ??= []);
      // One choice holds an option once: a second place of the same choice wanting the same id is left.
      if (have.includes(places[j].id!)) continue;
      if (to.get(places[j].id!)?.type === "Feat") {
        if (featTaken.has(places[j].id!)) continue;
        featTaken.add(places[j].id!);
      }
      have.push(places[j].id!);
      // The test's trace (migrate.test.ts sets the list with MIGRATE_TRACE); no Node globals here, this runs in the app.
      (globalThis as { __trace?: string[] }).__trace?.push(
        `TRACE place ${picks[i].name} (at ${picks[i].at}, owner ${picks[i].ownerName}) -> ${places[j].s.rule.name} [${places[j].s.at}] = ${to.get(places[j].id!)?.name} rank ${edges[i].find((e) => e.j === j)?.rank}`,
      );
      used.add(i);
      placed = true;
    }
    for (const i of [...used].sort((a, b) => b - a)) picks.splice(i, 1);
    return placed;
  };
  let waitForOwner = true;
  // To a fixed point with picks waiting for their owners, then once more letting them go anywhere (an owner that never
  // lands must not keep its picks out for good).
  const place = () => {
    for (let round = 0; round < 120; round++) if (!pass({})) break;
    waitForOwner = false;
    for (let round = 0; round < 120; round++) if (!pass({})) break;
    waitForOwner = true;
  };

  // Ability increases: each open choice whose options raise scores (or choose how they are raised) takes the option
  // that brings the scores closest to the old sheet's, looking one choice ahead for a pattern ("+2 and +1").
  const gap = (c: Character) => buildSheet(resolve(c, to)).abilities.reduce((n, a, i) => n + Math.abs(target[i] - a.score), 0);
  // The options of a choice that raise scores or say how: all of an Ability Score Improvement choice's, else those so
  // named (the 2014 "Ability Score Improvement or feat" choice's improvement among its feats).
  const raising = (s: Slot) =>
    s.options.filter((o) => !s.blocked.has(o.id) && (s.rule.type === "Ability Score Improvement" || isAbility(o.name, o.type)));
  const abilityish = (s: Slot) => !s.rule.optional && room(s) && raising(s).length > 0;
  const best = (c: Character, s: Slot, depth: number): { id: string; gap: number } | undefined => {
    let out: { id: string; gap: number } | undefined;
    // Every option: the 2014 improvement has 21 (six "+2", fifteen pairs), and "+1 Dexterity, +1 Charisma" is the 14th.
    const all = raising(s).filter((x) => !(c.selections[s.key] ?? []).includes(x.id));
    // Where the old character's shape at this level is known and an option has it, only those are tried.
    const want = shapeAt(s.at ?? 0);
    const shaped = want.length ? all.filter((x) => want.includes(shapeOf(x.name))) : [];
    for (const o of shaped.length ? shaped : all) {
      let t: Character = { ...c, selections: { ...c.selections, [s.key]: [...(c.selections[s.key] ?? []), o.id] } };
      // A pattern ("+2 to one score and +1 to another") opens the choices that raise: fill them the same way.
      for (let d = 0; d < depth; d++) {
        const opened = resolve(t, to).slots.find((x) => x.key !== s.key && !t.selections[x.key]?.length && abilityish(x));
        const sub = opened ? best(t, opened, 0) : undefined;
        if (!opened || !sub) break;
        t = { ...t, selections: { ...t.selections, [opened.key]: [sub.id] } };
      }
      const g = gap(t);
      // On a tie, the old pick's own pattern: "+1, +1, +1" is "+1 to three different scores", not "+2 and +1".
      if (!out || g < out.gap || (g === out.gap && sameShape(o.name) && !sameShape(from.get(out.id)?.name ?? to.get(out.id)?.name ?? "")))
        out = { id: o.id, gap: g };
    }
    return out;
  };
  const shapeOld = pool.filter((p) => p.ability && /\+\d.*\+\d|\+\d to|three|two/i.test(p.name));
  const shapes = shapeOld.map((p) => shapeOf(p.name));
  // The shape the old character took at a level (Waldrom: "+1 to two abilities" at 6, 8, 12 and 14).
  const shapeAt = (at: number) => [...new Set(shapeOld.filter((p) => p.at === at).map((p) => shapeOf(p.name)))];
  const sameShape = (name: string) => shapes.includes(shapeOf(name));
  // The old increases themselves, where the old picks say which score each raised: Crusher's "+1 Strength" is
  // Crusher's "+1 Strength"; the species' "+2 Constitution, +1 Charisma" is that, not whatever sum comes nearest (the
  // nearest sum gave a Genasi +2 Strength because Crusher could then give Constitution). Each old increase is used
  // once, by the same owner's choice (a feat's) or the same level's (an origin's, a class improvement's).
  const totalsOf = (name: string): Map<string, number> => {
    const out = new Map<string, number>();
    for (const m of name.matchAll(/\+\s*(\d)\s+(strength|dexterity|constitution|intelligence|wisdom|charisma)\b/gi))
      out.set(m[2].toLowerCase(), (out.get(m[2].toLowerCase()) ?? 0) + Number(m[1]));
    return out;
  };
  // A name with sizes is each of them ("+1 Dexterity, +1 Charisma" is two increases; only the first was read). A name
  // of several scores without sizes is the set a choice may raise, not an increase: Aurora's "Strength, Constitution,
  // Charisma" (a 2014 background under the 2024 rules) was read as +1 Strength, and took the +1 meant for Constitution.
  const ABILITY_ALL = /\b(strength|dexterity|constitution|intelligence|wisdom|charisma)\b/gi;
  const increases = pool
    .filter((p) => p.ability)
    .flatMap((p) => {
      const sized = totalsOf(p.name);
      if (sized.size) return [...sized].map(([ability, left]) => ({ p, ability, left }));
      const named = new Set([...p.name.matchAll(ABILITY_ALL)].map((m) => m[1].toLowerCase()));
      // Unless the pick under it says "+1, +1, +1": then the set is the increase, one to each (the same background rule
      // taken as three +1s). Left unread, the three were guessed again as the first three scores short of the old
      // ones, before the level increases were placed: five saved characters moved a +1 from one score to another.
      if (named.size === 3 && pool.some((q) => q.ownerName === nameKey(p.name) && /^\D*\+1\s*,\s*\+1\s*,\s*\+1\s*$/.test(q.name)))
        return [...named].map((ability) => ({ p, ability, left: 1 }));
      if (named.size !== 1) return [];
      return [{ p, ability: [...named][0], left: Number(/\+\s*(\d)/.exec(p.name)?.[1] ?? /\+\s*(\d)/.exec(p.choice)?.[1] ?? 1) }];
    })
    // A feat's one choice that names a score in its brackets ("Resilient (Charisma)", Aurora's 2014 Resilient: the +1
    // and the save in one pick) is that feat's increase too. Left to the nearest total, a tie gave Constitution.
    .concat(
      pool
        .filter((p) => !p.ability && p.ownerType === "Feat" && new RegExp(`^${p.ownerName}\\b`, "i").test(nameKey(p.name)))
        .flatMap((p) => {
          const m = /\((strength|dexterity|constitution|intelligence|wisdom|charisma)\)\s*$/i.exec(p.name);
          return m ? [{ p: { ...p, ownerName: p.ownerName }, ability: m[1].toLowerCase(), left: 1 }] : [];
        }),
    );
  const matchScores = () => {
    for (let round = 0; round < 60; round++) {
      const r = resolve(next, to);
      let done = false;
      for (const s of r.slots) {
        if (!abilityish(s)) continue;
        // 5e.tools files the class's Ability Score Improvement as a feat; its increases are a level's, not a feat's (a
        // Barbarian's +2 Dexterity at 4 was matched to no old increase and filled by the nearest total instead).
        const featOwned = s.owner.type === "Feat" && !/^ability score improvement$/i.test(s.owner.name);
        const mine = increases.filter(
          (x) =>
            x.left > 0 &&
            (featOwned
              ? x.p.ownerType === "Feat" && x.p.ownerName === nameKey(s.owner.name)
              : // A level's improvement: an old one, or one already filed as the 2024 Ability Score Improvement feat (a
                // character moved before; its pairs were left out and guessed again, and a second move changed the
                // scores, found by the move's laws test).
                (x.p.ownerType !== "Feat" || x.p.ownerName === "ability score improvement") &&
                x.p.at <= 1 === (s.at ?? 0) <= 1 &&
                ((s.at ?? 0) <= 1 || x.p.at === s.at)),
        );
        if (!mine.length) continue;
        const have = (a: string) => mine.filter((x) => x.ability === a).reduce((n, x) => n + x.left, 0);
        let bestO: { id: string; t: Map<string, number>; sum: number } | undefined;
        for (const o of raising(s)) {
          if ((next.selections[s.key] ?? []).includes(o.id)) continue;
          const t = totalsOf(o.name);
          if (!t.size || ![...t].every(([a, n]) => have(a) >= n)) continue;
          const sum = [...t.values()].reduce((x, y) => x + y, 0);
          if (!bestO || sum > bestO.sum) bestO = { id: o.id, t, sum };
        }
        if (!bestO) continue;
        for (const [a, n] of bestO.t) {
          let need = n;
          // A whole old increase of exactly this size first, then parts of larger ones.
          for (const x of [...mine.filter((y) => y.ability === a)].sort((x, y) => Number(y.left === n) - Number(x.left === n))) {
            const take = Math.min(need, x.left);
            x.left -= take;
            need -= take;
            if (!need) break;
          }
        }
        next.selections[s.key] = [...(next.selections[s.key] ?? []), bestO.id];
        done = true;
        break;
      }
      if (!done) break;
    }
  };
  const fillScores = (only?: (s: Slot) => boolean) => {
    const skipped = new Set<string>();
    matchScores();
    for (let round = 0; round < 40 && gap(next) > 0; round++) {
      const s = resolve(next, to).slots.find((x) => !skipped.has(x.key) && abilityish(x) && (!only || only(x)));
      if (!s) break;
      const b = best(next, s, 3);
      if (!b || b.gap >= gap(next)) {
        skipped.add(s.key);
        continue;
      }
      next.selections[s.key] = [...(next.selections[s.key] ?? []), b.id];
      matchScores();
    }
  };

  // The species', background's and feats' own increases first, so a feat's score requirement holds when it is
  // placed (Charger: Strength or Dexterity 13); then the picks; then the class improvements a feat did not take.
  // A choice of a set ("expertise: AnyProficientSkill, or AnyProficientSkill and thieves' tools"; a lineage) that no
  // pick names: the option whose own choices then take the most old picks.
  const fillSets = () => {
    for (let round = 0; round < 20; round++) {
      const r = resolve(next, to);
      let done = false;
      for (const s of r.slots.filter((x) => room(x) && !x.rule.optional && x.rule.type === "Training Option" && x.options.length <= 8)) {
        let bestId: string | undefined,
          bestN = 0;
        for (const o of s.options.filter((x) => !s.blocked.has(x.id))) {
          const t: Character = { ...next, selections: { ...next.selections, [s.key]: [...(next.selections[s.key] ?? []), o.id] } };
          const after = resolve(t, to);
          const opened = after.slots.filter((x) => !r.slots.some((y) => y.key === x.key));
          // Picks its own choices would take, and picks it simply gives (the Rogue's "and thieves' tools" expertise).
          const gives = (p: Pick) =>
            !!p.concept && after.active.some((a) => conceptOf(a.el) === p.concept) && !r.active.some((a) => conceptOf(a.el) === p.concept);
          const n = picks.filter((p) => opened.some((x) => fits(x, p)) || gives(p)).length;
          if (n > bestN) {
            bestN = n;
            bestId = o.id;
          }
        }
        if (bestId) {
          next.selections[s.key] = [...(next.selections[s.key] ?? []), bestId];
          done = true;
          break;
        }
      }
      if (!done) break;
      place();
    }
  };
  // Picks first (a feat's own +1 counts before the species' pattern is chosen), then the scores, then again.
  place();
  fillScores((x) => x.rule.type === "Ability Score Improvement");
  place();
  // A subrace 5e.tools asks where Aurora's copy had none (the Human's, the Dragonborn's): the plain one.
  for (const s of resolve(next, to).slots)
    if (room(s) && /sub ?race/i.test(s.rule.type + s.rule.name)) {
      const plain = s.options.find((o) => /\(standard\)$/i.test(o.name));
      if (plain) next.selections[s.key] = [plain.id];
    }
  place();
  fillSets();
  fillScores();
  place();
  fillScores();

  // Spells a 2024 caster prepares rather than counts as picks: the old picks of that spellcasting become prepared.
  {
    const r = resolve(next, to);
    for (let i = 0; i < picks.length; i++) {
      const p = picks[i];
      // Spells, not cantrips: a cantrip is never prepared.
      const lvl = Number(to.get(p.id)?.setters.level?.value ?? from.get(p.id)?.setters.level?.value ?? 1);
      const entry = p.spell && p.casting && lvl > 0 ? r.spellcasting.get(p.casting.toLowerCase()) : undefined;
      if (!entry?.prepare) continue;
      const list = (next.prepared[entry.name] ??= []);
      const sp = to.get(p.id)?.type === "Spell" ? p.id : to.ofType("Spell").find((e) => nameKey(e.name) === nameKey(p.name))?.id;
      if (sp && !list.includes(sp)) {
        list.push(sp);
        picks.splice(i--, 1);
      }
    }
  }

  // What is still open, or now a repeat (5e.tools asks a Tortle's size, a Scion of the Outer Planes' resistance; it
  // grants what Aurora's copy had the player pick), is filled the way the builder fills a new character, legally;
  // the player sees each such pick in the notes and may change it. Picks the player made are not touched.
  // One Aurora pick can answer several 5e.tools choices of the same owner: Aurora's 2024 Resilient asks once
  // ("Constitution") for the increase and the save, 5e.tools asks twice. An open choice of that owner takes the
  // option the pick names (else the auto-fill below chose Strength's save).
  {
    const r = resolve(next, to);
    for (const s of r.slots.filter((x) => room(x) && !x.rule.optional)) {
      for (const p of pool) {
        if (!ownerOf(s, p) || p.spell) continue;
        const id = fits(s, p);
        const have = next.selections[s.key] ?? [];
        if (id && !have.includes(id) && have.length < s.rule.number) next.selections[s.key] = [...have, id];
      }
    }
  }
  // Nothing the player picked is dropped. A pick no choice offers (a language outside the list 5e.tools reads for
  // the background, a spell of the other edition, a feat whose choice 5e.tools words more narrowly) goes to a choice of
  // its own kind that still has room, its owner's and its level's first; the engine keeps a pick a choice does not
  // offer, and the rules check says so where a rule is broken. What finds no such choice is kept as a manual addition
  // (Manage, Manual additions), which is what a player would do by hand. Only content 5e.tools has can be kept.
  const kept: string[] = [];
  {
    const KEEPABLE = /^(Spell|Language|Feat|Proficiency)$/;
    const isCantripSlot = (x: Slot) => /cantrip/i.test(x.rule.name) || /,\s*0\s*$/.test(x.rule.supports ?? "");
    const takes = (x: Slot, p: Pick, el: AElement): number => {
      if (x.rule.type === "List" || x.rule.type !== el.type || !room(x) || (next.selections[x.key] ?? []).includes(el.id)) return -1;
      const own = ownerOf(x, p),
        lvl = p.at === (x.at ?? 0);
      if (el.type === "Spell") {
        if ((Number(el.setters.level?.value ?? 0) === 0) !== isCantripSlot(x)) return -1;
        if (p.casting && x.rule.spellcasting && p.casting.toLowerCase() !== x.rule.spellcasting.toLowerCase() && !own) return -1;
      }
      // A feat where it was: its owner's choice or its own level's. Failing those, a feat choice that offers it and is
      // still empty takes it: the alternative was the auto-fill inventing another feat there while this one became a
      // manual addition.
      if (el.type === "Feat" && !own && !lvl) return x.options.some((o) => o.id === el.id && !x.blocked.has(o.id)) ? 5 : -1;
      // A choice that offers it before one that does not (where the engine keeps it marked against the rules).
      const offered = x.options.some((o) => o.id === el.id) ? 0 : 10;
      return offered + (own && lvl ? 0 : own ? 1 : lvl ? 2 : 3);
    };
    for (let i = 0; i < picks.length; i++) {
      const p = picks[i];
      const el = to.get(p.id);
      if (!el || !KEEPABLE.test(el.type)) continue;
      const r = resolve(next, to);
      // Had already, by id or (a spell another edition's copy of which a spell set grants: Strixhaven's Chill Touch) by
      // name: kept again as a manual addition, the cantrip was on the sheet twice.
      if (
        r.ids.has(el.id) ||
        (el.type === "Spell" && r.active.some((a) => a.el.type === "Spell" && nameKey(a.el.name) === nameKey(el.name)))
      ) {
        picks.splice(i--, 1);
        continue;
      }
      const best = r.slots
        .map((x) => ({ x, rank: takes(x, p, el) }))
        .filter((y) => y.rank >= 0)
        .sort((a, b) => a.rank - b.rank)[0];
      if (best) {
        next.selections[best.x.key] = [...(next.selections[best.x.key] ?? []), el.id];
        kept.push(`${el.name} (in ${best.x.rule.name})`);
      } else {
        if (!next.extras.includes(el.id)) next.extras = [...next.extras, el.id];
        kept.push(`${el.name} (as a manual addition)`);
      }
      picks.splice(i--, 1);
    }
  }
  // A feat whose increase and saving throw are one ability (the 2014 Resilient: "Increase the chosen ability score by
  // 1 ... You gain proficiency in saving throws using the chosen ability"): Aurora picks it once ("Resilient
  // (Wisdom)"), 5e.tools asks twice; the move placed the increase and left the saving throw open. It is the player's
  // own pick, so kept as built even where it repeats a save the class gives.
  const chosenSaves: string[] = [];
  {
    const r = resolve(next, to);
    for (const save of r.slots) {
      if (save.rule.type !== "Proficiency" || !/saving throw/i.test(save.rule.name)) continue;
      // Placed already (by the bracket's name): still the player's own pick.
      const have = next.selections[save.key] ?? [];
      if (have.length) {
        chosenSaves.push(...have.map((id) => nameKey(to.get(id)?.name ?? id)));
        continue;
      }
      const inc = r.slots.find((x) => x.owner.id === save.owner.id && x.rule.type === "Ability Score Improvement" && x.chosen.length === 1);
      const ability = inc && /(strength|dexterity|constitution|intelligence|wisdom|charisma)/i.exec(to.get(inc.chosen[0])?.name ?? "")?.[1];
      if (!ability || !/the chosen ability/i.test(save.owner.description)) continue;
      const opt = save.options.find((o) => new RegExp(`\\b${ability}\\b`, "i").test(o.name));
      if (opt) {
        next.selections[save.key] = [opt.id];
        chosenSaves.push(nameKey(opt.name));
      }
    }
  }
  // A 2014 Dragonborn's dragon sets its damage resistance: Aurora picks both at once ("Draconic Ancestry (Red)"),
  // 5e.tools asks the resistance and the dragon. The pick is the dragon, so the resistance follows it (a Red one's place
  // was filled with acid).
  {
    const r = resolve(next, to);
    for (const id of r.slots.filter((x) => x.root === "race").flatMap((x) => x.chosen)) {
      const el = to.get(id);
      const asked =
        el?.type === "Training Option" ? /^ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_\w+$/.exec(el.requirements ?? "")?.[0] : undefined;
      const place = asked && r.slots.find((x) => x.root === "race" && !x.chosen.length && x.options.some((o) => o.id === asked));
      if (place) next.selections[place.key] = [asked];
    }
  }
  const beforeFill = resolve(next, to);
  const filledCh0 = autoFill(next, to);
  // The player's own picks stay, even those 5e.tools' rules rule out (kept and listed): only open choices, and
  // repeats (a pick 5e.tools now grants elsewhere, wasted), take the auto-fill's picks.
  const filledCh = { ...filledCh0, selections: { ...filledCh0.selections } };
  // What the player had left open stays open: a choice the old character had not made (two spells not yet learned, a
  // skill not chosen) is the player's to make, not the auto-fill's. Counted by kind: a spell choice by its casting,
  // anything else by its owner's name (the two providers' choices are not one to one).
  // A subclass by its kind alone too: Aurora's "Sorcerous Origin" is 5e.tools' Sorcerer's subclass choice (a playtest
  // Sea Sorcerer's place was filled with Draconic Bloodline, and hit points rose; 2026-11-18).
  // A language by its kind alone: the two providers name the owner differently (Aurora's Favored Enemy asks the 6th-level
  // language, 5e.tools' "Favored Enemy and Natural Explorer improvements"), and a "Minion" with no 5e.tools version had
  // its place filled with another language (fresh 52, 2026-11-17).
  // Cantrips and spells apart: a playtest 1st-level spell's open place is not a cantrip's (a Sorcerer came out one
  // cantrip short).
  const kindOf = (x: Slot) =>
    x.rule.type === "Spell"
      ? `Spell|${(x.rule.spellcasting ?? "").toLowerCase()}|${/cantrip/i.test(x.rule.name) ? 0 : 1}`
      : x.rule.type === "Language" || x.rule.type === "Archetype" || x.rule.type === "Feat"
        ? x.rule.type
        : `${x.rule.type}|${nameKey(x.owner.name)}`;
  const leftOpen = new Map<string, number>();
  // The picks with no place whose places stay open, by kind: each is the player's to replace (a decision, with the
  // choice's own options to pick from), never the auto-fill's.
  const openFor = new Map<string, string[]>();
  // A pick made twice is not a place left open: the player chose, wrongly, and the fill takes the place ("Chosen for
  // you"); left open, a Sorcerer's Mind Sliver twice came out one cantrip short of the class table.
  for (const x of oldSlots)
    if (!x.rule.optional && x.rule.type !== "List" && x.chosen.length < x.rule.number)
      leftOpen.set(kindOf(x), (leftOpen.get(kindOf(x)) ?? 0) + x.rule.number - x.chosen.length);
  // A pick with no 5e.tools version (a tool from Unearthed Arcana, an instrument only Aurora lists) leaves its place
  // open too: filled, the character gained a skill it never had in place of the tool it lost.
  for (const p of picks) {
    if (beforeFill.ids.has(p.id)) continue;
    const pickLevel = Number((from.get(p.id) ?? to.get(p.id))?.setters.level?.value ?? 1);
    const k =
      p.ruleType === "Spell"
        ? `Spell|${(p.casting ?? "").toLowerCase()}|${pickLevel === 0 ? 0 : 1}`
        : // A feat by its kind alone too: Aurora's improvement and 5e.tools' "Ability Score Improvement or feat" name
          // their owners differently, and a playtest feat's place (Medic) was filled with +2 Dexterity (2026-11-28).
          p.ruleType === "Language" || p.ruleType === "Archetype" || p.ruleType === "Feat"
          ? p.ruleType
          : `${p.ruleType}|${p.ownerName}`;
    leftOpen.set(k, (leftOpen.get(k) ?? 0) + 1);
    openFor.set(k, [...(openFor.get(k) ?? []), p.name]);
  }
  // How often the original picked each thing, by name: twice means the player's own repeat (Aurora allowed the same
  // cantrip from two lists, a skill twice), which is kept as built and offered as a decision; a repeat the move made
  // (5e.tools grants what Aurora had the player pick) is picked again as before.
  const oldPicks = new Map<string, number>();
  // By name, and by what a name's brackets name: Aurora's "Blessings of Knowledge (Religion)" is Religion again.
  // And by concept: Aurora's two "Skill Expertise (Survival)" picks (a Proficiency and a Class Feature) are 5e.tools'
  // "Survival (expertise)" twice (a College of Whispers bard's Skill Expert repeat was dropped, its place left empty).
  const oldPickConcepts = new Map<string, number>();
  for (const s of oldSlots)
    for (const id of s.chosen) {
      const n = from.get(id)?.name ?? id;
      const keys = new Set([nameKey(n), ...[...n.matchAll(/\(([^)]+)\)/g)].map((m) => nameKey(m[1]))]);
      for (const k of keys) oldPicks.set(k, (oldPicks.get(k) ?? 0) + 1);
      const c = from.get(id) ? conceptOf(from.get(id)!) : undefined;
      if (c) oldPickConcepts.set(c, (oldPickConcepts.get(c) ?? 0) + 1);
    }
  // A repeat the original had already, whatever its other source: a Monk's Stealth when the 2014 Urchin grants it too
  // (one pick and a grant, so the count above is one). The player built it so; replaced, the sheet gained a skill.
  const oldRepeats = new Set<string>(chosenSaves);
  // And by concept: Aurora's "Skill Expertise (Survival)" is 5e.tools' "Survival (expertise)" (a College of Whispers
  // bard's Skill Expert repeat was dropped and its place left empty, 2026-11-18).
  const oldRepeatConcepts = new Set<string>();
  for (const s of oldSlots)
    for (const msg of opts.namesOnly ? [] : repeatedPicks(old, s)) {
      const m = /^[^:]*: (.+?) \(already /.exec(msg);
      if (!m) continue;
      oldRepeats.add(nameKey(m[1]));
      for (const id of s.chosen) {
        const el = from.get(id);
        const k = el && nameKey(el.name) === nameKey(m[1]) ? conceptOf(el) : undefined;
        if (k) oldRepeatConcepts.add(k);
      }
    }
  const nameOf = (id: string) => to.get(id)?.name ?? from.get(id)?.name ?? id;
  for (const x of beforeFill.slots) {
    if (x.rule.type === "List") continue;
    const repeats = x.chosen.length > 0 && repeatedPicks(beforeFill, x).length > 0;
    // The player's picks, and the auto-fill's only for the places left (a spellbook short of two spells).
    let mine = repeats ? (filledCh0.selections[x.key] ?? []).filter((id) => x.chosen.includes(id)) : (next.selections[x.key] ?? x.chosen);
    if (repeats) {
      const here = filledCh0.selections[x.key] ?? [];
      const removed = x.chosen.filter((id) => !here.includes(id));
      const added = here.filter((id) => !x.chosen.includes(id));
      const own = removed.filter(
        (id) =>
          (oldPicks.get(nameKey(nameOf(id))) ?? 0) >= 2 ||
          oldRepeats.has(nameKey(nameOf(id))) ||
          (!!to.get(id) && oldRepeatConcepts.has(conceptOf(to.get(id)!) ?? "")) ||
          (oldPickConcepts.get((to.get(id) && conceptOf(to.get(id)!)) ?? "") ?? 0) >= 2,
      );
      if (own.length) {
        mine = [...x.chosen];
        ownRepeats.push(...own.map(nameOf));
        own.forEach((id, i) => {
          if (added[i])
            decisions.push({
              kind: "repeat",
              key: x.key,
              older: id,
              newer: added[i],
              what: `${x.rule.name}: ${nameOf(id)} twice, or ${nameOf(added[i])}`,
            });
        });
      }
    }
    const room = Math.max(0, x.rule.number - mine.length);
    const keep = Math.min(room, leftOpen.get(kindOf(x)) ?? 0);
    if (keep) {
      leftOpen.set(kindOf(x), (leftOpen.get(kindOf(x)) ?? 0) - keep);
      for (let i = 0; i < keep; i++) {
        const what = openFor.get(kindOf(x))?.shift();
        if (what) decisions.push({ kind: "open", key: x.key, older: "", newer: "", what });
      }
    }
    const extra = (filledCh0.selections[x.key] ?? []).filter((id) => !mine.includes(id)).slice(0, room - keep);
    filledCh.selections[x.key] = [...mine, ...extra];
    if (!filledCh.selections[x.key].length) delete filledCh.selections[x.key];
  }
  const filledR = resolve(filledCh, to);
  const filled = filledR.slots.flatMap((x) =>
    x.chosen
      .filter((id) => !beforeFill.slots.find((y) => y.key === x.key)?.chosen.includes(id))
      .map((id) => `${x.rule.name}: ${to.get(id)?.name ?? id}`),
  );
  // The prepared spells stay the player's: the auto-fill prepares up to the limit, which gave a moved character
  // spells it never had. Only a casting the old character had nothing prepared for, and now must prepare, is filled.
  const preparedNow = { ...next.prepared };
  for (const [k, v] of Object.entries(filledCh.prepared ?? {}))
    if (!Object.keys(ch.prepared ?? {}).length && !preparedNow[k]?.length) preparedNow[k] = v;
  Object.assign(next, { selections: filledCh.selections, prepared: preparedNow });
  // A pick the rebuilt character has anyway (5e.tools grants what Aurora asked) has its place.
  const final = resolve(next, to);
  // One language more than before, because a picked one found no place and was kept as a manual addition (a 2024 Orc
  // built with Aurora's customized languages: three and no Common; 5e.tools gives Common and two picks). The rules give
  // no such extra, and which one goes is the player's call (Chris 2026-11-28: the move asks, it never decides).
  {
    const known = (r: ReturnType<typeof resolve>) =>
      new Set(r.active.filter((a) => a.el.type === "Language").map((a) => nameKey(a.el.name)));
    const added = next.extras.filter(
      (id) => to.get(id)?.type === "Language" && !ch.extras.includes(id) && !(ch.extras ?? []).some((o) => map(o, false) === id),
    );
    const surplus = added.length ? Math.min(added.length, known(final).size - known(old).size) : 0;
    const picked = [...new Set([...final.slots.filter((x) => x.rule.type === "Language").flatMap((x) => x.chosen), ...added])];
    for (let i = 0; i < surplus; i++)
      decisions.push({ kind: "drop", key: `language ${i + 1}`, older: "", newer: "", what: "language", options: picked });
  }
  const names = new Set(final.active.map((a) => nameKey(a.el.name)));
  // "Channel Divinity: Divine Spark" is "Divine Spark" where 5e.tools grants it.
  const had = (n: string) => names.has(nameKey(n)) || names.has(nameKey(n.replace(/^[^:]+:\s*/, "")));
  const unplaced = picks.filter((p) => !final.ids.has(p.id) && !had(p.name)).map((p) => ({ id: p.id, name: p.name, choice: p.choice }));
  const open = final.slots
    .filter((x) => room(x) && !x.rule.optional && x.options.length)
    .map(
      (x) =>
        `${x.owner.name}: ${x.rule.name} [${x.options
          .slice(0, 4)
          .map((o) => o.name)
          .join("; ")}${x.options.length > 4 ? "; …" : ""}]`,
    );
  const againstRules = final.slots.flatMap((x) =>
    x.chosen
      .filter((id) => x.blocked.has(id))
      .map((id) => `${x.rule.name}: ${to.get(id)?.name ?? id} (${x.whyBlocked?.(id) ?? "against the rules"})`),
  );
  if (decisions.length) next.moveDecisions = decisions;
  const textKept = [...noTwin.values()]
    .filter((x) => !/^(Race|Sub Race|Background|Class|Archetype)$/.test(x.type))
    .map((x) => ({ name: x.name, type: x.type, text: stripHtml(from.get(x.id)?.description ?? "").trim() }))
    .filter((x) => x.text);
  // A pick with no 5e.tools version and no place (the "Minion" language of a Ranger's favored enemy): kept by its id, as
  // a manual addition, and its text in the note, like other content 5e.tools does not have (section 4, rule 1).
  for (const u of unplaced) {
    const old = from.get(u.id);
    // Only what 5e.tools has under no name of that kind (a Feat or a companion it holds in another shape is placed
    // elsewhere or explained, not kept twice).
    if (to.get(u.id) || !old || !/^(Spell|Language|Proficiency)$/.test(old.type) || textKept.some((x) => x.name === old.name)) continue;
    if (to.ofType(old.type).some((e) => nameKey(e.name) === nameKey(old.name))) continue;
    if (!next.extras.includes(u.id)) next.extras = [...next.extras, u.id];
    textKept.push({ name: old.name, type: old.type, text: stripHtml(old.description ?? "").trim() || old.name });
  }
  // Picks the move wrote under an element the moved character does not take, at any level of its classes (a fourth
  // Ability Score Improvement's +2, left from a placement tried and given up): the engine ignores them; cleared, so the
  // copy holds only what its sheet shows (W2's "Earlier choices with no place now" found 152 of 400 moved characters).
  for (const k of noPlaceKeys(next, final)) delete next.selections[k];

  return {
    ch: next,
    moved,
    noTwin: [...noTwin.values()],
    unplaced,
    open,
    againstRules,
    filled,
    kept,
    ownRepeats,
    decisions,
    customItems,
    textKept,
    speciesSwitched,
  };
}
