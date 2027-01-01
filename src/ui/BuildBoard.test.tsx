// @vitest-environment happy-dom
/** The build board: a line of what is left opens the card where that choice is made. */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { loadContentSet } from "../engine/testContent";
import { BuildBoard } from "./BuildBoard";
import { UiProvider } from "./Learn";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The board asks for nothing from the network here.
vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));

it("the proficiency an item asks is picked on the equipment card its line opens", async () => {
  const reg = loadContentSet("", "srd-5.1");
  const some = reg.get("ID_5ET_ITEM_DMG_CLOAK_OF_PROTECTION")!;
  reg.addElements([
    {
      ...some,
      id: "ID_TEST_GLOVES",
      name: "Test Gloves",
      description: "",
      rules: [
        {
          kind: "select",
          type: "Proficiency",
          name: "Proficiency, Test Gloves",
          supports: "ID_5ET_SKILL_ARCANA|ID_5ET_SKILL_HISTORY",
          number: 1,
        },
      ],
    },
  ]);
  reg.build();
  const first = (type: string) => reg.ofType(type)[0].id;
  const start: Character = {
    ...newCharacter(),
    race: first("Race"),
    background: first("Background"),
    classes: [{ classId: reg.ofType("Class").find((c) => c.name === "Fighter")!.id, level: 1 }],
    inventory: [{ uid: "g", id: "ID_TEST_GLOVES", qty: 1, equipped: true, attuned: true }],
  };
  function Host() {
    const [ch, set] = useState(start);
    return (
      <UiProvider reg={reg}>
        <BuildBoard r={resolve(ch, reg)} ch={ch} set={set} />
      </UiProvider>
    );
  }
  const el = document.createElement("div");
  document.body.append(el);
  await act(async () => createRoot(el).render(<Host />));
  const line = [...document.querySelectorAll<HTMLElement>(".board-status li button")].find((b) => /Test Gloves/.test(b.textContent ?? ""));
  expect(line?.textContent).toMatch(/Equipment/);
  await act(async () => line!.click());
  await act(async () => new Promise((done) => setTimeout(done, 1200)));
  const card = document.querySelector(".card-back")!;
  expect(card.querySelector(".slot-list")?.textContent).toMatch(/Test Gloves/);
});
