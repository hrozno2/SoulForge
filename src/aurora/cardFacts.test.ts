/** The card's facts are kept with the saved record, so a card does not go dark when its content is no longer loaded. */
import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { keptCardFacts, type CardFacts } from "./cardFacts";
import { newCharacter } from "./character";
import { closeDb, listCharacters, restoreTrashed, saveCharacterRecord, setCardFacts, trashCharacter } from "./storage";
import { makeBackup, restoreBackup } from "./backup";

const card: CardFacts = {
  classes: "Druid 5",
  firstClass: "Druid",
  species: "Tortle",
  background: "Hermit",
  level: 5,
  hp: 38,
  ac: 17,
  speed: 30,
  abilities: [{ id: "strength", score: 12, mod: 1 }],
};
const rec = (id: string, extra = {}) => ({ id, name: "Carambo", summary: "Tortle Druid 5", updated: 100, data: newCharacter(), ...extra });

it("a save without card facts keeps the ones saved before; a save with new ones replaces them", async () => {
  await saveCharacterRecord(rec("a", { card }));
  // Saved again while its content is not loaded: nothing can be worked out, so nothing is passed.
  await saveCharacterRecord(rec("a", { updated: 200 }));
  expect((await listCharacters())[0].card).toEqual(card);
  await saveCharacterRecord(rec("a", { updated: 300, card: { ...card, hp: 44 } }));
  expect((await listCharacters())[0].card?.hp).toBe(44);
  await closeDb();
});

it("they survive the trash and a backup", async () => {
  await saveCharacterRecord(rec("b", { card }));
  await trashCharacter("b");
  await restoreTrashed("b");
  expect((await listCharacters()).find((r) => r.id === "b")?.card).toEqual(card);
  const backup = await makeBackup();
  expect(backup.characters.find((c) => c.id === "b")?.card).toEqual(card);
  await restoreBackup({ ...backup, characters: backup.characters.map((c) => ({ ...c, card: { ...card, ac: 19 } })) }, "replace");
  expect((await listCharacters()).find((r) => r.id === "b")?.card?.ac).toBe(19);
  await closeDb();
});

// Chris 2026-11-29: a character saved before the facts were kept gets them without being touched otherwise, so its
// card is whole at the next start before the rules content is read.
it("setting the facts changes nothing else of the record, and works on the copy that is stored now", async () => {
  await saveCharacterRecord(rec("c", { updated: 500, data: { ...newCharacter(), name: "Edited since the list was read" } }));
  await setCardFacts("c", card);
  const got = (await listCharacters()).find((r) => r.id === "c")!;
  expect(got.card).toEqual(card);
  expect(got.updated).toBe(500);
  expect(got.data.name).toBe("Edited since the list was read");
  // A character that is gone is not brought back.
  await setCardFacts("nobody", card);
  expect((await listCharacters()).some((r) => r.id === "nobody")).toBe(false);
  await closeDb();
});

it("facts that are not whole are not trusted", () => {
  expect(keptCardFacts(card)).toEqual(card);
  expect(keptCardFacts(undefined)).toBeNull();
  expect(keptCardFacts({ ...card, hp: "38" })).toBeNull();
  expect(keptCardFacts({ ...card, abilities: [{ id: "strength" }] })).toBeNull();
});
