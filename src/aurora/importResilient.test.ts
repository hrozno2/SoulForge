/**
 * Resilient from a file Soul Forge did not write: its +1 and its saving throw are the one the file is proficient in
 * beyond the class's own two, for every class and both editions ("You gain proficiency in saving throws using the
 * chosen ability"). SOULFORGE_RULES=<test content folder>: the free rules have no Resilient.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { ABILITY_IDS, ABILITY_SHORT, newCharacter, type AbilityId, type Character } from "./character";
import { resolve, type Resolved } from "./engine";
import { exportFoundry, exportRoll20 } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import type { ARegistry } from "./registry";

const C = process.env.SOULFORGE_RULES;
const saves = (r: Resolved) => ABILITY_IDS.filter((a) => r.ids.has(`ID_5ET_SAVE_${a.toUpperCase()}`));

/** A level 4 character that took the feat at level 4 with the given ability. */
function withFeat(reg: ARegistry, book: string, cls: string, feat: RegExp, ability: AbilityId): Character | undefined {
  let ch: Character = {
    ...newCharacter(),
    name: cls,
    classes: [{ classId: `ID_5ET_CLASS_${book}_${cls}`, level: 4 }],
    race: "ID_5ET_RACE_PHB_DWARF",
    abilityMethod: "manual",
    abilityBase: { strength: 14, dexterity: 15, constitution: 13, intelligence: 12, wisdom: 11, charisma: 10 },
  };
  const pick = (find: (r: Resolved) => { key: string; id: string } | undefined): boolean => {
    const got = find(resolve(ch, reg));
    if (got) ch = { ...ch, selections: { ...ch.selections, [got.key]: [got.id] } };
    return !!got;
  };
  const inSlot = (type: RegExp, name: RegExp, owner?: RegExp) => (r: Resolved) => {
    for (const s of r.slots) {
      if (s.chosen.length || !type.test(s.rule.type) || (owner && !owner.test(s.owner.name))) continue;
      const o = s.options.find((x) => name.test(x.name) && !s.blocked.has(x.id));
      if (o) return { key: s.key, id: o.id };
    }
    return undefined;
  };
  if (!pick(inSlot(/^Feat$/, feat))) return undefined;
  while (
    pick(inSlot(/./, new RegExp(`^(\\+1 )?${ability}( \\+1)?$|increase.*${ability}|\\+1 ${ability}|saving throw.*${ability}`, "i"), feat))
  );
  return ch;
}

/** The export with every mark of Soul Forge taken off, as another program would write it. */
function plain(file: unknown): Record<string, unknown> {
  const f = JSON.parse(JSON.stringify(file)) as { flags?: unknown; items?: { flags?: unknown }[] };
  delete f.flags;
  for (const it of f.items ?? []) delete it.flags;
  return f as Record<string, unknown>;
}

describe.skipIf(!C)("a feat's own ability in an imported file", () => {
  const reg = C ? loadContentSet(homedir() + "/.soulforge-test", "5etools") : undefined!;
  const CLASSES = "BARBARIAN BARD CLERIC DRUID FIGHTER MONK PALADIN RANGER ROGUE SORCERER WARLOCK WIZARD".split(" ");
  for (const book of ["PHB", "XPHB"])
    it(`${book}: Resilient keeps its +1 and its saving throw for every class`, () => {
      const wrong: string[] = [];
      let tried = 0;
      for (const cls of CLASSES)
        for (const ability of ABILITY_IDS) {
          const plainSaves = saves(resolve({ ...newCharacter(), classes: [{ classId: `ID_5ET_CLASS_${book}_${cls}`, level: 4 }] }, reg));
          if (plainSaves.includes(ability)) continue;
          const ch = withFeat(reg, book, cls, /^Resilient$/, ability)!;
          const a = resolve(ch, reg);
          expect(saves(a).sort(), `${cls} ${ability} set up`).toEqual([...plainSaves, ability].sort());
          const base = plain(exportFoundry(a));
          const recorded = plain(exportFoundry(a)) as { items: { name: string; type: string; system: Record<string, unknown> }[] };
          const key = ABILITY_SHORT[ability].toLowerCase();
          recorded.items.find((x) => x.name === "Resilient")!.system.advancement = [
            { type: "AbilityScoreImprovement", value: { type: "asi", assignments: { [key]: 1 } } },
            { type: "Trait", configuration: { mode: "default" }, value: { chosen: [`saves:${key}`] } },
          ];
          for (const [how, file] of [
            ["plain", base],
            ["recorded", recorded as unknown as Record<string, unknown>],
          ] as const) {
            tried++;
            const b = resolve(importForeignCharacter(file, reg).character, reg);
            const lost = [...saves(a)].filter((x) => !saves(b).includes(x));
            const up = ABILITY_IDS.filter((x) => a.stats.get(x) !== b.stats.get(x));
            if (lost.length || up.length) wrong.push(`${cls} ${ability} ${how}: save ${lost.join()} lost, scores differ: ${up.join()}`);
          }
        }
      expect(tried).toBe(12 * 4 * 2);
      expect(wrong).toEqual([]);
    }, 600000);

  it("a Roll20 file keeps it too", () => {
    const ch = withFeat(reg, "XPHB", "WIZARD", /^Resilient$/, "constitution")!;
    const file = JSON.parse(JSON.stringify(exportRoll20(resolve(ch, reg)))) as { character: { attribs: { name: string }[] } };
    file.character.attribs = file.character.attribs.filter((x) => x.name !== "soulforge");
    expect(saves(resolve(importForeignCharacter(file as never, reg).character, reg))).toContain("constitution");
  });

  it("any feat's recorded increase is the one taken (Grappler: Dexterity, with a higher Strength)", () => {
    const ch = withFeat(reg, "XPHB", "FIGHTER", /^Grappler$/, "dexterity")!;
    ch.abilityBase = { ...ch.abilityBase, strength: 17, dexterity: 13 };
    const a = resolve(ch, reg);
    const file = plain(exportFoundry(a)) as { items: { name: string; system: Record<string, unknown> }[] };
    file.items.find((x) => x.name === "Grappler")!.system.advancement = [
      { type: "AbilityScoreImprovement", value: { type: "asi", assignments: { dex: 1 } } },
    ];
    const b = resolve(importForeignCharacter(file as never, reg).character, reg);
    expect(b.stats.get("dexterity")).toBe(a.stats.get("dexterity"));
    const picks = b.slots.filter((s) => s.owner.name === "Grappler").flatMap((s) => s.chosen.map((id) => reg.get(id)!.name));
    expect(picks.join()).toMatch(/dexterity/i);
  });
});
