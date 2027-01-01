/**
 * A feature with two limits has a counter for each (secondLimits.ts). Sentences made up in the books' wording for the
 * reader, then the whole list of features it fires on in each content set: a false hit or a lost one shows there.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { buildFillData } from "../sheets/data";
import { featureOfLine } from "../sheets/dldm";
import { loadContentSet, loadTestContent, type ContentSet } from "../engine/testContent";
import { statKind } from "../engine/statDictionary";
import { newCharacter } from "./character";
import { countersOf, usageText } from "./counters";
import { resolve } from "./engine";
import { exportFoundry, exportNotes } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import { ARegistry } from "./registry";
import { longRest, shortRest } from "./rest";
import { applySecondLimits } from "./secondLimits";
import { buildSheet } from "./sheet";
import { applyTextUses } from "./textMechanics";
import type { AElement, ARule } from "./types";

const el = (name: string, description: string, more: Partial<AElement> = {}): AElement => ({
  id: `ID_TEST_${name.toUpperCase().replace(/\W+/g, "_")}`,
  name,
  type: "Feat",
  source: "Test",
  origin: "5etools",
  supports: [],
  description,
  compendiumHidden: false,
  setters: {},
  rules: [],
  ...more,
});
/** The feature's limits as the sheet would word them, the way the 5e.tools content gets them. */
const limits = (e: AElement, others: AElement[] = []) => {
  const all = [e, ...others];
  applyTextUses(all);
  applySecondLimits(all);
  return e.sheet?.more && [e.sheet.usageLabel, e.sheet.usage, ...e.sheet.more.flatMap((m) => [m.label, m.usage])];
};
const LONG = "you can't use it again until you finish a Long Rest.";
const PROF = "a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.";

describe("two limits in one text", () => {
  it("a benefit once and a pool of dice, under headings", () => {
    const html = `<p>You gain the following benefits.</p><h5>Hold On</h5><p>You can stand. Once you use this benefit, ${LONG}</p><h5>Catch Breath</h5><p>You have a pool of ten d10s. You regain all the expended dice when you finish a Long Rest.</p>`;
    expect(limits(el("Boon", html))).toEqual(["Hold On", "{{boon:uses}}/Long Rest", "Catch Breath", "10/Long Rest"]);
  });
  it("the count the sheet already has stays the main one, also where it stands second in the text", () => {
    const html = `<ul><li><b>Infuse.</b> <p>After you use this bonus action, you can't do so again until you finish a long rest.</p></li><li><b>Resist.</b> <p>You can use this reaction ${PROF}</p></li></ul>`;
    expect(limits(el("Gift", html))).toEqual(["Resist", "{{gift:uses}}/Long Rest", "Infuse", "1/Long Rest"]);
  });
  it("two different rests", () => {
    const html = `<h5>Glow</h5><p>Once you use this benefit, ${LONG}</p><h5>Mend</h5><p>Once you use this benefit, you can't use it again until you finish a Short or Long Rest.</p>`;
    expect(limits(el("Light", html))).toEqual(["Mend", "{{light:uses}}/Short Rest", "Glow", "1/Long Rest"]);
  });
  it("two counts alike, as statistics", () => {
    const uses =
      "a number of times equal to your Intelligence modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.";
    const e = el(
      "Armor",
      `<h5>Guard</h5><p>More damage.</p><p>You can take this Reaction ${uses}</p><h5>Scout</h5><p>You can take this Bonus Action ${uses}</p>`,
    );
    expect(limits(e)).toEqual(["Guard", "{{armor:uses}}/Long Rest", "Scout", "{{id_test_armor:uses:2}}/Long Rest"]);
    expect(e.rules.at(-1)).toMatchObject({ name: "id_test_armor:uses:2", value: "max(1, {intelligence:modifier})" });
    expect(statKind("id_test_armor:uses:2")).toBeTruthy();
  });
  it("without headings, each limit is named by its own words", () => {
    expect(
      limits(
        el(
          "Recovery",
          "<p>You can cast one spell without expending a spell slot, and you must finish a Long Rest before you do so again.</p><p>Once you recover spell slots with this feature, you can't do so again until you finish a Long Rest.</p>",
        ),
      ),
    ).toEqual(["Cast without a slot", "{{recovery:uses}}/Long Rest", "Recover spell slots", "1/Long Rest"]);
    expect(
      limits(
        el(
          "Power",
          "<p>You have Odd Energy dice. You have a number of these dice equal to twice your proficiency bonus.</p><p>You regain all your expended Odd Energy dice when you finish a long rest. In addition, as a bonus action, you can regain one expended Odd Energy die, but you can't do so again until you finish a short or long rest.</p>",
        ),
      ),
    ).toEqual(["Odd Energy dice", "{{power:uses}}/Long Rest", "Regain a die", "1/Short Rest"]);
  });
  it("Aurora's own usage line keeps its place", () => {
    const e = el(
      "Mind",
      "<p>You can cast it as if you were in the mind’s space. You can do so a number of times per day equal to your proficiency bonus, and you regain all expended uses when you finish a long rest.</p><p>Once you conjure the mind, you can’t do so again until you finish a long rest.</p>",
      { origin: undefined, sheet: { display: true, usage: "1/Long Rest", descriptions: [] } },
    );
    expect(limits(e)).toEqual(["Conjure the mind", "1/Long Rest", "Cast from the mind's space", "{{id_test_mind:uses:2}}/Long Rest"]);
  });
});

describe("what only looks like two limits", () => {
  it.each([
    [
      "a free cast, counted on the spell",
      `<p><b>Magic.</b> You can cast sleep once without a spell slot, and you regain the ability to do so when you finish a Long Rest.</p><p><b>Focus.</b> You can reroll a die ${PROF}</p>`,
      [{ kind: "grant", type: "Spell", id: "SPELLREF:sleep", uses: "1/Long Rest" } as ARule],
    ],
    [
      "one limit that grows by level",
      "<p>You must then finish a short or long rest to use it again. Once you use this feature, you can't use it again until you finish a short or long rest.</p><p>At 6th level, you can use it twice between rests. You regain all expended uses when you finish a short or long rest.</p>",
      [],
    ],
    [
      "a rest that only ends an effect",
      `<p>The reduction lasts until you finish a long rest.</p><p>Once you use this feature, ${LONG}</p>`,
      [],
    ],
    [
      "a limit on a creature",
      `<p>You can use this feature ${PROF}</p><p>If the creature succeeds on the save, you can't use this feature on it again until you finish a Long Rest.</p>`,
      [],
    ],
  ] as [string, string, ARule[]][])("%s", (_what, html, rules) => {
    expect(limits(el("Thing", html, { rules }))).toBeUndefined();
  });
  it("an option that is an element with its own count", () => {
    const html = `<p>You can use this feature ${PROF}</p><p><b>Push.</b> Once you take this action, you can't do so again until you finish a Short or Long Rest.</p>`;
    const push = el("Push", "", { sheet: { display: true, usage: "1/Short Rest", descriptions: [] } });
    expect(limits(el("Power", html), [push])).toBeUndefined();
    expect(limits(el("Power", html))).toHaveLength(4);
    // Another content set's element is not an option of this feature (Aurora's "Reactive Resistance" beside 5e.tools').
    expect(limits(el("Power", html), [{ ...push, origin: undefined }])).toHaveLength(4);
  });
});

/** Every feature with two limits in the content, by its source's tag and name; the main limit first. */
const EXPECTED: Partial<Record<ContentSet, string[]>> = {
  "5etools": [
    "Boon of Recovery: Last Stand, Recover Vitality",
    "Gift of the Chromatic Dragon: Reactive Resistance, Chromatic Infusion",
    "Light Bringer: Sun's Healing, Solar Luminance",
    "Magic Item Tinker: Drain Magic Item, Transmute Magic Item",
    "Manifest Mind: Conjure the mind, Cast from the spectral mind's space",
    "Natural Recovery: Cast without a slot, Recover spell slots",
    "Perfected Armor: Guardian, Infiltrator",
    "Psionic Power: Psionic Energy dice, Regain a die",
    "Psionic Power: Psionic Energy dice, Regain a die",
  ],
  aurora: [
    "Boon of Recovery: Last Stand, Recover Vitality",
    "Cartomancer: Card Focus, Hidden Ace",
    "Level 6: Natural Recovery: Cast without a slot, Recover spell slots",
    "Manifest Mind: Conjure the mind, Cast from the spectral mind's space",
    "Psionic Power: Psionic Energy dice, Regain a die",
    "Psionic Power: Psionic Energy dice, Regain a die",
  ],
  srd: ["Natural Recovery: Cast without a slot, Recover spell slots"],
};
const listed = (reg: ARegistry) =>
  reg
    .all()
    .filter((e) => e.sheet?.more)
    .map((e) => `${e.name}: ${[e.sheet!.usageLabel, ...e.sheet!.more!.map((m) => m.label)].join(", ")}`)
    .sort();

describe("the free rules", () => {
  const reg = loadContentSet("", "srd");
  it("hold one such feature", () => expect(listed(reg)).toEqual(EXPECTED.srd));
  it("and building the content again finds the same", () => {
    reg.build();
    expect(listed(reg)).toEqual(EXPECTED.srd);
  });
});

const CACHE = process.env.SOULFORGE_RULES;
describe.skipIf(!CACHE)("the features with two limits in the books", () => {
  const regs = new Map<ContentSet, ARegistry>();
  const load = (set: ContentSet) => regs.get(set) ?? regs.set(set, loadContentSet(`${homedir()}/.soulforge-test`, set)).get(set)!;
  it("with both sets loaded, each feature keeps the two it has alone", () => {
    const both = loadTestContent(CACHE!);
    for (const set of ["5etools", "aurora"] as const)
      for (const e of load(set)
        .all()
        .filter((x) => x.sheet?.more)) {
        const beside = both.get(e.id);
        // (Where 5e.tools stands in for Aurora's element, its own is checked.)
        if (beside && (beside.origin === "5etools") === (set === "5etools"))
          expect([e.id, beside.sheet?.usageLabel, beside.sheet?.more]).toEqual([e.id, e.sheet!.usageLabel, e.sheet!.more]);
      }
  }, 300000);
  it.each(["5etools", "aurora"] as const)("%s: exactly these", (set) => expect(listed(load(set))).toEqual(EXPECTED[set]), 300000);

  /** A class's character with the subclass, or a feat added by hand. */
  const make = (set: ContentSet, cls: RegExp, level: number, sub?: RegExp, feat?: RegExp) => {
    const reg = load(set);
    const base = newCharacter();
    let ch = { ...base, abilityBase: { ...base.abilityBase, intelligence: 16 }, classes: [{ classId: find(reg, "Class", cls), level }] };
    if (sub) {
      const slot = resolve(ch, reg).slots.find((s) => s.rule.type === "Archetype")!;
      ch = { ...ch, selections: { [slot.key]: [slot.options.find((o) => sub.test(o.id))!.id] } };
    }
    if (feat) ch = { ...ch, extras: [find(reg, "Feat", feat)] };
    return { ch, reg, sheet: buildSheet(resolve(ch, reg)) };
  };
  const find = (reg: ARegistry, type: string, id: RegExp) => reg.ofType(type).find((e) => id.test(e.id))!.id;

  it("both counts on the sheet, at the character's own numbers, in both content sets", () => {
    const words = (m: ReturnType<typeof make>, name: RegExp) => usageText(m.sheet.features.find((f) => name.test(f.name) && f.more)!);
    const mind = "Conjure the mind 1/Long Rest; Cast from the spectral mind's space 3/Long Rest";
    expect(words(make("5etools", /_PHB_WIZARD$/, 6, /SCRIBES/), /^Manifest Mind$/)).toBe(mind);
    expect(words(make("aurora", /_PHB_CLASS_WIZARD$/, 6, /TCOE.*SCRIBES/), /^Manifest Mind$/)).toBe(mind);
    expect(words(make("5etools", /_PHB_FIGHTER$/, 5, /TCE_.*PSI_WARRIOR/), /^Psionic Power$/)).toBe(
      "Psionic Energy dice 6/Long Rest; Regain a die 1/Short Rest",
    );
    expect(words(make("aurora", /_PHB_CLASS_FIGHTER$/, 5, /TCOE.*PSI_WARRIOR/), /^Psionic Power$/)).toBe(
      "Psionic Energy dice 6d8/Long Rest; Regain a die 1/Short Rest",
    );
    expect(words(make("5etools", /EFA_ARTIFICER$/, 15, /EFA.*ARMORER/), /^Perfected Armor$/)).toBe(
      "Guardian 3/Long Rest; Infiltrator 3/Long Rest",
    );
  }, 300000);

  it("Light Bringer: a short rest brings back the healing and not the sunlight, a long rest both", () => {
    const { ch, sheet } = make("5etools", /_XPHB_CLERIC$/, 4, undefined, /LIGHT_BRINGER$/);
    const light = sheet.features.find((f) => f.name === "Light Bringer")!;
    const [heal, sun] = countersOf(light);
    const spent = { ...ch, play: { ...ch.play, featureUses: { [heal.key]: 1, [sun.key]: 1 } } };
    expect(shortRest(spent, sheet).play.featureUses).toEqual({ [`${light.id}#2`]: 1 });
    expect(longRest(spent, sheet, "2024").play.featureUses).toEqual({});
  }, 300000);

  it("the printed sheet names both, and a Foundry export keeps both counts", () => {
    const { ch, reg, sheet } = make("5etools", /_XPHB_FIGHTER$/, 20, undefined, /BOON_OF_RECOVERY$/);
    const id = sheet.features.find((f) => f.name === "Boon of Recovery")!.id;
    const both = "Last Stand 1/Long Rest; Recover Vitality 10/Long Rest";
    const data = buildFillData(resolve(ch, reg), sheet);
    expect(data.featureList.find((f) => f.name === "Boon of Recovery")?.usage).toBe(both);
    expect(featureOfLine(data.featureList, `Boon of Recovery (${both}): You gain`)?.name).toBe("Boon of Recovery");
    const r = resolve({ ...ch, play: { ...ch.play, featureUses: { [id]: 1, [`${id}#2`]: 4 } } }, reg);
    expect(exportNotes(r, "Foundry").join("\n")).toContain("uses spent: Boon of Recovery (Recover Vitality)");
    const back = importForeignCharacter(JSON.parse(JSON.stringify(exportFoundry(r))), reg).character;
    expect(back.play.featureUses).toEqual({ [id]: 1, [`${id}#2`]: 4 });
  }, 300000);
});
