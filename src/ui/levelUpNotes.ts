/** One spellcasting line as the level-up notes need it. */
export type PrepareLine = { name: string; prepare?: boolean; prepareMax: number };

/**
 * What a level changes in how many spells a caster may prepare, one line per casting class. A higher limit is easy to
 * miss: nothing asks for a choice, and the spell stays unprepared until the player opens the spell list.
 */
export function prepareNotes(before: readonly PrepareLine[], now: readonly PrepareLine[]): string[] {
  const out: string[] = [];
  for (const line of now) {
    if (!line.prepare || line.prepareMax <= 0) continue;
    const old = before.find((b) => b.name === line.name);
    const was = old?.prepare ? old.prepareMax : 0;
    const more = line.prepareMax - was;
    if (more <= 0) continue;
    out.push(
      was > 0
        ? `${line.name}: you can prepare ${line.prepareMax} spells now (${more} more than before). Mark the new ${more === 1 ? "one" : "ones"} in your spell list.`
        : `${line.name}: you can prepare ${line.prepareMax} ${line.prepareMax === 1 ? "spell" : "spells"}. Mark ${line.prepareMax === 1 ? "it" : "them"} in your spell list.`,
    );
  }
  return out;
}
