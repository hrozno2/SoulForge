/**
 * The Hammer of Thunderbolts and its bearer's Strength, the same rules for both content sets.
 * - 2014 (DMG): worn with a belt of giant strength and gauntlets of ogre power, "your Strength score increases by 4 and
 *   can exceed 20, but not 30". The belt always sets more than the gauntlets, so each belt's score is 4 higher, and a
 *   bearer whose own score is higher yet (a barbarian's 24) has 4 more of that.
 * - 2024 (DMG 2024): the score "bestowed by your Belt of Giant Strength or Gauntlets of Ogre Power increases by 4, to a
 *   maximum of 30"; the bearer's own score does not.
 * The belts and gauntlets of either edition and either content set count.
 */
import type { AElement, ARule } from "./types";

const PREFIXES = ["ID_5ET_ITEM_DMG_", "ID_5ET_ITEM_XDMG_", "ID_WOTC_DMG_MAGIC_ITEM_", "ID_WOTC_DMG24_MAGIC_ITEM_"];
const BELTS: [string, number][] = [
  ["HILL", 21],
  ["STONE", 23],
  ["FROST", 23],
  ["FIRE", 25],
  ["CLOUD", 27],
  ["STORM", 29],
];

/** The rules of each edition, naming only the belts and gauntlets the content holds. */
function rulesFor(has: (id: string) => boolean): { "2014": ARule[]; "2024": ARule[] } {
  const ids = (...names: string[]) =>
    names
      .flatMap((n) => PREFIXES.map((p) => p + n))
      .filter(has)
      .join("||");
  const belt = (giant: string) => `BELT_OF_${giant}_GIANT_STRENGTH`;
  // A rule whose items the content does not hold is left out: it could never count.
  const rule = (name: string, value: number, asks: string[], bonus?: string): ARule[] =>
    asks.every(Boolean)
      ? [{ kind: "stat", name, value: String(value), ...(bonus ? { bonus } : {}), requirements: asks.map((x) => `(${x})`).join(",") }]
      : [];
  const set = (score: number, asks: string[]) => rule("strength:score:set", Math.min(30, score + 4), asks);
  const gauntlets = ids("GAUNTLETS_OF_OGRE_POWER");
  const anyBelt = ids(...BELTS.map(([g]) => belt(g)));
  return {
    "2014": [
      ...BELTS.flatMap(([g, score]) => set(score, [ids(belt(g)), gauntlets])),
      ...rule("strength", 4, [anyBelt, gauntlets], "giant's bane"),
      ...rule("strength:max:extra", 10, [anyBelt, gauntlets], "giant's bane"),
    ],
    "2024": [...BELTS.flatMap(([g, score]) => set(score, [ids(belt(g))])), ...set(19, [gauntlets])],
  };
}

/** Gives each such hammer its Strength as its text has it; run once all content is in, whatever sets it is from. */
export function giantsBane(byId: Map<string, AElement>): void {
  let rules: ReturnType<typeof rulesFor> | undefined;
  for (const el of byId.values()) {
    if (!/^(?:Magic Item|Weapon)$/.test(el.type) || !/thunderclap/i.test(el.description)) continue;
    const text = el.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const edition = /\bstrength score increases by 4 and can exceed 20, but not 30\b/i.test(text)
      ? "2014"
      : /\bstrength score bestowed by your belt of giant strength or gauntlets of ogre power increases by 4\b/i.test(text)
        ? "2024"
        : undefined;
    if (!edition) continue;
    rules ??= rulesFor((id) => byId.has(id));
    el.rules = [...el.rules.filter((r) => !(r.kind === "stat" && /^strength\b/i.test(r.name))), ...rules[edition]];
  }
}
