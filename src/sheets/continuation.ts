/**
 * Continuation pages for the standard sheets: spells that do not fit a sheet's own spell table are added at the end
 * of the PDF in a table of the same kind, so nothing is cut off (plan principle P6).
 */
import { rgb, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import type { FillData, SpellRow } from "./data";

const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.42, 0.42, 0.45);
const RULE = rgb(0.75, 0.75, 0.78);

/** Shortens text to a width, ending with "..." when cut. */
function fit(font: PDFFont, text: string, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > width) t = t.slice(0, -1);
  return `${t}...`;
}

/** Adds pages with the attacks the sheet's own attack rows have no room for, with their bonus, damage and notes. */
export function appendAttackPages(doc: PDFDocument, font: PDFFont, rows: FillData["weapons"], who: string): number {
  if (!rows.length) return 0;
  const { width: W, height: H } = doc.getPage(0).getSize();
  const M = 36;
  const rowH = 15;
  const cols = [
    { key: "name", label: "Attack", w: 150 },
    { key: "bonus", label: "Bonus / DC", w: 56 },
    { key: "damage", label: "Damage and type", w: 130 },
    { key: "notes", label: "Notes", w: W - 2 * M - 336 },
  ] as const;
  const perPage = Math.floor((H - 2 * M - 46) / rowH);
  let pages = 0;
  for (let start = 0; start < rows.length; start += perPage) {
    const page: PDFPage = doc.addPage([W, H]);
    pages++;
    page.drawText(fit(font, `${who}: Attacks, continued`, 13, W - 2 * M), { x: M, y: H - M - 4, size: 13, font, color: INK });
    let y = H - M - 30;
    const line = (cell: (key: (typeof cols)[number]["key"], label: string) => string, size: number, at: number, color = INK) => {
      let x = M;
      for (const c of cols) {
        page.drawText(fit(font, cell(c.key, c.label), size, c.w - 4), { x: x + 2, y: at, size, font, color });
        x += c.w;
      }
    };
    line((_, label) => label, 7.5, y, MUTED);
    y -= 5;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: INK });
    for (const w of rows.slice(start, start + perPage)) {
      y -= rowH;
      line((key) => w[key], 8.5, y + 3);
      page.drawLine({ start: { x: M, y: y - 1 }, end: { x: W - M, y: y - 1 }, thickness: 0.3, color: RULE });
    }
  }
  return pages;
}

/** What the player is told about them. */
export const attackNote = (count: number, pages: number) =>
  `${count} attack${count === 1 ? "" : "s"} did not fit the sheet's attack rows and continue${count === 1 ? "s" : ""} on ${pages === 1 ? "a page" : `${pages} pages`} at the end.`;

/**
 * Adds pages listing `rows` after the last page. `title` names what continues ("Spells, continued"); `who` is the
 * character's name. The prepared box is filled for prepared spells; cantrips have none.
 */
export function appendSpellPages(doc: PDFDocument, font: PDFFont, rows: SpellRow[], title: string, who: string): number {
  if (!rows.length) return 0;
  const first = doc.getPage(0);
  const { width: W, height: H } = first.getSize();
  const M = 36;
  const rowH = 15;
  const cols = [
    { key: "prep", label: "Prep", w: 26 },
    { key: "level", label: "Lvl", w: 24 },
    { key: "name", label: "Spell", w: 150 },
    { key: "time", label: "Time", w: 46 },
    { key: "range", label: "Range", w: 56 },
    { key: "duration", label: "Duration", w: 64 },
    { key: "crm", label: "C R M", w: 38 },
    { key: "notes", label: "Notes", w: 0 },
  ];
  const used = cols.reduce((t, c) => t + c.w, 0);
  cols[cols.length - 1].w = W - 2 * M - used;
  const perPage = Math.floor((H - 2 * M - 46) / rowH);
  let pages = 0;
  for (let start = 0; start < rows.length; start += perPage) {
    const page: PDFPage = doc.addPage([W, H]);
    pages++;
    page.drawText(fit(font, `${who}: ${title}`, 13, W - 2 * M), { x: M, y: H - M - 4, size: 13, font, color: INK });
    let y = H - M - 30;
    let x = M;
    for (const c of cols) {
      page.drawText(c.label, { x: x + 2, y, size: 7.5, font, color: MUTED });
      x += c.w;
    }
    y -= 5;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: INK });
    for (const sp of rows.slice(start, start + perPage)) {
      y -= rowH;
      x = M;
      const cell: Record<string, string> = {
        level: sp.level === "0" ? "C" : sp.level,
        name: sp.name,
        time: sp.time,
        range: sp.range,
        duration: sp.duration,
        crm: [sp.concentration ? "C" : "-", sp.ritual ? "R" : "-", sp.m ? "M" : "-"].join(" "),
        notes: sp.notes,
      };
      for (const c of cols) {
        if (c.key === "prep") {
          if (sp.level !== "0") {
            page.drawRectangle({
              x: x + 8,
              y: y + 2,
              width: 8,
              height: 8,
              borderColor: INK,
              borderWidth: 0.7,
              color: sp.prepared ? INK : undefined,
            });
          }
        } else {
          page.drawText(fit(font, cell[c.key] ?? "", 8.5, c.w - 4), { x: x + 2, y: y + 3, size: 8.5, font, color: INK });
        }
        x += c.w;
      }
      page.drawLine({ start: { x: M, y: y - 1 }, end: { x: W - M, y: y - 1 }, thickness: 0.3, color: RULE });
    }
    page.drawText(
      `Prep: mark the spells you prepare (a filled box is always prepared). C R M: concentration, ritual, material component.`,
      { x: M, y: M - 10, size: 7, font, color: MUTED },
    );
  }
  return pages;
}

/** Text a box has no room for: the box's name on the sheet, and the text from the paragraph that is cut off. */
export interface CutText {
  box: string;
  text: string;
}

const boxTitle = (name: string): string =>
  /feat|trait/i.test(name)
    ? "Features and traits"
    : /equip|treasure|inventor|gear/i.test(name)
      ? "Equipment"
      : /backstory|history/i.test(name)
        ? "Backstory"
        : /proficien|language/i.test(name)
          ? "Proficiencies and languages"
          : /attack|spellcasting/i.test(name)
            ? "Attacks and spellcasting"
            : "More from the sheet";

/** Adds pages, in two columns, with the text the sheet's boxes have no room for. */
export function appendTextPages(doc: PDFDocument, font: PDFFont, cuts: CutText[], who: string): number {
  if (!cuts.length) return 0;
  const { width: W, height: H } = doc.getPage(0).getSize();
  const M = 36;
  const GAP = 18;
  const colW = (W - 2 * M - GAP) / 2;
  const size = 8.5;
  const lh = 11.5;
  // A line to draw; a paragraph's first line has a little room above it.
  const lines: { text: string; head?: boolean; first?: boolean }[] = [];
  let title = "";
  for (const c of cuts) {
    if (boxTitle(c.box) !== title) lines.push({ text: `${(title = boxTitle(c.box))}, continued`, head: true, first: true });
    for (const para of c.text.split("\n").filter((x) => x.trim())) {
      let cur = "";
      let first = true;
      const push = () => {
        lines.push({ text: cur, first });
        first = false;
      };
      for (let word of para.split(/\s+/).filter(Boolean)) {
        // A word wider than the column is broken, not cut.
        while (font.widthOfTextAtSize(word, size) > colW) {
          let n = word.length - 1;
          while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > colW) n--;
          if (cur) push();
          cur = word.slice(0, n);
          push();
          cur = "";
          word = word.slice(n);
        }
        const next = cur ? `${cur} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= colW) cur = next;
        else {
          push();
          cur = word;
        }
      }
      if (cur) push();
    }
  }
  const top = H - M - 34;
  let pages = 0;
  let page: PDFPage | undefined;
  let col = 1;
  let y = 0;
  lines.forEach((l, i) => {
    const gap = l.first ? (l.head ? 8 : 3) : 0;
    // A heading does not stand alone at the foot of a column.
    if (!page || y - gap - lh * (l.head && i < lines.length - 1 ? 2 : 1) < M) {
      col = page ? 1 - col : 0;
      if (!page || col === 0) {
        page = doc.addPage([W, H]);
        pages++;
        page.drawText(fit(font, `${who}: continued from the sheet`, 13, W - 2 * M), { x: M, y: H - M - 4, size: 13, font, color: INK });
        page.drawLine({ start: { x: M, y: top + 14 }, end: { x: W - M, y: top + 14 }, thickness: 0.8, color: INK });
      }
      y = top;
    } else y -= gap;
    y -= lh;
    page.drawText(l.text, { x: M + col * (colW + GAP), y: y + 3, size: l.head ? 10 : size, font, color: l.head ? MUTED : INK });
  });
  return pages;
}

/** What the player is told about them. */
export const textNote = (cuts: CutText[], pages: number) =>
  `${[...new Set(cuts.map((c) => boxTitle(c.box)))].join(", ")}: the text is longer than the sheet's box and continues on ${pages === 1 ? "a page" : `${pages} pages`} at the end.`;
