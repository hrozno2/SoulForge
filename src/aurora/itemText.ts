/**
 * What a magic item gives the one who wears, holds or carries it, by the item's own text (2026-12-29).
 *
 * 5e.tools' data has a flat field for an item's armor class, saves and speeds, with no word of when it holds. The
 * book's sentence decides: a bonus that comes after an action, for a time, against something, to others or in a place
 * is no standing bonus and is not on the sheet (it stays in the item's text). And what the text gives outright, and the
 * data leaves out (an armor formula, a proficiency, a speed, a sense), the worn item gives.
 *
 * Only items are read here. An artificer's plan for an item carries the same text and gives nothing.
 */
import { SKILL_ABILITY } from "./character";
import type { AElement, ARule } from "./types";

export interface ItemTextIds {
  tool(name: string): string;
  weapon(kind: string): string | undefined;
  armor(kind: string): string;
  skill(name: string): string;
  language(name: string): string;
  /** The Vision element of a sense at a range, made if it is not there. */
  sense(kind: string, range: number): string;
}
/** The defenses 5e.tools lists for an item, whether they last or not: the text says which do. */
export interface ItemDefenses {
  resist?: unknown;
  immune?: unknown;
  conditionImmune?: unknown;
  vulnerable?: unknown;
}

const ITEM_TYPES = /^(?:Magic Item|Item|Armor|Weapon)$/;
const ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const stat = (name: string, value: string, extra: Partial<ARule> = {}) => ({ kind: "stat", name, value, ...extra }) as ARule;

/** One clause of an item's text, and whether what it says of the bearer holds the whole time the item is in use. */
export interface ItemSentence {
  text: string;
  /** The sentence it is part of. */
  whole: string;
  standing: boolean;
}

/** What turns a property on: everything the same passage says after it lasts only while it is on. */
const TURNED_ON =
  /\b(?:as an? (?:bonus |magic |free )?action|(?:use|take|using|taking) (?:an? |your )(?:bonus |magic |free )?(?:re)?action|expend(?:s|ing)?|command word|invoke|drinks?|drank|transfer(?:s|red|ring)?|draws?|for (?:the duration|(?:up to )?(?:\d+|one|ten|1d\d+) (?:minute|hour|round|day)s?))\b/i;
/** Wearing, holding, carrying or being attuned to the item is what makes it count at all: no further condition. */
const IN_USE =
  /\b(?:while|when|as long as)\b(?:(?!,|\byou (?:have|gain|are immune|are proficient|can|take|know)\b).)*?\b(?:wear|wearing|worn|hold|holding|carry|carrying|wield|wielding|attuned|attune|on your person|on your skin|in your possession)\b(?:(?!,|;|:|\band (?!attuned|carrying|holding|wearing)|\byou (?:have|gain|are immune|are proficient|can|take|know)\b|\byour (?:walking )?(?:speed|ac|armor class)\b).)*/gi;
/**
 * Words that change nothing: "unless your speed is higher" and "if it isn't already 21" (the better counts), "if you
 * don't already have it", the state a relic's own entry is of, and an orrery that works from the same room.
 */
const NO_CONDITION = new RegExp(
  [
    "\\bunless (?:your|you|it)\\b[^,.]*\\b(?:higher|greater|faster|better)\\b",
    "\\b(?:if|unless) (?:it|your \\w+(?: score)?) (?:is|isn['’]t|is not) already\\b[^,.)]*(?: or higher)?",
    "\\([^)]*has no effect[^)]*\\)",
    "\\bif (?:you (?:don['’]t|do not) already have (?:it|them)|already proficient)\\b",
    "\\beven (?:if|while|when)\\b[^,.]*",
    "\\bwhile leaving your hands free\\b",
    "\\b(?:when|while) (?:the|this) [\\w' -]+? (?:reaches|is in) (?:an?|its) (?:dormant|awakened|exalted) state\\b",
    "\\bas long as the \\w+ is within \\d+ feet of you\\b",
    "\\bwhich you can use\\b",
    "\\bwhile this [^.]*? orbits your head\\b",
    "\\bif you already have that sense\\b",
    "\\bresistance against (?=\\w+ damage\\b)",
  ].join("|"),
  "gi",
);
const CONDITION =
  /\b(?:when|whenever|until|if|while|unless|during|once|first time|next|against|made to|each of your turns|each turn|every (?:two|other)|within \d+|allies|ally|creatures?|riders?|mount|target|must|centered on|(?:in|while underwater|while in) (?:an area of |that )?(?:dim light|bright light|darkness|sunlight)|becomes? (?:an? )?\+\d|for (?:the duration|(?:up to )?(?:\d+|one|ten) (?:minute|hour|round)s?)|as an? (?:bonus |magic |free )?action|can (?:use|expend|choose))\b/i;

/** A property that lasts only for a while once it is on, which a sentence after it still may speak of. */
const FOR_A_WHILE =
  /\b(?:for (?:the duration|(?:up to )?(?:\d+|one|ten|an?|1d\d+) (?:minute|hour|round|day|turn)s?)|until|while|lasts?|end of|ends)\b/i;
/** A sentence that goes on to another property of the item: "In addition, you have ...", "You can also speak ...". */
const ANOTHER = /^(?:(?:in addition|additionally),(?! you can\b)|you can also\b)/i;

const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** Where a sentence starts another clause of its own: "..., and you have resistance", "..., you have advantage". */
const CLAUSE =
  /,? (?=and you(?:r|['’]re)? (?!can use the)\w)|, (?=you (?:have|gain|are|know)\b)| (?=and (?:to saving throws|can use them)\b)|; /;

/** One paragraph or list entry, in order; a heading outside a list starts a new passage. */
interface Block {
  text: string;
  item: boolean;
  heading: boolean;
}
function blocks(html: string): Block[] {
  const out: Block[] = [];
  let text = "";
  let inItem = 0;
  let inHeading = false;
  const flush = (heading = false) => {
    if (words(text) || heading) out.push({ text: words(text), item: inItem > 0, heading });
    text = "";
  };
  for (const part of html.split(/(<\/?(?:h\d|ul|ol|li|p)\b[^>]*>)/)) {
    const tag = /^<(\/?)(h\d|ul|ol|li|p)\b/.exec(part);
    if (!tag) {
      if (!inHeading) text += part;
      continue;
    }
    const [, close, name] = tag;
    if (/^h/.test(name)) {
      if (!close && !inItem) flush(true);
      inHeading = !close;
    } else if (name === "li") {
      flush();
      inItem = Math.max(0, inItem + (close ? -1 : 1));
    } else if (!inItem || name !== "p") flush();
    else text += " ";
  }
  flush();
  return out;
}

/**
 * The clauses of an item's text. A table (a deck's cards, a tooth's effects) holds one result of many: what it says is
 * not the bearer's for having the item.
 */
export function itemSentences(html: string): ItemSentence[] {
  const out: ItemSentence[] = [];
  /** A passage that ends "... with the following effects:" says of the list, or of the passages, after it when they hold. */
  let list = false;
  let passages = false;
  let transferred = false;
  let last: Block | undefined;
  let lead = false;
  for (const b of blocks(html.replace(/<table[\s\S]*?<\/table>/g, " "))) {
    if (b.heading) {
      if (last && !last.item && /:$/.test(last.text)) passages = lead;
      list = transferred = false;
    }
    if (!b.text) continue;
    last = b;
    const before: boolean = passages || (b.item ? list : transferred);
    let on: boolean = before;
    let whileOn: boolean = false;
    if (!b.item) list = false;
    for (const whole of b.text.split(/(?<=[.!?:])\s+/)) {
      // "You can expend 2 charges to .... In addition, you have resistance to fire damage": a property of its own.
      if (on && !before && !whileOn && ANOTHER.test(whole)) on = false;
      // "If you help slay ..., you gain ..., and you ...": the opening condition is every clause's.
      let opening = false;
      for (const s of whole.split(CLAUSE)) {
        // Taking an ioun stone off its orbit turns nothing on.
        if (TURNED_ON.test(s) && !/\bseize and stow\b/i.test(s)) on = true;
        if (on && FOR_A_WHILE.test(s.replace(IN_USE, " "))) whileOn = true;
        if (/\btransfer\b/i.test(s)) transferred = true;
        const rest = s.replace(IN_USE, " ").replace(NO_CONDITION, " ");
        const condition = CONDITION.test(rest);
        out.push({ text: s, whole, standing: !on && !opening && !condition });
        if (condition && /^\W*(?:and )?(?:if|when|whenever|while|until|during|once|in|as long as)\b/i.test(rest)) opening = true;
      }
    }
    // A list under "If you help slay an air elemental ..., you gain the following:" holds under that condition; one
    // under "If you aren't a dwarf, ..." gives a dwarf only what it has already.
    if (!b.item && /:$/.test(b.text)) {
      const opens = b.text
        .split(/(?<=[.!?])\s+/)
        .at(-1)!
        .replace(IN_USE, " ")
        .replace(NO_CONDITION, " ")
        .replace(/\bif you aren['’]t an? [a-z ]+,/i, " ");
      lead = list = on || CONDITION.test(opens);
    }
  }
  for (const [t] of html.matchAll(/<table[\s\S]*?<\/table>/g))
    for (const cell of t.split(/<\/t[dh]>/)) if (words(cell)) out.push({ text: words(cell), whole: words(cell), standing: false });
  return out;
}

const SPEED_WORD: Record<string, string> = { fly: "fly(?:ing)?", swim: "swim(?:ming)?", climb: "climb(?:ing)?", burrow: "burrow(?:ing)?" };
const ABILITY = ABILITIES.join("|");

/** Whether the item's text gives this flat rule for good. `undefined`: the text does not speak of it, and the data stands. */
function judged(r: ARule & { kind: "stat" }, text: ItemSentence[]): { keep: boolean; value?: string; equipped?: string } | undefined {
  // One whose condition the sheet knows already (Bracers of Defense: no armor and no shield).
  if (r.equipped) return undefined;
  const name = r.name.toLowerCase();
  let mention: RegExp | undefined;
  let word: RegExp | undefined;
  if (name === "ac:misc") {
    word = /\b(?:ac|armor class|becomes a \+\d shield|becomes \+\d armor)\b/i;
    mention =
      /^(?!this bonus is in addition)(?=.*(?:\bbonus\b[^.]*\b(?:ac|armor class)\b|\bbecomes a \+\d shield\b|\bbecomes \+\d armor\b))/i;
  }
  const save = /^(\w+):save:misc$/.exec(name);
  if (save) {
    word = /\b(?:saving throws?|saves)\b/i;
    mention = /\bbonus\b[^.]*\b(?:saving throws?|saves)\b/i;
  }
  const speed = /^innate speed:(\w+)$/.exec(name);
  if (speed)
    mention = new RegExp(
      `\\b${SPEED_WORD[speed[1]] ?? speed[1]} speed\\b|\\bpower of flight\\b${speed[1] === "fly" ? "|\\byou can fly\\b" : ""}`,
      "i",
    );
  if (/^(?:innate speed:\w+:misc|speed:misc)$/.test(name))
    mention = /\bbonus to (?:your )?speed\b|\bspeed (?:is increased|increases) by\b/i;
  const score = /^(\w+):score:set$/.exec(name);
  if (score) mention = new RegExp(`\\b${score[1]} (?:score|(?:and|or) \\w+ scores?)\\b`, "i");
  // "A +5 bonus to Strength (Athletics) checks made to climb or swim" is not one to Athletics.
  const skill = /^([a-z ]+):misc$/.exec(name);
  if (skill && skill[1] in SKILL_ABILITY)
    return text.some((s) => new RegExp(`\\bbonus\\b[^.]*\\(${skill[1]}\\) checks (?:(?:made|you make) )?to\\b`, "i").test(s.text))
      ? { keep: false }
      : undefined;
  if (!mention) return undefined;
  // "Only on beasts that have an innate swimming speed" says nothing of the bearer.
  const said = text.filter(
    (s) =>
      (word ? word.test(s.text) && mention.test(s.whole) : mention.test(s.text)) && !/\bthat ha(?:s|ve) an? \w+ \w+ speed\b/i.test(s.text),
  );
  if (!said.length) return undefined;
  for (const s of said) {
    if (!s.standing) continue;
    if (!save) return { keep: true };
    const m = new RegExp(`\\+(\\d+) bonus (?:to|on) ((?:(?!\\bbonus\\b)[^.])*?)\\b(?:saving throws?|saves)\\b`, "i").exec(s.whole);
    if (!m) return { keep: true };
    if (/\bdeath\s*$/i.test(m[2])) continue;
    // "+1 bonus to Dexterity saving throws", "to Strength checks and Strength saving throws": that ability's save only.
    const named = m[2].toLowerCase().match(new RegExp(`\\b(?:${ABILITY})\\b(?! checks)`, "g"));
    if (named && !named.includes(save[1])) return { keep: false };
    return { keep: true, value: m[1] };
  }
  // The off hand is a state of the sheet's own: a second weapon in hand.
  if (said.some((s) => /\bas long as it is used as your off-?hand weapon\b/i.test(s.whole)))
    return { keep: true, equipped: "[secondary:any]" };
  return { keep: false };
}

/** Whether a sense or a language the data grants is the bearer's ("the dog can speak Common" is not). */
function othersOwn(r: ARule, out: ReadonlyMap<string, AElement>, text: ItemSentence[]): boolean {
  if (r.kind !== "grant" || (r.type !== "Vision" && r.type !== "Language")) return false;
  const word = (out.get(r.id)?.name ?? "").replace(/\s*\(.*$/, "");
  const said = word ? text.filter((s) => new RegExp(`\\b${word}\\b`, "i").test(s.text)) : [];
  return said.length > 0 && !said.some((s) => /\byou(?:r|['’]re)?\b/i.test(s.whole));
}

const DAMAGE = "acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder";
const names = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === "string") : []);

/** What the item's text gives outright. */
function given(
  el: AElement,
  text: ItemSentence[],
  ids: ItemTextIds,
  data: ItemDefenses,
  known: { weapons: Set<string>; languages: string[] },
) {
  const rules: ARule[] = [];
  const grant = (type: string, id: string) => rules.push({ kind: "grant", type, id } as ARule);
  let trained = false;
  const alsoBy: string[] = [];
  const group = `item ${el.name.replace(/^[+-]\d+\s*/, "").toLowerCase()}`;
  // "If you already have darkvision, the cloak increases its range by 60 feet": on top of the sense of one's own.
  // Where the sense itself is the bearer's: not a dragon queen's servants' only.
  const seen = text.findIndex((s) => s.standing && /\bdarkvision\b/i.test(s.text) && /\byour?\b/i.test(s.text));
  const all =
    seen < 0
      ? ""
      : text
          .slice(seen)
          .map((s) => s.whole)
          .join(" ");
  const more =
    /\bif you already have darkvision\b[^.]*?\bincreases [^.]*?by (\d+) feet/i.exec(all) ??
    /\bthe range of your darkvision increases by (\d+) feet/i.exec(all) ??
    /\bor (?:to )?an additional (\d+) feet(?: of darkvision)? if you already have\b/i.exec(all);
  if (more) rules.push(stat("darkvision:range:more", more[1], { bonus: group }));
  for (const { text: s, whole, standing } of text) {
    // An armor formula holds "if you aren't wearing armor", which is its rule's own condition.
    const formula =
      /\b(?:if|while) you (?:aren['’]t|are not) wearing armor\b[^.]*?\b(?:armor class|ac) (?:is|of|equals) (\d+)(?: (?:\+|plus) your dexterity (?:modifier|bonus))?(?: \(maximum of \+(\d+)\))?/i.exec(
        whole,
      );
    const ability = new RegExp(
      `\\bwearing no armor, you can add your (${ABILITY}) (?:bonus|modifier) to your (?:armor class|ac)\\b`,
      "i",
    ).exec(whole);
    if ((formula || ability) && !TURNED_ON.test(whole)) {
      // "You can add": nobody has to add a penalty.
      if (ability)
        rules.push(stat("ac:misc", `max(0, {${ability[1].toLowerCase()}:modifier})`, { bonus: group, equipped: "[armor:none]" }));
      if (formula) {
        const dex = !/dexterity (?:modifier|bonus)/i.test(formula[0])
          ? ""
          : formula[2]
            ? ` + min(${formula[2]}, {dexterity:modifier})`
            : " + {dexterity:modifier}";
        const shield = /\bno shield\b|\b(?:or|and not) (?:wielding|using) a shield\b/i.test(whole) ? ",[shield:none]" : "";
        rules.push(
          stat("ac:calculation", dex ? formula[1] + dex : formula[1], {
            bonus: "calculation",
            equipped: `[armor:none]${shield}`,
            alt: el.name,
          }),
        );
      }
      continue;
    }
    // "You are considered proficient with this armor even if you lack proficiency with medium armor."
    // "A magic melee weapon with which you're proficient", "you have proficiency with it".
    if (
      standing &&
      (/\byou(?:['’]re| are) (?:considered )?(?:proficient|trained) with (?:it|this (?:armor|weapon)|the armor)\b/i.test(s) ||
        /\bweapon with which you(?:['’]re| are) proficient\b|\byou have proficiency with it\b(?! when)/i.test(s))
    )
      trained = true;
    if (/\bspeed (?:is not|isn['’]t) reduced (?:by|if)\b[^.]*\bheavy armor\b/i.test(s))
      grant("Grants", "ID_INTERNAL_GRANT_ARMOR_IGNORE_STRENGTH_REQUIREMENT");
    // "If you are proficient with shortswords or longswords, you are proficient with the sun blade."
    const either = /^if you are proficient with (\w+)s or (\w+)s, you are proficient with\b/i.exec(whole);
    if (either && el.type === "Weapon")
      for (const w of [either[1], either[2]]) if (known.weapons.has(w.toLowerCase())) alsoBy.push(ids.weapon(w.toLowerCase())!);
    if (!standing && !/^while cursed\b/i.test(whole)) continue;
    // Proficiencies: a skill, a tool or a kind of weapon, by name.
    const prof = /\b(?:have|gain|grants? you) proficiency (?:with|in) ([^.]+)|\byou are proficient (?:with|in) ([^.]+)/i.exec(s);
    if (prof) {
      // "The History skill, or a +1 bonus to checks with that skill if already proficient."
      const instead = /^the (\w+) skill, or a \+(\d+) bonus to checks with that skill if already proficient/i.exec(prof[1] ?? "");
      if (instead)
        rules.push(
          stat(`${instead[1].toLowerCase()}:misc`, instead[2], { bonus: group, requirements: ids.skill(instead[1].toLowerCase()) }),
        );
      const list = (prof[1] ?? prof[2])
        .replace(NO_CONDITION, " ")
        .replace(
          /\bartisan['’]s tools related to blacksmithing, brewing, and stonemasonry\b/i,
          "smith's tools, brewer's supplies, mason's tools",
        )
        .replace(/\bas part of\b.*$/i, "")
        .replace(/\band (?:have|gain|you|can|are)\b.*$/i, "")
        .replace(/\b(?:the|an?|with|in|skills?|all)\b/gi, " ")
        .split(/,|\band\b/i)
        .map((x) => x.replace(/\s+/g, " ").trim().toLowerCase())
        .filter(Boolean);
      for (const x of list) {
        const one = x.replace(/s$/, "");
        if (x in SKILL_ABILITY) grant("Proficiency", ids.skill(x));
        else if (/(?:tools|supplies|utensils|kit|instruments)$/.test(x) && !/\b(?:one|choice|artisan['’]s)\b/.test(x))
          grant("Proficiency", ids.tool(x.replace(/’/g, "'")));
        else if (known.weapons.has(x) || known.weapons.has(one)) {
          const id = ids.weapon(known.weapons.has(x) ? x : one);
          if (id) grant("Proficiency", id);
        }
      }
    }
    // Speeds.
    for (const kind of Object.keys(SPEED_WORD)) {
      const m = new RegExp(
        `\\b(?:have|gain|grants? you|gives? you)\\b[^.]*?\\b${SPEED_WORD[kind]} speed(?: of (\\d+)| equal to your (?:walking )?speed)`,
        "i",
      ).exec(s);
      if (m) rules.push(stat(`innate speed:${kind}`, m[1] ?? "speed", { bonus: "base" }));
    }
    const faster = /\byour (walking )?speed (?:increases|is increased) by (\d+)/i.exec(s);
    if (faster) {
      rules.push(stat("speed:misc", faster[2], { bonus: group }));
      if (!faster[1]) for (const k of Object.keys(SPEED_WORD)) rules.push(stat(`innate speed:${k}:misc`, faster[2], { bonus: group }));
    }
    // Senses.
    const sense =
      /\b(?:have|gain|gives? you|grants? you)\b[^.]*? ?\b(darkvision|blindsight|truesight|tremorsense)\b(?: out to| with| within| to)?(?: a (?:range|radius) of)? (\d+)(?: feet| ft)/i.exec(
        s,
      );
    if (sense) {
      const kind = sense[1].toLowerCase();
      grant("Vision", ids.sense(kind, Number(sense[2])));
    }
    // "You can't be charmed or frightened."
    const never = /\byou can['’]t be ([^.]+)/i.exec(s);
    if (never)
      for (const c of names(data.conditionImmune))
        if (new RegExp(`\\b${c}\\b`, "i").test(never[1])) grant("Condition", `ID_INTERNAL_CONDITION_CONDITION_IMMUNITY_${c.toUpperCase()}`);
    // Languages: "You can speak, read, and write Abyssal and Infernal", "You know Dwarvish". A dialect of
    // Primordial becomes that language with every other grant of one (resolveLooseRefs).
    const tongue =
      /\b[Yy]ou (?:also )?(?:know|can (?:also )?speak(?:,? (?:read|and understand)(?:,? and write)?)?) ((?:[A-Z][a-z]+)(?:(?: |, | and |, and )[A-Z][a-z]+)*)/.exec(
        s,
      );
    if (tongue)
      for (const said of tongue[1].split(/, and |, | and /)) {
        if (known.languages.includes(said) || /^(?:Auran|Aquan|Ignan|Terran)$/.test(said)) grant("Language", ids.language(said));
      }
    // "While cursed, you have vulnerability to ...": attuning to the armor is what curses (Armor of Vulnerability).
    if (/^while cursed\b/i.test(whole) && /\bvulnerability to\b/i.test(whole))
      for (const d of names(data.vulnerable))
        if (new RegExp(`\\b${d}\\b`, "i").test(whole)) grant("Condition", `ID_INTERNAL_CONDITION_DAMAGE_VULNERABILITY_${d.toUpperCase()}`);
    // Defenses the data lists too: the sentence says they last.
    for (const m of s.matchAll(
      new RegExp(`\\b(resistance|resistant|immunity|immune) (?:to|against) ((?:(?!\\b(?:resistance|immunity|immune)\\b)[^.])*)`, "gi"),
    )) {
      const immune = /^immun/i.test(m[1]);
      const what = m[2].toLowerCase();
      // Where the data lists none for the item, the types the sentence names; not a resistance to some attacks only.
      const listed =
        data.resist || data.immune
          ? names(immune ? data.immune : data.resist)
          : /\byou (?:also )?(?:have|gain)\b/i.test(s) && !/\b(?:non-?magical|attacks?|dealt|from|by)\b/.test(what)
            ? DAMAGE.split("|")
            : [];
      for (const d of listed)
        if (new RegExp(`\\b${d}\\b`).test(what) && new RegExp(`^(?:${DAMAGE})$`).test(d))
          grant("Condition", `ID_INTERNAL_CONDITION_DAMAGE_${immune ? "IMMUNITY" : "RESISTANCE"}_${d.toUpperCase()}`);
      if (immune)
        for (const c of names(data.conditionImmune))
          if (new RegExp(`\\b${c}\\b`).test(what)) grant("Condition", `ID_INTERNAL_CONDITION_CONDITION_IMMUNITY_${c.toUpperCase()}`);
    }
  }
  return { rules, trained: trained && /^(?:Armor|Weapon)$/.test(el.type), alsoBy };
}

/** Whether an item's data raises an ability its text does not: Foundry's Ioun Stone of Fortitude raises Strength too. */
function wrongAbility(r: ARule, text: ItemSentence[]): boolean {
  if (r.kind !== "stat" || !ABILITIES.includes(r.name.toLowerCase())) return false;
  const raises = text.filter((s) => new RegExp(`\\b(?:${ABILITY})\\b(?: score)? increases by \\d`, "i").test(s.whole));
  return raises.length > 0 && !raises.some((s) => new RegExp(`\\b${r.name}\\b`, "i").test(s.whole));
}

/** The bonuses of an item that add to a number: two of the same item, or it from two books, give them once. */
const ADDS = new RegExp(`^(?:${ABILITY}|hp|initiative|[a-z][a-z' -]*:(?:misc|attack|damage))$`);
/** The group a bonus of this item counts in once: its name without its +N and its weapon kind (a Luck Blade is one item). */
function ownGroup(el: AElement): string {
  const plain = el.name.replace(/^[+-]\d+\s*/, "").toLowerCase();
  const kind = el.setters["weapon kind"]?.value.toLowerCase();
  return `item ${(kind && plain.endsWith(kind) && plain.slice(0, -kind.length).trim()) || plain}`;
}

const key = (r: ARule) => (r.kind === "stat" ? `s ${r.name.toLowerCase()} ${r.bonus ?? ""}` : r.kind === "grant" ? `g ${r.id}` : "");

/** Reads every item's text over its data (see above). Returns how many items it changed. */
export function applyItemText(out: AElement[], ids: ItemTextIds, defenses: ReadonlyMap<string, ItemDefenses>): number {
  const known = {
    weapons: new Set(
      out.filter((e) => e.type === "Weapon" && !e.setters.rarity && !e.setters["weapon kind"]).map((e) => e.name.toLowerCase()),
    ),
    languages: out.filter((e) => e.type === "Language").map((e) => e.name),
  };
  const byId = new Map(out.map((e) => [e.id, e]));
  let n = 0;
  for (const el of [...out]) {
    if (el.origin !== "5etools" || !ITEM_TYPES.test(el.type) || !el.description) continue;
    // A deck gives what the drawn card says, a figurine what its creature has: neither is the bearer's.
    const text = itemSentences(el.description).map((s) => (/^deck of\b/i.test(el.name) ? { ...s, standing: false } : s));
    let changed = false;
    const kept: ARule[] = [];
    for (const r of el.rules) {
      // An item's sense is its Vision entry, at the range it is named with: the statistic is the bearer's own range.
      if (r.kind === "stat" && /^\w+:range$/i.test(r.name) && el.rules.some((x) => x.kind === "grant" && x.type === "Vision")) {
        changed = true;
        continue;
      }
      if (othersOwn(r, byId, text)) {
        changed = true;
        continue;
      }
      if (wrongAbility(r, text)) {
        changed = true;
        continue;
      }
      const v = r.kind === "stat" ? judged(r, text) : undefined;
      if (v?.keep === false || v?.equipped || (v?.value && r.kind === "stat" && v.value !== r.value)) changed = true;
      if (v?.keep === false) continue;
      kept.push(v ? ({ ...r, ...(v.value ? { value: v.value } : {}), ...(v.equipped ? { equipped: v.equipped } : {}) } as ARule) : r);
    }
    // "... is destroyed instantly, and a ruidium weapon becomes a +2 weapon": until then it has no bonus.
    if (el.setters.attackBonus && /\bbecomes a \+\d weapon\b/i.test(el.description) && !/\+\d bonus to attack/i.test(el.description)) {
      const { attackBonus: _a, damageBonus: _d, ...rest } = el.setters;
      el.setters = rest;
      changed = true;
    }
    const had = new Set(kept.map(key));
    const { rules, trained, alsoBy } = given(el, text, ids, defenses.get(el.id) ?? {}, known);
    const added = rules.filter((r) => {
      const name = r.kind === "stat" ? r.name.toLowerCase() : "";
      // One armor formula, one speed of a kind: the data's stands where it has one.
      if (/^innate speed:\w+$|^ac:calculation$/.test(name) && kept.some((k) => k.kind === "stat" && k.name.toLowerCase() === name))
        return false;
      if (name === "speed:misc" && kept.some((k) => k.kind === "stat" && /^speed:misc$/i.test(k.name))) return false;
      if (had.has(key(r))) return false;
      had.add(key(r));
      return true;
    });
    if (trained && !el.setters.trained) {
      el.setters = { ...el.setters, trained: { value: "true", attrs: {} } };
      changed = true;
    }
    const by = el.setters.proficiency?.value.split(",") ?? [];
    if (alsoBy.some((id) => !by.includes(id))) {
      el.setters = { ...el.setters, proficiency: { value: [...new Set([...by, ...alsoBy])].join(","), attrs: {} } };
      changed = true;
    }
    if (added.length || changed) {
      el.rules = [...kept, ...added];
      n++;
    }
    // Reading a manual raises the score for good, each time; everything else is the item's while it is in use.
    const read = /\bspend (?:48 hours|the requisite amount of time)\b/i.test(el.description);
    const own = ownGroup(el);
    el.rules = el.rules.map((r) =>
      r.kind === "stat" && (r.bonus ? r.bonus.startsWith("item ") && r.bonus !== own : !read && ADDS.test(r.name.toLowerCase()))
        ? { ...r, bonus: own }
        : r,
    );
  }
  return n;
}
