/**
 * "Include the entire spellbook" for Foundry and Roll20 (Chris, 2027-01-02): every spell the character can prepare is in
 * the file, those not prepared today unticked, so they can be prepared there; and the file still comes back as the same
 * character, with what was ticked in the other program prepared.
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { exportFoundry, exportRoll20, listSpells } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import { buildSheet, preparePool } from "./sheet";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const reg = loadContentSet("", "srd");
const clean = (x: unknown): Json => JSON.parse(JSON.stringify(x)) as Json;

/** A caster of these classes with two spells of each list prepared. */
function caster(...classes: [string, number][]): Character {
  const ch: Character = {
    ...newCharacter(),
    name: "Lists",
    abilityMethod: "manual",
    abilityBase: { strength: 10, dexterity: 10, constitution: 12, intelligence: 16, wisdom: 16, charisma: 16 },
    classes: classes.map(([classId, level]) => ({ classId: `ID_5ET_CLASS_${classId}`, level })),
  };
  const r = resolve(ch, reg);
  const prepared: Record<string, string[]> = {};
  for (const line of buildSheet(r).casting.filter((l) => l.prepare)) {
    const own = new Set([...line.granted, ...line.spells].map((p) => p.id));
    prepared[line.name] = preparePool(r, line)
      .filter((e) => !own.has(e.id))
      .slice(0, 2)
      .map((e) => e.id);
  }
  return { ...ch, prepared };
}

/** The leveled spells a file lists, by name, with whether each is ticked as prepared. */
const inFoundry = (f: Json) =>
  new Map<string, boolean>(
    f.items.filter((i: Json) => i.type === "spell" && i.system.level > 0).map((i: Json) => [i.name, i.system.preparation.prepared]),
  );
const roll20Rows = (f: Json) => {
  const rows = new Map<string, Json>();
  for (const a of f.character.attribs as Json[]) {
    const m = /^repeating_spell-[1-9]_([^_]+)_(.+)$/.exec(a.name);
    if (m) rows.set(m[1], { ...rows.get(m[1]), [m[2]]: a });
  }
  return [...rows.values()];
};
const inRoll20 = (f: Json) =>
  new Map<string, boolean>(
    roll20Rows(f).map((x) => [x.spellname.current.replace(" (A)", ""), x.spellprepared.current == 1 || /\(A\)/.test(x.spellname.current)]),
  );

const FORMATS = [
  ["Foundry", exportFoundry, inFoundry],
  ["Roll20", exportRoll20, inRoll20],
] as const;

describe.each(FORMATS)("the entire spellbook in a %s file", (format, write, read) => {
  it.each([
    ["a 2014 Cleric", [["PHB_CLERIC", 5]]],
    ["a 2024 Druid", [["XPHB_DRUID", 5]]],
    ["a Cleric and Paladin, whose lists share spells", [["PHB_CLERIC", 5], ["PHB_PALADIN", 4]]], // prettier-ignore
  ] as [string, [string, number][]][])("%s", (_who, classes) => {
    const ch = caster(...classes);
    const r = resolve(ch, reg);
    const sheet = buildSheet(r);
    const ready = new Set(sheet.casting.flatMap((l) => [...l.spells, ...l.granted]).map((p) => reg.get(p.id)!.name));
    const all = new Set(sheet.casting.filter((l) => l.prepare).flatMap((l) => preparePool(r, l).map((e) => e.name)));
    const few = read(clean(write(r)));
    const file = clean(write(r, { allSpells: true }));
    const whole = read(file);
    // Without it, as before.
    expect([...few.keys()].sort()).toEqual([...ready].filter((n) => few.has(n)).sort());
    expect(all.size).toBeGreaterThan(few.size + 10);
    for (const n of all) expect([n, whole.has(n)]).toEqual([n, true]);
    // Each spell once, and only what was ready is ticked.
    const names = format === "Foundry" ? file.items.filter((i: Json) => i.type === "spell").map((i: Json) => i.name) : [];
    expect(new Set(names).size).toBe(names.length);
    expect([...whole].filter(([, on]) => on)).toEqual([...few].filter(([, on]) => on));
    expect(listSpells(r, sheet)).toHaveLength(whole.size - few.size);

    // Read back: the same character, and no word about fifty spells that are only on the list.
    const back = importForeignCharacter(file, reg);
    expect(back.character.prepared).toEqual(ch.prepared);
    expect(back.character.extras).toEqual(ch.extras);
    expect(back.character.selections).toEqual(ch.selections);
    expect(back.notes.filter((n) => /spell list but not prepared/.test(n))).toEqual([]);
    expect(back.missing).toEqual([]);
  });

  it("a spell ticked there is prepared when the file comes back", () => {
    const ch = caster(["PHB_CLERIC", 5]);
    const file = clean(write(resolve(ch, reg), { allSpells: true }));
    const name = "Spirit Guardians";
    expect(read(file).get(name)).toBe(false);
    if (format === "Foundry") file.items.find((i: Json) => i.name === name).system.preparation.prepared = true;
    else roll20Rows(file).find((x) => x.spellname.current === name)!.spellprepared.current = 1;
    const back = importForeignCharacter(file, reg).character;
    const names = Object.values(back.prepared).flatMap((ids) => ids.map((id) => reg.get(id)!.name));
    expect(names).toHaveLength(3);
    expect(names).toContain(name);
    expect(back.extras).toEqual([]);
  });

  it("a file without Soul Forge's own record gains no spells by hand either", () => {
    const file = clean(write(resolve(caster(["PHB_CLERIC", 5]), reg), { allSpells: true }));
    if (format === "Foundry") {
      delete file.flags;
      for (const i of file.items) delete i.flags;
    } else file.character.attribs = file.character.attribs.filter((a: Json) => a.name !== "soulforge");
    const back = importForeignCharacter(file, reg).character;
    expect(back.extras).toEqual([]);
    expect(Object.values(back.prepared).flat()).toHaveLength(2);
  });

  it("a wizard's spellbook goes out whole as it is, the unprepared unticked", () => {
    let ch = caster(["PHB_WIZARD", 3]);
    let r = resolve(ch, reg);
    for (let s; (s = r.slots.find((x) => /spellbook/i.test(x.rule.name) && !x.chosen.length)); r = resolve(ch, reg))
      ch = { ...ch, selections: { ...ch.selections, [s.key]: s.options.filter((o) => !r.ids.has(o.id) && !s.blocked.has(o.id)).slice(0, s.rule.number).map((o) => o.id) } }; // prettier-ignore
    const line = buildSheet(r).casting[0];
    ch = { ...ch, prepared: { [line.name]: [line.spells[0].id] } };
    r = resolve(ch, reg);
    const book = buildSheet(r).casting[0].spells.map((p) => reg.get(p.id)!.name);
    expect(book.length).toBeGreaterThan(5);
    expect(listSpells(r)).toEqual([]);
    const got = read(clean(write(r)));
    expect([...got.keys()].sort()).toEqual([...book].sort());
    expect([...got].filter(([, on]) => on)).toHaveLength(1);
  });
});
