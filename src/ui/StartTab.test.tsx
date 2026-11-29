// @vitest-environment happy-dom
/** Home's character cards: every saved character shows once the library is read, with what was kept at its last save. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { newCharacter } from "../aurora/character";

vi.mock("../aurora/storage", () => ({
  listCharacters: async () => [
    {
      id: "a",
      name: "Ora",
      summary: "",
      updated: Date.now(),
      data: { ...newCharacter(), name: "Ora", classes: [{ classId: "ID_X_CLASS", level: 3 }] },
    },
  ],
  setCardFacts: async () => undefined,
  keptStore: { ids: async () => new Set<string>(), get: async () => undefined, put: async () => undefined },
  trashCharacter: async () => undefined,
  listTrash: async () => [],
  restoreTrashed: async () => undefined,
  purgeTrashed: async () => undefined,
  TRASH_DAYS: 30,
}));

describe("Home cards", () => {
  // Chris 2026-11-29: after an update the list was empty while the rules content was read again. Every saved
  // character shows as soon as the library is read; it opens once the content is in. (Before: C1.6 held the cards back.)
  it("show every saved character before the content is ready, not yet to open; then open", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { StartTab } = await import("./StartTab");
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    const props = {
      currentId: "",
      onOpen: () => undefined,
      onNew: () => undefined,
      onRandom: () => undefined,
      sourceCount: 1,
      goContent: () => undefined,
      onImportForeign: async () => "",
    };
    await act(async () => {
      root.render(<StartTab {...props} contentReady={false} />);
    });
    // Before the library is read there is no "no characters" line: that would be untrue.
    expect(el.textContent).not.toContain("No saved characters yet");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(el.querySelectorAll(".char-card")).toHaveLength(1);
    expect(el.querySelector(".char-card")!.textContent).toContain("Ora");
    expect((el.querySelector(".char-card-body") as HTMLButtonElement).disabled).toBe(true);
    expect(el.textContent).not.toContain("No saved characters yet");
    await act(async () => {
      root.render(<StartTab {...props} contentReady />);
    });
    expect(el.querySelectorAll(".char-card")).toHaveLength(1);
    expect((el.querySelector(".char-card-body") as HTMLButtonElement).disabled).toBe(false);
    act(() => root.unmount());
  });

  // UX notes of 2026-11-10, bug 12: with its class missing a card read "?" and "HP 0 / -1".
  it("say so when a character's content is not loaded, and show no numbers", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const { StartTab } = await import("./StartTab");
    const { ARegistry } = await import("../aurora/registry");
    const reg = new ARegistry();
    reg.build();
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    const props = {
      currentId: "",
      onOpen: () => undefined,
      onNew: () => undefined,
      onRandom: () => undefined,
      sourceCount: 1,
      goContent: () => undefined,
      onImportForeign: async () => "",
    };
    await act(async () => {
      root.render(<StartTab {...props} contentReady reg={reg} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const card = el.querySelector(".char-card")!;
    expect(card.textContent).toContain("Needs content that is not loaded");
    expect(card.querySelector(".char-card-stats")).toBeNull();
    expect(card.textContent).not.toContain("?");
    act(() => root.unmount());
  });

  // Chris 2026-11-28: after Aurora's content left the app, cards went dark. A card keeps what it showed when the
  // character was last saved with its content.
  it("show the numbers kept with the saved character when its content is not loaded", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const storage = await import("../aurora/storage");
    const list = await storage.listCharacters();
    (list[0] as { card?: unknown }).card = {
      classes: "Druid 5",
      firstClass: "Druid",
      species: "Tortle",
      background: "Hermit",
      level: 5,
      hp: 38,
      ac: 17,
      speed: 30,
      abilities: [{ id: "wisdom", score: 16, mod: 3 }],
    };
    vi.spyOn(storage, "listCharacters").mockResolvedValue(list);
    const { StartTab } = await import("./StartTab");
    const { ARegistry } = await import("../aurora/registry");
    const reg = new ARegistry();
    reg.build();
    const el = document.createElement("div");
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(
        <StartTab
          currentId=""
          onOpen={() => undefined}
          onNew={() => undefined}
          onRandom={() => undefined}
          sourceCount={1}
          goContent={() => undefined}
          onImportForeign={async () => ""}
          contentReady
          reg={reg}
        />,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const card = el.querySelector(".char-card")!;
    expect(card.textContent).toContain("Level 5 · Tortle · Druid 5");
    expect(card.textContent).toContain("Shown as last saved");
    expect(card.querySelector(".cc-hp")?.textContent).toContain("38");
    expect(card.querySelector(".cc-ac")?.textContent).toContain("17");
    expect(card.textContent).not.toContain("Needs content that is not loaded");
    act(() => root.unmount());
  });
});
