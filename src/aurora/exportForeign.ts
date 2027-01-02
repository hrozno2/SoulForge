/**
 * Exporters for other tools: a Foundry VTT dnd5e actor and a Roll20 character in the shape its 5e sheet reads.
 * Both are best effort and name-based. Items come across with their descriptions but without links to any compendium,
 * so the target tool shows them as plain items and features.
 */
import { logEvent } from "../logbook";
import { ABILITY_IDS, itemLabel, type AbilityId } from "./character";
import type { Resolved, SpellPick } from "./engine";
import type { AElement } from "./types";
import { countersOf, spentOf, useKeyId } from "./counters";
import { buildSheet, preparePool, type CastingLine, type FeatureLine } from "./sheet";
import { foundryLanguageKey, foundryToolKey } from "./foundryKeys";
import { buildRecord } from "./exportRecord";
import { hitDicePools, hitDiceSpent } from "./rest";

/** The count dnd5e can hold: a feature's main limit, where a rest brings it back. */
const mainUses = (f: FeatureLine | undefined) => f && countersOf(f).find((u) => u.keys.includes(f.id) && /^(?:short|long)\b/i.test(u.when));

const ABBR: Record<AbilityId, string> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};
const FSKILL: Record<string, string> = {
  acrobatics: "acr",
  "animal handling": "ani",
  arcana: "arc",
  athletics: "ath",
  deception: "dec",
  history: "his",
  insight: "ins",
  intimidation: "itm",
  investigation: "inv",
  medicine: "med",
  nature: "nat",
  perception: "prc",
  performance: "prf",
  persuasion: "per",
  religion: "rel",
  "sleight of hand": "slt",
  stealth: "ste",
  survival: "sur",
};
const R20SKILL = (n: string) => n.replace(/ /g, "_");
// Each line its own paragraph, an empty line an empty one, so the text reads back as it was written (foreign.ts,
// plainText).
const html = (t: string) => (t ? `<p>${t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\r?\n/g, "</p><p>")}</p>` : "");
const stripTags = (t: string) =>
  t
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/**
 * Ids for the exported file. They are drawn from a sequence seeded by the character itself, so the same character
 * always exports to the same file (plan principle P8; they were random, and two exports of one character never
 * compared equal). Each export starts the sequence again (`reseed`).
 */
let idState = 1;
function reseed(r: Resolved): void {
  let h = 2166136261;
  const text = JSON.stringify({ ...r.character, play: undefined, portrait: undefined });
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  idState = h >>> 0 || 1;
}
const nextRandom = () => {
  // mulberry32
  idState = (idState + 0x6d2b79f5) >>> 0;
  let t = idState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rid = (n: number) =>
  Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(nextRandom() * 62)]).join("");

/** dnd5e's spell school keys. */
const FSCHOOL: Record<string, string> = {
  abjuration: "abj",
  conjuration: "con",
  divination: "div",
  enchantment: "enc",
  evocation: "evo",
  illusion: "ill",
  necromancy: "nec",
  transmutation: "trs",
};

/**
 * Whether a line's spell is ready to cast today, for the other program's "prepared" mark: one a feature keeps
 * prepared, one of a class that does not prepare, one ticked as prepared, or one held in a choice that is the having
 * of it (a Mystic Arcanum, a known spell). A spellbook is not such a choice: its spells are what the wizard prepares
 * from, and only the ticked ones are prepared. Every spellbook spell was exported as prepared, so a wizard came back
 * from its own export with none, or with all of them, prepared.
 */
function spellReady(r: Resolved): (line: CastingLine, p: SpellPick) => boolean {
  const held = new Set(r.slots.filter((x) => x.rule.type === "Spell" && !/spellbook/i.test(x.rule.name)).flatMap((x) => x.chosen));
  return (line, p) => held.has(p.id) || p.granted || !line.prepare || !!p.prepared;
}

export interface ForeignOptions {
  /** Every spell the character can prepare, those not prepared today unticked, to prepare them in the other program. */
  allSpells?: boolean;
}

/**
 * The spells the character can prepare that are not on the sheet: the rest of a cleric's, druid's or paladin's class
 * list, one of each name. A wizard's are all in the spellbook, which every file holds whole.
 */
export function listSpells(r: Resolved, sheet = buildSheet(r)): AElement[] {
  const name = (id: string) => r.reg.get(id)?.name.toLowerCase() ?? id;
  const had = new Set(sheet.casting.flatMap((l) => [...l.cantripsKnown, ...l.spells, ...l.granted]).map((p) => name(p.id)));
  const out: AElement[] = [];
  for (const line of sheet.casting)
    if (line.prepare)
      for (const e of preparePool(r, line))
        if (!had.has(e.name.toLowerCase())) {
          had.add(e.name.toLowerCase());
          out.push(e);
        }
  return out;
}

/** The spell slots a character has and has spent: the shared row of its classes, and Pact Magic's own. */
function slotRows(sheet: ReturnType<typeof buildSheet>) {
  const ordinary = new Map<number, { total: number; used: number }>();
  let pact: { level: number; total: number; used: number } | undefined;
  for (const line of sheet.casting)
    for (const s of line.slots) {
      if (s.pact) {
        if (!pact || s.level > pact.level) pact = { level: s.level, total: s.total, used: Math.min(s.total, s.used) };
      } else if (!ordinary.has(s.level)) ordinary.set(s.level, { total: s.total, used: Math.min(s.total, s.used) });
    }
  return { ordinary, pact };
}

const lineagesOf = (r: Resolved) => r.active.filter((a) => /^(Sub Race|Race Variant)$/.test(a.el.type)).map((a) => a.el);

function details(r: Resolved) {
  const c = r.character;
  const nameOf = (id?: string) => (id ? (r.reg.get(id)?.name ?? "") : "");
  // The species' subrace or lineage (Sea Elf, Water Genasi, White Dragonborn): named with it, as "Elf (Sea Elf)".
  const lineages = r.active.filter((a) => /^(Sub Race|Race Variant)$/.test(a.el.type)).map((a) => a.el);
  // The species' ancestry or legacy, as Foundry names it: "Dragonborn (Blue)".
  const ancestry = r.slots
    .filter((x) => x.root === "race" && /ancestry|legacy|lineage|heritage/i.test(x.rule.name))
    .flatMap((x) => x.chosen)
    .map((id) => r.reg.get(id)?.name)
    .filter((n): n is string => !!n && !/ancestry|legacy/i.test(n));
  const race = nameOf(c.race) + (ancestry.length && !lineagesOf(r).length ? ` (${ancestry.join("; ")})` : "");
  // Choices the species itself asks for (Fiendish Legacy, the legacy's spellcasting ability): the importer places them by id.
  const speciesPicks = r.slots
    .filter((x) => x.root === "race")
    .flatMap((x) => x.chosen)
    .map((id) => r.reg.get(id))
    .filter((e): e is NonNullable<typeof e> => !!e && e.type === "Racial Trait" && !lineages.includes(e));
  return {
    speciesPicks,
    c,
    race: lineages.length ? `${race} (${lineages.map((l) => l.name).join("; ")})` : race,
    lineages,
    background: nameOf(c.background),
    classes: c.classes.map((x) => ({ name: nameOf(x.classId), level: x.level, id: x.classId })),
  };
}

/**
 * dnd5e's item type for an element: weapons by category (simpleM, martialR) with their base item, armour by weight, and
 * gear by use: ammunition, potions and flasks, food, and gear that is used up are consumables; clothes, lamps and kits
 * equipment; tools, kits and instruments tools; things that hold other things containers; the rest loot.
 */
export function foundryItemType(el: AElement | undefined, name: string): { type: string; system: Record<string, unknown> } {
  const n = name.toLowerCase();
  const key = n.replace(/\s*\(.*\)\s*/g, "").replace(/[^a-z]/g, "");
  if (
    el?.type === "Weapon" ||
    /^ID_INTERNAL_WEAPON_CATEGORY/.test(el?.supports.find((x) => x.startsWith("ID_INTERNAL_WEAPON_CATEGORY")) ?? "")
  ) {
    const cat = el?.supports.find((x) => x.startsWith("ID_INTERNAL_WEAPON_CATEGORY_")) ?? "";
    const value = `${/MARTIAL/.test(cat) ? "martial" : "simple"}${/RANGED/.test(cat) ? "R" : "M"}`;
    return { type: "weapon", system: { type: { value, baseItem: key } } };
  }
  if (el?.type === "Armor") {
    const w = String(el.setters.armor?.value ?? "").toLowerCase();
    const value = /shield/.test(n) || w === "shield" ? "shield" : w === "light" || w === "medium" || w === "heavy" ? w : "clothing";
    return { type: "equipment", system: { type: { value, baseItem: key.replace(/armor$/, "") } } };
  }
  if (
    el?.supports.includes("container") ||
    /^(backpack|pouch|sack|chest|barrel|basket|bag|waterskin|quiver|case|component pouch)\b/.test(n)
  )
    return { type: "container", system: {} };
  if (/\b(tools|supplies|utensils|kit|set)\b/.test(n) && !/\b(mess kit|climber)/.test(n))
    return {
      type: "tool",
      system: { type: { value: /\b(supplies|utensils|tools)\b/.test(n) && !/thieves|navigator/.test(n) ? "art" : "" } },
    };
  if (/\b(arrows?|bolts?|bullets?|needles?|ammunition)\b/.test(n)) return { type: "consumable", system: { type: { value: "ammo" } } };
  if (el?.type === "Magic Item" && /potion/i.test(String(el.setters.type?.value ?? "")))
    return { type: "consumable", system: { type: { value: "potion" } } };
  if (/\b(potion|oil|acid|alchemist's fire|holy water|antitoxin|perfume|poison)\b/.test(n))
    return { type: "consumable", system: { type: { value: "potion" } } };
  if (/\b(rations?|food|bread|cheese|meat|wine|ale)\b/.test(n)) return { type: "consumable", system: { type: { value: "food" } } };
  if (/\b(torch|rope|caltrops|candle|ball bearings|chalk|pitons?|spikes|paper|parchment|ink|string|soap)\b/.test(n))
    return { type: "consumable", system: { type: { value: "trinket" } } };
  if (/\b(clothes|robes?|costume|vestments|tinderbox|lamp|lantern|bedroll|blanket|mess kit|mirror|signet|ring|amulet)\b/.test(n))
    return { type: "equipment", system: { type: { value: "trinket" } } };
  return { type: "loot", system: { type: { value: "gear" } } };
}

export function exportFoundry(r: Resolved, opts: ForeignOptions = {}): Record<string, unknown> {
  reseed(r);
  const actor = exportFoundryActor(r, opts);
  logEvent("export", `Foundry actor for ${r.character.name || "a character"}: ${(actor.items as unknown[]).length} items`);
  return actor;
}

function exportFoundryActor(r: Resolved, opts: ForeignOptions): Record<string, unknown> {
  const sheet = buildSheet(r);
  const { c, race, lineages, speciesPicks, background, classes } = details(r);
  const items: Record<string, unknown>[] = [];
  // Each item carries the Soul Forge element it came from (flags.soulforge, as Plutonium keeps flags.plutonium), so
  // importing the actor back finds exactly that element; other tools read the name.
  const add = (type: string, name: string, system: Record<string, unknown>, sf: Record<string, unknown> = {}) => {
    const el = typeof sf.id === "string" ? r.reg.get(sf.id) : undefined;
    const source = el ? { book: el.source, rules: el.edition ?? "" } : undefined;
    items.push({
      _id: rid(16),
      name,
      type,
      img: "icons/svg/item-bag.svg",
      system: source ? { source, ...system } : system,
      effects: [],
      flags: Object.keys(sf).length ? { soulforge: sf } : {},
    });
  };
  // dnd5e ties a subclass to its class by the class's identifier (the name, lower case, dashed).
  const ident = (n: string) =>
    n
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  // Every pick made in a class's, the species' or the background's own choices (feats, improvements, fighting styles,
  // invocations; spells travel as spells), so an import makes the same picks instead of guessing.
  const picksUnder = (root: string) =>
    r.slots.filter((x) => x.root === root && x.rule.type !== "Spell" && !x.listItems).flatMap((x) => x.chosen);
  // Hit dice spent, class by class: each class's own size of die, the first class of a size first.
  const diceLeft = hitDiceSpent(c.play, hitDicePools(sheet));
  for (const k of classes) {
    const die = String(sheet.hitDice.find((h) => h.classId === k.id)?.die ?? "");
    const spent = Math.min(k.level, diceLeft[die] ?? 0);
    if (spent) diceLeft[die] -= spent;
    add(
      "class",
      k.name,
      { levels: k.level, identifier: ident(k.name), description: { value: "" }, ...(spent ? { hitDiceUsed: spent } : {}) },
      { id: k.id, choices: picksUnder(`class:${k.id}`) },
    );
  }
  // Each class's subclass: of a character with two, only the first was written.
  for (const { el, root } of r.active.filter((a) => a.el.type === "Archetype")) {
    const subClass = root.startsWith("class:") ? (r.reg.get(root.slice(6))?.name ?? "") : (classes[0]?.name ?? "");
    add("subclass", el.name, { identifier: ident(el.name), classIdentifier: ident(subClass), description: { value: "" } }, { id: el.id });
  }
  if (race)
    add(
      "race",
      race,
      { description: { value: "" } },
      { id: c.race, lineages: [...lineages, ...speciesPicks].map((l) => l.id), choices: picksUnder("race") },
    );
  if (background) add("background", background, { description: { value: "" } }, { id: c.background, choices: picksUnder("background") });
  // A feat's own choices go with it (Magic Initiate's list and ability, Resilient's ability, Skilled's skills), and
  // their choices in turn, so an import makes the same picks.
  const choicesUnder = (id: string, depth = 0): string[] =>
    depth > 3 ? [] : r.slots.filter((s) => s.owner.id === id).flatMap((s) => s.chosen.flatMap((c) => [c, ...choicesUnder(c, depth + 1)]));
  const feats = sheet.features.filter((x) => x.type === "Feat");
  // Class, subclass, species and background features too, as dnd5e's feature items (type class, race, background),
  // with their uses ("3/Long Rest": three uses, all back on a long rest).
  const KIND: Record<string, string> = {
    "Class Feature": "class",
    "Archetype Feature": "class",
    "Optional Feature": "class",
    "Racial Trait": "race",
    "Background Feature": "background",
  };
  // Every feature the character has, also those the sheet does not show (Extra Attack, Bonus Proficiencies), named as
  // Foundry names them: without "Level 5:", with straight apostrophes, an option with what it was chosen for
  // ("Fighting Style: Interception", "Runes: Fire Rune"), a sense as a species feature ("Darkvision").
  const usesOf = new Map(sheet.features.map((f) => [f.id, f]));
  const chosenFor = new Map<string, string>();
  for (const sl of r.slots)
    for (const id of sl.chosen) {
      const label = /^fighting style\b/i.test(sl.rule.name) ? "Fighting Style" : /^runes?\b/i.test(sl.rule.name) ? "Runes" : undefined;
      if (label) chosenFor.set(id, label);
    }
  const foundryName = (n: string, id: string) => {
    const base = n.replace(/^level \d+:\s*/i, "").replace(/[’‘]/g, "'");
    return chosenFor.has(id) ? `${chosenFor.get(id)}: ${base}` : base;
  };
  // The uses of a feature or feat ("3/Long Rest"), and how many are spent.
  const usesIn = (f: FeatureLine | undefined) => {
    const u = mainUses(f);
    return u
      ? {
          uses: {
            max: String(u.max),
            spent: spentOf(c.play, u),
            recovery: [{ period: /^short/i.test(u.when) ? "sr" : "lr", type: "recoverAll" }],
          },
        }
      : {};
  };
  for (const f of feats)
    add(
      "feat",
      foundryName(f.name, f.id),
      { description: { value: html(stripTags(f.text)) }, type: { value: "feat" }, ...usesIn(f) },
      f.id ? { id: f.id, choices: choicesUnder(f.id) } : {},
    );
  const listed = new Set<string>();
  for (const a of r.active) {
    const kind = KIND[a.el.type] ?? (a.el.type === "Vision" ? "race" : undefined);
    if (!kind || listed.has(a.el.id) || /\bsubclass$|^(level \d+: )?ability score improvement$/i.test(a.el.name)) continue;
    listed.add(a.el.id);
    const f = usesOf.get(a.el.id);
    const name = a.el.type === "Vision" ? a.el.name.replace(/\s*\(.*\)\s*$/, "") : foundryName(a.el.name, a.el.id);
    add(
      "feat",
      name,
      { description: { value: f ? html(stripTags(f.text)) : a.el.description }, type: { value: kind }, ...usesIn(f) },
      { id: a.el.id },
    );
  }
  // Each spell once, with how it is ready (dnd5e's preparation): always prepared from a feature, prepared today, or
  // known (cantrips and the spells of a class that does not prepare).
  const prep = new Map<string, { mode: string; prepared: boolean }>();
  const ready = spellReady(r);
  const fromOf = new Map<string, string>();
  for (const line of sheet.casting) {
    for (const p of line.cantripsKnown) prep.set(p.id, { mode: "prepared", prepared: true });
    for (const p of line.granted) prep.set(p.id, { mode: "always", prepared: true });
    // A spell held in a choice (a Mystic Arcanum, a Book of Ancient Secrets ritual, a 2024 class's chosen spells) is one
    // the character has, so it is ready; a spellbook's spells and those on a whole class list carry their prepared
    // mark. A spell two lines have is prepared when either has it ready.
    for (const p of line.spells) {
      const had = prep.get(p.id);
      if (!had) prep.set(p.id, { mode: "prepared", prepared: ready(line, p) });
      else if (had.mode === "prepared" && ready(line, p)) had.prepared = true;
    }
  }
  const onList = opts.allSpells ? listSpells(r, sheet) : [];
  for (const e of onList) prep.set(e.id, { mode: "prepared", prepared: false });
  // Where each spell was chosen, as Foundry 5's sourceItem ("feat:magic-initiate", "class:spellcasting"): the feature
  // whose choice holds it, so an import puts it back in that choice and not in another that also offers it.
  for (const p of r.spellPicks) {
    const owner = p.from ? r.reg.get(p.from) : undefined;
    if (!owner || fromOf.has(p.id)) continue;
    const kind =
      owner.type === "Feat"
        ? "feat"
        : /^(Race|Sub Race|Racial Trait)$/.test(owner.type)
          ? "race"
          : owner.type === "Background"
            ? "background"
            : "class";
    fromOf.set(
      p.id,
      `${kind}:${owner.name
        .replace(/^level \d+:\s*/i, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")}`,
    );
  }
  for (const [id, preparation] of prep) {
    const el = r.reg.get(id);
    if (el)
      add(
        "spell",
        el.name,
        {
          level: Number(el.setters.level?.value) || 0,
          school: FSCHOOL[(el.setters.school?.value ?? "").toLowerCase()] ?? "",
          preparation,
          ...(fromOf.get(id) ? { sourceItem: fromOf.get(id) } : {}),
          description: { value: el.description },
        },
        { id },
      );
  }
  // Items as dnd5e types them (Foundry's own actor for the same character, Chris 2026-10-26): weapons and armour by
  // category, gear by use; an item keeps the container it is in.
  const fid = new Map(c.inventory.map((it) => [it.uid, rid(16)]));
  for (const it of c.inventory) {
    const el = it.id ? r.reg.get(it.id) : undefined;
    const name = (itemLabel(it, el?.name) || "Item").replace(/[’‘]/g, "'");
    const kind = foundryItemType(el, name);
    const system: Record<string, unknown> = {
      quantity: it.qty,
      equipped: it.equipped,
      attunement: it.attuned ? 2 : 0,
      description: { value: el?.description ?? html(it.custom?.description ?? "") },
      ...kind.system,
    };
    if (it.container && fid.has(it.container)) system.container = fid.get(it.container);
    const before = items.length;
    // Which inventory entry it is, for what the item has no field for here (notes, grip, bonus): exportRecord.ts, own.
    add(kind.type, name, system, { ...(el ? { id: el.id } : {}), uid: it.uid });
    (items[before] as { _id: string })._id = fid.get(it.uid)!;
  }
  // Every dnd5e actor has an Unarmed Strike (a natural weapon); importing skips it again.
  add("weapon", "Unarmed Strike", { type: { value: "natural", baseItem: "" }, quantity: 1, equipped: true, description: { value: "" } });
  const abilities = Object.fromEntries(
    ABILITY_IDS.map((a) => {
      const line = sheet.abilities.find((x) => x.id === a)!;
      return [ABBR[a], { value: line.score, proficient: line.saveProficient ? 1 : 0, bonuses: { check: "", save: "" } }];
    }),
  );
  const skills = Object.fromEntries(
    sheet.skills.map((s) => [
      FSKILL[s.name.toLowerCase()] ?? s.name.slice(0, 3).toLowerCase(),
      { value: s.level === "expertise" ? 2 : s.level === "proficient" ? 1 : 0, ability: ABBR[s.ability] },
    ]),
  );
  const hp = c.play.hp ?? sheet.hp;
  // Spell slots as dnd5e keeps them: what is left of each level. The total is given as the level's override, because
  // the class items here carry no spellcasting progression for Foundry to work it out from.
  const slots = slotRows(sheet);
  const spells: Record<string, { value: number; override: number }> = {};
  for (const [level, row] of slots.ordinary) spells[`spell${level}`] = { value: row.total - row.used, override: row.total };
  if (slots.pact) spells.pact = { value: slots.pact.total - slots.pact.used, override: slots.pact.total };
  const traits = foundryTraits(sheet);
  const tools = Object.fromEntries(
    sheet.proficiencies.tools.flatMap((t) => {
      const k = foundryToolKey(t.replace(/\s*\(expertise\)$/i, "").replace(/^tool proficiency \((.+)\)$/i, "$1"));
      return k ? [[k, { value: /\(expertise\)$/i.test(t) ? 2 : 1, ability: "int" }]] : [];
    }),
  );
  return {
    name: c.name || "Character",
    type: "character",
    img: c.portrait && c.portrait.startsWith("data:") ? "icons/svg/mystery-man.svg" : "icons/svg/mystery-man.svg",
    system: {
      abilities,
      skills,
      tools,
      traits,
      attributes: {
        hp: { value: hp, max: sheet.hp, temp: c.play.tempHp },
        ac: { flat: sheet.ac.value, calc: "flat" },
        movement: { walk: sheet.speed, units: "ft" },
        senses: foundrySenses(sheet.vision),
        // The first casting line's ability, as dnd5e's three-letter key ("cha"); "" for a character who casts nothing.
        spellcasting: ABBR[(sheet.casting.find((l) => l.ability)?.ability ?? "") as AbilityId] ?? "",
        exhaustion: c.play.exhaustion ?? 0,
        inspiration: !!c.play.inspiration,
        death: { success: c.play.deathSaves?.success ?? 0, failure: c.play.deathSaves?.fail ?? 0 },
      },
      ...(Object.keys(spells).length ? { spells } : {}),
      currency: { ...c.coins },
      details: {
        alignment: c.info.alignment,
        gender: c.info.gender,
        age: c.info.age,
        height: c.info.height,
        weight: c.info.weight,
        eyes: c.info.eyes,
        hair: c.info.hair,
        skin: c.info.skin,
        faith: c.info.deity,
        trait: c.info.traits,
        ideal: c.info.ideals,
        bond: c.info.bonds,
        flaw: c.info.flaws,
        xp: { value: c.xp },
        biography: { value: html(c.info.backstory ?? ""), public: "" },
      },
    },
    items,
    effects: [],
    // Where every pick was made and what each list has prepared, for Soul Forge to read back (exportRecord.ts).
    flags: {
      soulforge: buildRecord(
        r,
        [],
        {},
        onList.map((e) => e.id),
      ),
    },
    prototypeToken: { name: c.name || "Character" },
    _stats: { systemId: "dnd5e", systemVersion: "3.2.0", coreVersion: "11.315" },
  };
}

/**
 * What the character has that the other program will not show, for the player to know when exporting. All of it is in
 * the file all the same, in Soul Forge's own record, and comes back when Soul Forge reads the file (exportRecord.ts).
 */
export function exportNotes(r: Resolved, format: "Foundry" | "Roll20"): string[] {
  const c = r.character;
  const sheet = buildSheet(r);
  const roll20 = format === "Roll20";
  const out: string[] = [];
  const say = (when: unknown, what: string) => when && out.push(what);
  const names = (list: string[]) => [...new Set(list)].join(", ");
  const past = c.classes.slice(4);
  say(
    roll20 && past.length,
    `the classes past the fourth, which its sheet has no row for: ${names(past.map((k) => `${r.reg.get(k.classId)?.name ?? k.classId} ${k.level}`))}`,
  );
  const nameOf = (id: string) => {
    const it = c.inventory.find((x) => x.uid === id);
    return it ? itemLabel(it, r.reg.get(it.id)?.name) : id;
  };
  const items = (test: (it: (typeof c.inventory)[number]) => unknown) => names(c.inventory.filter(test).map((it) => nameOf(it.uid)));
  say(
    c.inventory.some((it) => it.notes?.trim()),
    `your notes on items: ${items((it) => it.notes?.trim())}`,
  );
  say(
    c.inventory.some((it) => it.twoHanded),
    `the two-handed grip: ${items((it) => it.twoHanded)}`,
  );
  say(
    c.inventory.some((it) => it.unlocked),
    `what an item has unlocked: ${items((it) => it.unlocked)}`,
  );
  say(roll20 && c.inventory.some((it) => it.container), `what items are kept in: ${items((it) => it.container)}`);
  say(roll20 && c.inventory.some((it) => it.attuned), `attunement: ${items((it) => it.attuned)}`);
  say(
    c.inventory.some((it) => !it.id && (it.custom?.weight || it.custom?.cost)),
    `the weight and cost of your own items: ${items((it) => !it.id && (it.custom?.weight || it.custom?.cost))}`,
  );
  say(
    c.customStats.length,
    `${c.customStats.length} ${c.customStats.length === 1 ? "bonus" : "bonuses"} added by hand, as such (the numbers count them)`,
  );
  say(!roll20 && c.attacks.length, `attacks added by hand: ${names(c.attacks.map((a) => a.name))}`);
  // Roll20's attack rows hold the numbers as edited; Foundry works its attacks out from the items.
  const edited = c.inventory.filter((it) => Object.keys(c.attackEdits?.[it.uid] ?? {}).length);
  say(!roll20 && edited.length, `your changes to attacks: ${names(edited.map((it) => nameOf(it.uid)))}`);
  say(c.companions.length, `companions: ${names(c.companions.map((x) => x.name))}`);
  say(c.resources.length, `counters: ${names(c.resources.map((x) => x.name))}`);
  say(c.journal?.length, `the journal (${c.journal?.length})`);
  say(c.notes.trim(), "the notes");
  say(c.info.allies.trim(), "allies and organizations");
  say(roll20 && c.info.deity.trim(), `the deity: ${c.info.deity.trim()}`);
  say(c.playerName.trim(), "the player's name");
  say(c.portrait, "the portrait");
  say(c.play.conditions.length, `conditions: ${c.play.conditions.join(", ")}`);
  say(c.play.concentration, `concentration on ${c.play.concentration}`);
  say(c.play.wildShape, `the form taken: ${c.play.wildShape?.name}`);
  const spent = Object.entries(c.play.featureUses).filter(([, n]) => n > 0);
  // Foundry shows the uses its features carry (exportFoundryActor); a spell's casts without a slot it does not.
  const shown = new Set(sheet.features.flatMap((f) => mainUses(f)?.keys ?? []));
  // A second limit has no place beside the first in dnd5e's one count: it is named with what it is a limit of.
  const labels = new Map(
    sheet.features.flatMap((f) => countersOf(f).flatMap((u) => (f.more && u.label ? [[u.key, u.label] as const] : []))),
  );
  const unseen = spent
    .filter(([key]) => roll20 || !shown.has(key))
    .map(([key]) => {
      const name = r.reg.get(useKeyId(key))?.name ?? key;
      return labels.has(key) ? `${name} (${labels.get(key)})` : name;
    });
  say(unseen.length, `uses spent: ${names(unseen)}`);
  return out;
}

/** The senses as dnd5e keeps them: each range in feet (the longest, if two features give one), from the sheet's lines. */
function foundrySenses(vision: string[]) {
  const out: Record<string, number | string> = { darkvision: 0, blindsight: 0, tremorsense: 0, truesight: 0, units: "ft", special: "" };
  for (const v of vision) {
    const m = /^(Darkvision|Blindsight|Tremorsense|Truesight) (\d+) ft$/.exec(v);
    if (m) out[m[1].toLowerCase()] = Math.max(Number(out[m[1].toLowerCase()]) || 0, Number(m[2]));
  }
  return out;
}

/**
 * The actor's traits as the dnd5e system keeps them: size, languages, damage defenses, armor and weapon training.
 * What has no dnd5e key goes in the field's "custom" text, so a Foundry game shows everything the sheet does.
 */
function foundryTraits(sheet: ReturnType<typeof buildSheet>) {
  const SIZE: Record<string, string> = { tiny: "tiny", small: "sm", medium: "med", large: "lg", huge: "huge", gargantuan: "grg" };
  const split = (names: string[], key: (n: string) => string | undefined) => {
    const value: string[] = [];
    const custom: string[] = [];
    for (const n of names) {
      const k = key(n);
      if (k) {
        if (!value.includes(k)) value.push(k);
      } else custom.push(n);
    }
    return { value, custom: custom.join("; ") };
  };
  const ARMOR: [RegExp, string][] = [
    [/^light( armou?r)?$/i, "lgt"],
    [/^medium( armou?r)?$/i, "med"],
    [/^heavy( armou?r)?$/i, "hvy"],
    [/^shields?$/i, "shl"],
  ];
  const WEAPON: [RegExp, string][] = [
    [/^simple( weapons?)?$/i, "sim"],
    [/^martial( weapons?)?$/i, "mar"],
  ];
  // "Armor Proficiency (Light Armor)" and "Light Armor" are one training.
  const bare = (n: string) => n.trim().replace(/^(?:armou?r|weapon|tool) proficiency \((.+)\)$/i, "$1");
  const byList = (list: [RegExp, string][]) => (n: string) => list.find(([re]) => re.test(bare(n)))?.[1];
  const DAMAGE = /^(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)$/i;
  const CONDITION =
    /^(blinded|charmed|deafened|diseased|exhaustion|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)$/;
  const damage = (names: string[]) => split(names, (n) => (DAMAGE.test(n.trim()) ? n.trim().toLowerCase() : undefined));
  const size = SIZE[(sheet.size ?? "").toLowerCase()];
  return {
    ...(size ? { size } : {}),
    languages: split(sheet.proficiencies.languages, foundryLanguageKey),
    dr: damage(sheet.defenses.resistances),
    di: damage(sheet.defenses.immunities),
    dv: damage(sheet.defenses.vulnerabilities),
    ci: split(sheet.defenses.conditions, (n) => (CONDITION.test(n) ? n : undefined)),
    armorProf: split(sheet.proficiencies.armor, byList(ARMOR)),
    weaponProf: split(sheet.proficiencies.weapons, byList(WEAPON)),
  };
}

/** Where a feature comes from, in the OGL sheet's words. */
const R20SOURCE = (type: string) =>
  // An invocation, a maneuver or a metamagic option is a class's too: as a "Feat" it was read back as a feat nobody has.
  /^(Class Feature|Archetype Feature|Optional Feature|Class)/.test(type)
    ? "Class"
    : /^(Racial Trait|Sub Race|Race)/.test(type)
      ? "Racial"
      : /Feat/.test(type)
        ? "Feat"
        : /Background/.test(type)
          ? "Background"
          : "Other";

/**
 * A Roll20 character for its D&D 5e OGL sheet, in the field names and values a real saved sheet has (Chris's own files
 * in the imports cache): a skill is "(@{pb}*@{x_type})" with its type 1 or 2, a multiclass needs its flag, spell flags are
 * template snippets. Numbers an attack worked out here are written as literals, because a sheet does not recalculate a
 * row until someone edits it. The file reads in both ways of bringing a character in: VTTES (character.name, bio) and
 * betterR20 (character.attributes.name, blobBio).
 */
export function exportRoll20(r: Resolved, opts: ForeignOptions = {}): Record<string, unknown> {
  reseed(r);
  const sheet = buildSheet(r);
  const { c, race, background, classes } = details(r);
  const attribs: { name: string; current: string | number; max: string; id: string }[] = [];
  const set = (name: string, current: string | number) => attribs.push({ name, current, max: "", id: `-${rid(19)}` });
  const name = c.name || "Character";
  set("character_name", name);
  set("version", "4.21");
  set("l1mancer_status", "completed");
  const main = classes[0];
  set("class", main?.name ?? "");
  set("base_level", main?.level ?? sheet.level);
  set("level", sheet.level);
  // Each class's own subclass: a Fighter 1 / Cleric 3's domain is the Cleric's.
  const subclassOf = (id: string) => r.active.find((a) => a.el.type === "Archetype" && a.root === `class:${id}`)?.el.name ?? "";
  const mainSub = main ? subclassOf(main.id) : "";
  set("subclass", mainSub);
  set("class_display", [mainSub, main?.name].filter(Boolean).join(" "));
  const die = main ? Number(String(r.reg.get(main.id)?.setters.hd?.value ?? "").replace(/^d/, "")) : 0;
  if (die) set("hitdietype", die);
  // base_level is the main class's level; the sheet adds the others while their flags are on.
  classes.slice(1, 4).forEach((k, i) => {
    set(`multiclass${i + 1}`, k.name);
    set(`multiclass${i + 1}_lvl`, k.level);
    set(`multiclass${i + 1}_flag`, "1");
    const sub = subclassOf(k.id);
    if (sub) set(`multiclass${i + 1}_subclass`, sub);
  });
  set("race", race);
  set("background", background);
  set("pb", sheet.proficiency);
  set("speed", sheet.speed);
  set("ac", sheet.ac.value);
  for (const a of ABILITY_IDS) {
    const line = sheet.abilities.find((x) => x.id === a)!;
    set(a, line.score);
    set(`${a}_base`, line.score);
    if (line.saveProficient) set(`${a}_save_prof`, "(@{pb})");
  }
  for (const s of sheet.skills)
    if (s.level !== "none") {
      const k = R20SKILL(s.name.toLowerCase());
      set(`${k}_prof`, `(@{pb}*@{${k}_type})`);
      set(`${k}_type`, s.level === "expertise" ? 2 : 1);
    }
  set("hp", c.play.hp ?? sheet.hp);
  attribs[attribs.length - 1].max = String(sheet.hp);
  if (c.play.tempHp) set("hp_temp", c.play.tempHp);
  // The rest of the state of play, in the sheet's own fields: its boxes hold "on" when ticked; hit dice and spell
  // slots are kept as what is left, beside the total.
  if (c.play.inspiration) set("inspiration", "on");
  for (let i = 1; i <= 3; i++) {
    if ((c.play.deathSaves?.success ?? 0) >= i) set(`deathsave_succ${i}`, "on");
    if ((c.play.deathSaves?.fail ?? 0) >= i) set(`deathsave_fail${i}`, "on");
  }
  if (c.play.exhaustion) set("exhaustion_level", c.play.exhaustion);
  set("hit_dice", Math.max(0, sheet.level - Object.values(hitDiceSpent(c.play, hitDicePools(sheet))).reduce((t, n) => t + n, 0)));
  attribs[attribs.length - 1].max = String(sheet.level);
  // The sheet has one row of slots a level: Pact Magic's are in the row of their level.
  const slots = slotRows(sheet);
  for (let n = 1; n <= 9; n++) {
    const own = slots.ordinary.get(n);
    const pact = slots.pact?.level === n ? slots.pact : undefined;
    const total = (own?.total ?? 0) + (pact?.total ?? 0);
    if (!total) continue;
    set(`lvl${n}_slots_total`, total);
    set(`lvl${n}_slots_expended`, total - (own?.used ?? 0) - (pact?.used ?? 0));
  }
  for (const k of ["cp", "sp", "ep", "gp", "pp"] as const) set(k, c.coins[k]);
  set("alignment", c.info.alignment ?? "");
  for (const [k, v] of Object.entries({
    age: c.info.age,
    height: c.info.height,
    weight: c.info.weight,
    eyes: c.info.eyes,
    hair: c.info.hair,
    skin: c.info.skin,
    gender: c.info.gender,
    personality_traits: c.info.traits,
    ideals: c.info.ideals,
    bonds: c.info.bonds,
    flaws: c.info.flaws,
  }))
    set(k, v ?? "");
  set("xp", c.xp);
  const row = (section: string, fields: Record<string, string | number>) => {
    const id = `-${rid(19)}`;
    for (const [k, v] of Object.entries(fields)) set(`repeating_${section}_${id}_${k}`, v);
    return id;
  };
  const caster = sheet.casting[0];
  if (caster?.ability) set("spellcasting_ability", `@{${caster.ability.toLowerCase()}_mod}+`);
  // The inventory, in the words the sheet's own compendium drop writes: its weapons make attacks, its armor gives AC.
  // The sheet has no box for attunement: the attuned rows are named in Soul Forge's own record below.
  const attunedRows: string[] = [];
  const itemRows: Record<string, string> = {};
  for (const it of c.inventory) {
    const el = it.id ? r.reg.get(it.id) : undefined;
    const st = el?.setters;
    const mods: string[] = [];
    if (el?.type === "Weapon" && st?.damage) {
      mods.push(`Item Type: ${el.supports.includes("ranged") ? "Ranged" : "Melee"} Weapon`, `Damage: ${st.damage.value}`);
      if (st.damage.attrs?.type) mods.push(`Damage Type: ${st.damage.attrs.type[0].toUpperCase()}${st.damage.attrs.type.slice(1)}`);
      if (st.versatile) mods.push(`Alternate Damage: ${st.versatile.value}`);
      if (st.range) mods.push(`Range: ${st.range.value}`);
      if (st.attackBonus) mods.push(`Attack +${st.attackBonus.value}`, `Damage +${st.damageBonus?.value ?? st.attackBonus.value}`);
    } else if (el?.type === "Armor" && st?.armorClass) {
      mods.push(
        `Item Type: ${st.armor?.value === "Shield" ? "Shield" : `${st.armor?.value ?? "Light"} Armor`}`,
        `AC: ${String(st.armorClass.value).replace(/^\+/, "")}`,
      );
    } else mods.push(`Item Type: ${st?.category?.value ?? "Adventuring Gear"}`);
    const props =
      el?.type === "Weapon" ? el.supports.filter((x) => /^[a-z-]+$/.test(x) && !/^(simple|martial|ranged)$/.test(x)).join(", ") : "";
    const rowId = row("inventory", {
      itemname: itemLabel(it, el?.name) || "Item",
      itemcount: it.qty,
      equipped: it.equipped ? 1 : 0,
      itemweight: st?.weight?.attrs?.lb ?? "",
      itemcontent: stripTags(el?.description ?? it.custom?.description ?? ""),
      itemmodifiers: mods.join(", "),
      itemproperties: props,
      hasattack: el?.type === "Weapon" ? 1 : 0,
      useasresource: 0,
      inventorysubflag: 0,
    });
    itemRows[rowId] = it.uid;
    if (it.attuned) attunedRows.push(rowId);
  }
  // Attacks with the numbers worked out here: the sheet shows these until someone edits the row.
  for (const a of sheet.attacks) {
    const dice = /^\s*(\d*d\d+|\d+)(?:\s*([+-])\s*(\d+))?/.exec(a.damage);
    const flat = dice?.[3] ? `${dice[2]}${dice[3]}` : "";
    const range = a.elId ? r.reg.get(a.elId)?.setters.range?.value : undefined;
    row("attack", {
      atkname: a.name,
      atkflag: "{{attack=1}}",
      atkattr_base: "0",
      atkmod: a.bonus,
      atkprofflag: "0",
      atkbonus: `${a.bonus >= 0 ? "+" : ""}${a.bonus}`,
      atkrange: range ?? "",
      dmgflag: "{{damage=1}} {{dmg1flag=1}}",
      dmgbase: dice?.[1] ?? a.damage,
      dmgattr: "0",
      dmgmod: flat,
      dmgtype: a.damageType,
      atkdmgtype: `${a.damage} ${a.damageType} `,
      atk_desc: a.notes ?? "",
      "options-flag": 0,
    });
  }
  // Spells: with their facts and text. "(A)" is how the sheet's players mark what does not count as prepared.
  const seen = new Set<string>();
  const ready = spellReady(r);
  // A spell two lines have is prepared when either has it ready.
  const readyIds = new Set(sheet.casting.flatMap((line) => line.spells.filter((p) => line.prepare && ready(line, p)).map((p) => p.id)));
  const listed = opts.allSpells ? listSpells(r, sheet) : [];
  const lists = [
    ...sheet.casting.map((line) => ({
      always: new Set(line.granted.map((p) => p.id)),
      prepare: line.prepare,
      picks: [...line.cantripsKnown, ...line.spells, ...line.granted].map((p) => p.id),
    })),
    { always: new Set<string>(), prepare: true, picks: listed.map((e) => e.id) },
  ];
  for (const { always, prepare, picks } of lists) {
    for (const id of picks) {
      const el = r.reg.get(id);
      if (!el || seen.has(el.id)) continue;
      seen.add(el.id);
      const st = el.setters;
      const lvl = Number(st.level?.value) || 0;
      const flag = (k: string) => st[k]?.value === "true";
      const conc = flag("isConcentration") || /concentration/i.test(st.duration?.value ?? "");
      row(lvl === 0 ? "spell-cantrip" : `spell-${lvl}`, {
        spellname: `${el.name}${lvl && always.has(id) ? " (A)" : ""}`,
        spelllevel: lvl === 0 ? "cantrip" : lvl,
        spellschool: (st.school?.value ?? "").toLowerCase(),
        spellcastingtime: st.time?.value ?? "",
        spellrange: st.range?.value ?? "",
        spellduration: (st.duration?.value ?? "").replace(/^Concentration, /, "").replace(/^u/, "U"),
        spellcomp_v: flag("hasVerbalComponent") ? "{{v=1}}" : "0",
        spellcomp_s: flag("hasSomaticComponent") ? "{{s=1}}" : "0",
        spellcomp_m: flag("hasMaterialComponent") ? "{{m=1}}" : "0",
        spellcomp_materials: st.materialComponent?.value ?? "",
        spellconcentration: conc ? "{{concentration=1}}" : "0",
        spellritual: flag("isRitual") ? "{{ritual=1}}" : "0",
        spelldescription: stripTags(el.description ?? ""),
        spell_ability: "spell",
        spelloutput: "SPELLCARD",
        spellprepared: lvl && !always.has(id) && prepare && readyIds.has(id) ? 1 : 0,
        "details-flag": 0,
        "options-flag": 0,
      });
    }
  }
  // Everything the character has from its class, species, background and feats, not only feats.
  for (const f of sheet.features) {
    const source = R20SOURCE(f.type);
    row("traits", {
      name: f.name,
      source,
      source_type: source === "Class" ? (main?.name ?? "") : "",
      description: stripTags(f.text),
      "options-flag": 0,
      display_flag: "on",
    });
  }
  const pr = sheet.proficiencies;
  for (const [list, type] of [
    [pr.languages, "LANGUAGE"],
    [pr.armor, "ARMOR"],
    [pr.weapons, "WEAPON"],
    [pr.other, "OTHER"],
  ] as const)
    for (const n of list) row("proficiencies", { name: n, prof_type: type, "options-flag": 0 });
  for (const n of pr.tools)
    row("tool", {
      toolname: n,
      toolbonus_base: "(@{pb})",
      toolattr_base:
        "?{Attribute?|Strength,@{strength_mod}|Dexterity,@{dexterity_mod}|Constitution,@{constitution_mod}|Intelligence,@{intelligence_mod}|Wisdom,@{wisdom_mod}|Charisma,@{charisma_mod}}",
      "options-flag": 0,
    });
  // Where every pick was made, what each list has prepared and which rows are attuned, for Soul Forge to read back
  // (exportRecord.ts); the sheet ignores an attribute it does not know.
  set(
    "soulforge",
    JSON.stringify(
      buildRecord(
        r,
        attunedRows,
        itemRows,
        listed.map((e) => e.id),
      ),
    ),
  );
  const bio = html(c.info.backstory ?? "");
  return {
    schema_version: 3,
    type: "character",
    character: {
      oldId: rid(19),
      name,
      avatar: "",
      bio,
      gmnotes: "",
      defaulttoken: "",
      tags: "",
      controlledby: "",
      inplayerjournals: "",
      attributes: { name },
      blobBio: bio,
      blobGmNotes: "",
      blobDefaultToken: "",
      attribs,
      abilities: [],
    },
  };
}
