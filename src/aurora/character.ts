import { useKeyId } from "./counters";

/** The kinds of starting gear a pack or background may name without saying which one. */
/** A kind of item the gear names without saying which: tools, and spellcasting focuses (C7.7). */
export type GenericKind = "instrument" | "gaming" | "artisan" | "artisanOrInstrument" | "arcane" | "druidic" | "holy";

export const ABILITY_IDS = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const;
export type AbilityId = (typeof ABILITY_IDS)[number];

export const ABILITY_LABEL: Record<AbilityId, string> = {
  strength: "Strength",
  dexterity: "Dexterity",
  constitution: "Constitution",
  intelligence: "Intelligence",
  wisdom: "Wisdom",
  charisma: "Charisma",
};

export const ABILITY_SHORT: Record<AbilityId, string> = {
  strength: "STR",
  dexterity: "DEX",
  constitution: "CON",
  intelligence: "INT",
  wisdom: "WIS",
  charisma: "CHA",
};

/** Skill (as named in stat rules) to governing ability. */
export const SKILL_ABILITY: Record<string, AbilityId> = {
  acrobatics: "dexterity",
  "animal handling": "wisdom",
  arcana: "intelligence",
  athletics: "strength",
  deception: "charisma",
  history: "intelligence",
  insight: "wisdom",
  intimidation: "charisma",
  investigation: "intelligence",
  medicine: "wisdom",
  nature: "intelligence",
  perception: "wisdom",
  performance: "charisma",
  persuasion: "charisma",
  religion: "intelligence",
  "sleight of hand": "dexterity",
  stealth: "dexterity",
  survival: "wisdom",
};

export interface ClassLevel {
  classId: string;
  level: number;
}

export interface InvItem {
  uid: string;
  /** Element id, or empty for a custom item. */
  id: string;
  qty: number;
  equipped: boolean;
  attuned: boolean;
  /** Wielded with two hands, which uses the versatile damage of a weapon that has one. */
  twoHanded?: boolean;
  /** Its bearer did the deed its text waits for ("if you help slay an air elemental ..."): what comes after counts. */
  unlocked?: boolean;
  /** Uid of the container (storage) holding it. */
  container?: string;
  /** The item's own name when it differs from the base item, for example "Requital" for a +2 longsword. */
  label?: string;
  /** A +1, +2 or +3 item: added to attack and damage for weapons, to armor class for armor and shields. */
  magic?: number;
  /** Free-form fields for custom items and per-item notes. */
  custom?: { name: string; type?: string; weight?: number; cost?: string; description?: string; ac?: number; damage?: string };
  /**
   * Starting gear that names only a kind ("a musical instrument", "a gaming set", "artisan's tools") and nothing the
   * character took settles: the player still picks which one (src/aurora/startingEquipment.ts genericOptions).
   */
  pending?: GenericKind;
  notes?: string;
}

export interface Coinage {
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
}

export interface CustomAttack {
  uid: string;
  name: string;
  ability: AbilityId;
  proficient: boolean;
  damage: string;
  damageType: string;
  bonus: number;
  notes?: string;
}

/** Changes the player made to an attack that comes from an equipped weapon. */
export interface AttackEdit {
  name?: string;
  /** Added to the calculated attack bonus. */
  bonusAdjust?: number;
  /** Replaces the calculated damage text. */
  damage?: string;
  damageType?: string;
  notes?: string;
  hidden?: boolean;
  /** Inventory uid of the ammunition this weapon uses. */
  ammoUid?: string;
}

export interface CompanionEntry {
  uid: string;
  /** Companion element id, or custom stat block. */
  id: string;
  name: string;
  hp?: number;
  notes?: string;
}

export interface JournalEntry {
  uid: string;
  /** ISO date of the session, such as 2026-10-10. */
  date: string;
  title: string;
  text: string;
}

/** Something pinned to the favorites row above the play sheet. `ref` is an attack id, spell id, feature id or inventory uid, by kind. */
export interface Favorite {
  uid: string;
  kind: "weapon" | "spell" | "feature" | "item";
  ref: string;
}

export interface Resource {
  id: string;
  name: string;
  current: number;
  max: number;
  /** When it comes back: after a short rest, a long rest, or never on its own. */
  refresh: "short" | "long" | "none";
}

export interface CharacterInfo {
  alignment: string;
  gender: string;
  age: string;
  height: string;
  weight: string;
  eyes: string;
  hair: string;
  skin: string;
  deity: string;
  traits: string;
  ideals: string;
  bonds: string;
  flaws: string;
  backstory: string;
  allies: string;
}

export interface PlayState {
  hp: number | null;
  tempHp: number;
  inspiration: boolean;
  /** Slots spent per spell level, key is the level as a string. */
  slotsUsed: Record<string, number>;
  /** Pact Magic slots spent, counted apart from the spell slots of the same level (src/aurora/rest.ts). */
  pactUsed?: number;
  /** Hit dice spent in all; kept in step with `hitDiceByDie` when that is set. */
  hitDiceUsed: number;
  /** Hit dice spent by size ("10" for d10), for characters with more than one size (src/aurora/rest.ts). */
  hitDiceByDie?: Record<string, number>;
  conditions: string[];
  /** Exhaustion level, 0 to 6. Each level takes 2 off d20 tests and 5 feet off speed. */
  exhaustion?: number;
  /** What the character is concentrating on, if anything. */
  concentration?: string;
  /** Active wild shape form, if any. Damage lands here first. */
  wildShape?: {
    name: string;
    hp: number;
    maxHp: number;
    kind?: "wildshape" | "polymorph" | "truepoly" | "other";
    creatureId?: string;
    ownHp?: boolean;
  };
  /** Current hit points of companions and mounts, keyed by their uid or element id. */
  companionHp?: Record<string, number>;
  deathSaves: { success: number; fail: number };
  /** Uses spent per feature id. */
  featureUses: Record<string, number>;
}

/** A subclass the move kept as built, with the newer rules' version of it offered instead. Ids are 5e.tools'. */
export interface MoveDecision {
  key: string;
  /** The pick kept as built, and what the newer rules would put in its place. */
  older: string;
  newer: string;
  what: string;
  /**
   * "subclass" (a newer book's version exists) or "repeat" (the same pick twice, which Aurora allowed);
   * "open": a pick with no version in the content left its place (`key`) open, `what` is the pick's name, and the
   * player takes one of the choice's options there; "drop": the moved character has one thing more than the rules
   * give (a language), and the player says which of `options` goes.
   */
  kind?: "subclass" | "repeat" | "open" | "drop";
  options?: string[];
}

/** The player's answer to a move decision: the character with it applied and the decision gone. */
export function applyMoveDecision(c: Character, d: MoveDecision, id: string): Character {
  const rest = (c.moveDecisions ?? []).filter((x) => x !== d && !(x.key === d.key && x.older === d.older && x.kind === d.kind));
  const done = (next: Character): Character => {
    const out = { ...next };
    if (rest.length) out.moveDecisions = rest;
    else delete out.moveDecisions;
    return out;
  };
  if (d.kind === "drop") {
    const selections = Object.fromEntries(
      Object.entries(c.selections)
        .map(([k, v]) => [k, v.filter((x) => x !== id)] as const)
        .filter(([, v]) => v.length),
    );
    let extras = c.extras.filter((x) => x !== id);
    // A place the dropped one leaves in a choice is taken by one of the others that had none (a manual addition).
    for (const [k, v] of Object.entries(c.selections)) {
      if (!v.includes(id)) continue;
      const spare = (d.options ?? []).find((o) => extras.includes(o));
      if (!spare) continue;
      selections[k] = [...(selections[k] ?? []), spare];
      extras = extras.filter((x) => x !== spare);
    }
    return done({ ...c, selections, extras });
  }
  if (d.kind === "open")
    return done({ ...c, selections: { ...c.selections, [d.key]: [...(c.selections[d.key] ?? []).filter((x) => x !== id), id] } });
  // The kept pick is swapped for the chosen one in its choice; the other picks there stay.
  return done({ ...c, selections: { ...c.selections, [d.key]: (c.selections[d.key] ?? []).map((x) => (x === d.older ? id : x)) } });
}

export interface Character {
  version: 2;
  name: string;
  playerName: string;
  xp: number;
  race?: string;
  background?: string;
  classes: ClassLevel[];
  abilityBase: Record<AbilityId, number>;
  abilityMethod: "pointbuy" | "standard" | "manual";
  /** The base scores last used with each method, so switching methods and back resumes where you were. */
  abilityBases?: Partial<Record<"pointbuy" | "standard" | "manual", Record<AbilityId, number>>>;
  /** House rules for point buy. Missing means the standard 27 points, 8 to 15. */
  pointBuy?: { budget: number; min: number; max: number; costs: Record<number, number> };
  /** Slot key (`ownerId|ruleIndex`) to chosen element ids. */
  selections: Record<string, string[]>;
  /** Optional and variant choices (slot keys) the player chose not to take: not counted as choices left open. */
  declined?: string[];
  /** Optional and variant choices (slot keys) the player opted into: they start not taken until ticked or picked. */
  taken?: string[];
  /**
   * Rules-check findings the player keeps on purpose, as a table ruling (each as "rule: detail"): shown apart and never
   * counted as a fault again (src/aurora/makeLegal.ts).
   */
  acceptedFindings?: string[];
  /** Option elements the player enabled (type Option). */
  options: string[];
  /** Bonuses the player adds by hand, for table rulings and things the content does not cover. */
  customStats: { id: string; stat: string; value: number; note?: string }[];
  /** Content added by hand outside the normal rules: extra languages, feats, spells, features. */
  extras: string[];
  hpMode: "average" | "roll";
  /** The player chose fixed or rolled hit points (C7.10); until then the hit point bar asks to configure them. */
  hpChosen?: boolean;
  /** Hit point roll for each level from 2 up, by character level number as a string. */
  hpRolls: Record<string, number>;
  /**
   * Who made each hit point roll and when, by level: "app" when Soul Forge rolled it (a Roll button, a random
   * character), "player" when it was typed in. Kept so the rolls can be checked (src/aurora/hpRolls.ts).
   */
  hpRollLog?: Record<string, { value: number; die: number; by: "app" | "player"; at?: number }>;
  /** Prepared spell ids by spellcasting name (for example "Wizard"). */
  prepared: Record<string, string[]>;
  inventory: InvItem[];
  coins: Coinage;
  attacks: CustomAttack[];
  companions: CompanionEntry[];
  /** Counters the player tracks by hand, such as ki points, a pet's charges or a magic item's uses. */
  resources: Resource[];
  /** What the starting equipment dialog has already added, so it can fold away. */
  equipmentAdded?: string[];
  /** The Soul Forge version this character was last checked in (src/aurora/olderBuild.ts); unset for older saves. */
  checkedWith?: string;
  /** The shop's price multiplier for this character (its table's), 1 when unset (src/aurora/shop.ts). */
  priceMultiplier?: number;
  /** Magic items without a price cost their rarity's value (the 2024 DMG's table), as Plutonium's option does. */
  rarityPrices?: boolean;
  /** Items features gave ("equipment:<id>" statistics) already put in the inventory, so a removed one does not return. */
  grantedItemsAdded?: string[];
  /** What each starting equipment label added, so choosing another option can take it back out. */
  equipmentLedger?: Record<string, { items: { id: string; name: string; qty: number }[]; gp: number }>;
  /** Edits to attacks that come from equipped weapons, by inventory item uid. */
  attackEdits?: Record<string, AttackEdit>;
  info: CharacterInfo;
  notes: string;
  /** The report of the import that made this character (what matched, what is missing, the to-do list), kept to read or copy into the notes. */
  importReport?: string;
  /** What a damaged file had wrong when it was opened (repairReport below), kept to read again from Build. */
  repairReport?: string;
  /**
   * Decisions a move to 5e.tools content left for the player (Chris, 2026-11-13): a subclass built under the older
   * rules that the newer rules replace with their own version (a 2014 Knowledge Domain on a 2024 Cleric). The move
   * keeps it as built; Build shows each with both options, the newer one recommended for newer players.
   */
  moveDecisions?: MoveDecision[];
  /** Soul Forge Test only (D6): the id of the saved character this one was moved to 5e.tools from. */
  movedFrom?: string;
  /** Session log, newest first when shown. */
  journal?: JournalEntry[];
  /** Pinned weapons, spells, features and items. Resources always show in the same row. */
  favorites?: Favorite[];
  /** The player hid the favorites row. */
  favoritesHidden?: boolean;
  /** Small portrait as a data URL, set on the Manage tab. */
  portrait?: string;
  play: PlayState;
  /** Source names the player has restricted the builder to. Empty means everything. */
  sources: string[];
}

export function newCharacter(): Character {
  return {
    version: 2,
    name: "",
    playerName: "",
    xp: 0,
    classes: [],
    abilityBase: { strength: 8, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 },
    abilityMethod: "pointbuy",
    selections: {},
    options: [],
    customStats: [],
    extras: [],
    hpMode: "average",
    hpRolls: {},
    prepared: {},
    inventory: [],
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    attacks: [],
    companions: [],
    resources: [],
    info: {
      alignment: "",
      gender: "",
      age: "",
      height: "",
      weight: "",
      eyes: "",
      hair: "",
      skin: "",
      deity: "",
      traits: "",
      ideals: "",
      bonds: "",
      flaws: "",
      backstory: "",
      allies: "",
    },
    notes: "",
    play: {
      hp: null,
      tempHp: 0,
      inspiration: false,
      slotsUsed: {},
      hitDiceUsed: 0,
      conditions: [],
      deathSaves: { success: 0, fail: 0 },
      featureUses: {},
    },
    sources: [],
  };
}

export const totalLevel = (ch: Character): number => ch.classes.reduce((n, c) => n + c.level, 0);

export const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** XP thresholds for levels 1 to 20 (index 0 is level 1). */
export const XP_TABLE = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
];

export const xpToLevel = (xp: number): number => {
  let lvl = 1;
  for (let i = 0; i < XP_TABLE.length; i++) if (xp >= XP_TABLE[i]) lvl = i + 1;
  return lvl;
};

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/** Fills in anything a saved or imported character is missing, so older files keep working as fields are added. */
export function normalizeCharacter(raw: Partial<Character>): Character {
  return sanitizeCharacter(raw).character;
}

type Obj = Record<string, unknown>;

/**
 * The parts every release has written since this format began (v0.3.0): the part's name for the report, and what stands
 * there when it is missing. One that is missing was lost, not left out by an older version, so it is named like any
 * other damage. A part added later (`customStats`, `resources`, every optional one) is not here: an older file that
 * lacks it is sound. `play.deathSaves` and the like are parts within parts.
 */
const ALWAYS_WRITTEN: Record<string, [part: string, now: string]> = {
  name: ["name", "now empty"],
  playerName: ["player name", "now empty"],
  xp: ["experience", "set to 0"],
  classes: ["classes", "the character has no class"],
  abilityBase: ["ability scores", "all six are back at 8"],
  abilityMethod: ["ability score method", "set to pointbuy"],
  selections: ["choices", "every choice is open again"],
  options: ["options", "none are on"],
  extras: ["added content", "none is added"],
  hpMode: ["hit point method", "set to the fixed average"],
  hpRolls: ["hit point rolls", "none are recorded"],
  prepared: ["prepared spells", "none are prepared"],
  inventory: ["inventory", "now empty"],
  coins: ["coins", "now none"],
  attacks: ["attacks", "none are added by hand"],
  companions: ["companions", "now none"],
  info: ["details", "now empty"],
  notes: ["notes", "now empty"],
  play: ["play state", "hit points, slots and uses spent are back at full"],
  sources: ["books", "every book is in use"],
  "play.hp": ["hit points", "back at full"],
  "play.tempHp": ["temporary hit points", "set to 0"],
  "play.inspiration": ["inspiration", "read as no"],
  "play.slotsUsed": ["spell slots used", "none are spent"],
  "play.hitDiceUsed": ["hit dice used", "none are spent"],
  "play.conditions": ["conditions", "now none"],
  "play.deathSaves": ["death saves", "none are marked"],
  "play.deathSaves.success": ["death saves", "none are marked"],
  "play.deathSaves.fail": ["death saves", "none are marked"],
  "play.featureUses": ["feature uses", "none are spent"],
};

/**
 * Whether a file is a character as saved: it says so (`version` 2 or later), or that number is damaged or gone and the
 * parts only a character has are there. A file of an older format says so with a lower number, and is none.
 */
export function looksLikeCharacter(v: unknown): boolean {
  if (!isObj(v)) return false;
  if (typeof v.version === "number") return v.version >= 2;
  return [v.abilityBase, v.selections, v.play, v.info].filter(isObj).length + (Array.isArray(v.classes) ? 1 : 0) >= 2;
}

/** One thing a damaged file had wrong: the part of the character, and what exactly was wrong and what was done. */
export interface Damage {
  part: string;
  detail: string;
}
/** Field names as a player would say them. */
const PART: Record<string, string> = {
  race: "species",
  background: "background",
  declined: "choices turned down",
  taken: "optional choices taken",
  acceptedFindings: "table rulings",
  equipmentAdded: "starting equipment",
  grantedItemsAdded: "items from features",
  importReport: "import notes",
  movedFrom: "the move's record",
  portrait: "portrait",
  checkedWith: "version check",
  abilityBases: "ability scores by method",
  pointBuy: "point buy rules",
  hpRollLog: "hit point roll log",
  equipmentLedger: "starting equipment",
  attackEdits: "attack edits",
  moveDecisions: "decisions left by the move",
  hpChosen: "hit point method",
  rarityPrices: "prices by rarity",
  favoritesHidden: "favorites",
};
/** The parts inside an entry, as a player would say them (a part with no word here goes by its own name). */
const WORD: Record<string, string> = {
  damageType: "damage type",
  bonusAdjust: "bonus adjustment",
  hidden: "hidden mark",
  qty: "quantity",
  equipped: "equipped mark",
  attuned: "attuned mark",
  proficient: "proficiency mark",
  maxHp: "most hit points",
  current: "current count",
  ammoUid: "ammunition",
  creatureId: "creature",
  ownHp: "own hit points mark",
  hp: "hit points",
  at: "time",
  budget: "budget",
  min: "lowest score",
  max: "highest score",
  options: "options",
};
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/**
 * A value of the wrong kind that says plainly what it is, as the kind it should be (a level of "5", a choice that is
 * one id and not a list of one, a list written as an object with its places as keys: other programs and hand edits
 * write these). Undefined when it does not say. What is read this way is still named in the report.
 */
const numberIn = (v: unknown): number | undefined => (typeof v === "string" && /^\s*[+-]?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : undefined);
const listIn = (v: unknown): unknown[] | undefined => {
  if (typeof v === "string") return /^ID_\S+$/.test(v) ? [v] : undefined;
  if (!isObj(v)) return undefined;
  const keys = Object.keys(v);
  return keys.length && keys.every((k) => /^\d+$/.test(k)) ? keys.sort((a, b) => Number(a) - Number(b)).map((k) => v[k]) : undefined;
};

/**
 * A character from anything read off a disk or a file (docs/AUDIT-2026-11-10.md, S6): every field the app reads has
 * the type it expects, so a damaged or hand-edited file opens with the damaged parts at their defaults instead of
 * crashing a screen later. `repaired` names what was put right. Fields this version does not know are kept (a newer
 * version's data must survive being opened here). A file from a newer format is opened as far as it is understood.
 */
export function sanitizeCharacter(
  raw: unknown,
  nameOf?: (id: string) => string | undefined,
): { character: Character; repaired: string[]; damage: Damage[] } {
  const base = newCharacter();
  const repaired: string[] = [];
  const damage: Damage[] = [];
  /** `what` is the part (named once in `repaired`); `detail` says what exactly was wrong and what was done about it. */
  const fix = (what: string, detail?: string) => {
    if (!repaired.includes(what)) repaired.push(what);
    const text = detail ?? "could not be read and was set to its default";
    if (damage.length < 200 && !damage.some((d) => d.part === what && d.detail === text)) damage.push({ part: what, detail: text });
  };
  const nm = (id: string) => nameOf?.(id) ?? id;
  const show = (v: unknown) => {
    const t = typeof v === "string" ? `"${v}"` : (JSON.stringify(v) ?? String(v));
    return t.length > 40 ? `${t.slice(0, 40)}…` : t;
  };
  const o: Obj = isObj(raw) ? raw : {};
  if (!isObj(raw)) fix("the file is not a character", "nothing in it could be read; this is an empty character");
  // A file from a newer Soul Forge is opened as far as this version understands it, and says so (Chris 2026-11-29: a
  // save file is readable by every version; until then such a file was refused). What this version does not know
  // is kept untouched, as always; the file's own content (`kept`) and plain words go with it.
  if (isNum(o.version) && o.version > 2)
    fix(
      "the file's format",
      `saved by a newer Soul Forge (format ${o.version}); opened as far as this version understands it, and what it does not know is kept as it is`,
    );
  if (isObj(raw) && !isNum(o.version))
    fix("the file's format", `its number was ${show(o.version)}; read as format 2, the one this version writes`);
  // A part that is not there at all, of those every release has written (F61: a file without its classes opened as a
  // character with none, and nothing was said). Of a part that is missing or no part at all, only that is said.
  if (isObj(raw)) {
    const missing = (holder: unknown, key: string, part: string, detail: string) => {
      if (isObj(holder) && holder[key] === undefined) fix(part, detail);
    };
    for (const [path, [part, now]] of Object.entries(ALWAYS_WRITTEN)) {
      const keys = path.split(".");
      const last = keys.pop()!;
      const holder = keys.reduce<unknown>((x, k) => (isObj(x) ? x[k] : undefined), o);
      missing(
        holder,
        last,
        part,
        `${keys.length > 1 ? `the number ${last === "fail" ? "failed" : "passed"} was ` : ""}missing from the file; ${now}`,
      );
    }
    for (const a of ABILITY_IDS)
      missing(o.abilityBase, a, "ability scores", `${cap(a)} was missing from the file; set to ${base.abilityBase[a]}`);
    for (const k of Object.keys(base.coins)) missing(o.coins, k, "coins", `${k} was missing from the file; set to 0`);
    for (const k of Object.keys(base.info)) missing(o.info, k, "details", `${k} was missing from the file; now empty`);
  }

  const str = (v: unknown, d: string, what: string, label = what) =>
    typeof v === "string" ? v : (v !== undefined && fix(what, `${label} was ${show(v)}, not text; now ${d ? `"${d}"` : "empty"}`), d);
  const optStr = (key: string) => {
    if (o[key] !== undefined && typeof o[key] !== "string") {
      fix(PART[key] ?? key, `was ${show(o[key])}, not text; removed`);
      return undefined;
    }
    return o[key] as string | undefined;
  };
  const num = (v: unknown, d: number, what: string, min = -Infinity, max = Infinity, label = what) => {
    if (!isNum(v)) {
      const said = numberIn(v);
      if (said !== undefined && said >= min && said <= max) {
        fix(what, `${label} was the text ${show(v)}; read as ${said}`);
        return said;
      }
      if (v !== undefined) fix(what, `${label} was ${show(v)}, not a number; set to ${d}`);
      return d;
    }
    if (v < min || v > max) {
      const to = Math.min(max, Math.max(min, v));
      fix(what, `${label} was ${v}, outside ${min === -Infinity ? "" : `${min} `}to${max === Infinity ? " any" : ` ${max}`}; set to ${to}`);
      return to;
    }
    return v;
  };
  /** A list, also when it is written as one id or with its places as keys; anything else as it came. */
  const asList = (v: unknown, what: string): unknown => {
    const said = Array.isArray(v) ? undefined : listIn(v);
    if (said) fix(what, `was ${show(v)}, not a list; read as a list of ${said.length}`);
    return said ?? v;
  };
  const strings = (v: unknown, what: string): string[] => {
    if (v === undefined) return [];
    v = asList(v, what);
    if (!Array.isArray(v)) {
      fix(what, `was ${show(v)}, not a list; now empty`);
      return [];
    }
    const bad = v.filter((x) => typeof x !== "string");
    if (bad.length)
      fix(what, `${bad.length} of ${v.length} entries were not text and were removed (${bad.slice(0, 3).map(show).join(", ")})`);
    return v.filter((x): x is string => typeof x === "string");
  };
  const optStrings = (key: string) => (o[key] === undefined ? undefined : strings(o[key], PART[key] ?? key));
  const record = <T>(
    v: unknown,
    what: string,
    value: (x: unknown) => T | undefined,
    label: (key: string) => string = (k) => k,
  ): Record<string, T> => {
    if (v === undefined) return {};
    if (!isObj(v)) {
      fix(what, `was ${show(v)}; everything in it is gone`);
      return {};
    }
    const out: Record<string, T> = {};
    for (const [k, was] of Object.entries(v)) {
      let x = was;
      let y = value(x);
      if (y === undefined) {
        const said = numberIn(x) ?? listIn(x);
        y = said === undefined ? undefined : value(said);
        if (y !== undefined) {
          fix(what, `${label(k)}: was ${show(x)}; read as ${show(y)}`);
          x = said;
        }
      }
      if (y === undefined) fix(what, `${label(k)}: was ${show(x)}; removed`);
      else {
        if (Array.isArray(x) && Array.isArray(y) && y.length < x.length)
          fix(what, `${label(k)}: ${x.length - y.length} of ${x.length} entries were unreadable and removed`);
        out[k] = y;
      }
    }
    return out;
  };
  const idList = (x: unknown) => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : undefined);
  const finite = (x: unknown) => (isNum(x) ? x : undefined);
  const objects = (v: unknown, what: string): Obj[] => {
    if (v === undefined) return [];
    v = asList(v, what);
    if (!Array.isArray(v)) {
      fix(what, `was ${show(v)}, not a list; now empty`);
      return [];
    }
    const bad = v.filter((x) => !isObj(x));
    if (bad.length)
      fix(what, `${bad.length} of ${v.length} entries could not be read and were removed (${bad.slice(0, 3).map(show).join(", ")})`);
    return v.filter(isObj);
  };
  const optObj = (key: string) => {
    if (o[key] !== undefined && !isObj(o[key])) {
      fix(PART[key] ?? key, `was ${show(o[key])}; removed`);
      return undefined;
    }
    return o[key];
  };

  /** Yes or no. Anything else is read the way the app would act on it (nothing, zero and empty are no), and named. */
  const yes = (v: unknown, what: string, label = what) => {
    if (v !== undefined && typeof v !== "boolean") fix(what, `${label} was ${show(v)}, not yes or no; read as ${v ? "yes" : "no"}`);
    return !!v;
  };
  /**
   * The optional parts inside an entry, each of its own kind (the audit of 2026-12-24: only the entry was looked at,
   * so an attack edit whose name was a number opened unrepaired and broke the sheet and both exports). A part that is
   * not of its kind is taken out and named; the rest of the entry, and parts this version does not know, stay.
   */
  const partsOf = (x: Obj, what: string, label: string, kinds: Record<string, "text" | "number" | "yes or no">): Obj => {
    const out = { ...x };
    for (const [k, kind] of Object.entries(kinds)) {
      const v = out[k];
      const said = kind === "number" ? numberIn(v) : undefined;
      if (said !== undefined) {
        fix(what, `${label}: its ${WORD[k] ?? k} was the text ${show(v)}; read as ${said}`);
        out[k] = said;
        continue;
      }
      if (v === undefined || (kind === "text" ? typeof v === "string" : kind === "number" ? isNum(v) : typeof v === "boolean")) continue;
      fix(what, `${label}: its ${WORD[k] ?? k} was ${show(v)}, not ${kind === "number" ? "a number" : kind}; removed`);
      delete out[k];
    }
    return out;
  };
  /** An entry's own number: kept when it is text, a new one otherwise; one that was there and could not be read is named. */
  const entryId = (v: unknown, what: string, label: string, empty = true) => {
    if (typeof v === "string" && (empty || v)) return v;
    if (v !== undefined) fix(what, `${label}: its entry number was ${show(v)}; given a new one`);
    return uid();
  };

  /** The numbers an entry cannot be without, read where they are written as text; the entry as it is otherwise. */
  const numbersRead = (x: Obj, keys: string[], what: string): Obj => {
    const text = keys.filter((k) => numberIn(x[k]) !== undefined);
    if (!text.length) return x;
    const name = typeof x.name === "string" && x.name ? x.name : typeof x.stat === "string" ? `the bonus to ${x.stat}` : "an entry";
    for (const k of text)
      fix(what, `${name}: its ${k === "max" ? "maximum" : (WORD[k] ?? k)} was the text ${show(x[k])}; read as ${numberIn(x[k])}`);
    return { ...x, ...Object.fromEntries(text.map((k) => [k, numberIn(x[k])])) };
  };

  const kept = (list: Obj[], ok: (x: Obj) => boolean, what: string) => {
    const out = list.filter(ok);
    if (out.length < list.length)
      fix(
        what,
        `${list.length - out.length} of ${list.length} entries were incomplete and were removed (${list
          .filter((x) => !ok(x))
          .slice(0, 3)
          .map((x) => (typeof x.name === "string" && x.name) || show(x))
          .join(", ")})`,
      );
    return out;
  };
  const itemName = (it: Obj) =>
    (typeof it.label === "string" && it.label) ||
    (typeof it.id === "string" && it.id && nm(it.id)) ||
    (isObj(it.custom) && typeof it.custom.name === "string" && it.custom.name) ||
    "an item";

  // Classes: a known id and a whole level from 1 to 20; twenty levels in all.
  let levels = 0;
  const classes: ClassLevel[] = [];
  for (const c of objects(o.classes, "classes")) {
    if (typeof c.classId !== "string" || !c.classId) {
      fix(
        "classes",
        `a class entry named no class (${show(c.classId)}) and was removed${isNum(c.level) ? `; it had ${c.level} levels` : ""}`,
      );
      continue;
    }
    const said = isNum(c.level) ? c.level : numberIn(c.level);
    let level = said === undefined ? 1 : Math.round(said);
    const room = 20 - levels;
    if (room < 1) {
      fix("class levels", `${nm(c.classId)} was removed: the classes before it already have 20 levels`);
      continue;
    }
    const to = Math.min(room, Math.max(1, level));
    if (!isNum(c.level) || level !== c.level || to !== level)
      fix("class levels", `${nm(c.classId)}: level was ${show(c.level)}; set to ${to}`);
    level = to;
    levels += level;
    classes.push({ ...c, classId: c.classId, level } as ClassLevel);
  }

  const abilityIn = isObj(o.abilityBase)
    ? o.abilityBase
    : (o.abilityBase !== undefined &&
        fix("ability scores", `were ${show(o.abilityBase)}; all six are back at ${base.abilityBase.strength}`),
      {});
  const abilityBase = { ...abilityIn, ...base.abilityBase } as Record<AbilityId, number>;
  for (const a of ABILITY_IDS) {
    const score = num(abilityIn[a], base.abilityBase[a], "ability scores", 1, 30, cap(a));
    abilityBase[a] = Math.round(score);
    // A score is a whole number. One that was not is rounded, and said so (until 2026-12-24 without a word).
    if (abilityBase[a] !== score) fix("ability scores", `${cap(a)} was ${score}; set to ${abilityBase[a]}`);
  }

  const playIn: Obj = isObj(o.play)
    ? o.play
    : (o.play !== undefined && fix("play state", `was ${show(o.play)}; hit points, slots and uses spent are back at full`), {});
  const deathIn: Obj = isObj(playIn.deathSaves)
    ? playIn.deathSaves
    : (playIn.deathSaves !== undefined && fix("death saves", `were ${show(playIn.deathSaves)}; none are marked`), {});
  const play: PlayState = {
    ...base.play,
    ...playIn,
    hp:
      playIn.hp === null || playIn.hp === undefined
        ? null
        : isNum(playIn.hp) || numberIn(playIn.hp) !== undefined
          ? num(playIn.hp, 0, "hit points", -Infinity, Infinity, "current hit points")
          : (fix("hit points", `current hit points were ${show(playIn.hp)}; back at full`), null),
    tempHp: num(playIn.tempHp, 0, "temporary hit points", 0),
    inspiration: yes(playIn.inspiration, "inspiration"),
    slotsUsed: record(playIn.slotsUsed, "spell slots used", finite, (k) => `level ${k}`),
    hitDiceUsed: num(playIn.hitDiceUsed, 0, "hit dice used", 0),
    conditions: strings(playIn.conditions, "conditions"),
    deathSaves: { ...deathIn, success: num(deathIn.success, 0, "death saves", 0, 3), fail: num(deathIn.fail, 0, "death saves", 0, 3) },
    featureUses: record(playIn.featureUses, "feature uses", finite, (k) => nm(useKeyId(k))),
  };
  if (playIn.exhaustion !== undefined) play.exhaustion = num(playIn.exhaustion, 0, "exhaustion", 0, 10);
  if (playIn.wildShape !== undefined) {
    // A form is its name and its hit points: without them there is no form to be in. Its other parts are optional.
    const form = isObj(playIn.wildShape) ? numbersRead(playIn.wildShape, ["hp", "maxHp"], "wild shape") : playIn.wildShape;
    if (!isObj(form)) {
      fix("wild shape");
      delete play.wildShape;
    } else if (typeof form.name !== "string" || !isNum(form.hp) || !isNum(form.maxHp)) {
      fix(
        "wild shape",
        `the form's name and hit points (${show(form.name)}, ${show(form.hp)} of ${show(form.maxHp)}) could not be read; the character is in their own shape`,
      );
      delete play.wildShape;
    } else
      play.wildShape = partsOf(form, "wild shape", form.name || "the form", {
        kind: "text",
        creatureId: "text",
        ownHp: "yes or no",
      }) as unknown as PlayState["wildShape"];
  }
  if (playIn.pactUsed !== undefined) play.pactUsed = num(playIn.pactUsed, 0, "pact slots used", 0);
  if (playIn.hitDiceByDie !== undefined) play.hitDiceByDie = record(playIn.hitDiceByDie, "hit dice used", finite);
  if (playIn.companionHp !== undefined) play.companionHp = record(playIn.companionHp, "companion hit points", finite);
  if (playIn.concentration !== undefined && typeof playIn.concentration !== "string") {
    fix("concentration");
    delete play.concentration;
  }

  const infoIn: Obj = isObj(o.info) ? o.info : (o.info !== undefined && fix("details", `were ${show(o.info)}; now empty`), {});
  const info = { ...base.info, ...infoIn } as CharacterInfo;
  for (const k of Object.keys(base.info) as (keyof CharacterInfo)[]) info[k] = str(infoIn[k], "", "details", String(k));

  const coinsIn: Obj = isObj(o.coins) ? o.coins : (o.coins !== undefined && fix("coins", `were ${show(o.coins)}; now none`), {});
  const coins = { ...coinsIn, ...base.coins } as Coinage;
  for (const k of Object.keys(base.coins) as (keyof Coinage)[]) coins[k] = num(coinsIn[k], 0, "coins", 0, Infinity, String(k));

  // A custom item's own details, each in its own kind: its name and notes text, its weight a number.
  const customOf = (c: unknown, of: string): InvItem["custom"] => {
    if (!isObj(c)) return undefined;
    const x = partsOf(c, "inventory", `${of}, its own details`, {
      type: "text",
      description: "text",
      cost: "text",
      damage: "text",
      weight: "number",
      ac: "number",
    });
    if (x.name !== undefined && (typeof x.name !== "string" || !x.name))
      fix("inventory", `${of}: the name given to it was ${show(x.name)}; now "Item"`);
    return { ...x, name: (typeof x.name === "string" && x.name) || "Item" } as InvItem["custom"];
  };
  /** The parts each entry has always been written with, named where an entry lacks one (ALWAYS_WRITTEN, one level down). */
  const lacks = (x: Obj, what: string, name: string, parts: Record<string, string>) => {
    for (const [k, now] of Object.entries(parts))
      if (x[k] === undefined) fix(what, `${name}: its ${WORD[k] ?? k} was missing from the file; ${now}`);
  };
  /** The inventory's readable entries, with nothing said: what is wrong with the list is named once, where it is read. */
  const itemsIn: Obj[] = Array.isArray(o.inventory) ? o.inventory.filter(isObj) : [];
  const inventory = objects(o.inventory, "inventory").map((it) => {
    const name = itemName(it);
    lacks(it, "inventory", name, { qty: "set to 1", equipped: "read as no", attuned: "read as no" });
    // The rest of an entry, each in its own kind or not at all: a label that is not text broke the exports, found by
    // the engine fuzz (2026-11-23). Each part left out is named (its container, bonus and notes were not).
    const rest = partsOf(it, "inventory", name, { container: "text", magic: "number", pending: "text", notes: "text" });
    return {
      ...rest,
      uid: typeof it.uid === "string" && it.uid ? it.uid : (fix("inventory", `${name}: had no entry number; given a new one`), uid()),
      id:
        typeof it.id === "string"
          ? it.id
          : (fix("inventory", `${name}: what item it is (${show(it.id)}) could not be read; it is kept as a nameless entry`), ""),
      qty: num(it.qty, 1, "inventory", 0, Infinity, `${name}: quantity`),
      equipped: yes(it.equipped, "inventory", `${name}: whether it is equipped`),
      attuned: yes(it.attuned, "inventory", `${name}: whether it is attuned`),
      label: typeof it.label === "string" ? it.label : undefined,
      container: rest.container,
      magic: rest.magic,
      twoHanded: it.twoHanded === undefined ? undefined : yes(it.twoHanded, "inventory", `${name}: whether it is held in two hands`),
      // Written only for an item whose switch was used: an entry without it stays without it.
      ...(it.unlocked === undefined ? {} : { unlocked: yes(it.unlocked, "inventory", `${name}: whether its later benefits are unlocked`) }),
      custom: customOf(it.custom, name),
    };
  }) as InvItem[];
  // (Asked of the list read with a name of "" until 2026-12-24, so a damaged list was reported twice, once as a part
  // with no name.)
  if (itemsIn.some((it) => (it.label !== undefined && typeof it.label !== "string") || (it.custom !== undefined && !isObj(it.custom))))
    fix("inventory", "an item's own name or details could not be read; the item is kept without them");

  const character: Character = {
    ...base,
    ...(o as Partial<Character>),
    version: 2,
    name: str(o.name, "", "name"),
    playerName: str(o.playerName, "", "player name"),
    notes: str(o.notes, "", "notes"),
    xp: num(o.xp, 0, "experience", 0),
    race: optStr("race"),
    background: optStr("background"),
    classes,
    abilityBase,
    abilityMethod:
      o.abilityMethod === "standard" || o.abilityMethod === "manual" || o.abilityMethod === "pointbuy"
        ? o.abilityMethod
        : (o.abilityMethod !== undefined && fix("ability score method", `was ${show(o.abilityMethod)}; set to ${base.abilityMethod}`),
          base.abilityMethod),
    selections: record(o.selections, "choices", idList, (k) => {
      const [owner, rule] = k.split("|");
      return `${nm(owner)}${rule !== undefined && /^\d+$/.test(rule) ? `, choice ${Number(rule) + 1}` : ""}`;
    }),
    options: strings(o.options, "options"),
    extras: strings(o.extras, "added content"),
    sources: strings(o.sources, "books"),
    customStats: kept(
      objects(o.customStats, "custom bonuses").map((c) => numbersRead(c, ["value"], "custom bonuses")),
      (c) => typeof c.stat === "string" && isNum(c.value),
      "custom bonuses",
    ).map((c) => ({
      ...partsOf(c, "custom bonuses", `the bonus to ${String(c.stat)}`, { note: "text" }),
      id: entryId(c.id, "custom bonuses", `the bonus to ${String(c.stat)}`),
    })) as Character["customStats"],
    hpMode:
      o.hpMode === "roll"
        ? "roll"
        : (o.hpMode !== undefined && o.hpMode !== "average" && fix("hit point method", `was ${show(o.hpMode)}; set to the fixed average`),
          "average"),
    hpRolls: record(
      o.hpRolls,
      "hit point rolls",
      (x) => (isNum(x) && x >= 1 ? Math.round(x) : undefined),
      (k) => `level ${k}`,
    ),
    prepared: record(o.prepared, "prepared spells", idList),
    inventory,
    coins,
    // An attack added by hand is the player's own, so it stays whatever is wrong with it: each part that could not be
    // read is put at its default and named (only the list was looked at; a name that was a number went to the sheet).
    attacks: objects(o.attacks, "attacks").map((a) => {
      const name = str(a.name, "Attack", "attacks", "an attack's name");
      lacks(a, "attacks", name, {
        name: `now "Attack"`,
        ability: "set to Strength",
        proficient: "read as no",
        damage: "now empty",
        damageType: "now empty",
        bonus: "set to 0",
      });
      return {
        ...partsOf(a, "attacks", name, { notes: "text" }),
        uid: entryId(a.uid, "attacks", name),
        name,
        ability: (ABILITY_IDS as readonly unknown[]).includes(a.ability)
          ? a.ability
          : (a.ability !== undefined && fix("attacks", `${name}: its ability was ${show(a.ability)}; set to Strength`), "strength"),
        proficient: yes(a.proficient, "attacks", `${name}: whether you are proficient`),
        damage: str(a.damage, "", "attacks", `${name}: its damage`),
        damageType: str(a.damageType, "", "attacks", `${name}: its damage type`),
        bonus: num(a.bonus, 0, "attacks", -Infinity, Infinity, `${name}: its bonus`),
      };
    }) as unknown as CustomAttack[],
    companions: kept(objects(o.companions, "companions"), (c) => typeof c.name === "string", "companions").map((c) => ({
      ...partsOf(c, "companions", String(c.name), { hp: "number", notes: "text" }),
      uid: entryId(c.uid, "companions", String(c.name)),
      id:
        typeof c.id === "string"
          ? c.id
          : (c.id !== undefined && fix("companions", `${String(c.name)}: what it is was ${show(c.id)}; kept as one of your own`), ""),
    })) as CompanionEntry[],
    resources: kept(
      objects(o.resources, "counters").map((x) => numbersRead(x, ["current", "max"], "counters")),
      (x) => typeof x.name === "string" && isNum(x.current) && isNum(x.max),
      "counters",
    ).map((x) => ({
      ...x,
      id: entryId(x.id, "counters", String(x.name)),
      // A counter with no word for when it comes back acted as one that comes back after a long rest (src/aurora/rest.ts).
      refresh: str(x.refresh, "long", "counters", `${String(x.name)}: when it comes back`),
    })) as unknown as Resource[],
    info,
    play,
  };
  // A roll is a whole number too: one that was not is rounded, and said so.
  for (const [k, x] of Object.entries(isObj(o.hpRolls) ? o.hpRolls : {}))
    if (isNum(x) && x >= 1 && Math.round(x) !== x) fix("hit point rolls", `level ${k}: was ${x}; set to ${Math.round(x)}`);
  // Optional fields: kept when well formed, dropped (and named) when not.
  for (const key of ["declined", "taken", "acceptedFindings", "equipmentAdded", "grantedItemsAdded"] as const) {
    const v = optStrings(key);
    if (v === undefined) delete character[key];
    else character[key] = v;
  }
  for (const key of ["importReport", "repairReport", "movedFrom", "portrait", "checkedWith"] as const) {
    const v = optStr(key);
    if (v === undefined) delete character[key];
    else character[key] = v;
  }
  for (const [key, label] of [
    ["hpChosen", "whether the hit points were chosen"],
    ["rarityPrices", "whether magic items cost their rarity's value"],
    ["favoritesHidden", "whether the favorites row is hidden"],
  ] as const)
    if (o[key] !== undefined && typeof o[key] !== "boolean") character[key] = yes(o[key], PART[key], label);
  for (const key of ["abilityBases", "pointBuy", "hpRollLog", "equipmentLedger", "attackEdits"] as const)
    if (optObj(key) === undefined) delete character[key];
  // What is inside each of them, entry by entry (the audit of 2026-12-24: they were only checked to be an object, so
  // an edit, a cost or a log entry of the wrong kind opened with nothing repaired and broke the sheet, the exports,
  // the rules check or the hit point dialog). What cannot be read goes, named; the rest of the part stays.
  const entries = (key: "abilityBases" | "pointBuy" | "hpRollLog" | "attackEdits") => Object.entries((character[key] ?? {}) as Obj);
  if (character.abilityBases) {
    const bases: Obj = {};
    for (const [method, scores] of entries("abilityBases"))
      if (isObj(scores) && ABILITY_IDS.every((a) => isNum(scores[a]))) bases[method] = scores;
      else fix(PART.abilityBases, `the scores kept for the "${method}" method were ${show(scores)}; removed`);
    character.abilityBases = bases as Character["abilityBases"];
  }
  if (character.pointBuy) {
    // House rules: a part that cannot be read falls back to the standard rule for it (src/aurora/pointBuy.ts).
    const rules = partsOf(character.pointBuy as unknown as Obj, PART.pointBuy, "the house rules", {
      budget: "number",
      min: "number",
      max: "number",
    });
    if (rules.costs !== undefined) {
      if (!isObj(rules.costs)) {
        fix(PART.pointBuy, `the costs were ${show(rules.costs)}; the standard costs apply`);
        delete rules.costs;
      } else {
        const costs: Obj = {};
        for (const [score, cost] of Object.entries(rules.costs))
          if (isNum(cost)) costs[score] = cost;
          else fix(PART.pointBuy, `the cost of a score of ${score} was ${show(cost)}; the standard cost applies`);
        rules.costs = costs;
      }
    }
    character.pointBuy = rules as unknown as Character["pointBuy"];
  }
  if (character.hpRollLog) {
    const log: Obj = {};
    for (const [level, roll] of entries("hpRollLog"))
      if (isObj(roll) && isNum(roll.value) && isNum(roll.die) && typeof roll.by === "string")
        log[level] = partsOf(roll, PART.hpRollLog, `level ${level}`, { at: "number" });
      else fix(PART.hpRollLog, `level ${level}: the record of who rolled was ${show(roll)}; removed (the roll itself stays)`);
    character.hpRollLog = log as Character["hpRollLog"];
  }
  if (character.attackEdits) {
    const edits: Obj = {};
    for (const [item, edit] of entries("attackEdits")) {
      const of = `the edit of ${itemName(itemsIn.find((it) => it.uid === item) ?? {})}'s attack`;
      if (isObj(edit))
        edits[item] = partsOf(edit, PART.attackEdits, of, {
          name: "text",
          damage: "text",
          damageType: "text",
          notes: "text",
          ammoUid: "text",
          bonusAdjust: "number",
          hidden: "yes or no",
        });
      else fix(PART.attackEdits, `${of} was ${show(edit)}; removed (the attack is as calculated)`);
    }
    character.attackEdits = edits as Character["attackEdits"];
  }
  // A decision the move left is a question to show: its place, both picks and what it is about, all text. One that is
  // not cannot be asked (a list that was not one took the whole app down, outside any tab), so it goes, named.
  if (o.moveDecisions !== undefined) {
    const asked: Obj[] = [];
    for (const d of objects(o.moveDecisions, PART.moveDecisions)) {
      const options = d.options === undefined ? undefined : idList(d.options);
      if (
        [d.key, d.older, d.newer, d.what].every((x) => typeof x === "string") &&
        (d.kind === undefined || typeof d.kind === "string") &&
        (d.options === undefined || (options && options.length === (d.options as unknown[]).length))
      )
        asked.push(d);
      else fix(PART.moveDecisions, `a decision (${show(d.what ?? d.key)}) could not be read and was removed`);
    }
    if (asked.length) character.moveDecisions = asked as unknown as MoveDecision[];
    else delete character.moveDecisions;
  }
  for (const key of ["journal", "favorites"] as const) if (o[key] !== undefined) (character as unknown as Obj)[key] = objects(o[key], key);
  // A journal entry is text throughout (the Journal sorts by date); a ledger entry is a list of items and an amount.
  if (character.journal)
    character.journal = character.journal.map((e) => {
      const j = e as unknown as Obj;
      const text = (k: string) => str(j[k], "", "journal", `an entry's ${k}`);
      return { ...j, uid: entryId(j.uid, "journal", "an entry", false), date: text("date"), title: text("title"), text: text("text") };
    });
  // A favorite is a kind and what it points at.
  if (character.favorites)
    character.favorites = kept(
      character.favorites as unknown as Obj[],
      (f) => typeof f.kind === "string" && typeof f.ref === "string",
      "favorites",
    ).map((f) => ({ ...f, uid: entryId(f.uid, "favorites", "a favorite") })) as unknown as Favorite[];
  if (character.equipmentLedger) {
    const ledger: NonNullable<Character["equipmentLedger"]> = {};
    for (const [label, raw] of Object.entries(character.equipmentLedger as unknown as Obj)) {
      const e = raw as Obj | null;
      if (!e || typeof e !== "object" || !Array.isArray(e.items)) {
        fix("starting equipment", `the record of "${label}" could not be read and is dropped (the items stay in the inventory)`);
        continue;
      }
      const of = `the record of "${label}"`;
      const items = (e.items as unknown[]).filter(isObj);
      if (items.length < e.items.length)
        fix(
          "starting equipment",
          `${of}: ${e.items.length - items.length} of ${e.items.length} entries could not be read and were removed`,
        );
      ledger[label] = {
        ...e,
        items: items.map((i) => ({
          ...i,
          id: str(i.id, "", "starting equipment", `${of}: an item's id`),
          name: str(i.name, "", "starting equipment", `${of}: an item's name`),
          qty: num(i.qty, 1, "starting equipment", -Infinity, Infinity, `${of}: an item's quantity`),
        })),
        gp: num(e.gp, 0, "starting equipment", -Infinity, Infinity, `${of}: its gold`),
      };
    }
    character.equipmentLedger = ledger;
  }
  if (o.priceMultiplier !== undefined && !(isNum(o.priceMultiplier) && o.priceMultiplier > 0)) {
    fix("price multiplier", `was ${show(o.priceMultiplier)}; back to normal prices`);
    delete character.priceMultiplier;
  }
  return { character, repaired, damage };
}

/** Where each damaged part is put right, for the report. */
const REDO: [RegExp, string][] = [
  [
    /^(choices|choices turned down|optional choices taken|options)$/,
    "On Build these choices are open again (marked as still to choose). Make them again there.",
  ],
  [/^(classes|class levels|species|background)$/, "Check your species, background, classes and levels on Build."],
  [
    /^(ability scores|ability score method|ability scores by method|point buy rules)$/,
    "Set your ability scores again on Build, Abilities.",
  ],
  [
    /^(hit point rolls|hit point roll log|hit point method)$/,
    "Enter your hit point rolls again in the hit point dialog (click the hit points).",
  ],
  [/^prepared spells$/, "Prepare your spells again on Magic."],
  [
    /^(inventory|coins|starting equipment|items from features|attack edits|attacks|price multiplier|prices by rarity)$/,
    "Check your gear, coins and attacks on Equipment.",
  ],
  [
    /^(play state|hit points|temporary hit points|spell slots used|pact slots used|hit dice used|conditions|death saves|feature uses|exhaustion|wild shape|companion hit points|concentration|inspiration)$/,
    "Set what is spent again on Play.",
  ],
  [/^(name|player name|notes|details|portrait|journal|experience)$/, "Fill these in again in the character's details."],
  [/^(added content|custom bonuses|companions|counters|books|favorites)$/, "Add these again on Manage."],
  [
    /^decisions left by the move$/,
    "Look over the subclass and the choices on Build: a question the move to the current rules left for you is no longer asked.",
  ],
];

/**
 * The report of a damaged file, for the player: each damaged part, what exactly was wrong, what the app did, and where
 * to put it right. Kept on the character (`repairReport`) so Build can show it again. Empty when nothing was damaged.
 */
export function repairReportText(damage: Damage[], file = "", when = new Date()): string {
  if (!damage.length) return "";
  const parts = [...new Set(damage.map((d) => d.part))];
  const lines = [
    `Repair report${file ? `: ${file}` : ""}, ${when.toLocaleDateString()}`,
    `${parts.length === 1 ? "One part" : `${parts.length} parts`} of this character could not be read or ${parts.length === 1 ? "was" : "were"} missing. Everything else is as it was saved.`,
    "",
  ];
  const said = new Set<string>();
  for (const part of parts) {
    lines.push(`${cap(part)}:`, ...damage.filter((d) => d.part === part).map((d) => `- ${d.detail}`));
    const redo = REDO.find(([re]) => re.test(part))?.[1];
    if (redo && !said.has(redo)) {
      said.add(redo);
      lines.push(`To put right: ${redo}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}

/**
 * A character read from a file or the library, with the report of anything damaged kept on it. An earlier report
 * stays in front of nothing: the newer one goes first.
 */
export function openCharacter(
  raw: unknown,
  file = "",
  nameOf?: (id: string) => string | undefined,
  when = new Date(),
): { character: Character; repaired: string[] } {
  const { character, repaired, damage } = sanitizeCharacter(raw, nameOf);
  if (!damage.length) return { character, repaired };
  const text = repairReportText(damage, file, when);
  return { character: { ...character, repairReport: [text, character.repairReport].filter(Boolean).join("\n\n") }, repaired };
}

/**
 * The name to show for an inventory item: its own label, the element's name, or the custom name. An item whose content
 * is gone and was never kept says so in words, with its id for finding the content it came from.
 */
export function itemLabel(it: InvItem, name?: string): string {
  const base = it.label?.trim() || name || it.custom?.name || (it.id ? `Item of content that is not loaded (${it.id})` : "Item");
  return it.magic && !/[+]\d/.test(base) ? `${base} +${it.magic}` : base;
}

/**
 * Whether the player has settled how hit points work (C7.10, Chris 2026-10-29: players did not know they could change
 * them): chosen in the hit point dialog, or plainly so from an older save (rolled, or rolls recorded).
 */
export const hpConfigured = (ch: Pick<Character, "hpChosen" | "hpMode" | "hpRolls">): boolean =>
  !!ch.hpChosen || ch.hpMode === "roll" || Object.keys(ch.hpRolls ?? {}).length > 0;
