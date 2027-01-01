/** What goes on after page one fills the columns it goes on in: it kept page one's narrow lines. */
import { PDFDocument, PDFPage, StandardFonts } from "pdf-lib";
import { afterEach, expect, it, vi } from "vitest";
import { maximal } from "../sheets/testdata";
import { drawSoulForgeSheet } from "./sheetSF";

afterEach(() => vi.restoreAllMocks());

const words = (n: number, w: string) => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");

/** The sheet with these class features, as the lines drawn on each page. */
async function draw(featureList: ReturnType<typeof maximal>["featureList"]) {
  const pdf = await PDFDocument.create();
  const f = { r: await pdf.embedFont(StandardFonts.Helvetica), b: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const drawn: { text: string; width: number; page: number }[] = [];
  vi.spyOn(PDFPage.prototype, "drawText").mockImplementation(function (this: PDFPage, text, o) {
    drawn.push({ text, width: o!.font!.widthOfTextAtSize(text, o!.size!), page: pdf.getPages().indexOf(this) });
  });
  await drawSoulForgeSheet(pdf, f, { ...maximal(), featureList }, [595.28, 841.89]);
  return drawn;
}
const COLUMN = (595.28 - 56 - 12) / 2 - 12;

it("a long feature that goes on at the end fills the wider column, every word once and in order", async () => {
  const drawn = await draw([
    { group: "Class features", name: "Long One", usage: "", text: `${words(1500, "deed")}\n• first entry\n• second entry` },
  ]);
  const body = drawn.filter((t) => /^deed\d/.test(t.text));
  expect(body.flatMap((t) => t.text.split(" "))).toEqual(words(1500, "deed").split(" "));
  // The paragraph is cut in its middle, so the first line of the next page goes on with it.
  const later = body.filter((t) => t.page > 0);
  expect(later.length).toBeGreaterThan(20);
  for (const t of later.slice(0, -1)) expect(t.width, t.text).toBeGreaterThan(COLUMN * 0.8);
  for (const t of later) expect(t.width, t.text).toBeLessThanOrEqual(COLUMN);
  // Lines of a list stay lines.
  const texts = drawn.map((t) => t.text);
  expect(texts).toContain("• first entry");
  expect(texts).toContain("• second entry");
});

it("features that go on whole keep their names, and do not run into each other", async () => {
  const list = Array.from({ length: 30 }, (_, i) => ({ group: "Class features" as const, name: `Feature ${i}`, usage: "", text: words(60, `f${i}x`) })); // prettier-ignore
  const drawn = await draw(list);
  for (let i = 0; i < 30; i++) {
    const at = drawn.findIndex((t) => t.text.trim() === `Feature ${i}.`);
    expect(at, `Feature ${i}`).toBeGreaterThan(-1);
    const mine = drawn.filter((t) => t.text.startsWith(`f${i}x`));
    expect(mine.flatMap((t) => t.text.split(" "))).toEqual(words(60, `f${i}x`).split(" "));
    const last = mine.at(-1)!;
    // Only a paragraph's last line may be short, and the one the heading shares.
    if (mine[0].page > 0) for (const t of mine.slice(1)) if (t !== last) expect(t.width).toBeGreaterThan(COLUMN * 0.8);
  }
});
