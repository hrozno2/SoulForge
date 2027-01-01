/**
 * What an item's text gives for good and what only for a time (itemText.ts), sentence by sentence on wording made up
 * for this test, and on the items of the user's books what the text gives beside the numbers.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { bearerNeeds, itemSentences, type BearerWords } from "./itemText";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const standing = (html: string) =>
  itemSentences(html)
    .filter((s) => s.standing)
    .map((s) => s.text)
    .join(" / ");

describe("which clauses of an item's text last", () => {
  it.each([
    "<p>While wearing this hat, you gain a +1 bonus to AC.</p>",
    "<p>You have a +1 bonus to AC while you carry this stone on your person.</p>",
    "<p>While this pale, round stone orbits your head, you have a +1 bonus to AC.</p>",
    "<p>While holding the wand, you gain the following benefits:</p><ul><li>You have a +1 bonus to AC.</li></ul>",
  ])("%s holds for its bearer", (html) => expect(standing(html)).toMatch(/\+1 bonus to AC/));

  it.each([
    "<p>As an action, you can wake the hat. For 1 minute, you gain a +1 bonus to AC.</p>",
    "<p>You have a +1 bonus to AC against ranged attacks.</p>",
    "<p>Creatures riding the raft have a +1 bonus to AC.</p>",
    "<p>You gain a +1 bonus to AC for every two allies within 5 feet of you.</p>",
    "<p>If you have slain a giant, you gain the following benefits:</p><ul><li>You have a +1 bonus to AC.</li></ul>",
    "<table><tr><td>1</td><td>You have a +1 bonus to AC.</td></tr></table>",
  ])("%s does not", (html) => expect(standing(html)).not.toMatch(/\+1 bonus to AC/));

  it("a property named after one that costs charges stands on its own, one that lasts a while does not", () => {
    expect(standing("<p>You can expend 2 charges to call a hat. In addition, you have a cap. You can also speak Hattish.</p>")).toBe(
      "In addition / you have a cap. / You can also speak Hattish.",
    );
    expect(standing("<p>As an action, you wake the hat for 1 minute. In addition, you have a cap.</p>")).toBe("");
    expect(standing("<p>You can expend 2 charges to grow. You have a cap.</p>")).toBe("");
  });
});

const WORDS: BearerWords = {
  species: (w) => (["dwarf", "elf"].includes(w) ? `@race:${w.toUpperCase()}` : undefined),
  class: (w) => (["cleric", "paladin", "wizard"].includes(w) ? `[level:${w}:1]` : undefined),
};
describe("what a clause asks of its bearer", () => {
  it.each([
    ["If you are a dwarf attuned to the hat, you gain a hat", "@race:DWARF"],
    ["If you're an elf or a dwarf, you gain a hat", "(@race:ELF||@race:DWARF)"],
    ["If you have an evil alignment, you also gain a hat", "ID_INTERNAL_ALIGNMENT_EVIL"],
    ["If you are of a lawful good alignment, you gain a hat", "ID_ALIGNMENT_LAWFUL_GOOD"],
    ["If you are a good cleric or paladin, you gain a hat", "ID_INTERNAL_ALIGNMENT_GOOD,([level:cleric:1]||[level:paladin:1])"],
    ["The hat grants any good-aligned creature that carries it a +1 bonus", "ID_INTERNAL_ALIGNMENT_GOOD"],
    ["If you are a worshiper of Saint Hilda", "ID_INTERNAL_WORSHIPS_SAINT_HILDA"],
    ["If you help slay a fire giant while attuned to the hat, you gain a hat", "ID_INTERNAL_ITEM_UNLOCKED"],
  ])("%s", (clause, needs) => expect(bearerNeeds(clause, WORDS)?.needs).toBe(needs));
  it.each([
    "If you are a good wizard of renown, you gain a hat",
    "If you aren't a dwarf, you gain a hat",
    "If you are not a good cleric, you gain a hat",
    "If you are a dwarf with a beard, you gain a hat",
    "If you are a dwarf or a giant, you gain a hat",
    "If you are a worshiper of a sea god, you gain a hat",
    "If you have a hat, you gain a hat",
    "If you are wearing no armor, you gain a hat",
  ])("%s is not one the sheet can answer", (clause) => expect(bearerNeeds(clause, WORDS)).toBeUndefined());

  const asked = (html: string) =>
    itemSentences(html, WORDS)
      .filter((s) => s.needs)
      .map((s) => `${s.text} [${s.needs}]`);
  it("holds for the list, or the passages, under it, and for the rest of its sentence", () => {
    expect(
      asked(
        "<p>If you are a dwarf, you gain the following benefits:</p><ul><li>You have a hat.</li><li>When you nod, you have a cap.</li></ul><p>You have a shoe.</p>",
      ),
    ).toEqual(["If you are a dwarf [@race:DWARF]", "you gain the following benefits: [@race:DWARF]", "You have a hat. [@race:DWARF]"]);
    expect(
      asked("<p>If you have an evil alignment, you also gain the following benefits:</p><h5>One</h5><p>You have a hat.</p>").at(-1),
    ).toBe("You have a hat. [ID_INTERNAL_ALIGNMENT_EVIL]");
    expect(asked("<p>If you are a good cleric, you can use the hat as a cup, and you gain a cap while you wear it.</p>").at(-1)).toMatch(
      /^and you gain a cap/,
    );
  });
  it("is joined with the piety an entry asks, and never makes a clause stand that lasts a while", () => {
    const html =
      "<p>If you are a worshiper of Hilda, you gain all the following:</p><ul><li><b>Piety 10+.</b> <p>You have a hat.</p></li></ul>";
    const last = itemSentences(html, WORDS).at(-1)!;
    expect([last.standing, last.needs, last.deed]).toEqual([
      false,
      "ID_INTERNAL_WORSHIPS_HILDA,ID_INTERNAL_ITEM_UNLOCKED",
      "Piety 10 or more",
    ]);
    expect(asked("<p>If you are a dwarf, you have a +1 bonus to AC against giants.</p>").join()).not.toMatch(/AC/);
  });
});

describe.skipIf(!process.env.SOULFORGE_RULES)("what the text gives beside the numbers", () => {
  const reg = process.env.SOULFORGE_RULES ? loadContentSet(`${homedir()}/.soulforge-test`, "5etools") : undefined!;
  const sheet = (item: string | undefined, race = "PHB_HUMAN", cls = "PHB_FIGHTER") =>
    buildSheet(
      resolve(
        {
          ...newCharacter(),
          abilityMethod: "manual",
          abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
          classes: [{ classId: `ID_5ET_CLASS_${cls}`, level: 1 }],
          race: `ID_5ET_RACE_${race}`,
          inventory: item ? [{ uid: "u", id: `ID_5ET_ITEM_${item}`, qty: 1, equipped: true, attuned: true }] : [],
        },
        reg,
      ),
    );

  it("a mask that gives darkvision, or 60 feet more to who has it", () => {
    expect(sheet("ROTOS_BLUE_DRAGON_MASK").vision.join()).toMatch(/Darkvision\D+60/);
    expect(sheet("ROTOS_BLUE_DRAGON_MASK", "PHB_DWARF").vision.join()).toMatch(/Darkvision\D+120/);
    expect(sheet("DMG_GOGGLES_OF_NIGHT", "PHB_DWARF").vision.join()).toMatch(/Darkvision\D+120/);
  });
  it("resistances and immunities that last, and not those for a turn", () => {
    expect(sheet("ROTOS_BLUE_DRAGON_MASK").defenses.resistances.join()).toMatch(/lightning/i);
    expect(sheet("TCE_FIRE_ABSORBING_TATTOO").defenses.resistances.join()).toMatch(/fire/i);
    expect(sheet("CRCOTN_RING_OF_RED_FURY").defenses.conditions).toEqual(sheet(undefined).defenses.conditions);
    expect(sheet("EGW_MUROOSA_BALM").defenses.resistances).toEqual([]);
  });
  it("languages: every one the text names, and the four dialects as Primordial", () => {
    const languages = (item: string) => sheet(item).proficiencies.languages;
    expect(languages("ROTOS_BLUE_DRAGON_MASK")).toContain("Draconic");
    expect(languages("EGW_SILKEN_SPITE_DORMANT")).toEqual(expect.arrayContaining(["Abyssal", "Elvish", "Undercommon"]));
    expect(languages("POTA_DROWN")).toContain("Primordial");
    // "You can speak its command word", and a sword that understands every language its wielder knows.
    for (const other of ["DMG_ANIMATED_SHIELD", "DMG_BLACKRAZOR"]) expect(languages(other), other).toEqual(languages("PHB_CLUB"));
  });
  it("a Sun Blade is wielded with training in longswords or in shortswords", () => {
    for (const cls of ["PHB_ROGUE", "PHB_BARD"])
      expect(sheet("DMG_SUN_BLADE", "PHB_HUMAN", cls).attacks.find((a) => /sun blade/i.test(a.name))!.notes, cls).not.toMatch(
        /not proficient/,
      );
    expect(sheet("DMG_SUN_BLADE", "PHB_HUMAN", "PHB_WIZARD").attacks.find((a) => /sun blade/i.test(a.name))!.notes).toMatch(
      /not proficient/,
    );
  });
  it("an ioun stone of knowledge trains its skill, or adds 1 to it", () => {
    const history = (s: ReturnType<typeof sheet>) => s.skills.find((x) => /history/i.test(x.name))!.bonus;
    expect(history(sheet("LLK_IOUN_STONE_HISTORICAL_KNOWLEDGE"))).toBe(2);
  });

  const reading = (item: string, abilities: Partial<Character["abilityBase"]>, more: Partial<Character> = {}) => {
    const ch = {
      ...newCharacter(),
      abilityMethod: "manual",
      abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...abilities },
      classes: [{ classId: "ID_5ET_CLASS_PHB_FIGHTER", level: 1 }],
      inventory: [{ uid: "u", id: `ID_5ET_ITEM_${item}`, qty: 1, equipped: true, attuned: true }],
      ...more,
    } as Character;
    const r = resolve(ch, reg);
    return { r, sheet: buildSheet(r) };
  };
  it("each state of the Stormgirdle sets its own Strength", () => {
    const girdle = (strength: number) =>
      ["DORMANT", "AWAKENED", "EXALTED"].map((x) => reading(`EGW_STORMGIRDLE_${x}`, { strength }).sheet.abilities[0].score);
    expect(girdle(10)).toEqual([21, 23, 25]);
    expect(girdle(24)).toEqual([24, 24, 25]);
  });
  it("a score an item sets is the highest its text says is yours, and its figurine's is not", () => {
    const wrong: string[] = [];
    for (const el of reg.all())
      for (const rule of el.rules) {
        const ability = el.origin === "5etools" && rule.kind === "stat" && /^(\w+):score:set$/.exec(rule.name)?.[1];
        if (!ability || !/^(?:Magic Item|Item|Armor|Weapon)$/.test(el.type)) continue;
        // 4 more than a belt's or the gauntlets' own score (src/aurora/giantsBane.ts).
        if (/ of Thunderbolts$/.test(el.name)) continue;
        const said = [
          ...words(el.description).matchAll(new RegExp(`\\b(?:your )?${ability}(?: score)? (?:becomes|is|changes to) (\\d+)`, "gi")),
        ].map((m) => Number(m[1]));
        if (Number(rule.value) !== Math.max(...said)) wrong.push(`${el.name}: ${rule.value}, text ${said.join()}`);
      }
    expect(wrong).toEqual([]);
    expect(reading("XDMG_FIGURINE_OF_WONDROUS_POWER_ONYX_DOG", { intelligence: 6 }).sheet.abilities[3].score).toBe(6);
  });

  /** Each line's save DC and attack over the same character's without the item, and that the rules check agrees. */
  const casting = (item: string, classes: string[], more: Partial<Character> = {}) => {
    const who = (worn: boolean) => {
      const { r, sheet: s } = reading(
        item,
        { charisma: 14 },
        {
          classes: classes.map((c) => ({ classId: `ID_5ET_CLASS_${c}`, level: 5 })),
          ...(worn ? {} : { inventory: [] }),
          ...more,
        },
      );
      const wrong = checkCharacter(r, s, []).filter((f) => f.rule === "Spell save DC or attack");
      expect(wrong).toEqual([]);
      return s.casting;
    };
    const plain = who(false);
    return Object.fromEntries(who(true).map((c, i) => [c.name, [c.dc - plain[i].dc, c.attack - plain[i].attack]]));
  };
  it("a bonus to one class's spells is that class's alone", () => {
    for (const book of ["DMG", "XDMG"])
      expect(casting(`${book}_1_ROD_OF_THE_PACT_KEEPER`, ["PHB_WARLOCK", "PHB_SORCERER"])).toEqual({ Warlock: [1, 1], Sorcerer: [0, 0] });
    expect(casting("TCE_2_MOON_SICKLE", ["PHB_RANGER", "PHB_WIZARD"])).toEqual({ Ranger: [2, 2], Wizard: [0, 0] });
    expect(casting("TCE_2_MOON_SICKLE", ["XPHB_DRUID", "PHB_RANGER"])).toEqual({ Druid: [2, 2], Ranger: [2, 2] });
    expect(casting("TCE_REVELER_S_CONCERTINA", ["PHB_BARD", "PHB_WIZARD"])).toEqual({ Bard: [2, 0], Wizard: [0, 0] });
    expect(casting("TCE_1_AMULET_OF_THE_DEVOUT", ["PHB_CLERIC", "PHB_WIZARD"])).toEqual({ Cleric: [1, 1], Wizard: [1, 1] });
    expect(casting("BMT_JESTER_S_MASK", ["PHB_BARD", "PHB_WIZARD"])).toEqual({ Bard: [3, 3], Wizard: [0, 0] });
    // Alone, the class the item is made for has what it had.
    for (const [item, cls] of [
      ["TCE_3_ALL_PURPOSE_TOOL", "TCE_ARTIFICER"],
      ["TCE_3_ARCANE_GRIMOIRE", "PHB_WIZARD"],
      ["TCE_3_BLOODWELL_VIAL", "XPHB_SORCERER"],
      ["TCE_3_RHYTHM_MAKER_S_DRUM", "XPHB_BARD"],
    ])
      expect(Object.values(casting(item, [cls])), item).toEqual([[3, 3]]);
  });
  it("a bonus to every spell reaches a species' own, one to a class's does not", () => {
    const tiefling = { race: "ID_5ET_RACE_PHB_TIEFLING" };
    const lines = (item: string) => Object.values(casting(item, ["PHB_FIGHTER"], tiefling));
    expect(lines("DMG_ROBE_OF_THE_ARCHMAGI")).toEqual([[2, 2]]);
    expect(lines("BMT_JESTER_S_MASK")).toEqual([[3, 3]]);
    expect(lines("DMG_3_ROD_OF_THE_PACT_KEEPER")).toEqual([[0, 0]]);
  });
  it("no item that names a class for its bonus gives it to every spell", () => {
    const general = reg
      .all()
      .filter((e) => e.rules.some((x) => x.kind === "stat" && /^spellcasting:(?:dc|attack)$/.test(x.name)))
      .filter((e) => /\bbonus [^.]*\bof your (?!spells)[a-z, ]+ spells\b/i.test(words(e.description)));
    expect(general.map((e) => e.name)).toEqual([]);
  });
});
