/**
 * A beast form worked out for the character (A2.6): what a druid in Wild Shape, a creature under Polymorph, or a
 * companion actually has, from the beast's stat block and the character.
 * - Wild Shape, 2014 rules (PHB): the beast's Strength, Dexterity and Constitution, hit points and AC; the character's
 *   Intelligence, Wisdom and Charisma; every skill and save the character is proficient in keeps the better bonus.
 * - Wild Shape, 2024 rules (PHB 2024): as above, but the character keeps their own hit points and gains temporary hit
 *   points equal to their druid level; Circle of the Moon (Circle Forms): AC is at least 13 + the Wisdom modifier,
 *   and three times the druid level in temporary hit points.
 * - Polymorph: the beast's statistics entirely, mental ones too.
 * - A companion: the beast's own block, with what the character's features add ("companion:" statistics).
 */
import type { AElement } from "./types";
import type { Resolved } from "./engine";
import { isModern } from "./edition";
import { buildSheet } from "./sheet";
import { challenge } from "../engine/wildShape";

export type FormKind = "wild shape" | "polymorph" | "companion";
const ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const;
type Ability = (typeof ABILITIES)[number];

export interface FormBlock {
  name: string;
  kind: FormKind;
  rules: "2014" | "2024";
  ac: number;
  hp: number;
  tempHp: number;
  speed: string;
  abilities: Record<Ability, number>;
  saves: Record<Ability, number>;
  skills: { name: string; bonus: number }[];
  /** How each number came about, for the card. */
  notes: string[];
}

const mod = (score: number) => Math.floor((score - 10) / 2);
const num = (v: string | undefined) => Number(/-?\d+/.exec(v ?? "")?.[0] ?? 0);

const WORDS: Record<string, number> = {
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
  twice: 2,
};

/**
 * A companion's AC or hit points written as a formula over the character ("5 + five times your Ranger level",
 * "13 + your Wisdom modifier", "equal to five times your level in this class + your Intelligence modifier",
 * "14 + PB", "the dancing item's Constitution modifier + ..."), worked out; undefined when it is not one.
 * "This class" is the class the companion comes from (else the character's first).
 */
export function companionFormula(text: string | undefined, r: Resolved, beast: AElement, fromClass?: string): number | undefined {
  if (!text || !/\byour\b|\bPB\b/i.test(text)) return undefined;
  const sh = buildSheet(r);
  const levelOf = (name?: string) => {
    if (!name || /^this class$/i.test(name))
      return r.character.classes.find((c) => c.classId === fromClass)?.level ?? r.character.classes[0]?.level ?? 0;
    return r.character.classes.find((c) => (r.reg.get(c.classId)?.name ?? "").toLowerCase() === name.toLowerCase())?.level ?? 0;
  };
  const body = text
    .replace(/\([^)]*\)/g, " ")
    .replace(/^\s*equal(?: to)?\s*/i, "")
    .replace(/[’]/g, "'");
  let total = 0;
  for (const raw of body
    .split("+")
    .map((t) => t.trim())
    .filter(Boolean)) {
    const t = raw.toLowerCase();
    let m: RegExpExecArray | null;
    if ((m = /^(\d+)$/.exec(t))) total += Number(m[1]);
    else if (t === "pb") total += sh.proficiency;
    else if ((m = /^(\w+) times your (?:(\w+) level|level in (this class))$/.exec(t)))
      total += (WORDS[m[1]] ?? (Number(m[1]) || 0)) * levelOf(m[2] ?? m[3]);
    else if ((m = /^your (?:(\w+) level|level in (this class))$/.exec(t))) total += levelOf(m[1] ?? m[2]);
    else if ((m = /^your (\w+) modifier$/.exec(t))) total += sh.abilities.find((a) => a.id === m![1])?.mod ?? 0;
    else if ((m = /^the .+'s (\w+) modifier$/.exec(t))) total += mod(num(beast.setters[m[1]]?.value) || 10);
    else return undefined; // a part not understood: the stat block's own number stays
  }
  return total;
}

/** Whether the character has Wild Shape (the Druid's feature, or anything else that carries its name). */
export const hasWildShape = (r: Resolved): boolean => r.active.some((a) => /\bwild shape\b/i.test(a.el.name));

/**
 * What the druid's Wild Shape allows at this level, and where a creature is over it: the challenge rating and the
 * flying and swimming speeds of the Beast Shapes tables, with Circle of the Moon's own limit (the statistics
 * engine/wildShape.ts sets), a beast (or, for a 2014 Circle of the Moon druid of 10th level, one of the four elementals,
 * for two uses), and in the 2024 rules one of the known forms once any is picked. Advice, never a lock: the DM may
 * allow more. Undefined without the druid's feature.
 */
export function wildShapeLimits(r: Resolved, beast?: AElement): { text: string; over: string[]; uses: number } | undefined {
  const cap = r.stats.get("wild shape:cap8") / 8;
  if (!(cap > 0)) return undefined;
  const fly = r.stats.get("wild shape:fly") > 0,
    swim = r.stats.get("wild shape:swim") > 0;
  const shown = cap >= 1 ? String(cap) : `1/${Math.round(1 / cap)}`;
  const text = `Your Wild Shape: a beast of CR ${shown} or lower${!fly && !swim ? ", no flying or swimming speed" : !fly ? ", no flying speed" : ""}.`;
  if (!beast) return { text, over: [], uses: 1 };
  const elemental =
    /^(air|earth|fire|water) elemental$/i.test(beast.name) && r.active.some((a) => /^elemental wild shape$/i.test(a.el.name));
  if (elemental) return { text, over: [], uses: 2 };
  const over: string[] = [];
  const type = beast.setters.type?.value ?? "",
    speed = beast.setters.speed?.value ?? "",
    cr = challenge(beast);
  if (type && !/beast/i.test(type)) over.push(`it is not a beast (${type.toLowerCase()})`);
  if (cr !== undefined && cr > cap) over.push(`its challenge rating is ${String(beast.setters.challenge?.value).split(" ")[0]}`);
  if (!fly && /\bfly\b/i.test(speed)) over.push("it has a flying speed");
  if (!swim && /\bswim\b/i.test(speed)) over.push("it has a swimming speed");
  const known = knownForms(r);
  const druid = r.character.classes.map((c) => r.reg.get(c.classId)).find((e) => e?.name === "Druid");
  if (isModern(druid) && known.length && !known.some((k) => k.id === beast.id)) over.push("it is not one of your known forms");
  return { text, over, uses: 1 };
}

/** The beasts picked as Wild Shape forms on Build. */
export const knownForms = (r: Resolved): AElement[] =>
  r.slots
    .filter((s) => s.rule.type === "Companion" && /^Wild Shape forms/.test(s.rule.name))
    .flatMap((s) => s.chosen)
    .flatMap((id) => r.reg.get(id) ?? []);

/**
 * What a stat block lists as its proficient skills or saving throws: "Perception +3, Stealth +4", "Dex +1 plus PB",
 * "Perception +0 plus PB × 2", with the Proficiency Bonus of the one the creature belongs to in place of PB.
 */
export function statBlockBonuses(line: string | undefined, proficiency: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const part of (line ?? "").split(/[,;]/)) {
    const m = /^\s*([a-z][a-z' ]*?)\s*([+\-−–]\s*\d+)(.*)$/i.exec(part);
    if (!m) continue;
    let total = Number(m[2].replace(/[−–]/, "-").replace(/\s+/g, ""));
    for (const p of m[3].matchAll(/(?:plus|\+)\s*(?:PB|(?:your )?proficiency bonus)(?:\s*[×x*]\s*(\d+))?/gi))
      total += proficiency * Number(p[1] ?? 1);
    out.set(m[1].toLowerCase(), total);
  }
  return out;
}

/** What a rule of a worn thing adds to in a form as well: the armor class, saving throws and skills. */
const WORN_BONUS = /^ac(?::misc)?$|\bsav(?:e|ing throws?)\b|^saves?(?::|$)/i;

export function formStats(r: Resolved, beast: AElement, kind: FormKind): FormBlock {
  const sh = buildSheet(r);
  const set = beast.setters;
  const druidClass = r.character.classes.map((c) => r.reg.get(c.classId)).find((e) => e?.name === "Druid");
  const druidLevel = r.character.classes.find((c) => r.reg.get(c.classId)?.name === "Druid")?.level ?? 0;
  const rules: "2014" | "2024" = druidClass ? (isModern(druidClass) ? "2024" : "2014") : "2024";
  const moon = r.active.some((a) => a.el.type === "Archetype" && /circle of the moon/i.test(a.el.name));
  const notes: string[] = [];
  const beastScore = (a: Ability) => num(set[a]?.value) || 10;
  const own = (a: Ability) => sh.abilities.find((x) => x.id === a)!;
  const keepsMind = kind === "wild shape";
  const abilities = Object.fromEntries(
    ABILITIES.map((a) => [a, keepsMind && /^(intelligence|wisdom|charisma)$/.test(a) ? own(a).score : beastScore(a)]),
  ) as Record<Ability, number>;
  if (keepsMind) notes.push("Intelligence, Wisdom and Charisma are yours.");

  // Saves and skills. A polymorphed creature or a companion has its stat block's and nothing else. In Wild Shape the
  // character keeps their features and proficiencies "in addition to gaining those of the creature" (PHB 2014 p.67, PHB
  // 2024): the form's ability modifier with everything the character has beyond their own (proficiency, expertise, an
  // aura, Jack of All Trades), and their Proficiency Bonus on what only the creature is proficient in; or the stat
  // block's number where that is higher. Only what the druid was proficient in counted before, so the aura was lost on
  // four saves of six, and the wolf's own Stealth on 5e.tools content (review 2026-12-28).
  const beastSkills = statBlockBonuses(set.skills?.value, sh.proficiency);
  const beastSaves = new Map(
    [...statBlockBonuses(set.saves?.value, sh.proficiency)].map(([k, v]) => [ABILITIES.find((a) => a.startsWith(k.slice(0, 3))) ?? k, v]),
  );
  // What a form can neither hold nor wear (a Staff of Power, a Luck Blade, armor) gives it nothing, on a saving throw as
  // little as on the armor class below.
  const held = new Set(
    r.character.inventory.filter((i) => i.equipped && i.id && /^(?:Armor|Weapon)$/.test(r.reg.get(i.id)?.type ?? "")).map((i) => i.id!),
  );
  const fromHeld = (stat: string) =>
    r.stats
      .parts(stat)
      .filter((p) => p.fromId && held.has(p.fromId))
      .reduce((t, p) => t + p.value, 0);
  // "While in a Wild Shape form, you gain the following benefits... You can add your Wisdom modifier to your
  // Constitution saving throws" (the 2024 Circle of the Moon, level 6): a save the feature adds to in a form alone.
  const formSaves = new Map<string, number>();
  if (keepsMind)
    for (const el of new Set(r.active.map((x) => x.el))) {
      const text = el.description
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const m = /^while in a wild shape form, you gain the following\b.*\badd your (\w+) modifier to your (\w+) saving throws/i.exec(text);
      const [from, to] = [m?.[1], m?.[2]].map((x) => ABILITIES.find((a) => a === x?.toLowerCase()));
      if (from && to) formSaves.set(to, mod(abilities[from]));
    }
  // The 2014 Beast Master's beast: "Add your proficiency bonus to the beast's AC, attack rolls, and damage rolls, as well
  // as to any saving throws and skills it is proficient in" (PHB p.93), on the companion chosen for that feature.
  const trainer =
    kind === "companion"
      ? r.slots.find(
          (s) =>
            s.rule.type === "Companion" &&
            s.chosen.includes(beast.id) &&
            /\badd your proficiency bonus to the beast's ac\b[^.]*\bany saving throws and skills it is proficient in\b/i.test(
              s.owner.description
                .replace(/<[^>]+>/g, " ")
                .replace(/’/g, "'")
                .replace(/\s+/g, " "),
            ),
        )?.owner
      : undefined;
  if (trainer) for (const line of [beastSkills, beastSaves]) for (const [k, v] of line) line.set(k, v + sh.proficiency);
  const inForm = (a: Ability, mine: { bonus: number; trained: boolean; half: number }, listed: number | undefined, stated: number) => {
    if (!keepsMind) return stated;
    const gained = listed !== undefined && !mine.trained ? sh.proficiency - mine.half : 0;
    return Math.max(stated, mod(abilities[a]) + mine.bonus - own(a).mod + gained);
  };
  const saves = Object.fromEntries(
    ABILITIES.map((a) => {
      const listed = beastSaves.get(a);
      // The 2024 rule compares with the stat block's modifier, which lists every save; the 2014 one with a proficiency's.
      const stated = listed ?? mod(keepsMind && rules === "2024" ? beastScore(a) : abilities[a]);
      return [
        a,
        inForm(
          a,
          { bonus: own(a).save - fromHeld(`${a}:save:misc`) + (formSaves.get(a) ?? 0), trained: own(a).saveProficient, half: 0 },
          listed,
          stated,
        ),
      ];
    }),
  ) as Record<Ability, number>;
  const skills = sh.skills.map((s) => {
    const a = s.ability as Ability;
    const listed = beastSkills.get(s.name.toLowerCase());
    // Half the proficiency bonus stands in only where there is no proficiency: it goes when the form gives one.
    const half = r.stats
      .contributions(`${s.name.toLowerCase()}:misc`)
      .filter((c) => /^proficiency:half/.test(c.value.trim().toLowerCase()))
      .reduce((t, c) => Math.max(t, r.stats.get(c.value.trim())), 0);
    return {
      name: s.name,
      bonus: inForm(
        a,
        { bonus: s.bonus - fromHeld(`${s.name.toLowerCase()}:misc`), trained: s.level !== "none", half },
        listed,
        listed ?? mod(abilities[a] ?? 10),
      ),
    };
  });
  // Worn things: "you choose whether your equipment falls to the ground, merges into your new form, or is worn by it"
  // (both books). They count as worn, on every number alike, and the note says what changes if they merge.
  const skillBonuses = new Set(sh.skills.map((k) => `${k.name.toLowerCase()}:misc`));
  const worn = keepsMind
    ? r.character.inventory
        .filter((i) => i.equipped && i.id)
        .map((i) => r.reg.get(i.id)!)
        .filter((e) => e && e.type !== "Armor" && e.type !== "Weapon" && r.active.some((a) => a.el.id === e.id))
        .filter((e) => e.rules.some((x) => x.kind === "stat" && (WORN_BONUS.test(x.name) || skillBonuses.has(x.name))))
    : [];
  const wornAc = r.stats
    .parts("ac:misc")
    .filter((p) => worn.some((e) => e.id === p.fromId))
    .reduce((t, p) => t + p.value, 0);
  if (keepsMind) notes.push("Your proficiencies and features add to the form's ability modifiers.");
  if (worn.length)
    notes.push(
      `${[...new Set(worn.map((e) => e.name))].join(", ")} counted as worn by the form; if it falls or merges with you, its bonuses do not apply.`,
    );

  let ac = num(set.ac?.value);
  let hp = num(set.hp?.value);
  let tempHp = 0;
  if (kind === "wild shape" && rules === "2024") {
    hp = sh.hp;
    tempHp = druidLevel * (moon ? 3 : 1);
    notes.push(`You keep your hit points and gain ${tempHp} temporary hit points (${moon ? "three times " : ""}your druid level).`);
    if (moon) {
      const moonAc = 13 + mod(abilities.wisdom);
      if (moonAc > ac) {
        ac = moonAc;
        notes.push("AC 13 + your Wisdom modifier (Circle Forms).");
      }
    }
  } else if (kind === "wild shape") notes.push("The beast's hit points; when they run out you return to your own.");
  ac += wornAc;
  if (kind === "companion") {
    // Formulas over the character ("5 + five times your Ranger level"), from the class the companion comes from.
    const root = r.active.find((a) => a.el.id === beast.id)?.root ?? "";
    const fromClass = root.startsWith("class:") ? root.slice(6) : undefined;
    const fac = companionFormula(set.ac?.value, r, beast, fromClass),
      fhp = companionFormula(set.hp?.value, r, beast, fromClass);
    if (fac !== undefined) {
      ac = fac;
      notes.push(`AC ${set.ac?.value?.replace(/\s*\(.*\)\s*/g, " ").trim()}.`);
    }
    if (fhp !== undefined) {
      hp = fhp;
      notes.push(`Hit points ${set.hp?.value?.replace(/\s*\(.*\)\s*/g, " ").trim()}.`);
    }
    if (trainer) {
      // Aurora's copy of the feature says so in a statistic of its own, counted below.
      if (!trainer.rules.some((x) => x.kind === "stat" && x.name.toLowerCase() === "companion:ac")) ac += sh.proficiency;
      const ranger = r.character.classes.find((c) => r.reg.get(c.classId)?.name === "Ranger")?.level ?? 0;
      // "Its hit point maximum equals its normal maximum or four times your ranger level, whichever is higher."
      hp = Math.max(hp, 4 * ranger);
      notes.push(`${trainer.name}: your proficiency bonus on its armor class, attack and damage rolls, and proficient skills and saves.`);
    }
    // Aurora's companion statistics are the companion's own numbers worked out with the character's (the Steel
    // Defender's "2 + your Intelligence modifier + five times your artificer level"), not bonuses on top. They share
    // one name, so they are this companion's only when it is the character's only one; otherwise the stat block.
    // A companion whose own rules set none (5e.tools' creatures, the Echo) takes them as bonuses on its stat block: the
    // 2014 Improved Defender's +2 made a 5e.tools Steel Defender's AC 2 (found 2026-11-17).
    const only = r.active.filter((a) => a.el.type === "Companion").map((a) => a.el.id);
    const owns = (n: string) => beast.rules.some((x) => x.kind === "stat" && x.name.toLowerCase() === n);
    if (only.length === 1 && only[0] === beast.id) {
      const cac = r.stats.get("companion:ac"),
        chp = r.stats.get("companion:hp:max");
      if (!owns("companion:ac")) {
        if (cac) {
          ac += cac;
          notes.push(`AC ${cac > 0 ? "+" : ""}${cac} from your features.`);
        }
      } else if (cac > 0 && cac !== ac) {
        ac = cac;
        notes.push("AC worked out with your statistics.");
      }
      if (!owns("companion:hp:max")) {
        if (chp) hp += chp;
      } else if (chp > 0) {
        if (chp !== hp) notes.push("Hit points worked out with your level and statistics.");
        hp = chp;
      }
    } else if (only.includes(beast.id)) {
      // Several companions share the statistics: a bonus is this one's when the feature giving it names it (Improved
      // Defender's "+2 bonus to Armor Class" for the Steel Defender beside a Homunculus Servant).
      const named = new RegExp(`\\b${beast.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const bonus = r.stats
        .contributions("companion:ac")
        .filter(
          (c) =>
            c.bonus !== "base" && r.active.some((a) => a.el.type !== "Companion" && a.el.name === c.from && named.test(a.el.description)),
        )
        .reduce((t, c) => t + (Number(c.value) || 0), 0);
      if (bonus) {
        ac += bonus;
        notes.push(`AC ${bonus > 0 ? "+" : ""}${bonus} from your features.`);
      }
    }
  }
  return { name: beast.name, kind, rules, ac, hp, tempHp, speed: set.speed?.value ?? "", abilities, saves, skills, notes };
}
