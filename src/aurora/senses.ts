/**
 * The senses line of the sheet. A character can come by a sense twice (a Ranger's Feral Senses and the Blind Fighting
 * style both give blindsight; two species traits both give darkvision): the rules give one sense at its longest
 * range, not two, so the sheet says it once.
 */
const SENSE = /^(darkvision|blindsight|tremorsense|truesight)\b/i;

/**
 * How far a sense reaches: the longest of the character's own (its statistic and the ranges the entries are named with),
 * and what an item adds to it ("if you already have darkvision, wearing the goggles increases its range by 60 feet"), or
 * the item's own range where the character has none or a shorter one.
 */
export function senseRange(
  sense: string,
  active: readonly { el: { name: string; type: string }; root: string }[],
  stat: (name: string) => number,
): number {
  const of = (item: boolean) =>
    Math.max(
      0,
      ...active
        .filter((a) => a.el.type === "Vision" && (a.root === "item") === item && SENSE.exec(a.el.name)?.[1]?.toLowerCase() === sense)
        .map((a) => Number(/\((\d+) ?(?:ft|feet)\.?\)/i.exec(a.el.name)?.[1] ?? 0)),
    );
  const own = Math.max(stat(`${sense}:range`), of(false));
  return own ? Math.max(own + stat(`${sense}:range:more`), of(true)) : of(true);
}

export interface SenseSource {
  /** The Vision element's name: "Darkvision", "Blindsight (10 ft.)", or something that is no ranged sense. */
  name: string;
}

/**
 * One line per sense, in the order first met, each at the longest range any source gives it. `rangeOf` is the
 * statistic's range for a sense ("darkvision" -> 60), which already counts every source and bonus; without one, the
 * range a name states is used. Anything that is not one of the ranged senses is listed once, by its name.
 */
export function senseLines(sources: readonly SenseSource[], rangeOf: (sense: string) => number): string[] {
  const best = new Map<string, number>();
  const order: string[] = [];
  for (const s of sources) {
    const sense = SENSE.exec(s.name)?.[1]?.toLowerCase();
    const ft = sense ? rangeOf(sense) || Number(/\((\d+) ?(?:ft|feet)\.?\)/i.exec(s.name)?.[1] ?? 0) : 0;
    const key = sense && ft > 0 ? sense : `=${s.name}`;
    if (!best.has(key)) order.push(key);
    best.set(key, Math.max(best.get(key) ?? 0, ft));
  }
  return order.map((key) => (key.startsWith("=") ? key.slice(1) : `${key.charAt(0).toUpperCase()}${key.slice(1)} ${best.get(key)} ft`));
}
