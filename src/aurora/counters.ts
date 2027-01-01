/**
 * What a feature on the sheet counts down: one counter for each limit its text states (Boon of Recovery: Last Stand
 * once, and ten dice of Recover Vitality), where each is kept in the character's play state, and how a pool two
 * classes share is counted once (the 2014 Channel Divinity). Play, the Sheet tab, rests, the printed sheets and the
 * exports all read counters here; each had its own reading of "2/Long Rest" before.
 *
 * The keys in `play.featureUses`: a feature's id for its main limit (as every save has it), the id and "#2" for the
 * second, "spell:" and the id for a spell cast without a slot (rest.ts).
 */
import type { PlayState } from "./character";
import type { FeatureLine } from "./sheet";

export interface UseCounter {
  /** Where the uses spent are kept in `play.featureUses`. */
  key: string;
  /** Every key they may be kept under: a pool two classes share has one for each (the first is written). */
  keys: string[];
  /** What this limit is of, where the feature has two. */
  label?: string;
  max: number;
  /** When they come back: "Long Rest", "Long Rest (one on a Short Rest)". */
  when: string;
  usage: string;
}

/**
 * The count in a usage line and when it returns: "2/Long Rest", "4d6/Long Rest" (a pool of four dice), "25 HP/Long
 * Rest" (Lay on Hands). Of several parts ("1/Turn — 2/Long Rest", "5 Focus Points — 1/Long Rest") the one that lasts
 * beyond a turn. Undefined where there is nothing to keep count of: "Unlimited", "1/Turn", another feature's name.
 */
export function parseUsage(usage: string | undefined): { max: number; when: string } | undefined {
  for (const part of (usage ?? "").split(/\s+[—–]\s+/)) {
    const m = /^(\d+)(?:d\d+|\s*HP)?\s*\/\s*(.*)$/i.exec(part.trim());
    if (!m || /^(?:turn|round)\b/i.test(m[2])) continue;
    const max = Number(m[1]);
    if (max > 0) return { max, when: m[2].trim().replace(/\.$/, "") };
  }
  return undefined;
}

type Counted = Pick<FeatureLine, "id" | "usage" | "usageLabel" | "more" | "sharedKeys">;

/** The counters of a feature, its main limit first. None for a feature with nothing to count. */
export function countersOf(f: Counted): UseCounter[] {
  const out: UseCounter[] = [];
  const main = parseUsage(f.usage);
  if (main)
    out.push({ key: f.id, keys: f.sharedKeys ?? [f.id], ...(f.usageLabel ? { label: f.usageLabel } : {}), ...main, usage: f.usage! });
  for (const [i, m] of (f.more ?? []).entries()) {
    const at = parseUsage(m.usage);
    const key = `${f.id}#${i + 2}`;
    if (at) out.push({ key, keys: [key], label: m.label, ...at, usage: m.usage });
  }
  return out;
}

/**
 * The feature's limits in words: "1/Long Rest", or each by name where it has two ("Last Stand 1/Long Rest; Recover
 * Vitality 10/Long Rest") or where two classes each give one ("Cleric 3/Long Rest").
 */
export function usageText(f: Pick<FeatureLine, "usage" | "usageLabel" | "more">): string {
  return [{ label: f.usageLabel ?? "", usage: f.usage ?? "" }, ...(f.more ?? [])]
    .filter((x) => x.usage)
    .map((x) => `${x.label} ${x.usage}`.trim())
    .join("; ");
}

type Spent = Pick<PlayState, "featureUses">;

/** Uses spent of a counter, never more than it has. */
export const spentOf = (play: Spent, c: UseCounter): number =>
  Math.max(
    0,
    Math.min(
      c.max,
      c.keys.reduce((n, k) => n + (play.featureUses[k] ?? 0), 0),
    ),
  );

/** The play state with `n` uses of this counter spent, kept under its one key. */
export function withSpent<P extends Spent>(play: P, c: UseCounter, n: number): P {
  const uses = { ...play.featureUses };
  for (const k of c.keys) delete uses[k];
  const spent = Math.max(0, Math.min(c.max, n));
  if (spent) uses[c.key] = spent;
  return { ...play, featureUses: uses };
}

/** The element a key of `play.featureUses` is about. */
export const useKeyId = (key: string): string => key.replace(/^spell:/, "").replace(/#\d+$/, "");

/** The same key for the element under another id (a character moved to other content). */
export function mapUseKey(key: string, mapId: (id: string) => string): string {
  const m = /^(spell:)?(.*?)(#\d+)?$/.exec(key)!;
  return `${m[1] ?? ""}${mapId(m[2])}${m[3] ?? ""}`;
}
