/**
 * Every feature of the sheet is printed, a list of options is not one of them, and a long text prints in seconds.
 * The print data kept its own list of feature types, without Optional Features: chosen invocations, metamagic and
 * maneuvers were on the Sheet tab and on no printed sheet, and Play's Features left them out too. A 2024 Warlock on
 * the free rules printed the book's whole list of invocations instead, 8,000 characters in one paragraph, and the PDF
 * library took 21 minutes to break it into lines (full check 2026-12-26, seed 798883567).
 */
import { readFileSync } from "node:fs";
import {
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFTextField,
  decodePDFRawStream,
  defaultTextFieldAppearanceProvider,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { describe, expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { autoFill } from "../aurora/autofill";
import { buildSheet, FEATURE_GROUPS } from "../aurora/sheet";
import { loadContentSet } from "../engine/testContent";
import { buildFillData } from "./data";
import { fillAuto, wrappedTextProvider } from "./forms";
import { featureOfLine } from "./dldm";
import { fillOfficialSheet } from "./official";

const reg = loadContentSet("", "srd");
const of = (classId: string, level: number): Character => {
  let n = 0;
  return autoFill(
    {
      ...newCharacter(),
      abilityMethod: "manual",
      abilityBase: { strength: 13, dexterity: 14, constitution: 12, intelligence: 10, wisdom: 13, charisma: 16 },
      classes: [{ classId, level }],
    },
    reg,
    () => (n = (n * 16807 + 11) % 2147483647) / 2147483647,
  );
};
const CLASSES = reg.ofType("Class").filter((c) => !c.compendiumHidden);

describe("every feature of the sheet is on the paper", () => {
  it("for every class of the free rules at level 12", () => {
    const missing: string[] = [];
    let optional = 0;
    for (const c of CLASSES) {
      const r = resolve(of(c.id, 12), reg);
      const sh = buildSheet(r);
      const d = buildFillData(r, sh);
      const printed = new Set(d.featureList.map((f) => f.name.toLowerCase()));
      for (const f of sh.features) {
        if (f.type === "Optional Feature") optional++;
        // The 2024 background's "Origin Feat" option stands for the feat chosen through it, which is listed.
        const el = f.id ? reg.get(f.id) : undefined;
        if (el?.type === "Background Feature" && el.rules.some((x) => x.kind === "select" && x.type === "Feat")) continue;
        if (!printed.has(f.name.toLowerCase())) missing.push(`${c.name} (${c.source}): ${f.type} ${f.name}`);
      }
    }
    expect(missing).toEqual([]);
    expect(optional).toBeGreaterThan(5);
  });

  it("no list of options stands among the features, in either edition", () => {
    for (const c of CLASSES)
      expect(
        buildSheet(resolve(of(c.id, 12), reg))
          .features.filter((f) => /\boptions$/i.test(f.name))
          .map((f) => f.name),
      ).toEqual([]);
  });

  it("the tabs and the print data read the one list of feature types", () => {
    // A type of the list named in quotes beside another is a list of its own, which goes stale.
    const own = new RegExp(`"(${FEATURE_GROUPS.flatMap((g) => g.types).join("|")})"\\s*[,\\]]`);
    for (const f of ["src/ui/PlayTab.tsx", "src/ui/SheetTab.tsx", "src/ui/SheetGlance.tsx", "src/sheets/data.ts", "src/pdf/exportPdf.ts"])
      expect(own.exec(readFileSync(f, "utf8"))?.[0], f).toBeUndefined();
  });
});

describe("what a box has no room for", () => {
  const sheet = async (height: number) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    for (const [name, y, h] of [
      ["Character Name", 700, 20],
      ["Features and Traits", 40, height],
    ] as const) {
      const tf = doc.getForm().createTextField(name);
      tf.addToPage(page, { x: 40, y, width: 180, height: h, borderWidth: 0 });
      if (h > 40) tf.enableMultiline();
    }
    return doc.save();
  };
  const font = { regular: readFileSync("node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf") };
  const r = resolve(of("ID_5ET_CLASS_XPHB_WARLOCK", 12), reg);
  const data = buildFillData(r, buildSheet(r));

  it("continues on pages at the end, from the paragraph that is cut off, and the field keeps all of it", async () => {
    const res = await fillAuto(await sheet(200), data, font);
    expect(res.notes.join(" ")).toMatch(/Features and traits: the text is longer than the sheet's box and continues on/);
    const doc = await PDFDocument.load(res.bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const text = doc.getForm().getTextField("Features and Traits").getText() ?? "";
    for (const f of data.featureList) expect(text).toContain(f.name);
  });

  it("a printed 2024 sheet's boxes have several lines, and its check boxes no square of their own", async () => {
    // The fields it is given were of one line: every features box showed one line, cut off at its edge (since 2026-10-27).
    const blank = await PDFDocument.create();
    for (const _ of [0, 1]) blank.addPage([603, 774]);
    const res = await fillOfficialSheet(await blank.save(), "2024.pdf", data, font);
    expect([res.layout, res.form]).toEqual(["2024", true]);
    const form = (await PDFDocument.load(res.bytes)).getForm();
    for (const n of ["CLASS FEATURES 1", "CLASS FEATURES 2", "FEATS"])
      expect(
        form.getFields().some((f) => f.getName().trim() === n && f instanceof PDFTextField && f.isMultiline()),
        n,
      ).toBe(true);
    const lengths = [1, 2].map((n) => form.getTextField(`CLASS FEATURES ${n}`).getText()!.length);
    expect(Math.min(...lengths) / Math.max(...lengths)).toBeGreaterThan(0.3);
    const boxes = form.getFields().filter((f): f is PDFCheckBox => f instanceof PDFCheckBox);
    expect(boxes.length).toBeGreaterThan(20);
    // Off is an empty drawing.
    const off = boxes
      .flatMap((b) => b.acroField.getWidgets())
      .map((w) => {
        const n = w.getAppearances()?.normal;
        const st = n instanceof PDFDict ? n.lookup(PDFName.of("Off")) : undefined;
        return st instanceof PDFRawStream ? new TextDecoder().decode(decodePDFRawStream(st).decode()).trim() : "none";
      });
    expect(new Set(off)).toEqual(new Set([""]));
  });

  it("adds no page when the text fits", async () => {
    const res = await fillAuto(
      await sheet(200),
      { ...data, featureList: data.featureList.slice(-1).map((f) => ({ ...f, text: "Short." })) },
      font,
    );
    expect((await PDFDocument.load(res.bytes)).getPageCount()).toBe(1);
  });
});

describe("a long text in a sheet's field", () => {
  const make = async (text: string) => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(readFileSync("node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf"), { subset: true });
    const tf = doc.getForm().createTextField("t");
    tf.addToPage(doc.addPage([600, 800]), { x: 10, y: 10, width: 170, height: 500, borderWidth: 0 });
    tf.enableMultiline();
    tf.setText(text);
    tf.setFontSize(6);
    return { font, tf, widget: tf.acroField.getWidgets()[0] };
  };
  const words = (n: number) =>
    Array.from({ length: n }, (_, i) => ["Eldritch", "a", "invocation", "of", "fathomless", "AV", "To."][(i * i + 3 * i) % 7]).join(" ");
  const drawn = (x: unknown) =>
    JSON.stringify(x, (_k, v) =>
      v && typeof v === "object" && "toString" in v && !Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype ? String(v) : v,
    );

  it("is drawn exactly as the library draws it", async () => {
    for (const text of [words(60), `${words(30)}\n\n${words(25)}\nshort`, `  two  spaces ${words(20)}`, "one", ""]) {
      const { font, tf, widget } = await make(text);
      const lib = drawn(defaultTextFieldAppearanceProvider(tf as PDFTextField, widget, font));
      expect(drawn(wrappedTextProvider(tf as PDFTextField, widget, font))).toBe(lib);
      expect(tf.getText() ?? "").toBe(text);
    }
  });

  it("goes on in lines after a word wider than the field, where the library puts all the rest on one line", async () => {
    const long = "longwordwithoutanyspace".repeat(6);
    const { font, tf, widget } = await make(`x ${long} ${words(40)}`);
    const lines = (p: typeof wrappedTextProvider) => drawn(p(tf as PDFTextField, widget, font)).split(" Tj").length - 1;
    expect(lines(defaultTextFieldAppearanceProvider as typeof wrappedTextProvider)).toBe(2);
    expect(lines(wrappedTextProvider)).toBeGreaterThan(4);
  });

  it("takes no longer than its length asks for", async () => {
    const { font, tf } = await make(words(1500));
    const t = process.cpuUsage();
    tf.updateAppearances(font, wrappedTextProvider);
    expect(process.cpuUsage(t).user / 1e6).toBeLessThan(10);
    expect(tf.getText()).toBe(words(1500));
  });
});

describe("a feature left out of a DLDM box", () => {
  it("continues at the end as itself when another feature's name begins its own", () => {
    const list = [
      { group: "Class features", name: "Ability Score Improvement", usage: "", text: "Two or one." },
      { group: "Class features", name: "Ability Score Improvement: Feat", usage: "", text: "Take a feat." },
      { group: "Class features", name: "Rage", usage: "2/Long Rest", text: "Anger." },
    ];
    const of = (l: string) => featureOfLine(list, l)?.text;
    expect(of("Ability Score Improvement: Feat: Take a...")).toBe("Take a feat.");
    expect(of("Ability Score Improvement: Two...")).toBe("Two or one.");
    expect(of("Rage (2/Long Rest): Ang...")).toBe("Anger.");
    expect(of("Something the player wrote")).toBeUndefined();
  });
});
