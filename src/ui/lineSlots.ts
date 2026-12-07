/**
 * The slots a spell of a casting line may be cast with. A line with slots of its own uses those. A line without (a
 * feat's: Magic Initiate, Fey Touched) uses the character's slots when its giver says so: "You can also cast the
 * spell using any spell slots you have" (2024). The 2014 Magic Initiate says no such thing and stays at its one cast.
 * Play-test, 2026-12-07: a Cleric's Magic Initiate spell read "No slots" with six slots unspent.
 */
import type { CastingLine, SheetData, SpellSlotRow } from "../aurora/sheet";

const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

export function lineSlots(casting: CastingLine, sheet: Pick<SheetData, "casting">, giverText: string | undefined): SpellSlotRow[] {
  if (casting.slots.length) return casting.slots;
  if (!giverText || !/\busing (?:any )?spell slots? (?:you have|of the appropriate level)/i.test(plain(giverText))) return [];
  // Each slot once: the lines of a multiclass share one row; Pact Magic slots are their own.
  const seen = new Set<string>();
  return sheet.casting
    .flatMap((c) => c.slots)
    .filter((s) => {
      const k = `${s.level}|${s.pact ? "pact" : ""}`;
      return !seen.has(k) && !!seen.add(k);
    })
    .sort((a, b) => a.level - b.level);
}
