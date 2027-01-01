/**
 * Mechanics read from a feature's own text, for 5e.tools entries that have no Foundry side data for them (the way
 * Plutonium fills the gap; see docs/PLUTONIUM.md). Uses: "a number of times equal to your Wisdom modifier (minimum
 * of once)", "... equal to twice your proficiency bonus", "you can use this feature twice", with the rest that brings
 * them back ("when you finish a Short or Long Rest"). A feature that names a rest but no count has one use. The result
 * is the feature's usage line, "{{name:uses}}/Long Rest", as the Foundry pass and Aurora's content write it.
 */
import type { AElement, ARule } from "./types";
import { SKILL_ABILITY } from "./character";

const COUNT: Record<string, number> = {
  once: 1,
  twice: 2,
  thrice: 3,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const ABILITY = "strength|dexterity|constitution|intelligence|wisdom|charisma";
/**
 * Audit E2: one count of every rule read from prose. Switched on by the report (`RULES_TIER=text-rules`), each reader
 * notes the elements it fires on: `kept` where its reading went into the element, `had` where the element already
 * held that fact from data (5e.tools' own fields or its Foundry side data), so the text only repeated it.
 */
export const textTally = {
  on: false,
  rows: new Map<string, { kept: number; had: number; samples: string[] }>(),
  /**
   * Where the data and the text both state a fact and state it differently: one line each. The data decides (the
   * readers leave it alone); the list is for a person to judge which of the two is wrong (the gate in
   * src/engine/textRules.test.ts holds its length).
   */
  differs: [] as string[],
};
/** The data and the text say different things about one fact of one element. */
function noteDiffers(reader: string, el: { name: string; type: string; source?: string }, text: string, data: string): void {
  if (textTally.on) textTally.differs.push(`${reader} | ${el.name} (${el.type}, ${el.source ?? "?"}) | text: ${text} | data: ${data}`);
}
/** What a usage line says about getting uses back, reduced to its kind, so two wordings of one rule agree. */
export function restKind(usage: string): string {
  const u = usage.toLowerCase();
  if (/one on a short rest/.test(u)) return "long, one on a short";
  if (/short or long|short rest or long|short\/long/.test(u)) return "short";
  if (/short/.test(u)) return "short";
  if (/long/.test(u)) return "long";
  if (/dawn|day/.test(u)) return "day";
  return u.replace(/^.*\//, "").trim();
}
/** A pass that only reports how many elements it changed. */
export function noteCount(reader: string, n: number): number {
  if (textTally.on && n) {
    const row = textTally.rows.get(reader) ?? { kept: 0, had: 0, samples: [] };
    row.kept += n;
    textTally.rows.set(reader, row);
  }
  return n;
}
/** One element a reader fired on: `kept` where its reading went in, otherwise the data already said it. */
export function note(reader: string, el: { name: string; type: string }, kept: boolean): void {
  if (!textTally.on) return;
  const row = textTally.rows.get(reader) ?? { kept: 0, had: 0, samples: [] };
  if (kept) row.kept++;
  else row.had++;
  if (kept && row.samples.length < 4) row.samples.push(`${el.name} (${el.type})`);
  textTally.rows.set(reader, row);
}

/**
 * The text an element is read by, where that is not all of its description: a trait that lists options to choose from
 * (the Simic Hybrid's Animal Enhancement) is read without the options, each of which is an element of its own. Read
 * whole, the trait gave every option's speed whichever was chosen (audit 2026-12-24).
 */
const OWN_TEXT = new WeakMap<AElement, string>();
export function readWithout(el: AElement, html: string): void {
  OWN_TEXT.set(el, html);
}
export const textOf = (el: AElement): string => OWN_TEXT.get(el) ?? el.description ?? "";

/**
 * An option made from a list in a feature's text (2024 Aspect of the Wilds: Owl, Panther, Salmon). What its text gives
 * belongs to the option taken; the feature's own text holds every option's, and gave the Climb Speed and the Swim Speed
 * at once while the option taken gave nothing (audit 2026-12-25).
 */
const isListedOption = (el: AElement) => el.type === "Training Option" && /_CHOICE_/.test(el.id);
export const readable = (el: AElement) => USES_TYPES.has(el.type) || (isListedOption(el) && !!el.description);
let optionsOf: { of: AElement[]; count: number; by: Map<string, AElement[]> } | undefined;
/** A feature's text without that of the options listed in it. */
function ownTextOf(el: AElement, out: AElement[]): string {
  if (optionsOf?.of !== out || optionsOf.count !== out.length) {
    const by = new Map<string, AElement[]>();
    for (const o of out)
      if (isListedOption(o) && o.description) {
        const parent = o.id.slice(0, o.id.lastIndexOf("_CHOICE_"));
        by.set(parent, [...(by.get(parent) ?? []), o]);
      }
    optionsOf = { of: out, count: out.length, by };
  }
  const text = plain(textOf(el));
  return (optionsOf.by.get(el.id) ?? []).reduce((t, o) => t.replace(plain(textOf(o)).trim(), " "), text);
}

export const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const count = (w?: string) => (w ? (COUNT[w.toLowerCase().replace(/ times$/, "")] ?? (Number(w.replace(/ times$/, "")) || 1)) : 1);

/**
 * A feature whose text puts all it gives under a state the character enters in play: "While in a Wild Shape form, you
 * gain the following benefits" (the 2024 Circle of the Moon's Improved Circle Forms), "While shifted, your walking speed
 * increases" (a Shifter), "While your Elemental Attunement is active" (Way of the Elements). Its numbers are not
 * carried all the time; Foundry's data marks some of them always on (found 2026-11-17: every Moon Druid of level 6
 * added Wisdom to Constitution saves). Wearing or holding something is not such a state: the item rules handle it.
 */
export function stateOnly(html: string): boolean {
  const first =
    plain(html)
      .trim()
      .split(/(?<=[.:])\s/)[0] ?? "";
  return (
    /^while (?:you(?:'re| are) )?(?:in (?:a |your )?wild shape\b|shifted\b|raging\b|your rage is active|transformed\b|in your [a-z' ]+ form\b|your [a-z' ]+ is active\b)/i.test(
      first,
    ) ||
    // "... when you assume a Wild Shape form, granting you the benefits below" (the 2024 Circle Forms).
    /\bwhen you (?:assume|adopt|enter|take on) (?:a |your )?[a-z' ]*\bform\b[^.]*\b(?:benefits|following)\b/i.test(first) ||
    // "... granting you the following benefits while you are using it" (Superior Dread), "Your Wrath of the Sea confers
    // two more benefits while active" (Stormborn): both flew at all times (audit 2026-12-25).
    /\bbenefits (?:while|when) (?:it(?:'s| is) )?(?:active\b|you(?:'re| are) using it\b)/i.test(first)
  );
}

/**
 * "While you are wearing armor, you gain a +1 bonus to AC" (the Defense fighting style, 2014; the 2024 one says "Light,
 * Medium, or Heavy armor"): the bonus holds in armor only. The 2014 one had no rule at all, and Foundry's data gives the
 * 2024 one at all times (found 2026-11-17). An armor class bonus the element already carries gets the condition; none,
 * and one is added. Items are left to the item rules.
 */
export function applyArmorBonus(out: AElement[]): number {
  let n = 0;
  // The wording, and the condition it puts on the bonus. The 2014 Dual Wielder: "+1 bonus to AC while you are wielding a
  // separate melee weapon in each hand" (always on before, 2026-11-17).
  const FORMS: [RegExp, string][] = [
    [/while you(?:'re| are) wearing (?:light, medium, or heavy )?armor,? you gain a \+(\d+) bonus to (?:ac|armor class)\b/i, "[armor:any]"],
    [
      /a \+(\d+) bonus to (?:ac|armor class) while you(?:'re| are) wielding a separate melee weapon in each (?:of your )?hands?/i,
      "[primary:any],[secondary:any]",
    ],
    // "While wearing heavy armor, you gain a +1 bonus to AC" (the Forge Domain's Soul of the Forge, XGE p.19: no rule
    // at all before 2026-12-24).
    [/while (?:you(?:'re| are) )?wearing heavy armor,? you gain a \+(\d+) bonus to (?:ac|armor class)\b/i, "[armor:heavy]"],
    // The Simic Hybrid's Carapace: "+1 bonus to AC when you're not wearing heavy armor".
    [/a \+(\d+) bonus to (?:ac|armor class) when you(?:'re| are) not wearing heavy armor\b/i, "![armor:heavy]"],
    // Revenant Blade: the weapon is two-handed, so holding it is holding it in both hands.
    [
      /while you(?:'re| are) holding a double-bladed scimitar with two hands,? you gain a \+(\d+) bonus to (?:ac|armor class)\b/i,
      "[primary:double-bladed scimitar]",
    ],
  ];
  // A bonus with no condition, stated as a sentence of its own: "You gain a +1 bonus to your Armor Class." (the 2024
  // Warforged's Integrated Protection, Eberron: Forge of the Artificer; the 2019 one has it from the side data). Not a
  // benefit under a heading ("Armor of the Spirit You gain a +2 bonus...", which holds while something is summoned).
  const PLAIN = /^(?:[^.:]*: )?you gain a \+(\d+) bonus to (?:your )?(?:ac|armor class)\.$/i;
  for (const el of out) {
    if (el.origin !== "5etools" || /Item|Armor|Weapon/.test(el.type)) continue;
    const text = plain(ownTextOf(el, out));
    // A species' own entry holds the text of all its traits and their options; each trait's element carries its bonus.
    if (/Race/.test(el.type)) continue;
    const form = FORMS.find(([re]) => re.test(text));
    if (!form) {
      if (!readable(el) || stateOnly(textOf(el))) continue;
      const m = lastingSentences(text)
        .map((x) => PLAIN.exec(x.trim()))
        .find(Boolean);
      if (!m || el.rules.some((r) => r.kind === "stat" && /^ac(?::|$)/i.test(r.name))) continue;
      el.rules = [...el.rules, stat("ac:misc", m[1])];
      n++;
      continue;
    }
    const m = form[0].exec(text)!;
    const when = form[1];
    const mine = el.rules.filter((r) => r.kind === "stat" && r.name.toLowerCase() === "ac:misc" && String(r.value) === m[1]);
    if (mine.length) {
      el.rules = el.rules.map((r) =>
        mine.includes(r) && !(r as { equipped?: string }).equipped ? ({ ...r, equipped: when } as ARule) : r,
      );
    } else el.rules = [...el.rules, stat("ac:misc", m[1], { equipped: when })];
    n++;
  }
  return n;
}

/**
 * What an item's own sentence says of its bonus, where the data gives only the number (audit 2026-12-24):
 * - "you gain a +2 bonus to AC if you are wearing no armor and using no shield" (Bracers of Defense, DMG 2014 p.156 and
 *   DMG 2024; the Badge of the Watch: "if you aren't using a shield"): the bonus gets that condition. It held in plate
 *   and behind a shield before.
 * - "a +2 bonus to AC against ranged attacks" (the Arrow-Catching Shield), "against the triggering attack" (a
 *   reaction): no standing armor class, so the number is taken off the sheet's AC and stays in the item's text.
 * - "you have proficiency with the longbow and shortbow, and you gain a +2 bonus to damage rolls ... made with such
 *   weapons" (Bracers of Archery): the bonus is those weapons', not every ranged weapon's (a light crossbow had it).
 */
export function applyItemConditions(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !/^(?:Magic Item|Item|Armor|Weapon)$/.test(el.type)) continue;
    const isAc = (r: ARule) => r.kind === "stat" && r.name.toLowerCase() === "ac:misc" && !(r as { equipped?: string }).equipped;
    const isDamage = (r: ARule) => r.kind === "stat" && /^(?:ranged|melee):damage$/i.test(r.name) && el.type !== "Weapon";
    if (!el.rules.some((r) => isAc(r) || isDamage(r))) continue;
    const text = plain(textOf(el));
    let changed = false;
    const rules: ARule[] = [];
    for (const r of el.rules) {
      if (isAc(r)) {
        const value = String((r as { value: string }).value);
        const own = text
          .split(/(?<=[.!?])\s+/)
          .find((x) => new RegExp(`\\+${value} bonus to (?:your )?(?:ac|armor class)\\b`, "i").test(x));
        if (own && /bonus to (?:your )?(?:ac|armor class) against\b/i.test(own)) {
          changed = true;
          continue;
        }
        const when = !own
          ? undefined
          : /wearing no armor and using no shield|(?:do not|don't) wear armor or use a shield/i.test(own)
            ? "[armor:none],[shield:none]"
            : /(?:aren't|are not) using a shield|using no shield/i.test(own)
              ? "[shield:none]"
              : /(?:aren't|are not) wearing armor|wearing no armor/i.test(own)
                ? "[armor:none]"
                : undefined;
        if (when) {
          rules.push({ ...r, equipped: when } as ARule);
          changed = true;
          continue;
        }
      }
      if (isDamage(r)) {
        const value = String((r as { value: string }).value);
        const m = new RegExp(
          `proficiency with the ([a-z ]+?) and (?:the )?([a-z ]+?),? and you gain a \\+${value} bonus to damage rolls (?:on ranged attacks )?made with such weapons`,
          "i",
        ).exec(text);
        if (m) {
          for (const w of [m[1], m[2]]) rules.push({ ...r, name: `${w.trim().toLowerCase()}:damage` } as ARule);
          changed = true;
          continue;
        }
      }
      rules.push(r);
    }
    if (changed) {
      el.rules = rules;
      n++;
    }
  }
  return n;
}

/**
 * A bonus to a companion's armor class stated only in text: "Your steel defender gains a +2 bonus to Armor Class" (the
 * 2014 Battle Smith's Improved Defender, Tasha's). Aurora's copy has it as "companion:ac"; 5e.tools' had nothing, so a
 * 15th-level Battle Smith's defender showed AC 15 instead of 17 (found 2026-11-17 by the random companion check).
 */
export function applyCompanionBonus(out: AElement[]): number {
  let n = 0;
  const re =
    /\byour (?:steel defender|[a-z' ]*?(?:companion|defender|drake|spirit|homunculus|servant|echo)) gains a \+(\d+) bonus to (?:its )?(?:ac|armor class)\b/i;
  for (const el of out) {
    if (el.origin !== "5etools" || /Item|Armor|Weapon|Companion|Spell/.test(el.type)) continue;
    const m = re.exec(plain(textOf(el)));
    if (!m || el.rules.some((r) => r.kind === "stat" && r.name.toLowerCase() === "companion:ac")) continue;
    el.rules = [...el.rules, stat("companion:ac", m[1])];
    n++;
  }
  return n;
}

/** How many uses the text gives, as a stat formula; undefined when it names none. */
export function usesFromText(text: string): string | undefined {
  // "a number of times equal to 1 + your Charisma modifier" (the 2014 Divine Sense): the number goes with the modifier.
  let m = new RegExp(`a (?:total )?number of times equal to (\\d+) (?:\\+|plus) your (${ABILITY}) modifier`, "i").exec(text);
  if (m) return `max(0, ${m[1]} + {${m[2].toLowerCase()}:modifier})`;
  m = new RegExp(
    `a (?:total )?number of times equal to (?:(twice|three times) )?your (${ABILITY}) modifier(?: \\(minimum of (once|one|twice|two|\\d+)\\))?`,
    "i",
  ).exec(text);
  if (m) {
    const mod = `{${m[2].toLowerCase()}:modifier}${m[1] ? ` * ${count(m[1])}` : ""}`;
    return `max(${m[3] ? count(m[3]) : 1}, ${mod})`;
  }
  // The ability a feat raised, known only once it is chosen: the engine gives it (`<feat>:raised:modifier`).
  if (/a number of times equal to the ability modifier of the score increased by this feat/i.test(text)) return "max(1, {raised:modifier})";
  m = /a (?:total )?number of times equal to (?:(twice|three times) )?your proficiency bonus/i.exec(text);
  if (m) return `{proficiency}${m[1] ? ` * ${count(m[1])}` : ""}`;
  // A pool of dice sized the same way: "You have a number of these dice equal to twice your proficiency bonus" (the
  // Psi Warrior's and Soulknife's Psionic Energy dice, Tasha's).
  m = /a number of (?:these |[\w'’-]+ ){1,3}dice equal to (?:(twice|three times) )?your proficiency bonus/i.exec(text);
  if (m) return `{proficiency}${m[1] ? ` * ${count(m[1])}` : ""}`;
  m =
    /[Yy]ou can use (?:this feature|this ability|this trait|(?:[A-Z][\w'’-]* ?)+) (once|twice|thrice|(?:two|three|four|five|\d+) times)\b/.exec(
      text,
    );
  if (m) return String(count(m[1]));
  // A number of dice of the feature's own: "You have four superiority dice, which are d8s."
  m = /\byou have (two|three|four|five|six|\d+) (?:[\w'’-]+ ){1,2}dice\b/i.exec(text);
  if (m) return String(count(m[1]));
  // Rolls made ahead and spent one by one: "When you finish a long rest, roll two d20s and record the numbers rolled"
  // (Portent: one use showed for two foretelling rolls).
  m = /\broll (two|three|four|\d+) d20s and record\b/i.exec(text);
  if (m) return String(count(m[1]));
  // A pool of dice the text counts: "You have a pool of four d12s ... Your pool regains all expended dice" (the 2024
  // Warrior of the Gods), "a pool of fey energy represented by a number of d6s equal to your druid level" (Balm of the
  // Summer Court). Not beside a benefit used once: that is another limit (Boon of Recovery's Last Stand).
  if (/\bregains? all (?:the )?(?:spent |expended )dice\b/i.test(text) && !ONCE_THEN_REST.test(text)) {
    m = /\bpool of (two|three|four|five|six|seven|eight|nine|ten|\d+) d\d+s\b/i.exec(text);
    if (m) return String(count(m[1]));
    m = /\bnumber of d\d+s equal to your (\w+) level\b/i.exec(text);
    if (m) return `{level:${m[1].toLowerCase()}}`;
  }
  // A pool of dice sized by a class level: "The number of dice in the pool equals 1 + your warlock level" (Healing
  // Light, Xanathar's; "1 plus your Warlock level" in 2024).
  m = /\bnumber of (?:dice|points) in the pool equals (\d+) (?:\+|plus) your (\w+) level\b/i.exec(text);
  if (m) return `${m[1]} + {level:${m[2].toLowerCase()}}`;
  // A pool sized by a class level: "With that pool, you can restore a total number of hit points equal to your paladin
  // level × 5" (2014), "... equal to five times your Paladin level" (2024). Only where the sentence speaks of the
  // feature's pool: the same words also size what a feature makes or heals once (an Eldritch Cannon's hit points,
  // "five times your artificer level", were its uses: 100 a long rest at level 20; Wholeness of Body's healing, the
  // gp value of a Performance of Creation, the 2024 Undying Sentinel's hit points).
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (!/\bpool\b/i.test(sentence)) continue;
    m = /equal to (?:your )?(\w+) level (?:×|x|\*|times) (\d+|five|ten)\b/i.exec(sentence);
    if (m) return `{level:${m[1].toLowerCase()}} * ${count(m[2])}`;
    m = /\b(\d+|two|three|four|five|ten) times your (\w+) level\b/i.exec(sentence);
    if (m) return `{level:${m[2].toLowerCase()}} * ${count(m[1])}`;
  }
  // Points of the feature's own: "You gain 2 sorcery points to spend on Metamagic (these points ... can be used only on
  // Metamagic). You regain all spent sorcery points when you finish a long rest" (Metamagic Adept: one use before).
  m = /\byou gain (\d+|two|three|four) [\w'’-]+ points to spend\b/i.exec(text);
  if (m) return String(count(m[1]));
  // What it makes, spent one by one: "you can cook a number of treats equal to your Proficiency Bonus" (Chef).
  if (/\byou can cook a number of treats equal to your proficiency bonus\b/i.test(text)) return "{proficiency}";
  // A thing the feature makes that holds charges: "The weapon has 4 charges" (the Radiant Weapon infusion).
  m = /\b(?:the|this) [\w'’-]+(?: [\w'’-]+)? has (\d+|two|three|four|five|six|seven|ten) charges\b/i.exec(text);
  if (m) return String(count(m[1]));
  return undefined;
}

const AT_LEVEL = "(?:(\\d+)(?:st|nd|rd|th) level|level (\\d+))";
const BETWEEN_RESTS = "(?:between|before) (?:a |an )?(?:(?:short|long) )?rests?";
const TIMES = "once|twice|thrice|(?:two|three|four|five|\\d+) times";

/**
 * Uses that grow with the class level, stated in the feature's own text: the count it starts with and the levels that
 * raise it. "You can use this feature twice between long rests starting at 13th level and three times between long
 * rests starting at 17th level" (Indomitable, both Player's Handbooks: read as a flat two before, and never three),
 * "Starting at 17th level, you can use it twice before a rest" (Action Surge), "2nd level, once; 6th level, twice; and
 * 18th level, thrice" (Harness Divine Power, Tasha's). Undefined when the text states no such steps.
 */
export function stepsOfUsesFromText(text: string): { base: string; steps: [number, number][] } | undefined {
  const list = [...text.matchAll(new RegExp(`\\b(\\d+)(?:st|nd|rd|th) level, (${TIMES})(?=[;,.]|$)`, "gi"))];
  if (list.length > 1 && /\bnumber of times you can use\b/i.test(text)) {
    const all = list.map((x) => [Number(x[1]), count(x[2])] as [number, number]).sort((a, b) => a[0] - b[0]);
    return { base: String(all[0][1]), steps: all.slice(1) };
  }
  // "You have one use of this feature ... You gain one additional use of this feature at 13th, 15th, and 17th level"
  // (the Mystic's Psionic Mastery).
  const more = /\byou gain one additional use of this feature at ([\w, ]+?) levels?\b/i.exec(text);
  const at = more ? [...more[1].matchAll(/\d+/g)].map((x) => Number(x[0])) : [];
  if (at.length) return { base: "1", steps: at.map((lv, i) => [lv, i + 2]) };
  const steps: [number, number][] = [];
  for (const x of text.matchAll(new RegExp(`\\b(${TIMES}) ${BETWEEN_RESTS},? starting at ${AT_LEVEL}`, "gi")))
    steps.push([Number(x[2] ?? x[3]), count(x[1])]);
  for (const x of text.matchAll(
    new RegExp(`\\bstarting at ${AT_LEVEL}, (?:you|it|the \\w+) can use (?:it|this feature) (${TIMES}) ${BETWEEN_RESTS}`, "gi"),
  ))
    steps.push([Number(x[1] ?? x[2]), count(x[3])]);
  if (!steps.length) return undefined;
  return { base: "1", steps: steps.sort((a, b) => a[0] - b[0]) };
}

/**
 * A feature's own table of how many it has by level ("Soulknife Energy Dice": Rogue Level, Die Size, Number), as
 * [level, number] where the number changes; undefined when the text holds no such table.
 */
export function tableUsesFromHtml(html: string): [number, number][] | undefined {
  for (const t of html.matchAll(/<table>[\s\S]*?<\/table>/g)) {
    const cells = (row: string, tag: string) =>
      [...row.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))].map((c) => c[1].replace(/<[^>]+>/g, "").trim());
    const head = cells(/<thead>([\s\S]*?)<\/thead>/.exec(t[0])?.[1] ?? "", "th");
    const num = head.findIndex((h) => /^number$/i.test(h));
    if (num < 1 || !/ level$/i.test(head[0])) continue;
    const out: [number, number][] = [];
    for (const row of t[0].matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const c = cells(row[1], "td");
      const lv = Number(c[0]);
      const n = Number(c[num]);
      if (!Number.isInteger(lv) || !Number.isInteger(n) || !c.length) continue;
      if (!out.length || out[out.length - 1][1] !== n) out.push([lv, n]);
    }
    if (out.length) return out;
  }
  return undefined;
}

/**
 * A pool the text sizes elsewhere (spell slots from the class table, points from a table column), not a feature used
 * once: "regain all expended spell slots", "regain all expended sorcery points", "a pool of healing power".
 */
const POOL = /regain(?:s)? all (?:of (?:your|the) )?(?:your )?expended (?!uses?\b)[\w'’ ]*?(?:slots?|points?|dice|die)\b|\bpool of\b/i;

/**
 * A feature used once that refills such a pool is still used once: "Once you regain spell slots with this feature,
 * you must finish a long rest before you can do so again" (the 2014 Eldritch Master), "Once you use this feature, you
 * can't use it again until you finish a Long Rest" (Uncanny Metabolism, which regains all Focus Points). Both lost
 * their one use to the pool's wording.
 */
const ONCE_THEN_REST =
  /\bonce you\b[^.]*\b(?:can't|cannot|must finish)\b[^.]*\b(?:long|short) rest\b|\byou can't (?:do so|use (?:it|this feature|this benefit)) again until you finish\b/i;

/**
 * Takes back the single use `applyTextUses` gives by default where the text describes a pool and nothing sized it
 * (the class table's column, a count in the text): Spellcasting was "1 use a long rest" on the sheet, because its text
 * says spell slots return on a long rest. Run after the class tables are read. Returns how many it took back.
 */
export function dropPoolDefaults(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools") continue;
    const name = `${el.name.toLowerCase()}:uses`;
    const mine = el.rules.filter((r) => r.kind === "stat" && r.name.toLowerCase() === name);
    if (
      mine.length !== 1 ||
      (mine[0] as { bonus?: string; value: string }).bonus !== "text uses" ||
      (mine[0] as { value: string }).value !== "1"
    )
      continue;
    const text = plain(textOf(el));
    if (!POOL.test(text) || usesFromText(text) || ONCE_THEN_REST.test(text)) continue;
    el.rules = el.rules.filter((r) => r !== mine[0]);
    if (el.sheet?.usage?.startsWith(`{{${name}}}`)) {
      const { usage: _gone, ...rest } = el.sheet;
      void _gone;
      el.sheet = rest as typeof el.sheet;
    }
    n++;
  }
  return n;
}

/** The rest that brings uses back, as the sheet words it; undefined when the text names none. */
export function recoveryFromText(text: string): string | undefined {
  if (
    /regain (?:one|two|three|\w+)(?: of (?:its|your|the))? expended uses? when you finish a short rest,? and (?:you )?regain all (?:of (?:its|your|the) )?expended uses when you finish a long rest/i.test(
      text,
    )
  )
    return "Long Rest (one on a Short Rest)";
  // A pool of dice or points: one back on a short rest and all on a long one (the 2024 Psionic Energy Dice), or all on
  // a long rest whatever else returns one in between (Tasha's: a bonus action, once between rests).
  if (
    /regain one of (?:its|your|the) expended [\w'’ ]+? when you finish a short rest,? and (?:you )?regain all (?:of them|of (?:its|your|the) expended [\w'’ ]+?) when you finish a long rest/i.test(
      text,
    )
  )
    return "Long Rest (one on a Short Rest)";
  if (/regains? all (?:of )?(?:your )?expended [\w'’ ]*?dic?e when you finish a long rest/i.test(text)) return "Long Rest";
  // "You have a pool of healing power that replenishes when you take a long rest" (the 2014 Lay on Hands, which had no
  // counter at all; the 2024 one says "when you finish a Long Rest").
  if (/\bpool\b[^.]*\breplenishes when you (?:take|finish|complete) a long rest/i.test(text)) return "Long Rest";
  if (/when(?:ever)? you finish a short rest, .* can't do so again until you finish a long rest/i.test(text)) return "Long Rest";
  // "Once per day when you finish a short rest, you can..." (Arcane Recovery): the short rest is when it is used.
  if (/\bonce per day\b/i.test(text)) return "Long Rest";
  // "You can't use it again until you finish 1d4 long rests" (Limited Wish, Necrotic Husk, Lethargy Resilience): no one
  // rest brings it back, so the sheet names the number and a night leaves it spent (rest.ts).
  const nights = /\bcan't (?:do so|use (?:it|this \w+)) again until you finish (\d+d\d+) long rests\b/i.exec(text);
  if (nights) return `${nights[1]} Long Rests`;
  // "You have one use of this feature, and you regain any expended use of it with a long rest" (Psionic Mastery).
  if (/\bregain (?:any|all|the) expended uses?(?: of it)? with a long rest\b/i.test(text)) return "Long Rest";
  // "Once you perform the ritual, you can't do so again until you start a long rest" (Spirit Session).
  if (/\b(?:can't|cannot)\b[^.]*\bagain until you start a long rest\b/i.test(text)) return "Long Rest";
  // The whole thing once a day, not one property of several: "Once used, the ring can't be used again until the next
  // dawn" (the Spell-Refueling Ring infusion, beside infusions whose charges were counted).
  if (/\bonce used, the [\w'’-]+ can't be used again until the next dawn\b/i.test(text)) return "Dawn";
  // An object filled at a long rest and used up: "The spell stays in the object until it's been used a number of times
  // equal to twice your Intelligence modifier" (Spell-Storing Item), "the spell vanishes from the scroll when you cast
  // it" (Master Scrivener).
  if (
    /when(?:ever)? you finish a long rest, you can\b/i.test(text) &&
    /\buntil it's been used a number of times\b|\bthe spell vanishes from the scroll when you cast it\b/i.test(text)
  )
    return "Long Rest";
  // "Whenever you finish a Short Rest, ..." describes something else happening on a rest, not the uses coming back.
  // So do a rest that is when the thing is done ("When you finish a Long Rest, you can change your choice", "As you
  // finish a Short or Long Rest, you can play a song", "you can choose one damage type when you finish a short or
  // long rest") and a rest the feature shortens ("You can finish a Long Rest in 4 hours": Trance). Nothing is spent.
  // One thing made at a long rest and spent when used is once a long rest ("When you finish a long rest, you can
  // choose one spell ... and imbue that spell into a card. ... The card then immediately loses its magic": Cartomancer).
  if (/when you finish a long rest, you can\b/i.test(text) && /\bthen immediately loses its magic\b/i.test(text)) return "Long Rest";
  const t = NOT_A_RECOVERY.reduce((x, re) => x.replace(re, " "), text.trim());
  // "... until he or she finishes a long rest" (the Dungeon Master's Guide's Oathbreaker, a sidekick's features).
  // "... until you finish a rest" (the 2014 Third Eye) is any rest, so a short one, and so is "a Long Rest or Short
  // Rest" (Boon of Erupting Spellpower). One text lost its article: "until you finish long rest" (Mark of Hospitality).
  if (
    /(?<!whenever you )(?:finish(?:es)?|complete) (?:(?:a )?short (?:or long )?rest|a long (?:rest )?or (?:a )?short rest)(?! the \w+ resets)/i.test(
      t,
    )
  )
    return "Short Rest";
  if (/\buntil you finish a rest\b/i.test(t)) return "Short Rest";
  if (/(?<!whenever you )(?:finish(?:es)?|complete) (?:a )?long rest(?! the \w+ resets)/i.test(t)) return "Long Rest";
  // Charges that come back a die at a time: "regains 1d4 expended charges daily at dawn".
  const dice = /regains? (\d+d\d+(?: ?\+ ?\d+)?) (?:of (?:its|the) )?expended charges (?:daily|each day) at dawn/i.exec(t);
  if (dice) return `Dawn (regains ${dice[1].replace(/\s+/g, "")})`;
  if (/\bat dawn\b|\beach day at dawn\b/i.test(t)) return "Dawn";
  return undefined;
}

const REST = "(?:short or long|short|long) rest";
/** "You must finish a long rest before you can use this invocation on the same creature again." */
const PER_CREATURE = new RegExp(`[^.]*\\bfinish a ${REST} before you can use [^.]*\\bon the same creature again\\.`, "gi");
/** A heading run into its sentence, as 5e.tools' entries read once flattened: "Bolstering Performance When you finish ...". */
const HEADING = "(?:[A-Z][\\w'’-]*(?: (?:of|the|and|from|to|in|a|an|[A-Z][\\w'’-]*))* )?";
/** No limit is stated where the sentence itself says the feature cannot or must not be used again. */
const NO_LIMIT = "(?![^.]*\\b(?:can't|cannot|must)\\b)";
const NOT_A_RECOVERY = [
  // A rest that is when the thing is done or chosen, with or without a heading before it (the 2024 feats' benefits).
  new RegExp(
    `(?:^|(?<=[.:!] ))${HEADING}(?:In addition, )?(?:When|Whenever|As|After) you finish a ${REST}(?: or use [\\w'’ ]+)?, (?:you can|you gain|choose) ${NO_LIMIT}[^.]*\\.`,
    "gi",
  ),
  new RegExp(`[^.]*\\byou can finish a ${REST} in\\b[^.]*\\.`, "gi"),
  new RegExp(`[^.]*\\byou can (?:choose|change|replace)\\b[^.]*\\bwhen you finish a ${REST}\\.`, "gi"),
  PER_CREATURE,
  // A limit on one target, not on the feature: "If the creature succeeds on the saving throw, you can't use this
  // feature on it again until you finish a long rest" (Read Thoughts, Hypnotic Gaze, Instinctive Charm), "neither
  // benefit works against that creature until you finish a long rest" (Emissary of Redemption).
  new RegExp(
    `[^.]*\\b(?:on|against) (?:it|them|that creature|that target|the attacker|the same creature|that portal)(?: again)? until you finish a ${REST}[^.]*\\.`,
    "gi",
  ),
  // A limit on each creature it is used on: "The creature can't regain hit points from this feat again until it
  // finishes a short or long rest" (the 2014 Healer).
  new RegExp(`[^.]*\\b(?:the|that|a) (?:creature|target)\\b[^.]*\\buntil (?:it|the creature|the target) finishes a ${REST}[^.]*\\.`, "gi"),
  // How long what the feature made lasts: "This benefit lasts until you finish a short or long rest" (Slayer's Prey),
  // "You retain the tale in mind until you bestow the tale's effect or you finish a short or long rest" (Tales from
  // Beyond), "The ward lasts until you finish a long rest or until you use this feature again" (Bastion of Law), "the
  // familiar is Fey and disappears when you finish a Long Rest" (Wild Companion).
  new RegExp(
    `(?:^|(?<=[.:!] ))${NO_LIMIT}[^.]*\\b(?:lasts?|remains?|retains?|persists?|disappears?|vanish(?:es)?|is imbued with magic|falls apart)\\b[^.]*\\b(?:until|when|or) (?:(?:you|he or she|it|the \\w+) )?(?:start|finish|use)[^.]*\\.`,
    "gi",
  ),
  // A number that starts over on a rest: "When you finish a short or long rest, the DC resets to 10" (Relentless Rage).
  new RegExp(`[^.]*\\bfinish a ${REST},? [^.]*\\bresets\\b[^.]*\\.`, "gi"),
  // Something gained on a rest and on other occasions: "You gain Temporary Hit Points whenever you use your Magical
  // Cunning feature or finish a Short or Long Rest" (Celestial Resilience).
  new RegExp(`(?:^|(?<=[.:!] ))${NO_LIMIT}[^.]*\\bwhenever you\\b[^.]*\\bor finish a ${REST}[^.]*\\.`, "gi"),
  // One use of another feature coming back: "When you finish a Short Rest, you regain one expended use of your Flash
  // of Genius feature" (Advanced Artifice), "You regain one expended use of Bloodthirst when you finish a Short Rest".
  new RegExp(
    `[^.]*\\bregain one expended use of (?:your )?[A-Z][\\w'’]*(?: (?:of|the|[A-Z][\\w'’]*))*(?: feature)?(?: when you finish a (?:[Ss]hort or [Ll]ong|[Ss]hort|[Ll]ong) [Rr]est)?\\.`,
    "g",
  ),
  // A cost that rises until a rest, where nothing says the feature is spent: "If you use this feature again before you
  // finish a long rest, you take 2d12 necrotic damage for each level of the spell" (Overchannel, both editions).
  new RegExp(`[^.]*\\buse this feature again before (?:you finish|finishing) a ${REST},[^.]*\\.`, "gi"),
];

/**
 * A feature used at will whose only limit counts per creature (Chains of Carceri): the spells it grants carry no
 * count, whatever the side data says ("daily"). Returns how many it mended.
 */
export function dropPerCreatureCounts(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !el.rules.some((r) => r.kind === "grant" && r.type === "Spell" && r.uses)) continue;
    const text = plain(textOf(el));
    if (!/\bat will\b/i.test(text) || !new RegExp(PER_CREATURE.source, "i").test(text)) continue;
    el.rules = el.rules.map((r) => {
      if (r.kind !== "grant" || r.type !== "Spell" || !r.uses) return r;
      const { uses: _gone, ...rest } = r;
      void _gone;
      return rest as typeof r;
    });
    n++;
  }
  return n;
}

/**
 * A feature that changes when another's uses come back: "You now regain all your expended uses of Bardic Inspiration
 * when you finish a Short or Long Rest" (Font of Inspiration), "You regain all expended uses of your Warding Flare
 * when you finish a Short or Long Rest". The feature named, the rest, and the sentence that says so; undefined when
 * the text speaks of the feature's own uses ("of it") or of no short rest (Persistent Rage: on rolling Initiative).
 */
export function recoveryOfAnother(text: string, own: string): { feature: string; rest: string; sentence: string } | undefined {
  for (const sentence of text.split(/(?<=\.)\s+/)) {
    const m = /regain all (?:of )?(?:your )?expended uses of (?:your )?([A-Z][\w'’]*(?: (?:of|the|[A-Z][\w'’]*))*)/.exec(sentence);
    if (!m || m[1].toLowerCase() === own.toLowerCase()) continue;
    if (!/finish a short (?:or long )?rest/i.test(sentence)) continue;
    return { feature: m[1], rest: "Short Rest", sentence };
  }
  return undefined;
}

/**
 * Carries such a change to the feature it names: from the level the later feature comes at, the earlier one's uses
 * return on the rest it states. A change under a condition ("if you have Attunement to at least one magic item")
 * stays in the text only. Run after `applyTextUses`. Returns how many it carried.
 */
export function applyRecoveryChanges(out: AElement[]): number {
  let n = 0;
  const shared = (a: string, b: string) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i;
  };
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const other = recoveryOfAnother(plain(textOf(el)), el.name);
    if (!other || /\bif you\b/i.test(other.sentence)) continue;
    const giver = out.flatMap((o) => o.rules).find((r) => r.kind === "grant" && r.id === el.id && r.level !== undefined) as
      { level?: number } | undefined;
    const level = giver?.level ?? Number(/_(\d+)$/.exec(el.id)?.[1]);
    if (!level) continue;
    const target = out
      .filter(
        (o) =>
          o !== el &&
          o.origin === "5etools" &&
          o.source === el.source &&
          o.name.toLowerCase() === other.feature.toLowerCase() &&
          /\/Long Rest$/.test(o.sheet?.usage ?? ""),
      )
      .sort((x, y) => shared(y.id, el.id) - shared(x.id, el.id))[0];
    if (!target?.sheet || target.sheet.descriptions.some((d) => d.level !== undefined)) continue;
    const usage = target.sheet.usage!.replace(/\/Long Rest$/, `/${other.rest}`);
    const text = target.sheet.descriptions[0]?.text ?? target.description ?? "";
    target.sheet = { ...target.sheet, descriptions: [...target.sheet.descriptions, { level, text, usage }] };
    n++;
  }
  return n;
}

const RESERVED = new RegExp(`^(spellcasting|${ABILITY}|proficiency|level|ac|hp|speed|initiative)$`, "i");
const USES_TYPES = new Set([
  "Class Feature",
  "Archetype Feature",
  "Racial Trait",
  "Feat",
  "Feat Feature",
  "Background Feature",
  "Optional Feature",
  "Class Feature Option",
]);

/** True when the element's spells, or those of the spell sets it offers, carry their own casts without a slot. */
export function spellsCarryUses(el: AElement, out: AElement[]): boolean {
  const own = (e: AElement) => e.rules.some((r) => (r.kind === "grant" || r.kind === "select") && r.type === "Spell" && !!r.uses);
  if (own(el)) return true;
  const sets = el.rules.flatMap((r) => (r.kind === "select" && r.type === "Spell Set" ? [r.supports] : []));
  return sets.length > 0 && out.some((o) => o.type === "Spell Set" && o.supports.some((t) => sets.includes(t)) && own(o));
}

/**
 * The rest that brings a counted cast back, where the text names a short one and the data says "daily": "you regain the
 * ability to cast it in that way when you finish a Short or Long Rest" (Boon of Siberys, Fey Teleportation), and for one
 * spell of two in the Legacy of Minauros (Tenser's floating disk; arcane lock is once a long rest). A spell's sentences
 * run from the one that names it to the next that names another; the words of all the text speak for a spell it does
 * not name, or a chosen one, when they name no other rest. A text that limits nothing gives no count: the 2014 Ritual
 * Caster's book is cast as rituals, Quicksmithing's effects as often as wanted. Returns how many it changed.
 */
export function castRestsFromText(out: AElement[]): number {
  let n = 0;
  const LONG = /^(.*)\/Long Rest$/;
  const nameOf = (r: ARule) =>
    String((r as { id?: string }).id).startsWith("SPELLREF:")
      ? String((r as { id: string }).id)
          .slice(9)
          .split("|")[0]
      : undefined;
  const usesOf = (r: ARule) => ((r.kind === "grant" || r.kind === "select") && r.type === "Spell" ? r.uses : undefined);
  for (const el of out) {
    if (el.origin !== "5etools" || !["Feat", "Race", "Sub Race", "Spell Set"].includes(el.type)) continue;
    if (!el.rules.some((r) => LONG.test(usesOf(r) ?? ""))) continue;
    const speaker =
      el.type === "Spell Set"
        ? out.find(
            (o) =>
              o.type === "Feat" && o.rules.some((r) => r.kind === "select" && r.type === "Spell Set" && el.supports.includes(r.supports)),
          )
        : el;
    if (!speaker) continue;
    const text = plain(textOf(speaker)).replace(/[’]/g, "'");
    const unlimited = /\brests?\b|\bdawn\b|\bper day\b/i.test(text)
      ? undefined
      : /\bspells that you can cast as rituals\b/i.test(text)
        ? { uses: undefined }
        : /\ba 1st-level spell that has the ritual tag\b/i.test(text)
          ? { uses: "At will" }
          : undefined;
    if (!unlimited && !/\bshort or long rest\b/i.test(text)) continue;
    const sentences = text.toLowerCase().split(/(?<=[.!])\s+/);
    const names = el.rules.flatMap((r) => (r.kind === "grant" && r.type === "Spell" ? (nameOf(r) ?? []) : []));
    // The sentences that speak of a cast coming back.
    const casts = (of: string[]) => of.filter((x) => /\brest\b/.test(x) && /\bcast\b|\bdo so\b/.test(x));
    const short = (of: string[]) => of.length > 0 && of.every((x) => /\bfinish a short or long rest\b/.test(x));
    el.rules = el.rules.map((r) => {
      const m = LONG.exec(usesOf(r) ?? "");
      if (!m) return r;
      if (unlimited) {
        n++;
        return { ...r, ...unlimited } as ARule;
      }
      const name = r.kind === "grant" ? nameOf(r) : undefined;
      const from = name ? sentences.findIndex((x) => x.includes(name)) : -1;
      const next = from < 0 ? -1 : sentences.findIndex((x, i) => i > from && names.some((o) => o !== name && x.includes(o)));
      const own = from < 0 ? [] : casts(sentences.slice(from, next < 0 ? undefined : next));
      if (!short(own.length ? own : casts(sentences))) return r;
      n++;
      return { ...r, uses: `${m[1]}/Short Rest` } as ARule;
    });
  }
  return n;
}

/** The text lets a spell be cast without a slot, or once, until a rest. */
export const FREE_CAST =
  /without (?:expending |using )?a spell slot|requiring no spell slot|\bcast\b[^.]*\bonce\b|before you can cast (?:it|them)|\bcast\b[^.]*\b(?:can't cast|can't do so again|must finish|regain the ability)\b/i;
/**
 * Each of several spells has its own cast: "Once you cast either of these spells with this trait, you can't cast that
 * spell with it again until you finish a long rest" (Hex Magic, Firbolg Magic, Innkeeper's Magic, Chemical Mastery).
 */
const EACH_CAST =
  /\bcan't cast that spell\b[^.]*\bagain until\b|\bbefore you can cast (?:each|that|the) spell in (?:this|that) way again\b|\bcast each spell\b[^.]*\bregain the ability to cast it\b|\bcast either spell\b[^.]*\bcan't cast it again\b/i;

/**
 * The casts without a slot that a feature's text limits, as they stand on the spells: the counts of those spells, once
 * the ones the data left without a count have theirs (5e.tools lists the spells of Hex Magic, Magical Detection and
 * Innkeeper's Magic as simply known). A species' spells stand on the species, not on the trait that speaks of them: the
 * trait's are the ones its text names. A cantrip has no count.
 */
function countedCasts(el: AElement, giver: AElement | undefined, text: string, rest: string, cantrip: (name: string) => boolean): string[] {
  const words = text.toLowerCase().replace(/[’]/g, "'");
  const nameOf = (r: ARule) =>
    r.kind === "grant" && String(r.id).startsWith("SPELLREF:") ? String(r.id).slice(9).split("|")[0] : undefined;
  const holders = el.type === "Racial Trait" && giver ? [el, giver] : [el];
  const mine = (holder: AElement, r: ARule) => {
    if ((r.kind !== "grant" && r.kind !== "select") || r.type !== "Spell") return false;
    const name = nameOf(r);
    if (name && cantrip(name)) return false;
    if (r.kind === "select" && /,\s*0\b/.test(String(r.supports))) return false;
    return holder === el || (!!name && new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(words));
  };
  const all = holders.flatMap((h) => h.rules.filter((r) => mine(h, r)));
  const bare = all.filter((r) => !(r as { uses?: string }).uses);
  // Not where the data gives one spell of the several ("cast either spell"): the feature then keeps the count.
  const each = EACH_CAST.test(text) && !(all.length < 2 && /\b(?:either|any|each)\b[^.]*\bspells?\b/i.test(text));
  if (bare.length && FREE_CAST.test(text) && (each || (el.type === "Racial Trait" && all.length === 1)))
    for (const h of holders) h.rules = h.rules.map((r) => (bare.includes(r) ? ({ ...r, uses: `1/${rest}` } as ARule) : r));
  return holders.flatMap((h) => h.rules.filter((r) => mine(h, r))).flatMap((r) => (r as { uses?: string }).uses ?? []);
}

/**
 * What a feature limits besides the casts its spells already count, as text to read a count from; undefined when
 * nothing is left. A feat's other benefits stand under headings of their own (Aberrant Fortitude beside Aberrant
 * Magic); a count unlike any of the spells' is of something else in the same paragraph ("cast it as a bonus action a
 * number of times equal to your proficiency bonus": the MPMM Earth Genasi's Blade Ward).
 */
function besidesCasts(el: AElement, text: string, casts: string[]): string | undefined {
  const parts = textOf(el)
    .split(/(?=<h\d>|<li>|<p><b>)/)
    .map(plain);
  const left = parts.filter((p) => !FREE_CAST.test(p)).join(" ");
  if (parts.length > 1 && recoveryFromText(left)) return left;
  const n = usesFromText(text);
  return n && n !== "1" && !casts.some((c) => c.replace(/[{}\s]/g, "").startsWith(n.replace(/[{}\s]/g, ""))) ? text : undefined;
}

/**
 * A choice among the spells of the class's spellbook, from the feature's text: "Choose a 1st-level wizard spell and a
 * 2nd-level wizard spell that are in your spellbook" (Spell Mastery, PHB p.115), "Choose two level 3 spells in your
 * spellbook as your signature spells" (Signature Spells, PHB 2024 p.167). Neither had a choice: nothing could be cast
 * at will, no signature spell was always prepared, and the rules check asked for nothing (audit 2026-12-24). One
 * choice for each spell level the text names, and what the text gives the chosen spells goes with it: "You always
 * have these spells prepared", "cast each of them once ... without expending a spell slot" (once each, back on the
 * rest the text names), "cast them at their lowest level without expending a spell slot" (at will), "that have a
 * casting time of an action". Run before `applyTextUses`, so the spells' own casts are not counted a second time on
 * the feature. Returns how many features it read.
 */
export function applySpellbookChoices(out: AElement[]): number {
  const reader = "a choice among the spells of the spellbook";
  let n = 0;
  const giverOf = new Map<string, string>();
  for (const o of out) for (const r of o.rules) if (r.kind === "grant" && r.id && !giverOf.has(r.id)) giverOf.set(r.id, o.id);
  let byId: Map<string, AElement> | undefined;
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const text = plain(textOf(el));
    const m = /\bchoose\b([^.]*?\bspells?)(?: that are)? in your spellbook\b([^.]*)\./i.exec(text);
    if (!m) continue;
    const parts = [...m[1].matchAll(/\b(an?|one|two|three|four|\d+) (?:(\d)(?:st|nd|rd|th)-level|level (\d))\b/gi)].map((x) => ({
      number: /^an?$/i.test(x[1]) ? 1 : count(x[1]),
      level: Number(x[2] ?? x[3]),
    }));
    if (!parts.length) continue;
    if (el.rules.some((r) => r.kind === "select" && r.type === "Spell")) {
      note(reader, el, false);
      continue;
    }
    // The spellbook is the one of the class that gives the feature.
    byId ??= new Map(out.map((o) => [o.id, o]));
    let casting: string | undefined;
    for (let id = giverOf.get(el.id), step = 0; id && step < 6 && !casting; id = giverOf.get(id), step++)
      casting = byId.get(id)?.spellcasting?.name;
    if (!casting) continue;
    const prepared = /\byou always have (?:these|those|the chosen|both) spells prepared\b/i.test(text);
    const noSlot = /\bwithout (?:expending|using) a spell slot\b/i.test(text);
    const once = /\bcast (?:each|either) of them once\b|\bcast (?:it|them|each spell|either spell) once\b/i.test(text);
    const uses = !noSlot ? undefined : once ? `1/${recoveryFromText(text) ?? "Long Rest"}` : "At will";
    const action = /\bcasting time of (?:an|one|1) action\b/i.test(m[2]);
    el.rules = [
      ...el.rules,
      ...parts.map(
        (p) =>
          ({
            kind: "select",
            type: "Spell",
            name: `${el.name}: level ${p.level} spell${p.number > 1 ? "s" : ""}`,
            supports: `$(spellcasting:list), ${p.level}${action ? ", action casting time" : ""}`,
            number: p.number,
            spellcasting: casting,
            inSpellbook: true,
            ...(prepared ? { prepared: true } : {}),
            ...(uses ? { uses } : {}),
          }) as ARule,
      ),
    ];
    note(reader, el, true);
    n++;
  }
  return n;
}

/** "Invoke each rune you know from your Rune Carver feature twice, rather than once" (Master of Runes). */
const EACH_TWICE = /\b(?:invoke|use) each (\w+) you know from your [A-Z][\w'’ ]+? feature (twice|three times), rather than once\b/;

/** Gives each 5e.tools feature without a usage line the one its text states. Returns how many it gave. */
export function applyTextUses(out: AElement[]): number {
  let n = 0;
  // A feature the class table lists again at a later level with the same text (the 2024 Indomitable at 9, 13 and 17,
  // Action Surge at 2 and 17; a sidekick's "Indomitable Improvement"): the first one holds the count and its steps.
  // Each copy had a counter of its own, so a Fighter 17 had three Indomitables to spend separately.
  const giverOf = new Map<string, string>();
  for (const o of out) for (const r of o.rules) if (r.kind === "grant" && r.id && !giverOf.has(r.id)) giverOf.set(r.id, o.id);
  const firstWith = new Map<string, AElement>();
  // Without the line that only says when it comes ("18th-level Warrior feature", Tasha's).
  const sameAs = (el: AElement) =>
    `${giverOf.get(el.id)}|${plain(textOf(el))
      .trim()
      .replace(/^\d+(?:st|nd|rd|th)-level [\w' ]+? feature\s+/i, "")}`;
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type) || !giverOf.has(el.id)) continue;
    const first = firstWith.get(sameAs(el));
    if (!first || levelOf(el, out) < levelOf(first, out)) firstWith.set(sameAs(el), el);
  }
  const byId = new Map(out.map((o) => [o.id, o]));
  const hasCount = (o?: AElement) => !!o?.sheet?.usage || !!o?.sheet?.descriptions?.some((d) => d.usage);
  const cantrips = new Set(out.filter((o) => o.type === "Spell" && o.setters.level?.value === "0").map((o) => o.name.toLowerCase()));
  // An option taken from a list in a feature's text is read too (the Simic Hybrid's Acid Spit), after the features: the
  // count is not taken twice where the feature that offers the options states it for all of them (Strike of the
  // Giants), or where the option gives a feature that has it (the Dreadnaught's Giant Stature).
  const counted = (el: AElement) =>
    hasCount(byId.get(el.id.slice(0, el.id.lastIndexOf("_CHOICE_")))) ||
    el.rules.some((r) => r.kind === "grant" && hasCount(byId.get(r.id)));
  for (const el of [...out.filter((o) => !isListedOption(o)), ...out.filter(isListedOption)]) {
    if (el.origin !== "5etools" || !readable(el)) continue;
    if (isListedOption(el) && counted(el)) continue;
    const hasUsage = hasCount(el);
    if (hasUsage && !textTally.on) continue;
    let text = plain(textOf(el));
    // "You can invoke each rune you know from your Rune Carver feature twice, rather than once": the runes' uses
    // (`applyTextUseSteps`), none of its own.
    if (EACH_TWICE.test(text)) continue;
    if (giverOf.has(el.id) && firstWith.get(sameAs(el)) !== el) continue;
    // "You can cast compulsion once using a warlock spell slot" (the 2014 invocations): once a long rest, and it
    // costs a slot. The data files it with the casts that need none; here the feature keeps the count and the spell
    // is cast with slots like any other.
    if (/\bonce using a (?:\w+ )?spell slot/i.test(text))
      el.rules = el.rules.map((r) => {
        if (r.kind !== "grant" || r.type !== "Spell" || !r.uses) return r;
        const { uses: _uses, ...kept } = r;
        return kept;
      });
    // What it says of another feature's uses is that feature's (Font of Inspiration: Bardic Inspiration's rest), not
    // a count of its own.
    const other = recoveryOfAnother(text, el.name);
    let rest = recoveryFromText(other ? text.replace(other.sentence, "") : text);
    if (!rest) continue;
    if (hasUsage) {
      note("limited uses and their rest", el, false);
      const data = el.sheet?.usage || el.sheet?.descriptions?.find((d) => d.usage)?.usage || "";
      if (restKind(data) !== restKind(rest)) noteDiffers("limited uses and their rest", el, rest, data);
      continue;
    }
    // The casts without a slot belong to the spells the feature gives ("you can cast it once without a spell slot":
    // Magic Initiate, Fey Touched, a Tiefling's legacy): the spell's row counts them, so the feature has no counter
    // of its own beside it (two counters for one cast, and casting the spell left the feature's untouched).
    const casts = countedCasts(el, byId.get(giverOf.get(el.id) ?? ""), text, rest, (name) => cantrips.has(name));
    if ((casts.length || spellsCarryUses(el, out)) && FREE_CAST.test(text)) {
      const left = besidesCasts(el, text, casts);
      if (!left) continue;
      text = left;
      rest = recoveryFromText(left) ?? rest;
    }
    // The feature's own table of numbers by level comes first: the text beside it only points at the table.
    const table = tableUsesFromHtml(textOf(el));
    // Then a count that grows by level in the text itself; then a plain count; with neither, one use.
    const grows = table ? undefined : stepsOfUsesFromText(text);
    const max = table
      ? String(table[0][1])
      : (grows?.base ?? usesFromText(text)?.replace("{raised:", `{${el.name.toLowerCase()}:raised:`) ?? "1");
    const shared = `${el.name.toLowerCase()}:uses`;
    if (el.rules.some((r) => r.kind === "stat" && r.name.toLowerCase() === shared)) {
      note("limited uses and their rest", el, false);
      continue;
    }
    note("limited uses and their rest", el, true);
    // A count from the feature's own table goes by that class's level, so it is this feature's alone: under the
    // shared name, another class's feature of the same name took or gave the higher count (a 2024 Soulknife 6 beside
    // a Tasha's Psi Warrior had 8 Psionic Energy dice for 6).
    const name = table ? `${el.id.toLowerCase()}:uses` : shared;
    // More at later levels, stated in the same text: "when you reach Fighter levels 7 (five dice total) and 15 (six
    // dice total)" (Psionic Energy), "Barbarian levels 6 (5 dice), 12 (6 dice), and 17 (7 dice)" (Warrior of the Gods).
    const steps = [...text.matchAll(/\b(\d+) \((\w+) (?:(?:dice|uses) total|dice)\)/gi)].map(
      (x) => ({ kind: "stat", name, value: String(count(x[2])), bonus: "text uses", level: Number(x[1]) }) as ARule,
    );
    for (const [level, n] of [...(table ?? []).slice(1), ...(grows?.steps ?? [])])
      steps.push({ kind: "stat", name, value: String(n), bonus: "text uses", level } as ARule);
    el.rules = [...el.rules, { kind: "stat", name, value: max, bonus: "text uses" } as ARule, ...steps];
    el.sheet = { ...(el.sheet ?? { display: true, descriptions: [] }), usage: `{{${name}}}/${rest}` };
    n++;
  }
  return n;
}

/**
 * One name, two classes: Tasha's gives the Cleric and the Paladin a Harness Divine Power each, counted by "the level
 * you've reached in this class". Under one shared statistic a Cleric 6/Paladin 3 had 3 uses on both, for 2 and 1. Each
 * then counts under a name of its own. Channel Divinity is not one of these: see `ownChannelDivinity`. Run last, once
 * every pass that knows the shared name is done. Returns how many it renamed.
 */
export function separateClassUses(out: AElement[]): number {
  const classOf = (el: AElement) => el.id.split(`_${el.name.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`)[0];
  const groups = new Map<string, AElement[]>();
  for (const el of out) {
    if (el.origin !== "5etools" || el.type !== "Class Feature" || /^channel divinity$/i.test(el.name)) continue;
    if (!el.sheet?.usage?.startsWith(`{{${el.name.toLowerCase()}:uses}}`)) continue;
    const key = `${el.source}|${el.name}`;
    groups.set(key, [...(groups.get(key) ?? []), el]);
  }
  let n = 0;
  for (const list of groups.values()) {
    if (new Set(list.map(classOf)).size < 2) continue;
    for (const el of list) {
      const was = `${el.name.toLowerCase()}:uses`;
      const name = `${el.id.toLowerCase()}:uses`;
      el.rules = el.rules.map((r) => (r.kind === "stat" && r.name.toLowerCase() === was ? { ...r, name } : r));
      el.sheet = { ...el.sheet!, usage: el.sheet!.usage!.replace(`{{${was}}}`, `{{${name}}}`) };
      n++;
    }
  }
  return n;
}

/**
 * True for a Channel Divinity that is its class's own: "You can use this class's Channel Divinity twice" (the 2024 Cleric
 * and Paladin). The 2014 ones are one pool: the second class adds its effects and no more uses (PHB 2014 p.164).
 */
export const ownsChannelDivinity = (el: AElement | undefined): boolean =>
  !!el && /\bthis class['\u2019]s channel divinity\b/i.test(el.description ?? "");

/**
 * Counts each 2024 Channel Divinity under a name of its own. By name they shared a statistic, in 5e.tools' content the
 * two classes of 2024 and in Aurora's the 2024 Cleric and the 2014 classes, so a Cleric 6/Paladin 3 had 3 uses on both
 * lines, for 3 and 2. Returns how many it renamed.
 */
export function ownChannelDivinity(out: Iterable<AElement>): number {
  let n = 0;
  for (const el of out) {
    if (!/\bchannel divinity$/i.test(el.name) || !ownsChannelDivinity(el)) continue;
    const was = /^\{\{(channel divinity:\w+)\}\}/i.exec(el.sheet?.usage ?? "")?.[1];
    if (!was) continue;
    const name = `${el.id.toLowerCase()}:uses`;
    el.rules = el.rules.map((r) => (r.kind === "stat" && r.name.toLowerCase() === was.toLowerCase() ? { ...r, name } : r));
    el.sheet = { ...el.sheet!, usage: el.sheet!.usage!.replace(`{{${was}}}`, `{{${name}}}`) };
    n++;
  }
  return n;
}

/** The level a feature comes at: its giver's grant, or the number its id ends with. */
const GRANT_LEVELS = new WeakMap<AElement[], Map<string, number>>();
function levelOf(el: AElement, out: AElement[]): number {
  let levels = GRANT_LEVELS.get(out);
  if (!levels) {
    levels = new Map();
    for (const o of out)
      for (const r of o.rules) if (r.kind === "grant" && r.id && r.level !== undefined && !levels.has(r.id)) levels.set(r.id, r.level);
    GRANT_LEVELS.set(out, levels);
  }
  return levels.get(el.id) ?? (Number(/_(\d+)$/.exec(el.id)?.[1]) || 0);
}

/** The one of `list` whose id shares the longest start with `el`'s: the same class's or subclass's feature. */
function nearest(list: AElement[], el: AElement): AElement | undefined {
  const shared = (a: string, b: string) => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i;
  };
  return [...list].sort((x, y) => shared(y.id, el.id) - shared(x.id, el.id))[0];
}

/** What the sheet shows in place of a count for a feature with no limit. */
export const UNLIMITED = "Unlimited";

/**
 * From `level` on, the feature has no count: its usage line reads "Unlimited" (Play shows the word and no counter).
 * The 2014 Barbarian's Rages column at level 20, the 2014 Archdruid's Wild Shape. False when it already says so.
 */
export function setUnlimited(target: AElement, level: number): boolean {
  const sheet = target.sheet ?? { display: true, descriptions: [] };
  if (sheet.descriptions.some((d) => d.level === level && d.usage === UNLIMITED)) return false;
  const text = sheet.descriptions.find((d) => d.level === undefined)?.text ?? target.description ?? "";
  // The text below that level stays the feature's own: a sheet with only a levelled text shows none before it.
  const base = sheet.descriptions.some((d) => d.level === undefined) ? [] : [{ text }];
  target.sheet = { ...sheet, descriptions: [...base, ...sheet.descriptions, { level, text, usage: UNLIMITED }] };
  return true;
}

/**
 * Uses a later feature adds to an earlier one's count, read from the later one's text: "Beginning at 6th level, you
 * can use your Channel Divinity twice between rests" (a 2014 Cleric stayed at one use), "You gain another superiority
 * die at 7th level" (a Battle Master stayed at four). Run after `applyTextUses`. Returns how many it read.
 */
export function applyTextUseSteps(out: AElement[]): number {
  let n = 0;
  const counted = new Map<string, AElement[]>();
  for (const el of out)
    for (const r of el.rules)
      if (r.kind === "stat" && /:uses$/.test(r.name))
        (counted.get(r.name.toLowerCase()) ?? counted.set(r.name.toLowerCase(), []).get(r.name.toLowerCase())!).push(el);
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const text = plain(textOf(el));
    // "... twice between rests" (Channel Divinity), "At 13th level, you can use Indomitable twice between long rests",
    // "At 17th level, you can use Action Surge twice before a rest" (the 2014 Fighter's later rows).
    const between = new RegExp(`you can use (?:your )?([A-Z][\\w'’ ]+?) (twice|three times|four times|\\d+ times) ${BETWEEN_RESTS}`).exec(
      text,
    );
    if (between) {
      const stat = `${between[1].toLowerCase()}:uses`;
      // The feature it speaks of is one of the same book (a Cleric's and a Paladin's Channel Divinity share the name).
      if (counted.get(stat)?.some((o) => o.source === el.source) && !el.rules.some((r) => r.kind === "stat" && r.name === stat)) {
        el.rules = [...el.rules, { kind: "stat", name: stat, value: String(count(between[2])), bonus: "text uses" } as ARule];
        n++;
      }
    }
    // Every option of the kind it names is used so many times (Master of Runes: each rune twice).
    const each = EACH_TWICE.exec(text);
    if (each) {
      for (const o of out) {
        const stat = `${o.name.toLowerCase()}:uses`;
        if (o.source !== el.source || o.type !== "Optional Feature" || !o.name.toLowerCase().endsWith(` ${each[1].toLowerCase()}`))
          continue;
        if (!o.rules.some((r) => r.kind === "stat" && r.name === stat)) continue;
        el.rules = [...el.rules, { kind: "stat", name: stat, value: String(count(each[2])), bonus: "text uses" } as ARule];
        n++;
      }
    }
    // "You roll three d20s for your Portent feature, rather than two" (Greater Portent).
    const rolls = /\broll (three|four|five|\d+) d20s for your ([A-Z][\w'’ ]+?) feature,? rather than\b/i.exec(text);
    if (rolls) {
      const stat = `${rolls[2].toLowerCase()}:uses`;
      if (counted.get(stat)?.some((o) => o.source === el.source) && !el.rules.some((r) => r.kind === "stat" && r.name === stat)) {
        el.rules = [...el.rules, { kind: "stat", name: stat, value: String(count(rolls[1])), bonus: "text uses" } as ARule];
        n++;
      }
    }
    // "You can use your Wild Shape an unlimited number of times" (the 2014 Archdruid): from the level this feature
    // comes at, the feature it names has no count (a Druid 20 stayed at two uses a short rest).
    const unlimited = /\byou can use (?:your )?([A-Z][\w'’ ]+?) an unlimited number of times\b/.exec(text);
    if (unlimited) {
      const stat = `${unlimited[1].toLowerCase()}:uses`;
      const level = levelOf(el, out);
      const target = nearest(counted.get(stat)?.filter((o) => o !== el && o.source === el.source) ?? [], el);
      if (level && target && setUnlimited(target, level)) n++;
    }
    const another = /\byou gain another ([a-z]+(?: [a-z]+)?) die\b/i.exec(text);
    if (another) {
      const noun = `${another[1].toLowerCase()} dice`;
      // The feature that has those dice, nearest by id: the same subclass's, not a feat that also speaks of them
      // (Martial Adept names superiority dice too).
      const shared = (a: string, b: string) => {
        let i = 0;
        while (i < a.length && a[i] === b[i]) i++;
        return i;
      };
      const owner = [...new Set([...counted.values()].flat())]
        .filter(
          (o) =>
            o !== el &&
            o.origin === "5etools" &&
            o.source === el.source &&
            o.rules.some((r) => r.kind === "stat" && r.name === `${o.name.toLowerCase()}:uses`) &&
            plain(o.description ?? "")
              .toLowerCase()
              .includes(noun),
        )
        .sort((x, y) => shared(y.id, el.id) - shared(x.id, el.id))[0];
      const stat = owner ? `${owner.name.toLowerCase()}:uses` : "";
      if (owner && !el.rules.some((r) => r.kind === "stat" && r.name === stat)) {
        el.rules = [...el.rules, { kind: "stat", name: stat, value: "1" } as ARule];
        n++;
      }
    }
  }
  return n;
}

/**
 * The save DC a feature's text states as a formula: "a Dexterity saving throw (DC 8 plus your Constitution modifier
 * and Proficiency Bonus)" (2024) or "the DC for this saving throw equals 8 + your Constitution modifier + your
 * proficiency bonus" (2014). Undefined when it states none ("against your spell save DC" is the class's own DC,
 * which the sheet already shows).
 */
export function dcFromText(text: string): string | undefined {
  const m = new RegExp(
    `DC (?:8 plus|equals 8 plus|equals 8 \\+|= 8 \\+|is 8 \\+|is 8 plus|of 8 \\+) your (?:(${ABILITY}) modifier (?:and|\\+) (?:your )?proficiency bonus|proficiency bonus \\+ your (${ABILITY}) modifier)`,
    "i",
  ).exec(text);
  const ability = m?.[1] ?? m?.[2];
  return ability ? `8 + {proficiency} + {${ability.toLowerCase()}:modifier}` : undefined;
}

/** Gives each 5e.tools feature without a DC the one its text states ("<feature>:dc", shown with the feature). */
export function applyTextDc(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const owner = el.name.toLowerCase().replace(/\s*\(.*\)\s*$/, "");
    // A name the engine already uses for its own statistic ("spellcasting:dc" adds to every spell DC) is not a
    // feature's own DC.
    if (RESERVED.test(owner)) continue;
    const name = `${owner}:dc`;
    const hasDc = el.rules.some((r) => r.kind === "stat" && r.name.toLowerCase().endsWith(":dc"));
    if (hasDc && !textTally.on) continue;
    const dc = dcFromText(plain(textOf(el)));
    if (!dc) continue;
    note("a feature's save DC", el, !hasDc);
    if (hasDc) {
      const squash = (v: string) => v.toLowerCase().replace(/\s+/g, "");
      const data = el.rules
        .filter((r) => r.kind === "stat" && r.name.toLowerCase().endsWith(":dc"))
        .map((r) => (r as { value: string }).value);
      if (!data.some((v) => squash(v) === squash(dc))) noteDiffers("a feature's save DC", el, dc, data.join(" / "));
      continue;
    }
    el.rules = [...el.rules, { kind: "stat", name, value: dc, bonus: "text dc" } as ARule];
    n++;
  }
  return n;
}

const DAMAGE_TYPES = "acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder";
const ABBR: Record<string, string> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

/**
 * An attack a feature's text gives (as Plutonium reads one when the side data has none): a natural weapon used for
 * unarmed strikes ("your claws... when you hit with them, the strike deals 1d6 + your Strength modifier slashing
 * damage") or a spell attack of the feature's own ("make a ranged spell attack... 1d10 force damage"). Undefined when
 * the text states no die and damage type for one.
 */
export function attackFromText(name: string, text: string): NonNullable<AElement["attacks"]>[number] | undefined {
  const natural = /\b(?:unarmed strikes?|natural weapons?)\b/i.test(text);
  const spell = /\bmake an? (melee|ranged) spell attack\b/i.exec(text);
  if (!natural && !spell) return undefined;
  const abil = Object.keys(ABBR).join("|");
  // "1d6 + your Strength modifier slashing damage" (2024, MPMM), or "slashing damage equal to 1d4 + your Strength
  // modifier" (2014), read into the same order: die, ability, type.
  const older = new RegExp(`\\b(${DAMAGE_TYPES}) damage equal to (\\d+d\\d+|\\d+) (?:\\+|plus) your (${abil}) modifier`, "i").exec(text);
  const dmg = older
    ? [older[0], older[2], older[3], older[1]]
    : new RegExp(`\\b(\\d+d\\d+|\\d+)(?: \\+ your (${abil}) modifier)? (${DAMAGE_TYPES}) damage`, "i").exec(text);
  if (!dmg) return undefined;
  // Text with several damage rolls (a choice of options, Animal Enhancement) does not say which one is the attack.
  const rolls = new Set(
    [
      ...text.matchAll(
        new RegExp(`\\b\\d+d\\d+\\b[^.]{0,40}?\\b(?:${DAMAGE_TYPES})\\b|\\b(?:${DAMAGE_TYPES}) damage equal to \\d+d\\d+`, "gi"),
      ),
    ].map((m) => m[0].toLowerCase()),
  );
  if (rolls.size > 1) return undefined;
  // A natural weapon states the strike's own damage: with an ability modifier, or in place of an unarmed strike's
  // usual damage. Extra damage on a hit (Radiant Strikes) or a save effect (Quivering Palm) is not an attack.
  // "You are proficient with your unarmed strikes, which deal 1d4 slashing damage on a hit" (the 2014 Dungeon Master's
  // Guide's Aarakocra) names the strike's own damage with no ability: an unarmed strike's, Strength.
  const strikes = /\bunarmed strikes, which deal \d+d\d+ \w+ damage on a hit\b/i.test(text);
  if (!spell && !dmg[2] && !strikes && !/instead of the bludgeoning damage normal for an unarmed strike/i.test(text)) return undefined;
  const die = dmg[1];
  if (spell) return { name, die, damageType: dmg[3].toLowerCase(), ability: "spellcasting", ranged: spell[1].toLowerCase() === "ranged" };
  const own = dmg[2] ? ABBR[dmg[2].toLowerCase()] : strikes ? "str" : "";
  // Another ability in the damage of an Unarmed Strike ("1d4 plus your Constitution modifier instead of the normal
  // damage of an Unarmed Strike", the 2025 Dhampir): the attack roll stays the Unarmed Strike's.
  if (own && own !== "str" && /\binstead of the normal damage of an unarmed strike\b/i.test(text))
    return { name, die, damageType: dmg[3].toLowerCase(), ability: "str", damageAbility: own, ranged: false };
  return { name, die, damageType: dmg[3].toLowerCase(), ability: own, ranged: false };
}

/**
 * A later feature that makes an earlier one's attack roll more dice: "The 1d8 of the Archer and the Chalice becomes
 * 2d8" (Twinkling Constellations, Circle of Stars: the Archer's attack stayed 1d8 at every level). The attack's count
 * of dice becomes a statistic that the later feature raises once the character has it. Run after `applyTextAttacks`.
 */
export function applyTextDiceSteps(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const m =
      /\bThe (\d+)d(\d+) of the ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*)(?: and the ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*))? becomes (\d+)d(\d+)\b/.exec(
        plain(textOf(el)),
      );
    if (!m || m[2] !== m[6]) continue;
    const die = `${m[1]}d${m[2]}`;
    for (const name of [m[3], m[4]].filter(Boolean)) {
      const target = nearest(
        out.filter(
          (o) => o !== el && o.origin === "5etools" && o.source === el.source && o.name === name && o.attacks?.some((a) => a.die === die),
        ),
        el,
      );
      if (!target) continue;
      const dice = `${target.id.toLowerCase()}:dice`;
      target.attacks = target.attacks!.map((a) => (a.die === die ? { ...a, die: "", dieFormula: { count: `{${dice}}`, faces: m[2] } } : a));
      target.rules = [...target.rules, stat(dice, m[1], { bonus: "attack dice" })];
      el.rules = [...el.rules, stat(dice, m[5], { bonus: "attack dice" })];
      n++;
    }
  }
  return n;
}

/**
 * What a later feature adds to the weapon an earlier one makes (Eberron: Forge of the Artificer, the Armorer): "You
 * gain a +1 bonus to attack and damage rolls made with the special weapon of your Arcane Armor model" (level 9) and
 * "The damage die of your Force Demolisher increases to 2d6" (level 15). The sheet's lines stayed as at level 3. And a
 * feature's own later step ("When you reach 10th level in this class, the damage increases to 2d8", the Fathomless
 * warlock's tentacle). The dice go into statistics the steps add to; the bonus is a statistic named after the weapon.
 * Run after `applyTextAttacks`.
 */
export function applyWeaponSteps(out: AElement[]): number {
  let n = 0;
  type Attack = NonNullable<AElement["attacks"]>[number];
  const byName = new Map<string, { owner: AElement; at: Attack }[]>();
  const special: { owner: AElement; at: Attack }[] = [];
  for (const el of out)
    if (el.origin === "5etools" && el.type !== "Companion")
      for (const at of el.attacks ?? []) {
        if (!byName.has(at.name)) byName.set(at.name, []);
        byName.get(at.name)!.push({ owner: el, at });
        if (at.orAbility) special.push({ owner: el, at });
      }
  // The attack's dice as statistics of its own, the die now and what `by` makes of it from `level` on.
  const step = (owner: AElement, at: Attack, by: AElement, count: number, faces: number, level?: number) => {
    const now = /^(\d+)d(\d+)$/.exec(at.die);
    if (!now) return;
    const key = `${owner.id.toLowerCase()} ${at.name.toLowerCase()}`;
    const next: Attack = { ...at, die: "", dieFormula: { count: `{${key}:dice}`, faces: `{${key}:faces}` } };
    owner.attacks = owner.attacks!.map((x) => (x.name === at.name ? next : x));
    owner.rules = [...owner.rules, stat(`${key}:dice`, now[1]), stat(`${key}:faces`, now[2])];
    const at2 = level ? { level } : {};
    if (count !== Number(now[1])) by.rules = [...by.rules, stat(`${key}:dice`, String(count - Number(now[1])), at2)];
    if (faces !== Number(now[2])) by.rules = [...by.rules, stat(`${key}:faces`, String(faces - Number(now[2])), at2)];
    n++;
  };
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const text = plain(textOf(el));
    const plus = /\+(\d+) bonus to attack and damage rolls made with the special weapon of your\b/i.exec(text);
    const own = plus ? groupPrefix(el) : undefined;
    if (plus && own)
      for (const name of new Set(special.filter((x) => x.owner.id.startsWith(own)).map((x) => x.at.name.toLowerCase()))) {
        el.rules = [...el.rules, stat(`${name}:attack`, plus[1]), stat(`${name}:damage`, plus[1])];
        n++;
      }
    for (const m of text.matchAll(/\bThe damage die of your ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*) increases to (\d+)d(\d+)\b/g)) {
      const owner = nearest(
        (byName.get(m[1]) ?? []).filter((x) => x.owner !== el && x.owner.source === el.source).map((x) => x.owner),
        el,
      );
      const at = owner?.attacks?.find((x) => x.name === m[1]);
      if (owner && at) step(owner, at, el, Number(m[2]), Number(m[3]));
    }
    const later = /\bWhen you reach (\d+)\w\w level in this class, the damage increases to (\d+)d(\d+)\b/i.exec(text);
    if (later && el.attacks?.length === 1) step(el, el.attacks[0], el, Number(later[2]), Number(later[3]), Number(later[1]));
  }
  return n;
}

const SIMPLE_WEAPON = /\bcounts as an? simple (melee|ranged) weapon\b/i;

/**
 * Natural weapons a text names one by one: "If you hit with your bite, you deal piercing damage equal to 1d4 + your
 * Strength modifier... If you hit with your constrict attack, you deal bludgeoning damage equal to 1d6 + ..." (the Naga
 * of Amonkhet). One attack each, by the name the sentence gives it; attackFromText leaves a text with several alone.
 */
export function namedStrikesFromText(text: string): NonNullable<AElement["attacks"]> {
  if (!/\bnatural weapons?\b/i.test(text)) return [];
  const abil = Object.keys(ABBR).join("|");
  const re = new RegExp(
    `\\bif you hit with your ([a-z]+)(?: attack)?, you (?:can )?deal (${DAMAGE_TYPES}) damage equal to (\\d+d\\d+) (?:\\+|plus) your (${abil}) modifier`,
    "gi",
  );
  const found = [...text.matchAll(re)].map((m) => ({
    name: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(),
    die: m[3],
    damageType: m[2].toLowerCase(),
    ability: ABBR[m[4].toLowerCase()],
    ranged: false,
  }));
  return found.length > 1 ? found : [];
}

/**
 * Weapons a feature's own text makes: "Each of the armor's gauntlets counts as a simple melee weapon..., and it deals
 * 1d8 thunder damage on a hit" (the Armorer's models, Tasha's and the 2025 book), "you manifest a natural weapon. It
 * counts as a simple melee weapon for you" with a bite, claws and a tail that each deal their damage on a hit (Path of
 * the Beast), a Dhampir's bite. One attack for each damage "on a hit" the text states, named by the heading it stands
 * under (a list item's "Thunder Pulse.") or else by the feature. A simple weapon without finesse: Strength in melee,
 * Dexterity at range, unless the text names the ability ("You add your Constitution modifier, instead of your Strength
 * modifier, to the attack and damage rolls"). None of them had an attack line (audit 2026-12-24).
 */
export function weaponsFromText(name: string, html: string): NonNullable<AElement["attacks"]> {
  if (!SIMPLE_WEAPON.test(plain(html))) return [];
  // The text by heading: what stands before the first one is the feature's own.
  const parts: { title: string; text: string }[] = [];
  let at = 0,
    title = "";
  for (const m of html.matchAll(/<h5>([^<]+)<\/h5>|<b>([^<]+?)\.?<\/b>/g)) {
    parts.push({ title, text: plain(html.slice(at, m.index)) });
    title = (m[1] ?? m[2]).trim();
    at = m.index + m[0].length;
  }
  parts.push({ title, text: plain(html.slice(at)) });
  const kindOf = (t: string) => SIMPLE_WEAPON.exec(t)?.[1].toLowerCase();
  const abil = Object.keys(ABBR).join("|");
  const named = new RegExp(
    `\\byou add your (${abil}) modifier(?:, instead of your (?:${abil}) modifier,)? to the attack and damage rolls`,
    "i",
  );
  const out: NonNullable<AElement["attacks"]> = [];
  for (const p of parts) {
    const hit = new RegExp(`\\bdeals? (\\d+d\\d+) (${DAMAGE_TYPES}) damage on a hit\\b`, "i").exec(p.text);
    const kind = kindOf(p.text) ?? kindOf(parts[0].text);
    if (!hit || !kind) continue;
    const ranged = kind === "ranged";
    const range = /\bnormal range of (\d+) feet and a long range of (\d+) feet\b/i.exec(p.text);
    const own = named.exec(p.text) ?? named.exec(parts[0].text);
    out.push({
      name: p.title || name,
      die: hit[1],
      damageType: hit[2].toLowerCase(),
      ability: own ? ABBR[own[1].toLowerCase()] : ranged ? "dex" : "str",
      ranged,
      properties: ["simple", range ? `range ${range[1]}/${range[2]}` : "", /\breach property\b/i.test(p.text) ? "reach" : ""]
        .filter(Boolean)
        .join(", "),
    });
  }
  return out;
}

/**
 * "Each model includes a special weapon. When you attack with that weapon, you can add your Intelligence modifier,
 * instead of Strength or Dexterity, to the attack and damage rolls" (the Armorer's Armor Model, both books): the
 * ability the weapons of that feature's options may use instead. Undefined when the text allows none.
 */
export function specialWeaponAbility(text: string): string | undefined {
  const m = new RegExp(
    `\\bspecial weapon\\b[^.]*\\.[^.]*\\byou can add your (${ABILITY}) modifier, instead of (?:your )?Strength or Dexterity(?: modifier)?, to the attack and damage rolls`,
    "i",
  ).exec(text);
  return m ? ABBR[m[1].toLowerCase()] : undefined;
}

/**
 * Natural armor that counts under worn armor: "You can use your natural armor to determine your AC if the armor you
 * wear would leave you with a lower AC" (the Lizardfolk in both books, the Locathah, the Loxodon), and the 2017
 * Tortle's shell ("You gain no benefit from wearing armor"), which counts in place of any. The same formula under a
 * statistic of its own, which the armor class compares with the worn armor's; without it all of them had the armor
 * table's number, 11 in leather with a natural armor of 13. Run after `applyTextStats`, which gives some the formula.
 */
export function applyNaturalArmor(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type)) continue;
    const calc = el.rules.find((r) => r.kind === "stat" && r.name === "ac:calculation");
    if (!calc || calc.kind !== "stat") continue;
    const text = plain(textOf(el));
    const useless = /\byou gain no benefit from wearing armor\b/i.test(text);
    if (
      !useless &&
      !/\buse your natural armor to determine your (?:ac|armor class) if the armor you wear would leave you with a lower\b/i.test(text)
    )
      continue;
    el.rules = [...el.rules, stat("ac:calculation:armored", calc.value, { bonus: "calculation" })];
    if (useless) el.rules.push(stat("ac:armored:no benefit", "1", { bonus: "calculation" }));
    n++;
  }
  return n;
}

/**
 * A benefit under a feature's opening condition: "While you aren't wearing armor or wielding a Shield, you gain the
 * following benefits" (the 2024 Dance Bard's Dazzling Footwork) stands on the feature, and its Unarmored Defense, a
 * part of its own there, says nothing of a shield: the shield's 2 was added to it.
 */
export function applyOpeningCondition(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !/^(?:Class|Archetype) Feature$/.test(el.type)) continue;
    if (!/^\s*while you (?:aren't|are not) wearing armor or wielding a shield, you gain the following benefits/i.test(plain(textOf(el))))
      continue;
    // Its parts stand beside it: the same class or subclass, level and heading depth (the end of the id).
    const own = groupPrefix(el);
    const end = /_\d+$/.exec(el.id)?.[0];
    if (!own || !end) continue;
    for (const p of out.filter((o) => o !== el && o.type === el.type && o.id.startsWith(own) && o.id.endsWith(end)))
      p.rules = p.rules.map((r) => {
        if (r.kind !== "stat" || r.name !== "ac:calculation" || r.equipped !== "[armor:none]") return r;
        n++;
        return { ...r, equipped: "[armor:none],[shield:none]" };
      });
  }
  return n;
}

const SPEED_WORDS: Record<string, string> = {
  fly: "fl(?:y|ying)",
  climb: "climb(?:ing)?",
  swim: "swim(?:ming)?",
  burrow: "burrow(?:ing)?",
};
/**
 * The armor a feature's flying or climbing speed does not work in, by kind of speed: "To use this speed, you can't be
 * wearing medium or heavy armor" (the Aarakocra; the Fairy, the Owlin and the Aven in like words), "a flying speed of
 * 30 feet while you aren't wearing heavy armor" (the winged Tiefling), "as long as you are not encumbered or wearing
 * heavy armor" (the Kor's climb). The condition stands in the sentence that gives the speed or in the next one.
 */
export function speedArmorLimits(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [kind, word] of Object.entries(SPEED_WORDS)) {
    const m = new RegExp(`\\b${word} speed\\b[^.]*\\.(?:[^.]*\\.)?`, "i").exec(text);
    if (!m) continue;
    if (!/\b(?:can['’]t|cannot|aren['’]t|are not|not)\b/i.test(m[0])) continue;
    if (/\bwear(?:ing)? medium or heavy armor\b/i.test(m[0])) out[kind] = "![armor:medium],![armor:heavy]";
    else if (/\bwear(?:ing)? heavy armor\b/i.test(m[0])) out[kind] = "![armor:heavy]";
  }
  return out;
}

/**
 * Puts that condition on the speed, on the species and on its trait alike: 5e.tools' data states the number alone, and
 * an Aarakocra in plate flew 50 feet. Run after `applyTextStats`, which reads some of the speeds from the text.
 */
export function applySpeedLimits(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !(readable(el) || /Race/.test(el.type))) continue;
    if (!el.rules.some((r) => r.kind === "stat" && /^innate speed:(?:fly|climb|swim|burrow)$/.test(r.name))) continue;
    const limits = speedArmorLimits(plain(textOf(el)));
    el.rules = el.rules.map((r) => {
      const when = r.kind === "stat" ? limits[/^innate speed:(\w+)$/.exec(r.name)?.[1] ?? ""] : undefined;
      if (!when || (r as { equipped?: string }).equipped) return r;
      n++;
      return { ...r, equipped: when } as ARule;
    });
  }
  return n;
}

/**
 * A fighting style is had once (docs/RULES-DECISIONS.md, row 100): the 2014 option and the 2024 feat of one name share
 * their bonus, so both on a character give Defense's +1 and Archery's +2 once, as Aurora's do and as Dueling already
 * did. A bonus of another feature (the Forge Domain's in heavy armor, a Dual Wielder's) still adds to it.
 */
export function groupFightingStyles(out: AElement[]): number {
  let n = 0;
  for (const el of out) {
    if (el.origin !== "5etools" || !/^(?:Feat|Optional Feature)$/.test(el.type)) continue;
    if (!/^(?:defense|archery)$/i.test(el.name)) continue;
    el.rules = el.rules.map((r) => {
      if (r.kind !== "stat" || r.bonus || !/^(?:ac:misc|ranged:attack)$/.test(r.name)) return r;
      n++;
      return { ...r, bonus: "fighting style" };
    });
  }
  return n;
}

/** The id of a feature without its own name and level: what the features of one class or subclass share. */
function groupPrefix(el: AElement): string | undefined {
  const cut = el.id.lastIndexOf(
    el.name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_|_$/g, ""),
  );
  return cut > 0 ? el.id.slice(0, cut) : undefined;
}

/** Gives each 5e.tools feature without an attack the one its text states. Returns how many it gave. */
export function applyTextAttacks(out: AElement[]): number {
  let n = 0;
  const fromText = new Set<AElement>();
  for (const el of out) {
    if (el.origin !== "5etools" || !readable(el)) continue;
    const hasAttack = !!el.attacks?.length;
    if (hasAttack && !textTally.on) continue;
    const name = el.name.replace(/\s*\(.*\)\s*$/, "");
    // An option of a list (the Simic Hybrid's Grappling Appendage) is read for a natural weapon of its own; one that
    // gives a feature has the weapon there (the Armorer's models).
    if (isListedOption(el) && (el.rules.some((r) => r.kind === "grant" && /Feature/.test(r.type)) || !/\bunarmed strike/i.test(textOf(el))))
      continue;
    const a = attackFromText(name, plain(textOf(el)));
    const named = a ? [] : namedStrikesFromText(plain(textOf(el)));
    const weapons = a ? [] : named.length ? named : weaponsFromText(name, textOf(el));
    if (!a && !weapons.length) continue;
    note(a ? "an attack of the feature's own" : "a weapon the feature makes", el, !hasAttack);
    if (hasAttack) continue;
    el.attacks = a ? [a] : weapons;
    if (!a && !named.length) fromText.add(el);
    n++;
  }
  // The ability a feature allows for "that weapon" goes to the weapons of the same subclass (the nearest ids).
  for (const el of out) {
    if (el.origin !== "5etools" || !USES_TYPES.has(el.type) || !fromText.size) continue;
    const or = specialWeaponAbility(plain(textOf(el)));
    if (!or) continue;
    const own = groupPrefix(el);
    if (!own) continue;
    for (const w of fromText)
      if (w.id.startsWith(own) && w.source === el.source) w.attacks = w.attacks!.map((x) => ({ ...x, orAbility: or }));
  }
  return n;
}

const ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const SKILLS_OF: Record<string, string[]> = {
  strength: ["athletics"],
  dexterity: ["acrobatics", "sleight of hand", "stealth"],
  constitution: [],
  intelligence: ["arcana", "history", "investigation", "nature", "religion"],
  wisdom: ["animal handling", "insight", "medicine", "perception", "survival"],
  charisma: ["deception", "intimidation", "performance", "persuasion"],
};
const SPEEDS = ["climb", "fly", "swim", "burrow"];
const skillId = (s: string, kind: "5ET" | "AURORA") =>
  kind === "5ET" ? `ID_5ET_SKILL_${s.toUpperCase().replace(/ /g, "_")}` : `ID_PROFICIENCY_SKILL_${s.toUpperCase().replace(/ /g, "")}`;
const stat = (name: string, value: string, extra: Partial<ARule> = {}) => ({ kind: "stat", name, value, ...extra }) as ARule;
/** Sentences without the opening that only says when a feature arrives ("When you join the College at 3rd level, ..."). */
const sentences = (text: string) =>
  text
    .split(/(?<=[.!?])\s+/)
    .map((s) =>
      s
        .trim()
        .replace(
          /^(?:when (?:you|the \w+) (?:joins?|chooses?|adopts?|selects?|reach(?:es)?)\b[^,]*,|(?:at|by|beginning at|starting at|starting when you\b[^,]*at) \d+\w* level,)\s*/i,
          "",
        ),
    );
/** A sentence that only holds some of the time ("when you rage, your speed increases") is not a passive statistic. */
const CONDITIONAL = /\b(when|whenever|until|if|for \d+|for the duration|as a(?:n)? (?:bonus )?action|until)\b/i;

/** Half proficiency on the checks that lack it: Jack of All Trades (any check), Remarkable Athlete (three abilities). */
export function halfProficiencyFromText(text: string): ARule[] {
  const m =
    /half your proficiency bonus(?:,? \(?round(?:ed)? (down|up)\)?)?,? to any ((?:strength|dexterity|constitution|intelligence|wisdom|charisma)(?:,? (?:or )?(?:strength|dexterity|constitution|intelligence|wisdom|charisma))*)? ?(?:ability )?check/i.exec(
      text,
    );
  if (!m) return [];
  const value = m[1]?.toLowerCase() === "up" ? "proficiency:half:up" : "proficiency:half";
  const named = (m[2] ?? "").toLowerCase().match(new RegExp(ABILITY, "g"));
  const skills = (named ?? ABILITIES).flatMap((a) => SKILLS_OF[a]);
  const out = skills.map((s) => stat(`${s}:misc`, value, { requirements: `!${skillId(s, "5ET")},!${skillId(s, "AURORA")}` }));
  // The 2014 wording is any ability check, and initiative is one; the 2024 wording is checks that use a skill.
  if (!named && !/uses a skill/i.test(text)) out.push(stat("initiative", value, { bonus: "proficiency" }));
  return out;
}

/** An armor class formula of the character's own: "your AC equals 10 + your Dexterity modifier + your Wisdom modifier". */
export function armorClassFromText(id: string, name: string, text: string): ARule[] {
  const m = new RegExp(
    `(?:your|you an?) (?:base )?(?:armor class|ac)(?: equals| is| of| as)(?: equal to)? (\\d+)(?: (?:\\+|plus) (?:your )?(${ABILITY})(?: modifier)?(?: (?:\\+|and|plus) (?:your )?(${ABILITY}))?)?`,
    "i",
  ).exec(text);
  if (!m) return [];
  // A formula that holds for a while is not the character's armor class: "Until you leave the form, your AC equals 13
  // plus your Wisdom modifier" (Circle Forms), "until the spell ends".
  const own = sentences(text).find((x) => x.toLowerCase().includes(m[0].toLowerCase())) ?? "";
  if (/^until\b|\buntil (?:you leave|the (?:spell|effect|rage) ends)|\bfor (?:\d+|one|ten) (?:minute|hour|round)s?\b/i.test(own)) return [];
  const calc = `ac:${name.toLowerCase()} ${id.toLowerCase()}`;
  const parts = [stat(calc, m[1], { bonus: "base" })];
  if (m[2]) parts.push(stat(calc, `${m[2].toLowerCase()}:modifier`, { bonus: "primary ability" }));
  if (m[3]) parts.push(stat(calc, `${m[3].toLowerCase()}:modifier`, { bonus: "secondary ability" }));
  const equipped = /(?:or|and not) wielding a shield/i.test(text) ? "[armor:none],[shield:none]" : "[armor:none]";
  return [...parts, stat("ac:calculation", calc, { bonus: "calculation", equipped, alt: name })];
}

/** Saving throw proficiencies the feature simply gives. "Wisdom or Charisma" is a choice, and is left to the choice's own rule. */
export function savesFromText(text: string): ARule[] {
  const grant = (a: string) => ({ kind: "grant", type: "Proficiency", id: `ID_5ET_SAVE_${a.toUpperCase()}` }) as ARule;
  if (/(?:you (?:also )?(?:gain|have)|grants? you) proficiency in all saving throws/i.test(text)) return ABILITIES.map(grant);
  const m = new RegExp(
    `(?:you (?:also )?(?:gain|have)|grants? you) proficiency in (${ABILITY})(?: and (${ABILITY}))? saving throws`,
    "i",
  ).exec(text);
  return m ? [m[1], m[2]].filter(Boolean).map((a) => grant(a.toLowerCase())) : [];
}

/** A feature turned on in play: what its text gives from that sentence on lasts only while it is on. */
const TURNED_ON = /\bas an? (?:bonus |magic )?action\b|\bfor (?:\d+|one|ten) (?:minute|hour|round)s?\b/i;
/** The sentences before a feature is turned on ("As a bonus action...", "for 1 minute"): what they give is lasting. */
const lastingSentences = (text: string): string[] => {
  const all = sentences(text);
  const at = all.findIndex((x) => TURNED_ON.test(x));
  return at < 0 ? all : all.slice(0, at);
};

/** A bonus to passive scores: "a +5 bonus to your passive Wisdom (Perception) and passive Intelligence (Investigation) scores". */
export function passiveFromText(text: string): ARule[] {
  const out: ARule[] = [];
  for (const s of lastingSentences(text)) {
    const m = /\+(\d+) bonus to your passive ([^.]+?) scores?\b/i.exec(s);
    if (!m || CONDITIONAL.test(s)) continue;
    for (const skill of SKILL_NAMES) if (new RegExp(`\\(${skill}\\)`, "i").test(m[2])) out.push(stat(`${skill}:passive`, m[1]));
  }
  return out.sort((a, b) => m2(a) - m2(b));
  function m2(r: ARule) {
    return text.toLowerCase().indexOf(`(${(r as { name: string }).name.split(":")[0]})`);
  }
}

/**
 * Senses a feature gives for good: "You have darkvision out to a range of 300 feet" (Twilight Domain), "you gain
 * blindsight out to 10 feet". `more`: "If you already have darkvision, its range increases by 30 feet". Not one that
 * holds while something is on (Mortal Bulwark's truesight for a minute, a sense while raging).
 */
export function sensesFromText(text: string): { senses: { kind: string; range: number }[]; more: number } {
  const senses: { kind: string; range: number }[] = [];
  // One benefit among several to choose from is the choice's, not everyone's: the Diviner's Third Eye ("choose one of
  // the following benefits... Darkvision. You gain darkvision out to a range of 60 feet"), Aspect of the Wilds' Owl.
  if (/\b(?:one|two) of the following\b/i.test(text)) return { senses, more: 0 };
  for (const s of lastingSentences(text)) {
    if (CONDITIONAL.test(s)) continue;
    const m =
      /\byou (?:also )?(?:have|gain) (darkvision|blindsight|truesight|tremorsense)(?: out to| with| within| to)?(?: a (?:range|radius) of)? (\d+) feet/i.exec(
        s,
      );
    if (m) senses.push({ kind: m[1].toLowerCase(), range: Number(m[2]) });
  }
  const more = /\bif you already have darkvision\b[^.]*?\brange increases by (\d+) feet/i.exec(text);
  return { senses, more: senses.length && more ? Number(more[1]) : 0 };
}

/** Hit points for each level of a class: "your hit point maximum increases by 1 per mystic level". */
export function hitPointsFromText(text: string): ARule[] {
  // Not what holds only while something lasts (an attuned weapon's "for each level you have attained").
  if (/\bwhile you (?:are|have|wear|hold|wield)\b[^.]*\bhit point maximum\b/i.test(text)) return [];
  // "Increases by 1, and it increases by 1 (again) every time you gain a level": one for each character level
  // (Dwarven Toughness, in the form 5e.tools' Foundry data gives where it has it). A class's own levels ("a level in
  // this class", "another Sorcerer level") are the data's to state.
  const each =
    /\byour hit point maximum increases by (\d+),? and (?:it )?(?:increases )?by (\d+)(?: again)? (?:every time|whenever|each time) you gain a level\b(?! in\b)/i.exec(
      text,
    );
  if (each && each[1] === each[2]) return [stat("hp", `({level}) * (${each[1]})`)];
  const m = /\byour hit point maximum increases by 1 (?:per|for each|for every) (?:(\w+) )?level\b/i.exec(text);
  if (!m) return [];
  const cls = (m[1] ?? "").toLowerCase();
  return [stat("hp", !cls || cls === "character" ? "level" : `level:${cls}`)];
}

const chosenAtRest = /\bchoose one of the following benefits, which lasts until\b/i;
/** A lasting bonus to speed, and a speed of another kind "equal to your speed". */
export function speedFromText(text: string): ARule[] {
  const out: ARule[] = [];
  // "Your speed is not reduced by wearing heavy armor" (the Dwarf): heavy armor's Strength does not slow the character.
  if (/speed (?:is not|isn't) reduced by wearing heavy armor/i.test(text))
    out.push({ kind: "grant", type: "Grants", id: "ID_INTERNAL_GRANT_ARMOR_IGNORE_STRENGTH_REQUIREMENT" } as ARule);
  // A benefit of something the character turns on ("as a Bonus Action... for 10 minutes... your Speed increases") lasts
  // only while it does, however its own sentence reads.
  // What the text says before that point is the feature's own (the Storm Sorcerer's Wind Soul: "You also gain a magical
  // flying speed of 60 feet. As an action, you can reduce your flying speed..."); the whole feature was left unread.
  for (const s of lastingSentences(text)) {
    const up =
      /your (?:walking )?speed increases by (\d+)(?: feet\b|(?=,| and you gain a))(?: while you (?:aren't|are not) wearing (heavy armor|armor)(?: or wielding a shield)?)?/i.exec(
        s,
      );
    if (up && !CONDITIONAL.test(s)) {
      const equipped = !up[2] ? undefined : /heavy/i.test(up[2]) ? "![armor:heavy]" : "[armor:none],[shield:none]";
      const levels = /certain monk levels/i.test(text);
      const value = levels ? "monk:unarmored movement" : up[1];
      if (levels)
        for (const [v, level] of [
          [10, 1],
          [15, 6],
          [20, 10],
          [25, 14],
          [30, 18],
        ] as const)
          out.push(stat("monk:unarmored movement", String(v), { bonus: "base", ...(level > 1 ? { level } : {}) }));
      out.push(stat("innate speed:misc", value, { equipped, requirements: "[innate speed:1]" }));
      // "Your speed" is every speed the character has (Fast Movement: a Barbarian's climb and flight too); "your walking
      // speed" is that one, unless the text goes on ("If you have a climbing or swimming speed, this increase applies to
      // that speed as well": the Scout's Superior Mobility).
      const also = /if you have an? ([a-z ]+?) speed, this increase applies to that speed/i.exec(text)?.[1];
      const reached = !/your walking speed/i.test(up[0]) ? SPEEDS : SPEEDS.filter((k) => also?.toLowerCase().includes(k));
      for (const k of reached) out.push(stat(`innate speed:${k}:misc`, value, { equipped, requirements: `[innate speed:${k}:1]` }));
    }
    const kinds: Record<string, string> = {
      climbing: "climb",
      climb: "climb",
      swimming: "swim",
      swim: "swim",
      flying: "fly",
      fly: "fly",
      burrowing: "burrow",
      burrow: "burrow",
    };
    // A speed that holds while something there for a turn exists ("... spectral draconic wings from your back that
    // vanish at the end of your turn. While the wings exist, you have a flying speed equal to your walking speed":
    // Wings Unfurled, FTD p.13) is not the character's standing speed. Wings that stay until dismissed (the Divine
    // Soul's Otherworldly Wings) still are.
    if (
      /^while (?:the|your|this|these|that|those|it|they)\b/i.test(s.trim()) &&
      /\b(?:vanish|disappear|end)(?:es|s)? at the end of (?:your|the|that) turn\b/i.test(text)
    )
      continue;
    // The same said of one of several ("while the Dragon is active, you have a flying speed of 20 feet": Twinkling
    // Constellations), and one of a list chosen anew at each rest ("choose one of the following benefits, which lasts
    // until ...": Bestial Soul, whose climbing speed every such Barbarian had whatever was chosen).
    if (/\bwhile (?:the|your) [\w' ]+ is active\b/i.test(s) || chosenAtRest.test(text)) continue;
    // A speed stated as a number: "You have a climbing speed of 25 feet", "a magical flying speed of 60 feet". It is
    // what the speed is ("base": the best of those stated counts), not an amount on top of the same speed in the
    // species' own data: an Aarakocra flew 100 feet, a Triton swam 60, the trait's sentence added to the species'
    // number (audit 2026-12-24).
    if (/\byou (?:also )?(?:gain|have)\b/i.test(s) && !CONDITIONAL.test(s))
      for (const m of s.matchAll(/\b(climbing|swimming|flying|burrowing) speed of (\d+) feet/gi))
        out.push(stat(`innate speed:${kinds[m[1].toLowerCase()]}`, m[2], { bonus: "base" }));
    for (const m of s.matchAll(
      /((?:climbing|climb|swimming|swim|flying|fly|burrowing|burrow) speed(?: and an? (?:climbing|climb|swimming|swim|flying|fly|burrowing|burrow) speed)?) equal to your (?:walking )?speed/gi,
    )) {
      if (!/you (?:also )?(?:gain|have)/i.test(s) || CONDITIONAL.test(s)) continue;
      for (const k of m[1].toLowerCase().match(/climbing|climb|swimming|swim|flying|fly|burrowing|burrow/g) ?? [])
        out.push(stat(`innate speed:${kinds[k]}`, "speed", { bonus: "base" }));
    }
  }
  return out;
}

/** A lasting bonus to initiative. */
export function initiativeFromText(text: string): ARule[] {
  // "a bonus to your initiative rolls equal to your Wisdom modifier" (Dread Ambusher), or "you can add your
  // Intelligence modifier to your initiative rolls" (Chronurgy's Temporal Awareness, unread until 2026-11-17).
  let m =
    new RegExp(`bonus to (?:your )?initiative(?: rolls)? equal to your (${ABILITY}) modifier`, "i").exec(text) ??
    new RegExp(`add your (${ABILITY}) modifier to your initiative(?: rolls)?`, "i").exec(text);
  if (m) return [stat("initiative", `${m[1].toLowerCase()}:modifier`)];
  m = /\+(\d+) bonus to initiative/i.exec(text);
  if (m) return [stat("initiative", m[1])];
  if (
    /when you roll initiative, you can add your proficiency bonus|you can add your proficiency bonus to your initiative(?: rolls)?|gain a bonus to initiative(?: rolls)? equal to your proficiency bonus/i.test(
      text,
    )
  )
    return [stat("initiative", "proficiency", { bonus: "proficiency" })];
  return [];
}

/**
 * A bonus to every check of one ability equal to another's modifier: "whenever you make a Charisma check, you gain a
 * bonus to the check equal to your Wisdom modifier" (the Fey Wanderer's Otherworldly Glamour, text only on 5e.tools
 * content until 2026-11-17, found by the move's fresh sample). Read onto each skill of that ability.
 */
export function checkBonusFromText(text: string): ARule[] {
  // Or one skill's: "whenever you make a Charisma (Persuasion) check, ... equal to your Wisdom modifier" (the Samurai's
  // Elegant Courtier).
  const m = new RegExp(
    `whenever you make an? (${ABILITY})(?: \\(([a-z ]+)\\))? check, you gain a bonus to the check equal to your (${ABILITY}) modifier( \\(minimum of \\+?1\\))?`,
    "i",
  ).exec(text);
  if (!m) return [];
  const of = m[1].toLowerCase();
  const only = m[2]?.toLowerCase().trim();
  return (
    Object.entries(SKILL_ABILITY)
      .filter(([skill, a]) => a === of && (!only || skill === only))
      // "(minimum of +1)": never a penalty, written as the Foundry data writes it.
      .map(([skill]) => stat(`${skill}:misc`, m[4] ? `(max(1,{${m[3].toLowerCase()}:modifier}))` : `${m[3].toLowerCase()}:modifier`))
  );
}

/**
 * A bonus to every saving throw of the character's own: the Paladin's Aura of Protection, "whenever you or a friendly
 * creature within 10 feet of you must make a saving throw, the creature gains a bonus to the saving throw equal to
 * your Charisma modifier (with a minimum bonus of +1)" (PHB 2014 p.85; PHB 2024: "You and your allies in the aura gain
 * a bonus to saving throws equal to your Charisma modifier (minimum bonus of +1)"), and the Artificer's Soul of
 * Artifice, "a +1 bonus to all saving throws per magic item you are currently attuned to" (TCE p.14). The 2014
 * Paladin had no rule at all and the 2024 one no minimum (audit 2026-12-24).
 */
export function saveBonusFromText(text: string): ARule[] {
  const all = (value: string) => ABILITIES.map((a) => stat(`${a}:save:misc`, value));
  const aura = new RegExp(
    `\\byou (?:or|and) [^.]*\\bbonus to (?:the saving throw|saving throws) equal to your (${ABILITY}) modifier( \\((?:with a )?minimum (?:bonus )?of \\+?1\\))?`,
    "i",
  ).exec(text);
  if (aura) return all(aura[2] ? `(max(1,{${aura[1].toLowerCase()}:modifier}))` : `{${aura[1].toLowerCase()}:modifier}`);
  const each = /\byou gain a \+1 bonus to all saving throws per magic item you are currently attuned to/i.exec(text);
  if (each) return all("attunement:current");
  return [];
}

/**
 * Carrying capacity doubled: "You count as one size larger when determining your carrying capacity" (Powerful Build,
 * Equine Build, Hippo Build; Little Giant says "carrying weight"), which doubles it (PHB 2014 p.176; PHB 2024,
 * Carrying Capacity), and the Bear's "Your carrying capacity (including maximum load and maximum lift) is doubled"
 * (PHB 2014 p.50). Each is one doubling; two traits that count the character one size larger are the same effect.
 */
export function carryingFromText(text: string): ARule[] {
  if (/\byou (?:also )?count as one size larger when determining your carrying (?:capacity|weight)\b/i.test(text))
    return [stat("carrying capacity:doublings", "1", { bonus: "one size larger" })];
  if (/\byour carrying capacity(?: \([^)]*\))? is doubled\b/i.test(text))
    return [stat("carrying capacity:doublings", "1", { bonus: "doubled" })];
  return [];
}

/**
 * A standing bonus to attack rolls with a kind of weapon: "You gain a +2 bonus to attack rolls you make with ranged
 * weapons" (the Archery fighting style, PHB 2014 p.72; the 2024 feat has it from the side data). The 2014 option had
 * no rule, so a 2014 archer's bow lacked the +2 (audit 2026-12-24).
 */
export function attackBonusFromText(text: string): ARule[] {
  for (const s of lastingSentences(text)) {
    const m = /^you gain a \+(\d+) bonus to attack rolls you make with (ranged|melee) weapons\.?$/i.exec(s.trim());
    if (m) return [stat(`${m[2].toLowerCase()}:attack`, m[1])];
  }
  return [];
}

/**
 * A damage resistance the feature simply gives, in a sentence of its own: "You gain resistance to fire damage." (the
 * Forge Domain's Soul of the Forge, XGE p.19, a list item the data has no field for). One named type; not while
 * something lasts, not one of several to choose from.
 */
export function resistanceFromText(text: string): string[] {
  if (/\b(?:one|two) of the following\b|\bof your choice\b/i.test(text)) return [];
  const out: string[] = [];
  for (const s of lastingSentences(text)) {
    const m = new RegExp(`^(?:[^.:]*: )?you (?:gain|have) resistance to (${DAMAGE_TYPES}) damage\\.?$`, "i").exec(s.trim());
    if (m) out.push(m[1].toLowerCase());
  }
  return out;
}

/** Attuning to more items, and ability scores raised past 20 at the top of a class: totals the sheet shows. */
export function limitsFromText(text: string): ARule[] {
  const out: ARule[] = [];
  const attune = /attune to up to (\w+) magic items/i.exec(text);
  if (attune && COUNT[attune[1].toLowerCase()]) out.push(stat("attunement:max", String(COUNT[attune[1].toLowerCase()]), { bonus: "base" }));
  // Medium Armor Master (both Player's Handbooks): "you can add 3, rather than 2, to your AC" in medium armor. The
  // data states it in the text alone; without this the feat changed nothing on 5e.tools content (2026-11-12).
  const dexCap = /(?:medium armor|wearing medium armor)[^.]*\badd (\d), rather than 2,? to your AC/i.exec(text);
  if (dexCap) out.push(stat("ac:armored:dexterity:cap", dexCap[1], { bonus: "base" }));
  const caps = new RegExp(
    `your (${ABILITY}) and (${ABILITY}) scores increase by (\\d+)(?:, to a maximum of (\\d+)|\\. your maximum for those scores is now (\\d+))`,
    "i",
  ).exec(text);
  if (caps)
    for (const a of [caps[1], caps[2]].map((x) => x.toLowerCase()))
      out.push(stat(a, caps[3]), stat(`${a}:max:extra`, String(Number(caps[4] ?? caps[5]) - 20)));
  return out;
}

const SKILL_NAMES = Object.values(SKILLS_OF).flat();

/**
 * Trainings the feature simply gives, by kind: "You gain proficiency with medium armor, shields, and martial weapons",
 * "with the disguise kit and the poisoner's kit", "in the Insight and Medicine skills". A sentence offering a choice
 * ("or", "of your choice") or holding only sometimes is left out, as is one about another creature.
 */
export function trainingsFromText(text: string): { armor: string[]; weapons: string[]; tools: string[]; skills: string[] } {
  const out = { armor: [] as string[], weapons: [] as string[], tools: [] as string[], skills: [] as string[] };
  // "if you don't already have it" is no condition on the gift (the Scout's Survivalist): it goes before the test.
  for (const s of sentences(text).map((x) =>
    x
      .replace(/,?\s*if you (?:don't|do not) already have (?:it|them|this proficiency|that proficiency)\b/gi, "")
      .replace(/\bhe or she\b/gi, "they"),
  )) {
    if (/\bor\b|your choice|\b(?:one|two|three) (?:type|kind|skill|tool)/i.test(s) || CONDITIONAL.test(s)) continue;
    // "You gain a Disguise Kit and a Poisoner's Kit, and you have proficiency with them."
    const them = /\byou gain ([^.]+?),? and you have proficiency with them/i.exec(s);
    // "You are proficient with improvised weapons" (the 2014 Tavern Brawler); "he or she gains proficiency with martial
    // weapons" (the Death Domain, written about "the cleric").
    const are = /\byou are proficient with ([^.]+)/i.exec(s);
    const w = them ?? are ?? (/\b(?:you|he or she|they)\b/i.test(s) ? /\b(?:proficiency|training) with ([^.]+)/i.exec(s) : null);
    if (w && (are || /\b(?:you|he or she|they) (?:also )?(?:gains?|have|has)\b/i.test(s)))
      for (const part of w[1]
        .replace(/\btraining with\b/gi, "and")
        .split(/,|\band\b/)
        .map((x) =>
          x
            .replace(/^\s*(?:the|a|an)\s+/i, "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean)) {
        const armor = /^(light|medium|heavy) armor$/.exec(part);
        if (armor) out.armor.push(armor[1]);
        else if (/^shields?$/.test(part)) out.armor.push("shield");
        else if (/^(simple|martial|improvised) weapons$/.test(part)) out.weapons.push(part.split(" ")[0]);
        else if (/(?:kit|tools|supplies|set|utensils)$/.test(part)) out.tools.push(part);
      }
    const k = /\byou (?:also )?(?:gain|have) proficiency in (?:the )?([^.]+?) skills?\b/i.exec(s);
    if (k)
      for (const part of k[1].split(/,|\band\b/).map((x) => x.trim().toLowerCase())) if (SKILL_NAMES.includes(part)) out.skills.push(part);
  }
  return out;
}

/** Languages the feature simply teaches: "You know Druidic", "You learn Sylvan". `known` is the language names loaded. */
export function languagesFromText(text: string, known: string[]): string[] {
  const words = (x: string) => x.replace(/[’']/g, "['’]").replace(/[.*+?^${}()|[\]\\]/g, (c) => (c === "[" || c === "]" ? c : `\\${c}`));
  return known.filter((k) =>
    sentences(text).some(
      (s) =>
        !/\bor\b/i.test(s) &&
        !CONDITIONAL.test(s) &&
        new RegExp(`\\byou (?:also )?(?:know|learn|learned) (?:the )?${words(k)}\\b`, "i").test(s),
    ),
  );
}

/**
 * More items held at once than the class table gives, and the feature that counts them: the Armorer's two infusions
 * (TCE p.13) and one replicated item (the 2024 Artificer's), which must be part of the armor. Both showed the table's
 * number (full check 2026-12-25).
 */
export function itemsHeldFromText(text: string): { feature: string; more: number } | undefined {
  const m = /\bthe maximum number of items you can infuse at once increases by (\d+)\b/i.exec(text);
  if (m) return { feature: "infuse item", more: Number(m[1]) };
  if (/\breplicate magic item\b/i.test(text) && /\byou can create an additional item with that feature\b/i.test(text))
    return { feature: "replicate magic item", more: 1 };
  return undefined;
}

/**
 * The lasting numbers a feature's text states and the engine reads (Stage D4): what 5e.tools states only in prose and a
 * character otherwise had only when Aurora was loaded too (Jack of All Trades, Unarmored Defense, Diamond Soul, Fast
 * Movement). Whatever the Foundry pass already set stays as it is.
 */
export function applyTextStats(
  out: AElement[],
  ids: {
    tool(name: string): string;
    weapon(kind: string): string | undefined;
    armor(kind: string): string;
    skill(name: string): string;
    language(name: string): string;
    /** The Vision element of a sense at a range, made if it is not there. */
    sense(kind: string, range: number): string;
  },
): number {
  let n = 0;
  const languages = out.filter((e) => e.type === "Language").map((e) => e.name);
  for (const el of out) {
    if (el.origin !== "5etools" || !readable(el)) continue;
    // "You gain proficiency in X. If you already have it, …" is a choice with X as its default (fivetools.ts
    // settleFallbacks), not a plain grant: that sentence is not read here.
    // Numbers that hold only in a state entered in play are not read as lasting ones.
    if (stateOnly(textOf(el))) continue;
    const text = plain(ownTextOf(el, out)).replace(/[^.]*\bgain proficiency\b[^.]*\.\s*(?=if you (?:are )?already\b)/gi, "");
    const has = (name: string) => el.rules.some((r) => r.kind === "stat" && r.name.toLowerCase() === name);
    const has2 = (id?: string) => el.rules.some((r) => r.kind === "grant" && r.id === id);
    const isNew = (r: ARule) =>
      r.kind === "stat" ? !has(r.name.toLowerCase()) || r.name === "ac:calculation" : !has2((r as { id?: string }).id);
    // Each reader by its name, so the report (audit E2) can say how often it fires and how often the data had it.
    const read = (reader: string, found: ARule[]): ARule[] => {
      const kept = found.filter(isNew);
      if (found.length) note(reader, el, kept.length > 0);
      // A statistic both state: the same name with another value is a disagreement (the data's stays).
      for (const f of found)
        if (f.kind === "stat" && f.name !== "ac:calculation" && !kept.includes(f)) {
          const same = el.rules.filter((r) => r.kind === "stat" && r.name.toLowerCase() === f.name.toLowerCase()) as { value: string }[];
          if (same.length && !same.some((r) => r.value.toLowerCase() === f.value.toLowerCase()))
            noteDiffers(reader, el, `${f.name} ${f.value}`, same.map((r) => `${f.name} ${r.value}`).join(" / "));
        }
      return kept;
    };
    // A condition the text puts on a bonus the data gives at all times: "your speed increases by 10 feet while you
    // aren't wearing heavy armor" (the Barbarian's Fast Movement, both Player's Handbooks; the side data's +10 held in
    // plate). The data's number stays; it gets the text's condition.
    for (const f of speedFromText(text)) {
      const when = f.kind === "stat" ? (f as { equipped?: string }).equipped : undefined;
      if (!when || f.kind !== "stat") continue;
      el.rules = el.rules.map((r) =>
        r.kind === "stat" &&
        r.name.toLowerCase() === f.name.toLowerCase() &&
        String(r.value) === String(f.value) &&
        !(r as { equipped?: string }).equipped
          ? ({ ...r, equipped: when } as ARule)
          : r,
      );
    }
    // A minimum the text sets on a bonus the data gives without one ("minimum bonus of +1", the 2024 Aura of
    // Protection): the text's formula replaces the bare modifier.
    const saves = saveBonusFromText(text);
    for (const f of saves) {
      if (f.kind !== "stat" || !/^\(max\(1,/.test(f.value)) continue;
      const bare = /\{([a-z]+:modifier)\}/.exec(f.value)![1];
      el.rules = el.rules.map((r) =>
        r.kind === "stat" && r.name.toLowerCase() === f.name && [bare, `{${bare}}`].includes(String(r.value).trim().toLowerCase())
          ? ({ ...r, value: f.value } as ARule)
          : r,
      );
    }
    const held = itemsHeldFromText(text);
    const add = [
      ...read("bonuses to every saving throw", saves),
      ...read("carrying capacity", carryingFromText(text)),
      ...read("bonuses to attack rolls", attackBonusFromText(text)),
      // Not a species' trait: 5e.tools states a species' resistances in its data, on the species itself.
      ...(el.type === "Racial Trait" || el.rules.some((r) => (r.kind === "grant" || r.kind === "select") && r.type === "Condition")
        ? []
        : read(
            "damage resistances",
            resistanceFromText(text).map(
              (t) => ({ kind: "grant", type: "Condition", id: `ID_INTERNAL_CONDITION_DAMAGE_RESISTANCE_${t.toUpperCase()}` }) as ARule,
            ),
          )),
      ...read("half proficiency on checks", halfProficiencyFromText(text)),
      ...read("an armor class formula", armorClassFromText(el.id, el.name, text)),
      ...read("saving throw proficiency", savesFromText(text)),
      ...read(
        "speeds",
        speedFromText(text).filter(
          (r) =>
            r.kind !== "stat" ||
            !/misc$/.test(r.name) ||
            // The data's own walking bonus stands; the other speeds the same words raise it leaves out.
            !el.rules.some(
              (x) =>
                x.kind === "stat" &&
                (r.name === "innate speed:misc" ? /^(?:innate )?speed(?::misc)?$/i : /^(?:innate )?speed$/i).test(x.name),
            ),
        ),
      ),
      ...read("initiative bonuses", initiativeFromText(text)),
      ...read("bonuses to passive scores", passiveFromText(text)),
      ...read("hit points for each level", hitPointsFromText(text)),
      ...read("bonuses to checks", checkBonusFromText(text)),
      ...read("score maximums and other limits", limitsFromText(text)),
      ...read("items held at once", held ? [stat(`${held.feature}:table`, String(held.more))] : []),
    ];
    // A sense, unless the data gave the feature one already. Not a species' trait: 5e.tools states a species' senses
    // in its data, on the species itself, and the trait only describes them.
    if (el.type !== "Racial Trait" && !el.rules.some((r) => r.kind === "grant" && r.type === "Vision")) {
      const seen = sensesFromText(text);
      add.push(
        ...read("senses", [
          ...seen.senses.map((x) => ({ kind: "grant", type: "Vision", id: ids.sense(x.kind, x.range) }) as ARule),
          ...(seen.more ? [stat("darkvision:range", String(seen.more), { bonus: "darkvision range" })] : []),
        ]),
      );
    }
    const train = trainingsFromText(text);
    const asGrants = (type: string, found: (string | undefined)[]) =>
      found.filter((id): id is string => !!id).map((id) => ({ kind: "grant", type, id }) as ARule);
    const grants = [
      ...read(
        "armor training",
        asGrants(
          "Proficiency",
          train.armor.map((k) => ids.armor(k)),
        ),
      ),
      ...read(
        "weapon training",
        asGrants(
          "Proficiency",
          train.weapons.map((k) => ids.weapon(k)),
        ),
      ),
      ...read(
        "tool training",
        asGrants(
          "Proficiency",
          train.tools.map((k) => ids.tool(k)),
        ),
      ),
      ...read(
        "skill training",
        asGrants(
          "Proficiency",
          train.skills.map((k) => ids.skill(k)),
        ),
      ),
      ...read(
        "languages",
        asGrants(
          "Language",
          languagesFromText(text, languages).map((k) => ids.language(k)),
        ),
      ),
    ];
    add.push(...grants);
    if (add.length && !(has("ac:calculation") && add.some((r) => r.kind === "stat" && r.name === "ac:calculation"))) {
      el.rules = [...el.rules, ...add];
      n++;
    }
  }
  return n;
}
