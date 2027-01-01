import { ABILITY_IDS, SKILL_ABILITY, type AbilityId } from "./character";

/** The stacking group of half-proficiency bonuses to a check (src/engine/mechanics.ts proficiencyCheckGroups). */
export const HALF_PROFICIENCY = "half proficiency";

export interface Contribution {
  /** A number, or the name of another statistic. */
  value: string;
  bonus?: string;
  from: string;
  /** The id of the element it came from; none for what the player added by hand. */
  fromId?: string;
  alt?: string;
  inline?: boolean;
}

/** Facts about the character the stat book needs for its built-in statistics. */
export interface StatInputs {
  abilityBase: Record<AbilityId, number>;
  totalLevel: number;
  /** Levels per class, keyed by lowercase class name. */
  classLevels: Record<string, number>;
  attunedCount: number;
  /** Ability (full name, lowercase) used by each spellcasting entry, keyed by lowercase name. */
  spellAbility: Record<string, string>;
  /** Hit points from the character's hit dice, constitution and rolls, computed by the engine. */
  baseHp: (conMod: number) => number;
}

const ABILITY_NAMES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const half = (n: number, up: boolean) => (up ? Math.ceil(n / 2) : Math.floor(n / 2));

/**
 * Holds every stat rule that applies and answers questions like "wisdom:modifier" or "acrobatics".
 * Stat rules with the same name add up, except rules sharing a `bonus` type, where the highest wins.
 */
export class StatBook {
  private contribs = new Map<string, Contribution[]>();
  private cache = new Map<string, number>();
  private busy = new Set<string>();

  constructor(private inputs: StatInputs) {}

  add(name: string, c: Contribution): void {
    const key = name.toLowerCase();
    (this.contribs.get(key) ?? this.contribs.set(key, []).get(key)!).push(c);
  }

  /** Forgets computed values, for when an input changes after the walk (a chosen spellcasting ability). */
  clearCache(): void {
    this.cache.clear();
  }

  names(): string[] {
    return [...this.contribs.keys()];
  }

  contributions(name: string): Contribution[] {
    return this.contribs.get(name.toLowerCase()) ?? [];
  }

  has(name: string): boolean {
    return this.contribs.has(name.toLowerCase());
  }

  private evalValue(v: string): number {
    const n = Number(v);
    if (!Number.isNaN(n) && v.trim() !== "") return n;
    // A formula: statistics in braces with arithmetic ("2 * {level}", "10 + {dexterity:modifier}"), as the 5e.tools
    // Foundry effects give them.
    if (v.includes("{")) return evalFormula(v, (name) => this.get(name));
    const t = v.trim().toLowerCase();
    return t.startsWith("-") ? -this.get(t.slice(1)) : this.get(t);
  }

  /** Sum of contributions, taking only the best of each bonus group. */
  private aggregate(name: string): number {
    const list = this.contribs.get(name);
    if (!list) return 0;
    let plain = 0;
    const groups = new Map<string, number>();
    for (const c of list) {
      if (c.inline) continue;
      const v = this.evalValue(c.value);
      if (c.bonus) groups.set(c.bonus, Math.max(groups.get(c.bonus) ?? -Infinity, v));
      else plain += v;
    }
    // Half the proficiency bonus (2014 Jack of All Trades, Remarkable Athlete) only on a roll that does not already
    // include the bonus: dropped when another part adds the whole of it (Alert's, Hare-Trigger's initiative).
    if (
      groups.has(HALF_PROFICIENCY) &&
      list.some((c) => !c.inline && c.bonus !== HALF_PROFICIENCY && c.value.trim().toLowerCase() === "proficiency")
    )
      groups.delete(HALF_PROFICIENCY);
    let total = plain;
    for (const v of groups.values()) total += v;
    return total;
  }

  /** Statistics found to refer to each other, each loop once ("a > b > a"), for the resolver's findings. */
  readonly cycles = new Set<string>();
  /** The statistics being worked out, outermost first. */
  private stack: string[] = [];
  /** The outermost position on the stack that a loop came back to during this evaluation. */
  private cutAt = Infinity;
  /** Each statistic known to be in a loop, with the loop's members. */
  private loops = new Map<string, Set<string>>();

  /**
   * A statistic's value. Where two refer to each other (a needs b, b needs a), the question for the one already being
   * worked out reads 0, as before. What was computed on that 0 is not kept: a statistic in a loop has one value, the
   * one worked out starting from itself, and inside its loop it is worked out again instead of read back (the audit's
   * R5). Kept and read back, each value depended on which of the two a screen had asked for first.
   */
  get(rawName: string): number {
    const name = rawName.toLowerCase().trim();
    const loop = this.loops.get(name);
    // Asked for from inside its own loop: not the kept value, which belongs to the question asked from outside.
    const inside = !!loop && this.stack.some((n) => loop.has(n));
    if (!inside) {
      const hit = this.cache.get(name);
      if (hit !== undefined) return hit;
    }
    if (this.busy.has(name)) {
      const at = this.stack.indexOf(name);
      this.cutAt = Math.min(this.cutAt, at);
      const members = this.stack.slice(at);
      this.cycles.add([...members, name].join(" > "));
      const all = new Set(members.flatMap((n) => [n, ...(this.loops.get(n) ?? [])]));
      for (const n of all) this.loops.set(n, all);
      return 0;
    }
    const at = this.stack.length;
    this.busy.add(name);
    this.stack.push(name);
    let v: number;
    try {
      v = this.compute(name);
    } finally {
      this.busy.delete(name);
      this.stack.pop();
    }
    // A loop that came back to this statistic ends here; one that came back to something further out is still open.
    if (this.cutAt === at) this.cutAt = Infinity;
    if (this.cutAt > at && !inside) this.cache.set(name, v);
    return v;
  }

  private compute(name: string): number {
    const inp = this.inputs;

    // Ability scores and modifiers.
    if ((ABILITY_IDS as readonly string[]).includes(name)) {
      const id = name as AbilityId;
      const raw = inp.abilityBase[id] + this.aggregate(name);
      // Increases stop at 20 (or a raised maximum); a score that already starts higher stays as it is.
      // The raised maximum is written "<ability>:max:extra" by the content (Aurora's files and the 5e.tools
      // converter both; Aurora's own app turns it into "<ability>:max" in a core file this app does not load). Read
      // only as ":max", Primal Champion's +4 and an Epic Boon's +1 stopped at 20 on every content set (2026-11-12).
      const max = Math.max(20 + Math.max(this.aggregate(`${name}:max`), this.aggregate(`${name}:max:extra`)), inp.abilityBase[id]);
      let score = Math.min(raw, max);
      if (this.contribs.has(`${name}:score:set`)) {
        // Gauntlets (19) and a belt (21) worn together: each says what the score is, so the best one is, not their sum.
        const set = this.contribs.get(`${name}:score:set`)!.filter((c) => !c.inline);
        score = Math.max(score, ...set.map((c) => this.evalValue(c.value)));
      }
      return score;
    }
    const mod = name.match(/^(strength|dexterity|constitution|intelligence|wisdom|charisma):modifier$/);
    if (mod) return Math.floor((this.get(mod[1]) - 10) / 2) + this.aggregate(name);
    const scoreAlias = name.match(/^(strength|dexterity|constitution|intelligence|wisdom|charisma):score$/);
    if (scoreAlias) return this.get(scoreAlias[1]);

    // Levels and proficiency.
    if (name === "level") return inp.totalLevel + this.aggregate(name);
    if (name === "level:half") return half(inp.totalLevel, false);
    if (name === "level:half:up") return half(inp.totalLevel, true);
    const lv = name.match(/^level:(.+?)(:half(?::up)?)?$/);
    if (lv && lv[1] in inp.classLevels) {
      const n = inp.classLevels[lv[1]];
      return lv[2] ? half(n, lv[2] === ":half:up") : n;
    }
    if (name === "proficiency") return 2 + Math.floor((Math.max(1, inp.totalLevel) - 1) / 4) + this.aggregate(name);
    if (name === "proficiency:half") return half(this.get("proficiency"), false);
    if (name === "proficiency:half:up") return half(this.get("proficiency"), true);

    // Saving throws.
    const save = name.match(/^(strength|dexterity|constitution|intelligence|wisdom|charisma):save$/);
    if (save)
      return (
        this.get(`${save[1]}:modifier`) + this.aggregate(`${name}:proficiency`) + this.aggregate(`${name}:misc`) + this.aggregate(name)
      );

    // Skills.
    const passive = name.match(/^(.+):passive$/);
    if (passive && passive[1] in SKILL_ABILITY) return 10 + this.get(passive[1]) + this.aggregate(name);
    if (name in SKILL_ABILITY) {
      return (
        this.get(`${SKILL_ABILITY[name]}:modifier`) +
        this.aggregate(`${name}:proficiency`) +
        this.aggregate(`${name}:misc`) +
        this.aggregate(name)
      );
    }

    if (name === "initiative") return this.get("dexterity:modifier") + this.aggregate("initiative:misc") + this.aggregate(name);

    // Movement.
    // "innate speed:misc" is how Aurora content raises a speed (Fast Movement, Unarmored Movement: +10 ft).
    if (name === "speed")
      return this.get("innate speed") + this.aggregate("innate speed:misc") + this.aggregate("speed:misc") + this.aggregate(name);
    const sp = name.match(/^speed:(climb|fly|swim|burrow)$/);
    if (sp) {
      const innate = this.get(`innate speed:${sp[1]}`);
      // A speed "equal to your walking speed" (value "speed") already holds what raises the walking speed: the same
      // bonus is not added to it again. A Way of the Ascendant Dragon Monk's wings flew 60 feet at a walking speed of
      // 45, Unarmored Movement counted twice (audit 2026-12-24).
      const isWalking =
        innate > 0 &&
        (this.contribs.get(`innate speed:${sp[1]}`) ?? []).some(
          (c) => !c.inline && /^\{?speed\}?$/i.test(c.value.trim()) && this.evalValue(c.value) === innate,
        );
      return (
        innate +
        (innate > 0 && !isWalking ? this.aggregate(`innate speed:${sp[1]}:misc`) : 0) +
        this.aggregate(`${name}:misc`) +
        this.aggregate(name)
      );
    }

    if (name === "hp") return inp.baseHp(this.get("constitution:modifier")) + this.aggregate("hp");
    // Content gives either the new total ("up to four magic items", bonus "base") or a step on top of the usual three.
    if (name === "attunement:max")
      return (this.contribs.get(name)?.some((c) => c.bonus === "base" && !c.inline) ? 0 : 3) + this.aggregate(name);
    if (name === "attunement:current") return inp.attunedCount;

    // Spellcasting save DC, attack bonus and ability modifier, per spellcasting entry.
    const sc = name.match(/^(.+):spellcasting:(dc|attack|modifier)$/);
    if (sc) {
      // A chosen ability ("<entry>:spellcasting:ability:wisdom") wins over the entry's default.
      const ability = ABILITY_NAMES.find((a) => this.has(`${sc[1]}:spellcasting:ability:${a}`)) ?? inp.spellAbility[sc[1]];
      const m = ability ? this.get(`${ability}:modifier`) : 0;
      const prof = this.get("proficiency");
      const base = sc[2] === "dc" ? 8 + prof + m : sc[2] === "attack" ? prof + m : m;
      const all = sc[2] === "modifier" ? 0 : this.spellBonus(sc[2] as "dc" | "attack", ability);
      return base + all + this.aggregate(name);
    }

    return this.aggregate(name);
  }

  /**
   * What adds to every spellcasting line (Robe of the Archmagi, Wand of the War Mage, a custom bonus), and to every one
   * that casts with this ability (Jester's Mask: Charisma). A bonus to one class's spells is that line's own.
   */
  spellBonus(kind: "dc" | "attack", ability: string | undefined): number {
    return this.aggregate(`spellcasting:${kind}`) + (ability ? this.aggregate(`spellcasting:${kind}:${ability}`) : 0);
  }

  /**
   * What a statistic's own contributions add up to, one part per contributor (the best of each bonus group only),
   * with where it came from: the calculators' "parts" (docs/ENGINE-PLAN.md, 3.5).
   */
  parts(rawName: string): { from: string; fromId?: string; value: number }[] {
    const list = this.contribs.get(rawName.toLowerCase().trim());
    if (!list) return [];
    const out: { from: string; fromId?: string; value: number }[] = [];
    const best = new Map<string, { from: string; fromId?: string; value: number }>();
    for (const c of list) {
      if (c.inline) continue;
      const v = this.evalValue(c.value);
      const part = c.fromId ? { from: c.from, fromId: c.fromId, value: v } : { from: c.from, value: v };
      if (!c.bonus) out.push(part);
      else if (!best.has(c.bonus) || best.get(c.bonus)!.value < v) best.set(c.bonus, part);
    }
    return [...out, ...best.values()].filter((p) => p.value !== 0);
  }

  /** Inline (text) stats such as `feature:damage type`, last one wins. */
  text(name: string): string | undefined {
    const list = this.contribs.get(name.toLowerCase())?.filter((c) => c.inline);
    return list && list.length ? list[list.length - 1].value : undefined;
  }
}

/**
 * A small arithmetic formula: numbers, {statistic} references, + - * /, brackets and floor, ceil, min, max, abs.
 * Read by a recursive-descent parser; nothing is evaluated as code. An unreadable formula counts 0.
 */
export function evalFormula(src: string, stat: (name: string) => number): number {
  const toks = src.match(/\{[^}]*\}|\d+(?:\.\d+)?|floor|ceil|min|max|abs|[-+*/(),]/gi) ?? [];
  let i = 0;
  const peek = () => toks[i];
  const take = () => toks[i++];
  const atom = (): number => {
    const t = take();
    if (t === undefined) return 0;
    if (t === "(") {
      const v = sum();
      take();
      return v;
    }
    if (t === "-") return -atom();
    if (t === "+") return atom();
    if (/^\{/.test(t)) return stat(t.slice(1, -1).trim().toLowerCase());
    if (/^(floor|ceil|min|max|abs)$/i.test(t)) {
      take(); // (
      const args = [sum()];
      while (peek() === ",") {
        take();
        args.push(sum());
      }
      take(); // )
      const f = t.toLowerCase();
      return f === "floor"
        ? Math.floor(args[0])
        : f === "ceil"
          ? Math.ceil(args[0])
          : f === "abs"
            ? Math.abs(args[0])
            : f === "min"
              ? Math.min(...args)
              : Math.max(...args);
    }
    const n = Number(t);
    return Number.isNaN(n) ? 0 : n;
  };
  const product = (): number => {
    let v = atom();
    while (peek() === "*" || peek() === "/") {
      const op = take();
      const r = atom();
      v = op === "*" ? v * r : r === 0 ? 0 : v / r;
    }
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === "+" || peek() === "-") {
      const op = take();
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  try {
    return sum();
  } catch {
    return 0;
  }
}
