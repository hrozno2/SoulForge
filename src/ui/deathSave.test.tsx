// @vitest-environment happy-dom
/**
 * Death saving throws are saving throws (PHB 2014 p.197, PHB 2024): exhaustion counts on them, disadvantage from level
 * 3 in the 2014 rules and 2 off per level in the 2024 ones. The button sent no kind of roll, so neither did (review
 * 2026-12-28). On the free rules, with the real dice panel.
 */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import { loadContentSet } from "../engine/testContent";
import { DicePanel, setRollContext } from "./Dice";
import { UiProvider } from "./Learn";
import { PlayTab } from "./PlayTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const reg = loadContentSet("", "srd");
afterEach(() => {
  vi.restoreAllMocks();
  setRollContext({ conditions: [], exhaustion: 0 });
});

/** One death save from the button, with the d20s that come up in order; the marks after it. */
async function deathSave(rules: "2014" | "2024", exhaustion: number, dice: number[]) {
  const ch: Character = { ...newCharacter(), hpMode: "average", classes: [{ classId: `ID_5ET_CLASS_${rules === "2014" ? "PHB" : "XPHB"}_WIZARD`, level: 3 }] }; // prettier-ignore
  let now = ch;
  function Host() {
    const [c, set] = useState<Character>({ ...ch, play: { ...ch.play, hp: 0, exhaustion } });
    now = c;
    return (
      <UiProvider reg={reg}>
        <PlayTab r={resolve(c, reg)} ch={c} set={set} />
        <DicePanel />
      </UiProvider>
    );
  }
  setRollContext({ conditions: ["Unconscious"], exhaustion, rules });
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(<Host />));
  const left = [...dice];
  vi.spyOn(Math, "random").mockImplementation(() => ((left.shift() ?? 10) - 0.5) / 20);
  const button = [...el.querySelector(".death")!.querySelectorAll("button")].find((b) => /^Roll$/.test(b.textContent ?? ""))!;
  await act(async () => button.click());
  const { deathSaves, hp } = now.play;
  await act(async () => root.unmount());
  el.remove();
  return { ...deathSaves, hp };
}

it("2014: disadvantage from exhaustion level 3, and the lower die is the one that counts", async () => {
  expect(await deathSave("2014", 0, [15, 4])).toMatchObject({ success: 1, fail: 0 });
  expect(await deathSave("2014", 2, [15, 4])).toMatchObject({ success: 1, fail: 0 });
  expect(await deathSave("2014", 3, [15, 4])).toMatchObject({ success: 0, fail: 1 });
  // A 1 on the die that counts is two failures; a 20 beside a 12 is no 20.
  expect(await deathSave("2014", 3, [15, 1])).toMatchObject({ success: 0, fail: 2 });
  expect(await deathSave("2014", 3, [20, 12])).toMatchObject({ success: 1, fail: 0, hp: 0 });
});

it("2024: 2 off for each level, while a 20 and a 1 stay what the die shows", async () => {
  expect(await deathSave("2024", 0, [11])).toMatchObject({ success: 1, fail: 0 });
  expect(await deathSave("2024", 1, [11])).toMatchObject({ success: 0, fail: 1 });
  expect(await deathSave("2024", 1, [12])).toMatchObject({ success: 1, fail: 0 });
  expect(await deathSave("2024", 5, [20])).toMatchObject({ success: 0, fail: 0, hp: 1 });
  expect(await deathSave("2024", 1, [3])).toMatchObject({ success: 0, fail: 1 });
});
