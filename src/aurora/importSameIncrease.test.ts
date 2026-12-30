/**
 * Two feats of an imported file that raise the same ability: each keeps its own +1. The second was refused what the
 * first had taken, so Resilient came without its increase, or raised another ability than its saving throw.
 * SOULFORGE_RULES=<test content folder>: the free rules have too few feats.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { exportFoundry } from "./exportForeign";
import { importForeignCharacter } from "./foreign";

const C = process.env.SOULFORGE_RULES;

describe.skipIf(!C)("two feats that raise one ability", () => {
  const reg = C ? loadContentSet(homedir() + "/.soulforge-test", "5etools") : undefined!;
  it.each([
    ["PHB", "Observant"],
    ["XPHB", "Observant"],
    ["XPHB", "Telekinetic"],
  ])("%s: %s and Resilient, both Intelligence", (book, other) => {
    let ch: Character = {
      ...newCharacter(),
      classes: [{ classId: `ID_5ET_CLASS_${book}_FIGHTER`, level: 8 }],
      abilityMethod: "manual",
      abilityBase: { strength: 15, dexterity: 14, constitution: 13, intelligence: 14, wisdom: 10, charisma: 8 },
    };
    const take = (key: string, id: string) => (ch = { ...ch, selections: { ...ch.selections, [key]: [id] } });
    for (const name of [other, "Resilient"]) {
      const feat = resolve(ch, reg).slots.find(
        (s) => !s.chosen.length && s.rule.type === "Feat" && s.options.some((o) => o.name === name),
      )!;
      take(feat.key, feat.options.find((o) => o.name === name)!.id);
      for (;;) {
        const s = resolve(ch, reg).slots.find((x) => x.owner.name === name && !x.chosen.length);
        const o = s?.options.find((x) => /_int$|_INTELLIGENCE$/.test(x.id)) ?? s?.options.find((x) => !s.blocked.has(x.id));
        if (!s || !o) break;
        take(s.key, o.id);
      }
    }
    const a = resolve(ch, reg);
    expect(a.stats.get("intelligence")).toBe(16);
    // As another program would write it, with what each feat raised where Foundry records it.
    const file = JSON.parse(JSON.stringify(exportFoundry(a))) as {
      flags?: unknown;
      items: { name: string; flags?: unknown; system: Record<string, unknown> }[];
    };
    delete file.flags;
    for (const it of file.items) {
      delete it.flags;
      if (it.name === other) it.system.advancement = [{ type: "AbilityScoreImprovement", value: { type: "asi", assignments: { int: 1 } } }];
    }
    const b = resolve(importForeignCharacter(file as never, reg).character, reg);
    for (const name of [other, "Resilient"]) {
      const raised = b.slots.filter((s) => s.owner.name === name).flatMap((s) => s.chosen).filter((id) => /ASI/.test(id)); // prettier-ignore
      expect(raised, name).toEqual(["ID_5ET_ASIONE_1_int"]);
    }
    expect(b.ids.has("ID_5ET_SAVE_INTELLIGENCE")).toBe(true);
    expect(b.stats.get("intelligence")).toBe(16);
  });
});
