/** What the standard conditions do to d20 rolls, so rolls can apply them and say so. */
export type RollKind = "attack" | "check" | "save" | "damage" | "other";

export const CONDITIONS = [
  "Blinded",
  "Charmed",
  "Deafened",
  "Frightened",
  "Grappled",
  "Incapacitated",
  "Invisible",
  "Paralyzed",
  "Petrified",
  "Poisoned",
  "Prone",
  "Restrained",
  "Stunned",
  "Unconscious",
];

export const MAX_EXHAUSTION = 6;

/** A short reminder of each condition's effect, shown next to it. */
export const CONDITION_TEXT: Record<string, string> = {
  Blinded: "Your attacks have disadvantage; attacks against you have advantage; you fail checks that need sight.",
  Charmed: "You cannot attack or target the charmer with harmful effects.",
  Deafened: "You fail checks that need hearing.",
  Frightened: "Disadvantage on attacks and ability checks while the source is in sight.",
  Grappled: "Your speed is 0. Disadvantage on attacks against anyone but the grappler.",
  Incapacitated: "You cannot take actions or reactions.",
  Invisible: "Advantage on your attacks; attacks against you have disadvantage.",
  Paralyzed: "Incapacitated. You fail Strength and Dexterity saves. Attacks against you have advantage.",
  Petrified: "Incapacitated. You fail Strength and Dexterity saves. Resistance to all damage.",
  Poisoned: "Disadvantage on attack rolls and ability checks.",
  Prone: "Disadvantage on your attacks. Melee attacks against you have advantage, ranged have disadvantage.",
  Restrained: "Speed 0. Disadvantage on your attacks and Dexterity saves. Attacks against you have advantage.",
  Stunned: "Incapacitated. You fail Strength and Dexterity saves. Attacks against you have advantage.",
  Unconscious: "Incapacitated and prone. You fail Strength and Dexterity saves. Attacks against you have advantage.",
};

/** Which rule books a character plays by: its first class's (as the long rest's hit dice already are). */
export type RulesEdition = "2014" | "2024";

/**
 * A condition's reminder under the character's rules. Grappled differs: in 2014 it is speed 0 and nothing else (PHB
 * 2014 p.290); the disadvantage on attacks against anyone but the grappler is the 2024 rule.
 */
export function conditionText(name: string, rules: RulesEdition = "2024"): string {
  if (rules === "2014" && name === "Grappled") return "Your speed is 0.";
  return CONDITION_TEXT[name] ?? "";
}

/**
 * What exhaustion does at a level, in words. 2024 (PHB 2024, Rules Glossary): each level takes 2 off D20 Tests and 5
 * feet off Speed; level 6 is death. 2014 (PHB 2014 p.291), cumulative: 1 disadvantage on ability checks, 2 speed
 * halved, 3 disadvantage on attack rolls and saving throws, 4 hit point maximum halved, 5 speed 0, 6 death. Every
 * character had the 2024 rule before (audit 2026-12-24).
 */
export function exhaustionText(level: number, rules: RulesEdition = "2024"): string {
  if (level >= MAX_EXHAUSTION) return "Level 6 is death.";
  if (rules === "2014") {
    if (level <= 0) return "None. Level 1 gives disadvantage on ability checks; each further level adds a worse effect.";
    return [
      "Disadvantage on ability checks",
      level >= 5 ? "speed 0" : level >= 2 ? "speed halved" : "",
      level >= 3 ? "disadvantage on attack rolls and saving throws" : "",
      level >= 4 ? "hit point maximum halved" : "",
    ]
      .filter(Boolean)
      .join(", ")
      .concat(".");
  }
  return level <= 0
    ? "None. Each level takes 2 off d20 tests and 5 feet off speed."
    : `−${2 * level} on d20 tests, −${5 * level} feet of speed.`;
}

export interface RollEffect {
  mode: "adv" | "dis" | "none";
  /** Flat penalty from exhaustion, negative or zero. */
  penalty: number;
  notes: string[];
  /** Set when the roll is an automatic failure, such as a Dexterity save while paralyzed. */
  autoFail?: string;
}

const ATTACK_DIS = ["Blinded", "Frightened", "Poisoned", "Prone", "Restrained"];
const CHECK_DIS = ["Frightened", "Poisoned"];
const FAIL_SAVES = ["Paralyzed", "Petrified", "Stunned", "Unconscious"];
const INCAPACITATED = ["Incapacitated", "Paralyzed", "Petrified", "Stunned", "Unconscious"];

/** Combines several sources: any advantage and any disadvantage cancel out, however many there are. */
export function combine(adv: number, dis: number): "adv" | "dis" | "none" {
  if (adv > 0 && dis > 0) return "none";
  return adv > 0 ? "adv" : dis > 0 ? "dis" : "none";
}

export function effectsFor(
  kind: RollKind,
  ability: string | undefined,
  conditions: readonly string[],
  exhaustion: number,
  rules: RulesEdition = "2024",
): RollEffect {
  const out: RollEffect = { mode: "none", penalty: 0, notes: [] };
  if (kind !== "attack" && kind !== "check" && kind !== "save") return out;
  const has = (c: string) => conditions.includes(c);
  let adv = 0;
  let dis = 0;
  const why: string[] = [];
  if (kind === "attack") {
    for (const c of ATTACK_DIS)
      if (has(c)) {
        dis++;
        why.push(`${c}: disadvantage`);
      }
    if (has("Invisible")) {
      adv++;
      why.push("Invisible: advantage");
    }
    if (has("Grappled") && rules !== "2014") why.push("Grappled: disadvantage unless you attack the grappler");
    if (has("Charmed")) why.push("Charmed: you cannot attack the charmer");
  } else if (kind === "check") {
    for (const c of CHECK_DIS)
      if (has(c)) {
        dis++;
        why.push(`${c}: disadvantage`);
      }
    if (has("Blinded")) why.push("Blinded: fails checks that need sight");
    if (has("Deafened")) why.push("Deafened: fails checks that need hearing");
  } else {
    if (has("Restrained") && ability === "dexterity") {
      dis++;
      why.push("Restrained: disadvantage");
    }
    const bad = FAIL_SAVES.find(has);
    if (bad && (ability === "strength" || ability === "dexterity"))
      out.autoFail = `${bad}: automatically fails ${ability === "strength" ? "Strength" : "Dexterity"} saves`;
  }
  if (INCAPACITATED.some(has) && kind === "attack") why.push("Incapacitated: you cannot take actions");
  if (exhaustion > 0 && rules === "2014") {
    // PHB 2014 p.291: disadvantage on ability checks from level 1, on attack rolls and saving throws from level 3; no
    // number is taken off the roll.
    if (kind === "check" || exhaustion >= 3) {
      dis++;
      why.push(`Exhaustion ${exhaustion}: disadvantage`);
    }
  } else if (exhaustion > 0) {
    out.penalty = -2 * exhaustion;
    why.push(`Exhaustion ${exhaustion}: ${out.penalty}`);
  }
  out.mode = combine(adv, dis);
  if (adv > 0 && dis > 0) why.push("Advantage and disadvantage cancel out");
  out.notes = why;
  return out;
}

/**
 * A speed (walking or any other) after exhaustion, never below zero: 5 feet less per level (2024), or halved from
 * level 2 and 0 from level 5 (2014).
 */
export const speedAfterExhaustion = (speed: number, exhaustion: number, rules: RulesEdition = "2024"): number =>
  rules === "2014" ? (exhaustion >= 5 ? 0 : exhaustion >= 2 ? Math.floor(speed / 2) : speed) : Math.max(0, speed - 5 * exhaustion);
