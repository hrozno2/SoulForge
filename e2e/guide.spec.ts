import { expect, test } from "@playwright/test";
import { stored } from "./helpers";

// Chris, 2026-11-28 (replacing the quiz of 2026-11-23): on first launch the tutorial asks whether the player is new to
// D&D and offers to guide them through a first character, as D&D Beyond does it: they pick a class, a species and a
// background from a short list that says what each one is. No questions, no recommendations.
test.use({
  viewport: { width: 1600, height: 900 },
  storageState: stored({ reduceMotion: true }, { tutorial: true }),
});

test("the tutorial guides a new player through a first character", async ({ page }) => {
  await page.goto("/");
  // First launch: the tutorial opens by itself and offers the guide.
  const offer = page.getByRole("button", { name: "Guide me through my first character" });
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.click();
  const coach = page.getByRole("region", { name: "Guide: your first character" });
  await expect(coach).toBeVisible();
  await expect(coach).toContainText("Step 1 of 6");
  await expect(coach).toContainText("Pick a class");

  // The twelve classes of the free 2024 rules, each with a line that says what it is. Clicking one picks it.
  const classes = coach.getByRole("list", { name: "Classes" }).getByRole("button");
  await expect(classes).toHaveCount(12);
  await expect(classes.filter({ hasText: "Fighter" })).toContainText("Good with every weapon and armor");
  await classes.filter({ hasText: "Fighter" }).click();
  await expect(page.locator("[data-tile=class] h3")).toHaveText("Fighter");

  await expect(coach).toContainText("Pick a species");
  await coach
    .getByRole("list", { name: "Species" })
    .getByRole("button", { name: /^Human/ })
    .click();
  await expect(coach).toContainText("Pick a background");
  await coach
    .getByRole("list", { name: "Backgrounds" })
    .getByRole("button", { name: /^Soldier/ })
    .click();

  // What is picked is shown, each with a way back.
  await expect(coach).toContainText("Set your ability scores");
  const picked = coach.getByLabel("Picked so far");
  await expect(picked.getByRole("button")).toHaveText(["Fighter ×", "Human ×", "Soldier ×"]);
  await picked.getByRole("button", { name: "Soldier ×" }).click();
  await expect(coach).toContainText("Pick a background");
  await coach
    .getByRole("list", { name: "Backgrounds" })
    .getByRole("button", { name: /^Soldier/ })
    .click();

  // Scores: one click places the usual spread, a Fighter's best score on Strength.
  await expect(coach).toContainText("A Fighter wants strength highest");
  await coach.getByRole("button", { name: "Use the usual spread for a Fighter" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const ch = (
          JSON.parse(localStorage.getItem("charforge.current.v2")!) as {
            ch: { abilityMethod: string; abilityBase: Record<string, number> };
          }
        ).ch;
        return `${ch.abilityMethod} ${ch.abilityBase.strength} ${ch.abilityBase.intelligence}`;
      }),
    )
    .toBe("standard 15 8");
  // Then the cards' own choices, counted for the player.
  await expect(coach).toContainText(/Your cards still ask \d+ things?/);

  // Closing the guide keeps the character.
  await coach.getByRole("button", { name: "Close the guide" }).click();
  await expect(coach).toHaveCount(0);
  await expect(page.locator("[data-tile=class] h3")).toHaveText("Fighter");
});

// Play-test, 2026-12-04: a guided Cleric had every card done but its spells, the guide said "your cards still ask 3
// things, click a card with a number on it", and no card had a number: the spells space showed its count only once a
// spell was picked. What the guide counts is on a card.
test("what the guide says is left to choose is a number on a card, spells too", async ({ page }) => {
  await page.goto("/");
  const offer = page.getByRole("button", { name: "Guide me through my first character" });
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.click();
  const coach = page.getByRole("region", { name: "Guide: your first character" });
  await coach
    .getByRole("list", { name: "Classes" })
    .getByRole("button", { name: /^Cleric/ })
    .click();
  await coach
    .getByRole("list", { name: "Species" })
    .getByRole("button", { name: /^Human/ })
    .click();
  await coach
    .getByRole("list", { name: "Backgrounds" })
    .getByRole("button", { name: /^Soldier/ })
    .click();
  await coach.getByRole("button", { name: "Use the usual spread for a Cleric" }).click();
  await expect(coach).toContainText(/Your cards still ask \d+ things?/);
  await expect(page.locator("[data-tile=magic] .board-todo-pill")).toContainText(/\d+ to choose/);
});

test("the guide starts from the menu too; all options and back to fewer; the board's lists follow it", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stored({ reduceMotion: true }), viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await page.getByRole("button", { name: /^menu/i }).click();
  await page.getByRole("button", { name: "Guide me through a first character" }).click();
  const coach = page.getByRole("region", { name: "Guide: your first character" });
  await expect(coach).toContainText("Pick a class");
  await expect(coach).toContainText("The free rules: a part of the latest Player's Handbook.");
  // Every official option, and back to fewer.
  await coach.getByRole("button", { name: "Show all options" }).click();
  await expect(coach).toContainText("Every official book that is loaded.");
  await coach.getByRole("button", { name: "Show fewer options" }).click();
  await expect(coach).toContainText("The free rules: a part of the latest Player's Handbook.");
  await expect(coach.getByRole("list", { name: "Classes" }).getByRole("button")).toHaveCount(12);
  // While the guide runs the board's own list holds the same options, and says what waits behind it.
  await page.locator(".board-acc-head", { hasText: "Class" }).click();
  const count = page.locator(".board-acc.open .count");
  await expect(count).toContainText(/\d+ more once the guide is closed/);
  await expect(page.locator(".guide-mark")).toHaveCount(0);
  await coach.getByRole("button", { name: "Close the guide" }).click();
  await expect(count).not.toContainText("once the guide is closed");
  await context.close();
});
