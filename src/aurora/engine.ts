import type { AElement, SelectRule, SetterValue, SpellcastingInfo } from "./types";
import type { ARegistry } from "./registry";
import { explainUnmet, meets, type ReqCtx } from "./requirements";
import { StatBook, type StatInputs } from "./stats";
import { ABILITY_IDS, totalLevel, type AbilityId, type Character } from "./character";
import { isModern } from "./edition";
import { wornArmor } from "./hands";
import { alignmentOf, asksBearer, bearerHas, bearerNeedName, faithsOf, ITEM_UNLOCKED } from "./bearer";
import { conceptOf, conceptOfMarker } from "../engine/concepts";
import { choiceEdition, defaultIn } from "../engine/editionPolicy";
import { hash } from "../engine/load";
import { resolveTimeline } from "../engine/timeline";
import { otherForm, picksOfOtherForm, upgradeSelections } from "../engine/selections";

export interface ActiveElement {
  el: AElement;
  ownerLevel: number;
  /** Id of the element that granted or selected it, empty for roots. */
  from: string;
  /** Where in the build it comes from: "race", "background", "class:<id>", "item" or "option". */
  root: string;
}

export interface SpellcastingEntry {
  name: string;
  ability: string;
  prepare: boolean;
  lists: string[];
  /** The lists its cantrip choices draw on, when a widening reached spells only (see `extendLists` in resolve). */
  cantripLists?: string[];
  /** Class element that owns this entry. */
  owner: string;
  /** The element that declares the spellcasting: the class itself, or the feat or species taken through it. */
  giver?: string;
  /** The abilities the giver raised, when its spells are cast with "the ability increased by this feat" (inherit). */
  inherits?: string[];
  /** Class level of the owner. */
  level: number;
  /** A class's own spellcasting, not a species', feat's or item's: only these share the multiclass slot table. */
  fromClass?: boolean;
}

export interface SpellPick {
  id: string;
  /** Spellcasting entry name, for example "Wizard". */
  casting: string;
  /** Granted spells are always prepared and do not count against the limit. */
  granted: boolean;
  prepared: boolean;
  /** Where the spell was offered from, used to pick a spellcasting entry when none was named. */
  hint?: string;
  /** The element whose rule gave the spell (a feat or a species trait), for spells outside any class's spellcasting. */
  from?: string;
  /** Casts the giver allows without a slot ("1/Long Rest"), and the slot level they are cast at when it is higher. */
  uses?: string;
  castAt?: number;
  /** On the line only by being ticked as prepared (a class that prepares from its list): no pick of any choice. */
  onlyPrepared?: boolean;
  /** Picked among the spells of the spellbook (SelectRule.inSpellbook): the spellbook's own spell, not one more. */
  inSpellbook?: boolean;
}

export interface SelectSlot {
  key: string;
  owner: AElement;
  rule: SelectRule;
  /** Text choices for "List" selects. */
  listItems?: { id: string; text: string }[];
  ownerLevel: number;
  root: string;
  chosen: string[];
  defaulted: boolean;
  /** An optional or variant choice the player chose not to take. */
  declined?: boolean;
  /** The key of this choice's other form (selections.ts, otherForm), and the same key when the picks are read from there. */
  otherKey?: string;
  savedAs?: string;
  options: AElement[];
  /** Options whose own requirements are not met right now. */
  blocked: Set<string>;
  /** Why a blocked option is blocked, in words for the player; worked out when asked (lists ask for what they show). */
  whyBlocked?: (id: string) => string | undefined;
  filter: string;
  /** The class level at which this choice is made (1 for species and background choices). */
  at?: number;
  /** For a choice tied to an increase (Resilient's saving throw): the options the character had when it was made. */
  hadThen?: string[];
}

export interface Pass {
  ids: Set<string>;
  active: ActiveElement[];
  stats: StatBook;
  spellcasting: Map<string, SpellcastingEntry>;
  spellPicks: SpellPick[];
  rawSlots: Omit<SelectSlot, "options" | "blocked" | "filter">[];
  /** Where and at which class level each element was gained. */
  gained: Map<string, { root: string; at: number }>;
  /**
   * How each id came to the character: one chain of ancestors (root first) per source. A requirement such as
   * "!ID_PROFICIENCY_SKILL_PERCEPTION" on an element that itself leads to Perception means "from elsewhere", so the
   * element's own contribution is left out when it is judged (docs/ENGINE-PLAN.md: provenance).
   */
  via: Map<string, string[][]>;
  warnings: string[];
  signature: string;
}

export interface Resolved extends Pass {
  character: Character;
  slots: SelectSlot[];
  totalLevel: number;
  classLevels: Record<string, number>;
  reg: ARegistry;
}

const lc = (s: string) => s.toLowerCase();
/** Marker-style grants whose element may live only inside Aurora itself. */
const QUIET_TYPES = new Set(["Grants", "Information", "Size", "Condition", "Vision", "Rule"]);

export function hitDieOf(el: AElement | undefined): number {
  const hd = el?.setters.hd?.value ?? "";
  const m = hd.match(/d\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : 0;
}

function setterNum(s: SetterValue | undefined): number {
  const n = parseFloat(s?.attrs.lb ?? s?.value ?? "");
  return Number.isNaN(n) ? 0 : n;
}
export const itemWeight = (el: AElement | undefined): number => setterNum(el?.setters.weight);

const SHIELD_TAGS = ["shield"];

/** What the character wears, for `equipped="[armor:heavy]"` style checks. */
function equippedFacts(ch: Character, reg: ARegistry) {
  let armor = "none";
  let shield = false;
  // Weapons in hand: how many melee ones, and whether one is held in both hands (a versatile weapon used two-handed).
  let melee = 0;
  let weapons = 0;
  let bothHands = false;
  const names: string[] = [];
  const { spare } = wornArmor(ch, reg);
  for (const it of ch.inventory) {
    if (!it.equipped || !it.id || spare.has(it.uid)) continue;
    const el = reg.get(it.id);
    if (el?.type === "Weapon") {
      weapons++;
      names.push(lc(el.name));
      // The weapon it is: a Vicious Double-Bladed Scimitar is a double-bladed scimitar, whatever it is called.
      if (el.setters["weapon kind"]) names.push(lc(el.setters["weapon kind"].value));
      if (!el.supports.some((t) => lc(t).includes("ranged"))) melee++;
      if (it.twoHanded || el.supports.some((t) => /two-handed/i.test(t))) bothHands = true;
      continue;
    }
    if (!el || el.type !== "Armor") continue;
    const kind = lc(el.setters.armor?.value ?? "");
    if (SHIELD_TAGS.includes(kind) || /shield/i.test(el.name)) shield = true;
    else armor = kind || "armor";
  }
  return { armor, shield, melee, weapons, bothHands, names };
}

/** The concept an id stands for (skill, save, training, language, size, sense), or "" when none. Per registry. */
const CONCEPT_OF = new WeakMap<ARegistry, Map<string, string>>();
function conceptKey(reg: ARegistry, id: string): string {
  const byReg = CONCEPT_OF.get(reg) ?? CONCEPT_OF.set(reg, new Map()).get(reg)!;
  let k = byReg.get(id);
  if (k === undefined) {
    const el = reg.get(id);
    k = (el ? conceptOf(el) : conceptOfMarker(id)) ?? "";
    byReg.set(id, k);
  }
  return k;
}
/** The ids a walk reached, by concept. */
const CONCEPTS = new WeakMap<Pass, Map<string, string[]>>();
function conceptIndex(p: Pass, reg: ARegistry): Map<string, string[]> {
  let m = CONCEPTS.get(p);
  if (!m) {
    m = new Map();
    for (const id of p.ids) {
      const k = conceptKey(reg, id);
      if (k) (m.get(k) ?? m.set(k, []).get(k)!).push(id);
    }
    CONCEPTS.set(p, m);
  }
  return m;
}

// Asked for every rule of every element, so worked out once per walk and once per character.
const TYPES = new WeakMap<Pass, Set<string>>();
const NO_TYPES = new Set<string>();
const FACTS = new WeakMap<Character, { worn: string; facts: ReturnType<typeof equippedFacts> }>();
function typesOf(prev: Pass | null): Set<string> {
  if (!prev) return NO_TYPES;
  let t = TYPES.get(prev);
  if (!t) {
    t = new Set(prev.active.map((a) => lc(a.el.type)));
    TYPES.set(prev, t);
  }
  return t;
}

export function makeCtx(prev: Pass | null, level: number, ch: Character, reg: ARegistry, empty: StatBook, self?: string): ReqCtx {
  const ids = prev?.ids ?? new Set<string>();
  // Judged for `me`: an id that reaches the character only through `me` does not count ("from elsewhere").
  const fromElsewhere = (id: string, me: string | undefined) => {
    if (!me) return true;
    // A sub race chosen through its own species is still the character's: the species' "not with this descent" is a
    // gate, not a loop (the Half-Elf's own two skills step aside for a Sword Coast descent's, and its +1s for a Mark's;
    // judged "from elsewhere", every such gate failed, found 2026-11-17).
    if (reg.get(id)?.type === "Sub Race") return true;
    const chains = prev?.via?.get(id);
    return !chains || chains.some((c) => !c.includes(me));
  };
  // By concept as well: a requirement naming Aurora's Heavy Armor training is met by 5e.tools' (one concept, two ids).
  const hasAs = (id: string, me: string | undefined) => {
    if (ids.has(id) && id !== me) return fromElsewhere(id, me);
    // What no choice of the build answers: the alignment and faith in the details, and the switch on the item itself.
    if (id === ITEM_UNLOCKED)
      return ch.inventory.some((i) => i.id === me && i.equipped && !!i.unlocked && (i.attuned || !needsAttunement(reg.get(i.id))));
    const own = bearerHas(id, ch);
    if (own !== undefined) return own;
    const k = conceptKey(reg, id);
    if (!k || !prev) return id === me ? ids.has(id) : false;
    // Never the element being judged itself: "!B" on A, where A and B are one concept, asks about B, not A.
    return (conceptIndex(prev, reg).get(k) ?? []).some((x) => x !== me && fromElsewhere(x, me));
  };
  const has = (id: string) => hasAs(id, self);
  const types = typesOf(prev);
  // Some callers equip items in place, so the cached facts are checked against what is worn now.
  const worn = ch.inventory.map((i) => (i.equipped && i.id ? `${i.id}+${i.magic ?? 0}` : "")).join(",");
  let cached = FACTS.get(ch);
  if (!cached || cached.worn !== worn) FACTS.set(ch, (cached = { worn, facts: equippedFacts(ch, reg) }));
  const facts = cached.facts;
  const stats = prev?.stats ?? empty;
  const ctx: ReqCtx = {
    hasId: has,
    as: (me) => ({ ...ctx, hasId: (id: string) => hasAs(id, me) }),
    hasType: (t) => types.has(lc(t)),
    level,
    characterLevel: totalLevel(ch),
    stat: (n) => stats.get(n),
    equipped: (kind, value) => {
      const v = lc(value);
      if (kind === "armor") {
        if (v === "none") return facts.armor === "none";
        if (v === "any") return facts.armor !== "none";
        return facts.armor === v;
      }
      if (kind === "shield") return v === "none" ? !facts.shield : facts.shield;
      // A weapon in each hand (Aurora's "[primary:any],[secondary:any]", the Dual Wielder's AC): "primary" is a weapon in
      // hand, "secondary" a second melee weapon in the other; "versatile" on the primary is one held in both hands.
      if (kind === "primary")
        return v === "none"
          ? facts.weapons === 0
          : v === "versatile"
            ? facts.bothHands
            : v === "any"
              ? facts.weapons > 0
              : facts.names.some((n) => n.includes(v));
      if (kind === "secondary") return v === "none" ? facts.melee < 2 || facts.bothHands : facts.melee >= 2 && !facts.bothHands;
      return false;
    },
  };
  return ctx;
}

function inputsFor(ch: Character, reg: ARegistry, spellAbility: Record<string, string>): StatInputs {
  const classLevels: Record<string, number> = {};
  for (const c of ch.classes) {
    const el = reg.get(c.classId);
    if (el) classLevels[lc(el.name)] = (classLevels[lc(el.name)] ?? 0) + c.level;
  }
  const attunedCount = attunedItems(ch, reg).length;
  return {
    abilityBase: ch.abilityBase,
    totalLevel: totalLevel(ch),
    classLevels,
    attunedCount,
    spellAbility,
    baseHp: (conMod) => baseHitPoints(ch, reg, conMod),
  };
}

/** Hit points from hit dice and Constitution, before bonuses from stat rules. */
export function baseHitPoints(ch: Character, reg: ARegistry, conMod: number): number {
  let hp = 0;
  let n = 0;
  for (const c of ch.classes) {
    const die = hitDieOf(reg.get(c.classId));
    for (let i = 0; i < c.level; i++) {
      n++;
      // A level gives at least 1 hit point, whatever the roll and the Constitution modifier (both Player's Handbooks:
      // "add the total (minimum of 1)"); a Wizard with Constitution 3 who rolled a 1 lost 3 for that level.
      if (n === 1) hp += Math.max(1, die + conMod);
      else {
        const roll = ch.hpMode === "roll" ? ch.hpRolls[String(n)] : undefined;
        hp += Math.max(1, (roll ?? Math.floor(die / 2) + 1) + conMod);
      }
    }
  }
  return hp;
}

/**
 * Ids that `el` excludes and that exclude `el` back ("!B" on A and "!A" on B): the two are one thing from two books
 * (the DMG's and the 2024 PHB's Pistol). Judged against the previous walk they switch each other off and on forever;
 * judged within the walk, the one reached first is kept.
 */
const MUTUAL = new WeakMap<ARegistry, Map<string, Set<string>>>();
function mutualExclusions(el: AElement, reg: ARegistry): Set<string> {
  const byReg = MUTUAL.get(reg) ?? MUTUAL.set(reg, new Map()).get(reg)!;
  let out = byReg.get(el.id);
  if (!out) {
    out = new Set<string>();
    for (const m of (el.requirements ?? "").matchAll(/!\s*(ID_[A-Z0-9_]+)/g)) {
      const other = reg.get(m[1]);
      if (other && new RegExp(`!\\s*${el.id}\\b`).test(other.requirements ?? "")) out.add(m[1]);
    }
    byReg.set(el.id, out);
  }
  return out;
}

/**
 * A choice's stable key (docs/ENGINE-PLAN.md 1.6): the owner's id and a fingerprint of the choice (its kind, name and
 * level), with a count when the owner has two such choices. It does not move when content adds or reorders rules.
 */
const KEYS = new WeakMap<AElement, string[]>();
/**
 * A choice the player may turn down: one marked optional, or a variant ("Variant Feature", "Optional class feature").
 * Not a choice inside a variant that was taken (C7.5: the Variant Human's increase, skill and feat were left turned
 * down): once the variant is the character's, what it asks for is required. Nor a choice that only carries the name
 * of an owner called a variant, nor any choice of a subrace or a species' trait.
 */
export function skippable(rule: { name: string; optional?: boolean }, owner?: { type: string; name?: string }): boolean {
  if (rule.optional) return true;
  if (owner && /variant/i.test(owner.type)) return false;
  // What a subrace or a species' trait asks for is part of it, whatever it is called: 5e.tools names the Variant
  // Human's choices after the subrace's short name ("Variant (+1)", "Variant skill"), a variant tiefling's "Variant;
  // Winged (+2)" and a half-elf descent's "Variant feature (choose 1)". Read as variants they were turned down from
  // the start and never asked for (audit 2026-12-24); such a choice is the player's to decline only when marked so.
  if (owner && (owner.type === "Sub Race" || owner.type === "Racial Trait")) return false;
  // The owner's own name inside the choice's label says nothing about the choice (5e.tools' "Variant Noble (Knight)
  // language" is the Knight's language; read as a variant, it was never asked).
  const label = owner?.name ? rule.name.split(owner.name).join(" ") : rule.name;
  return /\b(variant|optional)\b/i.test(label);
}

export function choiceKey(el: AElement, rule: SelectRule, idx: number): string {
  let keys = KEYS.get(el);
  if (!keys) {
    const seen = new Map<string, number>();
    keys = el.rules.map((r) => {
      if (r.kind !== "select") return "";
      const print = hash(`${r.type}|${r.name.toLowerCase().trim()}|${r.level ?? ""}`);
      const n = seen.get(print) ?? 0;
      seen.set(print, n + 1);
      return `${el.id}#${print}${n ? `.${n + 1}` : ""}`;
    });
    KEYS.set(el, keys);
  }
  return keys[idx] || `${el.id}#${hash(`${rule.type}|${rule.name.toLowerCase().trim()}|${rule.level ?? ""}`)}`;
}

/** The key of what widens every class's list (`SpellcastingInfo.everyClass`); no casting has this name. */
const EVERY_CLASS = "* every class";

/** One walk over the character's content, with requirements judged against `prev` (exported for the timeline resolver). */
export function walk(ch: Character, reg: ARegistry, prev: Pass | null): Pass {
  const spellAbility: Record<string, string> = {};
  const inputs = inputsFor(ch, reg, spellAbility);
  const stats = new StatBook(inputs);
  const empty = prev ? prev.stats : stats;
  const ids = new Set<string>();
  const active: ActiveElement[] = [];
  const rawSlots: Pass["rawSlots"] = [];
  const warnings: string[] = [];
  const spellcasting = new Map<string, SpellcastingEntry>();
  const extendLists = new Map<string, string[]>();
  const extendCantrips = new Map<string, string[]>();
  const spellPicks: SpellPick[] = [];
  const seen = new Set<string>();
  const lvlTotal = totalLevel(ch);

  // The class level at which each element was gained (1 for roots), so a choice can be judged at its own level.
  const gained = new Map<string, { root: string; at: number }>();
  const via = new Map<string, string[][]>();
  const record = (id: string, chain: string[]) => (via.get(id) ?? via.set(id, []).get(id)!).push(chain);
  const visit = (
    el: AElement,
    ownerLevel: number,
    from: string,
    root: string,
    classOwner?: AElement,
    at = 1,
    chain: string[] = [],
  ): void => {
    record(el.id, chain);
    if (seen.has(el.id)) return;
    seen.add(el.id);
    ids.add(el.id);
    gained.set(el.id, { root, at });
    active.push({ el, ownerLevel, from, root });

    const sc: SpellcastingInfo | undefined = el.spellcasting;
    if (sc && sc.name) {
      const key = sc.everyClass ? EVERY_CLASS : lc(sc.name);
      if (sc.extend) {
        extendLists.set(key, [...(extendLists.get(key) ?? []), ...sc.extendLists]);
        // A whole class's list reaches the cantrip choices only when the feature says cantrips: the 2024 Magical
        // Secrets widens prepared spells alone (PHB 2024, Bard 10), Divine Soul names "a sorcerer cantrip" (XGE). A
        // list of named spells (a Ravnica guild's) is taken as written, its cantrips included.
        // A whole class's list by its name ("Cleric"); anything else (spell ids, a subclass's list tag) is named spells.
        const says = /cantrip/i.test(el.description);
        const wholeClass = (x: string) => reg.ofType("Class").some((c) => c.name.toLowerCase() === x.toLowerCase());
        extendCantrips.set(key, [...(extendCantrips.get(key) ?? []), ...sc.extendLists.filter((x) => says || !wholeClass(x))]);
      } else {
        spellcasting.set(key, {
          name: sc.name,
          ability: lc(sc.ability ?? ""),
          prepare: !!sc.prepare,
          lists: sc.list.length ? sc.list : [sc.name],
          owner: classOwner?.id ?? el.id,
          giver: el.id,
          level: ownerLevel,
          // A feat taken at a class's level is still a feat: it does not make the class a caster (a Fighter with Ritual
          // Caster counted a third of its levels on the multiclass table).
          fromClass: !!classOwner && el.type !== "Feat" && el.type !== "Feat Feature",
        });
        spellAbility[key] = lc(sc.ability ?? "");
      }
    }

    const below = [...chain, el.id];
    // One context for all of the element's rules: it depends on the element, not on the rule.
    const ctx = makeCtx(prev, ownerLevel, ch, reg, empty, el.id);
    el.rules.forEach((rule, idx) => {
      if (rule.level !== undefined && rule.level > ownerLevel) return;
      if (!meets(rule.requirements, ctx)) return;

      if (rule.kind === "stat") {
        if (rule.equipped && !meets(rule.equipped, ctx, true)) return;
        stats.add(rule.name, { value: rule.value, bonus: rule.bonus, from: el.name, fromId: el.id, alt: rule.alt, inline: rule.inline });
      } else if (rule.kind === "grant") {
        if (!rule.id) return;
        const target = reg.get(rule.id);
        if (!target) {
          // Internal marker grants have no element of their own but still count as present.
          ids.add(rule.id);
          record(rule.id, below);
          if (!QUIET_TYPES.has(rule.type) && !rule.id.startsWith("ID_INTERNAL_"))
            warnings.push(`Missing ${rule.type} "${rule.id}" (from ${el.name})`);
          return;
        }
        // A granted spell is always known and prepared. When the grant does not name its spellcasting (Light Bearer,
        // Telekinetic, some domain and oath spell lists), the sheet places it: on the class whose list has it, or on
        // a line of its own with the ability the feature names.
        if (rule.type === "Spell") {
          spellPicks.push({
            id: rule.id,
            casting: rule.spellcasting ?? "",
            granted: true,
            prepared: true,
            from: el.id,
            ...(rule.uses ? { uses: rule.uses } : {}),
            ...(rule.castAt ? { castAt: rule.castAt } : {}),
          });
        }
        const tctx = makeCtx(prev, ownerLevel, ch, reg, empty, target.id);
        const mutual = mutualExclusions(target, reg);
        if (mutual.size) {
          const prevHas = tctx.hasId.bind(tctx);
          tctx.hasId = (id) => (mutual.has(id) ? ids.has(id) : prevHas(id));
        }
        if (!meets(target.requirements, tctx)) return;
        visit(target, ownerLevel, el.id, root, classOwner, Math.max(at, rule.level ?? 0), below);
      } else {
        const key = choiceKey(el, rule, idx);
        // Picks saved under an older build's position keys are upgraded once, before the walk
        // (src/engine/selections.ts, audit E1): here a choice reads its own key, or, without one, the picks of its other
        // form (the same choice written for a character that has something and for one that has not).
        const form = otherForm(el, rule);
        const otherKey = form && choiceKey(el, form.rule, form.idx);
        const carried =
          otherKey && ch.selections[key] === undefined
            ? picksOfOtherForm(ch, reg, rule, { rule: form.rule, key: otherKey }, (e) =>
                meets(e.requirements, makeCtx(prev, ownerLevel, ch, reg, empty, e.id)),
              )
            : undefined;
        let chosen = (ch.selections[key] ?? carried ?? []).slice(0, rule.number);
        // A pick saved before the choice's options were wrapped (a bare skill, where the option now gives the skill and
        // its expertise: the 2014 Blessings of Knowledge, 2026-11-16) is the option that gives it. Only for a choice
        // that lists its options by id.
        if (chosen.length && /^[A-Z0-9_]+(\|[A-Z0-9_]+)+$/.test(rule.supports)) {
          const offered = rule.supports.split("|");
          chosen = chosen.map((id) =>
            offered.includes(id) ? id : (offered.find((o) => reg.get(o)?.rules.some((x) => x.kind === "grant" && x.id === id)) ?? id),
          );
        }
        let defaulted = false;
        // A default the character already has from elsewhere is not given again: the choice opens instead (Battle Smith's
        // smith's tools for an Artificer who has them: choose another artisan's tool).
        const preset = rule.default ? defaultIn(reg, rule.default, choiceEdition(el, root, ch, reg)) : undefined;
        const hadElsewhere = !!preset && !!prev?.active.some((a) => a.el.id === preset && a.from !== el.id);
        if (!chosen.length && preset && reg.get(preset) && !hadElsewhere) {
          chosen = [preset];
          defaulted = true;
        }
        const isList = rule.type === "List";
        // A variant or optional choice is not taken until the player opts in (ticks it, or has picked something in
        // it, as older saves have) or it gives a default; turned down, nothing is taken and nothing is left open.
        const optedIn = chosen.length > 0 || !!ch.taken?.includes(key);
        // A table of 2014 personality traits, ideals, bonds and flaws is turned off only by the player (one switch on
        // the background turns all four off: the 2024 rules have none).
        const declined = isList
          ? !!ch.declined?.includes(key)
          : skippable(rule, el) && (!!ch.declined?.includes(key) || (!optedIn && !rule.default));
        if (declined) {
          chosen = [];
          defaulted = false;
        }
        rawSlots.push({
          key,
          owner: el,
          rule: isList || declined ? { ...rule, optional: true } : rule,
          ownerLevel,
          root,
          chosen,
          defaulted,
          declined,
          at: Math.max(at, rule.level ?? 0),
          ...(otherKey ? { otherKey } : {}),
          ...(carried ? { savedAs: otherKey } : {}),
        });
        for (const id of isList ? [] : chosen) {
          const target = reg.get(id);
          if (!target) {
            warnings.push(`A choice for "${rule.name}" points to missing content (${id})`);
            continue;
          }
          if (rule.type === "Spell") {
            spellPicks.push({
              id,
              casting: rule.spellcasting ?? "",
              // Chosen and always prepared ("You always have the chosen spells prepared"): like a granted spell.
              granted: !!rule.prepared,
              prepared: !!rule.prepared,
              hint: rule.supports,
              from: el.id,
              ...(rule.uses ? { uses: rule.uses } : {}),
              ...(rule.inSpellbook ? { inSpellbook: true } : {}),
            });
          }
          // An increase picked in two choices counts twice: 5e.tools' "+1 Strength, +1 Constitution" at 4th and 8th
          // level, or "+1 Strength" in two feats' choices, are one element each, and an element is had once, so the
          // second pick was lost. Only a pure increase (stat rules alone) repeats this way.
          if (
            seen.has(id) &&
            target.type === "Ability Score Improvement" &&
            target.rules.length &&
            target.rules.every((r) => r.kind === "stat")
          ) {
            const tctx = makeCtx(prev, ownerLevel, ch, reg, empty, target.id);
            for (const r of target.rules)
              if (r.kind === "stat" && (r.level === undefined || r.level <= ownerLevel) && meets(r.requirements, tctx))
                stats.add(r.name, { value: r.value, bonus: r.bonus, from: target.name, fromId: target.id, alt: r.alt, inline: r.inline });
          }
          visit(target, ownerLevel, el.id, root, classOwner, Math.max(at, rule.level ?? 0), below);
        }
      }
    });
  };

  // Roots: species, background, each class, options and equipped gear.
  if (ch.race) {
    const el = reg.get(ch.race);
    if (el) visit(el, lvlTotal, "", "race");
    else warnings.push(`Species ${ch.race} is not loaded`);
  }
  if (ch.background) {
    const el = reg.get(ch.background);
    if (el) visit(el, lvlTotal, "", "background");
    else warnings.push(`Background ${ch.background} is not loaded`);
  }
  ch.classes.forEach((c, i) => {
    const el = reg.get(c.classId);
    if (!el) {
      warnings.push(`Class ${c.classId} is not loaded`);
      return;
    }
    if (i > 0 && el.multiclass) {
      const mc = el.multiclass;
      const pseudo: AElement = {
        id: mc.id,
        name: `${el.name} (multiclass)`,
        type: "Multiclass",
        source: el.source,
        supports: [],
        description: "",
        compendiumHidden: true,
        setters: mc.setters,
        rules: mc.rules,
      };
      visit(pseudo, c.level, el.id, `class:${el.id}`, el);
    }
    visit(el, c.level, "", `class:${el.id}`, el);
  });
  for (const id of ch.options ?? []) {
    const el = reg.get(id);
    if (el) visit(el, lvlTotal, "", "option");
  }
  for (const id of ch.extras ?? []) {
    const el = reg.get(id);
    if (!el) {
      warnings.push(`Added content ${id} is not loaded`);
      continue;
    }
    if (el.type === "Spell") spellPicks.push({ id, casting: "", granted: false, prepared: false, hint: el.supports.join(",") });
    visit(el, lvlTotal, "", "extra");
  }
  const { spare } = wornArmor(ch, reg);
  for (const it of ch.inventory) {
    if (!it.equipped || !it.id || spare.has(it.uid)) continue;
    const el = reg.get(it.id);
    if (!el) continue;
    // Items that need attunement only count once attuned. Until then a suit or a shield is still the armor it is: "a
    // magic shield that requires attunement provides the benefits of a normal shield" (DMG 2014 p.136; 2024 alike).
    if (needsAttunement(el) && !it.attuned) {
      if (el.type === "Armor") {
        const ctx = makeCtx(prev, lvlTotal, ch, reg, empty, el.id);
        for (const r of el.rules)
          if (r.kind === "stat" && (/^ac:(?:armored:armor|shield)$/i.test(r.name) || (r.name === "speed" && r.bonus === "armor")))
            if (meets(r.requirements, ctx)) stats.add(r.name, { value: r.value, bonus: r.bonus, from: el.name, fromId: el.id });
      }
      continue;
    }
    visit(el, lvlTotal, "", "item");
  }

  for (const c of ch.customStats ?? []) {
    if (c.stat && c.value) stats.add(c.stat, { value: String(c.value), from: c.note || "Custom bonus" });
  }

  // A species', background's or feat's added spells join every list a class or subclass casts from. Not the entries of
  // other givers under a class (an invocation's own spell): those have no list to add to.
  const everyList = extendLists.get(EVERY_CLASS);
  if (everyList)
    for (const [key, e] of spellcasting) {
      if (!e.fromClass || !reg.get(e.giver ?? "")?.spellcasting?.list.length) continue;
      extendLists.set(key, [...(extendLists.get(key) ?? []), ...everyList]);
      extendCantrips.set(key, [...(extendCantrips.get(key) ?? []), ...everyList]);
    }
  for (const [key, more] of extendLists) {
    const entry = spellcasting.get(key);
    if (!entry) continue;
    const base = entry.lists;
    entry.lists = [...base, ...more];
    const forCantrips = extendCantrips.get(key) ?? [];
    if (forCantrips.length < more.length) entry.cantripLists = [...base, ...forCantrips];
  }

  const signature =
    [...ids].sort().join(",") +
    "#" +
    [...stats.names()]
      .sort()
      .map((n) => `${n}=${stats.get(n)}`)
      .join(";") +
    "#" +
    rawSlots.length;
  // A spellcasting ability the player chose ("<entry>:spellcasting:ability:wisdom", from a feature that lets them
  // choose Intelligence, Wisdom or Charisma) replaces the entry's default.
  for (const [key, entry] of spellcasting) {
    const chosen = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"].find((a) =>
      stats.has(`${key}:spellcasting:ability:${a}`),
    );
    if (chosen && entry.ability !== chosen) {
      entry.ability = chosen;
      spellAbility[key] = chosen;
      stats.clearCache();
    }
  }
  // "inherit" (5e.tools, a feat's spells such as Magic Connoisseur's): as Plutonium reads it, the ability the feature
  // itself raised (its own ability score increase, the larger if two); without one, a class's spellcasting ability,
  // or the best of Intelligence, Wisdom and Charisma.
  // The feature itself is the element that declares the spellcasting (the feat), not the entry's owner: for a feat
  // taken at a class's level the owner is the class, and every increase gained through that class was counted, so
  // Fey Touched with +1 Wisdom cast with Strength once the class had given +2 Strength (audit 2026-12, finding 38).
  const ABIL = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
  const raisedBy = (giver: string): Map<string, number> => {
    const raised = new Map<string, number>();
    for (const a of active) {
      if (a.el.id === giver || !(via.get(a.el.id) ?? []).some((chain) => chain.includes(giver))) continue;
      for (const rule of a.el.rules)
        if (rule.kind === "stat" && ABIL.includes(rule.name.toLowerCase()) && Number(rule.value) > 0)
          raised.set(rule.name.toLowerCase(), (raised.get(rule.name.toLowerCase()) ?? 0) + Number(rule.value));
    }
    for (const rule of reg.get(giver)?.rules ?? [])
      if (rule.kind === "stat" && ABIL.includes(rule.name.toLowerCase()) && Number(rule.value) > 0)
        raised.set(rule.name.toLowerCase(), (raised.get(rule.name.toLowerCase()) ?? 0) + Number(rule.value));
    return raised;
  };
  // "A number of times equal to the ability modifier of the score increased by this feat" (Spell Subterfuge).
  for (const a of active)
    for (const rule of a.el.rules) {
      const name = rule.kind === "stat" ? /\{([^{}]+:raised):modifier\}/.exec(String(rule.value))?.[1] : undefined;
      if (!name || stats.has(`${name}:modifier`)) continue;
      const own = [...raisedBy(a.el.id)].sort((x, y) => y[1] - x[1])[0]?.[0];
      if (!own) continue;
      stats.add(`${name}:modifier`, { value: `${own}:modifier`, from: a.el.name, fromId: a.el.id });
      stats.clearCache();
    }
  for (const [key, entry] of spellcasting) {
    if (entry.ability !== "inherit") continue;
    const raised = raisedBy(entry.giver ?? entry.owner);
    const own = [...raised].sort((x, y) => y[1] - x[1])[0]?.[0];
    entry.inherits = [...raised.keys()];
    const fromClass = [...spellcasting.values()].find(
      (e) => e !== entry && e.ability && e.ability !== "inherit" && reg.get(e.owner)?.type === "Class",
    )?.ability;
    const best = ["intelligence", "wisdom", "charisma"].reduce((b, a) => (stats.get(a) > stats.get(b) ? a : b), "intelligence");
    entry.ability = own ?? fromClass ?? best;
    spellAbility[key] = entry.ability;
    stats.clearCache();
  }
  // Casts without a slot counted by a statistic ("{{proficiency}}/Long Rest": as many as the proficiency bonus).
  for (const p of spellPicks)
    if (p.uses?.includes("{{"))
      p.uses = p.uses.replace(/\{\{([^}]+)\}\}/g, (_m, name: string) => String(stats.get(name.trim().toLowerCase())));
  return { ids, active, stats, spellcasting, spellPicks, rawSlots, warnings, signature, gained, via };
}

/** Replaces `$(spellcasting:list)` and `$(spellcasting:slots)` inside a supports filter. */
export function resolveSupports(filter: string, casting: string | undefined, pass: Pass, shared?: number): string {
  if (!filter.includes("$(")) return filter;
  let entry = casting ? pass.spellcasting.get(lc(casting)) : undefined;
  if (!entry && pass.spellcasting.size === 1) entry = [...pass.spellcasting.values()][0];
  // A cantrip choice ("$(spellcasting:list), 0") draws on the lists a widening reached for cantrips.
  const cantrip = /\$\(spellcasting:list\)\s*,\s*0\s*(,|$)/.test(filter);
  const lists = entry ? (cantrip && entry.cantripLists) || entry.lists : [];
  const listExpr = lists.length ? `(${lists.join("||")})` : "(no-list)";
  let maxSlot = 0;
  if (entry) {
    const name = lc(entry.name);
    for (let n = 1; n <= 9; n++) if (pass.stats.get(`${name}:spellcasting:slots:${n}`) > 0) maxSlot = n;
    // Pact magic casters state the slot level directly.
    const pact = pass.stats.get(`${name}:spellcasting:slot`);
    if (pact > maxSlot) maxSlot = pact;
    // Multiclassed, a class still learns and prepares spells by its own level, not by the combined slot table
    // (PHB, Multiclassing: "as if you were a single-classed member of that class"). So the shared table is not used here.
    void shared;
  }
  const slotExpr = maxSlot > 0 ? `(${Array.from({ length: maxSlot }, (_, i) => i + 1).join("||")})` : "(none)";
  // "$(stat:name)": a statistic's value in a filter, whole (Wild Shape's CR limit, raised by Circle of the Moon).
  return filter
    .replace(/\$\(spellcasting:list\)/g, listExpr)
    .replace(/\$\(spellcasting:slots\)/g, slotExpr)
    .replace(/\$\(stat:([^)]+)\)/g, (_m, name: string) => String(Math.floor(pass.stats.get(name.trim()))));
}

const HALF_CASTERS = new Set(["paladin", "ranger", "artificer"]);
const FULL_CASTERS = new Set(["bard", "cleric", "druid", "sorcerer", "wizard"]);

/**
 * The combined caster level for multiclass spell slots. Content may state it; when it does not, it is worked out from
 * the rules: full casters count their level, half casters half (rounded up in the 2024 rules, down in 2014, always up
 * for the artificer), third casters such as the Eldritch Knight a third. Other casters count the full caster level whose
 * slots match their own. Zero when the character has fewer than two classes that use the shared table.
 */
export function multiclassCasterLevel(pass: Pass, reg?: ARegistry): number {
  // The content states a multiclass caster level, but rounds the artificer's share down (it rounds up), so the
  // level is worked out here whenever every class is known; the stated one only stands in for unknown casters.
  const stated = pass.stats.get("multiclass:spellcasting:level");
  // Only classes' spellcasting shares the table (PHB, Multiclassing): a species' or feat's spells (the playtest
  // Eladrin's) do not make a single-class caster a multiclass one.
  const own = [...pass.spellcasting.values()].filter(
    (e) => e.fromClass !== false && !(pass.stats.get(`${lc(e.name)}:spellcasting:slots:count`) > 0),
  );
  const nameOf = (e: (typeof own)[number]) => lc(reg?.get(e.owner)?.name ?? e.owner.match(/CLASS_([A-Z]+)$/i)?.[1] ?? e.name);
  // Full and half casters count by their class. Any other only with slots of its own: a Monk's or Fighter's subclass with a
  // few spells adds nothing (Arcana Unleashed's Arcane Archer), an Eldritch Knight does.
  const hasSlots = (e: (typeof own)[number]) =>
    Array.from({ length: 9 }, (_, i) => pass.stats.get(`${lc(e.name)}:spellcasting:slots:${i + 1}`)).some((n) => n > 0);
  // A half caster with no share yet does not count: a 2014 Ranger or Paladin has no Spellcasting at 1st level (half of 1,
  // rounded down, is 0), so an Eldritch Knight 19 with a level of Ranger kept the Fighter's own table (4/3/3/1), not 4/3/3.
  const halfShare = (e: (typeof own)[number]) => {
    const cls = reg?.get(e.owner);
    const modern = isModern({ id: e.owner, source: cls?.source ?? "" });
    return nameOf(e) === "artificer" || modern ? Math.ceil(e.level / 2) : Math.floor(e.level / 2);
  };
  const byOwner = new Map(
    own
      .filter(
        (e) =>
          FULL_CASTERS.has(nameOf(e)) ||
          (HALF_CASTERS.has(nameOf(e)) && (halfShare(e) > 0 || hasSlots(e))) ||
          (!HALF_CASTERS.has(nameOf(e)) && hasSlots(e)),
      )
      .map((e) => [e.owner, e]),
  );
  if (byOwner.size < 2) return 0;
  let total = 0;
  let guessed = 0;
  let unknown = false;
  const knownNames: string[] = [];
  const knownIds = new Set<string>();
  // The known classes' casting lines by name and by class: a subclass states its class's share under its own name
  // ("Eldritch Knight" for a Fighter), which is that class's share, not another caster's.
  const knownLines: string[] = [];
  const knownRoots = new Set<string>();
  for (const e of byOwner.values()) {
    const cls = reg?.get(e.owner);
    const name = lc(cls?.name ?? e.owner.match(/CLASS_([A-Z]+)$/i)?.[1] ?? e.name);
    const modern = isModern({ id: e.owner, source: cls?.source ?? "" });
    const known = FULL_CASTERS.has(name) || HALF_CASTERS.has(name) || name === "fighter" || name === "rogue";
    if (known) {
      knownNames.push(name);
      knownIds.add(e.owner);
      knownLines.push(lc(e.name));
      knownRoots.add(`class:${e.owner}`);
      if (cls?.multiclass?.id) knownIds.add(cls.multiclass.id);
    }
    if (FULL_CASTERS.has(name)) total += e.level;
    else if (HALF_CASTERS.has(name)) total += name === "artificer" || modern ? Math.ceil(e.level / 2) : Math.floor(e.level / 2);
    else if (name === "fighter" || name === "rogue") total += Math.floor(e.level / 3);
    else {
      // A caster this does not know: count the full caster level whose slots match its own.
      const row = Array.from({ length: 9 }, (_, i) => pass.stats.get(`${lc(e.name)}:spellcasting:slots:${i + 1}`)).filter((n) => n > 0);
      const match = FULL_CASTER_SLOTS.findIndex((r, i) => i > 0 && r.length === row.length && r.every((n, j) => n === row[j]));
      guessed += match > 0 ? match : 0;
      unknown = true;
    }
  }
  if (!unknown) return total;
  // A caster the rules here do not know counts what the content states for it: the stated level's parts that no known
  // class wrote (a Monk subclass that casts states a third of its level). The known classes count by the rules either
  // way, so a share only one provider's content states is neither lost nor counted twice (a Ranger 17 with such a Monk
  // had two slots; a Monk 12 with one level of Sorcerer counted 4 for 5). With no parts to tell, the stated level
  // stands whole, or the guess from the caster's own slots.
  const parts = (pass.stats as { parts?: (n: string) => { from: string; fromId?: string; value: number }[] }).parts?.(
    "multiclass:spellcasting:level",
  );
  if (parts?.length) {
    // By the element's id first (the class or its multiclass block), by name where a feature of the class states it.
    const rootOf = new Map((pass.active ?? []).map((a) => [a.el.id, a.root]));
    const fromKnown = (p: { from: string; fromId?: string }) =>
      (!!p.fromId && (knownIds.has(p.fromId) || knownRoots.has(rootOf.get(p.fromId) ?? ""))) ||
      knownNames.some((n) => lc(p.from).includes(n)) ||
      knownLines.includes(lc(p.from)) ||
      /spellcasting|pact magic/i.test(p.from);
    const stated = parts.filter((p) => !fromKnown(p)).reduce((t, p) => t + p.value, 0);
    return total + (stated > 0 ? stated : guessed);
  }
  return stated > 0 ? stated : total + guessed;
}

/** Highest spell level a shared multiclass slot table gives, 0 when not applicable. */
export function sharedSlotLevel(pass: Pass): number {
  const mc = multiclassCasterLevel(pass);
  if (mc <= 0) return 0;
  const row = FULL_CASTER_SLOTS[Math.min(20, mc)] ?? [];
  return row.length;
}

/** Slots per spell level by combined caster level (index 1 to 20). */
export const FULL_CASTER_SLOTS: number[][] = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/**
 * A required choice still waiting for a pick the rules allow. One whose every option is ruled out (a Wizard's Scholar
 * expertise for someone proficient in none of its skills) asks for nothing: by the rules the feature then does nothing, so it is never counted as left to do or as a mistake.
 */
export function stillToChoose(s: SelectSlot, _r?: unknown): boolean {
  // Only options the rules block are ruled out; one the character already has can be a fair pick (a choice made from
  // known spells).
  return !s.rule.optional && s.chosen.length < s.rule.number && s.options.some((o) => !s.chosen.includes(o.id) && !s.blocked.has(o.id));
}

/**
 * Resolves a character: the timeline resolver (src/engine/timeline.ts) builds it level by level and judges each
 * choice at the level it was made. The old whole-character fixpoint was removed once every difference between the
 * two was an old bug (docs/ENGINE-PLAN.md, E5).
 */
export function resolve(ch: Character, reg: ARegistry): Resolved {
  return resolveTimeline(upgradeSelections(ch, reg), reg);
}

export type { AbilityId };
export { ABILITY_IDS };

/** A requirement context for the whole character, for UI checks such as multiclass prerequisites. */
export function reqCtx(r: Resolved): ReqCtx {
  return makeCtx(r, r.totalLevel, r.character, r.reg, r.stats);
}

/**
 * Whether an item works only once attuned, and where that is stated: the content's own field ("data": Aurora's and
 * homebrew's `attunement` setter, 5e.tools' `reqAttune`, which the converter writes into the rarity line) or only
 * the opening of its text ("text"). The one reader of it: the engine, the equipment screen and the printed sheet ask
 * here (audit E2; each had its own, and the screen's missed the setter).
 */
export function attunementFrom(el?: AElement): "data" | "text" | undefined {
  if (!el) return undefined;
  if (el.setters.attunement?.value === "true" || /requires attunement/i.test(el.setters.rarity?.value ?? "")) return "data";
  // 5e.tools states it as data on every item, so there its silence is a no: the Hammer of Thunderbolts gives its +1
  // to anyone, and only its "Giant's Bane (Requires Attunement)" property asks (the text alone held the +1 back).
  if (/^ID_5ET_/.test(el.id)) return undefined;
  return /requires attunement/i.test(el.description.slice(0, 400)) ? "text" : undefined;
}
export const needsAttunement = (el?: AElement): boolean => !!attunementFrom(el);

/**
 * Why something an item gives does not count for this character, where its alignment or faith is asked and does not
 * answer: without this line nobody could tell why the talisman's +2 is missing. The item's own switch is on the screen
 * beside it and is not named here.
 */
export function bearerLacks(r: Resolved, el?: AElement): string | undefined {
  const asked = (el?.rules ?? []).map((x) => x.requirements).filter(asksBearer);
  if (!asked.length) return undefined;
  const plain = reqCtx(r);
  const ctx: ReqCtx = { ...plain, hasId: (id) => id === ITEM_UNLOCKED || plain.hasId(id) };
  const req = asked.find((x) => !meets(x, ctx));
  const why = explainUnmet(req, ctx, (id) => bearerNeedName(id) ?? r.reg.get(id)?.name);
  if (!req || !why) return undefined;
  const { alignment, deity } = r.character.info;
  const unread = (kind: string, text: string) =>
    text.trim() ? `; your ${kind} "${text.trim()}" is not plain` : `; your ${kind} is not set`;
  const note =
    /ALIGNMENT_/.test(req) && !Object.keys(alignmentOf(alignment)).length
      ? unread("alignment", alignment)
      : /WORSHIPS_/.test(req) && !faithsOf(deity).length
        ? unread("deity", deity)
        : "";
  return `Some of its benefits do not count: ${why.replace(/^Needs/, "needs")}${note}.`;
}

/**
 * The items a character is attuned to: marked so, and asking it. A file can mark a plain Longsword attuned, which is no
 * attunement and takes none of the three. An item of no loaded book is taken at the file's word, and so is one with a
 * name or a bonus of its own (an import keeps a magic sword no book has as the plain one with its name).
 */
export const attunedItems = (ch: Character, reg: ARegistry): Character["inventory"] =>
  ch.inventory.filter((i) => {
    const el = i.id ? reg.get(i.id) : undefined;
    return i.attuned && (!el || needsAttunement(el) || !!i.label || !!i.magic || !!i.custom);
  });
