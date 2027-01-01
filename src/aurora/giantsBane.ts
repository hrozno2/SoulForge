/**
 * The Hammer of Thunderbolts and its bearer's Strength, the same rules for both content sets.
 * - 2014 (DMG): worn with a belt of giant strength and gauntlets of ogre power, "your Strength score increases by 4 and
 *   can exceed 20, but not 30". The belt always sets more than the gauntlets, so each belt's score is 4 higher, and a
 *   bearer whose own score is higher yet (a barbarian's 24) has 4 more of that.
 * - 2024 (DMG 2024): the score "bestowed by your Belt of Giant Strength or Gauntlets of Ogre Power increases by 4, to a
 *   maximum of 30"; the bearer's own score does not.
 * The belts and gauntlets of either edition and either content set count.
 */
import type { ARule } from "./types";

const PREFIXES = ["ID_5ET_ITEM_DMG_", "ID_5ET_ITEM_XDMG_", "ID_WOTC_DMG_MAGIC_ITEM_", "ID_WOTC_DMG24_MAGIC_ITEM_"];
const anyOf = (...names: string[]) => `(${names.flatMap((n) => PREFIXES.map((p) => p + n)).join("||")})`;
const belt = (giant: string) => `BELT_OF_${giant}_GIANT_STRENGTH`;
const BELTS: [string, number][] = [
  ["HILL", 21],
  ["STONE", 23],
  ["FROST", 23],
  ["FIRE", 25],
  ["CLOUD", 27],
  ["STORM", 29],
];
const GAUNTLETS = anyOf("GAUNTLETS_OF_OGRE_POWER");
const set = (score: number, requirements: string): ARule => ({
  kind: "stat",
  name: "strength:score:set",
  value: String(Math.min(30, score + 4)),
  requirements,
});

const GIANTS_BANE_2014: ARule[] = [
  ...BELTS.map(([giant, score]) => set(score, `${anyOf(belt(giant))},${GAUNTLETS}`)),
  ...[
    { name: "strength", value: "4" },
    { name: "strength:max:extra", value: "10" },
  ].map((x): ARule => ({
    kind: "stat",
    ...x,
    bonus: "giant's bane",
    requirements: `${anyOf(...BELTS.map(([g]) => belt(g)))},${GAUNTLETS}`,
  })),
];
const GIANTS_BANE_2024: ARule[] = [...BELTS.map(([giant, score]) => set(score, anyOf(belt(giant)))), set(19, GAUNTLETS)];

/** An item's rules with its Strength as its text has it: unchanged for any other item. */
export function giantsBane(description: string, rules: ARule[]): ARule[] {
  if (!/thunderclap/i.test(description)) return rules;
  const text = description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const right = /\bstrength score increases by 4 and can exceed 20, but not 30\b/i.test(text)
    ? GIANTS_BANE_2014
    : /\bstrength score bestowed by your belt of giant strength or gauntlets of ogre power increases by 4\b/i.test(text)
      ? GIANTS_BANE_2024
      : undefined;
  return right ? [...rules.filter((r) => !(r.kind === "stat" && /^strength\b/i.test(r.name))), ...right] : rules;
}
