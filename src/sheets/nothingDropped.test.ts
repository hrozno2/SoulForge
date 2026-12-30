/**
 * What a sheet has no row, no box or too narrow a box for is on a page at the end or named to the player: the 21st spell
 * of the DLDM sheet (F64), notes and names cut with "..." (F70), and the spells of a sheet with no place for them
 * (Q-io-4), which on the 2014 spellcasting page were also those beyond a level's own rows.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, PDFPage, PDFTextField, StandardFonts } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendAttackPages, appendSpellPages } from "./continuation";
import type { FillData, SpellRow } from "./data";
import { fillDldm, type DldmPage } from "./dldm";
import { addFormFields, fillOfficialSheet, LAYOUTS } from "./official";
import { maximal } from "./testdata";
import { drawSoulForgeSheet } from "../pdf/sheetSF";

const font = { regular: readFileSync("node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf") };
const spells = (n: number): SpellRow[] =>
  Array.from({ length: n }, (_, i) => ({ ...maximal().spells[0], level: String(Math.floor(i / 20)), name: `Magic${i}x` }));
const LONG = "ammunition (120/360), loading, two-handed; +2 damage where the target is within thirty feet and a good deal more endnote";

function watch(low: number[] = []) {
  const drawn: string[] = [];
  // oxlint-disable-next-line typescript/unbound-method -- called with its page below
  const draw = PDFPage.prototype.drawText;
  vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, text, o) {
    drawn.push(text);
    if (o?.y !== undefined) low.push(o.y);
    return draw.call(this, text, o);
  });
  return drawn;
}
afterEach(() => vi.restoreAllMocks());
const flat = (t: string[]) => t.join(" ").replace(/\s+/g, "");
async function fields(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc
    .getForm()
    .getFields()
    .flatMap((f) => {
      try {
        return f instanceof PDFTextField ? [f.getText() ?? ""] : [];
      } catch {
        return []; // The DLDM sheet keeps one rich text field, which nothing is written to.
      }
    });
}
const lost = (d: FillData, text: string[]) => d.spells.map((s) => s.name).filter((n) => !text.includes(n));

/** A page as the DLDM sheet's page 2 style A has it, as far as it matters here: two spell rows and the row of coins. */
async function page2a(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  const text = (name: string, x: number, y: number, width: number) =>
    form.createTextField(name).addToPage(page, { x, y, width, height: 16 });
  form.createCheckBox("CB-SPELLC1").addToPage(page, { x: 239, y: 400, width: 8, height: 8 });
  text("MAGIC ITEM1", 420, 300, 120);
  [400, 380].forEach((y, r) => [18, 43, 155, 189, 306].forEach((x, i) => text(`row${r}.${i}`, x, y, 30)));
  [420, 450, 480, 510, 540].forEach((x, i) => text(`COIN${i + 6}`, x, 51, 25));
  return doc.save();
}

describe("the DLDM sheet", () => {
  it("a row of coins is no row of spells", async () => {
    const d = { ...maximal(), spells: spells(5) };
    const drawn = watch();
    const out = await fillDldm(await page2a(), d, { pages: ["p2a"], font });
    expect(lost(d, [...(await fields(out.bytes)), ...drawn])).toEqual([]);
    expect(out.notes.join(" ")).toContain("3 spells did not fit");
  });

  const real = join(process.env.SOULFORGE_RULES ?? "", "sheets", "dldm-2024.pdf");
  it
    .skipIf(!process.env.SOULFORGE_RULES || !existsSync(real))
    .each<{ pages: DldmPage[] }>([
      { pages: ["p1a", "p2a", "spells"] },
      { pages: ["p1a", "p2a"] },
      { pages: ["p2a", "spells"] },
      { pages: ["p1b", "p2b", "spells"] },
    ])(
    "$pages: each of 60 and of 22 spells is on it",
    async ({ pages }) => {
      for (const n of [22, 60]) {
        const d = { ...maximal(), spells: spells(n) };
        const drawn = watch();
        const out = await fillDldm(readFileSync(real), d, { pages, font });
        expect(lost(d, [...(await fields(out.bytes)), ...drawn]), `${n} spells`).toEqual([]);
        vi.restoreAllMocks();
      }
    },
    120_000,
  );
});

describe("the official sheets", () => {
  const blank = async (layout: keyof typeof LAYOUTS) => {
    const doc = await PDFDocument.create();
    const ws = LAYOUTS[layout].widgets;
    for (let i = 0; i <= Math.max(...ws.map((w) => w.p)); i++) doc.addPage(layout === "2024" ? [603, 774] : [612, 792]);
    if (layout !== "alt2") addFormFields(doc, ws); // That one was never published with fields.
    return doc.save();
  };
  for (const [layout, name] of [
    ["2024", "2024"],
    ["3p", "3 pages"],
    ["classic", "character sheet"],
    ["alt", "alternative"],
    ["adventurers", "adventurers"],
    ["alt2", "alternative 2"],
    ["spells", "spellcasting"],
  ] as const)
    it(`${layout}: every spell is on it or at the end, and the notes say so`, async () => {
      const d = { ...maximal(), spells: spells(200), notes: "Zznotes", defenses: "Resistances: zzcold." };
      const drawn = watch();
      const out = await fillOfficialSheet(await blank(layout), name, d, font);
      const all = [...(await fields(out.bytes)), ...drawn].join("\n");
      expect(d.spells.map((s) => s.name).filter((n) => !all.includes(n))).toEqual([]);
      if (["classic", "alt", "adventurers"].includes(layout)) expect(out.notes.join(" ")).toContain("no place for spells");
      const said = out.notes.join(" ");
      if (layout !== "spells") {
        expect(all.includes("Zznotes") || said.includes("your notes")).toBe(true);
        expect(all.includes("zzcold") || said.includes("zzcold")).toBe(true);
      }
    }, 120_000);

  it("a line too narrow for its text goes on at the end", async () => {
    const d = maximal();
    d.weapons[2].notes = LONG;
    const drawn = watch();
    const out = await fillOfficialSheet(await blank("2024"), "2024", d, font);
    expect(flat(drawn)).toContain("endnote");
    expect(out.notes.join(" ")).toContain("continues on");
  });
});

describe("pages at the end and Soul Forge's own sheet", () => {
  const weapons = Array.from({ length: 60 }, (_, i) => ({
    name: `Blade${i}x`,
    bonus: "+5",
    damage: "1d8+3 slashing",
    notes: `${LONG}${i}q`,
  }));

  it("attacks and spells with long notes are whole, inside the page", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([612, 792]);
    const f = await doc.embedFont(StandardFonts.Helvetica);
    const low: number[] = [];
    const drawn = watch(low);
    appendAttackPages(doc, f, weapons, "A");
    appendSpellPages(doc, f, spells(60).map((s, i) => ({ ...s, notes: `${LONG}${i}z` })), "Spells", "A"); // prettier-ignore
    const all = flat(drawn);
    for (let i = 0; i < 60; i++) for (const c of ["q", "z"]) expect(all).toContain(flat([`${LONG}${i}${c}`]).slice(-12));
    expect(drawn.filter((t) => t.endsWith("..."))).toEqual([]);
    expect(Math.min(...low)).toBeGreaterThan(20);
  });

  it("Soul Forge's sheet prints whole at the end what a line shows the beginning of", async () => {
    const pdf = await PDFDocument.create();
    const f = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
    const drawn = watch();
    const d = {
      ...maximal(),
      weapons: weapons.slice(0, 2),
      spells: spells(1).map((s) => ({ ...s, notes: `always prepared (${LONG})` })),
      subclass: "School of Enchantment, The Archfey Patron of the Summer Court, Champion of the Realm",
      appearance: Array.from({ length: 300 }, (_, i) => `look${i}`).join(" "),
    };
    await drawSoulForgeSheet(pdf, f, d, [612, 792]);
    const all = flat(drawn);
    for (const whole of [weapons[0].notes, weapons[1].notes, d.spells[0].notes, d.subclass, "look299"])
      expect(all).toContain(flat([whole]));
  });
});
