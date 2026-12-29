/**
 * The picker and the rules check agree (review of 2026-12-28): every option of every choice of every class at level 20,
 * both editions, is tried. One the picker offers brings no finding against the pick; one it closes stays on a saved
 * character and is named. A sweep (RULES_TIER=sweep), on the free rules and, with the books, on all content.
 */
import { describe, expect, it } from "vitest";
import { autoFill } from "../aurora/autofill";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import type { ARegistry } from "../aurora/registry";
import { checkCharacter } from "../aurora/rulesCheck";
import { buildSheet } from "../aurora/sheet";
import { loadContentSet } from "./testContent";

const C = process.env.SOULFORGE_RULES;
const AGAINST =
  /repeats something|Same feat twice|does not meet its requirements|requirements not met|does not offer|one of each kind|on the same ability|Epic Boon before|General feat before/;

export function disagreements(reg: ARegistry): { tried: number; out: string[] } {
  const out = new Set<string>();
  let tried = 0;
  const seen = new Set<string>();
  for (const cls of reg.ofType("Class")) {
    if (cls.compendiumHidden) continue;
    const start: Character = {
      ...newCharacter(),
      classes: [{ classId: cls.id, level: 20 }],
      abilityBase: { strength: 14, dexterity: 14, constitution: 12, intelligence: 12, wisdom: 14, charisma: 14 },
    };
    const ch = autoFill(start, reg, () => 0.5);
    const r = resolve(ch, reg);
    const against = (c: Character) => {
      const x = resolve(c, reg);
      return { x, f: checkCharacter(x, buildSheet(x), []).filter((y) => AGAINST.test(y.rule)) };
    };
    const base = new Set(against(ch).f.map((f) => `${f.rule}: ${f.detail}`));
    for (const s of r.slots) {
      // Spells are judged by their lists elsewhere; a subclass changes everything after it.
      if (/^(Spell|List|Archetype|Sub Race)$/.test(s.rule.type) || !s.chosen.length) continue;
      const kind = `${cls.id}|${s.owner.name}|${s.rule.name.replace(/\d+/g, "")}`;
      if (seen.has(kind) && s.rule.type !== "Feat") continue;
      seen.add(kind);
      // Without this choice's own last pick, what is open is what may take its place.
      const rest = s.chosen.slice(0, -1);
      const without = { ...ch, selections: { ...ch.selections, [s.key]: rest } };
      const slot = resolve(without, reg).slots.find((x) => x.key === s.key);
      if (!slot) continue;
      for (const o of slot.options) {
        const once = `${s.rule.type === "Feat" ? cls.source : kind}|${o.id}|${slot.blocked.has(o.id)}`;
        if (rest.includes(o.id) || seen.has(once)) continue;
        seen.add(once);
        tried++;
        const { x, f } = against({ ...ch, selections: { ...ch.selections, [s.key]: [...rest, o.id] } });
        const news = f.filter((y) => !base.has(`${y.rule}: ${y.detail}`));
        const where = `${cls.name} (${cls.source}): ${s.owner.name}: ${s.rule.name}: ${o.name} [${o.id}]`;
        if (!x.slots.find((y) => y.key === s.key)?.chosen.includes(o.id)) out.add(`${where}: dropped`);
        if (slot.blocked.has(o.id) && !f.length) out.add(`${where}: closed (${slot.whyBlocked?.(o.id)}), not named`);
        // Named for the pick itself: a later choice may repeat what this one now holds, and is told so.
        const mine = news.filter(
          (y) => y.detail.includes(o.name) && /does not meet|requirements not met|does not offer|Same feat/.test(y.rule),
        );
        if (!slot.blocked.has(o.id) && mine.length) out.add(`${where}: open, and named: ${mine[0].rule}: ${mine[0].detail}`);
      }
    }
  }
  return { tried, out: [...out] };
}

describe.skipIf(process.env.RULES_TIER !== "sweep")("the picker and the rules check agree", () => {
  it("on the free rules", () => {
    const { tried, out } = disagreements(loadContentSet("", "srd"));
    expect(tried).toBeGreaterThan(300);
    expect(out).toEqual([]);
  }, 1800000);
  it.skipIf(!C)(
    "on all the books",
    () => {
      const { tried, out } = disagreements(loadContentSet(C!, "5etools"));
      expect(tried).toBeGreaterThan(1000);
      expect(out).toEqual([]);
    },
    1800000,
  );
});
