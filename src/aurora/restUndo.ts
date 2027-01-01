/**
 * Taking back a rest (Play and Export). A rest acts at once, so a slip of the hand gave back every slot and use with
 * no way to return. What a rest changed is kept beside it, in memory only, and put back exactly:
 * - only the parts the rest itself changed are put back; what the player did since (notes, items, conditions, hit
 *   dice spent during a short rest) stays;
 * - once one of those parts has changed again (damage after a long rest, a slot spent), the rest can no longer be
 *   taken back: it would wipe that later change or guess at a mix of the two.
 */
import type { Character, PlayState } from "./character";

export type RestKind = "short" | "long";

/** What a rest writes (src/aurora/rest.ts): the play state and the player's own counters. */
type RestParts = Pick<Character, "play" | "resources">;

export interface RestOffer {
  kind: RestKind;
  /** The character that rested, by its id in the library. */
  id: string;
  before: RestParts;
  after: RestParts;
}

export const offerOf = (kind: RestKind, id: string, before: Character, after: Character): RestOffer => ({
  kind,
  id,
  before: { play: before.play, resources: before.resources },
  after: { play: after.play, resources: after.resources },
});

// As a save writes them: a field set to undefined is the same as one that is not there.
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The play fields the rest changed, read from the two states, so a field a rest learns to change is covered. */
const playChanged = (o: RestOffer): (keyof PlayState)[] =>
  ([...new Set([...Object.keys(o.before.play), ...Object.keys(o.after.play)])] as (keyof PlayState)[]).filter(
    (k) => !same(o.before.play[k], o.after.play[k]),
  );
const countersChanged = (o: RestOffer) => !same(o.before.resources, o.after.resources);

/** Nothing spent, however it is written: no field, 0, or a list of such. */
const nothing = (v: unknown): boolean => !v || (typeof v === "object" && Object.values(v).every(nothing));

/**
 * The rest brought something back. A short rest with nothing spent does not, also where it writes out a count the
 * character did not have yet (a new Warlock's Pact Magic slots: 0 spent).
 */
export const restChanged = (o: RestOffer): boolean =>
  playChanged(o).some((k) => !(nothing(o.before.play[k]) && nothing(o.after.play[k]))) || countersChanged(o);

/** Everything the rest changed still stands as the rest left it, on the same character. */
export const canUndoRest = (c: Character, id: string, o: RestOffer): boolean =>
  id === o.id &&
  playChanged(o).every((k) => same(c.play[k], o.after.play[k])) &&
  (!countersChanged(o) || same(c.resources, o.after.resources));

/** The character with the rest taken back; the same character when it no longer can be. */
export function undoRest(c: Character, id: string, o: RestOffer): Character {
  if (!canUndoRest(c, id, o)) return c;
  const back = playChanged(o);
  const play = Object.fromEntries([
    ...Object.entries(c.play).filter(([k]) => !back.includes(k as keyof PlayState)),
    // A field the character did not have before the rest is left out again.
    ...back.filter((k) => k in o.before.play).map((k) => [k, o.before.play[k]]),
  ]) as unknown as PlayState;
  return { ...c, play, ...(countersChanged(o) ? { resources: o.before.resources } : {}) };
}
