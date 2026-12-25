/**
 * Hit point rolls: which die each character level uses, setting a roll with a record of who made it, the hit point
 * calculation level by level, and a check of the rolls Soul Forge made (are they in range, and is their average what
 * the dice should give).
 */
import type { Character } from "./character";
import { hitDieOf } from "./engine";
import type { ARegistry } from "./registry";

/** The hit die of a character level (1 to total), by the classes in the order they were taken. */
export function dieForLevel(ch: Character, reg: ARegistry, n: number): number {
  let left = n;
  for (const c of ch.classes) {
    if (left <= c.level) return hitDieOf(reg.get(c.classId));
    left -= c.level;
  }
  return 0;
}

/** The character level a class's last level is, by the classes in the order they were taken; 0 without the class. */
export function lastLevelOf(ch: Pick<Character, "classes">, classId: string): number {
  let n = 0;
  for (const c of ch.classes) {
    n += c.level;
    if (c.classId === classId) return n;
  }
  return 0;
}

/**
 * The character with other classes or class levels, each hit point roll still on the class level it was made for. The
 * rolls are kept by character level, counted through the classes in their order, so a level more in the first of two
 * classes put every roll of the second on the wrong die (full check 2026-12-25). Every change of the classes goes
 * through here. A class put in another's place keeps the rolls there; the rules check names one its die cannot give.
 */
export function withClasses(c: Character, classes: Character["classes"]): Character {
  const next = { ...c, classes };
  if (!Object.keys(c.hpRolls ?? {}).length) return next;
  const starts = (list: Character["classes"]) => {
    let n = 0;
    return list.map((k) => ({ ...k, from: (n += k.level) - k.level }));
  };
  const old = starts(c.classes);
  const hpRolls: Character["hpRolls"] = {};
  const hpRollLog: NonNullable<Character["hpRollLog"]> = {};
  starts(classes).forEach((k, i) => {
    const swapped = old[i] && !classes.some((x) => x.classId === old[i].classId) ? old[i] : undefined;
    const was = old.find((o) => o.classId === k.classId) ?? swapped;
    if (!was) return;
    for (let l = 1; l <= Math.min(k.level, was.level); l++) {
      const from = String(was.from + l);
      const to = k.from + l;
      // The character's first level is always the die's maximum.
      if (to === 1 || c.hpRolls[from] === undefined) continue;
      hpRolls[String(to)] = c.hpRolls[from];
      if (c.hpRollLog?.[from]) hpRollLog[String(to)] = c.hpRollLog[from];
    }
  });
  return { ...next, hpRolls, hpRollLog };
}

/** The character with a roll set for a level (or removed, with no value), and the record of who made it. */
export function withHpRoll(
  c: Character,
  level: number,
  value: number | undefined,
  by: "app" | "player",
  die: number,
  at = Date.now(),
): Character {
  const key = String(level);
  const rolls = { ...c.hpRolls };
  const log = { ...(c.hpRollLog ?? {}) };
  if (!value) {
    delete rolls[key];
    delete log[key];
    return { ...c, hpRolls: rolls, hpRollLog: log };
  }
  const v = Math.min(die, Math.max(1, Math.round(value)));
  rolls[key] = v;
  log[key] = { value: v, die, by, at };
  return { ...c, hpMode: "roll", hpRolls: rolls, hpRollLog: log };
}

export interface HpLine {
  level: number;
  className: string;
  die: number;
  /** What the die gave: the maximum at level 1, a roll, or the fixed average. */
  value: number;
  how: "maximum" | "rolled by Soul Forge" | "entered by you" | "average";
  con: number;
}

/** The hit points level by level, as the engine counts them (src/aurora/engine.ts baseHitPoints). */
export function hpBreakdown(ch: Character, reg: ARegistry, conMod: number): HpLine[] {
  const out: HpLine[] = [];
  let n = 0;
  for (const c of ch.classes) {
    const cls = reg.get(c.classId);
    const die = hitDieOf(cls);
    for (let i = 0; i < c.level; i++) {
      n++;
      const roll = ch.hpMode === "roll" ? ch.hpRolls[String(n)] : undefined;
      const by = ch.hpRollLog?.[String(n)]?.by;
      out.push(
        n === 1
          ? { level: n, className: cls?.name ?? "", die, value: die, how: "maximum", con: conMod }
          : roll !== undefined
            ? {
                level: n,
                className: cls?.name ?? "",
                die,
                value: roll,
                how: by === "app" ? "rolled by Soul Forge" : "entered by you",
                con: conMod,
              }
            : { level: n, className: cls?.name ?? "", die, value: Math.floor(die / 2) + 1, how: "average", con: conMod },
      );
    }
  }
  return out;
}

export interface RollAudit {
  /** Rolls Soul Forge made. */
  count: number;
  /** Their average, and what the same dice average in theory ((die + 1) / 2 each). */
  mean: number;
  expected: number;
  /** Rolls outside 1 to the die's size (should be none). */
  outOfRange: number;
  /** How often each face came up, per die size: faces[die][face - 1]. */
  faces: Record<number, number[]>;
}

/** A check of the rolls Soul Forge made for one or more characters. */
export function rollAudit(chars: Character[]): RollAudit {
  let count = 0,
    sum = 0,
    exp = 0,
    outOfRange = 0;
  const faces: Record<number, number[]> = {};
  for (const ch of chars)
    for (const r of Object.values(ch.hpRollLog ?? {})) {
      if (r?.by !== "app" || !r.die) continue;
      count++;
      sum += r.value;
      exp += (r.die + 1) / 2;
      if (r.value < 1 || r.value > r.die || !Number.isInteger(r.value)) {
        outOfRange++;
        continue;
      }
      (faces[r.die] ??= Array.from({ length: r.die }, () => 0))[r.value - 1]++;
    }
  return { count, mean: count ? sum / count : 0, expected: count ? exp / count : 0, outOfRange, faces };
}
