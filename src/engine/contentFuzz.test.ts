/**
 * Hardening, the content side (Chris 2026-11-23: "harden the engine so it can handle all edge cases and doesn't break
 * on anything"). engineFuzz.test.ts damages the character; this damages the CONTENT the character is built on, as a
 * homebrew file, a half-converted book or a spoiled cache could: a feature that grants itself, two that grant each
 * other, a grant of something that does not exist, a choice of minus one or a million picks, a level that is not a
 * number, requirements that do not parse, a statistic defined by itself. Whatever the content holds, loading it,
 * building a character on it, resolving, building the sheet, checking and exporting must not throw and must not hang.
 *
 * Runs on the bundled SRD, so everywhere. CONTENT_FUZZ=<rounds> for a longer run (default 40).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openCharacter } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { buildSheet } from "../aurora/sheet";
import { checkCharacter } from "../aurora/rulesCheck";
import { exportFoundry, exportRoll20 } from "../aurora/exportForeign";
import { randomCharacter } from "../aurora/randomCharacter";
import { ARegistry } from "../aurora/registry";
import { workMs } from "./fuzzKit";
import type { AElement, ARule } from "../aurora/types";

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

const BUNDLE: AElement[] = ["5.1", "5.2"].flatMap(
  (v) => (JSON.parse(readFileSync(join("public", "srd", `srd-${v}.json`), "utf8")) as { elements: AElement[] }).elements,
);
/** The bundle as it was read, element by element: no round may leave a mark on it (the last test of this file). */
const PRISTINE = BUNDLE.map((e) => JSON.stringify(e));
/**
 * Every round shares the bundle and damages copies of single elements, so the bundle is made unchangeable: a damage
 * (or the engine) that writes to an element it did not copy throws at that line, instead of leaving its mark for
 * every later round to build on.
 */
const frozen = (v: unknown): void => {
  if (!v || typeof v !== "object" || Object.isFrozen(v)) return;
  Object.freeze(v);
  for (const x of Object.values(v)) frozen(x);
};
frozen(BUNDLE);
/** The round's own copy of the element at `i`, in the bundle's place: what a damage may change. */
const own = (all: AElement[], i: number): AElement => (all[i] = JSON.parse(JSON.stringify(all[i])) as AElement);
/** The elements a character is made of: damage there is damage a character meets. */
const LIVE = BUNDLE.map((e, i) => (e.rules?.length && /Class|Archetype|Race|Background|Feat|Feature|Trait/.test(e.type) ? i : -1)).filter(
  (i) => i >= 0,
);

const pick = <T>(xs: readonly T[], rng: () => number): T => xs[Math.floor(rng() * xs.length)];
const BAD_TEXT = [
  "",
  "((",
  ")",
  "!",
  "||",
  "&&",
  "[level:abc]",
  "ID_DOES_NOT_EXIST",
  "ID_A||(ID_B&&",
  "x".repeat(4000),
  "{{",
  "__proto__",
  "constructor",
  "toString",
  "hasOwnProperty",
  "valueOf",
];
const BAD_NUMBER = [-1, 0, 1e6, 1e9, NaN, Infinity, 2.5, "3", "many", null] as unknown as number[];

type Damage = { name: string; structural?: boolean; apply: (e: AElement, all: AElement[], rng: () => number) => void };

const rule = (e: AElement, rng: () => number, kind?: ARule["kind"]): ARule | undefined => {
  // An earlier hit on the same element may have left things that are no rules in its list.
  const rules = (Array.isArray(e.rules) ? e.rules : []).filter((r) => r && typeof r === "object" && (!kind || r.kind === kind));
  return rules.length ? pick(rules, rng) : undefined;
};

/** What is wrong in what content says: the shape is right, the meaning is not. */
const SEMANTIC: Damage[] = [
  {
    name: "a grant of itself",
    apply: (e) => void e.rules.push({ kind: "grant", type: e.type, id: e.id }),
  },
  {
    name: "two that grant each other",
    apply: (e, all, rng) => {
      // The second element is changed too, so it is the round's own copy as well (itself, when the pick is `e` again).
      const j = pick(LIVE, rng);
      const other = all[j] === e ? e : own(all, j);
      e.rules.push({ kind: "grant", type: other.type, id: other.id });
      other.rules = [...(Array.isArray(other.rules) ? other.rules : []), { kind: "grant", type: e.type, id: e.id }];
    },
  },
  {
    name: "a grant of something that does not exist",
    apply: (e, _all, rng) => {
      const r = rule(e, rng, "grant");
      if (r && r.kind === "grant") r.id = pick(BAD_TEXT, rng);
      else e.rules.push({ kind: "grant", type: "Class Feature", id: "ID_DOES_NOT_EXIST" });
    },
  },
  {
    name: "a level that is no level",
    apply: (e, _all, rng) => {
      const r = rule(e, rng);
      if (r) r.level = pick(BAD_NUMBER, rng);
    },
  },
  {
    name: "a choice of an impossible number",
    apply: (e, _all, rng) => {
      const r = rule(e, rng, "select");
      if (r && r.kind === "select") r.number = pick(BAD_NUMBER, rng);
      else e.rules.push({ kind: "select", type: "Feat", name: "Anything", supports: "", number: pick(BAD_NUMBER, rng) });
    },
  },
  {
    name: "a choice among nothing that parses",
    apply: (e, _all, rng) => {
      const r = rule(e, rng, "select");
      if (r && r.kind === "select") r.supports = pick(BAD_TEXT, rng);
    },
  },
  {
    name: "a choice that offers its own giver",
    apply: (e) => void e.rules.push({ kind: "select", type: e.type, name: "Itself", supports: e.id, number: 1, default: e.id }),
  },
  {
    name: "requirements that do not parse",
    apply: (e, _all, rng) => {
      const r = rule(e, rng);
      if (r && rng() < 0.6) r.requirements = pick(BAD_TEXT, rng);
      else e.requirements = pick(BAD_TEXT, rng);
    },
  },
  {
    name: "a statistic defined by itself",
    apply: (e, _all, rng) => {
      const name = pick(["ac", "hp", "strength", "speed", "initiative", "proficiency", "level", "wizard:spellcasting:dc"], rng);
      e.rules.push({ kind: "stat", name, value: name });
      e.rules.push({ kind: "stat", name: `${name}:misc`, value: name, bonus: pick(BAD_TEXT, rng) });
    },
  },
  {
    name: "a statistic of nonsense",
    apply: (e, _all, rng) => {
      const r = rule(e, rng, "stat");
      if (r && r.kind === "stat") r.value = pick([...BAD_TEXT, "NaN", "-Infinity", "1e400"], rng);
      else e.rules.push({ kind: "stat", name: "ac", value: pick(BAD_TEXT, rng) });
    },
  },
  {
    name: "a thousand grants of the same thing",
    apply: (e, all, rng) => {
      const other = all[pick(LIVE, rng)];
      for (let i = 0; i < 1000; i++) e.rules.push({ kind: "grant", type: other.type, id: other.id });
    },
  },
];

/** What is wrong in the shape itself: a spoiled cache or a hand-edited file. */
const STRUCTURAL: Damage[] = [
  { name: "no rules list", structural: true, apply: (e) => void ((e as { rules: unknown }).rules = null) },
  { name: "rules that are not rules", structural: true, apply: (e) => void ((e as { rules: unknown }).rules = [null, 3, "grant", {}, []]) },
  { name: "no name", structural: true, apply: (e) => void ((e as { name: unknown }).name = null) },
  { name: "no type", structural: true, apply: (e) => void ((e as { type: unknown }).type = undefined) },
  { name: "supports that is no list", structural: true, apply: (e) => void ((e as { supports: unknown }).supports = "Wizard") },
  { name: "no setters", structural: true, apply: (e) => void ((e as { setters: unknown }).setters = null) },
  { name: "a description that is no text", structural: true, apply: (e) => void ((e as { description: unknown }).description = { a: 1 }) },
  { name: "a sheet that is no sheet", structural: true, apply: (e) => void ((e as { sheet: unknown }).sheet = { descriptions: null }) },
  { name: "the same id twice", structural: true, apply: (e, all) => void all.push({ ...e, name: `${e.name} again`, rules: [] }) },
];

const FILTERS = { legacy: true, playtest: false, unusual: false, scifi: false };

function round(damages: Damage[], rng: () => number): { what: string[]; run: () => void } {
  const all = BUNDLE.slice();
  const what: string[] = [];
  const hits = 1 + Math.floor(rng() * 5);
  for (let h = 0; h < hits; h++) {
    const i = pick(LIVE, rng);
    // Only the damaged element is copied: the rest of the bundle is shared, and must stay as it was.
    const e = own(all, i);
    const d = pick(damages, rng);
    // An earlier hit may have taken this element's rules list away: what it says can then not be damaged further.
    if (!d.structural && !Array.isArray(e.rules)) continue;
    d.apply(e, all, rng);
    what.push(`${d.name} on ${BUNDLE[i].name} (${BUNDLE[i].type})`);
  }
  return {
    what,
    run: () => {
      const reg = new ARegistry();
      reg.addElements(all);
      reg.build();
      for (const level of [1, 5, 20]) {
        const made = randomCharacter(reg, level, FILTERS, rng);
        const { character } = openCharacter(JSON.parse(JSON.stringify(made)), "built on damaged content", (id) => reg.get(id)?.name);
        const r = resolve(character, reg);
        const sh = buildSheet(r);
        checkCharacter(r, sh, []);
        exportFoundry(r);
        exportRoll20(r);
      }
    },
  };
}

// The nightly run of 2026-11-28 (Node 22, round 5 of "both at once"): a grant of "__proto__" came out of the registry
// with an object for its id, because a fix table was read as a plain object, and the engine broke on it. Names every
// object inherits are ordinary text to content: as a grant's id, a statistic's name, a choice's list, an element's own
// id and name, they must find nothing and break nothing.
describe("names every object inherits are only text", () => {
  const WORDS = ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "prototype"];
  it.each(WORDS)(
    "%s as a grant, a statistic, a choice and an element of its own",
    (word) => {
      const all = BUNDLE.slice();
      for (const i of LIVE.slice(0, 400)) {
        const e = own(all, i);
        e.rules.push({ kind: "grant", type: "Class Feature", id: word });
        e.rules.push({ kind: "stat", name: word, value: "1" });
        e.rules.push({ kind: "select", type: "Class Feature", name: word, supports: word, number: 1 });
        e.supports = [...e.supports, word];
      }
      all.push({ ...all[LIVE[0]], id: word, name: word, rules: [{ kind: "grant", type: "Class Feature", id: word }] });
      const reg = new ARegistry();
      reg.addElements(all);
      reg.build();
      for (const e of reg.all())
        for (const r of e.rules) if (r.kind === "grant") expect(typeof r.id, `${e.name}: a grant's id`).toBe("string");
      const rng = seeded(11);
      for (const level of [1, 5, 20]) {
        const made = randomCharacter(reg, level, FILTERS, rng);
        const { character } = openCharacter(JSON.parse(JSON.stringify(made)), "built on damaged content", (id) => reg.get(id)?.name);
        const r = resolve(character, reg);
        const sh = buildSheet(r);
        checkCharacter(r, sh, []);
        exportFoundry(r);
        exportRoll20(r);
      }
    },
    600000,
  );
});

// The nightly runs of 2026-11-29 to 2026-12-03 (Node 22): Alert with a choice of 2.5 feats. The engine keeps the first
// 2.5 picks (two) and two is fewer than 2.5, so the choice was never done; the random character picked for it 600
// times at each level, a minute of work. The door for content now reads the count as a whole number, and the
// auto-fill leaves a choice alone once a pick for it has not counted.
describe("a choice that cannot be filled", () => {
  const withFeatChoice = (number: number) => {
    const all = BUNDLE.slice();
    all.forEach((e, i) => {
      if (e.type !== "Feat" && e.type !== "Race") return;
      all[i] = { ...e, rules: [...e.rules, { kind: "select", type: "Feat", name: "Anything", supports: "", number }] };
    });
    return all;
  };
  const build = (reg: ARegistry, seed: number) => {
    const rng = seeded(seed);
    const t0 = workMs();
    const made = randomCharacter(reg, 20, FILTERS, rng);
    return { made, took: workMs() - t0 };
  };

  it.each(BAD_NUMBER)(
    "of %s picks is a choice of a whole number, and done when that many are taken",
    (n) => {
      const reg = new ARegistry();
      reg.addElements(withFeatChoice(n));
      reg.build();
      const { made, took } = build(reg, 5);
      const r = resolve(made, reg);
      for (const s of r.slots) expect(Number.isInteger(s.rule.number) && s.rule.number >= 0, `${s.rule.name}: ${s.rule.number}`).toBe(true);
      expect(took).toBeLessThan(5000);
    },
    600000,
  );

  it("is left alone by the auto-fill once a pick for it has not counted", () => {
    const reg = new ARegistry();
    reg.addElements(withFeatChoice(1));
    reg.build();
    // Past the door, as content changed in memory would be: every one of those choices now wants 2.5 feats.
    for (const e of reg.all()) for (const r of e.rules) if (r.kind === "select" && r.name === "Anything") r.number = 2.5;
    const { took } = build(reg, 5);
    expect(took).toBeLessThan(5000);
  }, 600000);
});

describe("the engine never breaks on damaged content", () => {
  const N = Number(process.env.CONTENT_FUZZ) || 40;
  const cases: [string, Damage[], number][] = [
    ["content that says what cannot be", SEMANTIC, 20261123],
    ["content of the wrong shape", STRUCTURAL, 20261124],
    ["both at once", [...SEMANTIC, ...STRUCTURAL], 20261125],
  ];
  for (const [title, damages, seed] of cases)
    it(`${title}: ${N} rounds, three characters each, without a throw or a hang`, () => {
      const rng = seeded(seed);
      const broke: string[] = [];
      let slowest = 0;
      let slowestWhat = "";
      for (let i = 0; i < N; i++) {
        const { what, run } = round(damages, rng);
        const t0 = workMs();
        try {
          run();
        } catch (e) {
          if (broke.length < 10)
            broke.push(
              `#${i} [${what.join("; ")}]: ${(e as Error).message.slice(0, 140)} @ ${((e as Error).stack ?? "").split("\n")[1]?.trim().slice(0, 110)}`,
            );
        }
        const took = workMs() - t0;
        // The round's number with its damage: a slow round is found again by its place in the run.
        if (took > slowest) [slowest, slowestWhat] = [took, `round #${i} of seed ${seed} [${what.join("; ")}]`];
      }
      expect(broke).toEqual([]);
      // Damaged content costs no more than a few seconds a round (a cycle must not be walked for ever).
      expect(slowest, slowestWhat).toBeLessThan(20000);
    }, 3600000);

  // The nightly runs of 2026-12-20 to 2026-12-23 (issues 20 to 23) failed on a slow round whose label named damage
  // that costs nothing. The cause was this file: "two that grant each other" changed the second element where it
  // stood, in the bundle all rounds share, so every such round left a grant behind for all the rounds after it. After
  // 400 rounds 87 elements held 96 grants they never had, and a level-20 character built on them made 186 choices
  // where a clean one makes 49. Checked against the bundle as it was read, element by element, after every damage
  // many times over and after rounds run in full; when the whole file runs, the cases above are behind it as well.
  it("leaves the bundle itself as it was, whatever the damage and however many rounds", () => {
    const changed = () => BUNDLE.flatMap((e, i) => (JSON.stringify(e) === PRISTINE[i] ? [] : [`${e?.name} (${e?.type})`]));
    expect(BUNDLE.length).toBe(PRISTINE.length);
    for (const [, damages, seed] of cases) {
      const rng = seeded(seed);
      for (let i = 0; i < 400; i++) round(damages, rng);
    }
    expect(changed().slice(0, 8), "after the damage alone").toEqual([]);
    const rng = seeded(7);
    for (let i = 0; i < 3; i++) {
      try {
        round([...SEMANTIC, ...STRUCTURAL], rng).run();
      } catch {
        /* a throw is the cases' finding, not this one's */
      }
    }
    expect(changed().slice(0, 8), "after rounds run in full").toEqual([]);
    expect(BUNDLE.length).toBe(PRISTINE.length);
  }, 600000);
});
