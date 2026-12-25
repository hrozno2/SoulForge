/** Hit point arithmetic shared by the vitals bar, wild shape and companion trackers. */

export interface WildShape {
  name: string;
  hp: number;
  maxHp: number;
  kind?: "wildshape" | "polymorph" | "truepoly" | "other";
  creatureId?: string;
  /** 2024 Wild Shape: the character keeps their own hit points (and gains temporary ones); the form has no pool. */
  ownHp?: boolean;
}

export const FORM_KINDS: { kind: NonNullable<WildShape["kind"]>; label: string; hint: string; concentration?: string }[] = [
  {
    kind: "wildshape",
    label: "Wild Shape",
    hint: "A beast form. When its hit points run out you return to your own and keep the damage left over.",
  },
  {
    kind: "polymorph",
    label: "Polymorph",
    hint: "The spell: the form has its own hit points, and you keep your mind. It lasts while you concentrate.",
    concentration: "Polymorph",
  },
  {
    kind: "truepoly",
    label: "True Polymorph",
    hint: "The spell, with a longer duration. Concentration for up to an hour.",
    concentration: "True Polymorph",
  },
  { kind: "other", label: "Other form", hint: "Anything else that swaps your hit points for a creature's." },
];

/**
 * The kinds of form to offer. Wild Shape is a feature: a character without it is not offered it (a form already taken
 * as one stays readable). The spells stay for everyone, since another caster can cast them on you.
 */
export const formKindsFor = (hasWildShape: boolean, current?: WildShape["kind"]) =>
  FORM_KINDS.filter((k) => k.kind !== "wildshape" || hasWildShape || current === "wildshape");

/**
 * Whether a creature shows under "beasts only" in the forms list: a beast, or a hand-made creature that states no
 * type. Every creature without a type passed before, and 5e.tools' unresolved copies have none (audit 2026-12-24).
 */
export const isBeastForm = (c: { origin?: string; setters: Record<string, { value: string } | undefined> }): boolean => {
  const type = c.setters.type?.value ?? "";
  return /beast/i.test(type) || (!type && c.origin !== "5etools");
};

export interface HpState {
  hp: number;
  tempHp: number;
  wildShape?: WildShape;
}

/** Damage lands on a wild shape form first. What is left over carries to the character, after temporary hit points. */
export function applyDamage(s: HpState, amount: number): HpState {
  let n = Math.max(0, Math.floor(amount));
  let ws = s.wildShape;
  if (ws && !ws.ownHp && n > 0) {
    const taken = Math.min(ws.hp, n);
    n -= taken;
    ws = taken >= ws.hp ? undefined : { ...ws, hp: ws.hp - taken };
  }
  const absorbed = Math.min(s.tempHp, n);
  return { hp: Math.max(0, s.hp - (n - absorbed)), tempHp: s.tempHp - absorbed, wildShape: ws };
}

/** Healing goes to the form while one is active, otherwise to the character up to their maximum. */
export function applyHealing(s: HpState, amount: number, maxHp: number): HpState {
  const n = Math.max(0, Math.floor(amount));
  if (s.wildShape && !s.wildShape.ownHp)
    return { ...s, wildShape: { ...s.wildShape, hp: Math.min(s.wildShape.maxHp, s.wildShape.hp + n) } };
  return { ...s, hp: Math.min(maxHp, s.hp + n) };
}

/** The first whole number in a stat block's hit points, such as "11 (2d8 + 2)". */
export function statBlockHp(text: string | undefined): number {
  const m = String(text ?? "").match(/\d+/);
  return m ? parseInt(m[0], 10) : 0;
}

/** Current hit points of something tracked by key, defaulting to full. */
export function trackedHp(tracked: Record<string, number> | undefined, key: string, max: number): number {
  const v = tracked?.[key];
  return v === undefined ? max : Math.max(0, Math.min(max, v));
}

export interface DeathSaves {
  success: number;
  fail: number;
}

/**
 * What a hit does to the death saves (PHB p.197; PHB 2024, "Dropping to 0 Hit Points"): dropping to 0 starts them at
 * none; damage at 0 is a failure (a critical hit two: the player ticks the second), and a stable character starts
 * again; damage left over at 0, or taken there, of the hit point maximum or more kills outright (three failures).
 */
export function savesAfterDamage(before: HpState, amount: number, maxHp: number, saves: DeathSaves): DeathSaves {
  const n = Math.max(0, Math.floor(amount));
  const ws = before.wildShape;
  const past = n - (ws && !ws.ownHp ? Math.min(ws.hp, n) : 0);
  if (past <= 0) return saves;
  const over = past - Math.min(before.tempHp, past) - before.hp;
  if (over < 0) return saves;
  if (maxHp > 0 && over >= maxHp) return { success: 0, fail: 3 };
  if (before.hp > 0) return { success: 0, fail: 0 };
  return saves.success >= 3 ? { success: 0, fail: 1 } : { ...saves, fail: Math.min(3, saves.fail + 1) };
}

/**
 * A death saving throw: 10 or higher is a success, lower a failure, a 1 on the die two failures, and a 20 (or what a
 * feature counts as one: the 2024 Champion's 18 to 20) one hit point back. `die` is the d20 that counts.
 */
export function afterDeathSave(saves: DeathSaves, die: number, total: number, twentyFrom = 20): DeathSaves & { hp?: number } {
  if (die >= twentyFrom) return { success: 0, fail: 0, hp: 1 };
  if (die === 1) return { ...saves, fail: Math.min(3, saves.fail + 2) };
  return total >= 10 ? { ...saves, success: Math.min(3, saves.success + 1) } : { ...saves, fail: Math.min(3, saves.fail + 1) };
}

/** What a spent hit die heals: the roll with the Constitution modifier, at least 0 (PHB p.186) or 1 (PHB 2024). */
export const hitDieHeal = (total: number, rules: string) => Math.max(rules === "2014" ? 0 : 1, total);
