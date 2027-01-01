import { describe, expect, it } from "vitest";
import { withEveryPart } from "../engine/fuzzKit";
import { loadContentSet } from "../engine/testContent";
import { ABILITY_IDS, newCharacter, normalizeCharacter, openCharacter, sanitizeCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { exportFoundry, exportRoll20 } from "./exportForeign";
import { rollAudit } from "./hpRolls";
import { normalizeRules } from "./pointBuy";
import { randomCharacter } from "./randomCharacter";
import { readableCharacter } from "./readable";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

/** A small seeded generator, so a failure names a case that can be run again. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

const JUNK: unknown[] = [null, undefined, 0, -1, 500, NaN, Infinity, "", "x", true, [], {}, [null], [1, "a", {}], { a: null }, "1e9"];

/** One random change somewhere in the object: a key deleted, or a value swapped for junk. */
function damage(value: unknown, rng: () => number): unknown {
  const copy = JSON.parse(JSON.stringify(value)) as unknown;
  const spots: { holder: Record<string, unknown> | unknown[]; key: string | number }[] = [];
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== "object" || depth > 4) return;
    for (const k of Object.keys(v as object)) {
      spots.push({ holder: v as Record<string, unknown>, key: k });
      walk((v as Record<string, unknown>)[k], depth + 1);
    }
  };
  walk(copy, 0);
  const n = 1 + Math.floor(rng() * 3);
  for (let i = 0; i < n && spots.length; i++) {
    const s = spots[Math.floor(rng() * spots.length)];
    if (rng() < 0.25 && !Array.isArray(s.holder)) delete s.holder[s.key as string];
    else (s.holder as Record<string, unknown>)[s.key as string] = JUNK[Math.floor(rng() * JUNK.length)];
  }
  return copy;
}

describe("reading a character from a file or the library (the audit's S6)", () => {
  const reg = loadContentSet("", "srd");

  it("leaves a sound character exactly as it is", () => {
    const rng = seeded(7);
    for (let i = 0; i < 40; i++) {
      const ch = normalizeCharacter(
        randomCharacter(
          reg,
          1 + Math.floor(rng() * 20),
          { legacy: true, playtest: false, unusual: true, scifi: false, modern: false },
          rng,
        ),
      );
      const again = sanitizeCharacter(JSON.parse(JSON.stringify(ch)));
      expect(again.repaired).toEqual([]);
      expect(again.character).toEqual(JSON.parse(JSON.stringify(ch)));
    }
  });

  it("fills in what an older save lacks without calling it damage", () => {
    // As v0.3.0 wrote it, before custom bonuses and counters existed. (A file with no play state or coins at all, which
    // stood here until 2026-12-29, is one no version ever wrote: missingParts.test.ts.)
    const { customStats: _c, resources: _r, ...older } = newCharacter();
    const { character, repaired } = sanitizeCharacter({ ...older, name: "Old", classes: [{ classId: "X", level: 3 }] });
    expect(repaired).toEqual([]);
    expect(character.customStats).toEqual([]);
    expect(character.resources).toEqual([]);
    expect(character.play.deathSaves).toEqual({ success: 0, fail: 0 });
    expect(character.coins.gp).toBe(0);
    expect(character.inventory).toEqual([]);
  });

  it("keeps fields a newer version added", () => {
    const { character } = sanitizeCharacter({ ...newCharacter(), somethingNew: { a: 1 } });
    expect((character as unknown as { somethingNew: unknown }).somethingNew).toEqual({ a: 1 });
  });

  // Until 2026-11-29 such a file was refused. A save file is readable by every version (docs/SAVE-FORMAT.md): it is
  // opened as far as this version understands it, and says so.
  it("opens a file from a newer format as far as it understands it, and says so in words", () => {
    const { character, repaired, damage } = sanitizeCharacter({ ...newCharacter(), name: "Later", version: 3 });
    expect(character.name).toBe("Later");
    expect(repaired).toEqual(["the file's format"]);
    expect(damage[0].detail).toMatch(/saved by a newer Soul Forge \(format 3\)/);
  });

  it("names what it put right", () => {
    const { character, repaired } = sanitizeCharacter({
      ...newCharacter(),
      options: null,
      classes: [{ classId: "A", level: 500 }, { classId: "B", level: 3 }, "Fighter"],
      selections: [],
      coins: { gp: "many" },
    });
    expect(character.options).toEqual([]);
    expect(character.classes).toEqual([{ classId: "A", level: 20 }]);
    expect(character.selections).toEqual({});
    expect(character.coins.gp).toBe(0);
    expect(repaired).toEqual(expect.arrayContaining(["options", "classes", "class levels", "choices", "coins"]));
  });

  it("anything at all opens: not an object, an array, a string", () => {
    for (const raw of [null, undefined, 5, "character", [], [newCharacter()]]) {
      const { character } = sanitizeCharacter(raw);
      expect(() => buildSheet(resolve(character, reg))).not.toThrow();
    }
  });

  it("2,000 damaged characters never crash the reader, the engine or the sheet, and stay sound when read again", () => {
    const rng = seeded(20261110);
    const filters = { legacy: true, playtest: false, unusual: true, scifi: false, modern: false };
    const sound: Character[] = Array.from({ length: 25 }, () => randomCharacter(reg, 1 + Math.floor(rng() * 20), filters, rng));
    for (let i = 0; i < 2000; i++) {
      const raw = damage(sound[i % sound.length], rng);
      let step = "read";
      try {
        const { character } = sanitizeCharacter(raw);
        step = "read again";
        expect(sanitizeCharacter(JSON.parse(JSON.stringify(character))).repaired).toEqual([]);
        step = "resolve";
        const r = resolve(character, reg);
        step = "sheet";
        buildSheet(r);
      } catch (e) {
        // A version number above this one's is refused on purpose, in words.
        if (step === "read" && /newer Soul Forge/.test((e as Error).message)) continue;
        throw new Error(`case ${i} failed at "${step}": ${(e as Error).message}\n${JSON.stringify(raw).slice(0, 1500)}`);
      }
    }
  }, 120_000);
});

describe("the repair report of a damaged character", () => {
  const names: Record<string, string> = { ID_FIGHTER: "Fighter", ID_WIZARD: "Wizard" };
  const nameOf = (id: string) => names[id];

  it("says which part was damaged, what exactly, what was done and where to put it right", () => {
    const raw = {
      ...newCharacter(),
      classes: [{ classId: "ID_FIGHTER", level: 500 }, { classId: "ID_WIZARD", level: 3 }, { level: 2 }],
      selections: { "ID_FIGHTER|1": "Archery", "ID_WIZARD|0": ["A", 7, "B"], "ID_WIZARD|2": ["C"] },
      abilityBase: { ...newCharacter().abilityBase, strength: "strong" },
      coins: { gp: "many" },
      prepared: { Wizard: 5 },
    };
    const { character, repaired } = openCharacter(raw, "hero.json", nameOf, new Date(2026, 10, 12));
    expect(repaired).toEqual(expect.arrayContaining(["classes", "class levels", "choices", "ability scores", "coins", "prepared spells"]));
    const text = character.repairReport!;
    expect(text).toMatch(/^Repair report: hero\.json/);
    expect(text).toContain("Fighter: level was 500; set to 20");
    expect(text).toContain("Wizard was removed: the classes before it already have 20 levels");
    expect(text).toContain("a class entry named no class");
    expect(text).toContain('Fighter, choice 2: was "Archery"; removed');
    expect(text).toContain("Wizard, choice 1: 1 of 3 entries were unreadable and removed");
    expect(text).not.toContain("Wizard, choice 3");
    expect(text).toContain('Strength was "strong", not a number; set to 8');
    expect(text).toContain("Make them again there");
    expect(text).toContain("Prepare your spells again on Magic");
    // The sound picks are kept.
    expect(character.selections).toEqual({ "ID_WIZARD|0": ["A", "B"], "ID_WIZARD|2": ["C"] });
  });

  it("stays on the character through a save and a reopen, and a sound character gets none", () => {
    const { character } = openCharacter({ ...newCharacter(), xp: "lots" }, "a.json");
    expect(character.repairReport).toContain("Experience");
    const again = openCharacter(JSON.parse(JSON.stringify(character)), "the library");
    expect(again.repaired).toEqual([]);
    expect(again.character.repairReport).toBe(character.repairReport);
    expect(openCharacter(newCharacter()).character.repairReport).toBeUndefined();
  });

  it("names every damaged part of 300 damaged characters, each with a detail", () => {
    const rng = seeded(11);
    for (let i = 0; i < 300; i++) {
      // A junk version number can read as a newer format, which is refused, not repaired.
      let out;
      try {
        out = sanitizeCharacter(damage(newCharacter(), rng));
      } catch {
        continue;
      }
      const { repaired, damage: found } = out;
      expect(new Set(found.map((d) => d.part))).toEqual(new Set(repaired));
      for (const d of found) expect(d.detail.length).toBeGreaterThan(5);
    }
  });
});

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const shown = (v: unknown) => (JSON.stringify(v) ?? String(v)).slice(0, 60);

/**
 * Every part of a character the app reads, in the kind it reads it as, and the faults of one that is not. This is the
 * reader's promise written out part by part (the type in character.ts, as a check that runs), so a part whose insides
 * nobody looks at shows here and not on a screen. A choice among words (a counter's refresh, a favorite's kind) is
 * text: a word this version does not know is a newer version's, and is kept.
 */
function shapeFaults(c: Character): string[] {
  const out: string[] = [];
  const want = (ok: boolean, what: string, v: unknown) => {
    if (!ok) out.push(`${what}: ${shown(v)}`);
  };
  const text = (v: unknown, what: string) => want(typeof v === "string", what, v);
  const number = (v: unknown, what: string) => want(typeof v === "number" && Number.isFinite(v), what, v);
  const flag = (v: unknown, what: string) => want(typeof v === "boolean", what, v);
  const texts = (v: unknown, what: string) => want(Array.isArray(v) && v.every((x) => typeof x === "string"), what, v);
  const opt = (check: (v: unknown, what: string) => void) => (v: unknown, what: string) => {
    if (v !== undefined) check(v, what);
  };
  const list = (v: unknown, what: string, each: (x: Obj, at: string) => void) => {
    if (!Array.isArray(v)) return want(false, what, v);
    v.forEach((x, i) => (isObj(x) ? each(x, `${what}[${i}]`) : want(false, `${what}[${i}]`, x)));
  };
  const map = (v: unknown, what: string, each: (x: unknown, at: string) => void) => {
    if (!isObj(v)) return want(false, what, v);
    for (const [k, x] of Object.entries(v)) each(x, `${what}.${k}`);
  };
  const thing = (v: unknown, what: string, each: (x: Obj, at: string) => void) => (isObj(v) ? each(v, what) : want(false, what, v));
  const scores = (v: unknown, what: string) => thing(v, what, (x, at) => ABILITY_IDS.forEach((a) => number(x[a], `${at}.${a}`)));
  const o = c as unknown as Obj;

  want(c.version === 2, "version", c.version);
  for (const k of ["name", "playerName", "notes"]) text(o[k], k);
  number(c.xp, "xp");
  for (const k of ["race", "background", "importReport", "repairReport", "movedFrom", "portrait", "checkedWith"]) opt(text)(o[k], k);
  list(c.classes, "classes", (x, at) => {
    text(x.classId, `${at}.classId`);
    want(Number.isInteger(x.level) && (x.level as number) >= 1 && (x.level as number) <= 20, `${at}.level`, x.level);
  });
  scores(c.abilityBase, "abilityBase");
  for (const a of ABILITY_IDS) want(Number.isInteger(c.abilityBase?.[a]), `abilityBase.${a} is whole`, c.abilityBase?.[a]);
  want(["pointbuy", "standard", "manual"].includes(c.abilityMethod), "abilityMethod", c.abilityMethod);
  opt((v, what) => map(v, what, scores))(c.abilityBases, "abilityBases");
  opt((v, what) =>
    thing(v, what, (x, at) => {
      for (const k of ["budget", "min", "max"]) opt(number)(x[k], `${at}.${k}`);
      opt((costs, w) => map(costs, w, number))(x.costs, `${at}.costs`);
    }),
  )(c.pointBuy, "pointBuy");
  map(c.selections, "selections", texts);
  map(c.prepared, "prepared", texts);
  for (const k of ["options", "extras", "sources"]) texts(o[k], k);
  for (const k of ["declined", "taken", "acceptedFindings", "equipmentAdded", "grantedItemsAdded"]) opt(texts)(o[k], k);
  list(c.customStats, "customStats", (x, at) => {
    text(x.id, `${at}.id`);
    text(x.stat, `${at}.stat`);
    number(x.value, `${at}.value`);
    opt(text)(x.note, `${at}.note`);
  });
  want(c.hpMode === "average" || c.hpMode === "roll", "hpMode", c.hpMode);
  for (const k of ["hpChosen", "rarityPrices", "favoritesHidden"]) opt(flag)(o[k], k);
  map(c.hpRolls, "hpRolls", (x, at) => want(Number.isInteger(x) && (x as number) >= 1, at, x));
  opt((v, what) =>
    map(v, what, (e, at) =>
      thing(e, at, (x) => {
        number(x.value, `${at}.value`);
        number(x.die, `${at}.die`);
        text(x.by, `${at}.by`);
        opt(number)(x.at, `${at}.at`);
      }),
    ),
  )(c.hpRollLog, "hpRollLog");
  list(c.inventory, "inventory", (x, at) => {
    want(typeof x.uid === "string" && !!x.uid, `${at}.uid`, x.uid);
    text(x.id, `${at}.id`);
    number(x.qty, `${at}.qty`);
    flag(x.equipped, `${at}.equipped`);
    flag(x.attuned, `${at}.attuned`);
    opt(flag)(x.twoHanded, `${at}.twoHanded`);
    opt(flag)(x.unlocked, `${at}.unlocked`);
    for (const k of ["container", "label", "pending", "notes"]) opt(text)(x[k], `${at}.${k}`);
    opt(number)(x.magic, `${at}.magic`);
    opt((v, what) =>
      thing(v, what, (cu, w) => {
        text(cu.name, `${w}.name`);
        for (const k of ["type", "cost", "description", "damage"]) opt(text)(cu[k], `${w}.${k}`);
        for (const k of ["weight", "ac"]) opt(number)(cu[k], `${w}.${k}`);
      }),
    )(x.custom, `${at}.custom`);
  });
  thing(c.coins, "coins", (x, at) => ["cp", "sp", "ep", "gp", "pp"].forEach((k) => number(x[k], `${at}.${k}`)));
  list(c.attacks, "attacks", (x, at) => {
    for (const k of ["uid", "name", "damage", "damageType"]) text(x[k], `${at}.${k}`);
    want((ABILITY_IDS as readonly unknown[]).includes(x.ability), `${at}.ability`, x.ability);
    flag(x.proficient, `${at}.proficient`);
    number(x.bonus, `${at}.bonus`);
    opt(text)(x.notes, `${at}.notes`);
  });
  list(c.companions, "companions", (x, at) => {
    for (const k of ["uid", "id", "name"]) text(x[k], `${at}.${k}`);
    opt(number)(x.hp, `${at}.hp`);
    opt(text)(x.notes, `${at}.notes`);
  });
  list(c.resources, "resources", (x, at) => {
    for (const k of ["id", "name", "refresh"]) text(x[k], `${at}.${k}`);
    number(x.current, `${at}.current`);
    number(x.max, `${at}.max`);
  });
  number(c.priceMultiplier ?? 1, "priceMultiplier");
  opt((v, what) =>
    map(v, what, (e, at) =>
      thing(e, at, (x) => {
        list(x.items, `${at}.items`, (i, w) => {
          text(i.id, `${w}.id`);
          text(i.name, `${w}.name`);
          number(i.qty, `${w}.qty`);
        });
        number(x.gp, `${at}.gp`);
      }),
    ),
  )(c.equipmentLedger, "equipmentLedger");
  opt((v, what) =>
    map(v, what, (e, at) =>
      thing(e, at, (x) => {
        for (const k of ["name", "damage", "damageType", "notes", "ammoUid"]) opt(text)(x[k], `${at}.${k}`);
        opt(number)(x.bonusAdjust, `${at}.bonusAdjust`);
        opt(flag)(x.hidden, `${at}.hidden`);
      }),
    ),
  )(c.attackEdits, "attackEdits");
  thing(c.info, "info", (x, at) => Object.keys(newCharacter().info).forEach((k) => text(x[k], `${at}.${k}`)));
  opt((v, what) =>
    list(v, what, (x, at) => {
      for (const k of ["key", "older", "newer", "what"]) text(x[k], `${at}.${k}`);
      opt(text)(x.kind, `${at}.kind`);
      opt(texts)(x.options, `${at}.options`);
    }),
  )(c.moveDecisions, "moveDecisions");
  opt((v, what) => list(v, what, (x, at) => ["uid", "date", "title", "text"].forEach((k) => text(x[k], `${at}.${k}`))))(
    c.journal,
    "journal",
  );
  opt((v, what) => list(v, what, (x, at) => ["uid", "kind", "ref"].forEach((k) => text(x[k], `${at}.${k}`))))(c.favorites, "favorites");
  thing(c.play, "play", (x, at) => {
    want(x.hp === null || (typeof x.hp === "number" && Number.isFinite(x.hp)), `${at}.hp`, x.hp);
    for (const k of ["tempHp", "hitDiceUsed"]) number(x[k], `${at}.${k}`);
    for (const k of ["pactUsed", "exhaustion"]) opt(number)(x[k], `${at}.${k}`);
    flag(x.inspiration, `${at}.inspiration`);
    for (const k of ["slotsUsed", "featureUses"]) map(x[k], `${at}.${k}`, number);
    for (const k of ["hitDiceByDie", "companionHp"]) opt((v, w) => map(v, w, number))(x[k], `${at}.${k}`);
    texts(x.conditions, `${at}.conditions`);
    opt(text)(x.concentration, `${at}.concentration`);
    opt((v, w) =>
      thing(v, w, (f) => {
        text(f.name, `${w}.name`);
        number(f.hp, `${w}.hp`);
        number(f.maxHp, `${w}.maxHp`);
        for (const k of ["kind", "creatureId"]) opt(text)(f[k], `${w}.${k}`);
        opt(flag)(f.ownHp, `${w}.ownHp`);
      }),
    )(x.wildShape, `${at}.wildShape`);
    thing(x.deathSaves, `${at}.deathSaves`, (d, w) => ["success", "fail"].forEach((k) => number(d[k], `${w}.${k}`)));
  });
  return out;
}

/**
 * What of the file is not in the character read from it, as it was: a value changed, a list shortened, a part gone.
 * A part the file does not have (or has as undefined) is not looked at: filling in what an older save lacks is no loss.
 */
function lostFrom(raw: unknown, read: unknown, at = "character"): string[] {
  if (raw === undefined) return [];
  if (raw === null || typeof raw !== "object") return Object.is(raw, read) ? [] : [`${at}: ${shown(raw)} became ${shown(read)}`];
  if (Array.isArray(raw)) {
    if (!Array.isArray(read) || read.length !== raw.length) return [`${at}: ${shown(raw)} became ${shown(read)}`];
    return raw.flatMap((x, i) => lostFrom(x, read[i], `${at}[${i}]`));
  }
  if (!isObj(read)) return [`${at}: ${shown(raw)} became ${shown(read)}`];
  return Object.entries(raw).flatMap(([k, v]) => lostFrom(v, read[k], `${at}.${k}`));
}

describe("the parts of a character a random one never has (the audit of 2026-12-24, findings 92 and 97)", () => {
  const reg = loadContentSet("", "srd");
  const filters = { legacy: true, playtest: false, unusual: true, scifi: false, modern: false };
  /** Everything an open character goes through: the engine, the sheet, the rules check, both exports, its plain words. */
  const everything = (character: Character) => {
    const r = resolve(character, reg);
    const sh = buildSheet(r);
    checkCharacter(r, sh, []);
    exportFoundry(r);
    exportRoll20(r);
    readableCharacter(r);
    rollAudit([character]);
    normalizeRules(character.pointBuy);
  };
  const level5 = () => randomCharacter(reg, 5, filters, seeded(92));

  it("a character with every part in use is sound: read as it is, with nothing repaired", () => {
    const rng = seeded(9);
    for (let i = 0; i < 20; i++) {
      const ch = JSON.parse(JSON.stringify(withEveryPart(randomCharacter(reg, 1 + Math.floor(rng() * 20), filters, rng)))) as Character;
      const { character, repaired } = sanitizeCharacter(ch);
      expect(repaired).toEqual([]);
      expect(character).toEqual(ch);
      expect(shapeFaults(character)).toEqual([]);
      expect(() => everything(character)).not.toThrow();
    }
  });

  // Each of these opened with nothing repaired and then broke a screen or an export: "edit?.name?.trim is not a
  // function" (the sheet and both exports), "Cannot read properties of null (reading '8')" (the rules check), a list
  // that was not one mapped over (the whole app, outside any tab), "reading 'by'" (the hit point dialog).
  it.each([
    ["an attack edit whose name is a number", (c: Character) => ({ attackEdits: { [c.inventory[0].uid]: { name: 5 } } }), "attack edits"],
    [
      "an attack edit whose damage is an object",
      (c: Character) => ({ attackEdits: { [c.inventory[0].uid]: { damage: {} } } }),
      "attack edits",
    ],
    ["an attack edit that is not one", (c: Character) => ({ attackEdits: { [c.inventory[0].uid]: null } }), "attack edits"],
    ["point buy costs of null", () => ({ abilityMethod: "pointbuy", pointBuy: { costs: null } }), "point buy rules"],
    [
      "point buy costs that are no numbers",
      () => ({ abilityMethod: "pointbuy", pointBuy: { budget: "x", costs: { 8: "a", 9: null } } }),
      "point buy rules",
    ],
    ["move decisions that are text", () => ({ moveDecisions: "x" }), "decisions left by the move"],
    ["move decisions that are an object", () => ({ moveDecisions: { a: 1 } }), "decisions left by the move"],
    ["a move decision of null", () => ({ moveDecisions: [null] }), "decisions left by the move"],
    ["a move decision with nothing in it", () => ({ moveDecisions: [{ kind: "drop", options: "all" }] }), "decisions left by the move"],
    ["a roll log entry of null", () => ({ hpRollLog: { "2": null } }), "hit point roll log"],
    ["a roll log entry with no numbers", () => ({ hpRollLog: { "2": { by: "app", value: "six", die: {} } } }), "hit point roll log"],
    [
      "an attack added by hand with nothing right",
      () => ({ attacks: [{ name: 7, ability: "luck", bonus: "high", damage: [], notes: 1 }] }),
      "attacks",
    ],
    [
      "a form whose numbers are text",
      () => ({ play: { ...newCharacter().play, wildShape: { name: {}, hp: "9", maxHp: null } } }),
      "wild shape",
    ],
    [
      "scores of another method that are not scores",
      () => ({ abilityBases: { standard: "x", manual: { strength: "high" } } }),
      "ability scores by method",
    ],
    ["a favorite that points nowhere", () => ({ favorites: [{ uid: 1, kind: {}, ref: null }] }), "favorites"],
    ["a counter whose refresh is a number", () => ({ resources: [{ id: 3, name: "Ki", current: 1, max: 2, refresh: 4 }] }), "counters"],
    ["a bonus whose note is an object", () => ({ customStats: [{ id: "a", stat: "ac", value: 1, note: {} }] }), "custom bonuses"],
    [
      "a companion whose hit points are text",
      () => ({ companions: [{ uid: "a", id: "", name: "Mule", hp: "lots", notes: 4 }] }),
      "companions",
    ],
  ] as [string, (c: Character) => object, string][])("%s is put right, named, and breaks nothing", (_name, part, named) => {
    const base = level5();
    const raw = { ...(JSON.parse(JSON.stringify(base)) as Character), ...part(base) };
    const { character, repaired } = openCharacter(raw, "a damaged file");
    expect(repaired).toContain(named);
    expect(character.repairReport).toContain(`${named.charAt(0).toUpperCase()}${named.slice(1)}:`);
    expect(shapeFaults(character)).toEqual([]);
    expect(() => everything(character)).not.toThrow();
    // Saved and opened again it is sound.
    expect(openCharacter(JSON.parse(JSON.stringify(character)), "saved again").repaired).toEqual([]);
  });

  it("keeps the rest of a damaged part: the edit's other fields, the sound decisions, the readable costs", () => {
    const base = level5();
    const uid0 = base.inventory[0].uid;
    const { character } = sanitizeCharacter({
      ...base,
      attackEdits: { [uid0]: { name: 5, damage: "2d6", bonusAdjust: 2, hidden: true }, other: { notes: "kept" } },
      pointBuy: { budget: 30, min: "low", max: 16, costs: { 8: 0, 9: "one", 10: 2 } },
      moveDecisions: [null, { key: "K|1", older: "A", newer: "B", what: "kept" }, { key: 4 }],
      hpRollLog: { "2": null, "3": { value: 4, die: 8, by: "app" } },
    });
    expect(character.attackEdits).toEqual({ [uid0]: { damage: "2d6", bonusAdjust: 2, hidden: true }, other: { notes: "kept" } });
    expect(character.pointBuy).toEqual({ budget: 30, max: 16, costs: { 8: 0, 10: 2 } });
    expect(character.moveDecisions).toEqual([{ key: "K|1", older: "A", newer: "B", what: "kept" }]);
    expect(character.hpRollLog).toEqual({ "3": { value: 4, die: 8, by: "app" } });
  });

  // A damaged inventory list was reported twice, the second time as a part with no name (":" in the report).
  it("names a damaged list once, as itself", () => {
    const item = { uid: "a", id: "X", qty: 1, equipped: false, attuned: false };
    expect(sanitizeCharacter({ ...newCharacter(), inventory: [null, item] }).repaired).toEqual(["inventory"]);
    expect(sanitizeCharacter({ ...newCharacter(), inventory: "x" }).repaired).toEqual(["inventory"]);
    expect(openCharacter({ ...newCharacter(), inventory: [null, item] }).character.repairReport).toContain("One part of this character");
  });

  it("says so when it rounds a score or a roll that was not a whole number", () => {
    const {
      character,
      repaired,
      damage: found,
    } = sanitizeCharacter({
      ...newCharacter(),
      abilityBase: { ...newCharacter().abilityBase, strength: 10.5 },
      hpMode: "roll",
      hpRolls: { "2": 4.4, "3": 6 },
    });
    expect(character.abilityBase.strength).toBe(11);
    expect(character.hpRolls).toEqual({ "2": 4, "3": 6 });
    expect(repaired).toEqual(["ability scores", "hit point rolls"]);
    expect(found.map((d) => d.detail)).toEqual(["Strength was 10.5; set to 11", "level 2: was 4.4; set to 4"]);
    expect(
      openCharacter({ ...newCharacter(), abilityBase: { ...newCharacter().abilityBase, strength: 10.5 } }).character.repairReport,
    ).toContain("Set your ability scores again on Build, Abilities.");
  });

  it("keeps what a newer version added inside a part, not only beside the parts", () => {
    const raw = {
      ...newCharacter(),
      coins: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0, gems: 3 },
      abilityBase: { ...newCharacter().abilityBase, luck: 12 },
      journal: [{ uid: "j", date: "2026-12-01", title: "One", text: "t", tags: ["a"] }],
      equipmentLedger: { Pack: { items: [{ id: "A", name: "Rope", qty: 1, worn: true }], gp: 2, from: "class" } },
      play: { ...newCharacter().play, deathSaves: { success: 1, fail: 0, stable: true } },
    };
    const { character, repaired } = sanitizeCharacter(JSON.parse(JSON.stringify(raw)));
    expect(repaired).toEqual([]);
    expect(lostFrom(raw, character)).toEqual([]);
  });

  /** As `damage` above, with numbers that are not whole among the junk, and one to three changes anywhere, however deep. */
  const JUNK2: unknown[] = [...JUNK, 0.5, 10.5, 2.25, false, "ID_NOT_THERE", [[]], ["a", null], { name: 5 }, { costs: null }];
  const damaged = (value: unknown, rng: () => number): unknown => {
    const copy = JSON.parse(JSON.stringify(value)) as unknown;
    const spots: { holder: Obj; key: string }[] = [];
    const walk = (v: unknown) => {
      if (!v || typeof v !== "object") return;
      for (const k of Object.keys(v)) {
        spots.push({ holder: v as Obj, key: k });
        walk((v as Obj)[k]);
      }
    };
    walk(copy);
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const s = spots[Math.floor(rng() * spots.length)];
      if (rng() < 0.2 && !Array.isArray(s.holder)) delete s.holder[s.key];
      else s.holder[s.key] = JUNK2[Math.floor(rng() * JUNK2.length)];
    }
    return copy;
  };

  it("3,000 characters with every part, damaged anywhere: each part comes out the kind the app reads, nothing breaks, and nothing is changed without a word", () => {
    const rng = seeded(20261224);
    const sound = Array.from({ length: 30 }, () => withEveryPart(randomCharacter(reg, 1 + Math.floor(rng() * 20), filters, rng)));
    const broke: string[] = [];
    for (let i = 0; i < 3000 && broke.length < 12; i++) {
      const raw = damaged(sound[i % sound.length], rng);
      let step = "read";
      try {
        const { character, repaired, damage: found } = sanitizeCharacter(raw);
        const faults = shapeFaults(character);
        if (faults.length) throw new Error(`not the kind the app reads: ${faults.slice(0, 3).join("; ")}`);
        // Every repair has a part with a name and words for what was done.
        const unnamed = found.filter((d) => d.part.length < 4 || d.detail.length < 6 || !repaired.includes(d.part));
        if (unnamed.length) throw new Error(`a repair with no name or no words: ${JSON.stringify(unnamed.slice(0, 2))}`);
        step = "nothing changed without a word";
        // The format number is the reader's own: any file is read as format 2.
        const lost = repaired.length ? [] : lostFrom({ ...(raw as Obj), version: undefined }, character);
        if (lost.length) throw new Error(`nothing was reported, yet ${lost.slice(0, 3).join("; ")}`);
        step = "read again";
        const again = sanitizeCharacter(JSON.parse(JSON.stringify(character)));
        if (again.repaired.length)
          throw new Error(`read again it is repaired: ${again.damage.map((d) => `${d.part}: ${d.detail}`).join("; ")}`);
        step = "the engine, sheet, check and exports";
        if (i % 4 === 0) everything(character);
      } catch (e) {
        broke.push(`case ${i} at "${step}": ${(e as Error).message.slice(0, 300)}`);
      }
    }
    expect(broke).toEqual([]);
  }, 600_000);
});
