/**
 * Soul Forge's own Foundry and Roll20 exports, read back: the same character, choice by choice (exportRecord.ts).
 * Random characters, single and multiclass, with a state of play: every pick in its choice, each list's prepared
 * spells, attunement, item counts, and what was spent. On the bundled free rules; with SOULFORGE_RULES also on the
 * full 5e.tools content.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import type { Character } from "./character";
import { resolve } from "./engine";
import { exportFoundry, exportRoll20 } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import { randomCharacter } from "./randomCharacter";
import type { ARegistry } from "./registry";
import { hitDicePools, hitDiceSpent, withHitDiceCount } from "./rest";
import { buildSheet } from "./sheet";

const FILTERS = { legacy: true, playtest: false, unusual: false, scifi: false };

/** What must come back the same, by name so a difference reads well. */
function facts(ch: Character, reg: ARegistry) {
  const r = resolve(ch, reg);
  const sheet = buildSheet(r);
  const nm = (id: string) => reg.get(id)?.name ?? id;
  return {
    picks: Object.fromEntries(
      r.slots.filter((s) => !s.listItems && !s.defaulted).map((s) => [`${s.key} ${s.rule.name}`, s.chosen.map(nm)]),
    ),
    prepared: Object.fromEntries(
      Object.entries(ch.prepared)
        .filter(([, v]) => v.length)
        .map(([k, v]) => [k, v.map(nm).sort()]),
    ),
    lists: sheet.casting.map(
      (l) =>
        `${l.name} DC ${l.dc}: ${[...l.cantripsKnown, ...l.spells, ...l.granted]
          .map((p) => nm(p.id))
          .sort()
          .join(", ")}`,
    ),
    extras: ch.extras.map(nm).sort(),
    attuned: ch.inventory
      .filter((i) => i.attuned && i.id)
      .map((i) => nm(i.id!))
      .sort(),
    bundles: ch.inventory
      .filter((i) => i.id && /\(\d+\)$/.test(nm(i.id)))
      .map((i) => `${i.qty} x ${nm(i.id!)}`)
      .sort(),
    play: {
      hp: ch.play.hp,
      tempHp: ch.play.tempHp,
      inspiration: ch.play.inspiration,
      exhaustion: ch.play.exhaustion ?? 0,
      conditions: [...ch.play.conditions].sort(),
      deathSaves: ch.play.deathSaves,
      slots: sheet.casting.flatMap((l) => l.slots.map((s) => `${s.level}${s.pact ? " pact" : ""}: ${s.used}`)),
      dice: hitDiceSpent(ch.play, hitDicePools(sheet)),
    },
    text: [ch.info.backstory, ch.info.allies, ch.notes, ch.playerName],
  };
}

/** Two casters in one character: spells shared between lists, a spellbook, Pact Magic beside spell slots. */
const PAIRS: [string, number, string, number][] = [
  ["ID_5ET_CLASS_XPHB_WIZARD", 5, "ID_5ET_CLASS_XPHB_WARLOCK", 3],
  ["ID_5ET_CLASS_PHB_PALADIN", 6, "ID_5ET_CLASS_PHB_WARLOCK", 3],
  ["ID_5ET_CLASS_XPHB_CLERIC", 5, "ID_5ET_CLASS_XPHB_SORCERER", 4],
  ["ID_5ET_CLASS_PHB_WIZARD", 7, "ID_5ET_CLASS_PHB_WARLOCK", 2],
  ["ID_5ET_CLASS_XPHB_ROGUE", 19, "", 0],
];

function characters(reg: ARegistry, count: number, seed0: number): Character[] {
  let seed = seed0;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: Character[] = [];
  for (let i = 0; i < count; i++) {
    const pair = PAIRS[i];
    const ch = randomCharacter(reg, pair ? pair[1] + pair[3] : 3 + Math.floor(rng() * 17), FILTERS, rng, {
      randomGear: true,
      ...(pair ? { classId: pair[0] } : {}),
      ...(pair?.[2] ? { multiclass: { classId: pair[2], level: pair[3] } } : {}),
    });
    const sheet = buildSheet(resolve(ch, reg));
    const play = {
      ...ch.play,
      hp: 3,
      tempHp: 7,
      inspiration: true,
      exhaustion: 2,
      conditions: ["Poisoned"],
      deathSaves: { success: 1, fail: 2 },
    };
    for (const l of sheet.casting)
      for (const s of l.slots)
        if (s.pact) play.pactUsed = 1;
        else play.slotsUsed = { ...play.slotsUsed, [String(s.level)]: 1 };
    out.push({
      ...ch,
      name: `Random ${i}`,
      playerName: "A Player",
      notes: "First note.\nSecond note.",
      info: { ...ch.info, allies: "The Harpers", backstory: `${"A long story. ".repeat(260).trim()}\n\nA second paragraph & <more>.` },
      play: withHitDiceCount(play, hitDicePools(sheet), 2),
    });
  }
  return out;
}

const roundTrips = (reg: ARegistry, count: number, seed: number) => {
  for (const [name, write] of [
    ["Foundry", exportFoundry],
    ["Roll20", exportRoll20],
  ] as const)
    it(`${name}: the same character comes back`, () => {
      for (const ch of characters(reg, count, seed)) {
        const file = JSON.parse(JSON.stringify(write(resolve(ch, reg)))) as Record<string, unknown>;
        const back = importForeignCharacter(file, reg);
        const label = `${name} ${ch.name} ${ch.classes.map((c) => `${reg.get(c.classId)?.name} ${c.level}`).join(" / ")}`;
        expect(facts(back.character, reg), label).toEqual(facts(ch, reg));
      }
    }, 600000);
};

describe("an export read back, on the bundled rules", () => roundTrips(loadContentSet("", "srd"), 16, 77));

describe("what was changed in the other program stays changed", () => {
  it("a spell deleted or unprepared there does not come back from the record", () => {
    const reg = loadContentSet("", "srd");
    const ch = characters(reg, 1, 77)[0];
    const [gone, unprepared, ...still] = ch.prepared.Wizard;
    const file = JSON.parse(JSON.stringify(exportFoundry(resolve(ch, reg)))) as {
      items: { name: string; system: Record<string, unknown> }[];
    };
    const nm = (id: string) => reg.get(id)!.name;
    file.items = file.items.filter((it) => it.name !== nm(gone));
    file.items.find((it) => it.name === nm(unprepared))!.system.preparation = { mode: "prepared", prepared: false };
    const back = importForeignCharacter(file, reg).character;
    expect(back.prepared.Wizard).toEqual(still);
    const book = resolve(back, reg)
      .slots.filter((s) => /spellbook/i.test(s.rule.name))
      .flatMap((s) => s.chosen);
    expect(book).toContain(unprepared);
    expect(book).not.toContain(gone);
  });
});

const C = process.env.SOULFORGE_RULES;
describe.skipIf(!C)("an export read back, on the full content", () => {
  if (C) roundTrips(loadContentSet(homedir() + "/.soulforge-test", "5etools"), 24, 31);
});
