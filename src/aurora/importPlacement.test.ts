/**
 * Where an import puts what a file lists (foreign.ts): each feat in a choice that can hold it by the rules, the
 * species that has the lineage the file names, a spell in the choice the file says it came from, and nothing guessed
 * where the file says what was taken. On the bundled free rules, so it runs everywhere.
 */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { exportFoundry } from "./exportForeign";
import { importForeignCharacter } from "./foreign";

const reg = loadContentSet("", "srd");

/** Picks options by name in the first choice whose name matches and still has room. */
function pick(ch: Character, slot: RegExp, ...names: string[]): Character {
  let out = ch;
  for (const name of names) {
    const r = resolve(out, reg);
    const s = r.slots.find((x) => slot.test(x.rule.name) && x.chosen.length < x.rule.number && x.options.some((o) => o.name === name));
    if (!s) throw new Error(`no open choice ${slot} offers ${name}`);
    out = { ...out, selections: { ...out.selections, [s.key]: [...s.chosen, s.options.find((o) => o.name === name)!.id] } };
  }
  return out;
}

const idOf = (type: string, name: string, source = /./) => {
  const el = reg.ofType(type).find((e) => e.name === name && source.test(e.id));
  if (!el) throw new Error(`${type} ${name} is not in the bundled rules`);
  return el.id;
};

/** What each feat choice holds, by the choice's name: "Human feat: Skilled". */
const featPicks = (ch: Character) =>
  resolve(ch, reg)
    .slots.filter((s) => s.rule.type === "Feat" && s.owner.type !== "Feat")
    .map((s) => `${s.rule.name}: ${s.chosen.map((id) => reg.get(id)?.name).join(", ") || "-"}`);

describe("a 2024 Rogue 19 through Foundry and back", () => {
  let ch = newCharacter();
  ch.name = "Nineteen";
  ch.race = idOf("Race", "Human", /XPHB/);
  ch.background = idOf("Background", "Soldier", /XPHB/);
  ch.classes = [{ classId: idOf("Class", "Rogue", /XPHB/), level: 19 }];
  ch.abilityBase = { strength: 10, dexterity: 15, constitution: 14, intelligence: 12, wisdom: 13, charisma: 8 };
  // The species' own origin feat, two more origin feats taken at class levels, two plain improvements, a level left
  // open, and the epic boon.
  ch = pick(ch, /^Human feat$/, "Skilled");
  ch = pick(ch, /level 4\)$/, "Alert");
  ch = pick(ch, /level 8\)$/, "Magic Initiate (Wizard)");
  ch = pick(ch, /level 10\)$/, "Ability Score Improvement");
  ch = pick(ch, /level 12\)$/, "Ability Score Improvement");
  ch = pick(ch, /^Epic Boon/, "Boon of Fate");
  const before = featPicks(ch);
  const file = () => JSON.parse(JSON.stringify(exportFoundry(resolve(ch, reg)))) as Record<string, unknown>;

  it("starts from the choices meant", () => {
    expect(before).toEqual([
      "Human feat: Skilled",
      "Ability Score Improvement or feat (level 4): Alert",
      "Ability Score Improvement or feat (level 8): Magic Initiate (Wizard)",
      "Ability Score Improvement or feat (level 10): Ability Score Improvement",
      "Ability Score Improvement or feat (level 12): Ability Score Improvement",
      "Ability Score Improvement or feat (level 16): -",
      "Epic Boon (Rogue 19): Boon of Fate",
    ]);
  });

  it("every feat is back in its own choice, nothing by hand, nothing guessed", () => {
    const back = importForeignCharacter(file(), reg);
    expect(featPicks(back.character)).toEqual(before);
    expect(back.character.extras).toEqual([]);
    expect(back.character.selections).toEqual(ch.selections);
    expect(back.missing).toEqual([]);
    // The level left open is still to choose, and says so.
    expect(back.todo.filter((t) => /level 16/.test(t))).toHaveLength(1);
  });

  it("an export from before the record of picks: each feat in a choice of its own kind", () => {
    const old = file();
    delete (old.flags as Record<string, unknown>).soulforge;
    const back = importForeignCharacter(old, reg);
    const got = featPicks(back.character);
    // The species' origin feat in the species' choice, the boon in the Epic Boon choice.
    expect(got[0]).toBe("Human feat: Skilled");
    expect(got[6]).toBe("Epic Boon (Rogue 19): Boon of Fate");
    // The class's levels hold what was taken at them (the file does not say which level each was), one stays open:
    // no improvement is assumed where the file lists the class's picks.
    const levels = got
      .slice(1, 6)
      .map((x) => x.replace(/^.*: /, ""))
      .sort();
    expect(levels).toEqual(["-", "Ability Score Improvement", "Ability Score Improvement", "Alert", "Magic Initiate (Wizard)"]);
    expect(back.character.extras).toEqual([]);
  });
});

/** A Foundry actor as dnd5e 5 and 6 write one, with only what the importer reads. */
type Item = Record<string, unknown> & { _id: string; name: string; type: string };
let nextId = 0;
const fid = () => `id${String(++nextId).padStart(14, "0")}`;
const item = (type: string, name: string, system: Record<string, unknown> = {}, flags: Record<string, unknown> = {}): Item => ({
  _id: fid(),
  name,
  type,
  system: { source: { rules: "2024" }, ...system },
  flags,
});
const actor = (items: Item[], system: Record<string, unknown> = {}) => ({
  name: "From Foundry",
  type: "character",
  system: {
    abilities: Object.fromEntries(["str", "dex", "con", "int", "wis", "cha"].map((k) => [k, { value: 12 }])),
    ...system,
  },
  items,
  _stats: { systemId: "dnd5e", systemVersion: "6.0.6" },
});
const spell = (name: string, system: Record<string, unknown> = {}, flags: Record<string, unknown> = {}) =>
  item("spell", name, { method: "spell", prepared: 0, ...system }, flags);
const from = (it: Item, adv = "adv0000000000001") => ({ dnd5e: { advancementOrigin: `${it._id}.${adv}` } });
const spellNames = (ch: Character, slot: RegExp) =>
  resolve(ch, reg)
    .slots.filter((s) => s.rule.type === "Spell" && slot.test(`${s.owner.name} ${s.rule.name}`))
    .flatMap((s) => s.chosen.map((id) => reg.get(id)?.name))
    .sort();

describe("a native Foundry file's advancement record", () => {
  it("a feat taken at a class level, the species' feat and the boon each go where the file says", () => {
    const rogue = item("class", "Rogue", {
      levels: 19,
      identifier: "rogue",
      advancement: [
        { _id: "asi0000000000004", type: "AbilityScoreImprovement", level: 4, value: { type: "feat", feat: {} } },
        { _id: "asi0000000000008", type: "AbilityScoreImprovement", level: 8, value: { type: "asi", assignments: { dex: 2 } } },
        { _id: "asi0000000000010", type: "AbilityScoreImprovement", level: 10, value: { type: "asi", assignments: { dex: 2 } } },
        { _id: "asi0000000000012", type: "AbilityScoreImprovement", level: 12, value: { type: "feat", feat: {} } },
        { _id: "asi0000000000016", type: "AbilityScoreImprovement", level: 16, value: { type: "feat", feat: {} } },
        { _id: "asi0000000000019", type: "AbilityScoreImprovement", level: 19, value: { type: "feat", feat: {} } },
      ],
    });
    const human = item("race", "Human", { advancement: [{ _id: "adv0000000000001", type: "ItemChoice", level: 1 }] });
    const soldier = item("background", "Soldier");
    const feat = (name: string, origin: Record<string, unknown>) => item("feat", name, { type: { value: "feat" } }, origin);
    const file = actor([
      rogue,
      human,
      soldier,
      // In the order Foundry lists them: the class's first. An origin feat at level 4 must not take the species' choice.
      feat("Alert", from(rogue, "asi0000000000004")),
      feat("Skilled", from(human)),
      feat("Boon of Fate", from(rogue, "asi0000000000019")),
      // The level 12 feat is one the bundled rules lack: its level stays open, it does not become a score improvement.
      feat("Sharpshooter of the Seven Hills", from(rogue, "asi0000000000012")),
    ]);
    const back = importForeignCharacter(file, reg);
    expect(featPicks(back.character)).toEqual([
      "Human feat: Skilled",
      "Ability Score Improvement or feat (level 4): Alert",
      "Ability Score Improvement or feat (level 8): Ability Score Improvement",
      "Ability Score Improvement or feat (level 10): Ability Score Improvement",
      "Ability Score Improvement or feat (level 12): -",
      "Ability Score Improvement or feat (level 16): -",
      "Epic Boon (Rogue 19): Boon of Fate",
    ]);
    // Nothing was added by hand: every feat the rules have found the choice the file names.
    expect(back.character.extras).toEqual([]);
  });
});

const alwaysFrom = (it: Item) => ({ method: "spell", prepared: 2, sourceItem: `class:${it.name.toLowerCase()}` });

describe("a native Foundry file's spells", () => {
  it("a 2024 Warlock's prepared spells (method pact) and Mystic Arcanum (at will) arrive", () => {
    const names = ["Hex", "Bane", "Fear", "Fly", "Hold Person", "Invisibility", "Hypnotic Pattern", "Banishment", "Scrying"];
    const arcana = ["Create Undead", "Forcecage", "Dominate Monster", "True Polymorph"];
    const back = importForeignCharacter(
      actor([
        item("class", "Warlock", { levels: 17, identifier: "warlock" }),
        item("race", "Human"),
        item("background", "Soldier"),
        ...names.map((n) => spell(n, { method: "pact", prepared: 1 })),
        spell("Tongues", { method: "pact", prepared: 0 }),
        ...arcana.map((n) => spell(n, { method: "atwill", prepared: 0 })),
      ]),
      reg,
    );
    const ch = back.character;
    expect(ch.prepared.Warlock.map((id) => reg.get(id)?.name).sort()).toEqual([...names].sort());
    expect(spellNames(ch, /Level [6-9] spell/)).toEqual([...arcana].sort());
    // The one spell that is only on the list is named, not dropped without a word.
    expect(back.notes.join(" ")).toMatch(/1 spell the file lists is on a class's spell list but not prepared.*Tongues/);
  });

  it("a wizard's prepared spells are prepared from the book, the others stay in it", () => {
    const back = importForeignCharacter(
      actor([
        item("class", "Wizard", { levels: 3, identifier: "wizard" }),
        item("race", "Human"),
        item("background", "Soldier"),
        spell("Shield", { prepared: 1 }),
        spell("Magic Missile", { prepared: 1 }),
        spell("Identify"),
      ]),
      reg,
    );
    expect(back.character.prepared.Wizard.map((id) => reg.get(id)?.name).sort()).toEqual(["Magic Missile", "Shield"]);
    expect(spellNames(back.character, /Spellbook/)).toEqual(["Identify", "Magic Missile", "Shield"]);
  });

  it("a feat's list is not a class list: other wizard spells of a Fighter with Magic Initiate (Wizard) are kept", () => {
    const sage = item("background", "Sage");
    const back = importForeignCharacter(
      actor([
        item("class", "Fighter", { levels: 1, identifier: "fighter" }),
        item("race", "Human"),
        sage,
        spell("Shield", { prepared: 2, sourceItem: "feat:magic-initiate" }),
        // Learned some other way and not prepared: nothing the character has lets it prepare from the wizard's list.
        spell("Fireball"),
      ]),
      reg,
    );
    expect(spellNames(back.character, /Magic Initiate/)).toEqual(["Shield"]);
    expect(back.character.extras.map((id) => reg.get(id)?.name)).toEqual(["Fireball"]);
  });

  it("a Lore Bard's Magical Discoveries are the spells the file keeps prepared, not its loose cantrips", () => {
    const bard = item("class", "Bard", { levels: 6, identifier: "bard" });
    const lore = item("subclass", "College of Lore", { classIdentifier: "bard", identifier: "lore" });
    const back = importForeignCharacter(
      actor([
        bard,
        lore,
        item("race", "Human"),
        item("background", "Sage"),
        // Listed first, as in the file this was found in: cantrips of the background's Magic Initiate (Wizard).
        spell("Mage Hand", { sourceItem: "feat:magic-initiate" }),
        spell("True Strike", { sourceItem: "feat:magic-initiate" }),
        spell("Spirit Guardians", alwaysFrom(lore), from(lore)),
        spell("Find Familiar", alwaysFrom(lore), from(lore)),
        spell("Healing Word", { prepared: 1 }),
      ]),
      reg,
    );
    expect(spellNames(back.character, /College of Lore/)).toEqual(["Find Familiar", "Spirit Guardians"]);
    expect(spellNames(back.character, /Wizard cantrip/)).toEqual(["Mage Hand", "True Strike"]);
    expect(back.character.prepared.Bard.map((id) => reg.get(id)?.name)).toEqual(["Healing Word"]);
  });
});

describe("other things a native Foundry file states", () => {
  const wizard = (system: Record<string, unknown> = {}, items: Item[] = []) =>
    actor(
      [
        item("class", "Wizard", { levels: 2, identifier: "wizard", hd: { spent: 1 } }),
        item("race", "Human"),
        item("background", "Soldier"),
        ...items,
      ],
      system,
    );

  it("Scholar's expertise is the skill the file has expertise in", () => {
    const skills = { arc: { value: 2 }, inv: { value: 1 }, his: { value: 1 }, med: { value: 1 } };
    const back = importForeignCharacter(wizard({ skills }), reg);
    const scholar = resolve(back.character, reg).slots.find((s) => /^Scholar: expertise/.test(s.rule.name))!;
    expect(scholar.chosen.map((id) => reg.get(id)?.name)).toEqual(["Arcana"]);
    expect(back.differences.filter((d) => /Arcana|Investigation/.test(d))).toEqual([]);
  });

  it("ammunition counts arrows, not bundles", () => {
    const loot = (name: string, quantity: number) => item("consumable", name, { quantity });
    const back = importForeignCharacter(wizard({}, [loot("Arrows", 60), loot("Crossbow Bolts (20)", 1), loot("Sling Bullets", 21)]), reg);
    expect(back.character.inventory.map((i) => `${i.qty} x ${reg.get(i.id ?? "")?.name}`)).toEqual([
      "3 x Arrows (20)",
      "1 x Crossbow Bolts (20)",
      "2 x Sling Bullets (20)",
    ]);
  });

  it("the state of play and the whole of the texts are taken over", () => {
    const story = `${"Once upon a time. ".repeat(250).trim()}`;
    const back = importForeignCharacter(
      wizard({
        attributes: { hp: { value: 5, temp: 15 }, inspiration: true, exhaustion: 2, death: { success: 1, failure: 2 } },
        spells: { spell1: { value: 1 } },
        details: { biography: { value: `<p>${story}</p>\n<p>The end &amp; more.</p>` }, appearance: "<p>Tall.</p>" },
      }),
      reg,
    );
    const { play, info, notes } = back.character;
    expect(play).toMatchObject({
      hp: 5,
      tempHp: 15,
      inspiration: true,
      exhaustion: 2,
      deathSaves: { success: 1, fail: 2 },
      slotsUsed: { "1": 2 },
      hitDiceUsed: 1,
    });
    expect(info.backstory).toBe(`${story}\nThe end & more.`);
    expect(notes).toContain("Tall.");
    expect(back.notes.join(" ")).toContain("15 temporary hit points");
  });
});

describe("the increases a file's background gave", () => {
  const foundry = (assignments: Record<string, number>) => ({
    name: "Raised",
    type: "character",
    system: {
      abilities: Object.fromEntries(
        Object.entries({ str: 17, dex: 14, con: 14, int: 8, wis: 10, cha: 12 }).map(([k, value]) => [k, { value }]),
      ),
      details: {},
    },
    items: [
      {
        name: "Barbarian",
        type: "class",
        system: {
          levels: 1,
          source: { rules: "2024" },
          advancement: [{ type: "AbilityScoreImprovement", level: 4, value: { type: "asi" } }],
        },
      },
      { name: "Goliath", type: "race", system: { source: { rules: "2024" } } },
      {
        name: "Soldier",
        type: "background",
        system: {
          source: { rules: "2024" },
          advancement: [{ type: "AbilityScoreImprovement", level: 0, value: { type: "asi", assignments } }],
        },
      },
    ],
  });
  const raised = (assignments: Record<string, number>) => {
    const res = importForeignCharacter(foundry(assignments), reg);
    const r = resolve(res.character, reg);
    return {
      open: res.todo.filter((x) => /ability/i.test(x)),
      base: res.character.abilityBase,
      picks: r.slots
        .filter((s) => s.root === "background" && /ability|increase|[+]\d/i.test(s.rule.name))
        .flatMap((s) => s.chosen.map((id) => reg.get(id)!.name)),
    };
  };
  it("go where the file put them, and none is left open", () => {
    const two = raised({ str: 2, con: 1 });
    expect(two.open).toEqual([]);
    expect(two.base).toMatchObject({ strength: 15, dexterity: 14, constitution: 13 });
    const three = raised({ str: 1, dex: 1, con: 1 });
    expect(three.open).toEqual([]);
    expect(three.base).toMatchObject({ strength: 16, dexterity: 13, constitution: 13 });
  });
});

describe("an option that may be taken again", () => {
  it("is taken as often as the file lists it, and its one possible cantrip is filled in", () => {
    const src = { rules: "2024" };
    const res = importForeignCharacter(
      {
        name: "Blaster",
        type: "character",
        system: { abilities: { cha: { value: 17 }, con: { value: 14 } }, details: {} },
        items: [
          { name: "Warlock", type: "class", system: { levels: 5, source: src } },
          { name: "Agonizing Blast", type: "feat", system: { source: src } },
          { name: "Devil's Sight", type: "feat", system: { source: src } },
          { name: "Eldritch Blast", type: "spell", system: { level: 0, source: src } },
          { name: "Mage Hand", type: "spell", system: { level: 0, source: src } },
        ],
      },
      reg,
    );
    const r = resolve(res.character, reg);
    expect(r.active.filter((a) => a.el.name === "Agonizing Blast")).toHaveLength(1);
    const cantrip = r.slots.find((s) => s.rule.name === "Agonizing Blast: cantrip")!;
    expect(cantrip.chosen.map((id) => reg.get(id)!.name)).toEqual(["Eldritch Blast"]);
  });
});
