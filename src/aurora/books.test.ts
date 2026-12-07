import { describe, expect, it } from "vitest";
import { nodeXml } from "./fixture";
import { parseElementsXml } from "./parse";
import { ARegistry } from "./registry";
import { ALL_CONTENT, BookIndex, formatRelease, hiddenBy, groupVariants, popularity, sortGroups } from "./books";
import { applyFacets, facetCounts, facetsFor } from "./facets";

const XML = `<elements>
  <element name="Old Book" type="Source" source="Core" id="S1"><setters><set name="release">20160815</set><set name="official">true</set><set name="abbreviation">OB</set></setters></element>
  <element name="New Book" type="Source" source="Core" id="S2"><setters><set name="release">20220517</set><set name="official">true</set><set name="abbreviation">NB</set></setters></element>
  <element name="Unearthed Arcana: Fresh" type="Source" source="Core" id="S3"><setters><set name="release">20230101</set><set name="official">true</set><set name="abbreviation">UA</set></setters></element>
  <element name="Aasimar" type="Race" source="Old Book" id="R1"/>
  <element name="Aasimar" type="Race" source="New Book" id="R2"/>
  <element name="Aasimar" type="Race" source="Unearthed Arcana: Fresh" id="R3"/>
  <element name="Aasimar" type="Race" source="New Book" id="R2b"/>
  <element name="Human" type="Race" source="Old Book" id="R4"/>
  <element name="Zzz" type="Race" source="New Book" id="R5"/>
  <element name="Fire Bolt" type="Spell" source="Old Book" id="P1"><supports>Wizard</supports><setters><set name="level">0</set><set name="school">Evocation</set><set name="time">1 action</set><set name="range">120 feet</set><set name="hasVerbalComponent">true</set><set name="hasSomaticComponent">true</set></setters></element>
  <element name="Fireball" type="Spell" source="Old Book" id="P2"><supports>Wizard</supports><setters><set name="level">3</set><set name="school">Evocation</set><set name="time">1 action</set><set name="range">150 feet</set><set name="isConcentration">true</set></setters></element>
  <element name="Shield" type="Spell" source="New Book" id="P3"><supports>Wizard, Sorcerer</supports><setters><set name="level">1</set><set name="school">Abjuration</set><set name="time">1 reaction</set><set name="range">Self</set><set name="isRitual">true</set></setters></element>
</elements>`;

function setup() {
  const reg = new ARegistry();
  reg.addFile(parseElementsXml(XML, nodeXml));
  reg.build();
  return { reg, books: new BookIndex(reg) };
}

describe("books and versions", () => {
  it("reads release dates and flags playtest material", () => {
    const { books } = setup();
    expect(books.info("Old Book")).toMatchObject({ release: 20160815, official: true, abbr: "OB" });
    expect(books.info("Unearthed Arcana: Fresh").playtest).toBe(true);
    expect(books.info("Nowhere").release).toBeUndefined();
    expect(formatRelease(20220517)).toBe("May 2022");
  });

  it("groups the same name into one entry, newest first, one copy per book", () => {
    const { reg, books } = setup();
    const groups = groupVariants(reg.ofType("Race"), books);
    const a = groups.find((g) => g.name === "Aasimar")!;
    expect(a.variants.map((v) => v.el.source)).toEqual(["Unearthed Arcana: Fresh", "New Book", "Old Book"]);
    expect(a.best.el.id).toBe("R2"); // newest official, not the playtest
    expect(a.newest.el.id).toBe("R2");
    expect(groups).toHaveLength(3);
  });

  it("sorts alphabetically, by newest, and by recommendation", () => {
    const { reg, books } = setup();
    const groups = groupVariants(reg.ofType("Race"), books);
    expect(sortGroups(groups, "az").map((g) => g.name)).toEqual(["Aasimar", "Human", "Zzz"]);
    expect(sortGroups(groups, "newest").map((g) => g.name)[0]).toBe("Aasimar");
    // Human is on the popularity list, so it leads the recommended order
    expect(sortGroups(groups, "recommended").map((g) => g.name)[0]).toBe("Human");
    expect(popularity("Race", "Human")).toBeLessThan(popularity("Race", "Zzz"));
  });
});

describe("filters", () => {
  it("filters spells by level, class, components, concentration and ritual", () => {
    const { reg, books } = setup();
    const spells = reg.ofType("Spell");
    const defs = facetsFor("Spell");
    const pick = (id: string, v: string) =>
      applyFacets(spells, defs, { [id]: new Set([v]) }, books)
        .map((s) => s.name)
        .sort();
    expect(pick("level", "C")).toEqual(["Fire Bolt"]);
    expect(pick("level", "3")).toEqual(["Fireball"]);
    expect(pick("class", "Sorcerer")).toEqual(["Shield"]);
    expect(pick("components", "V")).toEqual(["Fire Bolt"]);
    expect(pick("concentration", "Yes")).toEqual(["Fireball"]);
    expect(pick("ritual", "Yes")).toEqual(["Shield"]);
    expect(pick("time", "Reaction")).toEqual(["Shield"]);
    expect(pick("range", "Self")).toEqual(["Shield"]);
    expect(pick("source", "Old Book")).toEqual(["Fire Bolt", "Fireball"]);
  });

  it("combines groups with AND and values within a group with OR", () => {
    const { reg, books } = setup();
    const spells = reg.ofType("Spell");
    const defs = facetsFor("Spell");
    expect(applyFacets(spells, defs, { level: new Set(["C", "3"]) }, books)).toHaveLength(2);
    expect(applyFacets(spells, defs, { level: new Set(["C", "3"]), concentration: new Set(["Yes"]) }, books).map((s) => s.name)).toEqual([
      "Fireball",
    ]);
  });

  it("counts values for the filter bar, cantrips first", () => {
    const { reg, books } = setup();
    const level = facetsFor("Spell").find((d) => d.id === "level")!;
    expect(facetCounts(reg.ofType("Spell"), level, books).map(([v]) => v)).toEqual(["C", "1", "3"]);
  });
});

describe("global content filters", () => {
  const reg = new ARegistry();
  reg.addFile(
    parseElementsXml(
      `<elements>
    <element name="Player's Handbook (2024)" type="Source" source="Core" id="A"><setters><set name="release">20240917</set><set name="official">true</set></setters></element>
    <element name="Player's Handbook" type="Source" source="Core" id="B"><setters><set name="release">20140819</set><set name="official">true</set></setters></element>
    <element name="Unearthed Arcana: Fresh" type="Source" source="Core" id="C"><setters><set name="release">20230101</set><set name="official">true</set></setters></element>
    <element name="Eberron: Rising from the Last War" type="Source" source="Core" id="D"><setters><set name="release">20190119</set><set name="official">true</set></setters></element>
    <element name="Some Friend's Book" type="Source" source="Core" id="E"><setters><set name="release">20240101</set><set name="official">false</set></setters></element>
  </elements>`,
      nodeXml,
    ),
  );
  reg.build();
  const books = new BookIndex(reg);
  const hide = (src: string, f: Partial<typeof ALL_CONTENT>) => hiddenBy(books.info(src), src, { ...ALL_CONTENT, ...f });
  it("shows everything by default", () => {
    for (const s of [
      "Player's Handbook (2024)",
      "Player's Handbook",
      "Unearthed Arcana: Fresh",
      "Eberron: Rising from the Last War",
      "Some Friend's Book",
    ])
      expect(hide(s, {}), s).toBe(false);
  });
  it("hides 2014 rules, playtest, and settings or unofficial books independently", () => {
    expect(hide("Player's Handbook", { legacy: false })).toBe(true);
    expect(hide("Player's Handbook (2024)", { legacy: false })).toBe(false);
    expect(hide("Unearthed Arcana: Fresh", { playtest: false })).toBe(true);
    expect(hide("Unearthed Arcana: Fresh", { legacy: false })).toBe(false);
    expect(hide("Eberron: Rising from the Last War", { unusual: false })).toBe(true);
    expect(hide("Some Friend's Book", { unusual: false })).toBe(true);
    expect(hide("Player's Handbook", { unusual: false })).toBe(false);
  });
  it("does not hide books it knows nothing about as unofficial", () => {
    expect(hiddenBy(books.info("Mystery Book"), "Mystery Book", { ...ALL_CONTENT, unusual: false })).toBe(false);
  });
});

// Play-test, 2026-12-04: on the free rules alone a 2024 Cleric taking a level of Fighter got the 2014 Fighter. The two
// free-rules books come with no entry of their own, so neither had a date, and "the newest version" was the first
// in the alphabet. The year a book's label ends with is its date where nothing else gives one.
describe("the free rules' two books", () => {
  it("have a date from the year in their label, so the newer one is the default version", async () => {
    const { loadContentSet } = await import("../engine/testContent");
    const { rebuildFromReadable } = await import("./rebuildFromReadable");
    const reg = loadContentSet("", "srd");
    const books = new BookIndex(reg);
    expect(books.info("SRD 5.1 (2014)").release).toBeLessThan(books.info("SRD 5.2.1 (2024)").release!);
    expect(books.info("Somebody's Homebrew").release).toBeUndefined();
    const older: string[] = [];
    for (const type of ["Class", "Race", "Background", "Spell", "Feat"])
      for (const g of groupVariants(reg.ofType(type), books))
        if (g.variants.length > 1 && (!/2024/.test(g.best.el.source) || !/2024/.test(g.newest.el.source) || g.variants[0] !== g.newest))
          older.push(`${type}: ${g.name}`);
    expect(older).toEqual([]);
    // A character written in plain words without its books is built on the newer rules too.
    const plain = { name: "x", classes: [{ name: "Fighter", level: 1 }], species: "Dwarf", background: "Acolyte" };
    const { character } = rebuildFromReadable(plain as never, reg);
    expect([character.classes[0].classId, character.race, character.background].map((id) => reg.get(id!)!.source)).toEqual([
      "SRD 5.2.1 (2024)",
      "SRD 5.2.1 (2024)",
      "SRD 5.2.1 (2024)",
    ]);
  });
});

// Play-test, 2026-12-07: every option of the free rules was tagged "Other: not an official book (third-party or
// homebrew)". The SRD is Wizards of the Coast's own.
describe("the free rules' books", () => {
  it("are official, though no loaded entry describes them", async () => {
    const { bookKind } = await import("./books");
    const books = new BookIndex(new ARegistry());
    for (const source of ["SRD 5.1 (2014)", "SRD 5.2.1 (2024)"]) expect(bookKind(books.info(source), source), source).toBe("official");
    expect(bookKind(books.info("Somebody's Homebrew (2024)"), "Somebody's Homebrew (2024)")).toBe("other");
  });
});
