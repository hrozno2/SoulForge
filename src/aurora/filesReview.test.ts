/**
 * What the second reading of the file fixes found: a newer deleted character lost with an older copy of it, uses spent
 * of a feat, an edited attack and a changed bonus, weight or price in Soul Forge's own Foundry export.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { makeBackup, restoreBackup } from "./backup";
import { newCharacter, type Character } from "./character";
import { resolve } from "./engine";
import { exportFoundry, exportNotes } from "./exportForeign";
import { importForeignCharacter } from "./foreign";
import type { KeptContent } from "./keptContent";
import { ARegistry } from "./registry";
import { closeDb, keptStore, listCharacters, listTrash, restoreTrashed, saveCharacterRecord, trashCharacter } from "./storage";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const clean = (x: unknown): Json => JSON.parse(JSON.stringify(x)) as Json;

describe("Recently deleted", () => {
  beforeEach(async () => {
    await closeDb();
    await new Promise((done, fail) => {
      const req = indexedDB.deleteDatabase("charforge");
      req.onsuccess = done;
      req.onerror = fail;
    });
  });
  const kept = (id: string) =>
    ({
      version: "t",
      elements: [{ id, name: id, type: "Feat", source: "Homebrew", supports: [], setters: {}, rules: [], description: id }],
    }) as unknown as KeptContent;
  const save = async (updated: number) => {
    const name = `Copy ${updated}`;
    await saveCharacterRecord({ id: "y", name, summary: "", updated, data: { ...newCharacter(), name } });
    await keptStore.put("y", kept(`K${updated}`));
  };

  it("keeps the newer deleted copy when the older one a backup put back is deleted too", async () => {
    await save(100);
    const backup = await makeBackup();
    await save(200);
    await trashCharacter("y");
    await restoreBackup(backup);
    await trashCharacter("y");
    expect((await listTrash()).map((t) => t.rec.name).sort()).toEqual(["Copy 100", "Copy 200"]);
    // Again: nothing doubles.
    await restoreBackup(backup);
    await trashCharacter("y");
    const trash = await listTrash();
    expect(trash.map((t) => t.rec.name).sort()).toEqual(["Copy 100", "Copy 200"]);
    for (const t of trash) await restoreTrashed(t.rec.id);
    const back = await listCharacters();
    expect(back.map((c) => c.name).sort()).toEqual(["Copy 100", "Copy 200"]);
    for (const c of back) expect((await keptStore.get(c.id))?.elements.map((e) => e.id)).toEqual([`K${c.updated}`]);
    expect(await listTrash()).toEqual([]);
  });

  it("holds one entry of a character deleted, put back and deleted again", async () => {
    await save(100);
    await trashCharacter("y");
    await restoreTrashed("y");
    await save(200);
    await trashCharacter("y");
    expect((await listTrash()).map((t) => t.rec.name)).toEqual(["Copy 200"]);
  });
});

describe("a Foundry export of Soul Forge's", () => {
  const srd = loadContentSet("", "srd");
  const sword = srd.ofType("Weapon").find((e) => e.name === "Longsword" && e.id.includes("_PHB_"))!.id;
  const ch: Character = {
    ...newCharacter(),
    classes: [{ classId: "ID_5ET_CLASS_PHB_FIGHTER", level: 4 }],
    inventory: [
      { uid: "s", id: sword, label: "Requital", magic: 2, qty: 1, equipped: true, attuned: false },
      { uid: "c", id: "", qty: 1, equipped: false, attuned: false, custom: { name: "Locket", weight: 2, cost: "3 gp" } },
    ],
  };

  it("takes a bonus, weight and price given in Foundry, and keeps its own where none was", () => {
    const file = clean(exportFoundry(resolve(ch, srd)));
    const read = () => clean(importForeignCharacter(file, srd).character.inventory);
    expect(read()).toEqual(clean(ch.inventory));
    file.items.find((x: Json) => /Requital/.test(x.name)).system.magicalBonus = "3";
    Object.assign(file.items.find((x: Json) => x.name === "Locket").system, {
      weight: { value: 9 },
      price: { value: 5, denomination: "sp" },
    });
    const [s, c] = read() as unknown as Json[];
    expect(s).toMatchObject({ id: sword, label: "Requital", magic: 3 });
    expect(c.custom).toEqual({ name: "Locket", weight: 9, cost: "5 sp" });
  });

  it("names the attacks the player changed", () => {
    const r = resolve({ ...ch, attackEdits: { s: { bonusAdjust: 1 } } }, srd);
    expect(exportNotes(r, "Foundry").join("\n")).toMatch(/changes to attacks: Requital \+2/);
    expect(exportNotes(r, "Roll20").join("\n")).not.toMatch(/changes to attacks/);
    expect(exportNotes(resolve({ ...ch, attackEdits: { s: {} } }, srd), "Foundry").join("\n")).not.toMatch(/changes to attacks/);
  });

  it("carries the uses spent of a feat, and gives them back without the record too", () => {
    const feat = {
      id: "ID_TEST_FEAT_FORTUNE",
      name: "Test Fortune",
      type: "Feat",
      source: "Test",
      supports: [],
      setters: {},
      rules: [],
      description: "<p>Three times.</p>",
      compendiumHidden: false,
      sheet: { display: true, usage: "3/Long Rest", descriptions: [{ text: "Three times." }] },
    };
    const reg = new ARegistry();
    reg.addElements([...srd.all(), feat as never]);
    reg.build();
    const spent = { ...ch, extras: [feat.id], play: { ...ch.play, featureUses: { [feat.id]: 2 } } };
    const file = clean(exportFoundry(resolve(spent, reg)));
    expect(file.items.find((x: Json) => x.name === feat.name).system.uses).toMatchObject({ max: "3", spent: 2 });
    expect(importForeignCharacter(file, reg).character.play.featureUses).toEqual({ [feat.id]: 2 });
  });
});
