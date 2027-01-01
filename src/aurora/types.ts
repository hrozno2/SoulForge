/**
 * Element model for the Aurora element format (XML files with <element> nodes).
 * Written from the public format documentation at aurorabuilder.com/documentation.
 */

export interface SetterValue {
  value: string;
  /** Extra attributes such as `type` for damage, `currency` for cost or `lb` for weight. */
  attrs: Record<string, string>;
}

export interface SheetDescription {
  level?: number;
  /** Sheet text, may contain {{stat}} placeholders. */
  text: string;
  action?: string;
  usage?: string;
}

export interface SheetInfo {
  display: boolean;
  alt?: string;
  action?: string;
  usage?: string;
  /** What `usage` is the limit of, where the text states a second one (secondLimits.ts). */
  usageLabel?: string;
  /** A second limit the text states beside `usage`. */
  more?: { label: string; usage: string }[];
  descriptions: SheetDescription[];
}

export interface GrantRule {
  kind: "grant";
  type: string;
  id: string;
  level?: number;
  requirements?: string;
  spellcasting?: string;
  prepared?: boolean;
  allowReplace?: boolean;
  name?: string;
  /** A spell the giver lets the character cast a set number of times without a slot: "1/Long Rest" (5e.tools "daily"). */
  uses?: string;
  /** The slot level such a spell is cast at when it is higher than the spell's own (a Tiefling's Hellish Rebuke: 2). */
  castAt?: number;
  /** A spell the giver writes into the spellbook ("you add the animate dead spell to your spellbook"). */
  toSpellbook?: boolean;
}

export interface SelectRule {
  kind: "select";
  type: string;
  name: string;
  supports: string;
  level?: number;
  requirements?: string;
  number: number;
  default?: string;
  optional?: boolean;
  spellcasting?: string;
  allowReplace?: boolean;
  /** A chosen spell the giver lets the character cast without a slot so often: "1/Long Rest" (Magic Initiate). */
  uses?: string;
  /** A chosen spell that is always prepared and outside the count (Magical Discoveries: the data's "prepared"). */
  prepared?: boolean;
  /** For type "List": plain text choices (personality traits, ideals and similar). */
  items?: { id: string; text: string }[];
  /**
   * Kinds the picks must be one each of, by the options' tag, with the kind's name for the player: a Kensei's first
   * two weapons are "one melee weapon and one ranged weapon" ({"5et kensei melee": "melee weapon", ...}).
   */
  oneOfEach?: Record<string, string>;
  /**
   * The name of the feature's choice of an ability score increase whose ability this choice's pick must share
   * (Resilient: the saving throw of the ability raised).
   */
  sameAbilityAs?: string;
  /** Only what the character lacks when the choice is made ("in which you lack saving throw proficiency": Resilient 2024). */
  lacking?: boolean;
  /**
   * A choice among the spells of the spellbook its spellcasting keeps ("Choose two 3rd-level wizard spells in your
   * spellbook": Signature Spells, Spell Mastery). Only those are offered, and a pick is still the spellbook's one
   * spell: what the choice gives (always prepared, casts without a slot) goes onto that spell's row.
   */
  inSpellbook?: boolean;
}

export interface StatRule {
  kind: "stat";
  name: string;
  /** A number or the name of another statistic. */
  value: string;
  bonus?: string;
  equipped?: string;
  level?: number;
  requirements?: string;
  inline?: boolean;
  alt?: string;
}

export type ARule = GrantRule | SelectRule | StatRule;

export interface SpellcastingInfo {
  name: string;
  ability?: string;
  prepare?: boolean;
  extend?: boolean;
  /**
   * With `extend`: the lists join those of every class or subclass casting the character has, whatever its name ("If
   * you have the Spellcasting or the Pact Magic class feature, the spells ... are added to the spell list of your
   * spellcasting class": the Eberron dragonmarks, the Ravnica and Strixhaven backgrounds).
   */
  everyClass?: boolean;
  list: string[];
  extendLists: string[];
}

export interface MulticlassInfo {
  id: string;
  prerequisite?: string;
  requirements?: string;
  setters: Record<string, SetterValue>;
  rules: ARule[];
}

export interface AElement {
  id: string;
  name: string;
  type: string;
  source: string;
  supports: string[];
  requirements?: string;
  /** Builder side-panel HTML. */
  description: string;
  /** Per-level numbers by identifier ("known-forms": 4 from level 2...), from the Foundry data. */
  scales?: Record<string, { at: number; value: number }[]>;
  /** Lore HTML kept apart from the rules (5e.tools' fluff, its Info tab). */
  lore?: string;
  /** The abilities a species or background can raise (STR, DEX...), fixed or by a choice it offers; for list filters. */
  abilityTags?: string[];
  compendiumHidden: boolean;
  sheet?: SheetInfo;
  setters: Record<string, SetterValue>;
  rules: ARule[];
  spellcasting?: SpellcastingInfo;
  multiclass?: MulticlassInfo;
  /** Item contents unpacked by the "extract" action (equipment packs). */
  extract?: { id: string; amount: number }[];
  /** Where it came from, so a source can be removed or updated. */
  origin?: string;
  /** Attacks the element gives (from 5e.tools' Foundry activities): shown on the sheet as attack lines. */
  attacks?: {
    name: string;
    die: string;
    damageType: string;
    ability: string;
    ranged: boolean;
    dieFormula?: { count: string; faces: string };
    /** An ability the feature lets the attack use instead, when it is higher (the Armorer's Intelligence). */
    orAbility?: string;
    /** The ability of the damage roll where it is not the attack roll's (the 2025 Dhampir's bite: an Unarmed Strike with Constitution damage). */
    damageAbility?: string;
    /** An item's own attack bonus (Ring of the Ram, +7): nothing of the bearer's is added to it, nor to the damage. */
    bonus?: number;
    /** A spell attack: no modifier on the damage, and no bonus to weapon attacks. */
    spell?: boolean;
    /** The training it takes to be proficient with an item's attack ("weapon:simple", "armor:shield": engine/concepts.ts); absent: everyone is. */
    needs?: string;
    notes?: string;
    /** What the text says of the weapon, for the line's properties: "simple, range 90/300", "simple, reach". */
    properties?: string;
  }[];
  /** The rules the element belongs to, stamped at load from its book's release (see edition.ts). */
  edition?: "2014" | "2024";
  /** Playtest content not supported yet, or something that brings it (comingSoon.ts): listed but not pickable. */
  comingSoon?: boolean;
}

/** `<append id="...">` adds rules to an element defined elsewhere. */
export interface AAppend {
  id: string;
  rules: ARule[];
  supports: string[];
}

export interface ParsedFile {
  elements: AElement[];
  appends: AAppend[];
  /** From the <info><update version="..."> header. */
  version?: string;
  name?: string;
}

export interface IndexFileRef {
  name: string;
  url: string;
}

export interface ParsedIndex {
  name: string;
  description: string;
  version: string;
  files: IndexFileRef[];
}
