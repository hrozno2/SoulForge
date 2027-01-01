/**
 * What a character adds to a death saving throw. It is a saving throw like any other (PHB 2014 p.197; PHB 2024, Death
 * Saving Throws) but of no ability, made by someone unconscious: what is added to every saving throw counts, and not
 * - a paladin's own Aura of Protection: "you must be conscious to grant this bonus" (2014), inactive while
 *   Incapacitated (2024). An ally's aura counts at the table; the sheet cannot know of it;
 * - what an item gives while it is held (Staff of Power): the unconscious drop what they hold.
 */
import type { Resolved } from "./engine";
import type { AElement } from "./types";

const SAVES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"].map((a) => `${a}:save`);
const plain = (el: AElement) => el.description.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// Aurora's Blackstaff names the Staff of Power for it.
const HELD = /\bwhile (?:you(?:'re| are)? )?(?:hold|wield)(?:ing)?\b[^.]*\bsaving throws?\b|\bproperties of a staff of power\b/i;
const NEEDS_CONSCIOUS = /^(?:level \d+:\s*)?aura of protection$/i;

export function deathSaveOf(r: Resolved): { bonus: number; parts: { from: string; value: number }[] } {
  const name = (from: string) => from.replace(/^level \d+:\s*/i, "");
  /** Each giver's bonus to each of the six. */
  const givers = new Map<string, { from: string; id?: string; of: number[] }>();
  SAVES.forEach((save, i) => {
    for (const p of [...r.stats.parts(`${save}:misc`), ...r.stats.parts(save)]) {
      const key = p.fromId ?? p.from;
      const giver = givers.get(key) ?? { from: p.from, id: p.fromId, of: SAVES.map(() => 0) };
      giver.of[i] += p.value;
      givers.set(key, giver);
    }
  });
  const parts = [...givers.values()].flatMap((g) => {
    if (g.of.some((v) => v !== g.of[0]) || NEEDS_CONSCIOUS.test(g.from)) return [];
    const el = g.id ? r.reg.get(g.id) : undefined;
    return el && HELD.test(plain(el)) ? [] : [{ from: name(g.from), value: g.of[0] }];
  });
  for (const p of r.stats.parts("death:save:misc")) parts.push({ from: name(p.from), value: p.value });
  // Diamond Soul (2014), Disciplined Survivor (2024): "proficiency in all saving throws".
  const trained = r.active.find((a) => /feature$/i.test(a.el.type) && /\bproficiency in all saving throws\b/i.test(plain(a.el)));
  if (trained) parts.push({ from: name(trained.el.name), value: r.stats.get("proficiency") });
  return { bonus: parts.reduce((n, p) => n + p.value, 0), parts };
}
