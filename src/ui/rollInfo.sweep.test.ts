/**
 * Every spell's roll chips against what 5e.tools' data tags (RULES_TIER=rolls, in the gates). The chips are read from
 * the spell's words; the data marks the same facts by hand: `{@damage 8d6}`, `savingThrow`, `spellAttack`,
 * `scalingLevelDice` and `{@scaledamage 8d6|3-9|1d6}`. The two readings share no code. A difference fails the run
 * until it is fixed in the reader or judged in DECIDED with its reason.
 */
import { expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadContentSet } from "../engine/testContent";
import { parseRollInfo, scaleDamage, upcastOf } from "./rollInfo";

const C = process.env.SOULFORGE_RULES;

/** Judged by reading the spell. Key: the kind of difference and the spell. */
const DECIDED: Record<string, string> = {
  "saves: Fizban's Platinum Shield (FTD)":
    "the text describes Evasion against others' Dexterity saves; a chip without a DC, harmless, and the words are there",
  "saves: Summon Draconic Spirit (FTD)": "the save is in the spirit's stat block, which is not the spell's text",
  "tagged damage without a chip: Call Lightning (PHB)": "1d10 is what a higher slot adds; the chip is the 3d10",
  "tagged damage without a chip: Call Lightning (XPHB)": "as the 2014 one",
  "a higher slot: Color Spray (PHB)": "6d10 is hit points of creatures affected, not damage: no chip",
  "a higher slot: Sleep (PHB)": "5d8 is hit points of creatures affected, not damage: no chip",
  "tagged damage without a chip: Delayed Blast Fireball (PHB)": "1d6 is what each turn of waiting adds; the chip is the base 12d6",
  "tagged damage without a chip: Delayed Blast Fireball (XPHB)": "as the 2014 one",
  "a higher slot: Elemental Weapon (PHB)":
    "rises in two set steps (2d4 with a 5th or 6th level slot, 3d4 from 7th), not by slot level; the chip stays 1d4 (known, not built)",
  "spell attack: Booming Blade (TCE)": "a melee attack with a weapon; the data files it under spell attacks",
  "spell attack: Green-Flame Blade (TCE)": "a melee attack with a weapon; the data files it under spell attacks",
  "a higher slot's dice not of one size: Chaos Bolt (XGE)": "2d8 + 1d6 with a d6 more a level; rollInfo.wording.test.ts holds it",
  "saves: Synaptic Static (XGE)": "the Constitution saves are the target's own concentration saves, which the spell takes a d6 from",
  "saves: Synaptic Static (XPHB)": "as the 2014 one",
  "saves: Banishing Smite (XPHB)": "the text asks a Charisma save; the data leaves it out",
  "spell attack: Conjure Fey (XPHB)": "the text says 'make a melee spell attack'; the data leaves it out",
  "tagged damage without a chip: Divine Smite (XPHB)":
    "1d8 is the extra against a Fiend or Undead and what a higher slot adds; the chip is the 2d8",
  "saves: Earthquake (XPHB)": "the 2024 text asks Dexterity saves only; the data kept the 2014 Constitution save",
  "a higher slot's dice not of one size: Heal (XPHB)": "70 points and 10 a level: no dice",
  "a higher slot's dice not of one size: Ice Storm (XPHB)":
    "the data's tag starts from the 2014 2d8; the 2024 text and the chip say 2d10, a d10 more a level",
  "saves: Symbol (XPHB)": "the 2024 text has no Intelligence save (Insanity became Wisdom); the data kept the 2014 list",
};

type Raw = {
  name: string;
  source: string;
  level: number;
  _copy?: unknown;
  entries?: unknown;
  entriesHigherLevel?: unknown;
  savingThrow?: string[];
  spellAttack?: string[];
  scalingLevelDice?: { scaling: Record<string, string> } | { scaling: Record<string, string> }[];
};
const flat = (x: unknown): string =>
  typeof x === "string"
    ? x
    : Array.isArray(x)
      ? x.map(flat).join(" ")
      : x && typeof x === "object"
        ? Object.values(x).map(flat).join(" ")
        : "";
const tight = (s: string) => s.replace(/\s+/g, "");
/** The dice of a chip without the flat number the reader adds from the character ("1d8+4" for the spellcasting modifier). */
const dice = (s: string) => s.replace(/\+\d+$/, "");

it.skipIf(!C || process.env.RULES_TIER !== "rolls")("every spell's chips say what the data tags", () => {
  const reg = loadContentSet(C!, "5etools");
  const dir = join(C!, "5etools-data", "spells");
  const spells = reg.ofType("Spell");
  const found: string[] = [];
  const used = new Set<string>();
  const add = (kind: string, who: string, what: string) => {
    const key = `${kind}: ${who}`;
    if (key in DECIDED) used.add(key);
    else found.push(`${key}: ${what}`);
  };
  let compared = 0;
  for (const f of readdirSync(dir).filter((x) => /^spells-.*\.json$/.test(x))) {
    for (const s of ((JSON.parse(readFileSync(join(dir, f), "utf8")) as { spell?: Raw[] }).spell ?? []).filter((x) => !x._copy)) {
      const named = spells.filter((e) => e.name === s.name);
      const el =
        named.find((e) => e.id.toUpperCase().includes(s.source.toUpperCase().replace(/[^A-Z0-9]/g, ""))) ??
        (named.length === 1 ? named[0] : undefined);
      const who = `${s.name} (${s.source})`;
      if (!el) {
        add("no element", who, `${named.length} of that name`);
        continue;
      }
      compared++;
      const main = flat(s.entries);
      const high = flat(s.entriesHigherLevel);
      const ctx = {
        spellDc: 15,
        proficiency: 3,
        mods: { strength: 0, dexterity: 2, constitution: 1, intelligence: 4, wisdom: 1, charisma: 0 },
        level: 1,
      };
      const info = parseRollInfo(el.description, ctx);
      const chips = info.damage.map((d) => d.expr);
      const same = (chip: string, tag: string) => chip === tag || dice(chip) === tag;

      // Damage: what the text tags as damage dice, apart from the steps a cantrip's own paragraph lists.
      const tagged = [...main.matchAll(/\{@damage ([^}|]+)/g)].map((m) => tight(m[1]));
      const scaling = s.scalingLevelDice ? [s.scalingLevelDice].flat().flatMap((x) => Object.values(x.scaling).map(tight)) : [];
      const base = [...new Set(tagged.filter((t, i) => i === 0 || !scaling.includes(t)))];
      if (base.length && !chips.length) add("damage with no chip", who, base.join(", "));
      for (const c of chips)
        if (!tagged.some((t) => same(c, t)))
          add("a chip the data does not tag", who, `${c} (tagged ${[...new Set(tagged)].join(", ") || "none"})`);
      if (chips.length)
        for (const t of base)
          if (!chips.some((c) => same(c, t)) && /^\d+d\d+(\+\d+)?$/.test(t))
            add("tagged damage without a chip", who, `${t} (chips ${chips.join(", ")})`);

      // Saves and the spell attack.
      const want = [...new Set((s.savingThrow ?? []).map((x) => x.toLowerCase()))].sort().join(", ");
      const got = info.saves
        .map((x) => x.ability.toLowerCase())
        .sort()
        .join(", ");
      if (want !== got) add("saves", who, `data ${want || "none"}; chips ${got || "none"}`);
      if (!!s.spellAttack !== (info.attack === "spell"))
        add("spell attack", who, `data ${JSON.stringify(s.spellAttack)}; chip ${info.attack}`);

      // A cantrip's dice at each tier.
      if (s.level === 0 && s.scalingLevelDice && !Array.isArray(s.scalingLevelDice)) {
        for (const lv of [1, 5, 11, 17]) {
          const at = parseRollInfo(el.description, { ...ctx, level: lv });
          const w = tight(s.scalingLevelDice.scaling[lv] ?? "");
          const g = at.damage.map((d) =>
            dice(
              scaleDamage(d.expr, { cantrip: true, cantripScaling: at.cantripScaling, characterLevel: lv, castLevel: 0, spellLevel: 0 }),
            ),
          );
          if (w && g.length && !g.includes(w)) add("cantrip dice", who, `at level ${lv} data ${w}; chips ${g.join(", ")}`);
        }
      } else if (s.level === 0 && info.cantripScaling && chips.length && !s.scalingLevelDice)
        add("cantrip scaled without data", who, chips.join(", "));

      // A higher slot.
      // A higher slot. A tag may name several starting dice ("4d8;2d8": Lightning Arrow's two kinds of damage).
      for (const m of high.matchAll(/\{@scale(damage|dice) ([^|}]+)\|([^|}]+)\|([^|}]+)/g)) {
        const every = /every two (?:spell )?(?:slot )?levels/i.test(high) ? 2 : 1;
        const a = /^(\d+)d(\d+)$/.exec(tight(m[4]));
        for (const start of m[2].split(";")) {
          const b = /^(\d+)d(\d+)((?:\+\d+)?)$/.exec(tight(start));
          if (!b || !a || b[2] !== a[2]) {
            add("a higher slot's dice not of one size", who, `${start} and ${m[4]}`);
            continue;
          }
          for (const slot of [s.level + 1, s.level + 2, 9].filter((x) => x > s.level && x <= 9)) {
            const w = `${Number(b[1]) + Number(a[1]) * Math.floor((slot - s.level) / every)}d${b[2]}${b[3]}`;
            const from = m[1] === "damage" ? info.damage : info.healing.map((expr): { expr: string; upcast?: string } => ({ expr }));
            const g = from.map((d) =>
              scaleDamage(d.expr, {
                cantrip: false,
                cantripScaling: false,
                characterLevel: 9,
                castLevel: slot,
                spellLevel: s.level,
                upcast: upcastOf(info, d),
              }),
            );
            if (!g.some((x) => same(x, w))) {
              add("a higher slot", who, `${start} at slot ${slot}: data ${w}; chips ${g.join(", ") || "none"}`);
              break;
            }
          }
        }
      }
      if (s.level > 0 && info.upcast && !/\{@(?:scale|dice|damage)/.test(high))
        add("a higher slot without data", who, `${info.upcast.dice}: ${high.slice(0, 140)}`);

      // Healing.
      if (/regains?[^.]*hit points[^.]*\{@dice/i.test(main) && !info.healing.length)
        add("healing with no chip", who, /regains?[^.]*\{@dice[^.]*/i.exec(main)![0].slice(0, 120));
      for (const h of info.healing)
        if (!tight(main).includes(`{@dice${dice(h)}`) && !tight(main).includes(`{@damage${dice(h)}`))
          add("a heal chip the data does not tag", who, h);
    }
  }
  expect(compared).toBeGreaterThan(900);
  expect(found).toEqual([]);
  // A judged difference that is gone was fixed: take its line out, so the list stays what is true.
  expect(Object.keys(DECIDED).filter((k) => !used.has(k))).toEqual([]);
});
