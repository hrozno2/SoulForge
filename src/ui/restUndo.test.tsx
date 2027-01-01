// @vitest-environment happy-dom
/** A rest in Play and on Export acts at once, and its message takes it back (src/ui/RestUndo.tsx). */
import { act, StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newCharacter, type Character, type PlayState } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { buildSheet } from "../aurora/sheet";
import { loadContentSet } from "../engine/testContent";
import { setLanguage } from "../i18n";
import { UiProvider } from "./Learn";
import { PlayTab } from "./PlayTab";
import { RestNotice, RestUndoProvider, useTakeRest } from "./RestUndo";
import { SheetTab } from "./SheetTab";
import type { SetCharacter } from "./Slots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const reg = loadContentSet("", "srd-5.1");
const warlock = (play: Partial<PlayState>): Character => {
  const c = newCharacter();
  return {
    ...c,
    name: "Mira",
    hpMode: "average",
    classes: [{ classId: reg.ofType("Class").find((x) => x.name === "Warlock")!.id, level: 2 }],
    play: { ...c.play, ...play },
  };
};

type Screen = (p: { ch: Character; set: SetCharacter }) => React.ReactNode;
const Play: Screen = ({ ch, set }) => <PlayTab r={resolve(ch, reg)} ch={ch} set={set} />;
const Sheet: Screen = ({ ch, set }) => <SheetTab r={resolve(ch, reg)} ch={ch} set={set} />;

let unmount = () => {};
async function show(start: Character, View: Screen = Play, held = false) {
  let now = start;
  let change: SetCharacter = () => {};
  let open: (id: string) => void = () => {};
  const onRest = vi.fn();
  function Host() {
    const [ch, set] = useState(start);
    const [id, setId] = useState("one");
    now = ch;
    change = set;
    open = setId;
    return (
      <UiProvider reg={reg}>
        <RestUndoProvider id={id} ch={ch} set={set} held={held} onRest={onRest}>
          <View ch={ch} set={set} />
        </RestUndoProvider>
      </UiProvider>
    );
  }
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  unmount = () => {
    act(() => root.unmount());
    el.remove();
  };
  await act(async () =>
    root.render(
      <StrictMode>
        <Host />
      </StrictMode>,
    ),
  );
  const named = (name: string) =>
    [...el.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === name);
  const press = async (name: string) => {
    const b = named(name);
    expect(b, name).toBeTruthy();
    b!.focus();
    await act(async () => b!.click());
  };
  return {
    press,
    named,
    said: () => el.querySelector(".rest-notice span")?.textContent ?? "",
    edit: (fn: (c: Character) => Character) => act(async () => change(fn)),
    open: (id: string) => act(async () => open(id)),
    ch: () => now,
    onRest,
  };
}
const undoLong = "Undo: Long rest";

describe("a rest and its Undo", () => {
  afterEach(() => {
    unmount();
    setLanguage("en");
    vi.useRealTimers();
  });

  for (const [where, View] of [
    ["Play", Play],
    ["Export", Sheet],
  ] as const)
    it(`${where}: a long rest acts at once, says so, and Undo puts everything back`, async () => {
      const start = warlock({ hp: 3, pactUsed: 1, exhaustion: 1 });
      const p = await show(start, View);
      await p.press("Long rest");
      expect(p.ch().play).toMatchObject({ pactUsed: 0, exhaustion: 0 });
      expect(p.ch().play.hp).toBeGreaterThan(3);
      expect(p.said()).toBe("Long rest taken.");
      expect(p.onRest).toHaveBeenCalledTimes(1);
      await p.press(undoLong);
      expect(p.ch()).toEqual(start);
      expect(p.said()).toBe("Long rest undone.");
      expect(p.named(undoLong)).toBeUndefined();
      // The button that had the focus is gone: it goes back to the rest's own.
      expect(document.activeElement).toBe(p.named("Long rest"));
    });

  it("damage after the rest ends the offer, and stays", async () => {
    const p = await show(warlock({ hp: 3 }));
    await p.press("Long rest");
    await p.edit((c) => ({ ...c, play: { ...c.play, hp: 5 } }));
    expect(p.said()).toBe("");
    expect(p.named(undoLong)).toBeUndefined();
    // Healed back to where the rest left it: the offer does not come back by itself.
    await p.edit((c) => ({ ...c, play: { ...c.play, hp: buildSheet(resolve(c, reg)).hp } }));
    expect(p.named(undoLong)).toBeUndefined();
  });

  it("another note or condition leaves the offer, and is kept by it", async () => {
    const p = await show(warlock({ hp: 3 }));
    await p.press("Long rest");
    await p.edit((c) => ({ ...c, name: "Mirabel", play: { ...c.play, conditions: ["Prone"] } }));
    await p.press(undoLong);
    expect(p.ch()).toMatchObject({ name: "Mirabel", play: { hp: 3, conditions: ["Prone"] } });
  });

  it("two rests are undone one after the other", async () => {
    const start = warlock({ hp: 3, exhaustion: 2 });
    const p = await show(start);
    await p.press("Long rest");
    await p.press("Long rest");
    expect(p.ch().play.exhaustion).toBe(0);
    await p.press(undoLong);
    expect(p.ch().play.exhaustion).toBe(1);
    expect(p.said()).toBe("Long rest undone. The rest before it can be undone too.");
    await p.press(undoLong);
    expect(p.ch()).toEqual(start);
    expect(p.said()).toBe("Long rest undone.");
  });

  it("a second tap that changes nothing keeps the first rest's Undo", async () => {
    const start = warlock({ hp: 3 });
    const p = await show(start);
    await p.press("Long rest");
    await p.press("Long rest");
    await p.press(undoLong);
    expect(p.ch()).toEqual(start);
  });

  it("another character has no Undo for it, and × puts the message away", async () => {
    const p = await show(warlock({ hp: 3 }));
    await p.press("Long rest");
    await p.open("two");
    expect(p.said()).toBe("");
    await p.edit((c) => ({ ...c, play: { ...c.play, hp: 3 } }));
    await p.press("Long rest");
    await p.press("Close");
    expect(p.said()).toBe("");
    expect(p.ch().play.hp).toBeGreaterThan(3);
    expect(document.activeElement).toBe(p.named("Long rest"));
  });

  it("a short rest with nothing spent says so without Undo, and the message goes by itself", async () => {
    vi.useFakeTimers();
    const p = await show(warlock({ pactUsed: 0 }));
    await p.press("Short rest");
    expect(p.said()).toBe("Short rest taken.");
    expect(p.named("Undo: Short rest")).toBeUndefined();
    await act(async () => vi.advanceTimersByTime(7000));
    expect(p.said()).toBe("");
    // With something to take back it stays until the player is done with it.
    await p.edit((c) => ({ ...c, play: { ...c.play, pactUsed: 2 } }));
    await p.press("Short rest");
    await act(async () => vi.advanceTimersByTime(60_000));
    await p.press("Undo: Short rest");
    expect(p.ch().play.pactUsed).toBe(2);
  });

  it("nothing is said where the window does not save", async () => {
    const p = await show(warlock({ hp: 3 }), Play, true);
    await p.press("Long rest");
    expect(p.ch().play.hp).toBeGreaterThan(3);
    expect(p.said()).toBe("");
  });

  it("speaks the interface language", async () => {
    setLanguage("de");
    const p = await show(warlock({ hp: 3 }));
    await p.press("Lange Rast");
    expect(p.said()).toBe("Lange Rast gemacht.");
    await p.press("Rückgängig: Lange Rast");
    expect(p.said()).toBe("Lange Rast rückgängig gemacht.");
  });

  it("a rest that rolls is worked out once: what was applied is what Undo knows", async () => {
    let rolls = 0;
    const Rolled: Screen = ({ set }) => {
      const takeRest = useTakeRest(set);
      return (
        <>
          <button onClick={() => takeRest("long", (c) => ({ ...c, play: { ...c.play, featureUses: { wand: ++rolls } } }))}>
            Long rest
          </button>
          <RestNotice />
        </>
      );
    };
    const start = warlock({ featureUses: { wand: 9 } });
    const p = await show(start, Rolled);
    await p.press("Long rest");
    expect(rolls).toBe(1);
    expect(p.ch().play.featureUses).toEqual({ wand: 1 });
    await p.press(undoLong);
    expect(p.ch()).toEqual(start);
  });
});
