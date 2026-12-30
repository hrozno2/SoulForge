/** The story that goes on after page two was broken for that page's wide box, and ran off the paper in the half columns. */
import { PDFDocument, PDFPage, StandardFonts, type PDFFont } from "pdf-lib";
import { afterEach, expect, it, vi } from "vitest";
import { maximal } from "../sheets/testdata";
import { drawSoulForgeSheet } from "./sheetSF";

afterEach(() => vi.restoreAllMocks());

it("the story and the notes go on inside the page, every word of them", async () => {
  const pdf = await PDFDocument.create();
  const f = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const drawn: string[] = [];
  const wide: string[] = [];
  // oxlint-disable-next-line typescript/unbound-method -- called with its page below
  const draw = PDFPage.prototype.drawText;
  vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, text, o) {
    drawn.push(text);
    if (o?.x !== undefined && o.x + (o.font as PDFFont).widthOfTextAtSize(text, o.size ?? 0) > 612 - 18) wide.push(text);
    return draw.call(this, text, o);
  });
  const words = (n: number, w: string) => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");
  const d = {
    ...maximal(),
    backstory: `${words(900, "tale")}\n\nA second part.\nA third.`,
    notes: words(400, "note"),
    body: { ...maximal().body, deity: "Saint Orsolya" },
  };
  await drawSoulForgeSheet(pdf, f, d, [612, 792]);
  expect(wide).toEqual([]);
  const all = drawn.join(" ").split(/\s+/);
  for (const w of [...words(900, "tale").split(" "), ...words(400, "note").split(" ")]) expect(all.filter((x) => x === w)).toEqual([w]);
  // A line the player began stays a line.
  expect(drawn).toEqual(expect.arrayContaining(["A second part.", "A third.", "Saint Orsolya"]));
});
