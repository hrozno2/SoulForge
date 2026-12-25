import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { trimBestiary } from "./content";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { NOT_IN_SRD, OWN_OPTIONS, SRD_SOURCE, srdElements, srdFiles, type SrdEdition } from "./srdBundle";
import { squash, srdCorpus, srdDescription } from "./srdText";
import { SRD_ATTRIBUTION } from "./srdAttribution";
import { ARegistry } from "./registry";
import { randomCharacter } from "./randomCharacter";
import { resolve, stillToChoose } from "./engine";
import { buildSheet } from "./sheet";
import { checkCharacter } from "./rulesCheck";
import { walkDir } from "../engine/testContent";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { srdClassTables, srdSections, srdSpell, srdTableRows } from "./srdPdf";
import { followSrd, gearRow, type FollowReport } from "./srdFollow";
import { compareMechanics } from "./srdMechanics";

describe("srdFiles", () => {
  const files = {
    "a.json": {
      _meta: { x: 1 },
      itemProperty: [{ abbreviation: "F" }],
      spell: [
        { name: "Light", srd: true },
        { name: "Melf's Acid Arrow", srd: "Acid Arrow" },
        { name: "New", srd52: true },
        { name: "Hex" },
      ],
      magicvariant: [
        { name: "+1 Weapon", inherits: { srd: true } },
        { name: "Odd", inherits: {} },
      ],
    },
  };
  it("keeps an edition's marked entries and the tables the converter reads", () => {
    const { files: out } = srdFiles(files, "5.1");
    expect((out["a.json"].spell as { name: string }[]).map((s) => s.name)).toEqual(["Light", "Melf's Acid Arrow"]);
    expect((out["a.json"].magicvariant as { name: string }[]).map((s) => s.name)).toEqual(["+1 Weapon"]);
    expect(out["a.json"].itemProperty).toEqual([{ abbreviation: "F" }]);
    expect(out["a.json"]._meta).toEqual({ x: 1 });
  });
  it("the two editions are apart, and a string mark is the SRD's name", () => {
    expect((srdFiles(files, "5.2").files["a.json"].spell as { name: string }[]).map((s) => s.name)).toEqual(["New"]);
    expect([...srdFiles(files, "5.1").renames]).toEqual([["Melf's Acid Arrow", "Acid Arrow"]]);
  });
});

describe("only the SRD's words", () => {
  const corpus = srdCorpus(
    "Legal Information\nYou regain 1 hit point when you finish a long rest.\u00a0 System Reference Document 5.1  12\f Each creature in the area must make a saving throw against your spell save DC, and takes 3d6 fire damage on a failure.",
  );
  it("keeps a block the SRD has, emphasis and all", () => {
    const r = srdDescription("<p>You regain <b>1</b> hit point when you finish a long rest.</p>", corpus);
    expect(r.html).toBe("<p>You regain <b>1</b> hit point when you finish a long rest.</p>");
    expect(r.dropped).toEqual([]);
  });
  it("drops what the SRD does not say, and a heading left with nothing under it", () => {
    const r = srdDescription(
      "<h5>Lore</h5><p>The vampire Count Strahd rules here.</p><h5>Rest</h5><p>You regain 1 hit point when you finish a long rest. Count Strahd approves.</p>",
      corpus,
    );
    expect(r.html).toBe("<h5>Rest</h5><p>You regain 1 hit point when you finish a long rest.</p>");
    expect(r.dropped).toEqual(["The vampire Count Strahd rules here.", "Count Strahd approves."]);
  });
  it("lets a long sentence differ by a word, but not a short one", () => {
    expect(
      srdDescription(
        "<p>Each creature in the area must make a saving throw against your spell save DC, and takes 3d6 cold damage on a failure.</p>",
        corpus,
      ).dropped,
    ).toEqual([]);
    expect(srdDescription("<p>You regain 2 hit points.</p>", corpus).dropped).toHaveLength(1);
  });
  it("reads through a page's footer", () => {
    expect(corpus).toContain("longrest" + "eachcreature");
  });
});

// RULES_TIER=srd-bundle (scripts/srd-bundle.mjs): builds the bundles from the 5e.tools data in the test cache.
const C = process.env.SOULFORGE_RULES;
/** 5e.tools splits this one by element, under names the base name cannot find. */
const KNOWN_ABSENT = new Set(["Magic Item | Ring of Elemental Command"]);
describe.skipIf(!C || process.env.RULES_TIER !== "srd-bundle")("the bundle", () => {
  const raw: Record<string, Record<string, unknown>> = {};
  const dir = join(C ?? "", "5etools-data");
  if (C)
    for (const f of walkDir(dir, ".json")) {
      const rel = relative(dir, f);
      // The bestiary's creatures too (not its lore, side data or lair groups): the SRD has its beasts and the
      // creatures its spells call, and without them a new install's Druid had no form to take (audit 2026-12-24).
      if (!/index\.json$/.test(rel) && (!rel.startsWith("bestiary") || /^bestiary\/bestiary-/.test(rel)))
        raw[rel] = JSON.parse(readFileSync(f, "utf8"));
    }
  // The bestiary whole (Plutonium's copy of 5e.tools' data), cut down as an import cuts it: the cache's own was cut
  // down by an older import to beasts, and the free rules had no Imp, Skeleton or Zombie for the spells and the pact
  // that call them (audit 2026-12-25).
  const whole = join(C ?? "", "plutonium", "mod", "plutonium", "data", "bestiary");
  if (C && existsSync(whole)) {
    const files = new Map(
      Object.entries(raw).flatMap(([rel, j]) => (rel.startsWith("bestiary") ? [] : [[rel, JSON.stringify(j)] as const])),
    );
    for (const f of walkDir(whole, ".json")) {
      const rel = `bestiary/${relative(whole, f)}`;
      if (/^bestiary\/bestiary-/.test(rel)) files.set(rel, readFileSync(f, "utf8"));
    }
    trimBestiary(files);
    for (const rel of Object.keys(raw)) if (rel.startsWith("bestiary")) delete raw[rel];
    for (const [rel, text] of files) if (rel.startsWith("bestiary")) raw[rel] = JSON.parse(text);
  }
  for (const edition of ["5.1", "5.2"] as SrdEdition[]) {
    it(`SRD ${edition} stands alone and names nothing outside the SRD`, () => {
      // The official PDF's text (pdftotext, <cache>/srd/pdf): only its words are bundled.
      const corpus = srdCorpus(readFileSync(join(C!, "srd", "pdf", edition === "5.1" ? "SRD_CC_v5.1.txt" : "SRD_CC_v5.2.1.txt"), "utf8"));
      const dropped: string[] = [];
      const pdf = join(C!, "srd", "pdf");
      const xml = join(pdf, "xml", `${edition === "5.1" ? "5.1" : "5.2.1"}.xml`);
      if (!existsSync(xml)) {
        mkdirSync(join(pdf, "xml"), { recursive: true });
        writeFileSync(
          xml,
          execFileSync(
            "pdftohtml",
            ["-xml", "-i", "-q", "-stdout", join(pdf, edition === "5.1" ? "SRD_CC_v5.1.pdf" : "SRD_CC_v5.2.1.pdf")],
            { maxBuffer: 1 << 28 },
          ),
        );
      }
      const follow: { report?: FollowReport } = {};
      const xmlText = readFileSync(xml, "utf8");
      const elements = srdElements(raw, edition, corpus, dropped, srdSections(xmlText), follow, srdTableRows(xmlText));
      // Features by level, against the SRD's class tables.
      const byId = new Map(elements.map((e) => [e.id, e]));
      const tableLines: string[] = [];
      const tables = srdClassTables(xmlText);
      tableLines.push(`classes read ${tables.size}`);
      for (const cls of elements.filter((e) => e.type === "Class")) {
        const t = tables.get(cls.name);
        if (!t) {
          tableLines.push(`no table: ${cls.name}`);
          continue;
        }
        for (const row of t) {
          const grants = cls.rules
            .filter((x) => x.kind === "grant" && (x.level ?? 1) === row.level)
            .map((x) => byId.get((x as { id: string }).id))
            .filter((x) => !!x);
          const key = (n: string) =>
            n
              .toLowerCase()
              .replace(/\s*\(.*\)$/, "")
              .replace(/[^a-z]+/g, "");
          // What the row says beyond numbers and dice, once our features are taken out of it.
          let rest = key(
            row.text
              .replace(/\b\d*d\d+\b/gi, " ")
              .replace(/\((?:\d+ )?[^)]*\)/g, " ")
              .replace(/\bunlimited\b/gi, " "),
          );
          const ours: string[] = [];
          for (const g of grants) {
            const k = key(g.name);
            if (k && rest.includes(k)) rest = rest.replace(k, "");
            else if (g.type === "Class Feature") ours.push(g.name);
          }
          // Ability score picks are choices rather than features.
          if (
            cls.rules.some((x) => (x.level ?? 1) === row.level && /ability score|\basi\b/i.test(`${(x as { name?: string }).name ?? ""}`))
          )
            rest = rest.replace("abilityscoreimprovement", "");
          rest = rest.replace(/^ft/, "").replace(/(?:\d)?ft$/, "");
          if (rest.length > 3 || ours.length) tableLines.push(`${cls.name} ${row.level}: SRD only ${rest}; here only ${ours.join(", ")}`);
        }
      }
      writeFileSync(join(C!, "srd", `srd-${edition}.class-tables.txt`), tableLines.join("\n"));
      const r = follow.report!;
      writeFileSync(
        join(C!, "srd", `srd-${edition}.follow.txt`),
        [
          `facts ${r.facts.length}`,
          ...r.facts,
          `texts ${r.texts.length}`,
          ...r.texts,
          `removed ${r.removed.length}`,
          ...r.removed,
          `in the SRD, not here ${r.absent.length}`,
          ...r.absent,
          `no heading found ${r.unmatched.length}`,
          ...r.unmatched,
        ].join("\n"),
      );
      const allText = (e: (typeof elements)[number]) =>
        `${e.name} ${e.description ?? ""} ${(e.sheet?.descriptions ?? []).map((d) => d.text).join(" ")}`;
      // Text from the PDF is the SRD's own, even where it names one of these (5.1's Orb of Dragonkind names Tiamat).
      const own = new Set([...r.fromPdf].map((e) => `${e.type}|${e.name}`));
      const named = elements.filter((e) => NOT_IN_SRD.test(own.has(`${e.type}|${e.name}`) ? e.name : allText(e)));
      const lines = named.map((e) => `${e.type}: ${e.name}: ${allText(e).match(NOT_IN_SRD)?.[0]}`);
      const reg = new ARegistry();
      reg.addElements(elements);
      reg.build();
      expect(reg.ofType("Class")).toHaveLength(12);
      expect(reg.ofType("Race").length).toBeGreaterThanOrEqual(9);
      expect(reg.ofType("Background").length).toBeGreaterThanOrEqual(1);
      const otherSource = [
        ...new Set(
          reg
            .all()
            // The three origin options are Soul Forge's own and say so (OWN_OPTIONS); nothing else may differ.
            .filter((e) => e.source !== SRD_SOURCE[edition] && e.source !== "Internal" && !(e.id in OWN_OPTIONS))
            .map((e) => `${e.source}: ${e.type}`),
        ),
      ];
      let seed = 11;
      const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const findings: string[] = [];
      for (let i = 0; i < 100; i++) {
        const r = resolve(randomCharacter(reg, 1 + (i % 20), {} as never, rng), reg);
        findings.push(
          ...r.slots.filter((s) => stillToChoose(s, r)).map((s) => `open: ${s.rule.name}`),
          ...checkCharacter(r, buildSheet(r), [])
            .filter((f) => f.rule !== "Class not in the rules reference")
            .map((f) => `${f.rule}: ${f.detail}`),
        );
      }
      const out = join(C!, "srd");
      mkdirSync(out, { recursive: true });
      const bundle = JSON.stringify({ edition, attribution: SRD_ATTRIBUTION[edition], elements });
      writeFileSync(join(out, `srd-${edition}.json`), bundle);
      writeFileSync(join(out, `srd-${edition}.dropped.txt`), dropped.join("\n"));
      writeFileSync(
        join(out, `srd-${edition}.report.txt`),
        [
          `dropped sentences ${dropped.length}`,
          `elements with text ${elements.filter((e) => e.description?.replace(/<[^>]+>/g, "").trim()).length}`,
          `elements ${elements.length}`,
          `other source ${otherSource.join(", ")}`,
          `not in the SRD ${lines.length}`,
          ...lines,
          `findings ${findings.length}`,
          ...new Set(findings),
        ].join("\n"),
      );
      // A weapon's properties and mastery, against the SRD's table (a property may wrap to the next row).
      const rows = srdTableRows(xmlText);
      const PROPS = ["ammunition", "finesse", "heavy", "light", "loading", "reach", "thrown", "two-handed", "versatile"];
      const MASTERY = ["cleave", "graze", "nick", "push", "sap", "slow", "topple", "vex"];
      const weaponLines: string[] = [];
      for (const w of elements.filter((e) => e.type === "Weapon" && !e.setters?.rarity && e.setters?.damage)) {
        const i = rows.findIndex((x) => x.toLowerCase().startsWith(`${w.name.toLowerCase()} `) && /\dd\d|\b1 piercing|—/i.test(x));
        if (i < 0) continue;
        // A row whose properties wrap goes on in the next rows: those have no dice of their own.
        const more: string[] = [];
        for (
          let k = i + 1;
          k <= i + 2 &&
          !/\blb\b|\bgp\b/i.test(rows[i]) &&
          rows[k] &&
          !/\dd\d|\b1 piercing/i.test(rows[k]) &&
          !/^[A-Z][a-z]+ (?:Melee|Ranged)|^Armor$/.test(rows[k]);
          k++
        )
          more.push(rows[k]);
        const row = `${rows[i]} ${more.join(" ")}`.toLowerCase().slice(w.name.length);
        const has = (p: string) => new RegExp(`\\b${p}\\b`).test(row);
        for (const p of PROPS) if (has(p) !== w.supports.includes(p)) weaponLines.push(`${w.name}: ${p}, SRD ${has(p)}: ${rows[i]}`);
        if (edition === "5.2")
          for (const m of MASTERY)
            if (has(m) !== w.supports.some((x) => x.endsWith(`_PROPERTY_${m.toUpperCase()}`)))
              weaponLines.push(`${w.name}: mastery ${m}, SRD ${has(m)}: ${rows[i]}`);
      }
      writeFileSync(join(C!, "srd", `srd-${edition}.weapons.txt`), weaponLines.join("\n"));
      expect(weaponLines).toEqual([]);
      // What classes, species, backgrounds and feats give, against the SRD's words.
      const mech = compareMechanics(elements, srdSections(xmlText), xmlText, edition);
      writeFileSync(join(C!, "srd", `srd-${edition}.mechanics.txt`), mech.join("\n"));
      expect(mech).toEqual([]);
      // Every spell the SRD has is here with its facts; nothing else is; every class table's features are here.
      const spells = elements.filter((e) => e.type === "Spell");
      const pdfSpells = srdSections(xmlText)
        .map(srdSpell)
        .filter((x) => !!x);
      expect(spells.length).toBe(pdfSpells.length);
      for (const p of pdfSpells) {
        const e = spells.find((x) => x.name.replace(/\W/g, "") === p.name.replace(/\W/g, ""));
        expect(`${p.name} ${e?.setters.level?.value} ${e?.setters.school?.value}`).toBe(`${p.name} ${p.level} ${p.school}`);
      }
      expect(r.absent.filter((x) => !KNOWN_ABSENT.has(x))).toEqual([]);
      expect(tableLines.filter((l) => /SRD only [a-z]{4,}/.test(l)).filter((l) => !/^Wizard 20/.test(l))).toEqual([]);
      expect(otherSource).toEqual([]);
      expect(lines).toEqual([]);
      expect(findings).toEqual([]);
      // The creatures: each one the SRD names, with a whole stat block, of which the word check dropped nothing (a
      // dropped sentence would leave a bite that does not say what it does).
      const creatures = elements.filter((e) => e.type === "Companion");
      expect(creatures.length).toBeGreaterThanOrEqual(90);
      expect(creatures.filter((e) => !corpus.includes(squash(e.name))).map((e) => e.name)).toEqual([]);
      expect(creatures.filter((e) => !e.setters.type?.value || !e.setters.ac?.value || !e.setters.hp?.value).map((e) => e.name)).toEqual(
        [],
      );
      expect(dropped.filter((d) => d.startsWith("Companion |"))).toEqual([]);
      // Only a bundle that passed reaches the app.
      mkdirSync("public/srd", { recursive: true });
      writeFileSync(join("public/srd", `srd-${edition}.json`), bundle);
    }, 300000);
  }
});

describe("the SRD's PDF as structure", () => {
  const page = (body: string) =>
    `<pdf2xml><page number="1" position="absolute" top="0" left="0" height="1174" width="891"><fontspec id="18" size="18" family="X+GillSans-SemiBold" color="#88191f"/><fontspec id="24" size="15" family="X+Cambria" color="#231f20"/><fontspec id="15" size="14" family="X+GillSans-SemiBold" color="#231f20"/><fontspec id="11" size="14" family="X+GillSans" color="#231f20"/><fontspec id="3" size="15" family="X+Cambria" color="#231f20"/>${body}</page></pdf2xml>`;
  const t = (top: number, left: number, font: number, html: string) =>
    `<text top="${top}" left="${left}" width="${html.length * 7}" height="16" font="${font}">${html}</text>`;
  const xml = page(
    [
      t(100, 95, 18, "<b>Reincarnate</b>"),
      t(120, 95, 24, "<i>Level 5 Necromancy (Druid)</i>"),
      t(145, 95, 15, "<b>Casting Time:</b>"),
      t(145, 190, 11, " 1 hour"),
      t(162, 95, 15, "<b>Range:</b>"),
      t(162, 140, 11, " Touch"),
      t(179, 95, 15, "<b>Components:</b>"),
      t(179, 190, 11, " V, S, M (rare oils,"),
      t(196, 95, 11, "which the spell consumes)"),
      t(213, 95, 15, "<b>Duration:</b>"),
      t(213, 160, 11, " Instantaneous"),
      t(240, 95, 3, "You touch a dead Humanoid in an un-"),
      t(258, 95, 3, "occupied space."),
      t(276, 95, 3, "  A new paragraph."),
      t(300, 110, 15, "<b>1d10</b>"),
      t(300, 260, 15, "<b>Species</b>"),
      t(320, 110, 11, "1"),
      t(320, 260, 11, "Roll again."),
      t(350, 95, 18, "<b>Other Heading</b>"),
      t(372, 95, 3, "Text."),
    ].join(""),
  );
  it("reads a spell's facts, its paragraphs and its table, and stops at the next heading", () => {
    const s = srdSections(xml);
    expect(s.map((x) => x.name)).toEqual(["Reincarnate", "Other Heading"]);
    const spell = srdSpell(s[0])!;
    expect(spell).toMatchObject({
      level: 5,
      school: "Necromancy",
      classes: ["Druid"],
      time: "1 hour",
      range: "Touch",
      components: "V, S, M (rare oils, which the spell consumes)",
      duration: "Instantaneous",
    });
    expect(spell.html).toBe(
      "<p>You touch a dead Humanoid in an unoccupied space.</p><p>A new paragraph.</p><table><thead><tr><th>1d10</th><th>Species</th></tr></thead><tbody><tr><td>1</td><td>Roll again.</td></tr></tbody></table>",
    );
  });
  // "Callig- rapher's Supplies" was an item of the 2024 Sage, and the Rock Gnome knew "Presti- digitation": only a
  // plain paragraph's lines were rejoined (found 2026-12-25).
  it("rejoins a word split at a line's end inside italics, in text lines and in a table's cell", () => {
    const at = (rows: string[]) => srdSections(page([t(100, 95, 18, "<b>Heading</b>"), ...rows].join("")))[0].html;
    expect(at([t(130, 95, 3, "You know the <i>Presti-</i>"), t(148, 95, 3, "<i>digitation</i> cantrip.")])).toBe(
      "<p>You know the <i>Prestidigitation</i> cantrip.</p>",
    );
    expect(at([t(130, 95, 11, "<b>Equipment:</b> Quarterstaff, Callig-"), t(148, 95, 11, "rapher’s Supplies, Book")])).toBe(
      "<p><b>Equipment:</b> Quarterstaff, Calligrapher’s Supplies, Book</p>",
    );
    expect(
      at([
        t(130, 110, 11, "1"),
        t(130, 260, 11, "It appears in a 120-foot-"),
        t(148, 260, 11, "high Cylinder for 1 min-"),
        t(166, 260, 11, "ute."),
      ]),
    ).toBe("<table><tbody><tr><td>1</td><td>It appears in a 120-foot-high Cylinder for 1 minute.</td></tr></tbody></table>");
  });
  it("a hyphen that is a piece of its own ends the word before it", () => {
    const rows = [
      t(130, 110, 11, "1"),
      t(130, 260, 11, "Unable to benefit from bo"),
      t(130, 440, 11, "-"),
      t(148, 260, 11, "nuses to speed."),
    ];
    expect(srdSections(page([t(100, 95, 18, "<b>Heading</b>"), ...rows].join("")))[0].html).toContain("from bonuses to speed.");
  });
  it("keeps a compound's hyphen, joins a compound split inside its last word, and pieces that touch are one word", () => {
    const at = (rows: string[]) => srdSections(page([t(100, 95, 18, "<b>Heading</b>"), ...rows].join("")))[0].html;
    expect(at([t(130, 95, 3, "The paladin might spend an all-"), t(148, 95, 3, "night vigil.")])).toContain("an all-night vigil");
    expect(at([t(130, 95, 3, "You extinguish it with the ignite-extin-"), t(148, 95, 3, "guish option.")])).toContain(
      "ignite-extinguish option",
    );
    // t() makes a piece 7 wide per letter, so the next one starts where it ends.
    expect(at([t(130, 95, 3, "eldritch blas"), t(130, 95 + 13 * 7, 24, "t cantrip")])).toBe("<p>eldritch blast cantrip</p>");
  });
  it("a shaded box is no part of the section before it", () => {
    const box = [
      `<fontspec id="9" size="17" family="X+GillSans" color="#231f20"/><fontspec id="10" size="12" family="X+GillSans" color="#231f20"/>`,
      t(500, 108, 9, "<b>s</b>"),
      t(505, 119, 10, "<b>EllinG</b>"),
      t(530, 108, 11, "Equipment fetches half its cost when sold."),
    ];
    const rows = [t(100, 95, 18, "<b>Boon</b>"), t(130, 95, 3, "You have Truesight."), ...box, t(600, 95, 3, "And the rest.")];
    expect(srdSections(page(rows.join("")))[0].html).not.toMatch(/fetches|EllinG/);
  });
  it("the shipped bundles hold no word split at a line's end", () => {
    for (const edition of ["5.1", "5.2"]) {
      const text = readFileSync(`public/srd/srd-${edition}.json`, "utf8").replace(/<[^>]+>/g, "");
      // ("two- or three-word", "Cone- and Line-shaped" are the book's own.)
      const split = [...text.matchAll(/[A-Za-z]{2,} ?- (?!(?:or|and|to)\b)[a-z]+/g)].map((m) => m[0]);
      expect(split, edition).toEqual([]);
      expect(text, edition).not.toMatch(/\b(?:bo nuses|alco hol|allnight|longdead|singleuse|selfexpression|blas|EllinG)\b/);
    }
  });
  it("a gear table's row gives its facts in either edition's order", () => {
    expect(gearRow("Longsword 15 gp 1d8 slashing 3 lb. Versatile (1d10)")).toMatchObject({
      cost: "15",
      currency: "gp",
      dice: "1d8",
      type: "slashing",
      lb: 3,
    });
    expect(gearRow("Entertainer's Pack 58½ lb. 40 GP")).toMatchObject({ lb: 58.5, cost: "40" });
    expect(gearRow("Chain Mail 16 Str 13 Disadvantage 55 lb. 75 GP")).toMatchObject({
      ac: "16",
      str: "13",
      stealth: true,
      lb: 55,
      cost: "75",
    });
  });
  it("what the SRD says replaces 5e.tools' copy, and an entry it lacks leaves", () => {
    const spell = (name: string, school: string) =>
      ({
        id: name,
        type: "Spell",
        name,
        source: "x",
        supports: ["Wizard"],
        rules: [],
        description: "<p>Book words.</p>",
        setters: {
          level: { value: "5", attrs: {} },
          school: { value: school, attrs: {} },
          time: { value: "1 hour", attrs: {} },
          range: { value: "touch", attrs: {} },
          duration: { value: "Instantaneous", attrs: {} },
        },
      }) as never;
    const { elements, report } = followSrd(
      [spell("Reincarnate", "Transmutation"), spell("Not In The SRD", "Evocation")],
      srdSections(xml),
      "5.2",
    );
    expect(elements.map((e) => e.name)).toEqual(["Reincarnate"]);
    expect(elements[0].setters.school.value).toBe("Necromancy");
    expect(elements[0].setters.range.value).toBe("touch");
    expect(elements[0].supports).toEqual(["Druid"]);
    expect(elements[0].description).toContain("Roll again.");
    expect(report.removed).toEqual(["Spell | Not In The SRD"]);
  });
});
it("a weight in the thousands is read whole", () => {
  expect(gearRow("Elephant 1,320 lb. 200 GP")).toMatchObject({ lb: 1320, cost: "200" });
});

// Found 2026-11-19 when the bundle was rebuilt: the converter's Tasha's Cauldron additions (the optional expanded
// spell lists of the 2014 classes) had come along. They are no part of the SRD.
describe("the bundled SRD", () => {
  it("holds nothing of Tasha's optional spell lists", () => {
    for (const v of ["5.1", "5.2"]) {
      const text = readFileSync(join("public", "srd", `srd-${v}.json`), "utf8");
      expect(/TCE_EXPANDED|tce expanded|Tasha.s Cauldron/i.test(text), v).toBe(false);
    }
  });
});

// Found 2026-11-20 by the starting equipment check: the bundled SRD 5.1 classes had lost every item given outright
// (a Sorcerer's two daggers, a Rogue's leather armor and thieves' tools). The gear list is the converter's wording of
// the data ("Leather Armor, 2 Dagger, Thieves' Tools"), not the book's sentence, so the SRD text check dropped it.
describe("a class's starting gear in the SRD text check", () => {
  it("keeps the list under the equipment heading, the converter's own wording of the data", () => {
    const html =
      "<p>Rogue. Hit die d8.</p><h5>EQUIPMENT</h5><ul><li><i>(a)</i> Rapier or <i>(b)</i> Shortsword</li><li>Leather Armor, 2 Dagger, Thieves' Tools</li></ul><h5>OTHER</h5><ul><li>Count Strahd approves of this.</li></ul>";
    const r = srdDescription(html, "rogue hit die d8", undefined);
    expect(r.html).toContain("<li>Leather Armor, 2 Dagger, Thieves' Tools</li>");
    expect(r.dropped).toEqual(["Count Strahd approves of this."]);
  });
  it("the bundled classes give their fixed gear", async () => {
    const { planFor } = await import("./startingEquipment");
    const { loadContentSet } = await import("../engine/testContent");
    const reg = loadContentSet("", "srd-5.1");
    const fixed = (name: string) =>
      planFor(
        reg.ofType("Class").find((c) => c.name === name)!,
        "class",
        reg,
      )!
        .variants[0].fixed.map((f) => `${f.qty} ${f.text}`)
        .sort();
    expect(fixed("Sorcerer")).toEqual(["2 Dagger"]);
    expect(fixed("Rogue")).toEqual(["1 Leather Armor", "1 Thieves' Tools", "2 Dagger"]);
    expect(fixed("Barbarian")).toEqual(["1 Explorer's Pack", "4 Javelin"]);
  });
});

// Chris, 2026-11-20: the three options that let an older species' ability scores, languages and proficiencies be
// swapped sat in the 5.1 bundle under the SRD's name, with no text. The rule is not the SRD's. They stay, so no
// character that uses one loses its swap, and are filed as what they are: Soul Forge's own additions.
describe("the origin options in the bundled SRD 5.1", () => {
  const bundle = JSON.parse(readFileSync(join("public", "srd", "srd-5.1.json"), "utf8")) as {
    elements: { id: string; name: string; type: string; source: string; description: string; rules: { requirements?: string }[] }[];
  };
  const options = bundle.elements.filter((e) => e.type === "Option" && /CUSTOMIZED/.test(e.id));
  it("are filed under Soul Forge additions, each saying what it does and that it is not the SRD's", () => {
    expect(options.map((o) => o.name).sort()).toEqual([
      "Customized Ability Score Increases",
      "Customized Language",
      "Customized Proficiencies",
    ]);
    for (const o of options) {
      expect(o.source, o.name).toBe("Soul Forge additions");
      expect(o.description, o.name).toMatch(/can be replaced|can be moved/);
      expect(o.description, o.name).toMatch(/not part of the SRD/);
      expect(o.description, o.name).not.toMatch(/Tasha|Cauldron|Customizing Your Origin/);
    }
  });
  it("still work: the species' choices that need them are there, and everything else is the SRD's", () => {
    for (const o of options)
      expect(
        bundle.elements.some((e) => e.rules.some((r) => (r.requirements ?? "").split(",").includes(o.id))),
        o.name,
      ).toBe(true);
    expect([...new Set(bundle.elements.filter((e) => !options.includes(e)).map((e) => e.source))]).toEqual(["SRD 5.1 (2014)"]);
  });
});
