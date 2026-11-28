/**
 * The guide's scope in the lists (Chris 2026-11-28): while the guided first character runs, the board's own lists of
 * classes, species and backgrounds hold what the guide offers (src/aurora/guide.ts: the latest Player's Handbook, or
 * every official book after "Show all options"), so a new player reads the same short list in both places. What is
 * already picked stays. Closing the guide shows everything again. (The recommendations and their "Guide's pick"
 * marks of 2026-11-23 went with the quiz.)
 */
import { useSyncExternalStore } from "react";

let scope: ReadonlySet<string> | null = null;
const listeners = new Set<() => void>();

/** The ids the guide offers now; null when the guide is closed. */
export function setGuideScope(next: ReadonlySet<string> | null): void {
  const same = scope === next || (!!scope && !!next && scope.size === next.size && [...next].every((id) => scope!.has(id)));
  if (same) return;
  scope = next;
  for (const l of listeners) l();
}

export const guideScope = () => scope;

export function useGuideScope(): ReadonlySet<string> | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => scope,
  );
}

const GUIDE_TYPES = /^(Class|Race|Background)$/;
/**
 * A list as the guide shows it: its classes, species or backgrounds that the guide offers, and whatever is picked.
 * Any other list, and one that holds nothing the guide offers, is left whole.
 */
export function guideScoped<T extends { id: string; type: string }>(
  items: T[],
  picked: ReadonlySet<string>,
  offered: ReadonlySet<string> | null,
): T[] {
  if (!offered || !items.length || !items.every((e) => GUIDE_TYPES.test(e.type))) return items;
  const kept = items.filter((e) => offered.has(e.id) || picked.has(e.id));
  return kept.some((e) => offered.has(e.id)) ? kept : items;
}
