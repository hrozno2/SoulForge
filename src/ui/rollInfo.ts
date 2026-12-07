/**
 * Pulls the rollable parts out of a description: attack rolls, damage and healing dice, saving throws and DCs.
 * It reads plain English text, so it finds what the usual wording says and nothing else.
 */
export interface RollInfo {
  attack?: "spell" | "weapon";
  saves: { ability: string; dc?: number }[];
  /** `upcast`: this roll's own dice for a higher slot, where the text raises two rolls by different dice (Wall of Ice). */
  damage: { expr: string; type: string; upcast?: string }[];
  healing: string[];
  /** Extra dice per slot level above the spell's own level. */
  upcast?: {
    dice: string;
    perLevel: boolean;
    /** Slot levels for each step of dice; one when left out. */
    every?: number;
    /** Set dice from a slot level on, in place of a rise by level (Elemental Weapon: 2d4 from 5th, 3d4 from 7th). */
    steps?: { from: number; dice: string }[];
  };
  /** True when the text says the damage grows at 5th, 11th and 17th level. */
  cantripScaling: boolean;
}

const ABILITIES = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];

export interface DcContext {
  spellDc?: number;
  proficiency: number;
  /** Ability modifiers by full name, lower case. */
  mods: Record<string, number>;
  /** The character's level, for dice the text raises by level ("increases to 3d6 at 6th level"). */
  level?: number;
  /** Levels in each class, by its name in lower case, for "1d10 + your fighter level". */
  classLevels?: Record<string, number>;
}

/**
 * Dice a feature's text raises at set character levels: "The damage increases to 3d6 at 6th level, 4d6 at 11th level,
 * and 5d6 at 16th level" (the 2014 Dragonborn's breath), or "when you reach character levels 5 (2d10), 11 (3d10), and
 * 17 (4d10)" (2024). A level-9 Dragonborn's breath showed its first-level 2d6.
 */
export function levelSteps(text: string): { level: number; expr: string }[] {
  const out: { level: number; expr: string }[] = [];
  const a = /increases? to ((?:\d+d\d+ at \d+(?:st|nd|rd|th) level(?:, (?:and )?| and )?)+)/i.exec(text);
  if (a) for (const m of a[1].matchAll(/(\d+d\d+) at (\d+)(?:st|nd|rd|th) level/gi)) out.push({ level: Number(m[2]), expr: m[1] });
  const b = /(?:character )?levels? ((?:\d+ \(\d+d\d+\)(?:, (?:and )?| and )?)+)/i.exec(text);
  if (b) for (const m of b[1].matchAll(/(\d+) \((\d+d\d+)\)/g)) out.push({ level: Number(m[1]), expr: m[2] });
  return out.sort((x, y) => x.level - y.level);
}

export function plain(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The DC the text names, or one worked out from "8 + your proficiency bonus + your X modifier". */
export function findDc(text: string, ctx: DcContext): number | undefined {
  const fixed = /\bDC\s*(\d{1,2})\b/i.exec(text);
  if (fixed) return Number(fixed[1]);
  const calc = /8\s*\+\s*your proficiency bonus\s*\+\s*your (\w+) modifier/i.exec(text);
  if (calc) return 8 + ctx.proficiency + (ctx.mods[calc[1].toLowerCase()] ?? 0);
  if (/your (?:spell save DC|spellcasting save DC)/i.test(text) && ctx.spellDc !== undefined) return ctx.spellDc;
  return undefined;
}

const TYPES = "acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder";
const DICE = String.raw`\d+d\d+(?:\s*\+\s*(?:\d+d\d+|\d+))*`;
const TYPE_LIST = new RegExp(`^(?:(?:${TYPES}|or|and),?\\s*)+$`, "i");
const DAMAGE_AFTER = new RegExp(`(${DICE})\\s+((?:[a-z]+,?\\s+){0,8}?)damage(?=([^.]*))`, "gi");
const DAMAGE_EQUAL = new RegExp(
  `((?:(?:${TYPES}),?\\s+(?:or\\s+)?)*)damage (?:to [a-z ]{1,24}?)?equal to\\s+(${DICE})(?:\\s*(?:\\+|plus)\\s*your\\s+(spellcasting ability modifier|[a-z]+ modifier))?`,
  "gi",
);
const DAMAGE_BASE = new RegExp(`base damage is\\s+(${DICE})`, "gi");
/** Dice a higher slot adds, in the wordings the books use; the first that matches. */
const UPCAST = [
  /(?:damage|healing)[^.]*?(?:increases?|extra)[^.]*?by\s+(\d+d\d+)[^.]*?(?:each|every)[^.]*?(?:slot(?: level)?s?|levels?) above/i,
  /(\d+d\d+)[^.]{0,60}?for (?:each|every) (?:spell )?(?:slot )?levels? above/i,
  /for each (?:spell )?slot level above[^.]*?damage[^.]*?increases by (\d+d\d+)/i,
];

export function parseRollInfo(html: string, ctx: DcContext): RollInfo {
  const text = plain(html);
  const info: RollInfo = {
    saves: [],
    damage: [],
    healing: [],
    // The damage grows with the character. A cantrip whose range grows (2024 Spare the Dying) is not scaled.
    cantripScaling: /damage increases[^.]*when you reach/i.test(text) || /when you reach (?:5th|levels? 5)[^.]*\(\d+d\d+\)/i.test(text),
  };
  if (/spell attack/i.test(text)) info.attack = "spell";
  else if (/weapon attack/i.test(text)) info.attack = "weapon";
  const dc = findDc(text, ctx);
  const seen = new Set<string>();
  // A save the creature makes. "Advantage on Dexterity saving throws" (Haste) and "a -2 penalty to AC and Dexterity
  // saving throws" (Slow) name saves in the plural and ask for none.
  for (const m of text.matchAll(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+(?:saving throw|save)(s?)(?!d)/gi)) {
    // In the plural only when the creatures make them ("must make Charisma saving throws": Bane).
    // "You make Constitution saving throws with advantage" (Guardian of Nature) asks for none either.
    if (
      m[2] &&
      (!/\bmake\s*$/i.test(text.slice(Math.max(0, m.index - 12), m.index)) ||
        /^\s*with (?:dis)?advantage/i.test(text.slice(m.index + m[0].length)))
    )
      continue;
    const a = ABILITIES.find((x) => x.toLowerCase() === m[1].toLowerCase())!;
    if (!seen.has(a)) {
      seen.add(a);
      info.saves.push({ ability: a, dc });
    }
  }
  const spellMod = ctx.spellDc === undefined ? undefined : ctx.spellDc - 8 - ctx.proficiency;
  const found: { at: number; expr: string; type: string }[] = [];
  // "8d6 fire damage", "5d8 acid, cold, fire, lightning, or thunder damage", "3d8 nonmagical bludgeoning damage",
  // "1d8 extra damage".
  for (const m of text.matchAll(DAMAGE_AFTER)) {
    const words = m[2].toLowerCase().trim().split(/\s+/).filter(Boolean);
    const extra = words.some((w) => /^(additional|extra|more)$/.test(w));
    const rest = words.filter((w) => !/^(additional|extra|more|nonmagical|magical)$/.test(w));
    if (rest.includes("of")) continue;
    // Extra dice for each slot level are what a higher slot adds, not a roll of their own.
    if (extra && /(?:slot|level)s? above|for (?:each|every)/i.test(m[3])) continue;
    const type = rest.join(" ");
    if (rest.length > 1 && !TYPE_LIST.test(type)) continue;
    found.push({ at: m.index, expr: m[1].replace(/\s+/g, ""), type });
  }
  // "Force damage equal to 1d8 plus your spellcasting ability modifier" (Spiritual Weapon, Flame Blade, Magic Stone).
  for (const m of text.matchAll(DAMAGE_EQUAL)) {
    const what = (m[3] ?? "").toLowerCase();
    const add = !what ? undefined : what.startsWith("spellcasting") ? spellMod : ctx.mods[what.split(" ")[0]];
    found.push({
      at: m.index,
      expr: m[2].replace(/\s+/g, "") + (add ? `${add > 0 ? "+" : ""}${add}` : ""),
      type: m[1].toLowerCase().trim().replace(/\s+/g, " "),
    });
  }
  // "The spell's base damage is 12d6" (Delayed Blast Fireball).
  for (const m of text.matchAll(DAMAGE_BASE)) found.push({ at: m.index, expr: m[1].replace(/\s+/g, ""), type: "" });
  const dmgSeen = new Set<string>();
  for (const f of found.sort((x, y) => x.at - y.at)) {
    const key = `${f.expr}|${f.type}`;
    if (dmgSeen.has(key)) continue;
    dmgSeen.add(key);
    info.damage.push({ expr: f.expr, type: f.type });
  }
  // The dice the text raises by character level replace the first-level dice of the same size.
  const steps = levelSteps(text);
  if (steps.length && ctx.level !== undefined) {
    const now = [...steps].reverse().find((x) => x.level <= ctx.level!);
    const size = /d\d+/.exec(steps[0].expr)?.[0];
    const stepExprs = new Set(steps.map((x) => x.expr));
    // The steps themselves are named in the text as damage ("3d6 at 6th level"): they are not rolls of their own.
    info.damage = info.damage.filter(
      (d, i) => i === info.damage.findIndex((x) => x.expr.endsWith(size ?? "?") && !stepExprs.has(x.expr)) || !stepExprs.has(d.expr),
    );
    const first = info.damage.find((d) => size && new RegExp(`^\\d+${size}$`).test(d.expr));
    if (now && first) first.expr = now.expr;
    // The steps are applied: a cantrip whose text lists them ("levels 5 (2d10), 11 (3d10)") is not scaled a second time.
    info.cantripScaling = false;
  }
  // The dice, and what the text adds to them: "1d8 + your spellcasting ability modifier" (2014), "2d8 plus your
  // spellcasting ability modifier" (2024), "1d10 + your fighter level". Left off when it cannot be worked out here.
  for (const m of text.matchAll(
    /(?:regains?|restores?|heals?|hit points equal to|gains?)\s+(?:a number of hit points equal to\s+|(?:temporary )?hit points equal to\s+)?(\d+d\d+(?:\s*\+\s*\d+)?)(?:\s*(?:\+|plus)\s*your\s+(spellcasting ability modifier|[a-z]+ modifier|[a-z]+ level))?/gi,
  )) {
    const what = (m[2] ?? "").toLowerCase();
    const word = what.split(" ")[0];
    const add = !what
      ? undefined
      : what.startsWith("spellcasting")
        ? spellMod
        : what.endsWith("modifier")
          ? ctx.mods[word]
          : ctx.classLevels?.[word];
    info.healing.push(m[1].replace(/\s+/g, "") + (add ? `${add > 0 ? "+" : ""}${add}` : ""));
  }
  for (const re of UPCAST) {
    const up = re.exec(text);
    if (!up) continue;
    // "for every two slot levels above 2nd" (2014 Spiritual Weapon, Flame Blade, Spirit Shroud).
    info.upcast = { dice: up[1], perLevel: true, ...(/every two (?:spell )?(?:slot )?levels/i.test(up[0]) ? { every: 2 } : {}) };
    // Two rolls raised apart in one sentence ("the damage the wall deals when it appears increases by 2d6, and the
    // damage from passing through the sheet of frigid air increases by 1d6": Wall of Ice; Bigby's Hand's fist and
    // grasp): each goes, in the text's order, to the next roll of its die size.
    const each = [...up[0].matchAll(/increases by (\d+d(\d+))/gi)];
    if (each.length > 1)
      for (const e of each) {
        const d = info.damage.find((x) => !x.upcast && new RegExp(`^\\d+d${e[2]}(?!\\d)`).test(x.expr));
        if (d) d.upcast = e[1];
      }
    break;
  }
  // Set steps: "a spell slot of 5th or 6th level ... the extra damage increases to 2d4. ... a spell slot of 7th level
  // or higher ... increases to 3d4" (Elemental Weapon; 2024: "a level 5–6 spell slot", "a level 7+ spell slot").
  if (!info.upcast) {
    const steps = [
      ...text.matchAll(/(?:spell slot of (\d)(?:st|nd|rd|th)|level (\d)(?:[–-]\d|\+)? spell slot)[^.]*?damage increases to (\d+d\d+)/gi),
    ].map((m) => ({ from: Number(m[1] ?? m[2]), dice: m[3] }));
    if (steps.length) info.upcast = { dice: steps[0].dice, perLevel: false, steps };
  }
  return info;
}

/** What a higher slot adds to one damage roll: its own dice where the text names them, else the spell's. */
export function upcastOf(info: RollInfo, d: { upcast?: string }): RollInfo["upcast"] {
  return d.upcast && info.upcast ? { ...info.upcast, dice: d.upcast } : info.upcast;
}

/** Applies cantrip tiers and slot upcasting to a dice expression. */
export function scaleDamage(
  expr: string,
  o: {
    cantrip: boolean;
    cantripScaling: boolean;
    characterLevel: number;
    castLevel: number;
    spellLevel: number;
    upcast?: RollInfo["upcast"];
  },
): string {
  const m = /^(\d+)d(\d+)(.*)$/.exec(expr);
  if (!m) return expr;
  let count = Number(m[1]);
  if (o.cantrip && o.cantripScaling)
    count *= 1 + (o.characterLevel >= 5 ? 1 : 0) + (o.characterLevel >= 11 ? 1 : 0) + (o.characterLevel >= 17 ? 1 : 0);
  let rest = m[3];
  if (!o.cantrip && o.upcast?.steps) {
    const at = o.upcast.steps.filter((x) => o.castLevel >= x.from).pop();
    const u = at ? /^(\d+)d(\d+)$/.exec(at.dice) : null;
    if (u && u[2] === m[2]) count = Number(u[1]);
  } else if (!o.cantrip && o.upcast && o.castLevel > o.spellLevel) {
    const steps = Math.floor((o.castLevel - o.spellLevel) / (o.upcast.every ?? 1));
    const u = /^(\d+)d(\d+)$/.exec(o.upcast.dice);
    if (u && u[2] === m[2]) count += Number(u[1]) * steps;
    // Dice of another size go to their own term: Chaos Bolt's 2d8 + 1d6 gains a d6 for each level.
    else if (u)
      rest = rest.replace(new RegExp(`\\+(\\d+)d${u[2]}(?!\\d)`), (_, n: string) => `+${Number(n) + Number(u[1]) * steps}d${u[2]}`);
  }
  return `${count}d${m[2]}${rest}`;
}
