/**
 * What the fuzz tests share (engineFuzz, importFuzz): a seeded random source, so a failure can be run again, and one
 * change somewhere in a JSON value: a value replaced by something nasty, a key removed, a list tripled.
 */
import type { Character } from "../aurora/character";

export const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Every place in the value: the path to it. */
export function paths(v: Json, at: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] {
  out.push(at);
  if (Array.isArray(v)) v.forEach((x, i) => paths(x, [...at, i], out));
  else if (v && typeof v === "object") for (const k of Object.keys(v)) paths(v[k], [...at, k], out);
  return out;
}

export const NASTY: Json[] = [
  null,
  true,
  0,
  -1,
  -999999,
  30,
  1e9,
  1.5,
  Number.MAX_SAFE_INTEGER,
  "",
  "ID_DOES_NOT_EXIST",
  "__proto__",
  "constructor",
  "<script>alert(1)</script>",
  "x".repeat(5000),
  [],
  {},
  [[]],
  { level: -5 },
  ["ID_DOES_NOT_EXIST", "ID_DOES_NOT_EXIST"],
];

/** One change somewhere in the character: a value replaced, a key removed, a list doubled or emptied. */
export function mutate(ch: Json, rng: () => number): Json {
  const copy = JSON.parse(JSON.stringify(ch)) as Json;
  const all = paths(copy).filter((p) => p.length > 0);
  const path = all[Math.floor(rng() * all.length)];
  let parent = copy as never as Record<string | number, Json>;
  for (const k of path.slice(0, -1)) parent = parent[k] as never;
  const key = path[path.length - 1];
  const roll = rng();
  if (roll < 0.2 && !Array.isArray(parent)) delete parent[key];
  else if (roll < 0.3 && Array.isArray(parent[key]))
    parent[key] = [...(parent[key] as Json[]), ...(parent[key] as Json[]), ...(parent[key] as Json[])];
  else parent[key] = NASTY[Math.floor(rng() * NASTY.length)];
  return copy;
}

/**
 * The work this process has done, in milliseconds of processor time. A fuzz round's limit is against a hang (a cycle
 * walked for ever), so it is measured in work done, not in time passed: in the full check every suite runs at once
 * and a round that does a second of work can take minutes on the clock (it did on 2026-11-24, and failed the run).
 */
export const workMs = (): number => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

/**
 * The character with every optional part in use, each as the app itself writes it: edits to its weapons' attacks, house
 * rules for point buy, the scores of the other methods, decisions a move left, a roll log, favorites, a journal, a
 * form taken, a companion, a counter, a bonus and an attack added by hand, an item of the player's own. A random
 * character has none of these, so damage inside them was never met by the fuzz tests (the audit of 2026-12-24: an
 * attack edit's name that was a number broke the sheet and both exports; point buy costs of null broke the rules
 * check). Made from the character alone, with no dice, so the same character always gains the same parts.
 */
export function withEveryPart(ch: Character): Character {
  const held = ch.inventory.slice(0, 3);
  const first = held[0]?.uid ?? "none";
  const scores = { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 };
  return {
    ...ch,
    playerName: "A player",
    abilityBases: { standard: scores, manual: { ...scores, strength: 17 } },
    pointBuy: { budget: 30, min: 6, max: 16, costs: { 6: -2, 7: -1, 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9, 16: 12 } },
    declined: ch.declined ?? ["ID_NOT_TAKEN|0"],
    taken: ch.taken ?? ["ID_TAKEN|1"],
    acceptedFindings: ["A rule: a detail the table accepted"],
    customStats: [...ch.customStats, { id: "bonus1", stat: "initiative", value: 1, note: "A table ruling" }],
    hpRollLog: ch.hpRollLog ?? { "2": { value: 3, die: 8, by: "app", at: 1764547200000 }, "3": { value: 5, die: 8, by: "player" } },
    inventory: [
      ...ch.inventory,
      {
        uid: "own1",
        id: "",
        qty: 2,
        equipped: false,
        attuned: false,
        twoHanded: false,
        unlocked: false,
        container: first,
        label: "Lucky coin",
        magic: 1,
        custom: { name: "Coin", type: "Gear", weight: 0.1, cost: "1 gp", description: "From home.", ac: 0, damage: "1d4" },
        notes: "Kept in the left boot.",
      },
    ],
    attacks: [
      ...ch.attacks,
      {
        uid: "atk1",
        name: "Bite",
        ability: "strength",
        proficient: true,
        damage: "1d6",
        damageType: "piercing",
        bonus: 1,
        notes: "A ruling",
      },
    ],
    companions: [...ch.companions, { uid: "cmp1", id: "", name: "Mule", hp: 11, notes: "Carries the tent." }],
    resources: [...ch.resources, { id: "res1", name: "Charges", current: 2, max: 3, refresh: "long" }],
    grantedItemsAdded: ch.grantedItemsAdded ?? ["ID_AN_ITEM"],
    priceMultiplier: 1.5,
    rarityPrices: true,
    attackEdits: Object.fromEntries(
      (held.length ? held : [{ uid: "none" }]).map((it, i) => [
        it.uid,
        i === 0
          ? { name: "Requital", bonusAdjust: 1, damage: "1d8+4", damageType: "radiant", notes: "Glows", hidden: false, ammoUid: first }
          : { hidden: i === 1 },
      ]),
    ),
    importReport: "Imported: everything matched.",
    moveDecisions: [
      { key: "ID_A_CLASS|3", older: "ID_OLDER", newer: "ID_NEWER", what: "Older: one book as built, or another" },
      { kind: "repeat", key: "ID_A_CLASS|4", older: "ID_OLDER", newer: "ID_NEWER", what: "A pick taken twice" },
      { kind: "open", key: "ID_A_CLASS|5", older: "", newer: "", what: "A pick with no version" },
      { kind: "drop", key: "language 1", older: "", newer: "", what: "language", options: ["ID_ONE", "ID_OTHER"] },
    ],
    movedFrom: "abc123",
    journal: [
      { uid: "j1", date: "2026-12-01", title: "Session one", text: "We met in a tavern." },
      { uid: "j2", date: "2026-12-08", title: "Session two", text: "" },
    ],
    favorites: [
      { uid: "f1", kind: "weapon", ref: first },
      { uid: "f2", kind: "spell", ref: "ID_A_SPELL" },
      { uid: "f3", kind: "feature", ref: "ID_A_FEATURE" },
      { uid: "f4", kind: "item", ref: first },
    ],
    favoritesHidden: false,
    portrait: "data:image/png;base64,iVBORw0KGgo=",
    checkedWith: "0.31.1",
    play: {
      ...ch.play,
      hp: 5,
      tempHp: 3,
      inspiration: true,
      slotsUsed: { "1": 1 },
      pactUsed: 0,
      hitDiceUsed: 1,
      hitDiceByDie: { "8": 1 },
      conditions: ["Prone"],
      exhaustion: 1,
      concentration: "Bless",
      wildShape: { name: "Wolf", hp: 9, maxHp: 11, kind: "wildshape", creatureId: "ID_A_BEAST", ownHp: false },
      companionHp: { cmp1: 7 },
      deathSaves: { success: 1, fail: 2 },
      featureUses: { ID_A_FEATURE: 1 },
    },
  };
}
