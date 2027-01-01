/**
 * Channel Divinity of a Cleric and Paladin. 2014: one pool, the second class gives no more uses (PHB 2014 p.164), so one
 * counter. 2024: "You can use this class's Channel Divinity", so a pool for each class. On the free rules, which hold
 * both editions, and on Aurora's content and the whole of 5e.tools'.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { buildFillData } from "../sheets/data";
import { loadContentSet, type ContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { countersOf, spentOf, usageText, withSpent } from "./counters";
import { resolve } from "./engine";
import { exportFoundry } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import type { ARegistry } from "./registry";
import { shortRest } from "./rest";
import { checkCharacter, type RefClass } from "./rulesCheck";
import { buildSheet, type SheetData } from "./sheet";

const CACHE = process.env.SOULFORGE_RULES;
type Row = [name: "Cleric" | "Paladin", year: "2014" | "2024", level: number];

describe.each((CACHE ? ["srd", "5etools", "aurora"] : ["srd"]) as ContentSet[])("on %s", (set) => {
  let loaded: ARegistry | undefined;
  const reg = () => (loaded ??= loadContentSet(`${homedir()}/.soulforge-test`, set));
  const id = ([name, year]: Row) =>
    reg()
      .ofType("Class")
      .find((c) => c.name === name && /^Player.s Handbook|SRD/i.test(c.source) && (c.edition === "2024") === (year === "2024"))!.id;
  const make = (...rows: Row[]): Character => ({ ...newCharacter(), classes: rows.map((x) => ({ classId: id(x), level: x[2] })) });
  const sheetOf = (ch: Character) => buildSheet(resolve(ch, reg()));
  const lines = (sh: SheetData) =>
    sh.features.filter((f) => f.type === "Class Feature" && /^(level \d+: )?channel divinity$/i.test(f.name));
  const counts = (sh: SheetData) => lines(sh).flatMap(countersOf);
  const T = 300000;

  it(
    "2014: one counter, with the higher number",
    () => {
      for (const [rows, max] of [
        [[["Cleric", "2014", 6], ["Paladin", "2014", 3]], 2], // prettier-ignore
        [[["Cleric", "2014", 2], ["Paladin", "2014", 3]], 1], // prettier-ignore
        [[["Paladin", "2014", 3], ["Cleric", "2014", 6]], 2], // prettier-ignore
      ] as [Row[], number][]) {
        const sh = sheetOf(make(...rows));
        expect(counts(sh).map((c) => [c.max, c.when, c.label])).toEqual([[max, "Short Rest", undefined]]);
        // The other class's line says whose uses it has.
        expect(
          lines(sh)
            .filter((f) => f.sharesUses)
            .map((f) => f.sharesUses!.name),
        ).toEqual([rows[0][0]]);
      }
    },
    T,
  );

  it(
    "2014: what an older save has spent under either class counts, and a short rest clears it",
    () => {
      const ch = make(["Cleric", "2014", 6], ["Paladin", "2014", 3]);
      const sh = sheetOf(ch);
      const [pool] = counts(sh);
      const [c, p] = pool.keys;
      const play = (featureUses: Record<string, number>) => ({ ...ch.play, featureUses });
      expect([{ [c]: 1 }, { [p]: 1 }, { [c]: 1, [p]: 1 }, { [c]: 2, [p]: 2 }].map((u) => spentOf(play(u), pool))).toEqual([1, 1, 2, 2]);
      expect(withSpent(play({ [p]: 1 }), pool, 2).featureUses).toEqual({ [c]: 2 });
      // The classes the other way round: the same is spent.
      const [swapped] = counts(sheetOf(make(["Paladin", "2014", 3], ["Cleric", "2014", 6])));
      expect(spentOf(play({ [c]: 1 }), swapped)).toBe(1);
      for (const k of [c, p]) expect(shortRest({ ...ch, play: play({ [k]: 1 }) }, sh).play.featureUses).toEqual({});
      // Out to Foundry and back: as many spent as before, kept once.
      const out = JSON.parse(JSON.stringify(exportFoundry(resolve({ ...ch, play: play({ [c]: 1, [p]: 1 }) }, reg()))));
      expect(importForeignCharacter(out, reg()).character.play.featureUses).toEqual({ [c]: 2 });
    },
    T,
  );

  it(
    "a Foundry file that counts each class's feature: one pool has what both spent, two pools their own",
    () => {
      /** The character's file with these counts on its Channel Divinity items, in order; `plain`: not Soul Forge's own. */
      const file = (ch: Character, spent: number[], plain = false) => {
        const ids = lines(sheetOf(ch))
          .filter((f) => f.usage || f.sharesUses)
          .map((f) => f.id);
        const out = JSON.parse(JSON.stringify(exportFoundry(resolve(ch, reg()))));
        const pools = out.items.filter((it: { flags?: { soulforge?: { id?: string } } }) => ids.includes(it.flags?.soulforge?.id ?? ""));
        expect(pools).toHaveLength(2);
        for (const [i, n] of spent.entries())
          pools[i].system.uses = { max: "2", spent: n, recovery: [{ period: "sr", type: "recoverAll" }] };
        if (plain) for (const x of [out, ...out.items]) if (x.flags) delete x.flags.soulforge;
        return importForeignCharacter(out, reg());
      };
      const old = make(["Cleric", "2014", 6], ["Paladin", "2014", 3]);
      const [pool] = counts(sheetOf(old));
      const now = make(["Cleric", "2024", 6], ["Paladin", "2024", 3]);
      const [cleric, paladin] = counts(sheetOf(now));
      for (const plain of [false, true]) {
        // As version 0.32 wrote it, and as Foundry itself keeps it: a count on each class's item.
        for (const [spent, sum] of [
          [[1, 0], 1],
          [[0, 1], 1],
          [[1, 1], 2],
        ] as [number[], number][]) {
          // prettier-ignore
          const { character, notes } = file(old, spent, plain);
          expect(character.play.featureUses).toEqual({ [pool.key]: sum });
          expect(notes.join("\n")).not.toMatch(/keeps no count for/);
        }
        expect(file(now, [2, 1], plain).character.play.featureUses).toEqual({ [cleric.key]: 2, [paladin.key]: 1 });
      }
    },
    T,
  );

  it(
    "2024: a pool for each class, named, and each class's options spend its own",
    () => {
      const sh = sheetOf(make(["Cleric", "2024", 6], ["Paladin", "2024", 9]));
      expect(counts(sh).map((c) => [c.label, c.max])).toEqual([["Cleric", 3], ["Paladin", 2]]); // prettier-ignore
      const [cleric, paladin] = lines(sh).map((f) => f.id);
      const spends = (name: RegExp) => sh.features.find((f) => name.test(f.name) && f.consumes)?.consumes?.id;
      expect(spends(/turn undead/i)).toBe(cleric);
      expect(spends(/abjure foes/i)).toBe(paladin);
      const printed = buildFillData(
        resolve(make(["Cleric", "2024", 2], ["Paladin", "2024", 3]), reg()),
        sheetOf(make(["Cleric", "2024", 2], ["Paladin", "2024", 3])),
      );
      expect(
        printed.featureList
          .filter((f) => /channel divinity$/i.test(f.name))
          .map((f) => f.usage)
          .join(" "),
      ).toMatch(/Cleric 2\/Long Rest.*Paladin 2\/Long Rest/);
    },
    T,
  );

  it(
    "one class of each edition: the 2024 one has its own pool, the 2014 one its own beside it",
    () => {
      const of = (...rows: Row[]) =>
        lines(sheetOf(make(...rows)))
          .filter((f) => f.usage)
          .map((f) => usageText(f).replace(/ \(one.*/, ""));
      expect(of(["Cleric", "2014", 6], ["Paladin", "2024", 3])).toEqual(["Cleric 2/Short Rest", "Paladin 2/Long Rest"]);
      expect(of(["Cleric", "2024", 6], ["Paladin", "2014", 3])).toEqual(["Cleric 3/Long Rest", "Paladin 1/Short Rest"]);
    },
    T,
  );

  it("one class alone is as it was", () => {
    const [f] = lines(sheetOf(make(["Cleric", "2014", 6])));
    expect([f.usage, f.usageLabel, f.sharedKeys]).toEqual(["2/Short Rest", undefined, undefined]);
  }, 300000);

  it(
    "the rules check counts them the same way",
    () => {
      const ref = (name: string, edition: string, counters: RefClass["counters"]) =>
        ({
          name,
          source: edition === "one" ? "XPHB" : "PHB",
          edition,
          counters,
          saves: [],
          asiLevels: [],
          features: [],
          subclasses: [],
        }) as unknown as RefClass;
      const table = (steps: [number, number][]) =>
        Array.from({ length: 20 }, (_, i) => steps.filter(([lv]) => lv <= i + 1).pop()?.[1] ?? 0);
      const refs = [
        ref("Cleric", "one", { "Channel Divinity": table([[2, 2], [6, 3], [18, 4]]) }), // prettier-ignore
        ref("Paladin", "one", { "Channel Divinity": table([[3, 2], [11, 3]]) }), // prettier-ignore
        ref("Cleric", "classic", {}),
        ref("Paladin", "classic", {}),
      ];
      const found = (ch: Character, change: (sh: SheetData) => SheetData = (x) => x) =>
        checkCharacter(resolve(ch, reg()), change(sheetOf(ch)), refs)
          .filter((f) => f.rule === "Feature uses by level")
          .map((f) => f.detail);
      const old = make(["Cleric", "2014", 6], ["Paladin", "2014", 3]);
      const now = make(["Cleric", "2024", 6], ["Paladin", "2024", 3]);
      expect(found(old)).toEqual([]);
      expect(found(now)).toEqual([]);
      expect(found(make(["Cleric", "2024", 6], ["Paladin", "2014", 3]))).toEqual([]);
      // As the sheets were: two counters for the one pool, and the Cleric's number on the Paladin.
      const all = (usage: string) => (sh: SheetData) => ({
        ...sh,
        features: sh.features.map((f) => (lines(sh).includes(f) ? { ...f, usage } : f)),
      });
      expect(found(old, all("2/Short Rest"))).toHaveLength(1);
      expect(found(now, all("3/Long Rest"))).toEqual(["Paladin 3: Channel Divinity 3 (class table: 2)"]);
    },
    T,
  );
});
