/**
 * Converts 5etools-format JSON data (the format used by 5e.tools, its mirrors, and the Plutonium Foundry
 * module) into Soul Forge elements. The data describes content in prose plus structured fields, so this
 * maps the structured parts (proficiencies, saves, speeds, spell tables, hit dice, ability bonuses, items)
 * into rules and keeps the rest as description text.
 *
 * The data itself is never bundled with Soul Forge: it is read from files or a base address the user supplies.
 */
import { ADDITIONS_SOURCE } from "./additions";
import { applyFoundry } from "./foundry";
import { tableEffects } from "../engine/effects";
import { applyItemText, type ItemDefenses, type ItemTextIds } from "./itemText";
import { ONE_FEAT } from "../engine/featVersions";
import { applyLore } from "./lore";
import {
  applyArmorBonus,
  applyNaturalArmor,
  applyOpeningCondition,
  applySpeedLimits,
  applyWeaponSteps,
  groupFightingStyles,
  applyItemConditions,
  applyCompanionBonus,
  applySpellbookChoices,
  applyTextAttacks,
  applyTextDc,
  applyTextStats,
  applyRecoveryChanges,
  applyTextUseSteps,
  note,
  noteCount,
  textTally,
  applyTextUses,
  castRestsFromText,
  separateClassUses,
  applyTextDiceSteps,
  setUnlimited,
  dropPerCreatureCounts,
  dropPoolDefaults,
  readWithout,
} from "./textMechanics";
import { isModern, RULES_2024 } from "./edition";
import type { AElement, ARule, SetterValue } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

const ABIL: Record<string, string> = {
  str: "strength",
  dex: "dexterity",
  con: "constitution",
  int: "intelligence",
  wis: "wisdom",
  cha: "charisma",
};
const SKILLS = [
  "acrobatics",
  "animal handling",
  "arcana",
  "athletics",
  "deception",
  "history",
  "insight",
  "intimidation",
  "investigation",
  "medicine",
  "nature",
  "perception",
  "performance",
  "persuasion",
  "religion",
  "sleight of hand",
  "stealth",
  "survival",
];
const SCHOOL: Record<string, string> = {
  A: "Abjuration",
  C: "Conjuration",
  D: "Divination",
  E: "Enchantment",
  V: "Evocation",
  I: "Illusion",
  N: "Necromancy",
  T: "Transmutation",
};
const DMG: Record<string, string> = {
  B: "bludgeoning",
  P: "piercing",
  S: "slashing",
  F: "fire",
  C: "cold",
  L: "lightning",
  T: "thunder",
  N: "necrotic",
  R: "radiant",
  O: "force",
  A: "acid",
  I: "poison",
  Y: "psychic",
};
const PROP: Record<string, string> = {
  F: "finesse",
  L: "light",
  H: "heavy",
  T: "thrown",
  V: "versatile",
  R: "reach",
  A: "ammunition",
  LD: "loading",
  "2H": "two-handed",
  S: "special",
  RLD: "reload",
  BF: "burst fire",
  AF: "ammunition (firearm)",
};

const slug = (s: string) =>
  s
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
export const ftId = (kind: string, name: string, source: string, extra = "") =>
  `ID_5ET_${kind}_${slug(source)}_${slug(name)}${extra ? `_${slug(extra)}` : ""}`;
const abilFull = (k: string) => ABIL[k] ?? k;
// A new word starts after a space or bracket, never after an apostrophe ("Alchemist's", not "Alchemist'S").
const cap = (s: string) => s.replace(/(^|[^\w'’])(\w)/g, (_, a, c) => a + c.toUpperCase());

// ---------------------------------------------------------------- text

/**
 * Which "|" part of an inline tag the text shows, where it is not the usual third ("{@spell name|source|shown}"). A tag
 * with none shows its first part. Set to a part the tag lacks when it never has one: reading its third part put the book's
 * code or a chapter number in the text ("the ground becomes 3" for "{@quickref difficult terrain||3}"). Every tag in the
 * data is decided in the guard in fivetools.test.ts.
 */
const TAG_SHOWN: Record<string, number> = {
  filter: 99,
  book: 99,
  adventure: 99,
  "5etools": 99,
  link: 99,
  card: 99,
  deity: 3,
  quickref: 4,
  classFeature: 5,
  subclassFeature: 7,
  subclass: 99,
  tip: 99,
  color: 99,
};

function tag(raw: string): string {
  // Tags can nest ("{@note ... {@link this is incorrect|url}}"): the innermost go first.
  let out = raw;
  for (let i = 0; i < 4 && out.includes("{@"); i++) {
    const next = tagOnce(out);
    if (next === out) break;
    out = next;
  }
  return out;
}

function tagOnce(raw: string): string {
  return (
    raw
      .replace(/\{@h\}/g, "<i>Hit:</i> ")
      .replace(/\{@atk ([^{}]*)\}/g, (_m, t: string) => {
        const map: Record<string, string> = {
          mw: "Melee Weapon Attack:",
          rw: "Ranged Weapon Attack:",
          "mw,rw": "Melee or Ranged Weapon Attack:",
          ms: "Melee Spell Attack:",
          rs: "Ranged Spell Attack:",
          m: "Melee Attack:",
          r: "Ranged Attack:",
        };
        return `<i>${map[t] ?? "Attack:"}</i>`;
      })
      // The 2024 stat block's own tags. Unread, a Badger's Bite was "m +2, reach 5 ft." and a breath weapon's save
      // "{@actSaveFail} 24 (7d6) Bludgeoning damage" (audit 2026-12-24).
      .replace(/\{@atkr ([^{}]*)\}/g, (_m, t: string) => {
        const map: Record<string, string> = { m: "Melee", r: "Ranged", "m,r": "Melee or Ranged" };
        return `<i>${map[t.trim()] ? `${map[t.trim()]} ` : ""}Attack Roll:</i>`;
      })
      .replace(/\{@actSave (\w+)\}/g, (_m, a: string) => {
        const full = ABIL[a.toLowerCase()] ?? a;
        return `<i>${full[0].toUpperCase()}${full.slice(1)} Saving Throw:</i>`;
      })
      .replace(
        /\{@actSaveFail(?:\s+(\d))?\}/g,
        (_m, n?: string) => `<i>${["", "First ", "Second ", "Third "][Number(n ?? 0)] ?? ""}Failure:</i>`,
      )
      .replace(/\{@actSaveFailBy ([^{}]*)\}/g, "<i>Failure by $1 or More:</i>")
      .replace(/\{@actSaveSuccessOrFail\}/g, "<i>Failure or Success:</i>")
      .replace(/\{@actSaveSuccess\}/g, "<i>Success:</i>")
      .replace(/\{@actTrigger\}/g, "<i>Trigger:</i>")
      .replace(/\{@actResponse[^{}]*\}/g, "<i>Response:</i>")
      .replace(/\{@hom\}/g, "<i>Hit or Miss:</i> ")
      .replace(/\{@recharge(?:\s+(\d))?\}/g, (_m, n?: string) => (n && n !== "6" ? `(Recharge ${n}–6)` : "(Recharge 6)"))
      .replace(/\{@dcYourSpellSave[^{}]*\}/g, "your spell save DC")
      .replace(/\{@(b|bold)\s+([^{}]*)\}/g, "<b>$2</b>")
      .replace(/\{@(i|italic)\s+([^{}]*)\}/g, "<i>$2</i>")
      .replace(/\{@dc\s+([^{}|]*)[^{}]*\}/g, "DC $1")
      .replace(/\{@hit\s+([^{}|]*)[^{}]*\}/g, (_m, n: string) => (/^[+-]/.test(n.trim()) ? n.trim() : `+${n.trim()}`))
      // A summoned creature's attack is its summoner's spell attack ("{@hitYourSpellAttack}", the Steel Defender).
      .replace(/\{@hitYourSpellAttack(?:\s+([^{}|]*))?[^{}]*\}/g, (_m, shown?: string) => shown?.trim() || "your spell attack modifier")
      // "{@damage 2d6|shown}": the roll, or what the text shows instead.
      // A summoned creature's roll grows with the spell that called it ("1d6 + 4 + summonSpellLevel").
      .replace(/\{@(?:damage|dice)\s+([^{}|]*)(?:\|([^{}|]*))?[^{}]*\}/g, (_m, roll: string, shown?: string) =>
        (shown || roll).replace(/summonSpellLevel/g, "the spell's level").replace(/summonClassLevel/g, "your class level"),
      )
      // "{@scaledamage 8d6|3-9|1d6}": the first part is the spell's whole damage, the last what each slot level adds.
      .replace(/\{@(?:scaledamage|scaledice)\s+([^{}|]*)\|[^{}|]*\|([^{}|]*)[^{}]*\}/g, "$2")
      .replace(/\{@chance\s+([^{}|]*)(?:\|([^{}|]*))?[^{}]*\}/g, (_m, n: string, shown?: string) => shown || `${n} percent`)
      .replace(/\{@(\w+)\s+([^{}]*)\}/g, (_m, t: string, rest: string) => {
        const parts = rest.split("|");
        const shown = parts[TAG_SHOWN[t] ?? 2] || parts[0];
        return shown.replace(/\s*\[[^\]]*\]/g, "");
      })
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function inlineHtml(s: string): string {
  // Escape first, then let the tag converter add its small set of safe tags.
  return tag(esc(s).replace(/\{@/g, "{@")).replace(/&lt;(\/?(?:i|b))&gt;/g, "<$1>");
}

export function entriesHtml(entries: J, depth = 0): string {
  if (entries === undefined || entries === null) return "";
  if (typeof entries === "string") return `<p>${inlineHtml(entries)}</p>`;
  if (typeof entries === "number") return `<p>${entries}</p>`;
  if (Array.isArray(entries)) return entries.map((e) => entriesHtml(e, depth)).join("");
  const e = entries as J;
  switch (e.type) {
    case "entries":
    case "section":
    case "inset":
    case "insetReadaloud":
    case "quote": {
      const head = e.name ? `<h5>${inlineHtml(e.name)}</h5>` : "";
      const body = entriesHtml(e.entries, depth + 1);
      return e.type === "inset" || e.type === "insetReadaloud" ? `<div class="sidebar">${head}${body}</div>` : head + body;
    }
    case "list":
      return `<ul>${(e.items ?? []).map((i: J) => (typeof i === "string" ? `<li>${inlineHtml(i)}</li>` : i.type === "item" ? `<li><b>${inlineHtml(i.name ?? "")}.</b> ${entriesHtml(i.entry ?? i.entries)}</li>` : `<li>${entriesHtml(i)}</li>`)).join("")}</ul>`;
    case "item":
    case "itemSub":
      return `<p><b>${inlineHtml(e.name ?? "")}.</b> ${inlineHtml(typeof e.entry === "string" ? e.entry : "")}</p>${e.entries ? entriesHtml(e.entries) : ""}`;
    case "table": {
      const cols = (e.colLabels ?? []).map((c: string) => `<th>${inlineHtml(c)}</th>`).join("");
      const rows = (e.rows ?? [])
        .map(
          (r: J[]) =>
            `<tr>${r.map((c) => `<td>${typeof c === "object" && c ? entriesHtml(c.entry ?? c.entries ?? c.roll?.exact ?? "") : inlineHtml(String(c))}</td>`).join("")}</tr>`,
        )
        .join("");
      return `<table>${e.caption ? `<caption>${inlineHtml(e.caption)}</caption>` : ""}<thead><tr>${cols}</tr></thead><tbody>${rows}</tbody></table>`;
    }
    case "abilityDc":
      return `<p><b>${inlineHtml(e.name ?? "Spell")} save DC</b> = 8 + your proficiency bonus + your ${(e.attributes ?? []).map(abilFull).join("/")} modifier</p>`;
    case "abilityAttackMod":
      return `<p><b>${inlineHtml(e.name ?? "Spell")} attack modifier</b> = your proficiency bonus + your ${(e.attributes ?? []).map(abilFull).join("/")} modifier</p>`;
    default:
      return e.entries ? entriesHtml(e.entries, depth + 1) : e.entry ? entriesHtml(e.entry) : "";
  }
}

// ---------------------------------------------------------------- shared synthetic elements

/** 5e.tools markup left in a name ("{@item Hand Crossbow|phb}") becomes its plain text. */
/** A plain-text field without its links, by the words a link shows: "{@creature mind flayer||mind flayers}" is mind flayers. */
const plainWords = (s: string) =>
  s.replace(/\{@(\w+)\s+([^|}]*)(?:\|[^|}]*)?(?:\|([^|}]*))?[^}]*\}/g, (_, t, name, shown) => (t !== "filter" && shown ? shown : name));
const plainName = (s: string) => s.replace(/\{@\w+\s+([^|}]*)[^}]*\}?/g, "$1");

const base = (id: string, name: string, type: string, source: string, extra: Partial<AElement> = {}): AElement => ({
  id,
  name: plainName(name),
  type,
  source,
  supports: [],
  description: "",
  compendiumHidden: false,
  setters: {},
  rules: [],
  origin: "5etools",
  ...extra,
  // A caller's "setters: undefined" must not leave an element without them (lookups read them).
  ...(extra.setters ? {} : { setters: {} }),
});

const set = (value: string, attrs: Record<string, string> = {}): SetterValue => ({ value, attrs });

/** Skills, languages, armor and weapon categories, and ability increases that the converted content refers to. */
/** Granted by a species or subrace that raises ability scores, so a background does not raise them a second time. */
export const MARK_SPECIES_ASI = "ID_5ET_MARK_SPECIES_ASI";

/** The ids of an element and its repeat copies: ID, ID_2, ID_3... (as Aurora names them). */
const repeatIds = (id: string, n: number) => Array.from({ length: n }, (_, i) => (i === 0 ? id : `${id}_${i + 1}`));

export function syntheticElements(): AElement[] {
  const out: AElement[] = [];
  out.push(
    base(MARK_SPECIES_ASI, "Species ability score increase", "Information", "5etools", {
      compendiumHidden: true,
      description: "Marks that the species already raises ability scores.",
    }),
  );
  // The damage defenses as elements: the content grants them as markers (the sheet reads the ids), and a choice of
  // one ("resistance to acid, cold or fire") needs them as options.
  for (const [kind, word] of [
    ["RESISTANCE", "resistance"],
    ["IMMUNITY", "immunity"],
    ["VULNERABILITY", "vulnerability"],
  ]) {
    for (const t of [
      "acid",
      "bludgeoning",
      "cold",
      "fire",
      "force",
      "lightning",
      "necrotic",
      "piercing",
      "poison",
      "psychic",
      "radiant",
      "slashing",
      "thunder",
    ]) {
      out.push(
        base(`ID_INTERNAL_CONDITION_DAMAGE_${kind}_${t.toUpperCase()}`, `${cap(t)} ${word}`, "Condition", "5etools", {
          compendiumHidden: true,
          description: `<p>${cap(t)} damage ${word}.</p>`,
        }),
      );
    }
  }
  // The 2014 Ability Score Improvement, as an option of the class's feat-or-improvement choice: +2 to one score or +1
  // to two. Taken again at each level that offers it.
  // The custom-lineage rule some species use instead of fixed increases (Van Richten's, Monsters of the Multiverse:
  // 5e.tools "lineage"): +2 to one score and +1 to another, or +1 to three different scores.
  out.push(
    base("ID_5ET_ASI_PATTERN_2_1", "+2 to one score and +1 to another", "Ability Score Improvement", "5etools", {
      compendiumHidden: true,
      supports: ["5et asi pattern"],
      rules: [
        { kind: "select", type: "Ability Score Improvement", name: "+2 to one score", supports: "5et asi one,amt2", number: 1 },
        { kind: "select", type: "Ability Score Improvement", name: "+1 to another score", supports: "5et asi one,amt1", number: 1 },
      ],
    }),
  );
  out.push(
    base("ID_5ET_ASI_PATTERN_1_1_1", "+1 to three different scores", "Ability Score Improvement", "5etools", {
      compendiumHidden: true,
      supports: ["5et asi pattern"],
      rules: [{ kind: "select", type: "Ability Score Improvement", name: "+1 to three scores", supports: "5et asi one,amt1", number: 3 }],
    }),
  );
  // One copy per time it can be taken (a class gives at most seven): each has its own choice of scores. An element
  // is counted once however often it is picked, so a repeat needs its own copy, as Aurora's content does it.
  for (const id of repeatIds("ID_5ET_ASI_CHOICE", 8)) {
    out.push(
      base(id, "Ability Score Improvement", "Feat", "5etools", {
        compendiumHidden: true,
        supports: ["5et asi choice"],
        description: "<p>Increase one ability score by 2, or two ability scores by 1. A score cannot go above 20 this way.</p>",
        rules: [{ kind: "select", type: "Ability Score Improvement", name: "Ability Score Improvement", supports: "5et asi", number: 1 }],
      }),
    );
  }
  for (const s of SKILLS) {
    out.push(
      base(`ID_5ET_SKILL_${slug(s)}`, cap(s), "Proficiency", "5etools", {
        supports: ["5et skill"],
        compendiumHidden: true,
        rules: [{ kind: "stat", name: `${s}:proficiency`, value: "proficiency", bonus: "proficiency" }],
      }),
    );
    out.push(
      base(`ID_5ET_EXPERTISE_${slug(s)}`, `${cap(s)} (expertise)`, "Proficiency", "5etools", {
        supports: ["5et expertise"],
        compendiumHidden: true,
        // Expertise is chosen among the skills a character is proficient in ("anyProficientSkill" in 5e.tools, "two of
        // your skill proficiencies" in both Player's Handbooks). Without this, expertise could be taken in any skill
        // and counted as plain proficiency there: 130 of 500 random characters had it (2026-11-11).
        requirements: `ID_5ET_SKILL_${slug(s)}`,
        rules: [{ kind: "stat", name: `${s}:proficiency`, value: "proficiency", bonus: "double" }],
      }),
    );
  }
  const cats: [string, string][] = [
    ["ARMOR_LIGHT", "Armor Proficiency (Light Armor)"],
    ["ARMOR_MEDIUM", "Armor Proficiency (Medium Armor)"],
    ["ARMOR_HEAVY", "Armor Proficiency (Heavy Armor)"],
    ["ARMOR_SHIELD", "Armor Proficiency (Shields)"],
    ["WEAPON_SIMPLE", "Weapon Proficiency (Simple Weapons)"],
    ["WEAPON_MARTIAL", "Weapon Proficiency (Martial Weapons)"],
  ];
  for (const [k, n] of cats) out.push(base(`ID_5ET_PROF_${k}`, n, "Proficiency", "5etools", { compendiumHidden: true }));
  out.push(base("ID_INTERNAL_GRANT_MULTICLASS", "Multiclass marker", "Grants", "5etools", { compendiumHidden: true }));
  // Heavy armor's Strength does not slow the character (the Dwarf), as a marker the armor's speed rule asks about.
  out.push(
    base("ID_INTERNAL_GRANT_ARMOR_IGNORE_STRENGTH_REQUIREMENT", "Heavy armor does not reduce speed", "Grants", "5etools", {
      compendiumHidden: true,
    }),
  );
  for (const a of Object.values(ABIL)) {
    out.push(
      base(`ID_5ET_SAVE_${slug(a)}`, `Saving throw proficiency (${cap(a)})`, "Proficiency", "5etools", {
        compendiumHidden: true,
        rules: [{ kind: "stat", name: `${a}:save:proficiency`, value: "proficiency", bonus: "proficiency" }],
      }),
    );
  }
  const keys = Object.keys(ABIL);
  const asi = (id: string, name: string, parts: [string, number][]) =>
    out.push(
      base(id, name, "Ability Score Improvement", "5etools", {
        supports: ["5et asi"],
        compendiumHidden: true,
        rules: parts.map(([a, n]) => ({ kind: "stat" as const, name: abilFull(a), value: String(n) })),
      }),
    );
  for (const a of keys) asi(`ID_5ET_ASI_2_${a}`, `+2 ${cap(abilFull(a))}`, [[a, 2]]);
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++)
      asi(`ID_5ET_ASI_1_${keys[i]}_${keys[j]}`, `+1 ${cap(abilFull(keys[i]))}, +1 ${cap(abilFull(keys[j]))}`, [
        [keys[i], 1],
        [keys[j], 1],
      ]);
  // single-ability steps used by species and backgrounds
  for (const a of keys)
    for (const n of [1, 2])
      out.push(
        base(`ID_5ET_ASIONE_${n}_${a}`, `+${n} ${cap(abilFull(a))}`, "Ability Score Improvement", "5etools", {
          supports: ["5et asi one", `amt${n}`, a.toUpperCase()],
          compendiumHidden: true,
          rules: [{ kind: "stat", name: abilFull(a), value: String(n) }],
        }),
      );
  return out;
}

const skillIdOf = (s: string) => `ID_5ET_SKILL_${slug(s)}`;

/** `{ acrobatics: true, "athletics": true }` or a `choose` object, to rules. */
function skillRules(list: J[] | undefined, label: string): ARule[] {
  const rules: ARule[] = [];
  for (const entry of list ?? []) {
    for (const [k, v] of Object.entries(entry)) {
      if (k === "choose") {
        const from: string[] = (v as J).from ?? SKILLS;
        rules.push({
          kind: "select",
          type: "Proficiency",
          name: `${label} skill`,
          supports: from.map(skillIdOf).join("|"),
          number: (v as J).count ?? 1,
        });
      } else if (k === "any")
        rules.push({ kind: "select", type: "Proficiency", name: `${label} skill`, supports: "5et skill", number: Number(v) || 1 });
      else if (v === true && SKILLS.includes(k)) rules.push({ kind: "grant", type: "Proficiency", id: skillIdOf(k) });
    }
  }
  return rules;
}

function langRules(list: J[] | undefined, label: string): { rules: ARule[]; languages: string[] } {
  const rules: ARule[] = [];
  const languages: string[] = [];
  for (const entry of list ?? []) {
    for (const [k, v] of Object.entries(entry)) {
      // "Any standard language": the Standard Languages table, or with the DM's leave any other (2014 PHB, chapter 4;
      // Plutonium offers every language here for the same reason). The auto-fill takes a standard one.
      if (k === "anyStandard")
        rules.push({ kind: "select", type: "Language", name: `${label} language`, supports: "5et language", number: Number(v) || 1 });
      else if (k === "any" || k === "other")
        rules.push({ kind: "select", type: "Language", name: `${label} language`, supports: "5et language", number: Number(v) || 1 });
      // "choose": {"from": ["elvish", "other"], "count": 1} (Simic Hybrid, the Ravnica backgrounds): one of these, and
      // "other" (or "any") opens it to any language, as Plutonium offers it.
      else if (k === "choose" && v && typeof v === "object") {
        const from = (((v as J).from as string[]) ?? []).map((x) => String(x).toLowerCase());
        const open = from.some((x) => x === "other" || x === "any" || x === "anystandard");
        rules.push({
          kind: "select",
          type: "Language",
          name: `${label} language`,
          supports: open || !from.length ? "5et language" : from.map((x) => `ID_5ET_LANGUAGE_${slug(x)}`).join("|"),
          number: Number((v as J).count) || 1,
        });
      } else if (v === true) {
        languages.push(k);
        rules.push({ kind: "grant", type: "Language", id: `ID_5ET_LANGUAGE_${slug(k)}` });
      }
    }
  }
  return { rules, languages };
}

/** The standard tools by kind, for "any artisan's tool" style choices. */
/** The standard tools of each kind, by name (also the options for gear that names only a kind). */
export const TOOL_KINDS: Record<string, string[]> = {
  artisan: [
    "alchemist's supplies",
    "brewer's supplies",
    "calligrapher's supplies",
    "carpenter's tools",
    "cartographer's tools",
    "cobbler's tools",
    "cook's utensils",
    "glassblower's tools",
    "jeweler's tools",
    "leatherworker's tools",
    "mason's tools",
    "painter's supplies",
    "potter's tools",
    "smith's tools",
    "tinker's tools",
    "weaver's tools",
    "woodcarver's tools",
  ],
  gaming: ["dice set", "dragonchess set", "playing card set", "three-dragon ante set"],
  instrument: ["bagpipes", "drum", "dulcimer", "flute", "horn", "lute", "lyre", "pan flute", "shawm", "viol"],
  other: [
    "disguise kit",
    "forgery kit",
    "herbalism kit",
    "navigator's tools",
    "poisoner's kit",
    "thieves' tools",
    "vehicles (land)",
    "vehicles (water)",
  ],
};
/**
 * Instruments the data has beyond the Player's Handbook's list (the Sword Coast's birdpipes, glaur, longhorn, thelarr,
 * zulkoon...): an instrument by its item type, so "any musical instrument" offers them and a character trained with one
 * keeps it (they had no training element, and a choice of one stayed open: found 2026-11-13 moving characters).
 */
const EXTRA_INSTRUMENTS = new Set<string>();
const GENERIC_TOOL: Record<string, string> = { "artisan's tools": "artisan", "gaming set": "gaming", "musical instrument": "instrument" };

/** The tool proficiency element for a name, made once (its name maps to the tool:x concept). */
function toolId(name: string, out: AElement[]): string {
  const n = plainName(name).toLowerCase();
  const kind = Object.entries(TOOL_KINDS).find(([, l]) => l.includes(n))?.[0] ?? (EXTRA_INSTRUMENTS.has(n) ? "instrument" : "other");
  const id = `ID_5ET_TOOL_${slug(n)}`;
  if (!out.some((o) => o.id === id))
    out.push(
      base(id, `Tool Proficiency (${cap(n)})`, "Proficiency", "5etools", {
        compendiumHidden: true,
        supports: ["5et tool", `5et tool ${kind}`],
      }),
    );
  return id;
}

/** A tool the data names in a list of its own ("thieves' tools", "smith's tools|phb"), not a kind of tool. */
const isTool = (name: string) =>
  Object.values(TOOL_KINDS).some((l) => l.includes(plainName(name).toLowerCase())) || EXTRA_INSTRUMENTS.has(plainName(name).toLowerCase());

/**
 * Expertise with a tool (the 2014 Rogue's "one of your skill proficiencies and your proficiency with thieves' tools"),
 * made once. Its name maps to the tool-expertise:x concept, which marks the tool on the sheet and in the exports.
 */
function toolExpertiseId(name: string, out: AElement[]): string {
  const n = plainName(name).toLowerCase();
  const tool = toolId(n, out);
  const id = tool.replace(/^ID_5ET_TOOL_/, "ID_5ET_EXPERTISE_TOOL_");
  if (!out.some((o) => o.id === id))
    out.push(
      base(id, `Tool Expertise (${cap(n)})`, "Proficiency", "5etools", {
        compendiumHidden: true,
        // As a skill's: the proficiency is doubled, so it has to be there.
        requirements: tool,
        // The sheet finds expertise by a statistic of this form for the tools named so (statDictionary.ts).
        rules: /(?:tools?|supplies|utensils|kit)$/.test(n)
          ? [{ kind: "stat", name: `${n}:proficiency`, value: "proficiency", bonus: "double" }]
          : [],
      }),
    );
  return id;
}

/**
 * The weapon a proficiency names: "longsword", "longsword|phb", or 5e.tools' link form "{@item longsword|phb|
 * longswords}" as the 2014 classes list theirs. The link's own words were kept ("{@item longsword"), so the training
 * got an id no weapon asks for, and a 2014 Rogue, Bard, Monk, Druid, Sorcerer or Wizard was "not proficient" with
 * every weapon its class names.
 */
export function weaponName(text: string): string {
  const link = /\{@\w+\s+([^|}]+)/.exec(text);
  return (link ? link[1] : text.split("|")[0]).toLowerCase().trim();
}

/**
 * The kind of weapon an item is, which training and mastery go by: a Flame Tongue Longsword is a longsword, a Sun Blade
 * too, and a staff carried as a focus (or a magic staff) is a quarterstaff (PHB 2024 p.224: "Staff (also a
 * Quarterstaff)"). By the item's own name a Rogue was untrained with a Flame Tongue Rapier, and a mastered Longsword's
 * property never showed on a +1 one (audit 2026-12-25).
 */
function weaponKind(m: J, b?: J): string {
  if (m.staff || b?.staff || /^(?:wooden )?staff$/i.test(String(b?.name ?? m.name))) return "Quarterstaff";
  return String(b?.name ?? m.name).replace(/^[+-]\d+ /, "");
}
/**
 * A weapon mastery option's kind, for a class that masters only some weapons (PHB 2024, Barbarian: "Simple or Martial
 * Melee weapons"): "mastery simple" or "mastery martial", "mastery melee" or "mastery ranged". A staff carried as a
 * spellcasting focus is a quarterstaff, a melee weapon.
 */
function masteryKinds(i: J): string[] {
  const ranged = String(i.type ?? "").split("|")[0] === "R";
  return [`mastery ${i.weaponCategory === "martial" ? "martial" : "simple"}`, `mastery ${ranged ? "ranged" : "melee"}`];
}
/**
 * A mastery's training by the weapon's name is asked for only where something gives it: no class, species or feat trains
 * a Musket or a Staff by name, and an id nothing has is a dead end in the requirement. The last one stands even so.
 */
function trimMasteryTraining(out: AElement[]): void {
  const given = new Set(out.flatMap((e) => [e.id, ...e.rules.flatMap((r) => (r.kind === "grant" && r.id ? [r.id] : []))]));
  for (const e of out) {
    if (!e.id.startsWith("ID_5ET_MASTERY_") || !e.requirements) continue;
    const ways = e.requirements.slice(1, -1).split("||");
    const real = ways.filter((id) => given.has(id));
    if (real.length && real.length < ways.length) e.requirements = real.length > 1 ? `(${real.join("||")})` : real[0];
  }
}
/**
 * What a weapon mastery option asks: training with the weapon (PHB 2024, the Rogue's, Paladin's and Ranger's Weapon
 * Mastery: "weapons of your choice with which you have proficiency"; the Weapon Master feat: "provided you have
 * proficiency with it"; a Barbarian and a Fighter are trained with every Simple and Martial weapon, so theirs asks
 * nothing more). Trained by the weapon's kind or by its name, as the weapon itself reads it (a 2024 Rogue's Martial
 * weapons are those with Finesse or Light, each by name). A modern or futuristic firearm of the Dungeon Master's
 * Guide is no kind a class trains: the book leaves that to the table, so only training with firearms or with the
 * weapon by name masters it (an Antimatter Rifle was every random Fighter's first mastery).
 */
function masteryTraining(i: J): string {
  const cat = i.weaponCategory === "martial" ? "MARTIAL" : "SIMPLE";
  const byName = ftId("PROF_WEAPON", weaponKind(i), "ALL");
  const table = /^(modern|futuristic)$/i.test(String(i.age ?? ""));
  return `(${[...(table ? [] : [`ID_5ET_PROF_WEAPON_${cat}`]), byName, ...(i.firearm ? ["ID_5ET_PROF_WEAPON_FIREARMS"] : [])].join("||")})`;
}

function weaponId(k: string, out: AElement[]): string | undefined {
  const w = weaponName(k);
  if (!w) return undefined;
  if (w === "simple") return "ID_5ET_PROF_WEAPON_SIMPLE";
  if (w === "martial") return "ID_5ET_PROF_WEAPON_MARTIAL";
  const wid = ftId("PROF_WEAPON", w, "ALL");
  if (!out.some((o) => o.id === wid))
    out.push(base(wid, `Weapon Proficiency (${cap(w)})`, "Proficiency", "5etools", { compendiumHidden: true }));
  return wid;
}

/**
 * Training with each weapon of the Player's Handbook as an option of a choice, tagged by what the weapon is, so a
 * choice offers the weapons its text allows: "5et weapon" with "5et weapon simple" or "martial", "melee" or "ranged",
 * "onehanded", and a Kensei's own ("5et kensei melee", "5et kensei ranged": XGE p.34, "any simple or martial weapon
 * that lacks the heavy and special properties. The longbow is also a valid choice"). Before, only weapons some species
 * or class happened to name were options (17 of them, Greatsword, Net and "Improvised" among them): a Kensei could not
 * choose a whip, a scimitar or a sling, a Hobgoblin's two martial weapons were chosen from the same chance list, and
 * the Bladesinger's one-handed melee weapon could be a greatsword. The 2014 books' weapons: every such choice is a
 * 2014 one (the 2024 rules choose weapon masteries instead). Those of the later books too (the Yklwa, the Double-Bladed
 * Scimitar), as each is called a simple or a martial weapon there; not the firearms, whose training the Dungeon Master's
 * Guide leaves to the table (p.267). Theirs that a feature gives by name says its category apart ("trained martial"),
 * since "proficiency with a martial weapon" asks any of them.
 */
function weaponTrainingOptions(ctx: Ctx, out: AElement[]): void {
  const byId = new Map(out.map((e) => [e.id, e]));
  const unoffered = new Map<string, string>();
  for (const b of ctx.baseItems.values()) {
    const kind = String(b.type ?? "").split("|")[0];
    if (!b.weaponCategory || (kind !== "M" && kind !== "R")) continue;
    const id = ftId("PROF_WEAPON", String(b.name).toLowerCase(), "ALL");
    if (b.firearm || isModern({ id: "", source: String(b.source) })) {
      unoffered.set(id, `5et trained ${b.weaponCategory}`);
      continue;
    }
    const props = ((b.property ?? []) as unknown[]).map((x) => String(typeof x === "string" ? x : ((x as J).uid ?? "")).split("|")[0]);
    const reach = kind === "R" ? "ranged" : "melee";
    const tags = ["5et weapon", `5et weapon ${b.weaponCategory}`, `5et weapon ${reach}`];
    if (!props.includes("2H")) tags.push("5et weapon onehanded");
    if ((!props.includes("H") && !props.includes("S")) || /^longbow$/i.test(String(b.name))) tags.push("5et kensei", `5et kensei ${reach}`);
    let el = byId.get(id);
    if (!el) {
      el = base(id, `Weapon Proficiency (${cap(String(b.name).toLowerCase())})`, "Proficiency", "5etools", { compendiumHidden: true });
      out.push(el);
      byId.set(id, el);
    }
    el.supports = [...new Set([...el.supports, ...tags])];
  }
  for (const [id, tag] of unoffered) {
    const el = byId.get(id);
    if (el && !el.supports.includes("5et weapon")) el.supports = [...el.supports, tag];
  }
}
/** A weapon choice's filter as the data writes it ("type=melee weapon|property=!two-handed"), in the tags above. */
function weaponFilterTags(filter: string): string {
  const types = (/(?:^|\|)type=([^|]*)/.exec(filter)?.[1] ?? "").split(";").map((x) => x.trim().toLowerCase());
  const tags = ["5et weapon"];
  // "martial weapon;mundane weapon" (the 2014 Weapon Master: "a simple or a martial weapon") names no one kind.
  if (types.includes("martial weapon") && !types.includes("simple weapon") && !types.includes("mundane weapon"))
    tags.push("5et weapon martial");
  if (types.includes("simple weapon") && !types.includes("martial weapon") && !types.includes("mundane weapon"))
    tags.push("5et weapon simple");
  if (types.includes("melee weapon")) tags.push("5et weapon melee");
  if (types.includes("ranged weapon")) tags.push("5et weapon ranged");
  if (/(?:^|\|)property=[^|]*!two-handed/i.test(filter)) tags.push("5et weapon onehanded");
  return tags.join(",");
}

const ARMOR_IDS: Record<string, string> = {
  light: "ID_5ET_PROF_ARMOR_LIGHT",
  medium: "ID_5ET_PROF_ARMOR_MEDIUM",
  heavy: "ID_5ET_PROF_ARMOR_HEAVY",
  shield: "ID_5ET_PROF_ARMOR_SHIELD",
};

/**
 * Every proficiency-like field a 5e.tools entry can carry, read the same way for species, subraces, lineages,
 * backgrounds, feats and class proficiencies: tools, weapons, armor, saving throws, the mixed skill/tool/language
 * choices, expertise and senses. Skills, languages and ability scores have their own readers above.
 */
function profRules(e: J, label: string, out: AElement[]): ARule[] {
  const rules: ARule[] = [];
  const grant = (id: string | undefined) => {
    if (id) rules.push({ kind: "grant", type: "Proficiency", id });
  };
  const pick = (name: string, supports: string, number: number) =>
    rules.push({ kind: "select", type: "Proficiency", name, supports, number });
  for (const entry of (e.toolProficiencies as J[]) ?? [])
    for (const [k, v] of Object.entries(entry ?? {})) {
      if (k === "choose")
        pick(
          `${label} tool`,
          (((v as J).from as string[]) ?? [])
            .map((t) =>
              GENERIC_TOOL[plainName(t).toLowerCase()] ? `5et tool ${GENERIC_TOOL[plainName(t).toLowerCase()]}` : toolId(t, out),
            )
            .join("|"),
          Number((v as J).count) || 1,
        );
      else if (k === "any") pick(`${label} tool`, "5et tool", Number(v) || 1);
      else if (k === "anyArtisansTool") pick(`${label} artisan's tool`, "5et tool artisan", Number(v) || 1);
      else if (k === "anyGamingSet") pick(`${label} gaming set`, "5et tool gaming", Number(v) || 1);
      else if (k === "anyMusicalInstrument") pick(`${label} musical instrument`, "5et tool instrument", Number(v) || 1);
      else if (GENERIC_TOOL[plainName(k).toLowerCase()])
        pick(`${label} ${plainName(k).toLowerCase()}`, `5et tool ${GENERIC_TOOL[plainName(k).toLowerCase()]}`, 1);
      else if (v) grant(toolId(k, out));
    }
  for (const entry of (e.weaponProficiencies as J[]) ?? [])
    for (const [k, v] of Object.entries(entry ?? {})) {
      if (k === "choose") {
        const c = v as J;
        const from = (((c.fromFilter ? [] : c.from) as string[]) ?? []).map((w) => weaponId(w, out)).filter(Boolean) as string[];
        pick(`${label} weapon`, from.length ? from.join("|") : weaponFilterTags(String(c.fromFilter ?? "")), Number(c.count) || 1);
      } else if (k === "firearms" || k === "improvised") {
        // Proficiency with firearms (an optional rule) or with improvised weapons (Tavern Brawler).
        const wid = `ID_5ET_PROF_WEAPON_${k.toUpperCase()}`;
        if (!out.some((o) => o.id === wid))
          out.push(
            base(wid, `Weapon Proficiency (${k === "improvised" ? "Improvised Weapons" : "Firearms"})`, "Proficiency", "5etools", {
              compendiumHidden: true,
            }),
          );
        grant(wid);
      } else if (v) grant(weaponId(k, out));
    }
  for (const entry of (e.armorProficiencies as J[]) ?? [])
    for (const [k, v] of Object.entries(entry ?? {})) if (v && ARMOR_IDS[k.split("|")[0]]) grant(ARMOR_IDS[k.split("|")[0]]);
  for (const entry of (e.savingThrowProficiencies as J[]) ?? [])
    for (const [k, v] of Object.entries(entry ?? {})) {
      if (k === "choose")
        pick(
          `${label} saving throw`,
          (((v as J).from as string[]) ?? Object.keys(ABIL)).map((a) => `ID_5ET_SAVE_${slug(abilFull(a))}`).join("|"),
          Number((v as J).count) || 1,
        );
      else if (v && k in ABIL) grant(`ID_5ET_SAVE_${slug(abilFull(k))}`);
    }
  for (const entry of (e.skillToolLanguageProficiencies as J[]) ?? []) {
    for (const c of [].concat((entry as J)?.choose ?? []) as J[]) {
      const kinds = (c.from as string[]) ?? [];
      const sup = kinds
        .map((k) => (k === "anySkill" ? "5et skill" : k === "anyTool" ? "5et tool" : k === "anyLanguage" ? "5et language" : ""))
        .filter(Boolean);
      if (sup.includes("5et language"))
        rules.push({ kind: "select", type: "Language", name: `${label} language`, supports: "5et language", number: Number(c.count) || 1 });
      const other = sup.filter((x) => x !== "5et language");
      if (other.length) pick(`${label} skill or tool`, other.join("|"), Number(c.count) || 1);
    }
    for (const [k, v] of Object.entries(entry ?? {})) {
      if (k === "anyTool") pick(`${label} tool`, "5et tool", Number(v) || 1);
      else if (k === "anyLanguage")
        rules.push({ kind: "select", type: "Language", name: `${label} language`, supports: "5et language", number: Number(v) || 1 });
      else if (k === "anySkill") pick(`${label} skill`, "5et skill", Number(v) || 1);
    }
  }
  for (const entry of (e.expertise as J[]) ?? [])
    for (const [k, v] of Object.entries(entry ?? {})) {
      if (k === "anyProficientSkill") pick(`${label} expertise`, "5et expertise", Number(v) || 1);
      else if (v && SKILLS.includes(k)) grant(`ID_5ET_EXPERTISE_${slug(k)}`);
      else if (v && isTool(k)) grant(toolExpertiseId(k, out));
    }
  for (const f of ["senses", "bonusSenses"])
    for (const entry of (e[f] as J[]) ?? [])
      for (const [k, v] of Object.entries(entry ?? {})) {
        const range = typeof v === "number" ? v : Number((v as J)?.range) || 0;
        if (!range || !/^(darkvision|blindsight|truesight|tremorsense)$/.test(k)) continue;
        const vid = `ID_5ET_SENSE_${slug(k)}_${range}`;
        if (!out.some((o) => o.id === vid))
          out.push(base(vid, `${cap(k)} (${range} ft.)`, "Vision", "5etools", { compendiumHidden: true }));
        rules.push({ kind: "grant", type: "Vision", id: vid });
      }
  return rules;
}

const NUMBER_WORDS = ["", "one", "two", "three", "four"];
/** One option of a "choose one set" list, as the book words it: "Thieves' tools and one gaming set". */
function describeSet(entry: J): string {
  const parts: string[] = [];
  const n = (v: unknown) => NUMBER_WORDS[Number(v) || 1] ?? String(v);
  for (const [k, v] of Object.entries(entry ?? {})) {
    if (k === "choose") parts.push(`one of ${(((v as J).from as string[]) ?? []).map((x) => plainName(x).toLowerCase()).join(", ")}`);
    else if (k === "anyLanguage") parts.push(`${n(v)} language${Number(v) > 1 ? "s" : ""}`);
    else if (k === "any" || k === "anyStandard") parts.push(`${n(v)} of your choice`);
    else if (k === "anyArtisansTool") parts.push(`${n(v)} artisan's tool${Number(v) > 1 ? "s" : ""}`);
    else if (k === "anyGamingSet") parts.push(`${n(v)} gaming set${Number(v) > 1 ? "s" : ""}`);
    else if (k === "anyMusicalInstrument") parts.push(`${n(v)} musical instrument${Number(v) > 1 ? "s" : ""}`);
    else if (k === "anyTool") parts.push(`${n(v)} tool${Number(v) > 1 ? "s" : ""}`);
    else if (k === "anyProficientSkill") parts.push(`${n(v)} of your skill proficiencies`);
    // Any other kind of thing, in words and not as the data's key ("anySavingThrow": "one saving throw of your choice").
    else if (/^any[A-Z]/.test(k))
      parts.push(
        `${n(v)} ${k
          .slice(3)
          .replace(/([A-Z])/g, " $1")
          .trim()
          .toLowerCase()} of your choice`,
      );
    else if (v) parts.push(plainName(k.split("|")[0]));
  }
  const t = parts.join(" and ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const TRAINING_FIELDS = [
  "skillProficiencies",
  "languageProficiencies",
  "toolProficiencies",
  "weaponProficiencies",
  "armorProficiencies",
  "savingThrowProficiencies",
  "skillToolLanguageProficiencies",
  "expertise",
];

/**
 * "Languages and Tool Proficiencies: Two of your choice" (the 2014 Custom Background) is one total, which 5e.tools
 * writes as a list of sets and, beside it, a separate languageProficiencies that would ask for two more languages.
 * The sets are the rule; the separate field is dropped. A set that holds fewer than the others ("one tool" next to
 * "two languages") holds the same total, so its last count is raised to match.
 */
function combinedTotal(e: J): J {
  const sets = e.skillToolLanguageProficiencies as J[] | undefined;
  const text = JSON.stringify(e.entries ?? "");
  if (!Array.isArray(sets) || !/"name":"(Languages and Tool|Tool and Language) Proficiencies:?"/i.test(text)) return e;
  const counts = (x: J) => Object.entries(x ?? {}).filter(([k, v]) => /^any/.test(k) && typeof v === "number") as [string, number][];
  const plain = sets.every((x) => counts(x).length && counts(x).length === Object.keys(x ?? {}).length);
  const max = Math.max(...sets.map((x) => counts(x).reduce((t, [, v]) => t + v, 0)));
  const padded = !plain
    ? sets
    : sets.map((x) => {
        const c = counts(x);
        const total = c.reduce((t, [, v]) => t + v, 0);
        return total >= max ? x : { ...x, [c[c.length - 1][0]]: c[c.length - 1][1] + max - total };
      });
  const { languageProficiencies, toolProficiencies, ...rest } = e;
  void languageProficiencies;
  void toolProficiencies;
  return { ...rest, skillToolLanguageProficiencies: padded };
}

/**
 * Tasha's optional expanded spell lists for the 2014 classes ("Optional Class Features: Additional Ranger Spells"),
 * which 5e.tools keeps only as notes on the spells ("classVariant", defined in Tasha's), so on 5e.tools content a 2014
 * Ranger could not take Summon Fey (found 2026-11-18 by the move's fresh sample). Each 2014 class gets the option, off
 * until taken, as a Soul Forge addition; taken, its spells join the class's list.
 */
function tceExpandedLists(out: AElement[], ctx: Ctx): void {
  for (const [cls, names] of Object.entries(ctx.tceExpanded ?? {})) {
    const classEl = out.find((e) => e.id === `ID_5ET_CLASS_PHB_${slug(cls)}`);
    if (!classEl) continue;
    const tag = `5et tce expanded ${slug(cls)}`.toLowerCase();
    const want = new Set(names);
    for (const e of out)
      if (e.type === "Spell" && want.has(e.name.toLowerCase()) && !e.supports.includes(tag)) e.supports = [...e.supports, tag];
    const id = `ID_SF_ADD_TCE_EXPANDED_${slug(cls)}`;
    if (out.some((e) => e.id === id)) continue;
    out.push(
      base(id, `Additional ${cls} Spells`, "Class Feature", ADDITIONS_SOURCE, {
        description: `<p>Tasha's Cauldron of Everything, Optional Class Features: the following spells are added to the ${cls.toLowerCase()} spell list: ${[...want].sort().join(", ")}.</p><p><em>${ADDITIONS_SOURCE}: 5e.tools holds this list only as notes on the spells.</em></p>`,
        spellcasting: { name: cls, extend: true, list: [], extendLists: [tag] },
      }),
    );
    classEl.rules = [
      ...classEl.rules,
      {
        kind: "select",
        type: "Class Feature",
        name: `Optional class feature: Additional ${cls} Spells (${cls} 1)`,
        supports: id,
        number: 1,
        level: 1,
        optional: true,
      } as ARule,
    ];
  }
}

/**
 * The one language an entry's "Languages" text names that is neither Common nor in the data's language list: "You
 * can speak, read, and write Common, and communicate in the silent speech of the Kor" is Kor; "Common, Quori, and one
 * other language of your choice" is Quori. None, or more than one, gives undefined.
 */
function ownLanguage(entries: unknown, ctx: Ctx): string | undefined {
  const flat = (x: unknown): J[] =>
    Array.isArray(x) ? x.flatMap(flat) : x && typeof x === "object" ? [x as J, ...flat((x as J).entries)] : [];
  const entry = flat(entries).find((x) => /^languages?$/i.test(String(x.name ?? "")));
  // Tags stripped, case kept (stripTags lowers it, and the name is found by its capital).
  const text = JSON.stringify(entry?.entries ?? "")
    .replace(/\{@\w+ ([^|}]*)[^}]*\}/g, "$1")
    .replace(/["\[\]]/g, "");
  const clause = /(?:speak, read, and write|communicate in)\s+([^.]*)/i.exec(text)?.[1];
  if (!clause) return undefined;
  const known = new Set((ctx.languageNames ?? []).map((n) => n.toLowerCase()));
  const names = clause
    .split(/,|\band\b/)
    .map((part) => /([A-Z][a-z'’-]+(?: [A-Z][a-z'’-]+)*)\s*$/.exec(part.trim())?.[1])
    .filter((n): n is string => !!n && !/^(common|you|your)$/i.test(n) && !known.has(n.toLowerCase()));
  return names.length === 1 ? names[0] : undefined;
}

/**
 * Everything an entry trains: skills, languages, tools, weapons, armor, saves, expertise, senses. In 5e.tools a list
 * with more than one entry is a choice between them ("Thieves' tools, or one gaming set and one musical
 * instrument"), so each entry becomes an option of its own and the character takes one. A language given as
 * "other" is the one the entry's text names (the Kalashtar's Quori); only when the text names none is it a choice.
 */
function trainingRules(e0: J, label: string, out: AElement[], ctx: Ctx, idBase: string): ARule[] {
  const rules: ARule[] = [];
  const e = combinedTotal(e0);
  const single: J = { ...e };
  // One named language, or another of the player's choice when the character already knows it: the 5e.tools sets
  // [{ dwarvish }, { anyStandard: 1 }] with the text's "if you already speak Dwarvish" (SCAG Clan Crafter; FRHoF Cult of
  // the Dragon Initiate). Not a free choice of the two: the language when it is new, the choice only when it is not
  // (requirements are judged "from elsewhere", so this element's own grant does not count).
  const lp = e.languageProficiencies as J[] | undefined;
  if (
    Array.isArray(lp) &&
    lp.length === 2 &&
    Object.keys(lp[0]).length === 1 &&
    lp[0][Object.keys(lp[0])[0]] === true &&
    Object.keys(lp[1]).every((k) => k === "any" || k === "anyStandard") &&
    /\b(?:if you already (?:know|speak)|you instead learn)\b/i.test(stripTags(JSON.stringify(e.entries ?? "")))
  ) {
    const fixed = langRules([lp[0]], label).rules;
    const id = (fixed.find((r) => r.kind === "grant") as { id?: string } | undefined)?.id;
    if (id) {
      rules.push(...fixed.map((r) => ({ ...r, requirements: `!${id}` }) as ARule));
      rules.push(...langRules([lp[1]], label).rules.map((r) => ({ ...r, requirements: id }) as ARule));
      delete e.languageProficiencies;
      delete single.languageProficiencies;
    }
  }
  for (const f of TRAINING_FIELDS) {
    const list = e[f] as J[] | undefined;
    if (!Array.isArray(list) || list.length < 2) continue;
    delete single[f];
    const ids = list.map((entry, i) => {
      const oid = `${idBase}_${slug(f)}_OPTION_${i + 1}`;
      const optRules = trainingRules({ [f]: [entry], entries: e.entries }, label, out, ctx, oid);
      out.push(
        base(oid, describeSet(entry) || `Option ${i + 1}`, "Training Option", "5etools", {
          compendiumHidden: true,
          supports: [`${idBase} ${f} options`],
          rules: optRules,
        }),
      );
      return oid;
    });
    rules.push({
      kind: "select",
      type: "Training Option",
      name: `${label}: ${f
        .replace(/Proficiencies$/, "")
        .replace(/([A-Z])/g, " $1")
        .toLowerCase()} (choose one set)`,
      supports: ids.join("|"),
      number: 1,
    });
  }
  rules.push(...skillRules(single.skillProficiencies, label));
  // "other": the language the entry's own text names.
  const langs = (single.languageProficiencies as J[] | undefined)?.map((entry) => {
    // "Any standard" beside a list, where the text gives one language from the list ("One of your choice of Elvish,
    // Gnomish, Goblin, or Sylvan": the Feylost, The Wild Beyond the Witchlight): the text holds, one language. A text
    // that asks two (the Haunted One's "Choose two, one of which must be ...") keeps both.
    if (
      entry?.anyStandard &&
      entry?.choose &&
      /languages?:?"?,\s*"entry":\s*"one of your choice of/i.test(JSON.stringify(e.entries ?? ""))
    ) {
      const { anyStandard, ...rest } = entry;
      void anyStandard;
      return rest;
    }
    if (!entry?.other) return entry;
    const text = stripTags(JSON.stringify(e.entries ?? "")).toLowerCase();
    const named = [...new Set(ctx.languageNames ?? [])].filter(
      (n) => n.length > 3 && !(n in entry) && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text),
    );
    if (!named.length) {
      // A language the data has no entry for, named in the text ("the silent speech of the Kor", the Kalashtar's
      // Quori): a language of its own, from Soul Forge additions, rather than a free pick of any language (W10).
      const own = ownLanguage(e.entries, ctx);
      if (!own) return entry;
      const id = `ID_5ET_LANGUAGE_${slug(own)}`;
      if (!out.some((x) => x.id === id))
        out.push(
          base(id, own, "Language", ADDITIONS_SOURCE, {
            description: `<p>${own}: a language its species' text names (${label}) that 5e.tools' language list does not hold.</p><p><em>${ADDITIONS_SOURCE}.</em></p>`,
          }),
        );
      const { other, ...rest } = entry;
      void other;
      return { ...rest, [own.toLowerCase()]: true };
    }
    const { other, ...rest } = entry;
    void other;
    // Several named: "other" is one language, so one of them (Plane Shift: Ixalan's Itzocan or Vampire).
    if (named.length > 1 && !rest.choose) return { ...rest, choose: { from: named, count: 1 } };
    return { ...rest, ...Object.fromEntries(named.map((n) => [n, true])) };
  });
  rules.push(...langRules(langs, label).rules);
  rules.push(...profRules(single, label, out));
  return rules;
}

/**
 * In a feature's Foundry fields, a fixed training followed by a choice is a fallback, not a decision: "You gain
 * proficiency with alchemist's supplies; if you already have it, another artisan's tool" (Tools of the Trade),
 * "proficiency in Wisdom saves, or Intelligence or Charisma if you have it" (Iron Mind). The fixed one is the default.
 */
function withFallbacks(data: J, rules: ARule[], idBase: string): ARule[] {
  const isFixed = (entry: J) => Object.values(entry ?? {}).every((v) => v === true);
  return rules.map((r) => {
    if (r.kind !== "select" || r.type !== "Training Option") return r;
    const field = TRAINING_FIELDS.find((f) => r.supports.startsWith(`${idBase}_${slug(f)}_OPTION_`));
    const list = field ? (data[field] as J[]) : undefined;
    return list?.length === 2 && isFixed(list[0]) && !isFixed(list[1]) ? { ...r, default: `${idBase}_${slug(field!)}_OPTION_1` } : r;
  });
}

/**
 * The few lasting choices 5e.tools words only in prose, with nothing in its data or side data to read: a list of named
 * options (2024 Hunter's Prey, Aspect of the Wilds), a damage type (Elemental Affinity, Elemental Adept), a dragon
 * (Dragon Ancestor), another feat of a category (Additional Fighting Style), kensei weapons. Wordings of a choice made
 * in play are left alone on purpose: "whenever you activate your Rage", an aura's type, a benefit "until you finish a rest".
 */
export function proseChoiceRules(f: J, idBase: string, level: number | undefined, ctx: Ctx, out: AElement[]): ARule[] {
  const rules: ARule[] = [];
  const entries = (Array.isArray(f.entries) ? f.entries : []) as unknown[];
  const raw = JSON.stringify(entries);
  const lvl = level === undefined ? {} : { level };
  const choice = (label: string, options: { name: string; rules?: ARule[]; entries?: unknown[] }[]) => {
    const ids = options.map((o) => {
      const oid = `${idBase}_CHOICE_${slug(o.name)}`;
      if (!out.some((e) => e.id === oid))
        out.push(
          o.entries
            ? featureElement({ ...f, name: o.name, entries: o.entries }, "5et subclass feature", "Training Option", oid, ctx, false, out)
            : base(oid, o.name, "Training Option", "5etools", { compendiumHidden: true, rules: o.rules ?? [] }),
        );
      return oid;
    });
    rules.push({ kind: "select", type: "Training Option", name: label, supports: ids.join("|"), number: 1, ...lvl });
  };
  const first = typeof entries[0] === "string" ? stripTags(entries[0]) : "";
  if (/^you gain one of the following (?:feature )?options of your choice\./.test(first)) {
    const named = entries.slice(1).flatMap((e) => {
      const x = e as J;
      return x?.name ? [x] : ((x?.entries as J[]) ?? []).filter((y) => y?.name);
    });
    if (named.length > 1)
      choice(
        `${f.name}: choose one`,
        named.map((x) => ({ name: String(x.name), entries: x.entries as unknown[] })),
      );
  }
  const text = stripTags(raw);
  const types = /(?:"|\. |, )choose one of (?:the following|those) (?:damage )?types: ([^.]+)\./i.exec(text);
  if (types && !/your allies/i.test(text)) {
    const names = types[1]
      .replace(/\bor\b/g, "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const resists = /you have resistance to that damage type/i.test(text);
    choice(
      `${f.name}: damage type`,
      names.map((n) => ({
        name: cap(n.toLowerCase()),
        rules: resists ? [{ kind: "grant", type: "Condition", id: `ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${slug(n)}` } as ARule] : [],
      })),
    );
  }
  if (/you choose one type of dragon as your ancestor/i.test(text)) {
    const table = entries.find((e) => (e as J)?.type === "table") as J | undefined;
    if (table)
      choice(
        `${f.name}: dragon`,
        (table.rows as unknown[][]).map((row) => ({ name: cap(`${stripTags(String(row[0]))} (${stripTags(String(row[1]))})`) })),
      );
  }
  // "When you take this feat, choose one of the benefits listed below" (Strike of the Giants).
  if (/choose one of the benefits listed below/i.test(first)) {
    const named = entries.slice(1).filter((e) => (e as J)?.name) as J[];
    if (named.length > 1)
      choice(
        `${f.name}: choose one`,
        named.map((x) => ({ name: String(x.name), entries: x.entries as unknown[] })),
      );
  }
  // A feat's own weapon mastery (2024 Weapon Master), from the same list a class's comes from. A class has its own table.
  const mastery = /mastery propert(?:y|ies) of (one|two|three) kinds? of [^.]*weapons?[^.]* of your choice/i.exec(text);
  if (mastery && level === undefined)
    rules.push({
      kind: "select",
      type: "Class Feature",
      name: `Weapon Mastery (${f.name})`,
      supports: "5et weapon mastery",
      number: { one: 1, two: 2, three: 3 }[mastery[1].toLowerCase()]!,
    });
  // A spellcasting ability named only in prose (Eldritch Adept, Rune Shaper).
  const casts =
    /your spellcasting ability for (?:this feat|the invocation) is (intelligence|wisdom|charisma), (intelligence|wisdom|charisma), or (intelligence|wisdom|charisma) \(choose/i.exec(
      text,
    );
  if (casts && level === undefined)
    rules.push(
      ...castingAbilityChoice(
        { choose: [casts[1], casts[2], casts[3]].map((x) => x.slice(0, 3).toLowerCase()) },
        String(f.name),
        String(f.source),
        out,
      ),
    );
  const feats = /You gain another \{@filter [^|}]*\|feats\|category=(\w+)\} of your choice/.exec(raw);
  if (feats)
    rules.push({ kind: "select", type: "Feat", name: `${f.name} feat`, supports: `5et feat,(category ${feats[1]})`, number: 1, ...lvl });
  if (/choose two types of weapons to be your kensei weapons/i.test(raw)) {
    // XGE p.34: "one melee weapon and one ranged weapon", each lacking the heavy and special properties (or the
    // longbow); one more of either kind at 6th, 11th and 17th level. The first choice stays one choice of two, so the
    // picks a saved Kensei holds stay where they are.
    const pick = (lv: number, number: number, oneOfEach?: Record<string, string>) =>
      rules.push({
        kind: "select",
        type: "Proficiency",
        name: "Kensei weapon",
        supports: "5et kensei",
        number,
        level: lv,
        ...(oneOfEach ? { oneOfEach } : {}),
      });
    pick(level ?? 3, 2, { "5et kensei melee": "melee weapon", "5et kensei ranged": "ranged weapon" });
    for (const lv of [6, 11, 17]) pick(lv, 1);
  }
  return rules;
}

/**
 * A skill choice whose text doubles the proficiency bonus for the skills chosen ("Your proficiency bonus is doubled for
 * any ability check you make that uses either of those skills": the 2014 Knowledge Domain's Blessings of Knowledge),
 * where the side data offers the bare skills: each option becomes one that gives the skill and its expertise, as the
 * 2024 version's are. Picks saved as the bare skill are read as the option that gives it (engine.ts). Before, the 2014
 * Knowledge Cleric had the skills without the expertise on 5e.tools content (found 2026-11-16).
 */
const SKILL_CHOICE_READER = "skill and expertise choices worded in a feature";
function applyTextExpertiseOnChoices(out: AElement[]): void {
  const added: AElement[] = [];
  const have = new Set(out.map((e) => e.id));
  for (const el of out) {
    const text = el.description ? stripTags(el.description.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ") : "";
    if (
      !/proficiency bonus is doubled for any ability check you make that uses (?:either|any|each|both) of (?:those|the chosen) skills/i.test(
        text,
      )
    )
      continue;
    el.rules = el.rules.map((r) => {
      if (r.kind !== "select" || r.type !== "Proficiency") return r;
      const ids = r.supports.split("|");
      if (!ids.length || !ids.every((id) => /^ID_5ET_SKILL_[A-Z_]+$/.test(id))) return r;
      note(SKILL_CHOICE_READER, el, true);
      const wrapped = ids.map((id) => {
        const oid = `${el.id}_SKILL_${id.slice("ID_5ET_SKILL_".length)}`;
        const skill = out.find((e) => e.id === id);
        if (!have.has(oid)) {
          have.add(oid);
          added.push(
            base(oid, skill?.name ?? id, "Proficiency", "5etools", {
              compendiumHidden: true,
              rules: [
                { kind: "grant", type: "Proficiency", id } as ARule,
                { kind: "grant", type: "Proficiency", id: id.replace("ID_5ET_SKILL_", "ID_5ET_EXPERTISE_") } as ARule,
              ],
            }),
          );
        }
        return oid;
      });
      // Same kind, name and level, so the choice keeps the key characters saved its picks under (choiceKey).
      return { ...r, supports: wrapped.join("|") } as ARule;
    });
  }
  out.push(...added);
}

/**
 * Skills from a short list, stated in prose alone: "proficiency ... in two of the following skills of your choice:
 * Arcana, History, Nature, or Religion. You have Expertise in those two skills" (the 2024 Knowledge Domain's Blessings
 * of Knowledge, which gave nothing on 5e.tools content; found 2026-11-12). Run after the side data is in, and only for
 * a feature that then still has no choice or grant of a skill: the side data states most of these.
 */
function applyTextSkillChoices(out: AElement[]): void {
  const added: AElement[] = [];
  for (const el of out) {
    if (!/Feature$|^Racial Trait$|^Feat$/.test(el.type) || !el.description) continue;
    const text = stripTags(el.description.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
    const m = /\b(?:in|of) (one|two|three) of the following skills(?: of your choice)?: ([^.]+)\./i.exec(text);
    if (!m) continue;
    const touchesSkill = (r: ARule) =>
      (r.kind === "select" &&
        (/skill|expertise/i.test(r.name) || /ID_5ET_SKILL_|ID_5ET_EXPERTISE_|_skillProficiencies_|_expertise_/i.test(r.supports))) ||
      (r.kind === "grant" && /^ID_5ET_(SKILL|EXPERTISE)_/.test(r.id ?? ""));
    const optionTouches = (r: ARule) =>
      r.kind === "select" && r.supports.split("|").some((id) => out.find((o) => o.id === id)?.rules.some(touchesSkill));
    if (el.rules.some((r) => touchesSkill(r) || optionTouches(r))) {
      note(SKILL_CHOICE_READER, el, false);
      continue;
    }
    // A species states its skill choice on itself and words it in a trait (Kenku Training, Primal Intuition): the
    // element that gives this one already asks.
    if (
      out.some(
        (o) =>
          o.rules.some((r) => (r.kind === "grant" && r.id === el.id) || (r.kind === "select" && r.supports.split("|").includes(el.id))) &&
          o.rules.some((r) => r.kind === "select" && /skill/i.test(r.name)),
      )
    )
      continue;
    const names = m[2]
      .replace(/\bor\b|\band\b/g, ",")
      .split(",")
      .map((x) => x.trim().toLowerCase())
      .filter((x) => SKILLS.includes(x));
    if (names.length < 2) continue;
    note(SKILL_CHOICE_READER, el, true);
    const expert =
      /you (?:also )?have expertise in th(?:ose|e) (?:two |three |chosen )?skills?/i.test(text) ||
      /proficiency bonus is doubled for any ability check you make that uses either of those skills/i.test(text);
    const ids = names.map((n) => {
      const oid = `${el.id}_SKILL_${slug(n)}`;
      added.push(
        base(oid, cap(n), "Training Option", "5etools", {
          compendiumHidden: true,
          rules: [
            { kind: "grant", type: "Proficiency", id: skillIdOf(n) },
            ...(expert ? [{ kind: "grant", type: "Proficiency", id: `ID_5ET_EXPERTISE_${slug(n)}` } as ARule] : []),
          ],
        }),
      );
      return oid;
    });
    el.rules.push({
      kind: "select",
      type: "Training Option",
      name: `${el.name}: ${expert ? "skill and expertise" : "skill"}`,
      supports: ids.join("|"),
      number: { one: 1, two: 2, three: 3 }[m[1].toLowerCase()]!,
    });
  }
  out.push(...added);
}

/**
 * A proficiency an item lets its bearer pick, stated in its text alone: "you gain one of the following proficiencies
 * (your choice when you attune to the gloves): Sleight of Hand, Thieves' tools, One kind of artisan's tools ..." (Living
 * Gloves, which double the proficiency bonus with it) and "proficiency in one of the following skills of your choice:
 * Arcana, History, Nature, or Religion" (Arcanist's Bestiary). One choice, named as Aurora names its own.
 */
function applyItemChoices(out: AElement[]): void {
  const have = new Set(out.map((e) => e.id));
  const added: AElement[] = [];
  const add = (id: string, name: string, rules: ARule[] = []) => {
    if (!have.has(id)) added.push(base(id, name, "Proficiency", "5etools", { compendiumHidden: true, rules }));
    have.add(id);
    return id;
  };
  const grants = (...ids: string[]) => ids.map((id): ARule => ({ kind: "grant", type: "Proficiency", id }));
  for (const el of out) {
    if (!/^(?:Magic Item|Item|Armor|Weapon)$/.test(el.type) || !/\bone of the following\b/i.test(el.description)) continue;
    const text = stripTags(el.description.replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .replace(/’/g, "'");
    const m = /\byou gain (?:proficiency (?:in|with) )?one of the following (?:proficiencies|skills|tools)\b[^:.]*: ([^.]+)\./i.exec(text);
    if (!m) continue;
    const list = m[1].toLowerCase();
    const named = (x: string) => new RegExp(`\\b${x}\\b`).test(list);
    const skills = SKILLS.filter(named);
    const tools = [
      ...Object.values(TOOL_KINDS).flat().filter(named),
      ...(named("kind of artisan's tools?") ? TOOL_KINDS.artisan : []),
      ...(named("kind of musical instrument") ? [...TOOL_KINDS.instrument, ...EXTRA_INSTRUMENTS] : []),
    ];
    if (skills.length + tools.length < 2) continue;
    const doubled = /\bchosen proficiency, you add double your proficiency bonus\b/i.test(text);
    const ids = [
      ...skills.map((x) =>
        doubled ? add(`${el.id}_SKILL_${slug(x)}`, cap(x), grants(skillIdOf(x), `ID_5ET_EXPERTISE_${slug(x)}`)) : skillIdOf(x),
      ),
      ...[...new Set(tools)].map((x) =>
        doubled
          ? add(
              `${el.id}_TOOL_${slug(x)}`,
              `Tool Proficiency (${cap(x)})`,
              grants(toolId(x, out), add(`ID_5ET_TOOL_EXPERTISE_${slug(x)}`, `Tool Expertise (${cap(x)})`)),
            )
          : toolId(x, out),
      ),
    ];
    el.rules = [
      ...el.rules,
      { kind: "select", type: "Proficiency", name: `Proficiency, ${el.name}`, supports: ids.join("|"), number: 1 } as ARule,
    ];
  }
  out.push(...added);
}

/**
 * The 2014 Ranger's lasting picks, written only in prose: "Choose a type of favored enemy: aberrations, beasts, …, or
 * undead. Alternatively, you can select two races of humanoid" and "Choose one type of favored terrain: arctic, coast,
 * …, or the Underdark", with more at the levels the text names ("at 6th and 14th level"). Each is a choice of those
 * names, as Aurora's are, at the feature's level and each later one; a name taken once is not offered again.
 */
export function favoredChoices(f: J, idBase: string, level: number, ctx: Ctx, out: AElement[]): ARule[] {
  const text = stripTags(JSON.stringify(f.entries ?? []));
  const rules: ARule[] = [];
  const ORD = (x: string) => Number(/(\d+)/.exec(x)?.[1]);
  for (const m of text.matchAll(/choose (?:a|one) type of (favored enemy|favored terrain): ([^.]+)\./gi)) {
    const what = m[1].toLowerCase();
    const names = m[2]
      .replace(/\bor\b/g, ",")
      .split(",")
      .map((x) => x.trim().replace(/^the\s+/i, ""))
      .filter(Boolean)
      .map((x) => (/^underdark$/i.test(x) ? "Underdark" : cap(x)));
    const TWO_RACES = "Humanoids (two races)";
    if (what === "favored enemy" && /two races of humanoid/i.test(text)) names.push(TWO_RACES);
    if (names.length < 3) continue;
    const ids = names.map((n) => {
      const oid = `${idBase}_CHOICE_${slug(n)}`;
      if (!out.some((o) => o.id === oid))
        out.push(
          base(oid, n, "Training Option", srcName(ctx, f.source), {
            compendiumHidden: true,
            description: `<p>${esc(cap(what))}: ${esc(n)}.</p>`,
            // Two more races of humanoid may be the additional enemy at 6th and 14th level; a type is had once.
            ...(n === TWO_RACES ? { setters: { "allow duplicate": set("true") } } : {}),
          }),
        );
      return oid;
    });
    const later = new RegExp(`additional ${what}[^.]*?at (\\d+)(?:st|nd|rd|th) and (\\d+)(?:st|nd|rd|th) level`, "i").exec(text);
    for (const lv of [level, ...(later ? [ORD(later[1]), ORD(later[2])] : [])])
      rules.push({
        kind: "select",
        type: "Training Option",
        name: `${cap(what)} (level ${lv})`,
        supports: ids.join("|"),
        number: 1,
        ...(lv > level ? { level: lv } : { level }),
      } as ARule);
  }
  return rules;
}

/**
 * Options chosen at set character levels, written only in prose (Simic Hybrid's Animal Enhancement): "At 1st level,
 * choose one of the following options:" and a list of named items; "At 5th level, … Choose one of the options you
 * didn't take at 1st level, or one of the following options:" and another list. Each sentence becomes a choice at its
 * level; the later one offers its own list and the earlier one's (what was taken there is blocked: timeline.ts). A "climbing/swimming speed
 * equal to your walking speed" in an option is given as that speed.
 */
export function leveledOptionChoices(f: J, idBase: string, ctx: Ctx, out: AElement[], used?: unknown[]): ARule[] {
  const entries = (Array.isArray(f.entries) ? f.entries : []) as unknown[];
  const rules: ARule[] = [];
  const byLevel = new Map<number, string[]>();
  entries.forEach((e, i) => {
    if (typeof e !== "string") return;
    const m =
      /^At (\d+)(?:st|nd|rd|th) level,.*choose one of (?:the options you didn't take at (\d+)(?:st|nd|rd|th) level, or one of )?the following options:$/i.exec(
        stripTags(e),
      );
    const list = entries[i + 1] as J | undefined;
    const items = ((list?.type === "list" ? list.items : []) as J[]).filter((x) => x?.name);
    if (!m || items.length < 2) return;
    used?.push(list);
    const ids = items.map((x) => {
      const oid = `${idBase}_CHOICE_${slug(String(x.name))}`;
      if (!out.some((o) => o.id === oid)) {
        const opt = featureElement(
          { name: x.name, source: f.source, entries: x.entries ?? [x.entry] },
          "5et trait",
          "Training Option",
          oid,
          ctx,
          false,
          out,
        );
        const text = stripTags(JSON.stringify(x.entries ?? x.entry ?? ""));
        for (const [mode, word] of [
          ["climb", "climbing"],
          ["swim", "swimming"],
        ] as const)
          if (new RegExp(`you have a ${word} speed equal to your walking speed`, "i").test(text))
            opt.rules.push({ kind: "stat", name: `innate speed:${mode}`, value: "speed", bonus: "base" } as ARule);
        out.push(opt);
      }
      return oid;
    });
    const level = Number(m[1]);
    const earlier = m[2] ? (byLevel.get(Number(m[2])) ?? []) : [];
    byLevel.set(level, ids);
    rules.push({
      kind: "select",
      type: "Training Option",
      name: `${f.name} (level ${level})`,
      supports: [...earlier, ...ids].join("|"),
      number: 1,
      ...(level > 1 ? { level } : {}),
    } as ARule);
  });
  return rules;
}

/**
 * Tasha's "Customizing Your Origin" for ability scores, as an option the player turns on (Aurora's "Customized
 * Ability Score Increases", the same name, so a character moved from Aurora keeps it): a species' fixed increases
 * (+2 Strength, +1 Dexterity) become a choice of the same sizes, each on a different score. Off, nothing changes.
 * Negative adjustments (the DMG Lizardfolk's -2 Intelligence) stay.
 */
const CUSTOM_ORIGIN_ASI = "ID_5ET_OPTION_TCE_CUSTOMIZED_ABILITY_SCORE_INCREASES";
const CUSTOM_ORIGIN_LANG = "ID_5ET_OPTION_TCE_CUSTOMIZED_LANGUAGE";
const CUSTOM_ORIGIN_PROF = "ID_5ET_OPTION_TCE_CUSTOMIZED_PROFICIENCY";

/**
 * Tasha's "Customizing Your Origin" for proficiencies, as an option (Aurora's "Customized Proficiencies", the same
 * name): each skill an older species gives can be swapped for another skill, each tool for another tool. Weapon and
 * armor training stays (the swap rules for those are the DM's). Gates the species' own grants and adds the choices.
 */
/**
 * A species' training that one of its traits gives as well (the Half-Orc's Intimidation, on the species and on
 * Menacing, from the trait's text or side data) steps aside together: the species' own grant carries a condition
 * (not with Tasha's customized proficiencies, not with a subrace that replaces it), and the trait's copy takes the
 * same one. Before, the swapped skill came with the old one still there.
 */
function gateTraitTwins(out: AElement[]): void {
  const byId = new Map(out.map((e) => [e.id, e]));
  for (const race of out) {
    if (race.type !== "Race" || race.origin !== "5etools") continue;
    const gated = new Map<string, string>();
    for (const r of race.rules)
      if (r.kind === "grant" && r.requirements && (r.type === "Proficiency" || r.type === "Language")) gated.set(r.id, r.requirements);
    if (!gated.size) continue;
    for (const r of race.rules) {
      const trait = r.kind === "grant" && r.type === "Racial Trait" ? byId.get(r.id) : undefined;
      if (!trait || !trait.rules.some((x) => x.kind === "grant" && gated.has(x.id) && !x.requirements)) continue;
      trait.rules = trait.rules.map((x) =>
        x.kind === "grant" && gated.has(x.id) && !x.requirements ? ({ ...x, requirements: gated.get(x.id) } as ARule) : x,
      );
    }
  }
}

/**
 * "You know Thieves' Cant and one other language of your choice" (PHB 2024, Rogue 1; SRD 5.2): the language a class
 * or subclass feature names is in 5e.tools' data, the one of the player's choice beside it is not, and a 2024 Rogue
 * had one language too few (audit 2026-12-24). A feature that already asks for a language is left alone.
 */
function otherLanguageChoices(out: AElement[]): void {
  const COUNT: Record<string, number> = { one: 1, two: 2, three: 3 };
  for (const el of out) {
    if (el.origin !== "5etools" || (el.type !== "Class Feature" && el.type !== "Archetype Feature")) continue;
    if (el.rules.some((r) => r.kind === "select" && r.type === "Language")) continue;
    const text = (el.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const m =
      /\byou (?:also )?(?:know|learn|can speak, read, and write) [^.]*?\band (one|two|three) (?:other|additional|extra|more) languages? of your (?:choice|choosing)\b/i.exec(
        text,
      );
    if (!m) continue;
    el.rules = [
      ...el.rules,
      {
        kind: "select",
        type: "Language",
        name: `${el.name} language`,
        supports: "5et language",
        number: COUNT[m[1].toLowerCase()],
      } as ARule,
    ];
  }
}

/**
 * "You are immune to the Poisoned condition, and you have Resistance to a damage type associated with your current
 * land choice in the Circle Spells feature" (PHB 2024 p.85 and SRD 5.2, Circle of the Land, Nature's Ward: Arid
 * Fire, Polar Cold, Temperate Lightning, Tropical Poison). 5e.tools' side data makes the resistance a free pick of
 * the four and adds immunity to poison damage, which is the 2014 feature's. Each resistance follows the land chosen;
 * a damage immunity the text does not state goes (audit 2026-12-24).
 */
function landResistances(out: AElement[]): void {
  const TYPES = "acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder";
  for (const el of out) {
    if (el.origin !== "5etools" || el.type !== "Archetype Feature") continue;
    const text = (el.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    if (!/resistance to a damage type associated with your current land choice/i.test(text)) continue;
    const book = /^ID_5ET_SF_([A-Z0-9]+)_/.exec(el.id)?.[1];
    const grants: ARule[] = [];
    for (const m of text.matchAll(new RegExp(`\\b([A-Z][a-z]+) (${TYPES})\\b`, "gi"))) {
      const land = out.find(
        (o) => o.type === "Spell Set" && o.id.startsWith(`ID_5ET_SPELLSET_${book}_`) && o.name.endsWith(`: ${m[1]} Land`),
      );
      const id = `ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${slug(m[2])}`;
      if (land && !grants.some((g) => g.kind === "grant" && g.id === id && g.requirements === land.id))
        grants.push({ kind: "grant", type: "Condition", id, requirements: land.id } as ARule);
    }
    if (!grants.length) continue;
    el.rules = [
      ...el.rules.filter(
        (r) =>
          !(r.kind === "select" && r.type === "Condition" && /DAMAGE_RESISTANCE/.test(r.supports)) &&
          !(
            r.kind === "grant" &&
            /^ID_INTERNAL_CONDITION_DAMAGE_IMMUNITY_/.test(r.id) &&
            !new RegExp(`\\bimmun(?:e|ity) to [^.]*\\b${r.id.split("_").pop()}\\b`, "i").test(text)
          ),
      ),
      ...grants,
    ];
  }
}

function customProficiencies(rules: ARule[], label: string, ctx: Ctx, out: AElement[]): void {
  const at = (re: RegExp) => rules.flatMap((x, i) => (x.kind === "grant" && x.type === "Proficiency" && re.test(x.id) ? [i] : []));
  const skills = at(/^ID_5ET_SKILL_/);
  const tools = at(/^ID_5ET_TOOL_/);
  if (!skills.length && !tools.length) return;
  if (!out.some((o) => o.id === CUSTOM_ORIGIN_PROF))
    out.push(
      base(CUSTOM_ORIGIN_PROF, "Customized Proficiencies", "Option", srcName(ctx, "TCE"), {
        description:
          "<p>Customizing Your Origin: each skill proficiency your species gives you can be replaced by another skill, each tool proficiency by another tool.</p>",
      }),
    );
  for (const i of [...skills, ...tools])
    rules[i] = {
      ...rules[i],
      requirements: rules[i].requirements ? `${rules[i].requirements},!${CUSTOM_ORIGIN_PROF}` : `!${CUSTOM_ORIGIN_PROF}`,
    } as ARule;
  if (skills.length)
    rules.push({
      kind: "select",
      type: "Proficiency",
      name: `${label}: customized skills`,
      supports: "5et skill",
      number: skills.length,
      requirements: CUSTOM_ORIGIN_PROF,
    } as ARule);
  if (tools.length)
    rules.push({
      kind: "select",
      type: "Proficiency",
      name: `${label}: customized tools`,
      supports: "5et tool",
      number: tools.length,
      requirements: CUSTOM_ORIGIN_PROF,
    } as ARule);
}
function customOrigin(rules0: ARule[], label: string, ctx: Ctx, out: AElement[]): ARule[] {
  // A 2014 species' increases give way to a 2014 background taken under the 2024 rules (backgroundOptions.ts: that
  // package raises three scores itself and grants this marker), as Aurora's species do.
  const off = "!ID_INTERNAL_GRANTS_BACKGROUND_ASI";
  const rules = rules0.map((r) =>
    (r.kind === "stat" && Object.values(ABIL).includes(r.name as never)) || (r.kind === "select" && r.type === "Ability Score Improvement")
      ? ({ ...r, requirements: r.requirements ? `${r.requirements},${off}` : off } as ARule)
      : r,
  );
  const fixed = rules.filter(
    (r) =>
      r.kind === "stat" &&
      Object.values(ABIL).includes(r.name as never) &&
      Number((r as { value: string }).value) > 0 &&
      r.requirements === off,
  );
  if (!fixed.length) return rules;
  if (!out.some((o) => o.id === CUSTOM_ORIGIN_ASI))
    out.push(
      base(CUSTOM_ORIGIN_ASI, "Customized Ability Score Increases", "Option", srcName(ctx, "TCE"), {
        description:
          "<p>Customizing Your Origin: any ability score increase your species gives you can go to an ability score of your choice instead, each increase to a different score.</p>",
      }),
    );
  const kept = rules.map((r) => (fixed.includes(r) ? ({ ...r, requirements: `!${CUSTOM_ORIGIN_ASI},${off}` } as ARule) : r));
  for (const r of fixed) {
    const v = (r as { value: string }).value;
    kept.push({
      kind: "select",
      type: "Ability Score Improvement",
      name: `${label}: customized increase (+${v})`,
      supports: `5et asi one,amt${v}`,
      number: 1,
      requirements: `${CUSTOM_ORIGIN_ASI},${off}`,
    } as ARule);
  }
  return kept;
}

/**
 * Ability score increases. A list of more than one entry is a choice between them (the 2024 backgrounds: +2 and +1,
 * or +1 to three; the 2024 Ability Score Improvement feat: +2 to one, or +1 to two), as 5e.tools lists alternatives
 * everywhere; given `sets`, each becomes an option and the character takes one.
 */
function abilityRules(list: J[] | undefined, label: string, sets?: { out: AElement[]; idBase: string; after?: ARule[] }): ARule[] {
  if (sets && Array.isArray(list) && list.length > 1) {
    const words = (entry: J) => {
      const c = entry.choose as J | undefined;
      if (c?.weighted) {
        const w = c.weighted.weights as number[];
        return w.every((x) => x === 1)
          ? `+1 to ${w.length} scores`
          : w.map((x, i) => `+${x} to ${i ? "another score" : "one score"}`).join(" and ");
      }
      if (c) return `+${c.amount ?? 1} to ${(c.count ?? 1) > 1 ? `${c.count} scores` : "one score"}`;
      return Object.entries(entry)
        .filter(([k]) => k in ABIL)
        .map(([k, v]) => `${cap(abilFull(k))} +${v}`)
        .join(", ");
    };
    const ids = list.map((entry, i) => {
      const oid = `${sets.idBase}_ABILITY_OPTION_${i + 1}`;
      if (!sets.out.some((o) => o.id === oid))
        sets.out.push(
          base(oid, words(entry) || `Option ${i + 1}`, "Ability Score Improvement", "5etools", {
            compendiumHidden: true,
            supports: [`${sets.idBase} ability options`],
            rules: abilityRules([entry], label),
          }),
        );
      return oid;
    });
    return [
      {
        kind: "select",
        type: "Ability Score Improvement",
        name: `${label}: ability score increases (choose one)`,
        supports: ids.join("|"),
        number: 1,
      },
    ];
  }
  const rules: ARule[] = [];
  const tops: ARule[] = [];
  for (const entry of list ?? []) {
    // "max": 30 (every Epic Boon: "increase one ability score by 1, to a maximum of 30"): the score this entry raises
    // may pass 20. For a chosen score, only the one chosen.
    const top = Number(entry.max) > 20 ? String(Number(entry.max) - 20) : undefined;
    // Added after the entry's own rules: a choice is saved under its rule's place in the list, which must not move.
    if (top) {
      for (const k of Object.keys(entry))
        if (k in ABIL && typeof entry[k] === "number")
          tops.push({ kind: "stat", name: `${abilFull(k)}:max:extra`, value: top, bonus: "base" });
      const c = entry.choose as J | undefined;
      if (c && !c.weighted)
        for (const a of (c.from as string[]) ?? Object.keys(ABIL))
          tops.push({
            kind: "stat",
            name: `${abilFull(a)}:max:extra`,
            value: top,
            bonus: "base",
            requirements: `ID_5ET_ASIONE_${c.amount ?? 1}_${a}`,
          });
    }
    for (const [k, v] of Object.entries(entry)) {
      if (k in ABIL && typeof v === "number") rules.push({ kind: "stat", name: abilFull(k), value: String(v) });
      else if (k === "choose") {
        const c = v as J;
        if (c.weighted) {
          const from = (c.weighted.from as string[]).map((a) => a.toUpperCase());
          for (const w of c.weighted.weights as number[])
            rules.push({
              kind: "select",
              type: "Ability Score Improvement",
              name: `${label} (+${w})`,
              supports: `5et asi one,amt${w},(${from.join("||")})`,
              number: 1,
            });
        } else {
          const from = ((c.from as string[]) ?? Object.keys(ABIL)).map((a) => a.toUpperCase());
          rules.push({
            kind: "select",
            type: "Ability Score Improvement",
            name: `${label} (+${c.amount ?? 1})`,
            supports: `5et asi one,amt${c.amount ?? 1},(${from.join("||")})`,
            number: c.count ?? 1,
          });
        }
      }
    }
  }
  // The raised maximums live on an element of their own that the owner grants last: a rule on the owner itself cannot
  // ask about the owner's own pick (requirements never count what comes only through the element judged), and a rule
  // added in the middle would move the places saved choices are kept under.
  if (tops.length && sets?.after) {
    const mid = `${sets.idBase}_SCORE_MAXIMUM`;
    if (!sets.out.some((o) => o.id === mid))
      sets.out.push(base(mid, `${label}: score maximum`, "Information", "5etools", { compendiumHidden: true, rules: tops }));
    sets.after.push({ kind: "grant", type: "Information", id: mid });
  }
  return rules;
}

// ---------------------------------------------------------------- converters

interface Ctx {
  books: Record<string, string>;
  /** Subclasses' expanded spell lists, tagged on the spells once all are converted. */
  expanded?: { tag: string; spells: string[] }[];
  /** Every language the data lists, lower case, for "other" languages a species names only in its text. */
  languageNames?: string[];
  spellClasses: Record<string, Record<string, string[]>>;
  /** Tasha's optional additions to a 2014 class's spell list ("classVariant", defined in TCE), by class name. */
  tceExpanded?: Record<string, string[]>;
  /** Base items by "name|source" for items that build on one. */
  baseItems: Map<string, J>;
  /** Shared item text ("itemEntry"), by "name|source" in lower case. */
  itemEntries?: Map<string, J>;
  /** Later parts of an earlier pick ("based on the environment you chose"): granted by that pick, added at the end. */
  follow?: { to: string; rule: ARule }[];
  /** "You gain proficiency in X. If you already have it, …": X per element, settled once the side data is in. */
  fallbacks?: { to: string; rule: ARule }[];
  /** A feature adding to two others ("Favored Enemy and Natural Explorer improvements"), one of them (`part`) replaced by `by`. */
  partGates?: { id: string; part: string; by: string }[];
  /** A subclass copied onto a class of another book: the copy's id and the class it is for (resolveSpellRefs). */
  copiedFor?: { subclass: string; classId: string; classSource: string }[];
  /** The defenses each item's data lists, by its id: its text says which of them last (itemText.ts). */
  itemDefenses?: Map<string, ItemDefenses>;
}

/**
 * An item's "{#itemEntry Armor of Resistance|XDMG}" is shared text, kept once for all its colors and damage types. It is
 * filled from the item's own fields, as 5e.tools renders it: "{{item.resist}}", "{{getFullImmRes item.resist}}".
 */
function withItemEntries(i: J, ctx: Ctx): J {
  if (!Array.isArray(i.entries) || !JSON.stringify(i.entries).includes("{#itemEntry")) return i;
  const value = (k: string) => {
    const v = i[k];
    return Array.isArray(v) ? v.join(" and ") : String(v ?? "");
  };
  const fill = (x: unknown): unknown =>
    typeof x === "string"
      ? x.replace(/\{\{(?:getFullImmRes )?item\.(\w+)\}\}/g, (_m, k: string) => value(k))
      : Array.isArray(x)
        ? x.map(fill)
        : x && typeof x === "object"
          ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fill(v)]))
          : x;
  const entries = (i.entries as unknown[]).flatMap((e) => {
    const m = typeof e === "string" ? /^\{#itemEntry ([^|}]+)(?:\|([^}]*))?\}$/.exec(e) : null;
    if (!m) return [e];
    const t = ctx.itemEntries?.get(`${m[1]}|${m[2] || "DMG"}`.toLowerCase());
    return t ? (fill(t.entriesTemplate) as unknown[]) : [];
  });
  return { ...i, entries };
}

/**
 * Books whose content 5e.tools holds but whose names its book and adventure lists do not give (5e.tools' own source
 * table names them): the Plane Shift articles, Tales from the Yawning Portal (listed by its seven adventures), and a
 * few supplements. Unnamed, a Zendikar goblin's book was "PSZ", so Aurora's "Plane Shift: Zendikar" goblin was moved
 * to the Dungeon Master's Guide's goblin (fresh 55, 2026-11-17). Name and release date (YYYYMMDD).
 */
const UNLISTED_BOOKS: Record<string, [string, string]> = {
  PSA: ["Plane Shift: Amonkhet", "20170605"],
  PSI: ["Plane Shift: Innistrad", "20160720"],
  PSK: ["Plane Shift: Kaladesh", "20170201"],
  PSZ: ["Plane Shift: Zendikar", "20160427"],
  PSX: ["Plane Shift: Ixalan", "20180109"],
  PSD: ["Plane Shift: Dominaria", "20180413"],
  TftYP: ["Tales from the Yawning Portal", "20170404"],
  RoTOS: ["The Rise of Tiamat Online Supplement", "20141104"],
  EEPC: ["Elemental Evil Player's Companion", "20150310"],
  EET: ["Elemental Evil: Trinkets", "20150310"],
  "HAT-LMI": ["Honor Among Thieves: Legendary Magic Items", "20230308"],
  MCV2DC: ["Monstrous Compendium Volume 2: Dragonlance Creatures", "20221206"],
  MCV3MC: ["Monstrous Compendium Volume 3: Minecraft Creatures", "20230110"],
};

/**
 * A book's name from its 5e.tools code. A playtest code the book list does not name ("UATheMysticClass") becomes
 * "Unearthed Arcana: The Mystic Class", so it counts as playtest material and meets Aurora's copy of the same article.
 */
// Playtest codes as Plutonium tells them: "UA..." (Unearthed Arcana) and "XUA..." (the One D&D playtest).
const srcName = (ctx: Ctx, code: string) =>
  ctx.books[code] ??
  UNLISTED_BOOKS[code]?.[0] ??
  (/^X?UA[A-Z0-9]/.test(code)
    ? `Unearthed Arcana: ${code
        .replace(/^X?UA/, "")
        .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
        .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")}`
    : code);

/** "10 minutes", "1 mile": 5e.tools gives a number and a unit, and its unit is not always the right number ("1 miles", "8 hour"). */
function counted(amount: unknown, unit: unknown): string {
  const u = String(unit ?? "");
  if (amount === undefined || amount === null || amount === "") return u.trim();
  if (u === "feet" || u === "foot") return `${amount} ${Number(amount) === 1 ? "foot" : "feet"}`;
  if (!/^(?:round|minute|hour|day|week|month|year|mile|turn|action)s?$/.test(u)) return `${amount} ${u}`;
  return `${amount} ${u.replace(/s$/, "")}${Number(amount) === 1 ? "" : "s"}`;
}

function convertSpell(s: J, ctx: Ctx): AElement {
  const comp = s.components ?? {};
  // More than one way to cast: "Action (Overgrowth) or 8 hours (Enrichment)".
  const oneTime = (t: J) =>
    counted(t.number ?? 1, t.unit)
      .replace(/^1 action$/, "Action")
      .replace(/^1 bonus$/, "Bonus Action")
      .replace(/^1 reaction$/, "Reaction") + (t.note ? ` (${t.note})` : "");
  const time = ((s.time as J[] | undefined) ?? []).map(oneTime).join(" or ");
  const r = s.range;
  // An area around the caster is "Self (15-foot cone)": its size is not a range (the sheet read "15 feet").
  const area =
    /^(cone|radius|sphere|hemisphere|line|cube|emanation)$/.test(String(r?.type)) && r?.distance?.amount
      ? `Self (${r.distance.amount}-${String(r.distance.type)
          .replace(/^feet$/, "foot")
          .replace(/^miles?$/, "mile")} ${r.type})`
      : "";
  const range =
    area ||
    (r?.type === "special"
      ? "Special"
      : r?.distance
        ? r.distance.type === "self" || r.type === "self"
          ? "Self"
          : counted(r.distance.amount, r.distance.type)
        : "");
  const d = s.duration?.[0];
  const dur = d
    ? d.type === "instant"
      ? "Instantaneous"
      : d.type === "permanent"
        ? `Until dispelled${(d.ends as string[] | undefined)?.includes("trigger") ? " or triggered" : ""}`
        : d.type === "special"
          ? "Special"
          : `${d.concentration ? "Concentration, up to " : ""}${counted(d.duration?.amount, d.duration?.type)}`.trim()
    : "";
  const classes = ctx.spellClasses[s.source]?.[String(s.name).toLowerCase()] ?? s.classes?.fromClassList?.map((c: J) => c.name) ?? [];
  const mat = comp.m ? (typeof comp.m === "string" ? comp.m : (comp.m.text ?? "")) : "";
  const setters: Record<string, SetterValue> = {
    level: set(String(s.level ?? 0)),
    school: set(SCHOOL[s.school] ?? s.school ?? ""),
    time: set(time),
    range: set(range),
    duration: set(dur),
    hasVerbalComponent: set(comp.v ? "true" : "false"),
    hasSomaticComponent: set(comp.s ? "true" : "false"),
    hasMaterialComponent: set(comp.m ? "true" : "false"),
    isConcentration: set(d?.concentration ? "true" : "false"),
    isRitual: set(s.meta?.ritual ? "true" : "false"),
  };
  if (mat) setters.materialComponent = set(mat);
  // The data's own tags, for what asks "a cantrip that deals damage" or one "via an attack roll" (2024 invocations).
  if ((s.damageInflict as unknown[] | undefined)?.length) setters.dealsDamage = set("true");
  if ((s.spellAttack as unknown[] | undefined)?.length) setters.spellAttack = set("true");
  return base(ftId("SPELL", s.name, s.source), s.name, "Spell", srcName(ctx, s.source), {
    supports: [...new Set<string>(classes)],
    setters,
    description: entriesHtml(s.entries) + entriesHtml(s.entriesHigherLevel),
  });
}

const cost = (cp: number | undefined): SetterValue | undefined => {
  if (!cp) return undefined;
  if (cp >= 100) return set(String(cp / 100), { currency: "gp" });
  if (cp >= 10) return set(String(cp / 10), { currency: "sp" });
  return set(String(cp), { currency: "cp" });
};

/**
 * An item's kind, in the words Aurora's content uses for it ("Tools", "Mounts & Vehicles", "Potions"), from 5e.tools'
 * own item type. Before, everything that was not a weapon, armor or magic was "Adventuring Gear", and every magic
 * item "Magic Items", so nothing could sort items by kind on 5e.tools content (the shop's shelves, Chris 2026-11-23).
 */
const ITEM_KIND: Record<string, string> = {
  AT: "Tools",
  T: "Tools",
  GS: "Tools",
  INS: "Musical Instruments",
  SCF: "Spellcasting Focus",
  MNT: "Mounts & Vehicles",
  VEH: "Mounts & Vehicles",
  SHP: "Mounts & Vehicles",
  AIR: "Mounts & Vehicles",
  SPC: "Mounts & Vehicles",
  TAH: "Mounts & Vehicles",
  TG: "Trade Goods",
  TB: "Trade Goods",
  $: "Treasure",
  $A: "Treasure",
  $C: "Treasure",
  $G: "Treasure",
  EXP: "Explosives",
  A: "Ammunition",
  AF: "Ammunition",
  FD: "Food & Drink",
  P: "Potions",
  SC: "Scrolls",
  RG: "Rings",
  WD: "Wands",
  RD: "Rods",
};
function itemCategory(m: J, t: string, weapon: boolean, armor: boolean, magic: boolean): string {
  if (weapon) return "Weapons";
  if (armor) return "Armor";
  if (m.poison) return "Poison";
  // Its own type first: a bundle of arrows lists its contents too, and is ammunition, not a pack.
  if (ITEM_KIND[t]) return ITEM_KIND[t];
  // A pack by name: a bag of ball bearings lists its contents too, and is gear.
  if (m.packContents && /\bpack\b/i.test(String(m.name))) return "Equipment Packs";
  if (magic) return m.staff ? "Staffs" : m.wondrous ? "Wondrous Items" : "Magic Items";
  return "Adventuring Gear";
}

function convertItem(raw: J, ctx: Ctx): AElement | null {
  if (!raw.name) return null;
  const i = withItemEntries(raw, ctx);
  // Magic variants and many entries reuse a base item for their weapon or armor statistics.
  const b: J = i.baseItem ? (ctx.baseItems.get(String(i.baseItem).toLowerCase()) ?? {}) : {};
  const m: J = { ...b, ...i };
  const t = String(m.type ?? "").split("|")[0];
  const weapon = t === "M" || t === "R" || !!m.weaponCategory || !!m.weapon;
  const armor = ["LA", "MA", "HA", "S"].includes(t);
  const magic =
    m.rarity &&
    m.rarity !== "none" &&
    m.rarity !== "unknown" &&
    !(!i.baseItem && (weapon || armor) && m.source === (b.source ?? m.source) && !i.reqAttune && !i.bonusWeapon && !i.bonusAc);
  const type = weapon ? "Weapon" : armor ? "Armor" : magic ? "Magic Item" : "Item";
  const setters: Record<string, SetterValue> = {
    category: set(itemCategory(m, t, weapon, armor, !!magic)),
  };
  const rules: ARule[] = [];
  // Futuristic technology (5e.tools' "age": laser rifles, powered armor) is "scifi" and renaissance or modern technology
  // (pistols, muskets, revolvers, rifles, modern vehicles) is "modern", each for its own global filter; a magic item
  // built on one ("+1 Laser Rifle") takes its base item's age.
  const supports: string[] = /^futuristic$/i.test(String(m.age ?? ""))
    ? ["scifi"]
    : /^(modern|renaissance)$/i.test(String(m.age ?? ""))
      ? ["modern"]
      : [];
  // Something that holds other things (a backpack, a pouch, a bag of holding), for "Kept in" in the inventory.
  // Only one that holds gear: a weight, or a volume of half a cubic foot or more (a bucket, a barrel). A liquid's small
  // measure (a waterskin, a flask, a vial) holds no gear; a quiver or a scroll case holds only what it is made for (C7.3).
  const holdsCap = m.containerCapacity as { weight?: number[]; volume?: number[]; item?: Record<string, number>[] } | undefined;
  if (holdsCap) {
    if (holdsCap.weight?.length || Math.max(0, ...(holdsCap.volume ?? [])) >= 0.5) supports.push("container");
    else if (holdsCap.item?.length) {
      supports.push("container-for");
      setters.holds = set(
        [...new Set(holdsCap.item.flatMap((g) => Object.keys(g).map((k) => k.split("|")[0].replace(/\s*\(.*\)$/, ""))))].join("; "),
      );
    }
  }
  // A spellcasting focus is filed in its group, as Aurora files it (C7.7: "an arcane focus" in starting gear offers them).
  const scf = ({ arcane: "Arcane Focus", druid: "Druidic Focus", holy: "Holy Symbol" } as Record<string, string>)[String(m.scfType ?? "")];
  if (scf) setters.container = set(scf);
  if (m.weight !== undefined) setters.weight = set(`${m.weight} lb.`, { lb: String(m.weight) });
  // A magic item without a price of its own keeps its base item's as "base cost" (a +1 Longsword is not 15 gp); the
  // shop prices it by rarity on top when the character uses rarity prices, as Plutonium does (src/aurora/shop.ts).
  const ownless = magic && i.value == null && b.value != null;
  const c = cost(ownless ? undefined : m.value);
  if (c) setters.cost = c;
  const bc = ownless ? cost(b.value) : undefined;
  if (bc) setters["base cost"] = bc;
  if (magic && (m.miscTags ?? []).includes("CNS")) setters.consumable = set("true");
  // Every item with a real rarity keeps it, the common magic weapons too (a Staff of Adornment is not a plain staff:
  // starting gear's "any simple weapon" offered it, Chris 2026-10-29).
  if (magic || (m.rarity && m.rarity !== "none" && m.rarity !== "unknown"))
    setters.rarity = set(`${cap(String(m.rarity))}${m.reqAttune ? " (requires attunement)" : ""}`);
  if (weapon) {
    if (m.dmg1) setters.damage = set(String(m.dmg1), { type: DMG[m.dmgType] ?? "" });
    if (m.dmg2) setters.versatile = set(String(m.dmg2));
    // A property can be an object with a note: {uid: "2H|XPHB", note: "unless mounted"} (the 2024 Lance).
    const props = ((m.property as unknown[]) ?? [])
      .map((p) => String(typeof p === "string" ? p : ((p as J)?.uid ?? "")).split("|")[0])
      .filter(Boolean);
    for (const p of props) supports.push(PROP[p] ?? p.toLowerCase());
    if (t === "R" || props.includes("A")) supports.push("ranged");
    const cat = m.weaponCategory === "martial" ? "MARTIAL" : "SIMPLE";
    const kind = weaponKind(m, i.baseItem ? b : undefined);
    if (kind !== m.name) setters["weapon kind"] = set(kind);
    supports.push(cat.toLowerCase());
    // A firearm is also covered by training with firearms as a kind (Gunner's "firearms": true), as Plutonium reads
    // it: one of the kinds beside simple and martial. Without it a Gunner was "not proficient" with every firearm.
    setters.proficiency = set(
      `ID_5ET_PROF_WEAPON_${cat},${ftId("PROF_WEAPON", kind, "ALL")}${m.firearm ? ",ID_5ET_PROF_WEAPON_FIREARMS" : ""}`,
    );
    setters.slot = set(props.includes("2H") ? "twohand" : "onehand");
    if (m.range) setters.range = set(String(m.range));
    // The 2024 mastery property ("Topple|XPHB"), in the id the sheet reads masteries by.
    for (const ms of (m.mastery as string[]) ?? [])
      supports.push(
        `ID_WOTC_PHB24_WEAPON_PROPERTY_${String(ms)
          .split("|")[0]
          .toUpperCase()
          .replace(/[^A-Z]+/g, "_")}`,
      );
    if (m.bonusWeapon) setters.attackBonus = set(String(parseInt(m.bonusWeapon, 10) || 0));
    if (m.bonusWeaponDamage || m.bonusWeapon) setters.damageBonus = set(String(parseInt(m.bonusWeaponDamage ?? m.bonusWeapon, 10) || 0));
  }
  if (armor) {
    const kind = t === "LA" ? "Light" : t === "MA" ? "Medium" : t === "HA" ? "Heavy" : "Shield";
    setters.armor = set(kind);
    setters.armorClass = set(t === "S" ? `+${m.ac ?? 2}` : String(m.ac ?? ""));
    setters.slot = set(t === "S" ? "onehand,secondary" : "body");
    // "If the armor normally imposes disadvantage on Dexterity (Stealth) checks or has a Strength requirement, the
    // mithral version of the armor doesn't" (DMG 2014 p.182; DMG 2024 p.279). The 2014 variant's data says so
    // (strength null, stealth false); the 2024 one's does not, and its armor kept both (audit 2026-12-24).
    if (
      /normally imposes disadvantage on dexterity \([^)]*stealth[^)]*\) checks or has a strength requirement, the \w+ version of the armor doesn['’]t/i.test(
        JSON.stringify(m.entries ?? ""),
      )
    ) {
      delete m.strength;
      delete m.stealth;
    }
    if (m.strength) setters.strength = set(String(m.strength));
    // Heavy armor without its Strength costs 10 feet of speed (PHB), unless a feature says otherwise (the Dwarf's speed
    // "is not reduced by wearing heavy armor"), as Aurora's armor states it. Without it a 5e.tools Paladin with
    // Strength 8 in chain mail moved 30 feet, not 20.
    if (m.strength)
      rules.push({
        kind: "stat",
        name: "speed",
        value: "-10",
        bonus: "armor",
        requirements: `!([str:${parseInt(String(m.strength), 10) || 0}]||${IGNORE_ARMOR_STRENGTH})`,
      } as ARule);
    if (m.stealth) setters.stealth = set("Disadvantage");
    if (t === "S") rules.push({ kind: "stat", name: "ac:shield", value: String(m.ac ?? 2), bonus: "shield" });
    else if (m.ac) rules.push({ kind: "stat", name: "ac:armored:armor", value: String(m.ac), bonus: "armor" });
  }
  // Magic bonuses that apply while the item is worn or wielded.
  const bonus = (v: unknown) => (typeof v === "string" ? parseInt(v, 10) || 0 : Number(v) || 0);
  // Each item's own bonus: different items add up (a Ring and a Cloak of Protection, +1 armor and a +1 shield), and
  // only two of the same item do not (DMG 2014 p.252 "Combining Game Effects"; PHB 2024, the same-name rule). All of
  // them shared one group before, so only the highest counted. The condition the item's text puts on its bonus
  // ("if you are wearing no armor and using no shield") is added by applyItemConditions.
  const own = `item ${String(i.name)
    .replace(/^[+-]\d+\s*/, "")
    .toLowerCase()}`;
  if (m.bonusAc) rules.push({ kind: "stat", name: "ac:misc", value: String(bonus(m.bonusAc)), bonus: own });
  if (m.bonusSavingThrow)
    for (const a of Object.values(ABIL))
      rules.push({ kind: "stat", name: `${a}:save:misc`, value: String(bonus(m.bonusSavingThrow)), bonus: own });
  if (m.bonusSpellAttack) rules.push({ kind: "stat", name: "spellcasting:attack", value: String(bonus(m.bonusSpellAttack)), bonus: own }); // the name Aurora content and the engine use
  if (m.bonusSpellSaveDc) rules.push({ kind: "stat", name: "spellcasting:dc", value: String(bonus(m.bonusSpellSaveDc)), bonus: own });
  // Charges, as Aurora's items keep them, and how they come back.
  if (m.charges !== undefined) setters.charges = set(plainWords(String(m.charges)));
  if (m.recharge) setters.recharge = set(`${m.recharge}${m.rechargeAmount ? ` (${stripTags(String(m.rechargeAmount))})` : ""}`);
  // Who may attune: any one of the tags (a class, any spellcaster); in the requirement syntax the checker reads.
  const attune = ((m.reqAttuneTags as J[]) ?? [])
    .map((t) => (t.class ? `[level:${String(t.class).split("|")[0].toLowerCase()}:1]` : t.spellcasting ? "[type:spell]" : ""))
    .filter(Boolean);
  if (attune.length) setters["attune requirements"] = set(attune.length > 1 ? `(${attune.join("||")})` : attune[0]);
  if (m.critThreshold) setters.critRange = set(String(m.critThreshold));
  if (m.dexterityMax !== undefined && m.dexterityMax !== null) setters["dexterity max"] = set(String(m.dexterityMax));

  if (m.bonusWeaponAttack)
    setters.attackBonus = set(String((parseInt(setters.attackBonus?.value ?? "0", 10) || 0) + bonus(m.bonusWeaponAttack)));
  if (m.bonusProficiencyBonus) rules.push({ kind: "stat", name: "proficiency", value: String(bonus(m.bonusProficiencyBonus)), bonus: own });
  // A bonus to every ability check: every skill, and initiative (a Dexterity check).
  if (m.bonusAbilityCheck)
    for (const sk of [...SKILLS, "initiative"])
      rules.push({
        kind: "stat",
        name: sk === "initiative" ? "initiative" : `${sk}:misc`,
        value: String(bonus(m.bonusAbilityCheck)),
        bonus: own,
      });
  // Speeds an item sets or adds: {static: {fly: 30}}, {bonus: {"*": 5}}, {equal: {fly: "walk"}}.
  const sp = m.modifySpeed as J | undefined;
  if (sp) {
    // A speed the item sets ("your walking speed becomes 30 feet, unless your walking speed is higher"; "you have a
    // swimming speed of 40 feet"): the higher of it and the character's own, in the species' own group. In a group of
    // its own it was added on top: a Human in Boots of Striding and Springing walked 60 feet.
    for (const [mode, v] of Object.entries((sp.static as J) ?? {}))
      rules.push({ kind: "stat", name: mode === "walk" ? "innate speed" : `innate speed:${mode}`, value: String(v), bonus: "base" });
    // A bonus to "speed" is one to every speed the wearer has: it gives none they lack, and a speed equal to walking
    // has it already (stats.ts reads "innate speed:X:misc" so).
    for (const [mode, v] of Object.entries((sp.bonus as J) ?? {}))
      for (const md of mode === "*" ? ["walk", "climb", "fly", "swim", "burrow"] : [mode])
        rules.push({ kind: "stat", name: md === "walk" ? "speed:misc" : `innate speed:${md}:misc`, value: String(v), bonus: own });
    for (const [mode, v] of Object.entries((sp.equal as J) ?? {}))
      if (v === "walk") rules.push({ kind: "stat", name: `innate speed:${mode}`, value: "speed", bonus: "base" });
  }
  if (m.ability && typeof m.ability === "object") {
    for (const [k, v] of Object.entries(m.ability.static ?? {}))
      rules.push({ kind: "stat", name: `${abilFull(k)}:score:set`, value: String(v) });
    for (const [k, v] of Object.entries(m.ability))
      if (k in ABIL && typeof v === "number") rules.push({ kind: "stat", name: abilFull(k), value: String(v) });
  }
  // The spells an item lets its wearer cast, listed with the item (casting them uses the item's own rules).
  const attached = m.attachedSpells as J | string[] | undefined;
  const spellNames = Array.isArray(attached)
    ? attached
    : attached
      ? Object.values(attached).flatMap((x) => (Array.isArray(x) ? x : Object.values(x as J).flat()))
      : [];
  const desc =
    (entriesHtml(m.entries) || (m.type ? "" : "")) +
    (spellNames.length
      ? `<p><b>Spells:</b> ${esc(spellNames.map((x) => titleCase(plainName(String(x).split("|")[0].split("#")[0]))).join(", "))}</p>`
      : "");
  if (m.resist || m.immune || m.conditionImmune || m.vulnerable)
    (ctx.itemDefenses ??= new Map()).set(ftId("ITEM", i.name, i.source ?? m.source), {
      resist: m.resist,
      immune: m.immune,
      conditionImmune: m.conditionImmune,
      vulnerable: m.vulnerable,
    });
  // What is put in it weighs nothing on its bearer (a Bag of Holding, a Quiver of Ehlonna), by the data's own flag.
  if (m.containerCapacity?.weightless) setters.weightless = set("true");
  return base(ftId("ITEM", i.name, i.source ?? m.source), i.name, type, srcName(ctx, i.source ?? m.source), {
    supports,
    setters,
    rules,
    description: desc,
  });
}

/** A 5e.tools spell choice's filter ("level=1|class=Cleric|components & miscellaneous=ritual") as a supports filter. */
function spellChooseSupports(choose: string): string {
  const crit = Object.fromEntries(
    choose
      .split("|")
      .map((p) => p.split("="))
      .filter((p) => p.length === 2)
      .map(([k, v]) => [k.trim().toLowerCase(), v]),
  ) as Record<string, string>;
  // 5e.tools separates alternatives with ";" (class=Cleric;Wizard); the filter syntax here uses "||".
  const anyOf = (v?: string) =>
    v
      ? v.includes(";")
        ? `(${v
            .split(";")
            .map((x) => x.trim())
            .filter(Boolean)
            .join("||")})`
        : v.trim()
      : "";
  const school = crit.school
    ? crit.school
        .split(";")
        .map((x) => SCHOOL[x.trim().toUpperCase()] ?? x)
        .join(";")
    : "";
  // "components & miscellaneous=ritual" (Ritual Caster, Magic Initiate's rituals): spells that are rituals, or
  // concentration spells; the registry offers both as tags.
  const misc = (crit["components & miscellaneous"] ?? "")
    .split(";")
    .map((x) => x.trim().toLowerCase())
    .filter((x) => x === "ritual" || x === "concentration");
  const parts = [anyOf(crit.class), anyOf(crit.level), anyOf(school), ...misc].filter(Boolean) as string[];
  return parts.join(", ") || "0";
}

/**
 * A feat's tag for the choices that offer feats. One written for a single class's feature (PHB 2024: Blessed Warrior
 * and Druidic Warrior, categories "FS:P" and "FS:R", options of the Paladin's and the Ranger's level 2 Fighting
 * Style) is no feat a level's "Ability Score Improvement or feat" offers: only that feature's own choice names it.
 */
const featTag = (f: J): string => (/^[A-Z]+:[A-Z]+$/.test(String(f.category ?? "")) ? "5et feat of a class" : "5et feat");

/** Feats like Magic Initiate offer one variant per spell list; each becomes its own feat. */
function featVariants(f: J, ctx: Ctx, out: AElement[]): boolean {
  const adds = (f.additionalSpells as J[] | undefined) ?? [];
  const groups = adds.filter((a) => /spells$/i.test(String(a.name ?? "")) && (a.known?._ || a.innate?._));
  if (groups.length < 2) return false;
  for (const g of groups) {
    const list = String(g.name).replace(/\s*spells$/i, "");
    const rules: ARule[] = [];
    // A chosen ability (Intelligence, Wisdom or Charisma): its first is the default until the player picks.
    const ability = Array.isArray(g.ability?.choose) ? g.ability.choose[0] : g.ability;
    rules.push(...castingAbilityChoice(g.ability, `${f.name} (${list})`, f.source, out));
    const known = (g.known?._ as J[]) ?? [];
    for (const k of known)
      if (k.choose)
        rules.push({
          kind: "select",
          type: "Spell",
          name: `${list} cantrip`,
          supports: typeof k.choose === "string" ? spellChooseSupports(k.choose) : `${list}, 0`,
          number: k.count ?? 1,
          spellcasting: `${f.name} (${list})`,
        });
    // "daily": {"1": [...]}: each of these once a long rest without a slot. The count stays with the spell.
    const inn = Object.entries((g.innate?._?.daily ?? {}) as Record<string, J[]>).flatMap(([times, list]) =>
      list.map((k) => ({ ...(typeof k === "object" ? k : { name: k }), times: parseInt(times, 10) || 1 }) as J),
    );
    for (const k of inn)
      if (k.choose)
        // The data's own filter and count: the 2014 Ritual Caster's two 1st-level rituals (it asked one spell of any
        // kind, found 2026-11-17). The choice keeps its name, so picks saved under it keep their place.
        rules.push({
          kind: "select",
          type: "Spell",
          name: `${list} level 1 spell`,
          supports: typeof k.choose === "string" ? spellChooseSupports(k.choose) : `${list}, 1`,
          number: k.count ?? 1,
          spellcasting: `${f.name} (${list})`,
          uses: `${k.times}/Long Rest`,
        });
    const name = `${f.name} (${list})`;
    const html = entriesHtml(f.entries);
    out.push({
      // Each version keeps the feat's prerequisite (2014 Ritual Caster and Spell Sniper had none).
      ...base(ftId("FEAT", name, f.source), name, "Feat", srcName(ctx, f.source), {
        supports: [featTag(f), ...(f.category ? [`category ${f.category}`] : [])],
        // The versions are one feat, had once (PHB 2014 p.165), unless the feat may be taken again (the 2024 Magic
        // Initiate, "a different spell list each time": then each version is).
        ...(repeatableFeat(f) ? {} : { setters: { [ONE_FEAT]: set(ftId("FEAT", f.name, f.source)) } }),
        rules,
        requirements: prerequisiteOf(f.prerequisite as J[] | undefined, out),
        description: html,
        sheet: { display: true, descriptions: [{ text: html }] },
      }),
      spellcasting: {
        name: `${f.name} (${list})`,
        ability: ability ? cap(abilFull(ability)) : "Intelligence",
        prepare: false,
        list: [list],
        extendLists: [],
      },
    });
  }
  return true;
}

/**
 * A feat's prerequisites as a requirement string. 5e.tools' list is "any one of these" (2024 Grappler: Strength 13 or
 * Dexterity 13, each written with its level), and everything inside one entry is needed. What names another element waits
 * as a token until all are converted (resolvePrerequisites). What depends on the game world (campaign, "other") is
 * left to the text, as Plutonium shows it.
 */
function prerequisiteOf(list: J[] | undefined, out: AElement[]): string | undefined {
  const any = (xs: string[]) => (xs.length > 1 ? `(${xs.join("||")})` : xs[0]);
  const alternatives: string[] = [];
  for (const p of list ?? []) {
    const all: string[] = [];
    const ab = p.ability as J[] | undefined;
    if (ab)
      all.push(
        any(
          ab.map((o) => {
            const e = Object.entries(o).map(([k, v]) => `[${k}:${v}]`);
            return e.length > 1 ? `(${e.join(",")})` : e[0];
          }),
        ),
      );
    // A level of a class ("level 5+ Warlock", an invocation's) is that class's: without its name Eldritch Adept and
    // Initiate of High Sorcery counted every level the character has, and a Fighter 11 / Warlock 1 did too.
    if (p.level) {
      const cls = typeof p.level === "object" ? String(p.level.class?.name ?? "").toLowerCase() : "";
      all.push(`[level:${cls ? `${cls}:` : ""}${typeof p.level === "object" ? p.level.level : p.level}]`);
    }
    if (p.feat)
      all.push(
        any(
          (p.feat as string[]).map((x) => {
            const [name, , shown] = String(x).split("|");
            // One option of a feat ("strike of the giants|BGG|strike of the giants (fire strike)": Ember of the Fire
            // Giant asks Strike of the Giants with Fire Strike chosen in it) is that feat's choice, not a feat's name.
            const option = /^(.*?)\s*\((.+)\)$/.exec(shown ?? "");
            if (option && slug(option[1]) === slug(name)) return `@featopt:${slug(name)}:${slug(option[2])}`;
            return `@feat:${slug(shown ?? name)}`;
          }),
        ),
      );
    if (p.race)
      all.push(
        any(
          (p.race as J[]).map((x) => {
            if (/^small race$/i.test(x.name)) return "ID_5ET_SIZE_SMALL";
            // "Vampire (Ixalan)" is the Vampire of Ixalan: the species with that subrace, as "gnome" with "deep" is.
            const within = x.subrace ? null : /^(.*?)\s*\((.+)\)$/.exec(String(x.name));
            const sub = x.subrace ?? within?.[2];
            return `@race:${slug(within ? within[1] : x.name)}${sub ? `:${slug(sub)}` : ""}`;
          }),
        ),
      );
    if (p.background) all.push(any((p.background as J[]).map((x) => `@background:${slug(x.name)}`)));
    if (p.feature) all.push(any((p.feature as string[]).map((x) => `@feature:${slug(x)}`)));
    // An option's own kinds (invocations, disciplines): a pact ("Blade"; in the 2024 rules the pact is an invocation
    // itself, named in full), another option, a spell known ("eldritch blast#c"; "hex/curse#x" and a choice by
    // description are left to the text; "a Warlock cantrip that deals damage" is read below).
    if (p.pact) all.push(`@option:${slug(`Pact of the ${p.pact}`)}`);
    if (p.optionalfeature) all.push(any((p.optionalfeature as string[]).map((x) => `@option:${slug(String(x).split("|")[0])}`)));
    if (Array.isArray(p.spell)) {
      const named = (p.spell as unknown[]).filter((x): x is string => typeof x === "string" && !/#x$/.test(x) && !x.includes("/"));
      if (named.length) all.push(any(named.map((x) => `@spell:${slug(x.split("#")[0].split("|")[0])}`)));
      // A kind of spell: {"choose": "level=0|class=Warlock"} is "a Warlock cantrip that deals damage" (2024 Agonizing
      // Blast), with "spell attack=m;r;o" one that deals it through an attack roll (Repelling Blast).
      for (const x of p.spell as unknown[]) {
        const choose = typeof x === "object" && x ? String((x as J).choose ?? "") : "";
        const cls = /(?:^|\|)class=([^|;]+)(?:\||$)/i.exec(choose)?.[1];
        if (cls && /(?:^|\|)level=0(?:\||$)/.test(choose))
          all.push(`@cantrip:${slug(cls)}${/spell attack=/i.test(choose) ? ":ATTACK" : ""}`);
      }
    }
    // A feat of a category (Potent Dragonmark), no other feat of a category (one dragonmark only), the 2019 wording
    // of the same ("No other dragonmark": then the marks were species), and "hex/curse#x": the Hex spell or a Warlock
    // feature that curses (Maddening Hex, Relentless Hex).
    if (Array.isArray(p.featCategory)) all.push(any((p.featCategory as string[]).map((c) => `@featcat:${slug(c)}`)));
    for (const c of (p.exclusiveFeatCategory as string[] | undefined) ?? []) all.push(`!@featcat:${slug(c)}`);
    if (typeof p.other === "string" && /^no other dragonmark$/i.test(p.other)) all.push("!@dragonmark:ANY");
    if (Array.isArray(p.spell) && (p.spell as unknown[]).some((x) => typeof x === "string" && /^hex\/curse#x$/i.test(x)))
      all.push("@curse:ANY");
    // An option of one class's feature (PHB 2024, Blessed Warrior: 'When Gaining the Level 2 Paladin "Fighting Style"
    // Feature'): only that class's feature opens it. Left to the text, it had no prerequisite at all and every class
    // could take it as a feat.
    const special = /^When Gaining the Level (\d+) (.+?) "(.+?)" Feature$/i.exec(String((p.otherSummary as J | undefined)?.entry ?? ""));
    if (special) all.push(`@classfeature:${slug(special[2])}:${slug(special[3])}:${special[1]}`);
    if (p.spellcasting) all.push("[type:spell]");
    if (p.spellcasting2020 || p.spellcastingFeature) all.push("(@feature:SPELLCASTING||@feature:PACT_MAGIC)");
    if (p.proficiency) {
      const ids = (p.proficiency as J[])
        .flatMap((x) => [
          ...(x.armor ? [ARMOR_IDS[String(x.armor).toLowerCase()]] : []),
          // "Proficiency with a martial weapon" (Fighting Initiate) is any one of them, by name or as the group;
          // "weaponGroup" (Strike of the Giants) is the group.
          ...(x.weapon
            ? [/^(simple|martial)$/i.test(String(x.weapon)) ? `@weaponof:${slug(x.weapon)}` : weaponId(String(x.weapon).toLowerCase(), out)]
            : []),
          ...(x.weaponGroup ? [weaponId(String(x.weaponGroup).toLowerCase(), out)] : []),
        ])
        .filter((x): x is string => !!x);
      if (ids.length) all.push(any(ids));
    }
    if (all.length) alternatives.push(all.length > 1 ? `(${all.join(",")})` : all[0]);
    // An entry with nothing we can check (only a campaign) is met.
    else return undefined;
  }
  return alternatives.length ? any(alternatives) : undefined;
}

/**
 * The tokens prerequisiteOf left, as the ids of what now exists. What names nothing cannot be had, so it is not met:
 * read as met, Ember of the Fire Giant was open without Strike of the Giants and Vampiric Exultation to a Human
 * (audit 2026-12, finding 49). With every book loaded each token names something.
 */
function resolvePrerequisites(out: AElement[]): void {
  const byKind = new Map<string, Map<string, string[]>>();
  const add = (kind: string, key: string, id: string) => {
    if (!byKind.has(kind)) byKind.set(kind, new Map());
    const m = byKind.get(kind)!;
    if (!m.has(key)) m.set(key, []);
    m.get(key)!.push(id);
  };
  const byId = new Map(out.map((e) => [e.id, e]));
  const byTag = new Map<string, AElement[]>();
  for (const e of out) for (const t of e.supports) (byTag.get(t) ?? byTag.set(t, []).get(t)!).push(e);
  // A species' subraces and versions (the 2024 lineages), by the species they belong to.
  const under: { id: string; parent: string; words: string }[] = [];
  for (const e of out) {
    const key = slug(e.name.replace(/\s*\(.*\)$/, ""));
    if (e.type === "Feat") {
      add("feat", slug(e.name), e.id);
      add("feat", key, e.id);
      // What the feat lets its taker choose, by the feat's name and the option's ("Strike of the Giants", "Fire
      // Strike"; "Initiate of High Sorcery: Nuitari" is the set named after the feat).
      for (const r of e.rules) {
        if (r.kind !== "select") continue;
        const options = /^ID_[A-Z0-9_]+(?:\|ID_[A-Z0-9_]+)*$/.test(r.supports)
          ? r.supports.split("|").map((id) => byId.get(id))
          : (byTag.get(r.supports) ?? []).filter((o) => o.type === r.type);
        for (const o of options)
          if (o)
            add("featopt", `${slug(e.name)}:${slug(o.name.startsWith(`${e.name}: `) ? o.name.slice(e.name.length + 2) : o.name)}`, o.id);
      }
    }
    const parent = e.supports.map((t) => /^5et (?:subrace|version) of (.+)$/.exec(t)?.[1]).find(Boolean);
    if (parent) under.push({ id: e.id, parent, words: `_${slug(e.name)}_` });
    if (e.type === "Race" || e.type === "Sub Race") {
      add("race", key, e.id);
      const sub = /\((.+)\)$/.exec(e.name)?.[1];
      if (sub) add("race", `${key}:${slug(sub)}`, e.id);
      // A species the books count as another for prerequisites (MPMM Duergar: "You are also considered a dwarf for
      // any prerequisite or effect that requires you to be a dwarf"; the data's creatureTypeTags).
      for (const t of e.supports) {
        const as = /^5et counts as (.+)$/.exec(t)?.[1];
        if (as) add("race", slug(as), e.id);
      }
    }
    if (e.type === "Background") add("background", key, e.id);
    if (e.type === "Class Feature" || e.type === "Archetype Feature") add("feature", key, e.id);
    if (e.type === "Optional Feature" || e.type === "Class Feature Option" || e.type === "Class Feature") add("option", slug(e.name), e.id);
    if (e.type === "Spell") add("spell", slug(e.name), e.id);
    if (e.type === "Feat")
      for (const t of e.supports) {
        const c = /^category (.+)$/.exec(t)?.[1];
        if (c) add("featcat", slug(c), e.id);
        if (c === "D") add("dragonmark", "ANY", e.id);
      }
    if ((e.type === "Race" || e.type === "Sub Race") && /\bMark of\b/.test(e.name)) add("dragonmark", "ANY", e.id);
    if (
      (e.type === "Spell" && e.name === "Hex") ||
      (e.type === "Archetype Feature" && /^Hexblade's Curse$/.test(e.name)) ||
      (e.type === "Optional Feature" && e.name === "Sign of Ill Omen")
    )
      add("curse", "ANY", e.id);
    // A class's cantrips that deal damage, and those that deal it through a spell attack, as the data tags them
    // (the text alone missed Magic Stone and the 2024 True Strike, and Booming Blade's attack).
    if (e.type === "Spell" && e.setters.level?.value === "0" && e.setters.dealsDamage?.value === "true")
      for (const c of e.supports) {
        add("cantrip", slug(c), e.id);
        if (e.setters.spellAttack?.value === "true") add("cantrip", `${slug(c)}:ATTACK`, e.id);
      }
  }
  // Condition immunities are granted as markers (Boon of Poison Mastery, Blackrazor), and had no element to point at.
  const made = new Set<string>();
  for (const e of [...out])
    for (const r of e.rules) {
      const m = r.kind === "grant" ? /^ID_INTERNAL_CONDITION_CONDITION_IMMUNITY_([A-Z_]+)$/.exec(r.id ?? "") : null;
      if (!m || made.has(m[0])) continue;
      made.add(m[0]);
      if (!out.some((o) => o.id === m[0]))
        out.push(
          base(m[0], `${cap(m[1].toLowerCase())} immunity`, "Condition", "5etools", {
            compendiumHidden: true,
            description: `<p>Immune to ${m[1].toLowerCase()}.</p>`,
          }),
        );
    }
  const resolved = (asked: string, e: AElement): string => {
    // What must not be had: every other of the kind, never the element itself; nothing of the kind, nothing asked.
    const req = asked.replace(/!@(featcat|dragonmark):([A-Z0-9_:]+)/g, (_, kind: string, key: string) => {
      const ids = [...new Set(byKind.get(kind)?.get(key) ?? [])].filter((x) => x !== e.id);
      return ids.length ? `!(${ids.join("||")})` : "[level:0]";
    });
    return req.replace(
      /@(featopt|feat|race|background|feature|option|spell|cantrip|featcat|curse|classfeature|weaponof):([A-Z0-9_:]+)/g,
      (_, kind: string, key: string) => {
        let ids = byKind.get(kind)?.get(key);
        if (kind === "race" && key.includes(":")) {
          // "gnome" with "deep": the species named "Gnome (Deep)", the Gnome's subrace or lineage of that name (the
          // "Deep Gnome" of Mordenkainen's Tome of Foes, the Sword Coast's "Deep/Svirfneblin Gnome"), and the species
          // of its own named "Deep Gnome" (Monsters of the Multiverse). Only the first was read, and that one is a
          // Dungeon Master's Guide NPC option no player has, so no character could take Svirfneblin Magic.
          const [race, sub] = key.split(":");
          const parents = new Set(byKind.get("race")?.get(race) ?? []);
          ids = [
            ...(ids ?? []),
            ...under.filter((u) => parents.has(u.parent) && u.words.includes(`_${sub}_`)).map((u) => u.id),
            ...(byKind.get("race")?.get(`${sub}_${race}`) ?? []),
            // Not a subrace whose name only holds both words: a half-elf of drow descent is no elf, and the books name
            // half-elves apart where they qualify (XGE, Elven Accuracy: "Elf or half-elf").
          ];
        }
        if (kind === "weaponof")
          ids = [
            `ID_5ET_PROF_WEAPON_${key}`,
            ...["weapon", "trained"].flatMap((t) => (byTag.get(`5et ${t} ${key.toLowerCase()}`) ?? []).map((x) => x.id)),
            // Every firearm of the Dungeon Master's Guide is a martial weapon.
            ...(key === "MARTIAL" && byId.has("ID_5ET_PROF_WEAPON_FIREARMS") ? ["ID_5ET_PROF_WEAPON_FIREARMS"] : []),
          ];
        if (kind === "classfeature") {
          // The feature of that class and level, in the feat's own book when it has one there.
          const [cls, feature, level] = key.split(":");
          const own = new RegExp(`^ID_5ET_CF_([A-Z0-9]+)_${cls}_${feature}_${level}$`);
          const book = /^ID_5ET_[A-Z]+_([A-Z0-9]+)_/.exec(e.id)?.[1];
          const all = out.filter((o) => o.type === "Class Feature" && own.test(o.id)).map((o) => o.id);
          const same = all.filter((id) => own.exec(id)?.[1] === book);
          ids = same.length ? same : all;
        }
        const unique = [...new Set(ids ?? [])];
        return unique.length ? (unique.length > 1 ? `(${unique.join("||")})` : unique[0]) : `ID_5ET_UNMET_${key.replace(/:/g, "_")}`;
      },
    );
  };
  for (const e of out) {
    if (e.requirements?.includes("@")) e.requirements = resolved(e.requirements, e);
    // What an item gives to one species only is asked on the rule, not on the item (itemText.ts).
    if (e.rules.some((r) => "requirements" in r && r.requirements?.includes("@race:")))
      e.rules = e.rules.map((r) =>
        "requirements" in r && r.requirements?.includes("@race:") ? { ...r, requirements: resolved(r.requirements, e) } : r,
      );
  }
}

/**
 * A feat the rules let a character take again: the data's flag, or the feat's own sentence where the data has none
 * (PHB 2014 p.166, Elemental Adept: "You can select this feat multiple times. Each time you do so, you must choose a
 * different damage type"; only its 2024 version is flagged, so a second Elemental Adept was refused). Not "no more
 * than once per turn" (Ember of the Fire Giant), which limits a use.
 */
const repeatableFeat = (f: J): boolean =>
  !!f.repeatable || /you can (?:select|take) this feat (?:multiple times|more than once)/i.test(JSON.stringify(f.entries ?? []));

function convertFeat(f: J, ctx: Ctx, out: AElement[]): AElement {
  let reqs = prerequisiteOf(f.prerequisite as J[] | undefined, out);
  const afterAll: ARule[] = [];
  const rules = [
    ...abilityRules(f.ability, f.name, { out, idBase: ftId("FEAT", f.name, f.source), after: afterAll }),
    ...trainingRules(f, f.name, out, ctx, ftId("FEAT", f.name, f.source)),
    ...defenseRules(f),
  ];
  const spells = additionalSpellRules(f.additionalSpells, f.name, f.source, out);
  rules.push(...tableSpellChoices(f, spells.rules));
  rules.push(...addedToClassLists(f.additionalSpells, f.name, ftId("FEAT", f.name, f.source), f.source, ctx, out));
  // The options a feat teaches (Martial Adept's maneuvers, Metamagic Adept's options, Fighting Initiate's style).
  rules.push(...optionalFeatureRules(f, rules));
  rules.push(...proseChoiceRules(f, ftId("FEAT", f.name, f.source), undefined, ctx, out));
  rules.push(...afterAll);
  // One ability for both parts (Resilient, both Player's Handbooks: "Increase the chosen ability score by 1 ... You
  // gain saving throw proficiency with the chosen ability"): the saving throw is the one of the ability raised. As two
  // free choices, +1 Wisdom went with the Charisma save.
  const raised = rules.find((r) => r.kind === "select" && r.type === "Ability Score Improvement" && /^5et asi one\b/.test(r.supports));
  const save = rules.find((r) => r.kind === "select" && r.type === "Proficiency" && /^ID_5ET_SAVE_/.test(r.supports));
  if (raised?.kind === "select" && save?.kind === "select" && /\bchosen ability\b/i.test(JSON.stringify([f.entries, f.ability])))
    save.sameAbilityAs = raised.name;
  // PHB 2024 p.206: "Choose one ability in which you lack saving throw proficiency"; the 2014 feat has no such words.
  if (save?.kind === "select" && /\black saving throw proficiency\b/i.test(JSON.stringify([f.entries, f.ability]))) save.lacking = true;
  // "From the same list you selected for the Magic Initiate feat's cantrips" (Magic Connoisseur): of its spell sets only
  // that list's is open, and the feat asks a Magic Initiate of one of them (the 2014 one has a Bard's list too).
  if (/same list you selected for the magic initiate feat/i.test(JSON.stringify(f.entries))) {
    const tags = rules.flatMap((r) => (r.kind === "select" && r.type === "Spell Set" ? [r.supports] : []));
    const lists = out.flatMap((e) => {
      const list = e.type === "Spell Set" && tags.some((t) => e.supports.includes(t)) ? /: (\w+) Spells$/i.exec(e.name)?.[1] : undefined;
      if (list) e.requirements = `@feat:${slug(`Magic Initiate (${list})`)}`;
      return list ? [e.requirements!] : [];
    });
    if (lists.length) reqs = reqs?.replace(/@feat:MAGIC_INITIATE\b/, `(${lists.join("||")})`);
  }
  const html = entriesHtml(f.entries);
  return base(ftId("FEAT", f.name, f.source), f.name, "Feat", srcName(ctx, f.source), {
    // A feat the rules let a character take more than once (Elemental Adept, Ability Score Improvement).
    ...(repeatableFeat(f) ? { setters: { "allow duplicate": set("true") } } : {}),
    // "The spells' spellcasting ability is the ability increased by this feat" where the data names no ability (the
    // 2024 Ritual Caster, Vampire Touched, Light Bringer): "inherit", as the data says for Fey Touched. Unread, they
    // cast with Intelligence whichever ability the feat raised (audit 2026-12, finding 55). Where no ability is stated
    // at all (Servo Crafting, Strixhaven Mascot) the same: the character's own class's ability, not Intelligence.
    spellcasting: spells.rules.length ? castingFor(f.name, spells.ability ?? "inherit") : undefined,
    supports: [featTag(f), ...(f.category ? [`category ${f.category}`] : [])],
    rules,
    requirements: reqs,
    description: html,
    sheet: { display: true, descriptions: [{ text: html }] },
  });
}

/**
 * Proficiencies a feature's text gives that 5e.tools (and Plutonium's Foundry data) keep only as text: "You gain
 * proficiency in Wisdom saving throws", "with heavy armor and smith's tools", "in the Performance skill" (Forge Domain,
 * Bladesinging, Gloom Stalker, Samurai: their Aurora twins grant these). Only sentences naming exactly what they give;
 * "one type of weapon of your choice" and "you instead gain" are left alone. A sentence followed by a fallback ("If
 * you already have this proficiency, …": Royal Envoy, Tools of the Trade, Iron Mind) is not a plain grant: what it
 * names goes to `fallbacks`, and settleFallbacks makes it the default of the element's choice.
 */
function textProficiencies(entries: unknown, out?: AElement[], fallbacks?: ARule[]): ARule[] {
  if (!out) return [];
  const all: ARule[] = [];
  const text = stripTags(JSON.stringify(entries ?? [])).replace(/\\"/g, '"');
  const TOOLS = new Set(Object.values(TOOL_KINDS).flat());
  for (const m of text.matchAll(
    /\byou (?:also )?gain proficiency (?:in|with) (.+?)(?:\.|,? (?:and you|if|but|while|when|which)\b|"|$)/gi,
  )) {
    const fallback = /^\s*if you (?:are )?already (?:have|are proficient|proficient)/i.test(text.slice(m.index! + m[0].length));
    const rules: ARule[] = fallback ? (fallbacks ?? []) : all;
    for (const raw of m[1].split(/,\s*(?:and\s+)?|\s+and\s+/)) {
      const x = raw
        .trim()
        .toLowerCase()
        .replace(/[’‘`]/g, "'")
        .replace(/^the\s+/, "");
      let r: RegExpExecArray | null;
      if ((r = /^(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throws?$/.exec(x)))
        rules.push({ kind: "grant", type: "Proficiency", id: `ID_5ET_SAVE_${slug(r[1])}` });
      else if ((r = /^(light|medium|heavy) armor$/.exec(x))) rules.push({ kind: "grant", type: "Proficiency", id: ARMOR_IDS[r[1]] });
      else if (x === "shields") rules.push({ kind: "grant", type: "Proficiency", id: ARMOR_IDS.shield });
      else if (x === "martial weapons") {
        const w = weaponId("martial", out);
        if (w) rules.push({ kind: "grant", type: "Proficiency", id: w });
      } else if ((r = /^([a-z ]+) skill$/.exec(x)) && SKILLS.includes(r[1]))
        rules.push({ kind: "grant", type: "Proficiency", id: skillIdOf(r[1]) });
      else if (TOOLS.has(x)) rules.push({ kind: "grant", type: "Proficiency", id: toolId(x, out) });
    }
  }
  return all;
}

/**
 * What a fallback sentence names (textProficiencies) is the default of the element's choice that offers it (Royal
 * Envoy: Persuasion, or another skill if the character has it). A Training Option choice with a default already says
 * so (withFallbacks); an element with no such choice gets the plain grant.
 */
function settleFallbacks(out: AElement[], fallbacks: { to: string; rule: ARule }[]): void {
  for (const f of fallbacks) {
    const el = out.find((o) => o.id === f.to);
    if (!el || f.rule.kind !== "grant") continue;
    const id = f.rule.id;
    if (el.rules.some((r) => r.kind === "select" && r.type === "Training Option" && r.default)) continue;
    const i = el.rules.findIndex((r) => r.kind === "select" && !r.default && String(r.supports).split("|").includes(id));
    if (i >= 0) el.rules[i] = { ...el.rules[i], default: id } as ARule;
    else if (!el.rules.some((r) => r.kind === "grant" && r.id === id)) el.rules.push(f.rule);
  }
}

/** Counts a text reader's yield for the list of rules read from prose (audit E2), and hands it on. */
function noted(reader: string, f: J, type: string, rules: ARule[], also = false): ARule[] {
  if (rules.length || also) note(reader, { name: String(f.name), type }, true);
  return rules;
}

function featureElement(f: J, kind: string, type: string, id: string, ctx: Ctx, hide = false, out?: AElement[]): AElement {
  const html = entriesHtml(f.entries);
  // What a use of this feature spends ("consumes": Turn Undead spends a Channel Divinity), as Plutonium links them.
  const c = f.consumes as J | undefined;
  const setters = c?.name ? { consumes: set(String(c.name), { amount: String(Number(c.amount) || 1) }) } : undefined;
  // A feature named after the creature it tags ("Steel Defender" and its {@creature steel defender|tce}) gives that
  // creature as a companion (found by name and book once all content is in: registry.ts resolveCreatureRefs).
  const fb: ARule[] = [];
  const own = [...JSON.stringify(f.entries ?? []).matchAll(/@creature ([^|}]+)(?:\|([^|}]*))?/g)].find(
    (m) => m[1].trim().toLowerCase() === String(f.name).toLowerCase(),
  );
  const rules: ARule[] = [
    ...(own
      ? [
          {
            kind: "grant",
            type: "Companion",
            id: `CREATUREREF:${own[1].trim().toLowerCase()}|${(own[2] ?? "").trim().toLowerCase()}`,
          } as ARule,
        ]
      : []),
    ...noted("proficiencies worded in entries", f, type, textProficiencies(f.entries, out, fb), fb.length > 0),
    ...creatureChoiceRules(f),
    ...familiarFormRules(f),
    ...castableSpells(f, type),
  ];
  if (ctx) for (const rule of fb) (ctx.fallbacks ??= []).push({ to: id, rule });
  return base(id, f.name, type, srcName(ctx, f.source), {
    description: html,
    sheet: { display: !hide, descriptions: [{ text: html }] },
    supports: [kind],
    rules,
    ...(setters ? { setters } : {}),
  });
}

function languageElement(l: J, ctx: Ctx): AElement {
  return base(`ID_5ET_LANGUAGE_${slug(l.name)}`, l.name, "Language", srcName(ctx, l.source ?? "PHB"), {
    supports: [...((l.types as string[] | undefined) ?? [String(l.type ?? "regional").toLowerCase()]), "5et language"],
    description: entriesHtml(l.entries),
    setters: {
      script: set(l.script ?? ""),
      speakers: set(Array.isArray(l.typicalSpeakers) ? plainWords(l.typicalSpeakers.join(", ")) : ""),
    },
  });
}

function speedRules(sp: J): ARule[] {
  const rules: ARule[] = [];
  const walk = typeof sp === "number" ? sp : sp?.walk;
  rules.push({ kind: "stat", name: "innate speed", value: String(walk ?? 30), bonus: "base" });
  if (sp && typeof sp === "object")
    for (const k of ["fly", "swim", "climb", "burrow"]) {
      const v = sp[k];
      if (v === true) rules.push({ kind: "stat", name: `innate speed:${k}`, value: "speed", bonus: "base" });
      else if (typeof v === "number") rules.push({ kind: "stat", name: `innate speed:${k}`, value: String(v), bonus: "base" });
    }
  return rules;
}

/**
 * The Dragonborn's dragon (PHB 2014 p.34; the Draconblood's and the Ravenite's, EGW p.168: "Choose one type of dragon
 * from the Draconic Ancestry table"), which sets the breath weapon's shape, save and damage. The Player's Handbook's own
 * sets the damage resistance with it: the resistance was a choice first and saved characters hold it, so there only the
 * dragons of the resistance chosen are open.
 */
function dragonChoice(e: J, id: string, out: AElement[]): ARule[] {
  const text = stripTags(JSON.stringify(e.entries ?? []));
  const table = ((e.entries ?? []) as J[]).find((x) => x?.type === "table");
  if (!table || !/choose one type of dragon from the draconic ancestry table/i.test(text)) return [];
  const resists = /breath weapon and damage resistance are determined/i.test(text);
  const ids = (table.rows as unknown[][]).map((row) => {
    const [dragon, damage, breath] = row.map(String);
    const oid = `${id}_CHOICE_${slug(`${dragon} (${damage})`)}`;
    out.push(
      base(oid, `${dragon} (${damage})`, "Training Option", "5etools", {
        compendiumHidden: true,
        description: `<p>${esc(`Breath Weapon: ${breath}, ${damage.toLowerCase()} damage.`)}</p>`,
        ...(resists ? { requirements: `ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${slug(damage)}` } : {}),
      }),
    );
    return oid;
  });
  return [{ kind: "select", type: "Training Option", name: `${e.name}: dragon`, supports: ids.join("|"), number: 1 }];
}

function traitList(
  entries: J[] | undefined,
  parentId: string,
  ctx: Ctx,
  source: string,
  out: AElement[],
  kind: string,
  type: string,
): ARule[] {
  const rules: ARule[] = [];
  for (const e of entries ?? []) {
    if (!e || typeof e !== "object" || !e.name) continue;
    const id = `${parentId}_T_${slug(e.name)}`;
    const el = featureElement({ name: e.name, source, entries: e.entries ?? [] }, kind, type, id, ctx);
    const lists: unknown[] = [];
    el.rules.push(...leveledOptionChoices({ name: e.name, source, entries: e.entries ?? [] }, id, ctx, out, lists));
    el.rules.push(...dragonChoice(e, id, out));
    // The options a trait lists are each option's own: the trait's text, for what it gives by itself, is read
    // without them. A Simic Hybrid had the swimming speed of Underwater Adaptation whichever enhancement it took.
    if (lists.length) readWithout(el, entriesHtml(((e.entries ?? []) as unknown[]).filter((x) => !lists.includes(x)) as J[]));
    out.push(el);
    rules.push({ kind: "grant", type, id });
  }
  return rules;
}

/** Versions written as a template (the Dragonborn colours: "_abstract" plus "_implementations"), one per implementation. */
function expandVersions(list: J[]): J[] {
  const out: J[] = [];
  for (const v of list) {
    if (!v?._abstract || !Array.isArray(v._implementations)) {
      out.push(v);
      continue;
    }
    for (const impl of v._implementations as J[]) {
      const vars = (impl._variables as Record<string, string>) ?? {};
      const filled = JSON.parse(JSON.stringify(v._abstract).replace(/\{\{(\w+)\}\}/g, (m, k) => vars[k] ?? m));
      const { _variables, ...rest } = impl;
      void _variables;
      // Fizban's Chromatic Dragonborn keeps its damage type among the variables, not beside them.
      const inVars = Array.isArray((vars as unknown as J).resist) ? { resist: (vars as unknown as J).resist } : {};
      out.push({ ...filled, ...inVars, ...rest });
    }
  }
  return out;
}

const DEFENSE_FIELDS = ["resist", "immune", "vulnerable", "conditionImmune"] as const;

/** Damage resistances, immunities and condition immunities, as the entries Aurora content grants for them. */
function defenseRules(r: J, owner = String(r.name ?? "")): ARule[] {
  const rules: ARule[] = [];
  const LABEL: Record<string, string> = {
    DAMAGE_RESISTANCE: "Damage resistance",
    DAMAGE_IMMUNITY: "Damage immunity",
    DAMAGE_VULNERABILITY: "Damage vulnerability",
    CONDITION_IMMUNITY: "Condition immunity",
  };
  const add = (list: unknown, kind: string) => {
    for (const x of (Array.isArray(list) ? list : []) as unknown[]) {
      if (typeof x === "string") rules.push({ kind: "grant", type: "Condition", id: `ID_INTERNAL_CONDITION_${kind}_${slug(x)}` });
      // {"choose": {"from": [...], "count": 2}}: the player picks (Boon of Energy Resistance, the Dragonborn's type).
      else if (x && typeof x === "object" && Array.isArray((x as J).choose?.from)) {
        const ids = ((x as J).choose.from as string[]).map((t) => `ID_INTERNAL_CONDITION_${kind}_${slug(t)}`);
        rules.push({
          kind: "select",
          type: "Condition",
          name: `${LABEL[kind]} (${owner})`,
          supports: ids.join("||"),
          number: Number((x as J).choose.count) || 1,
        } as ARule);
      }
    }
  };
  add(r.resist, "DAMAGE_RESISTANCE");
  add(r.immune, "DAMAGE_IMMUNITY");
  add(r.vulnerable, "DAMAGE_VULNERABILITY");
  add(r.conditionImmune, "CONDITION_IMMUNITY");
  return rules;
}

/**
 * Fields of a species' version that 5e.tools' data has and the book does not, by version and book: taken out, so the
 * species' own value holds.
 */
const VERSION_FIELD_FIXES: Record<string, string[]> = {
  // PHB 2024 p.197, Tiefling: "You have Darkvision with a range of 60 feet", for every legacy; the Fiendish Legacies
  // table gives the Abyssal one Poison resistance and its three spells only. The data has "darkvision": 120 there, and
  // an Abyssal tiefling saw 120 feet (audit 2026-12-24). Every other version's darkvision is in its own text.
  "Tiefling; Abyssal Legacy|XPHB": ["darkvision"],
};
function mendVersion(v: J, raceSource: string): J {
  const drop = VERSION_FIELD_FIXES[`${v?.name}|${v?.source ?? raceSource}`];
  if (!drop) return v;
  const mended: J = { ...v };
  for (const f of drop) delete mended[f];
  return mended;
}

/**
 * Spells a subrace's trait gives in its text and 5e.tools' data leaves out, by subrace, species and book: the parts
 * of its first "additionalSpells" entry as the book has them (null takes a part out). Found by reading every species
 * trait that names a spell against its data (audit 2026-12-24); only these two differ.
 */
const SUBRACE_SPELL_FIXES: Record<string, J> = {
  // ERLW p.50, Mark of Storm, Headwinds: "You know the gust cantrip. Starting at 3rd level, you can cast the gust of
  // wind spell once with this trait, and you regain the ability to cast it when you finish a long rest." The data
  // lists gust of wind among the Spells of the Mark only.
  "Variant; Mark of Storm|Half-Elf|ERLW": { innate: { "3": { daily: { "1": ["gust of wind"] } } } },
  // ERLW p.51, Mark of Warding, Wards and Seals: "You can cast the alarm and mage armor spells with this trait.
  // Starting at 3rd level, you can also cast the arcane lock spell with it. Once you cast any of these spells with
  // this trait, you can't cast that spell with it again until you finish a long rest." The data gave the first two
  // as known spells with no limit, and no arcane lock.
  "Mark of Warding|Dwarf|ERLW": {
    known: null,
    innate: { "1": { daily: { "1e": ["alarm", "mage armor"] } }, "3": { daily: { "1e": ["arcane lock"] } } },
  },
};
function mendSubraceSpells(s: J, raceName: string): J[] | undefined {
  const adds = s.additionalSpells as J[] | undefined;
  const fix = SUBRACE_SPELL_FIXES[`${s.name}|${raceName}|${s.source}`];
  if (!fix || !Array.isArray(adds) || !adds.length) return adds;
  const first: J = { ...adds[0] };
  for (const [k, v] of Object.entries(fix)) {
    if (v === null) delete first[k];
    else first[k] = v;
  }
  return [first, ...adds.slice(1)];
}

/**
 * A version's trait whose text lost the sentence that counts its uses, though it still says they come back: the MPMM
 * Shifter's "Shifting (Beasthide)" reads "you gain temporary hit points ..., and you regain all expended uses when you
 * finish a long rest", where the book has "You can shift a number of times equal to your proficiency bonus, and you
 * regain all expended uses ..." between the two (p.32). The sentence is taken from the trait it replaces.
 */
function withCountOf(originals: J[], e: J): J {
  const name = /^(.+?) \([^)]+\)$/.exec(String(e?.name ?? ""))?.[1];
  const from = name ? originals.find((o) => o?.name === name) : undefined;
  if (!from || !Array.isArray(e.entries) || !Array.isArray(from.entries)) return e;
  const back = /,? and you regain all expended uses when you finish a (?:short or long|short|long) rest\./i;
  const counted = (from.entries as unknown[])
    .filter((x): x is string => typeof x === "string")
    .flatMap((x) => x.split(/(?<=\.)\s+/))
    .find((x) => /\ba number of times equal to\b/i.test(x) && back.test(x));
  if (!counted) return e;
  return {
    ...e,
    entries: (e.entries as unknown[]).map((x) =>
      typeof x === "string" && back.test(x) && !/\bnumber of times\b/i.test(x) ? x.replace(back, () => `. ${counted}`) : x,
    ),
  };
}

/**
 * A species "_version" merged onto the species, the way 5e.tools does: plain fields replace the species' own, and
 * "_mod" edits its lists ("replaceArr" swaps the entry of that name, "appendArr", "insertArr", "removeArr").
 */
function applyVersion(r: J, v: J): J | undefined {
  if (!v || typeof v !== "object") return undefined;
  const out: J = { ...r, ...v };
  delete out._versions;
  applyMods(out, v._mod as J);
  delete out._mod;
  return out;
}

/**
 * 5e.tools' "_mod" changes, applied to `out` in place: per field, arrays edited by the entry name (replaceArr,
 * appendArr, prependArr, insertArr, removeArr) and text replaced across the field (replaceTxt). "*" applies the
 * text replacement to every field.
 */
function applyMods(out: J, mods: J | undefined): void {
  for (const [field, raw] of Object.entries(mods ?? {})) {
    for (const m of Array.isArray(raw) ? raw : [raw]) {
      if (m === "remove") {
        delete out[field];
        continue;
      }
      if (m?.mode === "replaceTxt") {
        const re = new RegExp(String(m.replace ?? ""), String(m.flags ?? "g"));
        const swap = (x: unknown): unknown =>
          typeof x === "string"
            ? x.replace(re, String(m.with ?? ""))
            : Array.isArray(x)
              ? x.map(swap)
              : x && typeof x === "object"
                ? Object.fromEntries(Object.entries(x as J).map(([k, y]) => [k, k === "name" ? y : swap(y)]))
                : x;
        for (const f of field === "*" ? Object.keys(out).filter((k) => !k.startsWith("_") && k !== "name" && k !== "source") : [field])
          if (out[f] !== undefined) out[f] = swap(out[f]);
        continue;
      }
      let list: J[] = Array.isArray(out[field]) ? [...out[field]] : out[field] !== undefined ? [out[field]] : [];
      const items = m?.items === undefined ? [] : Array.isArray(m.items) ? m.items : [m.items];
      const at = (name: unknown) => list.findIndex((e) => (e && typeof e === "object" ? e.name : e) === name);
      if (m?.mode === "replaceArr") {
        const i = at(m.replace);
        if (i >= 0) list.splice(i, 1, ...items);
        else list.push(...items);
      } else if (m?.mode === "appendArr") list.push(...items);
      else if (m?.mode === "prependArr") list.unshift(...items);
      else if (m?.mode === "insertArr") list.splice(Math.max(0, Number(m.index) || 0), 0, ...items);
      else if (m?.mode === "removeArr") {
        for (const n of [].concat(m.names ?? m.items ?? [])) {
          const i = at(typeof n === "object" && n ? (n as J).name : n);
          if (i >= 0) list.splice(i, 1);
        }
      } else continue;
      out[field] = list;
    }
  }
}

/** What a copy does not take from its original unless "_preserve" says so: where and how the original was published. */
const NOT_COPIED = [
  "page",
  "srd",
  "srd52",
  "basicRules",
  "basicRules2024",
  "reprintedAs",
  "otherSources",
  "additionalSources",
  "hasFluff",
  "hasFluffImages",
  "_versions",
];

/**
 * Resolves "_copy" everywhere in the data, before anything is converted: a reprint written as "the VGM Goblin, with
 * these changes" (the GGR and ERLW Goblins, many subclasses, items and backgrounds) becomes a whole entry. The
 * original is found in the same list by every identifying field the copy names (name, source, className...).
 */
export function resolveCopies(files: Record<string, J>): Record<string, J> {
  const lists = new Map<string, J[]>();
  for (const json of Object.values(files)) {
    if (!json || typeof json !== "object" || Array.isArray(json)) continue;
    for (const [kind, v] of Object.entries(json)) if (Array.isArray(v)) (lists.get(kind) ?? lists.set(kind, []).get(kind)!).push(...v);
  }
  const lc = (x: unknown) => String(x ?? "").toLowerCase();
  const done = new Map<J, J>();
  const resolveOne = (kind: string, e: J, depth: number): J => {
    if (!e?._copy || depth > 8) return e;
    const hit = done.get(e);
    if (hit) return hit;
    const ref = e._copy as J;
    const keys = Object.keys(ref).filter((k) => !k.startsWith("_"));
    const original = (lists.get(kind) ?? []).find((o) => o !== e && keys.every((k) => lc(o[k]) === lc(ref[k])));
    if (!original) return e;
    const base: J = JSON.parse(JSON.stringify(resolveOne(kind, original, depth + 1)));
    const keep = (ref._preserve as J) ?? {};
    for (const f of NOT_COPIED) if (!keep[f] && !keep["*"]) delete base[f];
    const { _copy, ...own } = e;
    void _copy;
    const out: J = { ...base, ...own };
    applyMods(out, ref._mod as J);
    done.set(e, out);
    return out;
  };
  const result: Record<string, J> = {};
  for (const [path, json] of Object.entries(files)) {
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      result[path] = json;
      continue;
    }
    result[path] = Object.fromEntries(
      Object.entries(json).map(([kind, v]) => [
        kind,
        Array.isArray(v) ? v.map((x) => (x && typeof x === "object" && x._copy ? resolveOne(kind, x, 0) : x)) : v,
      ]),
    );
  }
  return result;
}

/**
 * Traits of the species a subrace does without, where the data only empties the field the trait is about, by subrace,
 * species and book. Found by looking at every subrace that sets its resistances to nothing (review 2026-12-28): the
 * Draconblood and the Ravenite replace Damage Resistance by name; this one does not.
 */
const SUBRACE_TRAIT_FIXES: Record<string, string[]> = {
  // Plane Shift: Ixalan p.16: its goblins have Agile Climber. Grit (fire and psychic resistance, AC 11 + Dexterity) is
  // the Zendikar tribes', and the data sets the resistances to null; the trait and its armor class stayed.
  "Ixalan|Goblin|PSX": ["Grit"],
};

function convertRace(r: J, ctx: Ctx, subs: J[], out: AElement[]): void {
  const id = ftId("RACE", r.name, r.source);
  const defenseBy = DEFENSE_FIELDS.map((field) => ({ field, rules: defenseRules({ [field]: r[field] }, String(r.name ?? "")) }));
  const rules: ARule[] = [
    ...speedRules(r.speed),
    ...customOrigin(abilityRules(r.ability, r.name, { out, idBase: id }), r.name, ctx, out),
    ...trainingRules(r, r.name, out, ctx, id),
    ...defenseBy.flatMap((d) => d.rules),
    ...featRules(r),
  ];
  // A species that lists no languages leaves them to the character's origin: under the 2024 rules Common and two
  // standard languages; in the books before them (Monsters of the Multiverse, the Ravenloft lineages) Common and one.
  if (!r.languageProficiencies?.length) {
    rules.push({ kind: "grant", type: "Language", id: "ID_5ET_LANGUAGE_COMMON" });
    rules.push({
      kind: "select",
      type: "Language",
      name: `${r.name} language`,
      supports: "5et language",
      number: isModern({ id: id, source: String(r.source) }) ? 2 : 1,
    });
  }
  // A species on the custom-lineage rule chooses its increases (the background's, under the 2024 rules, instead).
  if (r.lineage && !abilityRules(r.ability, r.name).length) {
    rules.push({
      kind: "select",
      type: "Ability Score Improvement",
      name: `Ability score increases (${r.name})`,
      supports: "5et asi pattern",
      number: 1,
      requirements: "!ID_INTERNAL_GRANTS_BACKGROUND_ASI",
    });
    rules.push({ kind: "grant", type: "Information", id: MARK_SPECIES_ASI, requirements: "!ID_INTERNAL_GRANTS_BACKGROUND_ASI" });
  }
  // Older (2014) species carry their own ability score increases. The 2024 background's would count a second time.
  if (abilityRules(r.ability, r.name).length)
    rules.push({ kind: "grant", type: "Information", id: MARK_SPECIES_ASI, requirements: "!ID_INTERNAL_GRANTS_BACKGROUND_ASI" });
  // Creature types ("humanoid", or a choice such as fey or humanoid), shown with the species.
  const types = ((r.creatureTypes as string[]) ?? []).map((t) => cap(String(t)));
  const raceSetters: Record<string, SetterValue> = types.length ? { "creature type": set(types.join(" or ")) } : {};
  if (r.blindsight) {
    const bid = `${id}_BLINDSIGHT`;
    out.push(base(bid, `Blindsight (${r.blindsight} ft.)`, "Vision", srcName(ctx, r.source), { compendiumHidden: true }));
    rules.push({ kind: "grant", type: "Vision", id: bid });
  }
  if (r.darkvision) {
    const vid = `${id}_DARKVISION`;
    out.push(base(vid, `Darkvision (${r.darkvision} ft.)`, "Vision", srcName(ctx, r.source), { compendiumHidden: true }));
    rules.push({ kind: "grant", type: "Vision", id: vid });
  }
  // A species whose versions each carry one of its spell sets (the 2024 Elf's lineages, the Tiefling's legacies)
  // gives them with the version; the species itself gives none.
  const setsInVersions = (r.additionalSpells?.length ?? 0) > 1 && ((r._versions as J[]) ?? []).length > 0;
  const racialSpells = setsInVersions
    ? { rules: [] as ARule[], ability: undefined }
    : additionalSpellRules(r.additionalSpells, r.name, r.source, out);
  rules.push(...racialSpells.rules);
  // Its own ids: Aurora's ID_INTERNAL_RACIAL_TRAIT_* are a different kind of entry (a size choice), and loading these
  // after Aurora replaced them (the 2024 Aasimar's size choice lost its options). A species of more than one size
  // (the Dhampir: Small or Medium) lets the player choose.
  const SIZE_NAMES: Record<string, string> = { T: "Tiny", S: "Small", M: "Medium", L: "Large" };
  const sizeIds = (Array.isArray(r.size) ? r.size : [r.size])
    .flatMap((x: string) => (x === "V" ? ["S", "M"] : [x]))
    .filter((x: string) => SIZE_NAMES[x])
    .map((x: string) => {
      const sid = `ID_5ET_SIZE_${SIZE_NAMES[x].toUpperCase()}`;
      if (!out.some((o) => o.id === sid))
        out.push(base(sid, SIZE_NAMES[x], "Size", "5etools", { compendiumHidden: true, supports: ["5et size"] }));
      return sid;
    });
  if (sizeIds.length === 1) rules.push({ kind: "grant", type: "Size", id: sizeIds[0] });
  else if (sizeIds.length > 1)
    rules.push({ kind: "select", type: "Size", name: `Size (${r.name})`, supports: sizeIds.join("|"), number: 1 });
  const replacedByVersions = new Set<string>();
  for (const v of expandVersions((r._versions as J[]) ?? [])) {
    const mods = (v?._mod?.entries ?? v?._abstract?._mod?.entries) as J;
    for (const m of Array.isArray(mods) ? mods : mods ? [mods] : []) {
      if (m?.mode === "replaceArr" && typeof m.replace === "string") replacedByVersions.add(m.replace);
      if (m?.mode === "removeArr") for (const n of [].concat(m.names ?? [])) replacedByVersions.add(n);
    }
  }
  const baseEntries = ((r.entries as J[]) ?? []).filter((e) => !(e && typeof e === "object" && replacedByVersions.has(e.name)));
  rules.push(...traitList(baseEntries, id, ctx, r.source, out, "5et trait", "Racial Trait"));
  const mine = subs.filter((s) => s.raceName === r.name && (s.raceSource ?? r.source) === r.source);
  // A subrace that overwrites a field (Duergar: languages; Draconblood: ability scores) replaces the species' own:
  // the species' rules from that field do not apply with it.
  // So does one that sets the field to nothing (the Mark of Finding's skills), and one that writes the whole language
  // list again, Common included (its "Common and Goblin" beside the Half-Orc's "Common and Orc").
  const overwriting = (field: string) =>
    mine
      .filter(
        (s) =>
          s.overwrite?.[field] ||
          s[field] === null ||
          (field === "languageProficiencies" && ((s[field] ?? []) as J[]).some((b) => b?.common === true)),
      )
      .map((s) => ftId("SUBRACE", `${r.name} ${s.name ?? "Base"}`, s.source));
  const gate = (pick: (x: ARule) => boolean, ids: string[]) => {
    if (!ids.length) return;
    const not = ids.map((x) => `!${x}`).join(",");
    for (let i = 0; i < rules.length; i++)
      if (pick(rules[i]))
        rules[i] = { ...rules[i], requirements: rules[i].requirements ? `${rules[i].requirements},${not}` : not } as ARule;
  };
  gate(
    (x) =>
      (x.kind === "stat" && Object.values(ABIL).includes(x.name as never)) ||
      (x.kind === "select" && x.type === "Ability Score Improvement") ||
      (x.kind === "grant" && x.id === MARK_SPECIES_ASI),
    overwriting("ability"),
  );
  // Tasha's "Customizing Your Origin" for languages, as an option the player turns on (Aurora's "Customized Language",
  // the same name, so a character moved from Aurora keeps it): each language the species gives can be swapped for
  // another of the player's choice. Older species only: a 2024 species gives no languages of its own. Without it, a
  // moved character got its species' languages back and its chosen ones went to manual additions (found 2026-11-17).
  if (!isModern({ id, source: String(r.source) })) {
    const fixedAt = rules.flatMap((x, i) => (x.kind === "grant" && x.type === "Language" ? [i] : []));
    if (fixedAt.length) {
      if (!out.some((o) => o.id === CUSTOM_ORIGIN_LANG))
        out.push(
          base(CUSTOM_ORIGIN_LANG, "Customized Language", "Option", srcName(ctx, "TCE"), {
            description:
              "<p>Customizing Your Origin: each language your species gives you can be replaced by another language of your choice.</p>",
          }),
        );
      for (const i of fixedAt)
        rules[i] = {
          ...rules[i],
          requirements: rules[i].requirements ? `${rules[i].requirements},!${CUSTOM_ORIGIN_LANG}` : `!${CUSTOM_ORIGIN_LANG}`,
        } as ARule;
      rules.push({
        kind: "select",
        type: "Language",
        name: `${r.name}: customized languages`,
        supports: "5et language",
        number: fixedAt.length,
        requirements: CUSTOM_ORIGIN_LANG,
      } as ARule);
    }
  }
  gate((x) => (x.kind === "grant" || x.kind === "select") && x.type === "Language", overwriting("languageProficiencies"));
  if (!isModern({ id, source: String(r.source) })) customProficiencies(rules, r.name, ctx, out);
  gate(
    (x) =>
      (x.kind === "grant" || x.kind === "select") && x.type === "Proficiency" && /SKILL|skill/.test(x.kind === "grant" ? x.id : x.supports),
    overwriting("skillProficiencies"),
  );
  // A subrace is required. A subrace without a name is, in 5e.tools, the species as it is (the standard Human next
  // to the Variant Human); it is one of the options, "Human (standard)", so what it adds is not lost.
  // It starts on the standard one when there is one, so a fresh pick leaves nothing open; the player can change it.
  const standard = mine.find((s) => !s.name);
  if (mine.length)
    rules.push({
      kind: "select",
      type: "Sub Race",
      name: "Subrace",
      supports: `5et subrace of ${id}`,
      number: 1,
      ...(standard ? { default: ftId("SUBRACE", `${r.name} Base`, standard.source) } : {}),
    } as ARule);
  // Lineages, legacies and ancestries kept as "_versions" of the species (the 2024 Elf's Drow, High Elf and Wood Elf).
  // Each becomes a required choice; it carries only what differs from the base species.
  const versions = expandVersions((r._versions as J[]) ?? [])
    .map((v) => applyVersion(r, mendVersion(v, String(r.source))))
    .filter(Boolean) as J[];
  if (versions.length) {
    // What the versions set for themselves is not also asked of the species: a Dragonborn's damage type comes with its
    // ancestry, a Kobold's skill or cantrip with its legacy. Asking both let the two disagree.
    const varies = (k: string) => versions.some((v) => JSON.stringify(v[k]) !== JSON.stringify(r[k]));
    const dropFromBase = (given: ARule[]) => {
      const keys = new Set(given.map((x) => JSON.stringify(x)));
      for (let i = rules.length - 1; i >= 0; i--) if (keys.has(JSON.stringify(rules[i]))) rules.splice(i, 1);
    };
    if (varies("resist")) dropFromBase(defenseRules(r));
    // Only when a version goes without it: a Drow's longer darkvision adds to the Elf's.
    const darkVaries = !!r.darkvision && versions.some((v) => !v.darkvision);
    if (darkVaries) {
      const at = rules.findIndex((x) => x.kind === "grant" && x.id === `${id}_DARKVISION`);
      if (at >= 0) rules.splice(at, 1);
    }
    if (varies("skillProficiencies")) dropFromBase(trainingRules({ skillProficiencies: r.skillProficiencies }, r.name, out, ctx, id));
    const spellsVary = !setsInVersions && varies("additionalSpells");
    if (spellsVary) dropFromBase(racialSpells.rules);
    const baseIds = new Set(rules.filter((x) => x.kind !== "grant" || x.type !== "Racial Trait").map((x) => JSON.stringify(x)));
    // A choice the species already makes, named after the version this time ("Wood Elf Lineage skill" beside "Elf
    // skill": the 2024 Elf's Keen Senses): the same kind, options and count is the same choice. Twice, a 2024 Elf
    // learned two of Insight, Perception and Survival.
    for (const x of rules) if (x.kind === "select") baseIds.add(`choice|${x.type}|${x.supports}|${x.number}|${x.level ?? 0}`);

    const baseTraits = new Set(((r.entries as J[]) ?? []).map((e) => JSON.stringify(e)));
    rules.push({
      kind: "select",
      type: "Sub Race",
      name: `${r.name} ${/legacy/i.test(versions[0].name) ? "legacy" : /ancestry/i.test(versions[0].name) ? "ancestry" : "lineage"}`,
      supports: `5et version of ${id}`,
      number: 1,
    });
    for (const v of versions) {
      const vname = String(v.name).split(";").pop()!.trim() || String(v.name);
      const vid = ftId("RACEVERSION", `${r.name} ${vname}`, v.source ?? r.source);
      const vrules: ARule[] = [
        ...speedRules(v.speed),
        ...customOrigin(abilityRules(v.ability, vname, { out, idBase: vid }), vname, ctx, out),
        ...trainingRules(v, vname, out, ctx, vid),
        ...defenseRules(v, r.name),
      ].filter(
        (x) =>
          !baseIds.has(JSON.stringify(x)) &&
          !(x.kind === "select" && baseIds.has(`choice|${x.type}|${x.supports}|${x.number}|${x.level ?? 0}`)),
      );
      if (v.darkvision && (darkVaries || v.darkvision !== r.darkvision)) {
        const dv = `${vid}_DARKVISION`;
        out.push(base(dv, `Darkvision (${v.darkvision} ft.)`, "Vision", srcName(ctx, r.source), { compendiumHidden: true }));
        vrules.push({ kind: "grant", type: "Vision", id: dv });
      }
      const vSpells =
        spellsVary || JSON.stringify(v.additionalSpells) !== JSON.stringify(r.additionalSpells)
          ? additionalSpellRules(fixSpellLevels(v.additionalSpells, String(v.name), v.source ?? r.source), vname, v.source ?? r.source, out)
          : { rules: [] as ARule[], ability: undefined };
      vrules.push(...vSpells.rules);
      const changed = ((v.entries as J[]) ?? [])
        .filter((e) => !baseTraits.has(JSON.stringify(e)))
        .map((e) => withCountOf((r.entries as J[]) ?? [], e));
      vrules.push(...traitList(changed, vid, ctx, v.source ?? r.source, out, "5et trait", "Racial Trait"));
      out.push(
        base(vid, vname, "Sub Race", srcName(ctx, v.source ?? r.source), {
          supports: [`5et version of ${id}`],
          rules: vrules,
          spellcasting: vSpells.rules.length ? castingFor(vname, vSpells.ability) : undefined,
          description: entriesHtml(changed),
        }),
      );
    }
  }
  // Every other field a subrace sets is the whole of it, as 5e.tools merges the two: its spells replace the species'
  // (the tiefling subraces' legacies; none at all for the winged tiefling, whose data sets them to nothing), its
  // resistances and senses likewise (no Damage Resistance for a Draconblood or Ravenite Dragonborn). Before, both
  // applied: a Baalzebul tiefling cast Hellish Rebuke and Darkness beside its own spells (audit 2026-12-24).
  const subId = (s: J) => ftId("SUBRACE", `${r.name} ${s.name ?? "Base"}`, s.source);
  const replacing = (field: string, differing = false) =>
    mine.filter((s) => field in s && (!differing || s[field] !== r[field])).map(subId);
  gate((x) => racialSpells.rules.includes(x), replacing("additionalSpells"));
  for (const d of defenseBy) gate((x) => d.rules.includes(x), replacing(d.field));
  for (const field of ["darkvision", "blindsight"])
    gate((x) => x.kind === "grant" && x.type === "Vision" && x.id === `${id}_${field.toUpperCase()}`, replacing(field, true));
  // A subrace's trait that replaces one of the species' ("data.overwrite": Legacy of Maladomini for Infernal Legacy,
  // Superior Darkvision for Darkvision, the Draconblood's own Draconic Ancestry): the species' trait goes with it.
  for (const name of new Set(mine.flatMap((s) => ((s.entries as J[]) ?? []).map((e) => e?.data?.overwrite).filter(Boolean) as string[]))) {
    const by = mine.filter((s) => s.name && ((s.entries as J[]) ?? []).some((e) => e?.data?.overwrite === name)).map(subId);
    gate((x) => x.kind === "grant" && x.type === "Racial Trait" && x.id === `${id}_T_${slug(name)}`, by);
  }
  for (const s of mine) {
    const gone = SUBRACE_TRAIT_FIXES[`${s.name}|${r.name}|${s.source}`];
    for (const name of gone ?? [])
      gate((x) => x.kind === "grant" && x.type === "Racial Trait" && x.id === `${id}_T_${slug(name)}`, [subId(s)]);
  }
  // NPC races (the DMG's monsters played as NPCs) are not species a player character takes.
  out.push(
    base(id, r.name, "Race", srcName(ctx, r.source), {
      rules,
      setters: raceSetters,
      compendiumHidden: ((r.traitTags as string[]) ?? []).includes("NPC Race"),
      spellcasting: racialSpells.rules.length ? castingFor(r.name, racialSpells.ability) : undefined,
      description: entriesHtml(r.entries),
      // "You are also considered a dwarf for any prerequisite or effect that requires you to be a dwarf" (the species
      // of Monsters of the Multiverse): read by the feats that ask for a dwarf, an elf or a gnome.
      supports: ((r.creatureTypeTags as string[]) ?? []).map((t) => `5et counts as ${String(t).toLowerCase()}`),
    }),
  );
  for (const s of mine) {
    const sid = ftId("SUBRACE", `${r.name} ${s.name ?? "Base"}`, s.source);
    const srules: ARule[] = [
      ...customOrigin(abilityRules(s.ability, s.name ?? r.name, { out, idBase: sid }), s.name ?? r.name, ctx, out),
      ...trainingRules(s, s.name ?? r.name, out, ctx, sid),
      ...defenseRules(s),
      ...featRules(s),
    ];
    if (abilityRules(s.ability, s.name ?? r.name).length)
      srules.push({ kind: "grant", type: "Information", id: MARK_SPECIES_ASI, requirements: "!ID_INTERNAL_GRANTS_BACKGROUND_ASI" });
    if (s.speed) srules.push(...speedRules(s.speed));
    // Its own senses (the Drow's, Duergar's and Deep Gnome's Superior Darkvision of 120 feet; the 60 feet of a Fire
    // Genasi, a Draconblood and a Mark of Finding human, whose species has none). Unread, a Drow saw 60 feet and
    // those saw nothing in the dark (audit 2026-12-24).
    for (const [field, label] of [
      ["blindsight", "Blindsight"],
      ["darkvision", "Darkvision"],
    ] as const) {
      if (!s[field] || s[field] === r[field]) continue;
      const vid = `${sid}_${field.toUpperCase()}`;
      out.push(base(vid, `${label} (${s[field]} ft.)`, "Vision", srcName(ctx, s.source ?? r.source), { compendiumHidden: true }));
      srules.push({ kind: "grant", type: "Vision", id: vid });
    }
    srules.push(...traitList(s.entries, sid, ctx, s.source, out, "5et trait", "Racial Trait"));
    const subSpells = additionalSpellRules(mendSubraceSpells(s, String(r.name)), s.name ?? r.name, s.source, out);
    srules.push(...subSpells.rules);
    srules.push(...addedToClassLists(s.additionalSpells, `${s.name ?? r.name}`, sid, s.source ?? r.source, ctx, out));
    // A subrace's own languages (the Sea Elf's Aquan... and the like) swap under Tasha's Customized Language too.
    if (!isModern({ id: sid, source: String(s.source ?? r.source) })) {
      customProficiencies(srules, s.name ?? r.name, ctx, out);
      const at = srules.flatMap((x, i) => (x.kind === "grant" && x.type === "Language" ? [i] : []));
      for (const i of at)
        srules[i] = {
          ...srules[i],
          requirements: srules[i].requirements ? `${srules[i].requirements},!${CUSTOM_ORIGIN_LANG}` : `!${CUSTOM_ORIGIN_LANG}`,
        } as ARule;
      if (at.length)
        srules.push({
          kind: "select",
          type: "Language",
          name: `${s.name ?? r.name}: customized languages`,
          supports: "5et language",
          number: at.length,
          requirements: CUSTOM_ORIGIN_LANG,
        } as ARule);
    }
    out.push(
      base(sid, s.name ? `${s.name} ${r.name}` : `${r.name} (standard)`, "Sub Race", srcName(ctx, s.source), {
        spellcasting: subSpells.rules.length ? castingFor(s.name ?? r.name, subSpells.ability) : undefined,
        supports: [`5et subrace of ${id}`],
        rules: srules,
        description: entriesHtml(s.entries),
      }),
    );
  }
}

const EQUIPMENT_TYPES: Record<string, string> = {
  setGaming: "gaming set",
  toolArtisan: "artisan's tools",
  instrumentMusical: "musical instrument",
  weaponSimple: "simple weapon",
  weaponMartial: "martial weapon",
  weaponSimpleMelee: "simple melee weapon",
  weaponMartialMelee: "martial melee weapon",
  weaponSimpleRanged: "simple ranged weapon",
  weaponMartialRanged: "martial ranged weapon",
  focusSpellcastingArcane: "arcane focus",
  focusSpellcastingHoly: "holy symbol",
  focusSpellcastingDruidic: "druidic focus",
};
/** "dungeoneer's pack" to "Dungeoneer's Pack": capitals at word starts only, not after an apostrophe. */
const titleCase = (t: string) => t.replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

/** One item of a 5e.tools starting-gear list, as a book writes it: "8 Javelins", "a gaming set", "14 GP". */
function gearText(it: unknown): string {
  if (typeof it === "string") return titleCase(plainName(it.split("|")[0]));
  const x = (it ?? {}) as J;
  const q = Number(x.quantity) || 1;
  // Money is in copper: whole gold as gold, less as silver or copper (the Haunted One's single silver piece was "0 GP").
  const coins = (cp: number) => (cp % 100 === 0 ? `${cp / 100} GP` : cp % 10 === 0 ? `${cp / 10} SP` : `${cp} CP`);
  if (x.value !== undefined) return coins(Number(x.value));
  const worth = x.containsValue ? ` (with ${coins(Number(x.containsValue))})` : "";
  // "One of these kinds" (the 2024 Monk), worded so the starting-gear builder offers both.
  if (Array.isArray(x.equipmentTypes))
    return `${(x.equipmentTypes as string[])
      .map((t) => titleCase(EQUIPMENT_TYPES[t] ?? t))
      .sort()
      .join(" or ")} chosen for the tool proficiency above`;
  if (x.equipmentType && !x.displayName) {
    const noun = EQUIPMENT_TYPES[String(x.equipmentType)] ?? String(x.equipmentType);
    return `${q > 1 ? `${q} ${noun}s` : `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`}${worth}`;
  }
  const name = x.displayName
    ? plainName(String(x.displayName))
    : x.item
      ? titleCase(plainName(String(x.item).split("|")[0]))
      : x.special
        ? String(x.special)
        : "";
  return `${q > 1 ? `${q} ` : ""}${name}${worth}`;
}

/**
 * 5e.tools starting gear (`startingEquipment.defaultData`) as the text the starting-equipment builder reads: lettered
 * options "(A) ...; or (B) ..." (2024), or one list item per choice, "(a) ... or (b) ...", with fixed items on their
 * own (2014).
 */
function equipmentHtml(se: unknown): string {
  const data = (Array.isArray(se) ? se : (se as J)?.defaultData) as J[] | undefined;
  if (!Array.isArray(data) || !data.length) return "";
  // Lettered options: capital letters (2024), or small ones where an option is or holds money (Ravenloft: The Horrors
  // Within writes its "(a) the gear and 14 GP or (b) 50 GP" that way; read as a 2014 list, neither gave its gold).
  const withMoney = (items: unknown) => (items as unknown[]).some((it) => it && typeof it === "object" && (it as J).value !== undefined);
  const lettered =
    data.length === 1 &&
    (Object.keys(data[0]).every((k) => /^[A-Z]$/.test(k)) ||
      (Object.keys(data[0]).length > 1 && Object.keys(data[0]).every((k) => /^[a-z]$/.test(k)) && Object.values(data[0]).some(withMoney)));
  if (lettered) {
    // The book's own line decides the gold: 5e.tools' data has the 2024 Cleric's 7 GP as 7000 copper, which is 70 GP.
    const lines = Array.isArray(se) ? [] : (se as J)?.entries;
    const line = Array.isArray(lines) ? lines.join(" ") : "";
    const gold = (k: string, text: string) => {
      const m = new RegExp(`\\(${k}\\)[^;]*?(\\d[\\d,]*) ?GP`, "i").exec(line);
      return m ? text.replace(/\b\d[\d,]* GP$/, `${m[1]} GP`) : text;
    };
    const parts = Object.entries(data[0])
      .map(([k0, items]) => [k0.toUpperCase(), items] as const)
      .map(
        ([k, items]) =>
          `(${k}) ${(items as unknown[])
            .map(gearText)
            .filter(Boolean)
            .map((t) => gold(k, t))
            .join(", ")}`,
      );
    return `<ul><li><strong>Equipment:</strong> ${esc(
      `Choose ${Object.keys(data[0])
        .map((k) => k.toUpperCase())
        .join(" or ")}: ${parts.join("; or ")}`,
    )}</li></ul>`;
  }
  const lis = data.map((group) => {
    const fixed = group._ as unknown[] | undefined;
    if (fixed) return esc(fixed.map(gearText).filter(Boolean).join(", "));
    return Object.entries(group)
      .map(([k, items]) => `<i>(${k})</i> ${esc((items as unknown[]).map(gearText).filter(Boolean).join(", "))}`)
      .join(" or ");
  });
  return `<h5>EQUIPMENT</h5><ul>${lis.map((l) => `<li>${l}</li>`).join("")}</ul>`;
}

/** Feats a background or species gives: named ones, any of a category (the 2024 Human's origin feat), or any (Variant Human). */
function featRules(owner: J): ARule[] {
  const rules: ARule[] = [];
  const featId = (k: string) => {
    const [fname, fsrc] = k.split("|");
    const [fbase, variant] = fname.split(";").map((x) => x.trim());
    return ftId("FEAT", variant ? `${cap(fbase)} (${cap(variant)})` : cap(fbase), (fsrc ?? "PHB").toUpperCase());
  };
  // More than one entry is a choice of one, as 5e.tools lists alternatives everywhere (the Book of Many Things'
  // Rewarded: Lucky, Magic Initiate or Skilled). Before, all three were given.
  const list = (owner.feats as J[]) ?? [];
  const named = (f: J) => {
    const ks = Object.keys(f);
    return ks.length === 1 && f[ks[0]] === true && !["any", "anyFromCategory"].includes(ks[0]) ? ks[0] : undefined;
  };
  if (list.length > 1 && list.every((f) => named(f))) {
    rules.push({
      kind: "select",
      type: "Feat",
      name: `${owner.name} feat`,
      supports: list.map((f) => featId(named(f)!)).join("|"),
      number: 1,
    });
    return rules;
  }
  // A named feat or any of a category (the Haunted One: "Survivor or a Dark Gift feat of your choice"): one choice.
  const cat = list.find((f) => f.anyFromCategory && (f.anyFromCategory.count ?? 1) === 1);
  if (list.length > 1 && cat && list.every((f) => f === cat || named(f))) {
    const cats = ((cat.anyFromCategory.category as string[]) ?? []).map((c) => `category ${c}`);
    const ids = list.filter((f) => f !== cat).map((f) => featId(named(f)!));
    rules.push({
      kind: "select",
      type: "Feat",
      name: `${owner.name} feat`,
      supports: `(${ids.join("||")})||(5et feat,(${cats.join("||")}))`,
      number: 1,
    });
    return rules;
  }
  for (const f of list)
    for (const k of Object.keys(f)) {
      // "Any feat of a category" (the Haunted One's Dark Gift) is a choice limited to that category.
      if (k === "anyFromCategory") {
        const cats = ((f[k]?.category as string[]) ?? []).map((c) => `category ${c}`);
        rules.push({
          kind: "select",
          type: "Feat",
          name: `${owner.name} feat`,
          supports: cats.length ? `5et feat,(${cats.join("||")})` : "5et feat",
          number: f[k]?.count ?? 1,
        });
        continue;
      }
      if (k === "any") continue;
      rules.push({ kind: "grant", type: "Feat", id: featId(k) });
    }
  for (const f of (owner.feats as J[]) ?? [])
    if (f.any) rules.push({ kind: "select", type: "Feat", name: "Origin feat", supports: "5et feat", number: f.any });
  return rules;
}

/** The spells of "expanded" sections, as `Ctx.expanded` takes them: names, and "@all:" filters (every Cleric spell of a level). */
const expandedRefs = (adds: J[] | undefined): string[] =>
  (adds ?? [])
    .flatMap((a) => Object.values((a?.expanded as J) ?? {}).flat())
    // A filter ("every Cleric spell of level 1": the Divine Soul's {"all": "level=1|class=Cleric"}) as well as names;
    // read as "[object Object]" before, so a 5e.tools Divine Soul could learn no Cleric spell (found 2026-11-17 by
    // the move's laws test).
    .map((x) => (x && typeof x === "object" && (x as J).all ? `@all:${String((x as J).all)}` : String(x)));

/**
 * Spells a species, background or feat adds to the class's list: "If you have the Spellcasting or the Pact Magic class
 * feature, the spells on the Mark of Making Spells table are added to the spell list of your spellcasting class" (ERLW
 * p.51; the guild spells of GGR, the college spells of SCC, the 2025 dragonmark feats: "to that feature's spell list").
 * Unread before, so no dragonmarked Cleric could prepare them and the rules check named them as off the list. Every
 * class that casts gets them (engine.ts, `everyClass`).
 */
function addedToClassLists(adds: J[] | undefined, owner: string, ownerId: string, source: string, ctx: Ctx, out: AElement[]): ARule[] {
  const spells = expandedRefs(adds);
  if (!spells.length) return [];
  const id = `${ownerId}_ADDED_SPELLS`;
  const tag = `5et added ${ownerId.replace(/^ID_5ET_/, "").replace(/_/g, " ")}`.toLowerCase();
  (ctx.expanded ??= []).push({ tag, spells });
  out.push(
    base(id, `${owner}: spells added to the class's list`, "Grants", srcName(ctx, source), {
      compendiumHidden: true,
      spellcasting: { name: owner, extend: true, everyClass: true, list: [], extendLists: [tag] },
    }),
  );
  return [{ kind: "grant", type: "Grants", id }];
}

function convertBackground(b: J, ctx: Ctx, out: AElement[]): void {
  const id = ftId("BG", b.name, b.source);
  // A background that raises ability scores (the 2024 ones) is where the increases come from: "If you're using a
  // species from an older book, ignore those increases and use only the ones given by your background" (2024 PHB,
  // chapter 2, Backgrounds and Species from Older Books). The marker tells an older species to step aside, as it does
  // for a 2014 background taken under the 2024 rules and as Aurora's 2024 backgrounds do. Before 2026-11-12 it was
  // the other way round here: the species kept its increases and the background's were skipped.
  const raises = abilityRules(b.ability, "Ability score increase").length > 0;
  const rules: ARule[] = [
    ...trainingRules(b, b.name, out, ctx, id),
    ...abilityRules(b.ability, "Ability score increase", { out, idBase: id }),
  ];
  rules.push(...featRules(b));
  rules.push(...traitList(b.entries, id, ctx, b.source, out, "5et trait", "Background Feature"));
  if (raises) rules.push({ kind: "grant", type: "Grants", id: "ID_INTERNAL_GRANTS_BACKGROUND_ASI" });
  rules.push(...addedToClassLists(b.additionalSpells, b.name, id, b.source, ctx, out));
  out.push(
    base(id, b.name, "Background", srcName(ctx, b.source), {
      rules,
      description: entriesHtml(b.entries) + equipmentHtml(b.startingEquipment),
    }),
  );
}

function mod(h: J): string {
  return String(h);
}

/** A creature entry that is still a copy of one the data does not hold: it states no type, armor class or hit points. */
export const statless = (m: J): boolean => !!m?._copy && (m.type === undefined || m.ac === undefined || m.hp === undefined);

/**
 * A creature's speeds as the books print them. Beside the plain ones the data has a speed someone chooses ("Climb or
 * Fly 20 ft. (DM's choice)", the 2024 Swarm of Insects), other speeds of another form (the 2024 Werewolf's "40 ft. (wolf
 * form only)") and a note that it hovers: they read "choose undefined ft." and "canHover true ft.".
 */
export function creatureSpeed(sp: J): string {
  if (sp === undefined || sp === null) return "";
  if (typeof sp !== "object") return `${sp} ft.`;
  const one = (mode: string, v: J, form = false): string => {
    const label = mode === "walk" ? "" : `${mode} `;
    if (typeof v !== "object") return `${label}${v} ft.`;
    const note = form && v.condition ? ` ${/^\(/.test(v.condition) ? v.condition : `(${v.condition})`}` : "";
    return `${label}${v.number} ft.${note}`;
  };
  const out: string[] = [];
  for (const [k, v] of Object.entries(sp) as [string, J][]) {
    if (k === "canHover") continue;
    if (k === "choose") out.push(`${(v.from ?? []).join(" or ")} ${v.amount} ft.${v.note ? ` ${v.note}` : ""}`);
    else if (k === "alternate") for (const [mode, list] of Object.entries(v)) for (const x of list as J[]) out.push(one(mode, x, true));
    else out.push(one(k, v));
  }
  return plainWords(out.join(", "));
}

/** A creature's skills or saving throws in one line: {perception: "+3", stealth: "+4"} is "Perception +3, Stealth +4". */
const creatureBonuses = (given: J | undefined, name: (x: string) => string): string =>
  Object.entries((given ?? {}) as Record<string, unknown>)
    .filter((x): x is [string, string] => typeof x[1] === "string")
    .map(([k, v]) => `${name(k)} ${plainWords(v)}`)
    .join(", ");
const written = (key: string, value: string): Record<string, SetterValue> => (value ? { [key]: set(value) } : {});

function convertMonster(m: J, ctx: Ctx): AElement {
  // A summoned creature's numbers are formulas over its summoner ("13 + PB (natural armor)", "5 + five times your
  // ranger level"), in "special"; the companion card works them out (forms.ts companionFormula). Read only as numbers,
  // the Steel Defender of the 2024 rules and every Primal Companion beast had no armor class or hit points.
  const ac = Array.isArray(m.ac) ? (typeof m.ac[0] === "object" ? (m.ac[0].ac ?? m.ac[0].special) : m.ac[0]) : m.ac;
  const speed = creatureSpeed(m.speed);
  // A type the summoner chooses ("{choose: [celestial, fey, fiend]}", the 2024 Find Steed's Otherworldly Steed) reads
  // as its options; it was "[object Object]" on the stat block.
  const kind = typeof m.type === "object" && m.type ? m.type.type : m.type;
  const type = Array.isArray(kind?.choose) ? kind.choose.join(" or ") : kind;
  const act = (m.action ?? [])
    .map((a: J) => `<p><b>${inlineHtml(a.name)}.</b> ${entriesHtml(a.entries).replace(/^<p>|<\/p>$/g, "")}</p>`)
    .join("");
  const traits = (m.trait ?? [])
    .map((a: J) => `<p><b>${inlineHtml(a.name)}.</b> ${entriesHtml(a.entries).replace(/^<p>|<\/p>$/g, "")}</p>`)
    .join("");
  const setters: Record<string, SetterValue> = {
    size: set(Array.isArray(m.size) ? m.size[0] : (m.size ?? "")),
    type: set(String(type ?? "")),
    ac: set(plainWords(String(ac ?? ""))),
    hp: set(m.hp?.average ? `${m.hp.average} (${m.hp.formula ?? ""})` : plainWords(String(m.hp?.special ?? ""))),
    speed: set(speed),
    strength: set(mod(m.str)),
    dexterity: set(mod(m.dex)),
    constitution: set(mod(m.con)),
    intelligence: set(mod(m.int)),
    wisdom: set(mod(m.wis)),
    charisma: set(mod(m.cha)),
    // Plain text: the data links words in these too ("unimpeded by magical {@variantrule Darkness|XPHB}", the 2024 Imp).
    senses: set(plainWords([...(m.senses ?? []), m.passive ? `passive Perception ${m.passive}` : ""].filter(Boolean).join(", "))),
    // Its own skills and saving throws, as a stat block prints them ("Perception +3, Stealth +4"; "Dex +1 plus PB" on a
    // creature that grows with its owner), which forms.ts works out. Unwritten, a wolf's Stealth was its Dexterity.
    ...written("skills", creatureBonuses(m.skill, titleCase)),
    ...written("saves", creatureBonuses(m.save, cap)),
    languages: set(plainWords((m.languages ?? []).join(", "))),
    challenge: set(String(m.cr?.cr ?? m.cr ?? "")),
    traits: set(traits),
    actions: set(act),
  };
  return base(ftId("CREATURE", m.name, m.source), m.name, "Companion", srcName(ctx, m.source), {
    setters,
    supports: ["5et creature", String(type ?? ""), ...(typeof m.type === "object" && m.type?.swarmSize ? ["swarm"] : [])],
    description: "",
  });
}

/**
 * A spell a feature lets the character cast, named only in its text: "you can spend 8 ki points to cast the {@spell
 * astral projection} spell" (Empty Body), "you can cast {@spell misty step}" (Misty Escape). The spell is granted,
 * as Aurora shows it; before, a 5e.tools Monk's sheet had no Astral Projection. A Spellcasting
 * feature's examples ("you can cast cure wounds using either slot") and features with spell data of their own are
 * left alone.
 */
export function castableSpells(f: J, type = "Class Feature"): ARule[] {
  // Class and subclass features only: a species', background's or feat's spells are in its own spell data (Earth
  // Genasi's Pass without Trace came twice, on a line of its own).
  if (!f.className || /spellcasting|pact magic/i.test(String(f.name ?? ""))) return [];
  const reader = "spells a feature lets the character cast";
  // The feature's own spell data comes first; its text is read only to count how often it says the same.
  if (f.additionalSpells) {
    if (textTally.on && castableInText(f).length) note(reader, { name: String(f.name), type }, false);
    return [];
  }
  return noted(reader, f, type, castableInText(f));
}
function castableInText(f: J): ARule[] {
  const text = JSON.stringify(f.entries ?? []);
  const seen = new Set<string>();
  const rules: ARule[] = [];
  for (const m of text.matchAll(
    // Or "You learn the {@spell sacred flame} spell" (Lunar Sorcery's Moon Fire: the Lunar Sorcerer had no Sacred Flame),
    // or "you know {@spell summon fey}" (the 2014 Fey Wanderer's Fey Reinforcements, 2026-11-18), or "you add the
    // {@spell animate dead} spell to your spellbook" (Undead Thralls).
    /\byou (?:can (?:also )?(?:spend [^."]{1,40}? to |use [^."]{1,40}? to |expend [^."]{1,40}? to )?cast|learn|know|add|always have) (?:the )?(?:spell )?\{@spell ([^|}]+)(?:\|([^|}]*))?[^}]*\}/gi,
  )) {
    const named: [string, string | undefined][] = [[m[1], m[2]]];
    // The next of several: "You can cast {@spell greater restoration} and {@spell heal} without ..." (Chemical Mastery
    // gave no Heal).
    for (
      let rest = text.slice(m.index + m[0].length), next;
      (next = /^,? and (?:the )?\{@spell ([^|}]+)(?:\|([^|}]*))?[^}]*\}/i.exec(rest));
      rest = rest.slice(next[0].length)
    )
      named.push([next[1], next[2]]);
    for (const [spell, book] of named) {
      const name = spell.trim().toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);
      // No spellcasting named: the sheet places it on the class whose list has it (Misty Escape on the Warlock's line,
      // with its DC), or on a line of its own (Empty Body). Named after the feature, it made a line and a DC of its own.
      rules.push({
        kind: "grant",
        type: "Spell",
        id: `SPELLREF:${name}|${(book ?? "").trim().toLowerCase()}|${String(f.source ?? "").toLowerCase()}`,
      } as ARule);
    }
  }
  return rules;
}

/** The marker a feature grants when heavy armor's Strength does not slow the character (Aurora's own id, so both agree). */
export const IGNORE_ARMOR_STRENGTH = "ID_INTERNAL_GRANT_ARMOR_IGNORE_STRENGTH_REQUIREMENT";

const CR_ORDER = ["0", "1/8", "1/4", "1/2", ...Array.from({ length: 30 }, (_, i) => String(i + 1))];

/**
 * The creature a feature lets the player choose, as a Companion choice (Stage D4: Beast Master had none):
 * - "Choose its stat block: {@creature Beast of the Land}, {@creature Beast of the Sea}, or {@creature Beast of the
 *   Sky}" (Primal Companion): one of the named creatures, found by name and book once all content is in;
 * - "Choose a {@filter beast that is no larger than Medium …|bestiary|challenge rating=[&0;&1/4]|type=beast|size=…|
 *   miscellaneous=!swarm}" (Ranger's Companion): the creatures the filter's type, size, challenge rating and swarm
 *   terms find, in the registry's filter words (offered() gives a creature's type, size letter and rating).
 */
export function creatureChoiceRules(f: J): ARule[] {
  const raw = JSON.stringify(f.entries ?? []);
  const rules: ARule[] = [];
  for (const sentence of raw.split(/(?<=[.!?])\s+|","/)) {
    // "When you cast the spell, you choose one of … {@creature Skeleton} or {@creature Zombie}" (Necromancy Spellbook,
    // Pact of the Chain) is a choice made in play, not one the character holds: an optional one (familiarFormRules).
    if (!/\bchoose\b/i.test(sentence) || /\bwhen(?:ever)? you (?:cast|summon|use|activate)\b/i.test(sentence)) continue;
    const named = [...sentence.matchAll(/\{@creature ([^|}]+)(?:\|([^|}]*))?[^}]*\}/g)];
    if (named.length >= 2 && /\bor\b/.test(sentence)) {
      rules.push({
        kind: "select",
        type: "Companion",
        name: String(f.name),
        supports: named.map((m) => `CREATUREREF:${m[1].trim().toLowerCase()}|${(m[2] ?? "").trim().toLowerCase()}`).join("|"),
        number: 1,
      } as ARule);
      continue;
    }
    const fl = /\{@filter [^|}]*\|bestiary\|([^}]*)\}/i.exec(sentence);
    if (!fl || !/\bchoose an? \{@filter/i.test(sentence)) continue;
    const params = Object.fromEntries(
      fl[1]
        .split("|")
        .map((p) => p.split("="))
        .filter((p) => p.length === 2)
        .map(([k, v]) => [k.trim().toLowerCase(), v.trim().toLowerCase()]),
    );
    // No provider tag: with Aurora loaded the lists show Aurora's copy of a creature, so both must fit. Sizes are
    // letters in 5e.tools ("M") and words in Aurora ("Medium").
    const SIZE_WORD: Record<string, string> = {
      f: "fine",
      d: "diminutive",
      t: "tiny",
      s: "small",
      m: "medium",
      l: "large",
      h: "huge",
      g: "gargantuan",
    };
    const parts: string[] = [];
    if (params.type) parts.push(params.type.split(";").length > 1 ? `(${params.type.split(";").join("||")})` : params.type);
    if (params.size)
      parts.push(
        `(${params.size
          .split(";")
          .flatMap((x) => [x, SIZE_WORD[x]].filter(Boolean))
          .join("||")})`,
      );
    const cr = /^\[&?([^;\]]*);&?([^\]]*)\]$/.exec(params["challenge rating"] ?? "");
    if (cr) {
      const lo = Math.max(0, CR_ORDER.indexOf(cr[1] || "0")),
        hi = CR_ORDER.indexOf(cr[2]);
      if (hi >= lo) parts.push(`(${CR_ORDER.slice(lo, hi + 1).join("||")})`);
    }
    if (/!swarm/.test(params.miscellaneous ?? "")) parts.push("!swarm");
    if (parts.length)
      rules.push({ kind: "select", type: "Companion", name: String(f.name), supports: parts.join(","), number: 1 } as ARule);
  }
  return rules;
}

/**
 * The special forms a feature adds to a familiar: "When you cast the spell, you can choose one of the normal forms for
 * your familiar or one of the following special forms: {@creature imp}, {@creature pseudodragon}, {@creature quasit},
 * or {@creature sprite}" (Pact of the Chain in both Player's Handbooks, the Necromancy Spellbook). The form is chosen
 * when the spell is cast, so the choice is optional; the creature picked prints with the sheet as a companion does.
 * It has the name Plutonium's summon data gives the 2024 pact's, so a form already picked stays picked; the 2014
 * pact, which has no such data, had no choice at all (audit 2026-12-24). A creature tag without a book is the
 * Monster Manual's (5e.tools' rule), so the 2014 pact never takes the 2024 creature of the same name.
 */
export function familiarFormRules(f: J): ARule[] {
  for (const sentence of JSON.stringify(f.entries ?? []).split(/(?<=[.!?])\s+|","/)) {
    const at = sentence.search(/\bspecial forms?:/i);
    if (at < 0) continue;
    const named = [...sentence.slice(at).matchAll(/\{@creature ([^|}]+)(?:\|([^|}]*))?[^}]*\}/g)];
    if (!named.length) continue;
    return [
      {
        kind: "select",
        type: "Companion",
        name: `${f.name}: companion`,
        supports: named.map((m) => `CREATUREREF:${m[1].trim().toLowerCase()}|${(m[2] ?? "").trim().toLowerCase() || "mm"}`).join("|"),
        number: 1,
        optional: true,
      } as ARule,
    ];
  }
  return [];
}

// classes -------------------------------------------------------------

const stripTags = (s: string) =>
  s
    .replace(/\{@[^}|]*\s([^}|]*)[^}]*\}/g, "$1")
    .trim()
    .toLowerCase();

/**
 * A class table cell as a number. 5e.tools writes cells as numbers, as text with links ("{@filter 3rd|spells|...}"),
 * or as objects ({type: "bonus", value: 2}); "3rd", "+2" and "—" all read the way the table shows them.
 */
function cellNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (v && typeof v === "object") return cellNumber((v as J).value ?? (v as J).entry ?? (v as J).toRoll?.[0]?.number);
  const m = /-?\d+/.exec(stripTags(String(v ?? "")));
  return m ? Number(m[0]) : 0;
}

function tableColumn(c: J, re: RegExp): number[] | undefined {
  for (const g of [...((c.classTableGroups as J[]) ?? []), ...((c.subclassTableGroups as J[]) ?? [])]) {
    const idx = (g.colLabels ?? []).findIndex((l: string) => re.test(stripTags(l)));
    if (idx >= 0 && g.rows) return (g.rows as J[]).map((r) => cellNumber(r[idx]));
  }
  return undefined;
}

/**
 * What a class's table states for a feature, level by level (Stage D4): the Martial Arts die, and the uses of a feature
 * whose text gives none of its own ("the number of times shown in the Rages column"), matched by the column's name.
 */
function applyTableMechanics(c: J, out: AElement[]): void {
  const prefix = `ID_5ET_CF_${slug(c.source)}_${slug(c.name)}_`;
  const feats = out.filter((e) => e.id.startsWith(prefix));
  const norm = (s: string) => stripTags(s).toLowerCase().replace(/s$/, "");
  const steps = (values: number[]) => values.flatMap((v, i) => (v > 0 && v !== (i ? values[i - 1] : 0) ? [{ v, level: i + 1 }] : []));
  for (const g of [...((c.classTableGroups as J[]) ?? [])]) {
    (g.colLabels ?? []).forEach((label: string, col: number) => {
      if (!g.rows) return;
      if (/^martial arts$/i.test(stripTags(label))) {
        const el = feats.find((e) => e.name === "Martial Arts");
        if (!el || el.rules.some((r) => r.kind === "stat" && r.name === "martial arts:dice")) return;
        const faces = (g.rows as J[]).map((r) => Number(r[col]?.toRoll?.[0]?.faces ?? 0));
        el.rules = [
          ...el.rules,
          ...steps(faces).map(
            ({ v, level }) =>
              ({
                kind: "stat",
                name: "martial arts:dice",
                value: String(v),
                bonus: "martial arts",
                ...(level > 1 ? { level } : {}),
              }) as ARule,
          ),
        ];
        return;
      }
      // The Rage Damage column: the number the sheet shows beside Rage.
      if (/^rage damage$/i.test(stripTags(label))) {
        const el = feats.find((e) => e.name === "Rage");
        if (!el || el.rules.some((r) => r.kind === "stat" && r.name === "barbarian rage:damage")) return;
        el.rules = [
          ...el.rules,
          ...steps((g.rows as J[]).map((r) => cellNumber(r[col]))).map(
            ({ v, level }) =>
              ({ kind: "stat", name: "barbarian rage:damage", value: String(v), bonus: "base", ...(level > 1 ? { level } : {}) }) as ARule,
          ),
        ];
        return;
      }
      for (const el of feats) {
        const uses = `${el.name.toLowerCase()}:uses`;
        // A column of the feature's own name sets its uses whatever number the text starts it at (the 2024 Second Wind
        // and Wild Shape say "twice" and stayed at 2 at every level, found by the rules check's reading of the table).
        const named = norm(el.name) === norm(label);
        const at = el.rules.findIndex((r) => r.kind === "stat" && r.name === uses && r.bonus === "text uses" && (r.value === "1" || named));
        // The column is the feature's by name ("Rages" for Rage), or it is a column of points the feature's own text
        // speaks of ("Ki Points" for Ki, "Focus Points" for Monk's Focus, "Sorcery Points" for Font of Magic): a Monk 9
        // had 1 ki point.
        const points =
          /\bpoints$/i.test(stripTags(label)) &&
          el.description
            .replace(/<[^>]+>/g, " ")
            .toLowerCase()
            .includes(stripTags(label).toLowerCase()) &&
          feats.find(
            (f) =>
              f.rules.some((r) => r.kind === "stat" && r.name === `${f.name.toLowerCase()}:uses`) &&
              f.description
                .replace(/<[^>]+>/g, " ")
                .toLowerCase()
                .includes(stripTags(label).toLowerCase()),
          ) === el;
        if (at < 0 || (!named && !points)) continue;
        const counts = (g.rows as J[]).map((r) => cellNumber(r[col]));
        el.rules = [
          ...el.rules.filter((_, i) => i !== at),
          ...steps(counts).map(
            ({ v, level }) =>
              ({ kind: "stat", name: uses, value: String(v), bonus: "text uses", ...(level > 1 ? { level } : {}) }) as ARule,
          ),
        ];
        // "Unlimited" in the column (the 2014 Barbarian's Rages at level 20): no count from that level on. Read as a
        // number it was 0, so a Barbarian 20 kept the six rages of level 17.
        const free = (g.rows as J[]).findIndex((r) => /^unlimited$/i.test(stripTags(String(r[col] ?? ""))));
        if (free >= 0) setUnlimited(el, free + 1);
      }
      // A column the feature's own text points at for a number that is no count of uses: "as shown in the Sneak
      // Attack column of the Rogue table" (dice), "the Infused Items column of the Artificer table", "the Magic Items
      // column of the Artificer Features table". The text states only the first level's number, so the sheet had
      // "1d6" for a Rogue 11. Shown beside the feature's name, level by level.
      const shown = stripTags(label);
      // Dice, and the numbers of things made; a count of choices (cantrips, plans or invocations known, weapon
      // masteries) is the choice's own.
      const isDice = !!(g.rows as J[])[0]?.[col]?.toRoll;
      if (!isDice && !/^(?:infused items|magic items)$/i.test(shown)) return;
      const points = new RegExp(`\\b${shown.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} column of the\\b`, "i");
      const owner = feats.find((e) => points.test(e.description.replace(/<[^>]+>/g, " ")));
      const stat = owner ? `${owner.name.toLowerCase()}:table` : "";
      if (
        owner &&
        !owner.sheet?.usage &&
        !owner.sheet?.descriptions?.some((d) => d.usage) &&
        !owner.rules.some((r) => r.kind === "stat" && (r.name === stat || r.name === `${owner.name.toLowerCase()}:uses`))
      ) {
        const cells = g.rows as J[];
        const faces = Number(cells[0]?.[col]?.toRoll?.[0]?.faces ?? 0);
        const numbers = cells.map((r) => (faces ? Number(r[col]?.toRoll?.[0]?.number ?? 0) : cellNumber(r[col])));
        if (numbers.some((v) => v > 0)) {
          owner.rules = [
            ...owner.rules,
            ...steps(numbers).map(
              ({ v, level }) =>
                ({ kind: "stat", name: stat, value: String(v), bonus: "class table", ...(level > 1 ? { level } : {}) }) as ARule,
            ),
          ];
          const unit = faces ? `d${faces}` : ` ${shown.toLowerCase()}`;
          owner.sheet = { ...(owner.sheet ?? { display: true, descriptions: [] }), usage: `{{${stat}}}${unit}` };
        }
      }
    });
  }
}

function deltas(totals: number[]): number[] {
  return totals.map((v, i) => v - (i === 0 ? 0 : totals[i - 1]));
}

/**
 * A class's or a subclass's spellcasting (the Eldritch Knight and the Arcane Trickster cast too), from the same
 * fields: the ability, the caster progression, the cantrip, known and prepared progressions, and the slot table.
 * Tables become per-level stat steps so everything flows through the same rules. `shares`: the caster's levels
 * count toward the multiclass spell slots.
 */
/**
 * A subclass that learns spells of two schools only, with "any school" picks at set levels (the Eldritch Knight's
 * abjuration and evocation, the Arcane Trickster's enchantment and illusion): read from its Spellcasting text, as
 * 5e.tools gives it only there (Chris 2026-10-29: keep the limits the Aurora copies have).
 */
export function schoolLimit(text: string): { schools: string[]; anyAt: number[] } | undefined {
  const m = /must (?:choose from|be) (?:the |an? )?(\w+) (?:and|or) (\w+) spells?/i.exec(text);
  if (!m) return undefined;
  const any = /(?:gained|learn) at ((?:\d+(?:st|nd|rd|th),?\s*(?:and |or )?)+)level[^.]*any school/i.exec(text);
  const anyAt = any ? [...any[1].matchAll(/(\d+)/g)].map((x) => Number(x[1])) : [];
  // "Three 1st-level wizard spells of your choice, two of which you must choose from...": the first one is free.
  const first = /know (\w+) 1st-level [\w ]*spells of your choice, (\w+) of which/i.exec(text);
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
  if (first && words[first[1].toLowerCase()] - words[first[2].toLowerCase()] > 0 && !anyAt.includes(3)) anyAt.unshift(3);
  const cap1 = (x: string) => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  return { schools: [cap1(m[1]), cap1(m[2])], anyAt: [...new Set(anyAt)].sort((a, b) => a - b) };
}

function castingRules(
  c: J,
  name: string,
  lists: string[],
  classLevel: string,
  limit?: { schools: string[]; anyAt: number[] },
): { spellcasting?: AElement["spellcasting"]; rules: ARule[]; shares: boolean } {
  const rules: ARule[] = [];
  if (!c.spellcastingAbility && !c.casterProgression) return { rules, shares: false };
  const lname = name.toLowerCase();
  let spellcasting: AElement["spellcasting"];
  {
    const prepared = !!(c.preparedSpells || c.preparedSpellsProgression);
    spellcasting = { name, ability: cap(abilFull(c.spellcastingAbility ?? "int")), prepare: prepared, list: lists, extendLists: [] };
    const key = `${lname}:spellcasting`;
    const rows = [...((c.classTableGroups as J[]) ?? []), ...((c.subclassTableGroups as J[]) ?? [])].find((g) => g.rowsSpellProgression)
      ?.rowsSpellProgression as number[][] | undefined;
    if (c.casterProgression === "pact" || tableColumn(c, /^slot level/)) {
      const count = tableColumn(c, /^spell slots/) ?? [];
      const slotLevel = tableColumn(c, /^slot level/) ?? [];
      let prevVec = Array(9).fill(0) as number[];
      count.forEach((n, i) => {
        const level = i + 1;
        const vec = Array(9).fill(0) as number[];
        if (slotLevel[i]) vec[slotLevel[i] - 1] = n;
        vec.forEach((v, j) => {
          if (v - prevVec[j]) rules.push({ kind: "stat", name: `${key}:slots:${j + 1}`, value: String(v - prevVec[j]), level });
        });
        const dc = n - (i ? count[i - 1] : 0);
        if (dc) rules.push({ kind: "stat", name: `${key}:slots:count`, value: String(dc), level });
        const dl = (slotLevel[i] ?? 0) - (i ? (slotLevel[i - 1] ?? 0) : 0);
        if (dl) rules.push({ kind: "stat", name: `${key}:slot`, value: String(dl), level });
        prevVec = vec;
      });
    } else if (rows) {
      let prev = Array(9).fill(0) as number[];
      rows.forEach((row, i) => {
        row.forEach((v, j) => {
          if (v - prev[j]) rules.push({ kind: "stat", name: `${key}:slots:${j + 1}`, value: String(v - prev[j]), level: i + 1 });
        });
        prev = row;
      });
    }
    const cant = (c.cantripProgression as number[] | undefined) ?? tableColumn(c, /^cantrips/);
    if (cant)
      deltas(cant).forEach((n, i) => {
        if (n > 0)
          rules.push({
            kind: "select",
            type: "Spell",
            name: `Cantrip (${name})`,
            supports: "$(spellcasting:list), 0",
            number: n,
            level: i + 1,
            spellcasting: name,
          });
      });
    const known = (c.spellsKnownProgression as number[] | undefined) ?? tableColumn(c, /^spells known/);
    const fixed = c.spellsKnownProgressionFixed as number[] | undefined;
    const knownSteps = fixed ?? (known ? deltas(known) : undefined);
    if (knownSteps)
      knownSteps.forEach((n, i) => {
        if (n <= 0) return;
        const label = prepared && fixed ? `Spellbook (${name})` : `Spell known (${name})`;
        if (!limit) {
          rules.push({
            kind: "select",
            type: "Spell",
            name: label,
            supports: "$(spellcasting:list), $(spellcasting:slots)",
            number: n,
            level: i + 1,
            spellcasting: name,
          });
          return;
        }
        // A school-limited subclass: its picks of its two schools, and the one "any school" pick at the levels it has one.
        const free = limit.anyAt.includes(i + 1) ? Math.min(1, n) : 0;
        const schools = limit.schools.map((x) => `${x} School`).join("||");
        if (n - free > 0)
          rules.push({
            kind: "select",
            type: "Spell",
            name: `Spell known (${name}: ${limit.schools.join(" or ").toLowerCase()})`,
            supports: `$(spellcasting:list), $(spellcasting:slots), (${schools})`,
            number: n - free,
            level: i + 1,
            spellcasting: name,
          });
        if (free)
          rules.push({
            kind: "select",
            type: "Spell",
            name: `Spell known (${name}: any school)`,
            supports: "$(spellcasting:list), $(spellcasting:slots)",
            number: free,
            level: i + 1,
            spellcasting: name,
          });
      });
    // Spells of a set level learned at set class levels (the Warlock's Mystic Arcanum: one 6th-level spell at 11...).
    for (const [lv, byLevel] of Object.entries((c.spellsKnownProgressionFixedByLevel as Record<string, Record<string, number>>) ?? {})) {
      for (const [spellLevel, n] of Object.entries(byLevel))
        rules.push({
          kind: "select",
          type: "Spell",
          name: `Level ${spellLevel} spell (${name} ${lv})`,
          supports: `$(spellcasting:list), ${spellLevel}`,
          number: Number(n) || 1,
          level: Number(lv),
          spellcasting: name,
        });
    }
    const prep = (c.preparedSpellsProgression as number[] | undefined) ?? tableColumn(c, /^prepared spells/);
    if (prep)
      deltas(prep).forEach((n, i) => {
        if (n) rules.push({ kind: "stat", name: `${key}:prepare`, value: String(n), level: i + 1 });
      });
    else if (typeof c.preparedSpells === "string") {
      for (const tok of String(c.preparedSpells).split("+")) {
        const t = tok.trim();
        if (/<\$level\$>\s*\/\s*2/.test(t)) rules.push({ kind: "stat", name: `${key}:prepare`, value: `level:${classLevel}:half` });
        else if (/<\$level\$>/.test(t)) rules.push({ kind: "stat", name: `${key}:prepare`, value: `level:${classLevel}` });
        else {
          const m = t.match(/<\$(\w+)_mod\$>/);
          if (m) rules.push({ kind: "stat", name: `${key}:prepare`, value: `${abilFull(m[1])}:modifier` });
        }
      }
    }
    // Share slots with other classes when multiclassing.
    const prog = c.casterProgression as string | undefined;
    if (prog === "full" || prog === "1/2" || prog === "1/3" || prog === "artificer") {
      for (let l = 1; l <= 20; l++) {
        const cnt = (lvl: number) =>
          prog === "full"
            ? lvl
            : prog === "1/2"
              ? c.edition === "one"
                ? Math.ceil(lvl / 2)
                : Math.floor(lvl / 2)
              : prog === "artificer"
                ? Math.ceil(lvl / 2)
                : lvl < 3
                  ? 0
                  : Math.floor(lvl / 3);
        const d = cnt(l) - cnt(l - 1);
        if (d)
          rules.push({
            kind: "stat",
            name: "multiclass:spellcasting:level",
            value: String(d),
            level: l,
            requirements: "ID_INTERNAL_GRANT_MULTICLASS",
          });
      }
    }
  }
  const prog = c.casterProgression as string | undefined;
  return { spellcasting, rules, shares: prog === "full" || prog === "1/2" || prog === "1/3" || prog === "artificer" };
}

/**
 * The features an entry refers to: in a "choose N" block (type "options") they are a choice; outside one, a class
 * feature it names is given with it. Refers by 5e.tools' refClassFeature ("Name|Class|ClassSource|Level|Source"),
 * refSubclassFeature ("Name|Class|ClassSource|Subclass|SubclassSource|Level|Source") and refOptionalfeature
 * ("Name|Source"). With `optionsOnly`, plain references are left alone (the subclass loop converts those already).
 */
function refRules(
  entries: unknown,
  label: string,
  level: number,
  data: { cf: J[]; sf: J[]; ctx: Ctx; out: AElement[]; progressed?: boolean },
  optionsOnly = false,
): ARule[] {
  const rules: ARule[] = [];
  const idOf = (ref: J): { id: string; type: string; optional?: string } | undefined => {
    if (ref.type === "refClassFeature") {
      const [name, cls, csrc, lv, src] = String(ref.classFeature).split("|");
      const f = data.cf.find(
        (x) =>
          x.name === name &&
          x.className === cls &&
          (x.classSource ?? "PHB") === (csrc || x.classSource) &&
          String(x.level) === lv &&
          x.source === (src || csrc || "PHB"),
      );
      if (!f) return undefined;
      const id = ftId("CF", `${cls} ${name}`, f.source, String(f.level));
      if (!data.out.some((o) => o.id === id))
        data.out.push(featureElement(f, "5et class feature", "Class Feature", id, data.ctx, false, data.out));
      return { id, type: "Class Feature", ...(f.isClassFeatureVariant ? { optional: `${name} (${cls} ${f.level})` } : {}) };
    }
    if (ref.type === "refSubclassFeature") {
      const [name, , csrc, short, ssrc, lv, src] = String(ref.subclassFeature).split("|");
      const book = src || ssrc || csrc || "PHB";
      const hit = data.out.find((o) =>
        ["", "1", "2", "3", "4"].some((h) => o.id === ftId("SF", `${short ?? ""} ${name}`, book, `${lv ?? ""}${h}`)),
      );
      if (hit) return { id: hit.id, type: "Archetype Feature" };
      // A feature only reachable through a "choose" block (Hunter's Prey's Colossus Slayer): the subclass's own list
      // leaves it out, so it is made here. Without it the choice had no options and vanished.
      const f = data.sf.find((x) => x.name === name && x.subclassShortName === short && String(x.level) === lv && x.source === book);
      if (!f) return undefined;
      const id = ftId("SF", `${short} ${name}`, f.source, `${f.level}${f.header ?? ""}`);
      data.out.push(featureElement(f, "5et subclass feature", "Archetype Feature", id, data.ctx, false, data.out));
      return { id, type: "Archetype Feature" };
    }
    if (ref.type === "refOptionalfeature") {
      const [name, src] = String(ref.optionalfeature).split("|");
      return { id: ftId("OPT", name, src || "PHB"), type: "Optional Feature" };
    }
    return undefined;
  };
  // "The benefits are based on the environment you chose for your Storm Aura": a later block of the same options is
  // not a new choice. The earlier option of the same name grants each one at its level, so one pick at 3rd level
  // decides 6th and 14th too (5e.tools wrote three choices of environment). A requirement on the subclass's own grant
  // would not do: what reaches the character only through an element does not count for that element's requirements.
  let follows = false;
  const earlierOf = (ref: J): string | undefined => {
    if (ref.type !== "refSubclassFeature") return undefined;
    const [name, , , short, , lv] = String(ref.subclassFeature).split("|");
    const first = data.sf
      .filter((x) => x.name === name && x.subclassShortName === short && Number(x.level) < Number(lv))
      .sort((a, b) => a.level - b.level)[0];
    return first ? ftId("SF", `${short} ${name}`, first.source, `${first.level}${first.header ?? ""}`) : undefined;
  };
  const walk = (x: unknown, inOptions: boolean) => {
    if (Array.isArray(x)) {
      if (x.some((y) => typeof y === "string" && /\byou chose for your\b/i.test(y))) follows = true;
      for (const y of x) walk(y, inOptions);
      return;
    }
    if (!x || typeof x !== "object") return;
    const e = x as J;
    if (e.type === "options" && Array.isArray(e.entries) && follows) {
      const pairs = (e.entries as J[]).map((ref) => ({ r: idOf(ref), was: earlierOf(ref) }));
      if (pairs.every((p) => p.r && p.was)) {
        for (const p of pairs) (data.ctx.follow ??= []).push({ to: p.was!, rule: { kind: "grant", type: p.r!.type, id: p.r!.id, level } });
        return;
      }
    }
    if (e.type === "options" && Array.isArray(e.entries)) {
      const refs = (e.entries as J[]).map(idOf).filter(Boolean) as { id: string; type: string }[];
      // No count means no choice: the character has them all (a Psi Warrior's three powers), or, for optional features,
      // the block only lists what a choice elsewhere may now take (Tasha's extra maneuvers and metamagic).
      if (e.count === undefined) {
        for (const r of refs) if (r.type !== "Optional Feature") rules.push({ kind: "grant", type: r.type, id: r.id, level });
        return;
      }
      // Optional features counted here ("choose three maneuvers") are the same picks the owner's progression already
      // offers ({"3": 3, "7": 5}): both together gave a Battle Master six maneuvers at 3rd level.
      if (data.progressed && refs.every((r) => r.type === "Optional Feature")) return;
      if (refs.length) {
        const types = [...new Set(refs.map((r) => r.type))];
        rules.push({
          kind: "select",
          type: types[0],
          name: `${label}: choose ${e.count ?? 1}`,
          supports: refs
            .filter((r) => r.type === types[0])
            .map((r) => r.id)
            .join("|"),
          number: Number(e.count) || 1,
          level,
        });
      }
      return;
    }
    if (!inOptions && !optionsOnly && e.type === "refClassFeature") {
      const r = idOf(e);
      // An optional class feature named inside another is still a choice (Tasha's Harness Divine Power, which the data
      // names under the Paladin's Sacred Oath: every 2014 Paladin had it, while the Cleric's was offered).
      if (r?.optional)
        rules.push({
          kind: "select",
          type: r.type,
          name: `Optional class feature: ${r.optional}`,
          supports: r.id,
          number: 1,
          level,
          optional: true,
        });
      else if (r) rules.push({ kind: "grant", type: r.type, id: r.id, level });
      return;
    }
    if (e.entries) walk(e.entries, inOptions);
  };
  walk(entries, false);
  return rules;
}

/**
 * The options a subclass feature names in its own text, each with the features filed under it: "choose one of the
 * following armor models: Guardian or Infiltrator" (the Armorer). 5e.tools writes no "options" block for these, so the
 * features of every option were all given. An option is a named entry holding references (Tasha's) or a referenced
 * feature of that name (the 2025 book). Undefined unless every name leads to at least one feature: a list of damage
 * types or skills is another reader's.
 */
function namedOptionGroups(
  f: J,
  lookup: (uid: string) => J | undefined,
): { name: string; features: J[]; entries: unknown[] }[] | undefined {
  const entries = (Array.isArray(f.entries) ? f.entries : []) as unknown[];
  const text = stripTags(entries.filter((e) => typeof e === "string").join(" "));
  const m = /\bchoose one of the following ([a-z' ]+?): ([^.]+)\./i.exec(text);
  if (!m) return undefined;
  const names = m[2]
    .split(/,\s*(?:or\s+)?|\s+or\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (names.length < 2) return undefined;
  const named = new Map<string, J>();
  const refsIn = (x: unknown, top: boolean, found: J[] = []): J[] => {
    if (Array.isArray(x)) for (const y of x) refsIn(y, top, found);
    else if (x && typeof x === "object") {
      const e = x as J;
      if (e.type === "refSubclassFeature") {
        const g = lookup(String(e.subclassFeature));
        if (g) found.push(g);
      } else {
        if (top && e.name) named.set(String(e.name).toLowerCase(), e);
        refsIn(e.entries, top, found);
        refsIn(e.items, top, found);
      }
    }
    return found;
  };
  const all = refsIn(entries, true);
  const groups = names.map((asWritten) => {
    const entry = named.get(asWritten.toLowerCase());
    const own = all.find((x) => String(x.name).toLowerCase() === asWritten.toLowerCase());
    // The name as the entry or the feature writes it (the sentence is read in lower case).
    const name = String(entry?.name ?? own?.name ?? asWritten);
    return entry
      ? { name, features: refsIn(entry.entries, false), entries: (entry.entries as unknown[]) ?? [] }
      : { name, features: own ? [own] : [], entries: (own?.entries as unknown[]) ?? [] };
  });
  return groups.every((g) => g.features.length) ? groups : undefined;
}

function convertClass(c: J, data: { cf: J[]; sc: J[]; sf: J[] }, ctx: Ctx, out: AElement[]): void {
  const id = ftId("CLASS", c.name, c.source);
  const mcId = `${id}_MULTICLASS`;
  const lname = String(c.name).toLowerCase();
  const first = { requirements: `!${mcId}` };
  const rules: ARule[] = [];
  const setters: Record<string, SetterValue> = { hd: set(`d${c.hd?.faces ?? 8}`) };
  const gained: ARule[] = [];

  for (const a of (c.proficiency as string[]) ?? [])
    rules.push({ kind: "grant", type: "Proficiency", id: `ID_5ET_SAVE_${slug(abilFull(a))}`, ...first });
  const sp = c.startingProficiencies ?? {};
  const mc = c.multiclassing ?? {};
  const armorGrant = (a: string): string | undefined => {
    const k = String(typeof a === "string" ? a : ((a as J).proficiency ?? ""))
      .split("|")[0]
      .toLowerCase();
    return k === "light"
      ? "ID_5ET_PROF_ARMOR_LIGHT"
      : k === "medium"
        ? "ID_5ET_PROF_ARMOR_MEDIUM"
        : k === "heavy"
          ? "ID_5ET_PROF_ARMOR_HEAVY"
          : k === "shield"
            ? "ID_5ET_PROF_ARMOR_SHIELD"
            : undefined;
  };
  for (const a of sp.armor ?? []) {
    const g = armorGrant(a);
    if (g) rules.push({ kind: "grant", type: "Proficiency", id: g, ...first });
  }
  const weaponId = (k: string) => {
    const wid = ftId("PROF_WEAPON", k, "ALL");
    if (!out.some((o) => o.id === wid))
      out.push(base(wid, `Weapon Proficiency (${cap(k)})`, "Proficiency", "5etools", { compendiumHidden: true }));
    return wid;
  };
  // Weapons by kind and property: "Martial weapons that have the {@filter Finesse or Light|items|type=martial
  // weapon|property=finesse;light} property" (the 2024 Rogue and Monk) is every such weapon, not one named that.
  const PROPERTY: Record<string, string> = {
    finesse: "F",
    light: "L",
    heavy: "H",
    reach: "R",
    thrown: "T",
    "two-handed": "2H",
    versatile: "V",
    ammunition: "A",
    loading: "LD",
  };
  const byFilter = (text: string): string[] | undefined => {
    const f = /\{@filter [^|}]*\|items\|([^}]*)\}/.exec(text)?.[1];
    if (!f) return undefined;
    const params = new Map(f.split("|").map((x) => x.split("=") as [string, string]));
    const cat = /\b(simple|martial)\b/.exec(params.get("type") ?? "")?.[1];
    const props = new Set(
      (params.get("property") ?? "")
        .split(";")
        .map((x) => PROPERTY[x.trim().toLowerCase()])
        .filter(Boolean),
    );
    const names = new Set<string>();
    for (const b of ctx.baseItems.values()) {
      if (!b.weaponCategory || (cat && b.weaponCategory !== cat)) continue;
      const has = ((b.property ?? []) as unknown[]).map((x) => String(typeof x === "string" ? x : ((x as J).uid ?? "")).split("|")[0]);
      if (!props.size || has.some((x) => props.has(x))) names.add(String(b.name).toLowerCase());
    }
    return [...names].sort();
  };
  const weaponGrants = (w: unknown): string[] => {
    // An optional proficiency is the DM's to give (the Artificer's firearms), not the class's.
    if (w && typeof w === "object" && (w as J).optional) return [];
    const text = String(typeof w === "string" ? w : ((w as J).proficiency ?? ""));
    const filtered = byFilter(text);
    if (filtered) return filtered.map(weaponId);
    const k = weaponName(text);
    if (k === "simple") return ["ID_5ET_PROF_WEAPON_SIMPLE"];
    if (k === "martial") return ["ID_5ET_PROF_WEAPON_MARTIAL"];
    return k ? [weaponId(k)] : [];
  };
  for (const w of sp.weapons ?? []) for (const g of weaponGrants(w)) rules.push({ kind: "grant", type: "Proficiency", id: g, ...first });
  for (const r of skillRules(sp.skills, c.name)) rules.push({ ...r, ...first } as ARule);
  // Through trainingRules, so sets written side by side are a choice of one (a Monk: one type of artisan's tools or
  // one musical instrument; before, both were given).
  for (const r of trainingRules({ toolProficiencies: sp.toolProficiencies }, c.name, out, ctx, `${id}_START`))
    rules.push({ ...r, ...first } as ARule);
  for (const r of profRules({ toolProficiencies: mc.proficienciesGained?.toolProficiencies }, c.name, out)) gained.push(r);
  for (const a of mc.proficienciesGained?.armor ?? []) {
    const g = armorGrant(a);
    if (g) gained.push({ kind: "grant", type: "Proficiency", id: g });
  }
  for (const w of mc.proficienciesGained?.weapons ?? [])
    for (const g of weaponGrants(w)) gained.push({ kind: "grant", type: "Proficiency", id: g });
  for (const r of skillRules(mc.proficienciesGained?.skills, c.name)) gained.push(r);

  // Features by level, and the subclass choice.
  const subTag = `5et subclass of ${id}`;
  let subLevel: number | undefined;
  const asiLevels: number[] = [];
  const variants = new Map<string, string>();
  const replacements: { name: string; by: string }[] = [];
  const granted = new Map<string, string>();
  for (const ref of (c.classFeatures as J[]) ?? []) {
    const str: string = typeof ref === "string" ? ref : ref.classFeature;
    const [name, , csrc, lv] = str.split("|");
    const level = parseInt(lv, 10);
    const gainSub = typeof ref === "object" && ref.gainSubclassFeature;
    if (gainSub && subLevel === undefined) subLevel = level;
    const feat = data.cf.find(
      (f) => f.name === name && f.className === c.name && f.level === level && (f.classSource ?? c.source) === (csrc || c.source),
    );
    if (/^Ability Score Improvement$/i.test(name)) {
      asiLevels.push(level);
      continue;
    }
    if (!feat) continue;
    const fid = ftId("CF", `${c.name} ${name}`, feat.source, String(level));
    const generic = name === "Subclass Feature" || name === c.subclassTitle;
    out.push(featureElement(feat, "5et class feature", "Class Feature", fid, ctx, generic, out));
    // An optional class feature (Tasha's: Deft Explorer, Favored Foe) is a choice, not a given; its later parts
    // ("Deft Explorer Improvement") come with it, and the feature it replaces goes when it is taken.
    if (feat.isClassFeatureVariant) {
      const base = [...variants.keys()].find((v) => name !== v && name.startsWith(v));
      if (base) {
        // Given by the optional feature itself, at this class level. As a grant of the class that asks for the
        // feature, it never came: the class's own choice is not "from elsewhere" (a Ranger with Deft Explorer had
        // neither Roving nor Tireless, audit 2026-12-24).
        out.find((o) => o.id === variants.get(base))?.rules.push({ kind: "grant", type: "Class Feature", id: fid, level });
        continue;
      }
      variants.set(name, fid);
      rules.push({
        kind: "select",
        type: "Class Feature",
        name: `Optional class feature: ${name} (${c.name} ${level})`,
        supports: fid,
        number: 1,
        level,
        optional: true,
      });
      const replaced = /replaces the (.+?) feature/i.exec(stripTags(JSON.stringify(feat.entries ?? [])))?.[1];
      if (replaced) replacements.push({ name: replaced, by: fid });
      continue;
    }
    granted.set(fid, name);
    rules.push({ kind: "grant", type: "Class Feature", id: fid, level });
    // On the feature itself, so a feature an optional one replaces (Favored Foe for Favored Enemy) takes them along.
    {
      const fav = favoredChoices(feat, fid, level, ctx, out);
      const el = out.find((o) => o.id === fid);
      if (el && fav.length) el.rules.push(...fav);
    }
    // "Choose one of these" blocks inside the feature (the 2024 Cleric's Divine Order: Protector or Thaumaturge) are
    // a choice; a feature it simply refers to (Monk's Focus: Flurry of Blows) is given with it.
    rules.push(
      ...refRules(feat.entries, `${name} (${c.name} ${level})`, level, {
        cf: data.cf,
        sf: data.sf,
        ctx,
        out,
        progressed: !!(c.optionalfeatureProgression as J[] | undefined)?.length,
      }),
    );
  }
  // The replaced feature itself requires the optional one's absence, as Aurora's content does (a requirement on the
  // class's own grant would not see a choice the class itself offers).
  for (const { name, by } of replacements) {
    for (const [fid, fname] of granted) {
      if (fname.toLowerCase() !== name.toLowerCase()) continue;
      const el = out.find((o) => o.id === fid);
      if (el) el.requirements = el.requirements ? `${el.requirements},!${by}` : `!${by}`;
    }
  }
  // Later features that only add to a replaced one go with it ("Natural Explorer improvement", "Favored Enemy
  // improvement"). One that adds to two features ("Favored Enemy and Natural Explorer improvements") stays until both
  // are replaced, and what it asks for on behalf of one of them (the favored enemy's language) goes with that one.
  const replacedBy = new Map(replacements.map((x) => [x.name.toLowerCase(), x.by]));
  for (const [fid, fname] of granted) {
    const parts = /^(.+?) improvements?$/i
      .exec(fname)?.[1]
      .toLowerCase()
      .split(/\s+and\s+/);
    if (!parts?.some((x) => replacedBy.has(x))) continue;
    const el = out.find((o) => o.id === fid);
    if (!el) continue;
    if (parts.every((x) => replacedBy.has(x))) {
      const not = parts.map((x) => `!${replacedBy.get(x)}`);
      const req = not.length > 1 ? `(${not.join("||")})` : not[0];
      el.requirements = el.requirements ? `${el.requirements},${req}` : req;
    }
    if (parts.length > 1)
      for (const part of parts) if (replacedBy.has(part)) (ctx.partGates ??= []).push({ id: fid, part, by: replacedBy.get(part)! });
  }
  // An Ability Score Improvement is one choice: a feat, or the improvement itself (2014: +2 to one score or +1 to two;
  // 2024: the Ability Score Improvement feat among the feats). Before, both could be taken.
  for (const level of asiLevels) {
    rules.push({
      kind: "select",
      type: "Feat",
      name: `Ability Score Improvement or feat (level ${level})`,
      supports: c.edition === "one" ? "5et feat" : "5et feat||5et asi choice",
      number: 1,
      level,
    });
  }
  rules.push(...optionalFeatureRules(c));
  // Feats a class takes at set levels, by category (2024: the Fighting Style feat at 1, the Epic Boon at 19).
  for (const fp of (c.featProgression as J[]) ?? []) {
    // The Epic Boon is "an Epic Boon feat or another feat of your choice for which you qualify" (2024 PHB, every class's
    // 19th level): any feat, each by its own requirements. Offering boons alone ruled out a legal Alert or Athlete there.
    const cats = ((fp.category as string[]) ?? []).filter((x) => x !== "EB").map((x) => `category ${x}`);
    const any = ((fp.category as string[]) ?? []).includes("EB");
    for (const [lv, n] of Object.entries((fp.progression as J) ?? {}))
      rules.push({
        kind: "select",
        type: "Feat",
        name: `${fp.name ?? "Feat"} (${c.name} ${lv})`,
        // By category, with the feats written for one class's feature (the Paladin's Blessed Warrior, "FS:P").
        supports: cats.length && !any ? `(5et feat||5et feat of a class),(${cats.join("||")})` : "5et feat",
        number: Number(n) || 1,
        level: Number(lv),
      });
  }
  // Weapon Mastery (2024): the masteries known at each level, chosen from the weapons that have one.
  const mastery = c.itemMasteriesProgression as Record<string, number> | undefined;
  if (mastery) {
    // The class's own wording limits the kinds: a Barbarian masters "Simple or Martial Melee weapons" only; the others
    // any they are trained with, which each option asks itself (masteryTraining).
    const own = data.cf.find((f) => f.name === "Weapon Mastery" && f.className === c.name && f.classSource === c.source);
    const meleeOnly = /kinds? of [^.]*\bMelee weapons of your choice/i.test(
      JSON.stringify(own?.entries ?? []).replace(/\{@\w+ ([^|}]*)[^}]*\}/g, "$1"),
    );
    let had = 0;
    for (const [lv, n] of Object.entries(mastery).sort((a, b) => Number(a[0]) - Number(b[0]))) {
      if (Number(n) > had)
        rules.push({
          kind: "select",
          type: "Class Feature",
          name: `Weapon Mastery (${c.name} ${lv})`,
          supports: meleeOnly ? "5et weapon mastery,mastery melee" : "5et weapon mastery",
          number: Number(n) - had,
          level: Number(lv),
        });
      had = Math.max(had, Number(n));
    }
  }
  if (subLevel !== undefined)
    rules.push({
      kind: "select",
      type: "Archetype",
      name: c.subclassTitle ?? `${c.name} Subclass`,
      supports: subTag,
      number: 1,
      level: subLevel,
    });

  // Spellcasting: tables become per-level stat steps so everything flows through the same rules.
  const casting = castingRules(c, c.name, [c.name], lname);
  const spellcasting = casting.spellcasting;
  // "Choose two spells from any classes … The chosen spells … are included in the number in the Spells Known column"
  // (the 2014 Bard's Magical Secrets at 10, 14 and 18): that many of the level's spells known come from any class's
  // list, of a level the class can cast or a cantrip. Without it a 5e.tools Bard could take none.
  const secrets = new Map<number, number>();
  for (const f of data.cf) {
    if (f.className !== c.name || (f.classSource ?? c.source) !== c.source) continue;
    const t = stripTags(JSON.stringify(f.entries ?? []));
    const m = /choose (two|three|\d+) (?:additional )?spells from any class/i.exec(t);
    if (m && /included in the number in the spells known column|count as \w+ spells for you/i.test(t))
      secrets.set(Number(f.level), ({ two: 2, three: 3 } as Record<string, number>)[m[1].toLowerCase()] ?? Number(m[1]));
  }
  // The class's own spells (2024: the Paladin's Divine Smite at 2 and Find Steed at 5, the Ranger's Hunter's Mark,
  // the Druid's Speak with Animals, the Warlock's Contact Other Plane, always prepared), at its class level. Before,
  // only species, feats and subclasses read this, and a 5e.tools Paladin had no Divine Smite. Magical Secrets is in
  // the same field as extra picks, but the rule takes them out of the spells known: that is done just below.
  const ownSpells = ((c.additionalSpells as J[] | undefined) ?? []).filter(
    (a) => !(secrets.size && /magical secrets/i.test(String(a.name ?? ""))),
  );
  if (ownSpells.length) rules.push(...additionalSpellRules(ownSpells, c.name, c.source, out).rules);
  // The class's own expanded list (the 2024 Bard's Magical Secrets: {"10": [{"all": "level=1;2;3;4;5|class=Cleric;
  // Druid;Wizard"}], "s6": ...}): from that class level the named classes' lists join the class's own, for the spells
  // it prepares; the level it can cast bounds them as it does its own list ("s6": once it has such slots). Only a
  // subclass's expanded list was read, so a 5e.tools or free-rules Bard 10 could prepare no Cleric, Druid or Wizard
  // spell (audit 2026-12, findings 37 and 59). No description, so the widening does not reach cantrip choices
  // (RULES-DECISIONS: Magical Secrets says "your new prepared spells").
  const widened = new Map<number, Set<string>>();
  for (const a of ownSpells) {
    const keys = Object.keys((a.expanded as J) ?? {});
    // "s6": once the class has slots of that level. The level it can cast bounds every list already, so such a key
    // only says which lists: they come with the block's first class level (the Bard's 10), or from the start.
    const first = Math.min(...keys.filter((k) => /^\d+$/.test(k)).map(Number), Infinity);
    for (const k of keys) {
      const at = /^\d+$/.test(k) ? Number(k) : Number.isFinite(first) ? first : 1;
      const v = (a.expanded as J)[k];
      for (const x of (Array.isArray(v) ? v : []) as unknown[]) {
        const all = x && typeof x === "object" ? String((x as J).all ?? "") : "";
        for (const name of (/class=([^|]+)/i.exec(all)?.[1] ?? "").split(";").map((n) => titleCase(n.trim())))
          if (name) (widened.get(at) ?? widened.set(at, new Set()).get(at)!).add(name);
      }
    }
  }
  // A list a lower level already gave is not given again.
  const had = new Set<string>();
  for (const at of [...widened.keys()].sort((x, y) => x - y)) {
    const lists = [...widened.get(at)!].filter((n) => !had.has(n));
    if (!lists.length) continue;
    for (const n of lists) had.add(n);
    const wid = ftId("CLASS", `${c.name} expanded spell list`, c.source, String(at));
    out.push(
      base(wid, `${c.name}: expanded spell list`, "Grants", srcName(ctx, c.source), {
        compendiumHidden: true,
        spellcasting: {
          name: spellcasting?.name ?? c.name,
          ability: spellcasting?.ability ?? cap(abilFull(String(c.spellcastingAbility ?? "cha"))),
          prepare: false,
          list: [],
          extend: true,
          extendLists: lists,
        },
      }),
    );
    rules.push({ kind: "grant", type: "Grants", id: wid, ...(at > 1 ? { level: at } : {}) } as ARule);
  }
  for (const r of casting.rules) {
    const n = r.kind === "select" && r.name === `Spell known (${c.name})` ? secrets.get(Number(r.level)) : undefined;
    if (!n || r.kind !== "select") {
      rules.push(r);
      continue;
    }
    if (Number(r.number) > n) rules.push({ ...r, number: Number(r.number) - n });
    rules.push({
      ...r,
      name: `Magical Secrets (${c.name} ${r.level})`,
      supports: "($(spellcasting:slots)||0)",
      number: Math.min(n, Number(r.number)),
    });
  }
  if (casting.shares) gained.push({ kind: "grant", type: "Grants", id: "ID_INTERNAL_GRANT_MULTICLASS" });
  rules.push({ kind: "grant", type: "Grants", id: "ID_INTERNAL_GRANT_MULTICLASS", requirements: mcId });

  // Multiclass requirements: 2014 states them ({str: 13, or: [{str: 13, dex: 13}]}, "or" meaning any one of the
  // group); 2024 has them as the primary ability, 13 in it ([{str: true}, {dex: true}]: Strength or Dexterity).
  const reqObj = (mc.requirements ?? {}) as J;
  const reqParts = Object.entries(reqObj)
    .filter(([k]) => k in ABIL)
    .map(([k, v]) => `[${k}:${v}]`);
  const words: string[] = Object.entries(reqObj)
    .filter(([k]) => k in ABIL)
    .map(([k, v]) => `${cap(abilFull(k))} ${v}`);
  for (const group of (reqObj.or as J[]) ?? []) {
    const alts = Object.entries(group).filter(([k]) => k in ABIL);
    if (!alts.length) continue;
    reqParts.push(`(${alts.map(([k, v]) => `[${k}:${v}]`).join("||")})`);
    words.push(alts.map(([k, v]) => `${cap(abilFull(k))} ${v}`).join(" or "));
  }
  if (!reqParts.length && Array.isArray(c.primaryAbility) && c.primaryAbility.length) {
    const alts = (c.primaryAbility as J[]).map((o) => Object.keys(o).filter((k) => k in ABIL)).filter((ks) => ks.length);
    if (alts.length) {
      reqParts.push(`(${alts.map((ks) => ks.map((k) => `[${k}:13]`).join(",")).join("||")})`);
      words.push(alts.map((ks) => ks.map((k) => `${cap(abilFull(k))} 13`).join(" and ")).join(" or "));
    }
  }
  // The 2014 rolled alternative to the starting gear ("{@dice 5d4 × 10|...}"), as Plutonium offers it.
  const goldAlt = /\{@dice ([^|}]+)/.exec(String(c.startingEquipment?.goldAlternative ?? ""))?.[1]?.trim();
  if (goldAlt) setters["starting gold"] = set(goldAlt.replace(/\s*[×x*]\s*/g, " × "));
  const el = base(id, c.name, "Class", srcName(ctx, c.source), {
    setters,
    rules,
    spellcasting,
    // Sidekicks (Tasha's) are companions the DM runs, not classes a player character takes.
    compendiumHidden: !!c.isSidekick,
    description: `<p>${esc(c.name)}, from ${esc(srcName(ctx, c.source))}. Hit die d${c.hd?.faces ?? "?"}.</p>${equipmentHtml(c.startingEquipment)}`,
    multiclass: {
      id: mcId,
      requirements: reqParts.length ? `(${reqParts.join(",")})` : undefined,
      prerequisite: words.length ? words.join(", ") : undefined,
      setters: {},
      rules: gained,
    },
  });
  out.push(el);

  for (const s of data.sc.filter((x) => x.className === c.name && (x.classSource ?? c.source) === c.source)) {
    // 5e.tools lists the 2014 subclasses under the 2014 and the 2024 class alike; one id for both let the second
    // replace the first, and the 2014 class lost its subclasses. The class's book joins the id when it differs.
    const sid = ftId("SUBCLASS", `${c.name} ${s.shortName ?? s.name}`, s.source, c.source !== s.source ? `for ${c.source}` : "");
    if (c.source !== s.source) (ctx.copiedFor ??= []).push({ subclass: sid, classId: el.id, classSource: String(c.source) });
    const srules: ARule[] = [];
    // The subclass's features, as its own list names them ("Undead Thralls|Wizard||Necromancy||6"): a 2014 subclass
    // copied onto a 2024 class keeps its PHB features, which the class's source alone would not find (as Plutonium
    // reads these references: an empty class or subclass source is the PHB, an empty feature source the subclass's).
    // Without a list, the features that name this class and subclass.
    const refs = ((s.subclassFeatures as unknown[]) ?? [])
      .map((x) => String(typeof x === "string" ? x : ((x as J).subclassFeature ?? "")))
      .filter(Boolean);
    const lookup = (uid: string): J | undefined => {
      const [name, className, classSource, shortName, subSource, level, source] = uid.split("|").map((p) => p.trim());
      const cs = (classSource || "PHB").toLowerCase(),
        ss = (subSource || "PHB").toLowerCase(),
        fs = (source || subSource || "PHB").toLowerCase();
      return data.sf.find(
        (x) =>
          x.name.toLowerCase() === name.toLowerCase() &&
          String(x.className).toLowerCase() === className.toLowerCase() &&
          String(x.classSource ?? "PHB").toLowerCase() === cs &&
          String(x.subclassShortName).toLowerCase() === shortName.toLowerCase() &&
          String(x.subclassSource ?? "PHB").toLowerCase() === ss &&
          Number(x.level) === Number(level) &&
          String(x.source).toLowerCase() === fs,
      );
    };
    // The listed features, then every feature they refer to outside a "choose" block ("Battle Smith" at level 3 holds
    // Steel Defender, Battle Ready and the tool proficiency as references): those are part of the subclass too.
    const byRef: J[] = [];
    const queue = refs.map(lookup).filter((x): x is J => !!x);
    while (queue.length) {
      const f = queue.shift()!;
      if (byRef.includes(f)) continue;
      byRef.push(f);
      const walk = (x: unknown) => {
        if (Array.isArray(x)) {
          for (const y of x) walk(y);
          return;
        }
        if (!x || typeof x !== "object") return;
        const e = x as J;
        if (e.type === "options") return;
        if (e.type === "refSubclassFeature") {
          const g = lookup(String(e.subclassFeature));
          if (g && !byRef.includes(g)) queue.push(g);
          return;
        }
        if (e.entries) walk(e.entries);
        // A list's items too: Tasha's Armorer names each armor model's features in a list, and they were never made.
        if (e.items) walk(e.items);
      };
      walk(f.entries);
    }
    const variantsOf: { name: string; by: string }[] = [];
    const features = byRef.length
      ? byRef
      : data.sf.filter(
          (x) =>
            x.className === c.name &&
            x.subclassShortName === (s.shortName ?? s.name) &&
            (x.subclassSource ?? s.source) === s.source &&
            (x.classSource ?? c.source) === c.source,
        );
    // Features that belong to an option a feature names ("choose one of the following armor models"): the option gives
    // them, not the subclass. A later feature named as an option is that option's too (Perfected Armor's Guardian).
    const sfId = (x: J) => ftId("SF", `${s.shortName ?? s.name} ${x.name}`, x.source, `${x.level}${x.header ?? ""}`);
    const optionGroups = new Map<J, NonNullable<ReturnType<typeof namedOptionGroups>>>();
    const inOption = new Set<J>();
    for (const f of features) {
      const groups = namedOptionGroups(f, lookup);
      if (!groups) continue;
      for (const g of groups)
        for (const x of features)
          if (x !== f && !g.features.includes(x) && String(x.name).toLowerCase() === g.name.toLowerCase()) g.features.push(x);
      optionGroups.set(f, groups);
      for (const g of groups) for (const x of g.features) inOption.add(x);
    }
    for (const f of features) {
      const fid = ftId("SF", `${s.shortName ?? s.name} ${f.name}`, f.source, `${f.level}${f.header ?? ""}`);
      // A feature two copies of one subclass share (the PHB subclass and its copy for the 2024 class) is one element,
      // granted by both.
      const had = out.some((o) => o.id === fid);
      if (!had) out.push(featureElement(f, "5et subclass feature", "Archetype Feature", fid, ctx, f.name === s.name, out));
      // An optional subclass feature (Tasha's Blessed Strikes, Primal Companion) is a choice, as a class's is, and the
      // feature it replaces goes when it is taken. Granted, a Cleric had Divine Strike and Blessed Strikes both.
      if (f.isClassFeatureVariant) {
        srules.push({
          kind: "select",
          type: "Archetype Feature",
          name: `Optional class feature: ${f.name} (${s.shortName ?? s.name} ${f.level})`,
          supports: fid,
          number: 1,
          level: f.level,
          optional: true,
        });
        const replaced = /replaces the (.+?) feature/i.exec(stripTags(JSON.stringify(f.entries ?? [])))?.[1]?.toLowerCase();
        if (replaced) variantsOf.push({ name: replaced, by: fid });
      } else if (!inOption.has(f)) srules.push({ kind: "grant", type: "Archetype Feature", id: fid, level: f.level });
      const groups = optionGroups.get(f);
      if (groups) {
        const ids = groups.map((g) => {
          const oid = `${fid}_CHOICE_${slug(g.name)}`;
          if (!out.some((o) => o.id === oid))
            out.push(
              base(oid, g.name, "Training Option", srcName(ctx, f.source), {
                compendiumHidden: true,
                description: entriesHtml(g.entries as J),
                rules: g.features.map((x) => ({ kind: "grant", type: "Archetype Feature", id: sfId(x), level: x.level }) as ARule),
              }),
            );
          return oid;
        });
        srules.push({
          kind: "select",
          type: "Training Option",
          name: `${f.name}: choose one`,
          supports: ids.join("|"),
          number: 1,
          level: f.level,
        });
      }
      srules.push(...proseChoiceRules(f, fid, f.level, ctx, out));
      srules.push(
        ...refRules(
          f.entries,
          `${f.name} (${s.shortName ?? s.name} ${f.level})`,
          f.level,
          { cf: data.cf, sf: data.sf, ctx, out, progressed: !!(s.optionalfeatureProgression as J[] | undefined)?.length },
          true,
        ),
      );
    }
    // The replaced feature requires the optional one's absence (Divine Strike: !Blessed Strikes), as for a class.
    for (const { name, by } of variantsOf) {
      for (const f of features) {
        if (String(f.name).toLowerCase() !== name || f.isClassFeatureVariant) continue;
        const el = out.find((o) => o.id === ftId("SF", `${s.shortName ?? s.name} ${f.name}`, f.source, `${f.level}${f.header ?? ""}`));
        if (el && !String(el.requirements ?? "").includes(`!${by}`))
          el.requirements = el.requirements ? `${el.requirements},!${by}` : `!${by}`;
      }
    }
    // A subclass that casts (Eldritch Knight, Arcane Trickster): its list is the class whose spells it expands with.
    const expandedFrom = [...JSON.stringify(s.additionalSpells ?? []).matchAll(/class=([A-Za-z ]+)/g)].map((m) => m[1].trim());
    const castText = features
      .filter((f) => /spellcasting/i.test(String(f.name)))
      .map((f) => JSON.stringify(f.entries ?? ""))
      .join(" ")
      .replace(/\{@\w+ ([^|}]*)[^}]*\}/g, "$1");
    const limit = schoolLimit(castText);
    if (limit) note("a school limit on a subclass's spells", { name: String(s.name), type: "Archetype" }, true);
    const subCasting = castingRules(s, s.shortName ?? s.name, expandedFrom.length ? [...new Set(expandedFrom)] : [c.name], lname, limit);
    // A subclass's spells are its class's (domain, oath and patron spells; Arcana Domain's Arcane Mastery picks count as
    // Cleric spells), or its own casting's where it has one. Named after the subclass, the sheet put a Cleric 17's
    // Arcane Mastery spells on a Wizard 3's line. The labels and spell-set ids keep the subclass's name (saved picks).
    const castName = subCasting.spellcasting?.name ?? c.name;
    const recast = (rs: ARule[]) =>
      rs.map((r) =>
        (r.kind === "grant" || r.kind === "select") && (r as { spellcasting?: string }).spellcasting === s.name
          ? ({ ...r, spellcasting: castName } as ARule)
          : r,
      );
    const before = out.length;
    // A 2014 subclass copied onto a class of another book: its unsourced spells follow the class's rules (the 2024
    // Cleric's Twilight Domain prepares the 2024 Sleep, the 2014 Cleric's the 2014 one; resolveSpellRefs).
    const underClass = (rs: ARule[]) =>
      c.source === s.source
        ? rs
        : rs.map((r) =>
            r.kind === "grant" && String(r.id).startsWith("SPELLREF:")
              ? ({ ...r, id: `${r.id}|${String(c.source).toLowerCase()}` } as ARule)
              : r,
          );
    // "A spell you choose must be a cantrip or a spell for which you have spell slots ... whenever you gain a Bard
    // level, you can replace one of the spells with another spell that meets these requirements" (PHB 2024, College of
    // Lore, Magical Discoveries): the data fixes the levels as they are when the feature arrives ("level=0;1;2;3" at
    // Bard 6), and a Lore Bard 10 could not hold a level 5 discovery. Such a choice follows the class's slots.
    const featureText = stripTags(JSON.stringify(features.map((f) => f.entries ?? "")));
    const bySlots =
      /must be a cantrip or a spell for which you have spell slots/i.test(featureText) &&
      /whenever you gain an? [\w ]+ level, you can replace/i.test(featureText);
    const followSlots = (rs: ARule[]) =>
      bySlots
        ? rs.map((r) =>
            r.kind === "select" && r.type === "Spell" && /\(0(?:\|\|\d)+\)/.test(String(r.supports))
              ? ({ ...r, supports: String(r.supports).replace(/\(0(?:\|\|\d)+\)/, "($(spellcasting:slots)||0)") } as ARule)
              : r,
          )
        : rs;
    // Spells added to a spellbook are never cantrips (PHB 2024, the Wizard's Savant features: "Choose two Wizard spells
    // from the Evocation school, each of which must be no higher than level 2, and add them to your spellbook for
    // free"; a spellbook holds spells of level 1 and higher, and the Cantrips column fixes the cantrips known). The
    // data's filter starts at level 0 ("level=0;1;2"), so an Evoker 3 could hold five Wizard cantrips for the table's
    // three and spend a Savant pick on one.
    const toSpellbook = /\badd [^.]*\bto your spellbook\b/i.test(featureText);
    const noCantrips = (rs: ARule[]) =>
      toSpellbook
        ? rs.map((r) =>
            r.kind === "select" && r.type === "Spell" && /\(0\|\|\d/.test(String(r.supports))
              ? ({ ...r, supports: String(r.supports).replace(/\(0\|\|(\d)/, "($1") } as ARule)
              : r,
          )
        : rs;
    srules.push(...noCantrips(followSlots(underClass(recast(additionalSpellRules(s.additionalSpells, s.name, s.source, out).rules)))));
    for (let k = before; k < out.length; k++) if (out[k].type === "Spell Set") out[k].rules = recast(out[k].rules);
    srules.push(...optionalFeatureRules(s, srules));
    srules.push(...subCasting.rules);
    // An expanded spell list (2014 Warlock patrons: "expanded": {"s1": ["faerie fire", "sleep"], ...}): those spells
    // join the class's list while the subclass is had, as Aurora's "extend" does. Unread, a 2014 Warlock could not learn
    // its patron's spells on 5e.tools content (found moving characters, 2026-11-16).
    const sets = spellSetsOf(s.additionalSpells);
    // Lists that differ by the set the player picks are that set's, not the subclass's: "the Genie Expanded Spells
    // table shows the genie spells ..., along with the spells associated in the table with your patron's kind" (TCE).
    // All four kinds' spells were offered to every Genie Warlock.
    const perSet = sets.length > 1 && new Set(sets.map((a) => JSON.stringify(a.expanded ?? null))).size > 1;
    const expanded = perSet ? [] : expandedRefs(s.additionalSpells);
    const expandTag = `5et expanded ${slug(s.source ?? "")} ${slug(s.shortName ?? s.name)}`.toLowerCase();
    if (perSet && !subCasting.spellcasting)
      sets.forEach((a, i) => {
        const el = out.slice(before).find((o) => o.id === `ID_5ET_SPELLSET_${slug(s.source)}_${slug(s.name)}_${i + 1}`);
        const spells = expandedRefs([a]);
        if (!el || !spells.length) return;
        const tag = `${expandTag} ${i + 1}`;
        (ctx.expanded ??= []).push({ tag, spells });
        el.spellcasting = {
          name: c.name,
          ability: cap(abilFull(String(c.spellcastingAbility ?? "cha"))),
          prepare: false,
          list: [],
          extend: true,
          extendLists: [tag],
        };
      });
    if (expanded.length && !subCasting.spellcasting) (ctx.expanded ??= []).push({ tag: expandTag, spells: expanded });
    out.push(
      base(sid, s.name, "Archetype", srcName(ctx, s.source), {
        supports: [subTag],
        rules: srules,
        spellcasting:
          subCasting.spellcasting ??
          (expanded.length
            ? {
                name: c.name,
                ability: cap(abilFull(String(c.spellcastingAbility ?? "cha"))),
                prepare: false,
                list: [],
                extend: true,
                extendLists: [expandTag],
              }
            : undefined),
        description: entriesHtml(s.entries ?? []),
      }),
    );
  }
}

// ---------------------------------------------------------------- additional spells and optional features

/**
 * Level gates in 5e.tools' spell data that the book's text does not have, by owner and book: the level as the data
 * has it, and the level the text gives. The 2024 Forest Gnome "always [has] the Speak with Animals spell prepared"
 * (PHB 2024, Gnomish Lineage) with no level named; the data files it under character level 3.
 */
const SPELL_LEVEL_FIXES: Record<string, Record<string, string>> = {
  "Gnome; Forest Gnome Lineage|XPHB": { "3": "1" },
};
function fixSpellLevels(adds: J[] | undefined, name: string, source: string): J[] | undefined {
  const fix = SPELL_LEVEL_FIXES[`${name}|${source}`];
  if (!fix || !adds) return adds;
  return adds.map((a) => {
    const mended: J = { ...a };
    for (const kind of ["innate", "known", "prepared"])
      if (a[kind] && typeof a[kind] === "object")
        mended[kind] = Object.fromEntries(Object.entries(a[kind] as J).map(([k, v]) => [fix[k] && !(fix[k] in a[kind]) ? fix[k] : k, v]));
    return mended;
  });
}

/** Collects the spell references under one additionalSpells section (innate/known/prepared), keyed by character level. */
function spellRefs(section: J | undefined): { level?: number; refs: unknown[]; uses: (string | undefined)[] }[] {
  const out: { level?: number; refs: unknown[]; uses: (string | undefined)[] }[] = [];
  for (const [k, v] of Object.entries(section ?? {})) {
    const level = k === "_" ? undefined : parseInt(k, 10);
    const refs: unknown[] = [];
    const uses: (string | undefined)[] = [];
    // How often, as 5e.tools nests it and Plutonium reads it: {"daily": {"1": [...]}} is once a long rest ("1e": once
    // each), {"rest": {"1": [...]}} once a short rest; "will" and "ritual" have no count.
    const walk = (x: unknown, period?: string, times?: string): void => {
      if (Array.isArray(x))
        for (const r of x) {
          refs.push(r);
          // "pb": as many times as the proficiency bonus (the 2024 Forest Gnome's Speak with Animals, read as once).
          uses.push(period && times ? `${times === "pb" ? "{{proficiency}}" : parseInt(times, 10) || 1}/${period}` : undefined);
        }
      else if (x && typeof x === "object")
        for (const [key, y] of Object.entries(x as J)) {
          if (key === "daily") walk(y, "Long Rest");
          else if (key === "rest") walk(y, "Short Rest");
          else if (period && !times) walk(y, period, key);
          else walk(y, period, times);
        }
    };
    walk(v);
    if (refs.length) out.push({ level: Number.isNaN(level) ? undefined : level, refs, uses });
  }
  return out;
}

/**
 * "ability": {"choose": ["int", "wis", "cha"]}: the player picks the spellcasting ability for these spells (the first
 * is the default), as Plutonium asks. Each pick sets "<casting>:spellcasting:ability:<ability>", which the engine
 * reads for the spell DC and attack. One place for every owner: species, feats (each spell-list version of Magic
 * Initiate too) and optional features.
 */
function castingAbilityChoice(ab: J, casting: string, ownerSource: string, out: AElement[]): ARule[] {
  if (!Array.isArray(ab?.choose) || ab.choose.length < 2) return [];
  const tag = `5et spell ability ${slug(ownerSource)} ${slug(casting)}`.toLowerCase();
  for (const k of ab.choose as string[]) {
    const full = abilFull(k);
    const oid = `ID_5ET_SPELLABILITY_${slug(ownerSource)}_${slug(casting)}_${slug(full)}`;
    if (!out.some((o) => o.id === oid))
      out.push(
        base(oid, cap(full), "Spellcasting Ability", "5etools", {
          compendiumHidden: true,
          supports: [tag],
          rules: [{ kind: "stat", name: `${casting.toLowerCase()}:spellcasting:ability:${full.toLowerCase()}`, value: "1" } as ARule],
          description: `<p>${esc(cap(full))} is the spellcasting ability for ${esc(casting)}'s spells.</p>`,
        }),
      );
  }
  return [{ kind: "select", type: "Spellcasting Ability", name: `Spellcasting ability (${casting})`, supports: tag, number: 1 } as ARule];
}

/** The spell sets an owner's data offers, without empty ones. */
function spellSetsOf(adds: J[] | undefined): J[] {
  // A set that holds nothing is no option: Primal Awareness's data has an empty set named after the feature it
  // replaces ("Primeval Awareness") beside its own, and asked the player to choose between nothing and its spells
  // (TCE p.57: the spells, nothing to choose; audit 2026-12-24).
  const real = (adds ?? []).filter((a) => ["innate", "known", "prepared", "expanded"].some((k) => a?.[k]));
  return real.length ? real : (adds ?? []);
}

/**
 * Rules for the spells a race, feat or feature adds. Fixed spells are resolved to element ids after conversion.
 * More than one entry in `additionalSpells` is a choice of one of them, as 5e.tools and Plutonium read it (Circle of
 * the Land's lands, Strixhaven Initiate's colleges, Divinely Favored's alignments): with `out`, each set becomes a
 * hidden option holding its own spells and spell choices, and the owner gets one choice among them.
 */
export function additionalSpellRules(
  adds: J[] | undefined,
  owner: string,
  ownerSource: string,
  out?: AElement[],
): { rules: ARule[]; ability?: string } {
  if (out) adds = spellSetsOf(adds);
  if (out && (adds?.length ?? 0) > 1) {
    const tag = `5et spell set ${slug(ownerSource)} ${slug(owner)}`.toLowerCase();
    let ability: string | undefined;
    adds!.forEach((set, i) => {
      const own = additionalSpellRules([set], owner, ownerSource, out);
      ability ??= own.ability;
      // An unnamed set is named by its first spells ("Light, Sacred Flame").
      const first =
        JSON.stringify(set)
          .match(/"([a-z][a-z' /-]+)(?:\|[a-z0-9]+)?(?:#c)?"/gi)
          ?.slice(0, 2)
          .map((x) => titleCase(plainName(x.replace(/"/g, "").split("|")[0].split("#")[0]))) ?? [];
      const label = set.name ? String(set.name) : first.join(", ") || `Option ${i + 1}`;
      out.push(
        base(`ID_5ET_SPELLSET_${slug(ownerSource)}_${slug(owner)}_${i + 1}`, `${owner}: ${label}`, "Spell Set", "5etools", {
          compendiumHidden: true,
          supports: [tag],
          rules: own.rules,
          description: `<p>${esc(label)}: the spells this choice of ${esc(owner)} gives.</p>`,
        }),
      );
    });
    return { rules: [{ kind: "select", type: "Spell Set", name: `${owner} spells`, supports: tag, number: 1 } as ARule], ability };
  }
  const rules: ARule[] = [];
  let ability: string | undefined;
  for (const a of adds ?? []) {
    const ab = a.ability;
    if (!ability && ab) ability = typeof ab === "string" ? ab : Array.isArray(ab?.choose) ? ab.choose[0] : undefined;
    if (out && !rules.some((r) => r.kind === "select" && r.type === "Spellcasting Ability"))
      rules.push(...castingAbilityChoice(ab, owner, ownerSource, out));
    for (const kind of ["innate", "known", "prepared"] as const) {
      for (const { level, refs, uses } of spellRefs(a[kind])) {
        for (const [i, r] of refs.entries()) {
          if (typeof r === "string") {
            const [name, src] = r.split("#")[0].split("|");
            // "hellish rebuke#2": cast as a 2nd-level spell. "#c" marks a cantrip.
            const castAt = Number(/#(\d)$/.exec(r)?.[1]) || undefined;
            rules.push({
              kind: "grant",
              type: "Spell",
              id: `SPELLREF:${name.trim().toLowerCase()}|${(src ?? "").toLowerCase()}|${ownerSource.toLowerCase()}`,
              level,
              spellcasting: owner,
              ...(uses[i] ? { uses: uses[i] } : {}),
              ...(castAt ? { castAt } : {}),
            } as ARule);
          } else if (r && Array.isArray((r as J).choose?.from)) {
            // {"choose": {"from": ["color spray", "disguise self", ...], "count": 2}}: so many of the listed spells
            // (Initiate of High Sorcery's moon spells). Resolved to every version of each, like tableSpellChoices.
            const from = ((r as J).choose.from as string[]).map((x) => String(x).split("#")[0].split("|"));
            rules.push({
              kind: "select",
              type: "Spell",
              name: `${owner} spell`,
              supports: from
                .map(([name, src]) => `SPELLREF:${name.trim().toLowerCase()}|${(src ?? "").toLowerCase()}|${ownerSource.toLowerCase()}`)
                .join("|"),
              number: Number((r as J).choose.count) || 1,
              level,
              spellcasting: owner,
              ...(uses[i] ? { uses: uses[i] } : {}),
              ...(kind === "prepared" ? { prepared: true } : {}),
            } as ARule);
          } else if (r && typeof (r as J).choose === "string") {
            rules.push({
              kind: "select",
              type: "Spell",
              name: `${owner} spell`,
              supports: spellChooseSupports(String((r as J).choose)),
              number: (r as J).count ?? 1,
              level,
              spellcasting: owner,
              ...(uses[i] ? { uses: uses[i] } : {}),
              ...(kind === "prepared" ? { prepared: true } : {}),
            } as ARule);
          }
        }
      }
    }
  }
  return { rules, ability };
}

/**
 * "You know a number of runes equal to half your proficiency bonus (rounded down), chosen from the Rune Spells table"
 * (Rune Shaper): 5e.tools lists every spell of that table as granted, but the text makes them a choice. The table's
 * spells become choices, one at character level 1 and one more each time half the proficiency bonus grows (9, 17);
 * spells outside the table stay granted. Aurora models it the same way with three selects.
 */
export function tableSpellChoices(f: J, rules: ARule[]): ARule[] {
  const text = JSON.stringify(f.entries ?? []);
  const m = text.match(/know a number of (\w+) equal to half your proficiency bonus \(rounded down\), chosen from the ([^.]+?) table/i);
  if (!m) return rules;
  const tables: J[] = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      if ((x as J).type === "table") tables.push(x as J);
      Object.values(x as J).forEach(walk);
    }
  };
  walk(f.entries);
  const names = new Set(
    tables.flatMap((t) => [...JSON.stringify(t.rows ?? []).matchAll(/\{@spell ([^|}]+)/gi)].map((x) => x[1].trim().toLowerCase())),
  );
  const inTable = (r: ARule) =>
    r.kind === "grant" && String(r.id).startsWith("SPELLREF:") && names.has(String(r.id).slice(9).split("|")[0]);
  const options = rules.filter(inTable).map((r) => String((r as { id: string }).id));
  if (options.length < 2) return rules;
  const kept = rules.filter((r) => !inTable(r));
  const noun = titleCase(m[1].replace(/s$/i, ""));
  const spellcasting = (rules.find(inTable) as { spellcasting?: string }).spellcasting;
  const nth = ["", "2nd ", "3rd "];
  kept.push(
    ...[1, 9, 17].map(
      (level, i) =>
        ({
          kind: "select",
          type: "Spell",
          name: `${nth[i]}${noun} Spell (${f.name})`,
          supports: options.join("|"),
          number: 1,
          ...(i ? { level } : {}),
          spellcasting,
        }) as ARule,
    ),
  );
  return kept;
}

/** Innate casting for a species or feat: no spell list of its own, just the ability that sets the save DC. */
function castingFor(name: string, ability?: string): AElement["spellcasting"] {
  return { name, ability: cap(abilFull(ability ?? "int")), prepare: false, list: [], extendLists: [] };
}

/** Tag an optional feature offers for one feature type such as "FS:F" or "EI". */
const optTag = (t: string) => `opt-${t}`;

function convertOptionalFeature(o: J, ctx: Ctx): AElement {
  const types = ((o.featureType as string[]) ?? []).map(optTag);
  const html = entriesHtml(o.entries);
  const pre = (o.prerequisite as J[] | undefined) ?? [];
  const lv = pre.map((p) => p.level?.level).find((n) => typeof n === "number") as number | undefined;
  const rules = additionalSpellRules(o.additionalSpells, o.name, o.source).rules;
  rules.push(...optionalFeatureRules(o, rules), ...familiarFormRules(o));
  // A feat the option gives outright, by category (the 2024 invocation Lessons of the First Ones: "one Origin feat of
  // your choice", progression "*"). Unread, the invocation gave nothing on 5e.tools content (found 2026-11-12, when
  // a moved Warlock's origin feat had no place).
  for (const fp of (o.featProgression as J[]) ?? []) {
    const cats = ((fp.category as string[]) ?? []).map((x) => `category ${x}`);
    const n = Object.values((fp.progression as J) ?? {}).reduce((t: number, x) => t + (Number(x) || 0), 0);
    if (n > 0)
      rules.push({
        kind: "select",
        type: "Feat",
        name: `${fp.name ?? "Feat"} (${o.name})`,
        supports: cats.length ? `5et feat,(${cats.join("||")})` : "5et feat",
        number: n,
      });
  }
  return base(ftId("OPT", o.name, o.source), o.name, "Optional Feature", srcName(ctx, o.source), {
    supports: ["5et optional feature", ...types],
    // What the option asks (a level in its class, a pact, a spell): it was kept only as a note of the level, and a
    // Warlock 2 could take Lifedrinker, a Four Elements Monk 6 Breath of Winter (found 2026-12-07).
    requirements: prerequisiteOf(pre, []),
    rules,
    description: html,
    sheet: { display: true, descriptions: [{ text: html }] },
    setters: lv ? { level: set(String(lv)) } : {},
  });
}

/** An option its text lets a character take again ("You can learn this infusion multiple times", "gain this … more than once"). */
const repeatableOption = (o: J): boolean =>
  /\byou can (?:learn|gain|take|select|choose) this \w+ (?:multiple times|more than once)\b/i.test(JSON.stringify(o.entries ?? []));

/** Repeat copies of an option: as many as the most a class knows (twelve infusions, ten invocations). */
const OPTION_COPIES = 12;

/**
 * An option taken again with a choice of its own each time (Replicate Magic Item's item, Lessons of the First Ones'
 * Origin feat): numbered copies, as a repeatable feat has, since an element counts once. The builder offers one copy
 * at a time. The copies' text is the first's, so the sheet does not print it again.
 */
function repeatedOption(o: J, el: AElement): AElement[] {
  if (!repeatableOption(o)) return [el];
  const items = !!planTables(o.entries).length;
  if (items)
    el.rules.push({
      kind: "select",
      type: "Optional Feature",
      name: `${el.name}: item`,
      supports: planTag(o.name, o.source),
      number: 1,
      allowReplace: true,
    } as ARule);
  if (KNOWN_CANTRIP.test(plainName(JSON.stringify(o.entries))))
    el.rules.push({
      kind: "select",
      type: "Optional Feature",
      name: `${el.name}: cantrip`,
      supports: cantripTag(el.name, el.id),
      number: 1,
      allowReplace: true,
    } as ARule);
  if (!el.rules.some((r) => r.kind === "select")) return [el];
  return repeatIds(el.id, OPTION_COPIES).map((id, i) =>
    i === 0
      ? el
      : {
          ...el,
          id,
          rules: el.rules.map((r) => ({ ...r })),
          setters: { ...el.setters },
          compendiumHidden: true,
          sheet: { ...el.sheet!, display: false },
        },
  );
}

const KNOWN_CANTRIP = /\bChoose one of your known (\w+) cantrips that ([^.]+)\./i;
/** The tag of the cantrips an invocation may be taken for. */
const cantripTag = (name: string, id: string) => `5et cantrip for ${name} ${/^ID_5ET_OPT_([A-Z0-9]+)_/.exec(id)?.[1] ?? ""}`.toLowerCase();

/**
 * The 2024 Agonizing Blast, Repelling Blast and Eldritch Spear: "Choose one of your known Warlock cantrips that deals
 * damage", and "You can gain this invocation more than once. Each time you do so, choose a different eligible cantrip."
 * Neither the choice nor the second time was there (audit 2026-12-25). An option for each such cantrip, which asks that
 * the character knows it; a cantrip of both Player's Handbooks is one option.
 */
function invocationCantrips(out: AElement[]): void {
  const spells = out.filter((e) => e.type === "Spell" && e.setters.level?.value === "0" && e.setters.dealsDamage?.value === "true");
  for (const el of out.filter((e) => e.type === "Optional Feature" && !e.compendiumHidden)) {
    const tag = cantripTag(el.name, el.id);
    if (!el.rules.some((r) => r.kind === "select" && r.supports === tag)) continue;
    const m = KNOWN_CANTRIP.exec(el.description.replace(/<[^>]+>/g, ""));
    if (!m) continue;
    const far = Number(/range of (\d+)\+ feet/i.exec(m[2])?.[1] ?? 0);
    const byName = new Map<string, string[]>();
    for (const s of spells) {
      if (!s.supports.some((c) => c.toLowerCase() === m[1].toLowerCase())) continue;
      if (/attack roll/i.test(m[2]) && s.setters.spellAttack?.value !== "true") continue;
      if (far && !((Number(/^(\d+) feet/i.exec(s.setters.range?.value ?? "")?.[1]) || 0) >= far)) continue;
      byName.set(s.name, [...(byName.get(s.name) ?? []), s.id]);
    }
    for (const [name, ids] of byName)
      out.push(
        base(`${el.id}_CANTRIP_${slug(name)}`, name, "Optional Feature", el.source, {
          compendiumHidden: true,
          supports: [tag],
          requirements: ids.length > 1 ? `(${ids.join("||")})` : ids[0],
          description: el.description,
          sheet: { display: true, alt: `${el.name} (${name})`, descriptions: [] },
        }),
      );
  }
}

/** The tag an option for one item offers to the feature that makes it. */
const planTag = (name: string, source: string) => `5et plans ${name} ${source}`.toLowerCase();

/** The tables of magic items a feature can make: "Replicable Items (6th-Level Artificer)", "Magic Item Plans (Artificer Level 6+)". */
function planTables(entries: unknown): { level: number; rows: J[] }[] {
  const found: { level: number; rows: J[] }[] = [];
  const visit = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(visit);
    if (!x || typeof x !== "object") return;
    const t = x as J;
    const level = /\((?:(\d+)(?:st|nd|rd|th)-level \w+|\w+ level (\d+)\+?)\)/i.exec(String(t.caption ?? ""));
    if (t.type === "table" && level && /^magic item\b/i.test(stripTags(String(t.colLabels?.[0] ?? ""))))
      found.push({ level: Number(level[1] ?? level[2]), rows: t.rows ?? [] });
    else visit(t.entries ?? t.items);
  };
  visit(entries);
  return found;
}

/**
 * An item of the Armor category (DMG 2024, Magic Item Categories: armor and shields), or a kind of item made from
 * armor ("+1 Armor", "Armor of Resistance", named there by the base items it fits).
 */
function armorCategory(raw: J): boolean {
  const armor = (x: J) =>
    /^(?:LA|MA|HA|S)$/.test(String(x?.type ?? "").split("|")[0]) ||
    x?.armor === true ||
    // A base item by name (the Elven Chain's Chain Mail and Chain Shirt).
    /\b(?:mail|armor|shirt|shield)$/i.test(x === raw ? "" : String(x?.name ?? ""));
  // A group of items ("Armor of Resistance") and one the data lists under another name ("+1 Shield") say it in the name.
  if (!raw.wondrous && /^(?:\+\d )?(?:armor|shield)\b/i.test(String(raw.name))) return true;
  return armor(raw) || (Array.isArray(raw.over) && raw.over.length > 0 && (raw.over as J[]).every(armor));
}

/**
 * One option for each magic item a feature can make, for its choice: Tasha's Replicate Magic Item ("each time you do
 * so, choose a magic item that you can make with it") and the 2025 Artificer's Replicate Magic Item ("choose four plans
 * to learn", and more by the Plans Known column). The items are those the feature's tables name, at the class level of
 * their table, and the kinds it names by a filter ("common magic items ... not including potions or scrolls", "Uncommon
 * Wondrous Item that isn't cursed"). Neither had a choice: the sheet had the tables as text (audit 2026-12-24).
 * An option is the item's book's, so a 2014 choice offers no 2024 item and hidden books hide theirs; it is a feature
 * and not the item, which the player adds to the inventory while it exists.
 */
function itemPlans(all: [string, J][], classes: J[], ctx: Ctx, out: AElement[]): void {
  const features = all.flatMap(([, j]) => [
    ...((j?.optionalfeature as J[]) ?? []).filter(repeatableOption).map((f) => ({ f, cls: undefined as J | undefined })),
    ...((j?.classFeature as J[]) ?? []).map((f) => ({ f, cls: classes.find((c) => c.name === f.className && c.source === f.classSource) })),
  ]);
  // The 2024 rules' books, by their code or their release (as edition.ts stamps them).
  const released = new Map<string, string>();
  for (const [, j] of all)
    for (const b of [...((j?.book as J[]) ?? []), ...((j?.adventure as J[]) ?? [])]) released.set(String(b.id), String(b.published ?? ""));
  const modern = (source: unknown) =>
    isModern({ id: "", source: String(source) }) || Number(released.get(String(source))?.replace(/-/g, "") ?? 0) >= RULES_2024;
  let items: { raw: J; el?: AElement }[] | undefined;
  const byRef = new Map<string, { raw: J; el?: AElement }>();
  const key = (name: unknown, source: unknown) => `${name}|${source}`.toLowerCase();
  for (const { f, cls } of features) {
    const tables = planTables(f.entries);
    if (!tables.length) continue;
    if (!items) {
      const made = new Map(out.filter((e) => e.id.startsWith("ID_5ET_ITEM_")).map((e) => [e.id, e]));
      items = all.flatMap(([, j]) => [
        ...[...((j?.item as J[]) ?? []), ...((j?.itemGroup as J[]) ?? []).map((g) => ({ ...g, group: true }))].map((raw: J) => ({
          raw,
          el: made.get(ftId("ITEM", raw.name, raw.source)),
        })),
        // A kind of item over many base items ("+1 Weapon", "Moon-Touched Sword") is one plan.
        ...((j?.magicvariant as J[]) ?? [])
          .filter((v) => v.inherits?.source)
          .map((v) => {
            const raw = { ...v.inherits, name: v.name, entries: v.inherits.entries ?? v.entries, over: v.requires } as J;
            // The text's templates take the variant's own numbers ("a {=bonusWeapon} bonus"); there is no base item yet.
            if (raw.entries)
              raw.entries = JSON.parse(
                JSON.stringify(raw.entries).replace(/\{=(\w+)(?:\/\w+)?\}/g, (_m, k: string) =>
                  k === "baseName" ? "item" : String(raw[k] ?? ""),
                ),
              );
            return { raw };
          }),
      ]);
      for (const i of items) if (!byRef.has(key(i.raw.name, i.raw.source))) byRef.set(key(i.raw.name, i.raw.source), i);
      // "+1 Shield (*)": the mark is the data's own, and a table names the plan without it.
      for (const i of items) {
        const plain = String(i.raw.name).replace(/ \(\*\)$/, "");
        if (!byRef.has(key(plain, i.raw.source))) byRef.set(key(plain, i.raw.source), { ...i, raw: { ...i.raw, name: plain } });
      }
    }
    const ofFeature = new Map<string, { raw: J; el?: AElement; level: number }>();
    const add = (i: { raw: J; el?: AElement }, level: number) => {
      const k = key(i.raw.name, i.raw.source);
      const had = ofFeature.get(k);
      if (!had || had.level > level) ofFeature.set(k, { ...i, level });
    };
    const cells = tables.flatMap((t) =>
      t.rows.map((r) => ({ level: t.level, cell: String((Array.isArray(r) ? r : (r?.row ?? []))[0] ?? "") })),
    );
    const first = Math.min(...tables.map((t) => t.level));
    // A kind named in the text and not in a table ("alternatively, ... common magic items") is open from the first table's level.
    const words = JSON.stringify(f.entries, (k, v) => (k === "rows" ? undefined : v));
    for (const m of words.matchAll(/\{@filter [^|}]+\|items\|[^}]*\}/g)) cells.push({ level: first, cell: m[0] });
    for (const { level, cell } of cells) {
      const ref = /\{@item ([^|}]+)(?:\|([^|}]*))?/.exec(cell);
      if (ref) {
        const [name, source] = [ref[1].trim(), ref[2]?.trim() || "DMG"];
        add(byRef.get(key(name, source)) ?? { raw: { name: titleCase(name), source, entries: [] } }, level);
        continue;
      }
      const filter = /\{@filter [^|}]+\|items\|([^}]*)\}/.exec(cell)?.[1];
      if (!filter) continue;
      const want = Object.fromEntries(filter.split("|").map((p) => p.split("=") as [string, string]));
      const types = (want.type ?? "").split(";").filter(Boolean);
      for (const i of items) {
        const kind = String(i.raw.type ?? "").split("|")[0];
        if (i.raw.group || String(i.raw.rarity ?? "").toLowerCase() !== want.rarity) continue;
        if ((types.includes("!potion") && kind === "P") || (types.includes("!scroll") && kind === "SC")) continue;
        if (types.includes("wondrous item") && !i.raw.wondrous) continue;
        if (/!cursed/.test(want.miscellaneous ?? "") && i.raw.curse) continue;
        add(i, level);
      }
    }
    const tag = planTag(f.name, f.source);
    // The id has the item's book and not the feature's, whose code would make every option a 2024 one (edition.ts).
    const old = !modern(f.source);
    const own = slug(`${f.name} ${old ? "A" : "B"}`);
    // "You learn an additional plan for your Replicate Magic Item feature, and it must be in the Armor category. If you
    // replace that plan, you must replace it with another Armor plan" (Eberron: Forge of the Artificer, the Armorer's
    // Improved Armorer, level 9): a choice of its own, among the plans of that category at the level they open.
    const more = out.flatMap((el) => {
      if (!/ Feature$/.test(el.type) || srcName(ctx, f.source) !== el.source) return [];
      const m = /\blearn an additional plan for your ([\w' ]+?) feature, and it must be in the (\w+) category\b/i.exec(
        (el.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
      );
      return m && m[1].toLowerCase() === String(f.name).toLowerCase() && /^armor$/i.test(m[2]) ? [el] : [];
    });
    const armorTag = `${tag} armor`;
    // One option of a name for each edition: a later book's reprint of an item is the same plan. The core book's first.
    const core = (source: unknown) => (/^X?DMG$/.test(String(source)) ? 0 : 1);
    const had = new Set<string>();
    for (const { raw, el, level } of [...ofFeature.values()].sort((a, b) => core(a.raw.source) - core(b.raw.source))) {
      const once = `${String(raw.name).toLowerCase()}|${modern(raw.source)}`;
      if ((old && modern(raw.source)) || had.has(once)) continue;
      had.add(once);
      const source = srcName(ctx, raw.source);
      const html =
        el?.description || entriesHtml(withItemEntries(raw, ctx).entries) || `<p>${esc(String(raw.name))}, made with ${esc(f.name)}.</p>`;
      out.push(
        base(ftId(`PLAN_${own}`, raw.name, raw.source), raw.name, "Optional Feature", source, {
          compendiumHidden: true,
          supports: more.length && armorCategory(raw) ? [tag, armorTag] : [tag],
          requirements: `[level:${level}]`,
          description: html,
          sheet: { display: true, alt: `${f.name} (${plainName(raw.name)})`, descriptions: [{ text: html }] },
        }),
      );
    }
    for (const el of more)
      el.rules = [
        ...el.rules,
        {
          kind: "select",
          type: "Optional Feature",
          name: "Magic Item Plan (Armor)",
          supports: armorTag,
          number: 1,
          allowReplace: true,
        } as ARule,
      ];
    // The 2025 Artificer's plans: how many, by the class table; one can be replaced at every level.
    const known = cls && tableColumn(cls, /^plans known/i);
    const feature = known && out.find((e) => e.id === ftId("CF", `${f.className} ${f.name}`, f.source, String(f.level)));
    if (feature)
      deltas(known).forEach((n, i) => {
        if (n > 0)
          feature.rules.push({
            kind: "select",
            type: "Optional Feature",
            name: "Magic Item Plans",
            supports: tag,
            number: n,
            level: i + 1,
            allowReplace: true,
          } as ARule);
      });
  }
}

/**
 * Select rules for the optional features a class, subclass, feat or option gains (fighting styles, invocations,
 * maneuvers, metamagic). A progression of {"*": 2} is "when you take it" (Martial Adept's two maneuvers): one choice
 * with no level. `have`: rules already there; a kind of option already offered (from the text's option blocks) is
 * not offered twice.
 */
function optionalFeatureRules(c: J, have: ARule[] = []): ARule[] {
  const rules: ARule[] = [];
  for (const p of (c.optionalfeatureProgression as J[]) ?? []) {
    const types: string[] = p.featureType ?? [];
    if (!types.length) continue;
    const tags = types.map(optTag);
    if (have.some((r) => r.kind === "select" && r.type === "Optional Feature" && tags.some((t) => r.supports.split("|").includes(t))))
      continue;
    const prog = p.progression;
    if (prog && !Array.isArray(prog) && prog["*"] !== undefined) {
      rules.push({
        kind: "select",
        type: "Optional Feature",
        name: String(p.name ?? "Optional feature"),
        supports: tags.join("|"),
        number: Number(prog["*"]) || 1,
      });
      continue;
    }
    const counts: number[] = Array.isArray(prog)
      ? prog
      : Array.from({ length: 20 }, (_, i) => {
          const keys = Object.keys(prog ?? {})
            .map(Number)
            .sort((x, y) => x - y);
          const k = keys.filter((n) => n <= i + 1).pop();
          return k === undefined ? 0 : Number(prog[String(k)]);
        });
    // "required": {"3": ["Elemental Attunement|PHB"]}: options the character must take at that level. They are given,
    // and the choice at that level is that many smaller (Way of the Four Elements knows Elemental Attunement and one more).
    const required = (p.required ?? {}) as Record<string, string[]>;
    deltas(counts).forEach((n, i) => {
      const must = (required[String(i + 1)] ?? []).map((r) => {
        const [name, src] = String(r).split("|");
        return ftId("OPT", name, src || "PHB");
      });
      for (const id of must) rules.push({ kind: "grant", type: "Optional Feature", id, level: i + 1 });
      const left = n - must.length;
      if (left > 0)
        rules.push({
          kind: "select",
          type: "Optional Feature",
          name: String(p.name ?? "Optional feature"),
          supports: types.map(optTag).join("|"),
          number: left,
          level: i + 1,
        });
    });
  }
  return rules;
}

// ---------------------------------------------------------------- entry points

export interface FiveToolsInput {
  /** Parsed JSON by file path, for example "races.json" or "class/class-wizard.json". */
  files: Record<string, J>;
}

/** What the last conversion did with the lore files: how many matched, and the ones that matched nothing. */
export let lastLoreReport: { applied: number; unmatched: string[] } = { applied: 0, unmatched: [] };

/**
 * The specific items of one magic variant ("Flame Tongue" over every sword it fits), as 5e.tools builds them at run
 * time from magicvariants.json: each base item that meets one of the variant's `requires` (every field equal; a list
 * means any of it) and none of its `excludes` gets the variant's `inherits`, named with its prefix and suffix and
 * with the text's {=...} templates filled in. A 2024 variant prefers the 2024 base item where both fit with one name.
 */
function expandVariant(v: J, ctx: Ctx): J[] {
  const inh: J = v.inherits;
  if (!inh || !Array.isArray(v.requires)) return [];
  const lc = (x: unknown) => String(x ?? "").toLowerCase();
  const fits = (b: J, o: J) =>
    Object.entries(o).every(([k, want]) =>
      Array.isArray(want) ? want.some((w) => lc(w) === lc(b[k])) : typeof want === "boolean" ? !!b[k] === want : lc(want) === lc(b[k]),
    );
  const excludes: J[] = Array.isArray(v.excludes) ? v.excludes : v.excludes ? [v.excludes] : [];
  const modern = /^(XPHB|XDMG|XMM)$/i.test(String(inh.source ?? ""));
  const bases = [...ctx.baseItems.values()]
    .filter(
      (b) => (v.requires as J[]).some((o) => fits(b, o)) && !excludes.some((o) => Object.entries(o).some(([k, x]) => fits(b, { [k]: x }))),
    )
    .sort((a, b) => Number(/^XPHB$/i.test(b.source) === modern) - Number(/^XPHB$/i.test(a.source) === modern));
  const { namePrefix = "", nameSuffix = "", lootTables, tier, ...rest } = inh;
  void lootTables;
  void tier;
  return bases.map((b) => {
    const item: J = {
      ...rest,
      name: `${namePrefix}${b.name}${nameSuffix}`,
      source: inh.source ?? v.source ?? b.source,
      baseItem: `${b.name}|${b.source}`,
      _variant: `${v.name}|${inh.source ?? v.source ?? ""}`,
    };
    const fill = (t: string) =>
      t.replace(/\{=(\w+)(?:\/(\w+))?\}/g, (_m, key: string, mod?: string) => {
        const val =
          key === "baseName"
            ? b.name
            : key === "dmgType"
              ? (({ S: "slashing", P: "piercing", B: "bludgeoning" } as Record<string, string>)[String(b.dmgType)] ?? "")
              : String(item[key] ?? b[key] ?? "");
        if (mod === "l") return val.toLowerCase();
        if (mod === "u") return val.toUpperCase();
        if (mod === "a" || mod === "at") return `${/^[aeiou]/i.test(val) ? "an" : "a"} ${mod === "at" ? val.toLowerCase() : val}`;
        return val;
      });
    if (item.entries) item.entries = JSON.parse(fill(JSON.stringify(item.entries)));
    return item;
  });
}

/** Converts every recognised file. Unknown files are ignored. */
export function convertFiveTools(input: FiveToolsInput): AElement[] {
  const ctx: Ctx = { books: {}, spellClasses: {}, baseItems: new Map() };
  ctx.itemEntries = new Map(
    Object.values(input.files as Record<string, J>)
      .flatMap((f) => (f?.itemEntry as J[]) ?? [])
      .map((e) => [`${e.name}|${e.source}`.toLowerCase(), e]),
  );
  // The Foundry files (Plutonium's mechanics) hold "feat", "item", "classFeature"... lists of mechanics, not content:
  // set aside here and applied to the converted elements at the end (foundry.ts).
  const isFoundry = (p: string) => /(^|\/)foundry(-[a-z]+)?\.json$/i.test(p);
  const foundryFiles = Object.entries(input.files as Record<string, J>).filter(([p]) => isFoundry(p));
  const all = Object.entries(
    resolveCopies(Object.fromEntries(Object.entries(input.files as Record<string, J>).filter(([p]) => !isFoundry(p)))),
  );
  for (const [path, json] of all) {
    if (json?.book && Array.isArray(json.book)) for (const b of json.book) if (b.id) ctx.books[b.id] = b.name;
    if (json?.adventure && Array.isArray(json.adventure)) for (const b of json.adventure) if (b.id) ctx.books[b.id] = b.name;
    if (/(^|\/)sources\.json$/.test(path) && json && typeof json === "object" && !Array.isArray(json)) {
      for (const [src, spells] of Object.entries(json as J)) {
        const bucket = (ctx.spellClasses[src] ??= {});
        // "classVariant" is a list a later book adds: it counts in the spell's own book, and for a class that book brought
        // (Tasha's Artificer has Absorb Elements). Tasha's optional additions to older classes' lists do not count.
        for (const [spell, v] of Object.entries(spells as J)) {
          const own = ((v as J).classVariant ?? []) as J[];
          for (const c of own)
            if (String(c.definedInSource) === "TCE" && String(c.source) === "PHB" && src !== "TCE")
              ((ctx.tceExpanded ??= {})[String(c.name)] ??= []).push(spell.toLowerCase());
          if (src === "TCE")
            for (const c of own)
              if (String(c.source) === "PHB") ((ctx.tceExpanded ??= {})[String(c.name)] ??= []).push(spell.toLowerCase());
          bucket[spell.toLowerCase()] = [
            ...new Set(
              [
                ...(((v as J).class ?? []) as J[]),
                ...own.filter(
                  (c) =>
                    !c.definedInSource ||
                    [src.toLowerCase(), String(c.source).toLowerCase()].includes(String(c.definedInSource).toLowerCase()),
                ),
              ].map((c) => String(c.name)),
            ),
          ];
        }
      }
    }
    for (const b of json?.baseitem ?? []) ctx.baseItems.set(`${b.name}|${b.source}`.toLowerCase(), b);
    for (const l of json?.language ?? []) if (l?.name) (ctx.languageNames ??= []).push(String(l.name).toLowerCase());
  }
  const out: AElement[] = syntheticElements();
  // Every standard tool exists, so "any musical instrument" has its options even when nothing names one.
  for (const names of Object.values(TOOL_KINDS)) for (const n of names) toolId(n, out);
  // Every plain instrument item too (no rarity: a Horn of Blasting is a magic item, not a kind of instrument).
  EXTRA_INSTRUMENTS.clear();
  for (const [, json] of all)
    for (const i of [...((json?.baseitem as J[]) ?? []), ...((json?.item as J[]) ?? [])]) {
      if (String(i?.type ?? "").split("|")[0] !== "INS" || (i.rarity && i.rarity !== "none")) continue;
      const n = plainName(String(i.name)).toLowerCase();
      if (!TOOL_KINDS.instrument.includes(n)) {
        EXTRA_INSTRUMENTS.add(n);
        toolId(n, out);
      }
    }
  const spellIds: Record<string, { id: string; source: string }[]> = {};
  const unlistedSources: AElement[] = [];
  // The books of the 2024 rules, by code and by name (edition.ts: the 2024 core books and everything published since).
  const modernBooks = new Set<string>();
  const modernBook = (source: string) => /^(xphb|xdmg|xmm|efa)$/i.test(source) || modernBooks.has(source.toLowerCase());
  // One Source element per book, so lists can show release dates the way the Aurora content does.
  for (const [, json] of all) {
    for (const b of [...((json?.book as J[]) ?? []), ...((json?.adventure as J[]) ?? [])]) {
      if (!b.name) continue;
      const rel = typeof b.published === "string" ? b.published.replace(/-/g, "").slice(0, 8) : "";
      if (Number(rel) >= RULES_2024) for (const k of [b.id, b.name]) if (k) modernBooks.add(String(k).toLowerCase());
      out.push(
        base(`ID_5ET_SOURCE_${slug(b.id ?? b.name)}`, b.name, "Source", "5etools", {
          compendiumHidden: true,
          // 5e.tools' own classification of the book: core, supplement, setting, prerelease, homebrew...
          setters: {
            release: set(rel),
            official: set(/^(UA|HB|Unearthed)/i.test(b.id ?? "") ? "false" : "true"),
            abbreviation: set(String(b.id ?? "")),
            group: set(String(b.group ?? "")),
          },
        }),
      );
    }
  }
  // And one for each book the lists leave unnamed that some content comes from (checked at the end, see below).
  for (const [code, [name, rel]] of Object.entries(UNLISTED_BOOKS))
    if (!ctx.books[code])
      unlistedSources.push(
        base(`ID_5ET_SOURCE_${slug(code)}`, name, "Source", "5etools", {
          compendiumHidden: true,
          setters: {
            release: set(rel),
            official: set("true"),
            abbreviation: set(code),
            group: set(/^PS/.test(code) ? "setting" : "supplement"),
          },
        }),
      );
  const variantItems: J[] = [];
  const cf: J[] = [];
  const sc: J[] = [];
  const sf: J[] = [];
  const classes: J[] = [];
  const subraces: J[] = [];
  for (const [, json] of all) {
    for (const x of json?.classFeature ?? []) cf.push(x);
    for (const x of json?.subclass ?? []) sc.push(x);
    for (const x of json?.subclassFeature ?? []) sf.push(x);
    for (const x of json?.class ?? []) classes.push(x);
    for (const x of json?.subrace ?? []) subraces.push(x);
  }
  for (const [, json] of all) {
    if (!json || typeof json !== "object") continue;
    for (const s of json.spell ?? []) {
      out.push(convertSpell(s, ctx));
      (spellIds[String(s.name).toLowerCase()] ??= []).push({ id: ftId("SPELL", s.name, s.source), source: String(s.source).toLowerCase() });
    }
    for (const i of json.baseitem ?? []) {
      const e = convertItem(i, ctx);
      if (e) out.push(e);
      // A weapon mastery option, "Longbow (Slow)", as the 2024 classes choose them.
      for (const ms of (i.mastery as string[]) ?? []) {
        const mname = `${i.name} (${cap(String(ms).split("|")[0])})`;
        const mid = ftId("MASTERY", mname, i.source);
        if (!out.some((o) => o.id === mid))
          out.push(
            base(mid, mname, "Class Feature", srcName(ctx, i.source), {
              compendiumHidden: true,
              // A staff is a quarterstaff, mastered as one: not a choice of its own beside it (kept for a character who has it).
              supports: [...(weaponKind(i) === i.name ? ["5et weapon mastery"] : []), "Weapon Mastery", ...masteryKinds(i)],
              requirements: masteryTraining(i),
              description: `<p>You can use the ${esc(cap(String(ms).split("|")[0]))} mastery property of the ${esc(i.name)}.</p>`,
            }),
          );
      }
    }
    for (const i of json.item ?? []) {
      const e = convertItem(i, ctx);
      if (e) out.push(e);
    }
    for (const v of json.magicvariant ?? []) variantItems.push(...expandVariant(v, ctx));
    for (const f of json.feat ?? []) {
      if (featVariants(f, ctx, out)) continue;
      const el = convertFeat(f, ctx, out);
      out.push(el);
      // A feat taken more than once (the 2024 Ability Score Improvement, Elemental Adept): numbered copies, each
      // needing the one before (order only: registry.ts unchainCopies), so each taking counts and keeps its own choices.
      if (repeatableFeat(f)) {
        const ids = repeatIds(el.id, 8);
        // Each copy has its own option elements (an element counts once, so copies cannot share them).
        const opts = out.filter((o) => o.id.startsWith(`${el.id}_ABILITY_OPTION_`));
        for (let i = 1; i < ids.length; i++) {
          for (const o of opts)
            out.push({
              ...o,
              id: o.id.replace(el.id, ids[i]),
              supports: o.supports.map((t) => t.replace(el.id, ids[i])),
              rules: [...o.rules],
            });
          const rules = el.rules.map((r) =>
            r.kind === "select" && r.supports.includes(`${el.id}_ABILITY_OPTION_`)
              ? { ...r, supports: r.supports.split(el.id).join(ids[i]) }
              : r,
          );
          out.push({
            ...el,
            id: ids[i],
            rules,
            compendiumHidden: true,
            requirements: el.requirements ? `${el.requirements},${ids[i - 1]}` : ids[i - 1],
            setters: { ...el.setters },
          });
        }
      }
    }
    for (const o of json.optionalfeature ?? []) out.push(...repeatedOption(o, convertOptionalFeature(o, ctx)));
    // One element per language name. Its kind is the Player's Handbook's (either edition's table): a setting's own
    // list (Dragonlance's Abanasinian, Ravnica's Kraul) or a monster's language is "regional", not a Standard Language.
    {
      const byName = new Map<string, J[]>();
      for (const l of (json.language as J[] | undefined) ?? []) {
        const k = slug(String(l.name));
        (byName.get(k) ?? byName.set(k, []).get(k)!).push(l);
      }
      for (const group of byName.values()) {
        const core = group.filter((l) => /^X?PHB$/.test(String(l.source ?? "PHB")));
        const first = core[0] ?? group.find((l) => l.entries) ?? group[0];
        const kinds = [...new Set(core.map((l) => String(l.type ?? "regional").toLowerCase()))];
        out.push(languageElement({ ...first, types: kinds.length ? kinds : ["regional"] }, ctx));
      }
    }
    for (const r of json.race ?? []) convertRace(r, ctx, subraces, out);
    for (const b of json.background ?? []) convertBackground(b, ctx, out);
    // A copy whose original is not in the data ("the Monster Manual's Lich, with these changes", in an import that
    // kept beasts only) has no statistics of its own: it was a creature with an empty stat block, 801 of the 1,478
    // an import held, and each passed for a beast in the forms list (audit 2026-12-24).
    for (const m of json.monster ?? []) if (!statless(m)) out.push(convertMonster(m, ctx));
  }
  // The magic items 5e.tools builds from its variants, unless the data already lists one by that name and book.
  const haveIds = new Set(out.map((e) => e.id));
  for (const it of variantItems) {
    const e = convertItem(it, ctx);
    if (!e || haveIds.has(e.id)) continue;
    haveIds.add(e.id);
    e.supports = [...e.supports, `5et variant ${String(it._variant).toLowerCase()}`];
    out.push(e);
  }
  for (const c of classes) convertClass(c, { cf, sc, sf }, ctx, out);
  // Foundry mechanics first, so the reference passes below also mend what they grant (Auran becomes Primordial).
  if (foundryFiles.length)
    applyFoundry(foundryFiles, out, ftId, (data, el) => [
      ...withFallbacks(data, trainingRules({ ...data, entries: undefined }, el.name, out, ctx, el.id), el.id),
      ...defenseRules(data, el.name),
      ...additionalSpellRules(data.additionalSpells, el.name, el.source ?? "", out).rules,
    ]);
  // A bonus the app applies under its condition (the effects table: Dueling's +2 with a melee weapon in one hand and
  // no other weapon) and the side data states with none: the data's flat number goes. The 2024 Dueling feat counted
  // its +2 twice, and on two-handed weapons, two weapons and unarmed strikes too (audit 2026-12-24).
  for (const el of out) {
    if (!el.rules.some((r) => r.kind === "stat" && r.name === "melee:damage")) continue;
    const duel = tableEffects(el).find((e) => e.kind === "one-hand-melee-damage");
    if (!duel || duel.kind !== "one-hand-melee-damage") continue;
    el.rules = el.rules.filter(
      (r) => !(r.kind === "stat" && r.name === "melee:damage" && String(r.value) === String(duel.value) && !r.requirements),
    );
  }
  for (const f of ctx.follow ?? []) {
    const el = out.find((o) => o.id === f.to);
    if (el && !el.rules.some((r) => r.kind === "grant" && f.rule.kind === "grant" && r.id === f.rule.id)) el.rules.push(f.rule);
  }
  settleFallbacks(out, ctx.fallbacks ?? []);
  // What the side data does not give, from the feature's own text (limited uses, save DCs, attacks).
  applyTextSkillChoices(out);
  applyTextExpertiseOnChoices(out);
  noteCount("a count on a use limited per creature", dropPerCreatureCounts(out));
  applySpellbookChoices(out);
  applyTextUses(out);
  noteCount("the rest that brings a cast back", castRestsFromText(out));
  noteCount("a bonus to armor class under a condition", applyArmorBonus(out));
  noteCount("an item's bonus under the condition its text sets", applyItemConditions(out));
  noteCount("a companion's armor class bonus", applyCompanionBonus(out));
  applyTextDc(out);
  const textIds: ItemTextIds = {
    tool: (n) => toolId(n, out),
    weapon: (k) => weaponId(k, out),
    armor: (k) => ARMOR_IDS[k],
    skill: (n) => `ID_5ET_SKILL_${slug(n)}`,
    language: (n) => `ID_5ET_LANGUAGE_${slug(n)}`,
    species: (n) => `@race:${slug(n)}`,
    sense: (kind, range) => {
      const vid = `ID_5ET_SENSE_${slug(kind)}_${range}`;
      if (!out.some((o) => o.id === vid))
        out.push(base(vid, `${cap(kind)} (${range} ft.)`, "Vision", "5etools", { compendiumHidden: true }));
      return vid;
    },
  };
  applyTextStats(out, textIds);
  noteCount("natural armor counted under worn armor", applyNaturalArmor(out));
  noteCount("a speed that does not work in some armor", applySpeedLimits(out));
  noteCount("a fighting style's bonus had once", groupFightingStyles(out));
  noteCount("an armor class under its feature's opening condition", applyOpeningCondition(out));
  gateTraitTwins(out);
  otherLanguageChoices(out);
  landResistances(out);
  // What a feature adding to two others asks for on behalf of one of them goes when that one is replaced: the
  // sentence that names the replaced feature names the choice ("you choose one additional favored enemy, as well as
  // an associated language"). Here, after the side data and the text have given the feature its choices.
  for (const g of ctx.partGates ?? []) {
    const el = out.find((o) => o.id === g.id);
    if (!el) continue;
    const sentences = (el.description ?? "")
      .replace(/<[^>]+>/g, " ")
      .toLowerCase()
      .split(/(?<=\.)\s+/)
      .filter((x) => x.includes(g.part));
    el.rules = el.rules.map((x) =>
      x.kind === "select" && !(x.requirements ?? "").includes(g.by) && sentences.some((t) => t.includes(x.type.toLowerCase()))
        ? ({ ...x, requirements: x.requirements ? `${x.requirements},!${g.by}` : `!${g.by}` } as ARule)
        : x,
    );
  }
  for (const c of classes) applyTableMechanics(c, out);
  noteCount("a pool the text sizes elsewhere (default use taken back)", dropPoolDefaults(out));
  noteCount("uses a later feature adds to an earlier one", applyTextUseSteps(out));
  noteCount("a later feature changes an earlier one's rest", applyRecoveryChanges(out));
  noteCount("a use two classes each give under one name", separateClassUses(out));
  applyTextAttacks(out);
  noteCount("a later feature changes an attack's dice", applyTextDiceSteps(out));
  noteCount("a later step of a feature's weapon", applyWeaponSteps(out));
  noteCount("what an item's own text gives, and what it gives only for a time", applyItemText(out, textIds, ctx.itemDefenses ?? new Map()));
  applyItemChoices(out);
  // After every reader of a feature's text: a plan holds its item's text, and only the item itself does what that says.
  itemPlans(all, classes, ctx, out);
  // An infusion's text is its wearer's too (Helm of Awareness: "While wearing this helmet, ..."): known, it gives nothing.
  // Its own choice and the charges on its line stay.
  for (const e of out)
    if (e.supports.includes("opt-AI")) {
      e.rules = e.rules.filter((r) => r.kind === "select" || (r.kind === "stat" && /:uses$/.test(r.name)));
      delete e.attacks;
    }
  resolveSpellRefs(out, spellIds, modernBook, ctx.copiedFor);
  // Expanded lists: each named spell carries the subclass's list tag ("sleep", "hex|xphb": by name, the book when
  // given; every edition's copy otherwise, and the choice's edition rule offers the right one).
  for (const x of ctx.expanded ?? [])
    for (const ref of x.spells) {
      if (ref.startsWith("@all:")) {
        const level = /level=(\d)/.exec(ref)?.[1];
        const cls = /class=([^|]+)/.exec(ref)?.[1]?.trim().toLowerCase();
        // A whole book's spells: the dunamancy spells a Chronurgy or Graviturgy wizard may learn ("source=EGW"); they
        // are on no class's list, so without this nobody could.
        const book = /source=([^|]+)/.exec(ref)?.[1]?.trim().toLowerCase();
        if (book && !level && !cls) {
          const ids = new Set(Object.values(spellIds).flatMap((l) => l.filter((s) => s.source.toLowerCase() === book).map((s) => s.id)));
          for (const el of out) if (ids.has(el.id) && !el.supports.includes(x.tag)) el.supports = [...el.supports, x.tag];
          continue;
        }
        for (const el of out)
          if (
            el.type === "Spell" &&
            el.setters.level?.value === level &&
            el.supports.some((t) => t.toLowerCase() === cls) &&
            !el.supports.includes(x.tag)
          )
            el.supports = [...el.supports, x.tag];
        continue;
      }
      // "friends#c", "encode thoughts|ggr#c": a cantrip. A named book is one printing; the other edition's joins it, as
      // with no book named: a 2014 Cleric with a 2025 dragonmark has its own Aid, a 2024 one with a Strixhaven
      // background the newer Wither and Bloom.
      const [nm, book] = ref.toLowerCase().split("#")[0].split("|");
      for (const sp of spellIds[nm.trim()] ?? []) {
        if (book && sp.source.toLowerCase() !== book && modernBook(sp.source) === modernBook(book)) continue;
        const el = out.find((e) => e.id === sp.id);
        if (el && !el.supports.includes(x.tag)) el.supports = [...el.supports, x.tag];
      }
    }
  resolveLooseRefs(out);
  markSpellbookGrants(out);
  tceExpandedLists(out, ctx);
  // Only the unnamed books something here comes from: the free rules' bundle named The Rise of Tiamat Online Supplement.
  const used = new Set(out.map((e) => e.source));
  for (const src of unlistedSources) if (used.has(src.name)) out.push(src);
  const fluff = new Map<string, J[]>();
  for (const [, json] of all)
    if (json && typeof json === "object" && !Array.isArray(json))
      for (const [k, v] of Object.entries(json as J))
        if (/Fluff$/.test(k) && Array.isArray(v)) (fluff.get(k) ?? fluff.set(k, []).get(k)!).push(...v);
  if (fluff.size) lastLoreReport = applyLore(fluff, out, ftId, entriesHtml);
  invocationCantrips(out);
  // Before what asks for a training by name: a mastery's requirement kept only the trainings that existed, and a
  // Hobgoblin trained with the Flail by its species could not master it.
  weaponTrainingOptions(ctx, out);
  resolvePrerequisites(out);
  trimMasteryTraining(out);
  // Customized Proficiencies reaches a species' traits too (the Elf's Keen Senses grants Perception on its own element,
  // beside the species): their skills and tools are swapped with the species'. One the species did not count is added.
  for (const sp of out) {
    if (sp.type !== "Race" && sp.type !== "Sub Race") continue;
    const pick = (re: RegExp) => sp.rules.find((r) => r.kind === "select" && r.requirements === CUSTOM_ORIGIN_PROF && re.test(r.name));
    const skillPick = pick(/customized skills$/);
    const toolPick = pick(/customized tools$/);
    if (!skillPick && !toolPick) continue;
    const counted = new Set(
      sp.rules
        .filter((r) => r.kind === "grant" && String(r.requirements ?? "").includes(`!${CUSTOM_ORIGIN_PROF}`))
        .map((r) => (r as { id: string }).id),
    );
    for (const t of out) {
      if (t.type !== "Racial Trait" || !t.id.startsWith(`${sp.id}_T_`)) continue;
      t.rules = t.rules.map((r) => {
        if (r.kind !== "grant" || r.type !== "Proficiency") return r;
        const target = /^ID_5ET_SKILL_/.test(r.id) ? skillPick : /^ID_5ET_TOOL_/.test(r.id) ? toolPick : undefined;
        if (!target) return r;
        if (!counted.has(r.id)) {
          counted.add(r.id);
          (target as { number: number }).number += 1;
        }
        return { ...r, requirements: r.requirements ? `${r.requirements},!${CUSTOM_ORIGIN_PROF}` : `!${CUSTOM_ORIGIN_PROF}` } as ARule;
      });
    }
  }
  // A spell set (one of a feat's or feature's named sets: Initiate of High Sorcery's moons) is from its owner's book, so
  // its choices take the owner's edition and offer that edition's copy of each spell; filed under "5etools" they were
  // edition-neutral and offered both copies of Hex (found 2026-11-17).
  const setBook = new Map<string, string>();
  for (const e of out)
    for (const r of e.rules) if (r.kind === "select" && r.type === "Spell Set") setBook.set(String(r.supports), e.source);
  for (const e of out) if (e.type === "Spell Set" && setBook.has(e.supports[0])) e.source = setBook.get(e.supports[0])!;
  return out;
}

/**
 * A spell a feature writes into the spellbook ("you add the animate dead spell to your spellbook", the Necromancer's
 * Undead Thralls; polymorph for the Transmuter's Shapechanger): what is chosen among the spellbook's spells (Signature
 * Spells) may be that one too (timeline.ts, spellbook).
 */
function markSpellbookGrants(out: AElement[]): void {
  const names = new Map(out.filter((e) => e.type === "Spell").map((e) => [e.id, e.name.toLowerCase()]));
  for (const el of out) {
    if (el.type === "Spell" || !/\bspellbook\b/i.test(el.description ?? "")) continue;
    if (!el.rules.some((r) => r.kind === "grant" && r.type === "Spell")) continue;
    const written = stripTags(el.description.replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .toLowerCase()
      .split(/(?<=[.!?])\s+/)
      .filter((x) => /\badd\b.*\bto your spellbook\b|\bappears? in your spellbook\b/.test(x));
    if (!written.length) continue;
    el.rules = el.rules.map((r) => {
      const name = r.kind === "grant" && r.type === "Spell" ? names.get(r.id) : undefined;
      return name && written.some((x) => x.includes(name)) ? ({ ...r, toSpellbook: true } as ARule) : r;
    });
  }
}

/**
 * References the data makes to things it names differently: a feat given only by its base name where the data holds
 * variants (Magic Initiate as Cleric, Druid or Wizard) becomes a choice among them; the elemental languages folded
 * into Primordial in 2024 (Auran, Aquan, Ignan, Terran) point at Primordial when the data no longer lists them.
 */
function resolveLooseRefs(out: AElement[]): void {
  const ids = new Set(out.map((e) => e.id));
  const ELEMENTAL = /^ID_5ET_LANGUAGE_(AURAN|AQUAN|IGNAN|TERRAN)$/;
  // In a choice too: the Book of Many Things' Rewarded offers "Magic Initiate", which the data holds as its versions.
  const versions = (id: string) => out.filter((e) => e.type === "Feat" && e.id.startsWith(`${id}_`)).map((e) => e.id);
  for (const el of out)
    for (let i = 0; i < el.rules.length; i++) {
      const r = el.rules[i];
      if (r.kind !== "select" || r.type !== "Feat" || !/^ID_[A-Z0-9_|]+$/.test(String(r.supports))) continue;
      const parts = String(r.supports).split("|").filter(Boolean);
      if (parts.every((x) => ids.has(x))) continue;
      el.rules[i] = { ...r, supports: parts.flatMap((x) => (ids.has(x) ? [x] : versions(x))).join("|") } as ARule;
    }
  for (const el of out) {
    if (!el.rules.some((r) => r.kind === "grant" && !ids.has(r.id))) continue;
    el.rules = el.rules.map((r) => {
      if (r.kind !== "grant" || ids.has(r.id)) return r;
      if (r.type === "Feat") {
        const variants = out.filter((e) => e.type === "Feat" && e.id.startsWith(`${r.id}_`)).map((e) => e.id);
        if (variants.length)
          return {
            kind: "select",
            type: "Feat",
            name: `${variants.length > 1 ? "Feat version" : "Feat"}`,
            supports: variants.join("||"),
            number: 1,
            requirements: r.requirements,
          } as ARule;
      }
      if (r.type === "Language" && ELEMENTAL.test(r.id) && ids.has("ID_5ET_LANGUAGE_PRIMORDIAL"))
        return { ...r, id: "ID_5ET_LANGUAGE_PRIMORDIAL" };
      return r;
    });
  }
}

/**
 * Turns SPELLREF placeholders into spell element ids; a spell that was not imported is dropped quietly.
 * "SPELLREF:name|book|owner's book|rules": a spell named with its book is that one. Named without (5e.tools: no book
 * means the 2014 Player's Handbook; 2024 content writes "|xphb"), it is the copy of the owner's own book, else the copy
 * of the owner's rules: a 2014 owner (Xanathar's Gloom Stalker, Tasha's Twilight Domain, a Dungeon Master's Guide
 * Death Domain) names the 2014 spell, and only an owner of the 2024 rules the 2024 one. Before, the 2024 copy came
 * first for every owner whose book prints no spells, and those 2014 subclasses cast 2024 spells (audit 2026-12).
 * "rules" is the book of the class a 2014 subclass was copied onto: on a 2024 class its spells are the 2024 ones
 * (PHB 2024, the older books' spells are replaced by their new versions).
 */
function resolveSpellRefs(
  out: AElement[],
  spellIds: Record<string, { id: string; source: string }[]>,
  modernBook: (source: string) => boolean,
  copiedFor: NonNullable<Ctx["copiedFor"]> = [],
): void {
  // A 2014 subclass's features are one element each, shared by its 2014 class and by the copy a 2024 class takes: a
  // spell such a feature names goes by the class the character has (the Way of Shadow's Darkness, the Sun Soul's
  // Burning Hands). The features under each copy for a 2024 class, with those classes.
  const byId = new Map(out.map((e) => [e.id, e]));
  const under2024 = new Map<string, Set<string>>();
  const offered = new Map<string, string[]>();
  for (const e of out) if (e.type !== "Spell") for (const t of e.supports) (offered.get(t) ?? offered.set(t, []).get(t)!).push(e.id);
  for (const x of copiedFor) {
    if (!modernBook(x.classSource)) continue;
    const queue = [x.subclass];
    const seen = new Set<string>();
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      if (id !== x.subclass) (under2024.get(id) ?? under2024.set(id, new Set()).get(id)!).add(x.classId);
      for (const r of byId.get(id)?.rules ?? []) {
        if (r.kind === "grant" && /Feature/.test(r.type)) queue.push(r.id);
        // What its choices offer too: the Divine Soul's affinities, the disciplines of the Four Elements, the Path of
        // the Giant's cantrips.
        if (r.kind === "select" && /Feature|^Training Option$|^Spell Set$/.test(r.type))
          queue.push(...r.supports.split("|").flatMap((x) => (byId.has(x) ? [x] : (offered.get(x) ?? []))));
      }
    }
  }
  for (const el of out) {
    if (
      !el.rules.some(
        (r) =>
          (r.kind === "grant" && String(r.id).startsWith("SPELLREF:")) || (r.kind === "select" && String(r.supports).includes("SPELLREF:")),
      )
    )
      continue;
    const resolve = (ref: string) => {
      const [name, src, owner, rules] = ref.slice(9).split("|");
      const list = spellIds[name] ?? [];
      const modern = modernBook(rules || owner);
      const core = modern ? "xphb" : "phb";
      // Under a 2024 class, a 2014 subclass's spell named with its older book is the 2024 printing where it has one
      // (Tasha's Summon Aberration, Mind Sliver and Summon Construct, reprinted in the 2024 Player's Handbook).
      const reprinted = modern && !modernBook(owner) && src && !modernBook(src);
      return (
        (reprinted ? (list.find((x) => x.source === core) ?? list.find((x) => modernBook(x.source))) : undefined) ??
        list.find((x) => src && x.source === src) ??
        (modernBook(owner) === modern ? list.find((x) => x.source === owner) : undefined) ??
        list.find((x) => x.source === core) ??
        list.find((x) => modernBook(x.source) === modern) ??
        list.find((x) => x.source === owner) ??
        list.find((x) => x.source === "phb") ??
        list[0]
      );
    };
    el.rules = el.rules.flatMap((r) => {
      // A choice among named spells (tableSpellChoices): "SPELLREF:a|src|owner|SPELLREF:b|…" becomes the ids of every
      // version of those spells, so the edition rule offers the choice's own edition's copy (a 2014 choice drops 2024-only
      // spells, and resolving to one copy left the Rune Carver's choice empty).
      if (r.kind === "select" && String(r.supports).includes("SPELLREF:")) {
        const ids = String(r.supports)
          .split(/\|(?=SPELLREF:)/)
          .flatMap((ref) => (spellIds[ref.slice(9).split("|")[0]] ?? []).map((x) => x.id));
        return ids.length ? [{ ...r, supports: [...new Set(ids)].join("|") }] : [];
      }
      if (r.kind !== "grant" || !String(r.id).startsWith("SPELLREF:")) return [r];
      const hit = resolve(String(r.id));
      if (!hit) return [];
      const classes = [...(under2024.get(el.id) ?? [])];
      const [name, src, , rules] = String(r.id).slice(9).split("|");
      const newer =
        classes.length && !(src && modernBook(src)) && !rules && !modernBook(hit.source)
          ? ((spellIds[name] ?? []).find((x) => x.source === "xphb") ?? (spellIds[name] ?? []).find((x) => modernBook(x.source)))
          : undefined;
      if (!newer) return [{ ...r, id: hit.id }];
      const and = (extra: string) => (r.requirements ? `(${r.requirements}),${extra}` : extra);
      return [
        { ...r, id: hit.id, requirements: and(classes.map((c) => `!${c}`).join(",")) },
        { ...r, id: newer.id, requirements: and(classes.length > 1 ? `(${classes.join("||")})` : classes[0]) },
      ];
    });
  }
}

/** Files a 5etools data folder offers, for a base address. Index files list the book-specific parts. */
export const FIVETOOLS_CORE_FILES = [
  "books.json",
  // The adventures' names and dates: without them a background or species from an adventure (Tomb of Annihilation's
  // Archaeologist, The Tortle Package) had its code for a book name and no edition, so nothing could match it.
  "adventures.json",
  "races.json",
  "backgrounds.json",
  "feats.json",
  "items-base.json",
  "items.json",
  "magicvariants.json",
  "languages.json",
  "optionalfeatures.json",
  "spells/sources.json",
];
/** Plutonium's Foundry mechanics (foundry.ts) and the lore files (lore.ts), fetched with the core files when there. */
export const FIVETOOLS_EXTRA_FILES = [
  "foundry-feats.json",
  "foundry-items.json",
  "foundry-optionalfeatures.json",
  "foundry-races.json",
  "foundry-actions.json",
  "foundry-backgrounds.json",
  "class/foundry.json",
  "spells/foundry.json",
  "fluff-races.json",
  "fluff-backgrounds.json",
  "fluff-feats.json",
  "fluff-items.json",
  "fluff-optionalfeatures.json",
  "fluff-languages.json",
];
