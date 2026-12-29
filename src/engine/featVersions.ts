/**
 * A feat the 5e.tools converter makes in several versions, one per spell list (the 2014 Magic Initiate, Spell Sniper and
 * Ritual Caster): each version is an element with a name of its own, and the rules know one feat. PHB 2014 p.165: "You
 * can take each feat only once, unless the feat's description says otherwise". The picker, the auto-fill and the rules
 * check all ask here. A feat whose versions may each be taken (the 2024 Magic Initiate: "you must choose a different
 * spell list each time") carries no mark.
 */
import type { AElement } from "../aurora/types";

/** The setter that names the feat a version belongs to, by the id the feat would have as one element. */
export const ONE_FEAT = "one feat";

export const baseFeat = (e: AElement | undefined): string | undefined => (e?.type === "Feat" ? e.setters[ONE_FEAT]?.value : undefined);

/** Two versions of one feat, of which a character has one. */
export function sameFeat(a: AElement | undefined, b: AElement | undefined): boolean {
  const k = baseFeat(a);
  return !!k && a!.id !== b?.id && k === baseFeat(b);
}
