/**
 * What the second reading of the counters and the lists found (review 2026-12):
 * - the rest that brings a free cast back is the one the owner's sentence names ("a short or long rest"), where the
 *   data says "daily"; and a text that limits nothing gives no count (the 2014 Ritual Caster's book);
 * - a list whose data names one printing of a spell also holds the other edition's, as for a class of that edition;
 * - a sheet prints both counts where two classes' features share a name.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "./character";
import { convertFiveTools } from "./fivetools";
import { loadContentSet } from "../engine/testContent";
import type { AElement } from "./types";
import { resolve } from "./engine";
import { buildSheet, preparePool } from "./sheet";
import { buildFillData } from "../sheets/data";

const usesOf = (els: AElement[], owner: string) =>
  els
    .find((e) => e.name === owner)!
    .rules.flatMap((r) => ((r.kind === "grant" || r.kind === "select") && r.type === "Spell" ? [r.uses] : []));

describe("the rest of a free cast, in made-up content", () => {
  const spell = (name: string, source = "PHB") => ({
    name,
    source,
    level: 1,
    school: "E",
    time: [{ number: 1, unit: "action" }],
    range: { type: "point", distance: { type: "feet", amount: 90 } },
    components: { v: true },
    duration: [{ type: "instant" }],
    entries: ["Text."],
    meta: { ritual: true },
  });
  const feat = (name: string, daily: object, text: string) => ({
    name,
    source: "PHB",
    additionalSpells: [{ ability: "int", innate: { _: { daily } } }],
    entries: [text],
  });
  const els = convertFiveTools({
    files: {
      "books.json": {
        book: [
          { id: "PHB", name: "Player's Handbook (2014)", published: "2014-08-19" },
          { id: "XPHB", name: "Player's Handbook (2024)", published: "2024-09-17" },
        ],
      },
      "spells/spells.json": { spell: [spell("Red Mist"), spell("Blue Mist"), spell("Red Mist", "XPHB")] },
      "feats.json": {
        feat: [
          feat(
            "Short One",
            { "1": ["red mist"] },
            "You can cast red mist once. You regain the ability to do so when you finish a short or long rest.",
          ),
          feat(
            "Long One",
            { "1": ["red mist"] },
            "You can cast red mist once. You regain the ability to do so when you finish a long rest.",
          ),
          feat(
            "One Of Each",
            { "1": ["red mist", "blue mist"] },
            "You can cast red mist once with this feat, and you must finish a short or long rest to cast it again. You can also cast blue mist once, and you must finish a long rest to cast it again.",
          ),
          feat(
            "Ritual Book",
            { "1": [{ choose: "level=1|components & miscellaneous=ritual" }] },
            "You have learned spells that you can cast as rituals.",
          ),
        ],
      },
      "backgrounds.json": {
        background: [
          { name: "Mist Keeper", source: "PHB", additionalSpells: [{ expanded: { s1: ["red mist|xphb"] } }], entries: ["Text."] },
        ],
      },
    },
  } as never);

  it("is the one the sentence about the spell names", () => {
    expect(usesOf(els, "Short One")).toEqual(["1/Short Rest"]);
    expect(usesOf(els, "Long One")).toEqual(["1/Long Rest"]);
    expect([...usesOf(els, "One Of Each")].sort()).toEqual(["1/Long Rest", "1/Short Rest"]);
  });
  it("is none where the text limits nothing", () => {
    expect(usesOf(els, "Ritual Book")).toEqual([undefined]);
  });
  it("an added list that names one printing holds the other edition's too", () => {
    const tag = els.find((e) => e.id.includes("MIST_KEEPER") && e.spellcasting)!.spellcasting!.extendLists[0];
    const listed = els.filter((e) => e.type === "Spell" && e.supports.includes(tag)).map((e) => e.source);
    expect(listed.sort()).toEqual(["Player's Handbook (2014)", "Player's Handbook (2024)"]);
  });
});

describe.skipIf(!process.env.SOULFORGE_RULES)("on the full content", () => {
  let loaded: ReturnType<typeof loadContentSet> | undefined;
  const reg = () => (loaded ??= loadContentSet(homedir() + "/.soulforge-test", "5etools"));
  const make = (classes: [string, number][], more: Partial<Character> = {}): Character => ({
    ...newCharacter(),
    abilityBase: { strength: 14, dexterity: 13, constitution: 13, intelligence: 16, wisdom: 16, charisma: 16 },
    classes: classes.map(([c, level]) => ({ classId: `ID_5ET_CLASS_${c}`, level })),
    ...more,
  });
  const spellUses = (id: string) =>
    reg()
      .get(id)!
      .rules.flatMap((r) => ((r.kind === "grant" || r.kind === "select") && r.type === "Spell" ? [r.uses] : []));

  it("Fey Teleportation, the Boon of Siberys and the floating disk of Minauros come back on a short rest", () => {
    expect(spellUses("ID_5ET_FEAT_XGE_FEY_TELEPORTATION")).toEqual(["1/Short Rest"]);
    expect(spellUses("ID_5ET_SPELLSET_EFA_BOON_OF_SIBERYS_1")).toEqual(["1/Short Rest"]);
    const mammon = reg().get("ID_5ET_SUBRACE_MTF_TIEFLING_MAMMON")!;
    const of = (part: string) => mammon.rules.find((r) => r.kind === "grant" && String(r.id).includes(part)) as { uses?: string };
    expect(of("FLOATING_DISK").uses).toBe("1/Short Rest");
    expect(of("ARCANE_LOCK").uses).toBe("1/Long Rest");
  });
  it("a 2014 ritual book and Quicksmithing have no daily count", () => {
    expect(spellUses("ID_5ET_FEAT_PHB_RITUAL_CASTER_WIZARD")).toEqual([undefined]);
    expect(spellUses("ID_5ET_FEAT_PSK_QUICKSMITHING")).toEqual(["At will"]);
  });
  it("the Spell-Refueling Ring infusion is used once a day", () => {
    const ring = reg().get("ID_5ET_OPT_TCE_SPELL_REFUELING_RING")!;
    expect(ring.sheet?.usage ?? ring.sheet?.descriptions?.find((d) => d.usage)?.usage).toMatch(/uses\}\}\/Dawn$|^1\/Dawn$/);
  });
  it("a 2014 Cleric with a 2025 dragonmark prepares the 2014 printing of its spells", () => {
    const r = resolve(make([["PHB_CLERIC", 5]], { extras: ["ID_5ET_FEAT_EFA_MARK_OF_HANDLING"] }), reg());
    const line = buildSheet(r).casting.find((c) => c.name === "Cleric")!;
    const ids = preparePool(r, line).map((e) => e.id);
    expect(ids).toContain("ID_5ET_SPELL_PHB_BEAST_SENSE");
    expect(ids).not.toContain("ID_5ET_SPELL_XPHB_BEAST_SENSE");
  });
  it("a sheet prints the Cleric's and the Paladin's Harness Divine Power counts", () => {
    let ch = make([
      ["PHB_CLERIC", 6],
      ["PHB_PALADIN", 3],
    ]);
    const slots = resolve(ch, reg()).slots.filter((s) => s.options.some((o) => /Harness Divine Power/.test(o.name)));
    expect(slots.length).toBe(2);
    for (const s of slots) ch = { ...ch, selections: { ...ch.selections, [s.key]: [s.options.find((o) => /Harness/.test(o.name))!.id] } };
    const r = resolve(ch, reg());
    const row = buildFillData(r, buildSheet(r)).featureList.filter((f) => /Harness/.test(f.name));
    expect(row.map((f) => f.usage)).toEqual(["Cleric 2/Long Rest and Paladin 1/Long Rest"]);
  });
});
