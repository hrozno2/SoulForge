/**
 * Soul Forge's own sheet and cards cut nothing off. A feature name wider than its column ran past the edge, together
 * with the first word of its text, and cards ended a long name or text in "..." (found 2026-12-26, when the rules check
 * began to read every feature back from every sheet).
 */
import { readFileSync } from "node:fs";
import { PDFDocument, PDFPage, StandardFonts } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newCharacter } from "../aurora/character";
import { autoFill } from "../aurora/autofill";
import { resolve } from "../aurora/engine";
import { buildSheet } from "../aurora/sheet";
import { buildFillData } from "../sheets/data";
import { loadContentSet } from "../engine/testContent";
import { buildPdf, DEFAULT_PDF_OPTIONS } from "./exportPdf";
import { drawSoulForgeSheet } from "./sheetSF";

const reg = loadContentSet("", "srd");
const fighter = reg.ofType("Class").find((c) => c.name === "Fighter")!;
const r = resolve(autoFill({ ...newCharacter(), classes: [{ classId: fighter.id, level: 3 }] }, reg), reg);
const sh = buildSheet(r);
const NAME = "Ability Score Improvement: Ability Score Improvement (+1, +1) and a good deal more of the same";
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const flat = (t: string) => t.replace(/\s+/g, "");

/** Everything drawn as text, in order, with where it ends. */
function watch() {
  const drawn: { text: string; x: number; end: number }[] = [];
  vi.spyOn(PDFPage.prototype, "drawText").mockImplementation((text, o) => {
    drawn.push({ text, x: o!.x!, end: o!.x! + o!.font!.widthOfTextAtSize(text, o!.size!) });
  });
  return drawn;
}
afterEach(() => vi.restoreAllMocks());

describe("nothing is cut off", () => {
  it("a long feature name on the sheet breaks into lines inside its column, and its text follows whole", async () => {
    const pdf = await PDFDocument.create();
    const f = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
    const d = buildFillData(r, sh);
    const drawn = watch();
    d.featureList = [{ group: "Class features", name: NAME, usage: "", text: `Increase ${words(30)}` }];
    await drawSoulForgeSheet(pdf, f, d, [595.28, 841.89]);
    const all = flat(drawn.map((t) => t.text).join(" "));
    expect(all).toContain(flat(NAME));
    expect(all).toContain(flat(`Increase ${words(30)}`));
    const at = drawn.findIndex((t) => t.text.startsWith("Ability Score Improvement:"));
    // The class features box has two columns of about 170 points each.
    for (const t of drawn.slice(at, at + 8)) expect(t.end - drawn[at].x, t.text).toBeLessThan(180);
  });

  it("a long name and a long text are whole on the cards", async () => {
    const font = (n: string) => readFileSync(`node_modules/dejavu-fonts-ttf/ttf/${n}.ttf`);
    const fonts = { regular: font("DejaVuSansCondensed"), bold: font("DejaVuSansCondensed-Bold") };
    const long = { ...sh, features: [{ ...sh.features.find((x) => x.type === "Class Feature")!, name: NAME, text: words(900) }] };
    const drawn = watch();
    await buildPdf(r, long, { ...DEFAULT_PDF_OPTIONS, sheet: false, spellCards: false, itemCards: false, featureCards: true, formCards: false, tips: false }, fonts); // prettier-ignore
    const all = flat(drawn.map((t) => t.text).join(" "));
    expect(drawn.filter((t) => t.text.endsWith("...")).map((t) => t.text)).toEqual([]);
    expect(all).toContain(flat(NAME));
    for (const w of ["word0", "word450", "word899"]) expect(all).toContain(w);
  });
});
