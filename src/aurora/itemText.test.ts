/**
 * What an item's text gives for good and what only for a time (itemText.ts), sentence by sentence on wording made up
 * for this test, and on the items of the user's books what the text gives beside the numbers.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter } from "./character";
import { resolve } from "./engine";
import { itemSentences } from "./itemText";
import { buildSheet } from "./sheet";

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
});
