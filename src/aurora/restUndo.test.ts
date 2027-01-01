import { describe, expect, it } from "vitest";
import { newCharacter, type Character, type PlayState, type Resource } from "./character";
import { hitDicePools, longRest, shortRest, spendHitDie, withExhaustion, withSlotUsed, type RestRules } from "./rest";
import { canUndoRest, offerOf, restChanged, undoRest, type RestKind } from "./restUndo";
import type { CastingLine, SheetData } from "./sheet";

const line = (name: string, levels: number[], more: Partial<CastingLine> = {}): CastingLine =>
  ({
    name,
    ability: "charisma",
    slots: levels.map((level) => ({ level, total: 2, used: 0, pact: !!more.pactLevel })),
    cantripsKnown: [],
    spells: [],
    granted: [],
    ...more,
  }) as unknown as CastingLine;
const counter = (id: string, refresh: Resource["refresh"]): Resource => ({ id, name: id, current: 0, max: 3, refresh });
// Warlock 3 / Wizard 2 with a feature of each kind a rest treats differently.
const sheet = {
  hp: 31,
  level: 5,
  hitDice: [
    { die: 8, count: 3, classId: "W", name: "Warlock" },
    { die: 6, count: 2, classId: "Z", name: "Wizard" },
  ],
  casting: [line("Warlock", [2], { pactLevel: 2, granted: [{ id: "MISTY", uses: "1/Short Rest" }] as never }), line("Wizard", [1])],
  features: [
    { id: "rage", usage: "3/Long Rest (one on a Short Rest)" },
    { id: "wind", usage: "1/Short Rest" },
    { id: "wand", usage: "4/Dawn (regains 1d4)" },
  ],
} as unknown as SheetData;
const withPlay = (play: Partial<PlayState>, more: Partial<Character> = {}): Character => {
  const c = newCharacter();
  return { ...c, name: "Mira", ...more, play: { ...c.play, ...play } };
};
const spent = () =>
  withPlay(
    {
      hp: 3,
      tempHp: 4,
      inspiration: true,
      conditions: ["Prone"],
      wildShape: { name: "Wolf", hp: 5, maxHp: 11 },
      companionHp: { owl: 1 },
      slotsUsed: { "1": 2 },
      pactUsed: 2,
      featureUses: { rage: 2, wind: 1, wand: 3, "spell:MISTY": 1 },
      deathSaves: { success: 1, fail: 2 },
      exhaustion: 2,
      concentration: "Bless",
      hitDiceByDie: { "8": 3, "6": 1 },
      hitDiceUsed: 4,
    },
    { resources: [counter("s", "short"), counter("l", "long"), counter("n", "none")] },
  );
const take = (c: Character, kind: RestKind, rules: RestRules = "2014", roll = () => 2) => {
  const after = kind === "long" ? longRest(c, sheet, rules, roll) : shortRest(c, sheet);
  return { after, offer: offerOf(kind, "me", c, after) };
};
const text = (c: Character) => JSON.stringify(c);

describe("taking back a rest", () => {
  for (const rules of ["2014", "2024"] as const)
    for (const kind of ["long", "short"] as const)
      it(`a ${kind} rest (${rules}) is put back exactly, whatever it changed`, () => {
        const before = spent();
        const { after, offer } = take(before, kind, rules);
        expect(restChanged(offer)).toBe(true);
        expect(text(after)).not.toBe(text(before));
        const undone = undoRest(after, "me", offer);
        expect(undone).toEqual(before);
        expect(Object.keys(undone.play).sort()).toEqual(Object.keys(before.play).sort());
      });

  it("a rest writes the play state and the counters, and nothing else of the character", () => {
    const before = spent();
    for (const kind of ["long", "short"] as const) {
      const { after } = take(before, kind);
      expect({ ...after, play: before.play, resources: before.resources }).toEqual(before);
    }
  });

  it("an older save gets no field it did not have", () => {
    const before = withPlay({ hp: null, hitDiceUsed: 2, slotsUsed: { "2": 1 } });
    for (const kind of ["long", "short"] as const) {
      const { after, offer } = take(before, kind);
      const undone = undoRest(after, "me", offer);
      expect(undone.play.hp).toBeNull();
      expect("pactUsed" in undone.play).toBe(false);
      expect("hitDiceByDie" in undone.play).toBe(false);
      expect("exhaustion" in undone.play).toBe("exhaustion" in before.play);
      expect(undone).toEqual(before);
    }
  });

  it("charges that came back by a die return to the exact count", () => {
    const before = spent();
    const { after, offer } = take(before, "long");
    expect(after.play.featureUses).toEqual({ wand: 1 });
    expect(undoRest(after, "me", offer).play.featureUses).toEqual(before.play.featureUses);
  });

  it("what the player did after the rest stays", () => {
    const long = take(spent(), "long");
    const edited: Character = {
      ...long.after,
      name: "Mirabel",
      xp: 900,
      inventory: [{ uid: "r", qty: 1, equipped: false, attuned: false } as Character["inventory"][number]],
      play: { ...long.after.play, inspiration: false, conditions: ["Poisoned"] },
    };
    expect(canUndoRest(edited, "me", long.offer)).toBe(true);
    const undone = undoRest(edited, "me", long.offer);
    expect(undone).toMatchObject({ name: "Mirabel", xp: 900, inventory: edited.inventory });
    expect(undone.play).toEqual({ ...spent().play, inspiration: false, conditions: ["Poisoned"] });

    // Hit dice spent during a short rest are the player's own healing: taking back the rest keeps them.
    const short = take(withPlay({ hp: 3, featureUses: { wind: 1 } }), "short");
    const healed = { ...short.after, play: { ...spendHitDie(short.after.play, hitDicePools(sheet), 8), hp: 9 } };
    const back = undoRest(healed, "me", short.offer).play;
    expect(back).toMatchObject({ hp: 9, hitDiceUsed: 1, featureUses: { wind: 1 } });
  });

  it("is not offered once something the rest gave back has changed", () => {
    const { after, offer } = take(spent(), "long");
    const later: Character[] = [
      { ...after, play: { ...after.play, hp: 20 } },
      { ...after, play: withSlotUsed(after.play, { level: 1 }, 1) },
      { ...after, play: withSlotUsed(after.play, { level: 2, pact: true }, 1) },
      { ...after, resources: after.resources.map((x) => (x.id === "l" ? { ...x, current: 1 } : x)) },
    ];
    for (const c of later) {
      expect(canUndoRest(c, "me", offer)).toBe(false);
      expect(undoRest(c, "me", offer)).toBe(c);
    }
  });

  it("2014 rules: exhaustion 4 and the halved maximum come back together", () => {
    const before = { ...withPlay({}), play: withExhaustion(withPlay({}).play, 4, sheet.hp, "2014") };
    expect(before.play.hp).toBe(15);
    const { after, offer } = take(before, "long");
    expect(after.play).toMatchObject({ hp: 31, exhaustion: 3 });
    expect(undoRest(after, "me", offer).play).toMatchObject({ hp: 15, exhaustion: 4 });
  });

  it("two rests are taken back one at a time, the last first", () => {
    const start = spent();
    const first = take(start, "long");
    const second = take(first.after, "long");
    expect(canUndoRest(second.after, "me", first.offer)).toBe(false);
    const one = undoRest(second.after, "me", second.offer);
    expect(canUndoRest(one, "me", first.offer)).toBe(true);
    expect(undoRest(one, "me", first.offer)).toEqual(start);
  });

  it("is never put into another character", () => {
    const { after, offer } = take(spent(), "long");
    expect(canUndoRest(after, "someone else", offer)).toBe(false);
    expect(undoRest(after, "someone else", offer)).toBe(after);
  });

  it("a rest with nothing to bring back changed nothing", () => {
    expect(restChanged(take(withPlay({ pactUsed: 0 }), "short").offer)).toBe(false);
  });

  it("a nought the rest only writes out brought nothing back", () => {
    // A new Warlock has no count of Pact Magic slots yet, and a use ticked and cleared again is kept as 0.
    for (const play of [{}, { featureUses: { wind: 0 } }]) {
      const { after, offer } = take(withPlay(play), "short");
      expect(after.play.pactUsed).toBe(0);
      expect(restChanged(offer)).toBe(false);
    }
    // An older save's pact slot, counted under its spell level, did come back.
    expect(restChanged(take(withPlay({ slotsUsed: { "2": 1 } }), "short").offer)).toBe(true);
  });
});
