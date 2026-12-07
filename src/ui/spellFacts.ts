/**
 * A spell's facts as its card lists them, in one place for every card. Play-test, 2026-12-07: the card the rules
 * search opens had no components (a spell that needs a 100 gp pearl did not say so) and no word that a spell is a
 * ritual; the side panel had the components and not the ritual.
 */
import type { AElement } from "../aurora/types";

/** A fact with its first letter raised: the data writes "touch" beside "Self". */
export const capFirst = (t: string | undefined): string | undefined => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

export function spellFacts(el: AElement): [string, string][] {
  const s = el.setters;
  const yes = (k: string) => s[k]?.value === "true";
  const material = s.materialComponent?.value;
  const components = [
    yes("hasVerbalComponent") ? "V" : "",
    yes("hasSomaticComponent") ? "S" : "",
    yes("hasMaterialComponent") ? (material ? `M (${material})` : "M") : "",
  ]
    .filter(Boolean)
    .join(", ");
  const time = s.time?.value;
  const range = s.range?.value;
  const rows: [string, string | undefined][] = [
    ["Level", s.level?.value === "0" ? "Cantrip" : s.level?.value],
    ["School", s.school?.value],
    ["Casting time", time && yes("isRitual") && !/ritual/i.test(time) ? `${time} or ritual` : time],
    ["Range", capFirst(range)],
    ["Components", components],
    ["Duration", s.duration?.value],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}
