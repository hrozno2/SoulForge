// @vitest-environment happy-dom
/**
 * Play at the table (audit 2026-12-24, findings 73 and 76), on the free rules: rituals without a slot, death saves
 * that mark themselves, a Wild Shape use spent on assuming a form, potions counted down.
 */
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { newCharacter, type Character } from "../aurora/character";
import { resolve } from "../aurora/engine";
import type { ARegistry } from "../aurora/registry";
import { loadContentSet } from "../engine/testContent";
import type { RollResult } from "./Dice";
import { UiProvider } from "./Learn";
import { PlayTab } from "./PlayTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function play(reg: ARegistry, start: Character) {
  let now = start;
  function Host() {
    const [ch, set] = useState(start);
    now = ch;
    return (
      <UiProvider reg={reg}>
        <PlayTab r={resolve(ch, reg)} ch={ch} set={set} />
      </UiProvider>
    );
  }
  const el = document.createElement("div");
  document.body.append(el);
  await act(async () => createRoot(el).render(<Host />));
  const button = (text: RegExp, within: ParentNode = el) =>
    [...within.querySelectorAll("button")].find((b) => text.test(b.textContent ?? "") || text.test(b.getAttribute("aria-label") ?? ""));
  const click = async (b: Element | undefined) => {
    expect(b).toBeTruthy();
    await act(async () => (b as HTMLElement).click());
  };
  const type = async (input: HTMLInputElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  return { el, button, click, type, ch: () => now };
}
const one = (reg: ARegistry, name: string, level: number): Character => ({
  ...newCharacter(),
  hpMode: "average",
  classes: [{ classId: reg.ofType("Class").find((c) => c.name === name)!.id, level }],
});

it("a Wizard casts an unprepared ritual from the spellbook, and spends no slot", async () => {
  const reg = loadContentSet("", "srd-5.1");
  let ch = one(reg, "Wizard", 1);
  const book = resolve(ch, reg).slots.find((s) => /^spellbook/i.test(s.rule.name))!;
  const id = (n: string) => book.options.find((o) => o.name === n)!.id;
  ch = {
    ...ch,
    selections: { ...ch.selections, [book.key]: [id("Detect Magic"), id("Magic Missile")] },
    prepared: { Wizard: [id("Magic Missile")] },
  };
  const p = await play(reg, ch);
  await p.click(p.button(/^Spells$/));
  const row = [...p.el.querySelectorAll(".spell-row")].find((x) => /Detect Magic/.test(x.textContent ?? ""))!;
  expect(p.button(/^Cast/, row)).toBeUndefined();
  await p.click(p.button(/^Ritual$/, row));
  expect(p.ch().play.concentration).toBe("Detect Magic");
  expect(p.ch().play.slotsUsed).toEqual({});
});

it("a death save marks itself, and damage at 0 is a failure", async () => {
  const reg = loadContentSet("", "srd-5.1");
  const ch = one(reg, "Wizard", 3);
  const p = await play(reg, { ...ch, play: { ...ch.play, hp: 0 } });
  let die = 12;
  const answer = (e: Event) =>
    (e as CustomEvent<{ done?: (r: RollResult) => void }>).detail.done?.({ rolls: [die], total: die } as RollResult);
  window.addEventListener("cf-roll", answer);
  const roll = () => p.click(p.button(/^Roll$/, p.el.querySelector(".death")!));
  await roll();
  expect(p.ch().play.deathSaves).toEqual({ success: 1, fail: 0 });
  await p.type(p.el.querySelector<HTMLInputElement>(".vitals input[type=number]")!, "2");
  await p.click(p.button(/^Damage$/));
  expect(p.ch().play.deathSaves).toEqual({ success: 1, fail: 1 });
  die = 20;
  await roll();
  expect(p.ch().play).toMatchObject({ hp: 1, deathSaves: { success: 0, fail: 0 } });
  window.removeEventListener("cf-roll", answer);
});

it("assuming a Wild Shape spends a use and shows the druid's limit; a potion is counted down", async () => {
  const reg = loadContentSet("", "srd-5.1");
  const potion = reg.all().find((e) => e.name === "Potion of Healing")!;
  const p = await play(reg, {
    ...one(reg, "Druid", 4),
    inventory: [{ uid: "p", id: potion.id, qty: 2, equipped: false, attuned: false }],
  });
  await p.click(p.button(/^Inventory$/));
  await p.click(p.button(/^Use one Potion of Healing/));
  expect(p.ch().inventory[0].qty).toBe(1);
  await p.click(p.button(/^Extras$/));
  await p.type(p.el.querySelector<HTMLInputElement>("input[aria-label='Find a creature']")!, "giant eagle");
  await p.click(p.button(/^Giant Eagle/));
  expect(p.el.textContent).toContain("a beast of CR 1/2 or lower, no flying speed");
  expect(p.el.querySelector(".forms-panel .warn")?.textContent).toMatch(/challenge rating is 1, it has a flying speed/);
  await p.click(p.button(/^Assume form$/));
  expect(p.ch().play.wildShape?.name).toBe("Giant Eagle");
  expect(Object.values(p.ch().play.featureUses)).toEqual([1]);
});

it("a feature with two limits has a counter for each, and an older save's count is the first", async () => {
  const reg = loadContentSet("", "srd-5.2");
  const start = one(reg, "Druid", 6);
  const land = resolve(start, reg)
    .slots.find((s) => s.rule.type === "Archetype")!
    .options.find((o) => /Land/.test(o.name))!;
  const slot = resolve(start, reg).slots.find((s) => s.rule.type === "Archetype")!;
  const ch = { ...start, selections: { ...start.selections, [slot.key]: [land.id] } };
  const id = reg.all().find((e) => e.name === "Natural Recovery")!.id;
  const p = await play(reg, { ...ch, play: { ...ch.play, featureUses: { [id]: 1 } } });
  await p.click(p.button(/^Features & Traits$/));
  const row = [...p.el.querySelectorAll(".feature-row")].find((x) => /Natural Recovery/.test(x.textContent ?? ""))!;
  expect(row.textContent).toMatch(/Cast without a slot0 of 1 left.*Recover spell slots1 of 1 left/);
  await p.click(p.button(/^Recover spell slots: use 1$/, row));
  expect(p.ch().play.featureUses).toEqual({ [id]: 1, [`${id}#2`]: 1 });
  await p.click(p.button(/^Cast without a slot: use 1$/, row));
  expect(p.ch().play.featureUses).toEqual({ [`${id}#2`]: 1 });
});

it("a 2014 Cleric and Paladin have one Channel Divinity counter, and using an effect spends it", async () => {
  const reg = loadContentSet("", "srd-5.1");
  const ch = one(reg, "Cleric", 6);
  const paladin = reg.ofType("Class").find((c) => c.name === "Paladin")!.id;
  const p = await play(reg, { ...ch, classes: [...ch.classes, { classId: paladin, level: 3 }] });
  await p.click(p.button(/^Features & Traits$/));
  const rows = [...p.el.querySelectorAll(".feature-row")].filter(
    (x) => x.querySelector(".feature-head b")?.textContent === "Channel Divinity",
  );
  expect(rows.flatMap((x) => [...x.querySelectorAll(".pip")])).toHaveLength(2);
  expect(rows.some((x) => /Shares its uses with Cleric/.test(x.textContent ?? ""))).toBe(true);
  const turn = [...p.el.querySelectorAll(".feature-row")].find((x) =>
    /Turn Undead/.test(x.querySelector(".feature-head b")?.textContent ?? ""),
  )!;
  await p.click(p.button(/^Use/, turn));
  expect(Object.values(p.ch().play.featureUses)).toEqual([1]);
});
