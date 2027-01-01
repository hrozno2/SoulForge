import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { newCharacter, type Character } from "../src/aurora/character";
import { resolve } from "../src/aurora/engine";
import { ARegistry } from "../src/aurora/registry";
import { reloadWithCurrent, tab, stored } from "./helpers";

// Chris, 2026-11-23: a character the rules check flags is made rules legal in one screen. The player decides what is
// theirs to decide, sees what changed, and the changes go into the character's journal.
test.use({
  viewport: { width: 1600, height: 900 },
  storageState: stored({ reduceMotion: true }),
});

type El = { id: string; name: string; type: string; source: string; compendiumHidden?: boolean };
const bundle = (v: string) => (JSON.parse(readFileSync(`public/srd/srd-${v}.json`, "utf8")) as { elements: El[] }).elements;
const pick = (els: El[], type: string, name: string) => els.find((e) => e.type === type && e.name === name && !e.compendiumHidden)!.id;

test("Make it legal: the player's call, what changed, and the journal", async ({ page }) => {
  // A 2024 species with a 2014 background: neither raises a score. One of Chris's own flagged characters is like this.
  const ch = {
    ...newCharacter(),
    name: "Mixed Origins",
    abilityMethod: "manual" as const,
    race: pick(bundle("5.2"), "Race", "Elf"),
    background: pick(bundle("5.1"), "Background", "Acolyte"),
    classes: [{ classId: pick(bundle("5.2"), "Class", "Fighter"), level: 1 }],
  };
  await page.goto("/");
  await reloadWithCurrent(page, JSON.stringify({ id: "legal-test", ch }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await tab(page, "Build");

  const check = page.locator(".rules-check").first();
  await expect(check).toContainText(/1 to fix/);
  // A character from an older build: the notice says how much no longer lines up and opens the one panel that lists it.
  const notice = page.getByRole("status", { name: "Changes since this character was saved" });
  await expect(notice).toContainText(/no longer lines? up/);
  await notice.getByRole("button", { name: "Show in the rules check" }).click();
  const toFix = check.getByRole("region", { name: "To fix" });
  await expect(toFix).toContainText("Origin editions mixed");
  await expect(toFix.getByRole("button", { name: "Keep as a table ruling" })).toBeVisible();
  await check.getByRole("button", { name: "Got it" }).click();
  await expect(notice).toHaveCount(0);
  await check.getByRole("button", { name: /Make it legal/ }).click();
  const dialog = page.getByRole("dialog", { name: "Make it legal" });
  await expect(dialog).toBeVisible();
  const call = dialog.locator(".legal-call", { hasText: "Origin editions mixed" });
  await expect(call.getByRole("button")).toHaveText(["Use the 2024 rules for Acolyte", "Keep it, as a table ruling"]);
  // Nothing is chosen for the player, and Apply waits for a decision.
  await expect(call.locator(".pill.active")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Apply" })).toBeDisabled();

  await call.getByRole("button", { name: "Keep it, as a table ruling" }).click();
  await dialog.getByRole("button", { name: "Apply" }).click();
  await expect(dialog).toContainText("Kept as a table ruling: Origin editions mixed");
  await dialog.locator(".levelup-foot").getByRole("button", { name: "Close" }).click();

  // The finding is a table ruling now: said so, not counted, and it can be taken back.
  await expect(check).toContainText(/table ruling/);
  await expect(check.locator(".rules-check-head")).toContainText("Follows the rules, with 1 table ruling");
  const accepted = check.getByRole("region", { name: "Accepted" });
  await expect(accepted).toContainText("Origin editions mixed");
  await expect(check.getByRole("region", { name: "To fix" })).toHaveCount(0);
  // Taken back, it is to fix again; kept from the panel itself, it is accepted again.
  await accepted.getByRole("button", { name: "Take back" }).click();
  await check.getByRole("region", { name: "To fix" }).getByRole("button", { name: "Keep as a table ruling" }).click();
  await expect(check.getByRole("region", { name: "Accepted" })).toContainText("Origin editions mixed");
  // And the change is in the character's journal, saved with the character.
  const saved = await page.evaluate(
    () =>
      (
        JSON.parse(localStorage.getItem("charforge.current.v2")!) as {
          ch: { journal?: { title: string; text: string }[]; acceptedFindings?: string[] };
        }
      ).ch,
  );
  expect(saved.journal?.map((j) => j.title)).toEqual(["Rules changes"]);
  expect(saved.journal?.[0].text).toContain("Kept as a table ruling: Origin editions mixed");
  expect(saved.acceptedFindings?.length).toBe(1);
});

// Chris, 2026-11-28: the move to the current rules content asks and never decides. One language too many: which goes.
// A pick with no version in the content: its place is open, with the choice's own options to pick from.
test("a moved character's open calls: which language goes, and what takes an empty place", async ({ page }) => {
  const els = bundle("5.2");
  const lang = (name: string) => pick(els, "Language", name);
  const fighter = pick(els, "Class", "Fighter");
  const ch = {
    ...newCharacter(),
    name: "Moved Over",
    abilityMethod: "manual" as const,
    race: pick(els, "Race", "Orc"),
    background: pick(els, "Background", "Soldier"),
    classes: [{ classId: fighter, level: 1 }],
    extras: [lang("Giant"), lang("Goblin")],
    moveDecisions: [
      { kind: "drop" as const, key: "language 1", older: "", newer: "", what: "language", options: [lang("Giant"), lang("Goblin")] },
    ],
  };
  await page.goto("/");
  await reloadWithCurrent(page, JSON.stringify({ id: "moved-test", ch }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await tab(page, "Build");
  const drop = page.getByRole("status", { name: "One too many" });
  await expect(drop).toContainText("one language more than the rules give: Giant, Goblin");
  await drop.getByRole("button", { name: "Drop Goblin" }).click();
  await expect(drop).toHaveCount(0);
  const saved = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("charforge.current.v2")!).ch as {
          extras: string[];
          moveDecisions?: unknown[];
          selections: Record<string, string[]>;
        },
    );
  await expect.poll(async () => (await saved()).extras).toEqual([lang("Giant")]);
  expect((await saved()).moveDecisions).toBeUndefined();

  // An open place: the Fighter's fighting style, as a pick with no version would leave it.
  const reg = new ARegistry();
  reg.addElements(els as never);
  reg.build();
  const slot = resolve({ ...ch, moveDecisions: undefined }, reg).slots.find(
    (x) => /fighting style/i.test(x.rule.name) && !x.rule.optional,
  )!;
  const open = {
    ...ch,
    extras: [],
    moveDecisions: [{ kind: "open" as const, key: slot.key, older: "", newer: "", what: "Brawler's Stance" }],
  };
  await reloadWithCurrent(page, JSON.stringify({ id: "moved-test", ch: open }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await tab(page, "Build");
  const place = page.getByRole("status", { name: "A place left open" });
  await expect(place).toContainText("Brawler's Stance has no version in the current rules content");
  await expect(place.getByRole("button", { name: "Take it" })).toBeDisabled();
  const list = place.getByLabel("In place of Brawler's Stance");
  expect(await list.locator("option").count()).toBeGreaterThan(3);
  await list.selectOption({ label: "Defense" });
  await place.getByRole("button", { name: "Take it" }).click();
  await expect(place).toHaveCount(0);
  await expect.poll(async () => (await saved()).selections[slot.key]?.length).toBe(1);
  expect((await saved()).moveDecisions).toBeUndefined();
});

// Full check, 2026-12-25: a Fighter 2 / Wizard 2 who took a third Fighter level had the new d10 on the Wizard's d6, and
// the rules check called an honest roll wrong.
test("a multiclass character's hit point rolls stay with the class that made them", async ({ page }) => {
  const [fighter, wizard] = ["Fighter", "Wizard"].map((n) => pick(bundle("5.2"), "Class", n));
  const ch = {
    ...newCharacter(),
    name: "Two Dice",
    abilityMethod: "manual" as const,
    classes: [
      { classId: fighter, level: 2 },
      { classId: wizard, level: 2 },
    ],
    hpMode: "roll" as const,
    hpRolls: { "2": 9, "3": 5, "4": 3 },
  };
  await page.goto("/");
  await reloadWithCurrent(page, JSON.stringify({ id: "rolls-test", ch }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await tab(page, "Play");
  await page.locator(".hero-icons").getByRole("button", { name: "Level up" }).click();
  const dialog = page.getByRole("dialog", { name: "Level up" });
  await dialog.getByRole("button", { name: "Level up", exact: true }).first().click();
  await expect(dialog.locator(".lu-tile.hp")).toContainText("average of the d10");
  await dialog.getByRole("button", { name: "Roll the d10 instead" }).click();
  await expect(dialog.locator(".lu-tile.hp")).toContainText(/rolled \d+ on the d10/);
  const rolls = await page.evaluate(
    () => (JSON.parse(localStorage.getItem("charforge.current.v2")!) as { ch: { hpRolls: Record<string, number> } }).ch.hpRolls,
  );
  const { "3": rolled, ...rest } = rolls;
  expect(rest).toEqual({ "2": 9, "4": 5, "5": 3 });
  expect(rolled).toBeGreaterThanOrEqual(1);
  expect(rolled).toBeLessThanOrEqual(10);
});

test("Agonizing Blast is on Eldritch Blast's damage in Play, and on no other cantrip", async ({ page }) => {
  const reg = new ARegistry();
  reg.addElements(bundle("5.1") as never);
  reg.build();
  let ch: Character = {
    ...newCharacter(),
    name: "Agony",
    abilityMethod: "manual",
    abilityBase: { strength: 8, dexterity: 14, constitution: 14, intelligence: 10, wisdom: 10, charisma: 16 },
    classes: [{ classId: pick(bundle("5.1"), "Class", "Warlock"), level: 2 }],
  };
  for (const name of ["Eldritch Blast", "Chill Touch", "Agonizing Blast"]) {
    const slot = resolve(ch, reg).slots.find((s) => s.chosen.length < s.rule.number && s.options.some((o) => o.name === name))!;
    const id = slot.options.find((o) => o.name === name)!.id;
    ch = { ...ch, selections: { ...ch.selections, [slot.key]: [...slot.chosen, id] } };
  }
  await page.goto("/");
  await reloadWithCurrent(page, JSON.stringify({ id: "agony-test", ch }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await tab(page, "Play");
  await expect(page.getByText(/1d10\s*\+\s*3/).first()).toBeVisible();
  await expect(page.getByText(/1d8\s*\+\s*3/)).toHaveCount(0);
});

test("a rest taken by mistake is undone from its message, in Play and on Export", async ({ page }) => {
  const fresh = newCharacter();
  const ch: Character = {
    ...fresh,
    name: "Too Early",
    abilityMethod: "manual",
    abilityBase: { strength: 8, dexterity: 14, constitution: 14, intelligence: 10, wisdom: 10, charisma: 16 },
    hpMode: "average",
    classes: [{ classId: pick(bundle("5.1"), "Class", "Warlock"), level: 2 }],
    play: { ...fresh.play, hp: 3, pactUsed: 1, exhaustion: 1 },
  };
  const play = () =>
    page.evaluate(() => {
      const { hp, pactUsed, exhaustion } = (JSON.parse(localStorage.getItem("charforge.current.v2")!) as { ch: Character }).ch.play;
      return { hp, pactUsed, exhaustion };
    });
  const tired = { hp: 3, pactUsed: 1, exhaustion: 1 };
  const rested = { hp: 17, pactUsed: 0, exhaustion: 0 };
  // Undo is called "Undo: Long rest", so the rest's own button is asked for by its whole name.
  const rest = page.getByRole("button", { name: "Long rest", exact: true });
  const undo = page.getByRole("button", { name: "Undo: Long rest", exact: true });
  await page.goto("/");
  await reloadWithCurrent(page, JSON.stringify({ id: "rest-test", ch }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });

  await tab(page, "Play");
  await rest.click();
  await expect(page.locator(".rest-notice")).toContainText("Long rest taken.");
  await expect.poll(play).toEqual(rested);
  await undo.click();
  await expect(page.locator(".rest-notice")).toContainText("Long rest undone.");
  await expect(undo).toHaveCount(0);
  await expect.poll(play).toEqual(tired);

  // What was put back is what is kept.
  await page.reload();
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await expect.poll(play).toEqual(tired);

  // The same on Export, and the offer made there is still there in Play.
  await tab(page, "Export");
  await rest.click();
  await expect(page.getByLabel("Current hit points")).toHaveValue("17");
  await undo.click();
  await expect(page.getByLabel("Current hit points")).toHaveValue("3");
  await rest.click();
  await tab(page, "Play");
  await expect(undo).toBeVisible();

  // Damage after the rest: taking the rest back would lose it, so that is no longer offered.
  await page.locator(".vitals input[type=number]").first().fill("2");
  await page.locator(".vitals").getByRole("button", { name: "Damage", exact: true }).click();
  await expect(undo).toHaveCount(0);
  await expect.poll(play).toEqual({ ...rested, hp: 15 });
});
