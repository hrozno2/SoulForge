import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import type { CharacterRecord } from "../aurora/storage";
import { moveAll, moveAllMessage, notYetMoved, updatedRecord } from "./moveAll";

const rec = (id: string, name: string, extra: Partial<Character> = {}): CharacterRecord => ({
  id,
  name,
  summary: "",
  updated: 1,
  data: { ...newCharacter(), name, ...extra },
});

describe("moving every character to 5e.tools", () => {
  it("gives each its 5e.tools version under its own name, pointing at its original, and leaves the originals alone", async () => {
    const a = rec("a", "Ora");
    const b = rec("b", "Chad");
    const saved: { copy: Character; from: string }[] = [];
    const before = JSON.stringify([a, b]);
    const r = await moveAll([a, b], [a, b], {
      move: (ch) => ({ ...ch, importReport: `moved ${ch.name}` }),
      save: async (copy, from) => void saved.push({ copy, from: from.id }),
    });
    expect(r.made).toEqual(["Ora", "Chad"]);
    expect(saved.map((s) => [s.copy.name, s.copy.movedFrom, s.copy.importReport])).toEqual([
      ["Ora", "a", "moved Ora"],
      ["Chad", "b", "moved Chad"],
    ]);
    expect(JSON.stringify([a, b])).toBe(before);
  });

  it("leaves a character alone that already has a copy", async () => {
    const a = rec("a", "Ora");
    const copy = rec("c", "Ora", { movedFrom: "a" });
    const b = rec("b", "Chad");
    expect(notYetMoved([a, b], [a, b, copy]).map((x) => x.id)).toEqual(["b"]);
    const made: string[] = [];
    const r = await moveAll([a, b], [a, b, copy], { move: (ch) => ch, save: async (c) => void made.push(c.name) });
    expect(made).toEqual(["Chad"]);
    expect(r.skipped).toEqual(["Ora"]);
    expect(moveAllMessage(r, false)).toContain("1 character already had an updated copy");
  });

  it("goes on after one fails, and says which and why", async () => {
    const r = await moveAll([rec("a", "Ora"), rec("b", "Chad")], [], {
      move: (ch) => {
        if (ch.name === "Ora") throw new Error("no twin for its class");
        return ch;
      },
      save: async () => undefined,
    });
    expect(r.made).toEqual(["Chad"]);
    expect(r.failed).toEqual([{ name: "Ora", why: "no twin for its class" }]);
    expect(moveAllMessage(r, true)).toContain("Ora (no twin for its class)");
    expect(moveAllMessage(r, true)).toContain("Recently deleted");
  });

  // Chris 2026-11-28: updating everything at once must not reshuffle a library sorted by most recent.
  it("keeps each character's place in the order of most recent", () => {
    const older = { ...rec("a", "Ora"), updated: 1000 };
    const newer = { ...rec("b", "Chad"), updated: 2000 };
    const made = [updatedRecord("x", newer.data, newer, undefined), updatedRecord("y", older.data, older, undefined)];
    expect(made.sort((p, q) => q.updated - p.updated).map((r) => r.name)).toEqual(["Chad", "Ora"]);
    expect(made.map((r) => r.updated)).toEqual([2000, 1000]);
  });
});
