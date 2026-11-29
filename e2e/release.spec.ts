import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { newCharacter } from "../src/aurora/character";
import { resolve } from "../src/aurora/engine";
import { loadRegistry } from "../src/aurora/fixture";
import { keptContentOf } from "../src/aurora/keptContent";
import { buildSheet } from "../src/aurora/sheet";
import { reloadWithCurrent, stored, tab, watchProblems } from "./helpers";

// Stage D7 (Chris 2026-11-23): the release app reads no Aurora content and offers no way to add it. Aurora's files
// already on the computer are left alone, and a character built on them is offered the move to 5e.tools.
test.use({ viewport: { width: 1600, height: 900 }, storageState: stored({ reduceMotion: true }) });

const ROOT = "https://fixtures.soulforge.test/demo.index";
const FILE = "https://fixtures.soulforge.test/content/classes.xml";

/** An Aurora index link as an earlier version stored it: the source (no format, as Aurora's always were) and a file. */
async function seedAuroraLink(page: Page) {
  const xml = readFileSync("fixtures/content/classes.xml", "utf8");
  await page.evaluate(
    async ({ root, file, text }) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const req = indexedDB.open("charforge");
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      const tx = db.transaction(["sources", "files"], "readwrite");
      tx.objectStore("files").put({ url: file, text, root });
      tx.objectStore("sources").put({
        url: root,
        name: "demo.index",
        kind: "link",
        disabled: [],
        versions: {},
        lastChecked: Date.now(),
        fileCount: 1,
        tree: { url: root, name: "Hollow Realms Starter Set", description: "", version: "1.0.0", files: [file], children: [] },
      });
      await new Promise<void>((ok, no) => {
        tx.oncomplete = () => ok();
        tx.onerror = () => no(tx.error);
      });
      db.close();
    },
    { root: ROOT, file: FILE, text: xml },
  );
}

test("the Content tab offers no Aurora import", async ({ page }) => {
  const seen = watchProblems(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await tab(page, "Content");
  await expect(page.getByRole("heading", { name: "Rules content" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /5etools data/ })).toBeVisible();
  await expect(page.getByPlaceholder("https://.../something.index")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /add link/i })).toHaveCount(0);
  await expect(page.getByLabel("Choose element files or a ZIP")).toHaveCount(0);
  await expect(page.getByLabel("Element XML")).toHaveCount(0);
  await expect(page.getByText("Aurora content on this computer")).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test("Aurora files from an earlier version are kept but not read, and their characters are offered the move", async ({ page }) => {
  const seen = watchProblems(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await seedAuroraLink(page);
  // A character built on Aurora's Fighter, as an earlier version saved it.
  const ch = {
    ...newCharacter(),
    name: "Old Guard",
    classes: [{ classId: "ID_WOTC_PHB_CLASS_FIGHTER", level: 3 }],
    race: "ID_WOTC_PHB_RACE_HUMAN",
  };
  await reloadWithCurrent(page, JSON.stringify({ id: "aurora-test", ch }));
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });

  // The link's files are on the computer, said so on the Content tab, and none of their content is in the lists.
  await tab(page, "Content");
  const kept = page.getByRole("region", { name: "Aurora content, not read" });
  await expect(kept).toContainText("no longer reads Aurora's content");
  await expect(kept).toContainText("demo.index");
  await expect(kept.getByRole("button", { name: "Remove" })).toBeVisible();
  await page.getByPlaceholder("Search by name").fill("Warden");
  await expect(page.getByPlaceholder("Search by name")).toHaveValue("Warden");
  await expect(page.locator(".card", { hasText: "Browse content" }).getByText("Hollow Realms")).toHaveCount(0);

  // The character says what happened and offers the move; nothing is deleted.
  await tab(page, "Build");
  const notice = page.getByRole("status", { name: "Built on Aurora content" });
  await expect(notice).toContainText("Old Guard was built on Aurora content");
  await expect(notice).toContainText("Nothing is lost");
  await notice.getByRole("button", { name: "Move to 5e.tools" }).click();
  await expect(page.getByRole("dialog", { name: "Move to 5e.tools" })).toBeVisible();
  const sources = await page.evaluate(
    () =>
      new Promise<number>((ok) => {
        const req = indexedDB.open("charforge");
        req.onsuccess = () => {
          const all = req.result.transaction("sources").objectStore("sources").getAll();
          all.onsuccess = () => ok(all.result.length);
        };
      }),
  );
  expect(sources).toBe(1);
  expect(seen.csp).toEqual([]);
});

// Chris 2026-11-28: a library of characters built on Aurora's content looked dark after the release stopped reading
// it. Each card says the character needs updating and keeps the numbers it was last saved with; Home updates them all
// at once; an opened one has a sheet to read. One that nothing on the computer can read is rebuilt from its names.
test("characters built on Aurora content are marked, keep their numbers, and can be updated all at once", async ({ page }) => {
  const seen = watchProblems(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await seedAuroraLink(page);
  const ch = {
    ...newCharacter(),
    name: "Old Guard",
    classes: [{ classId: "ID_WOTC_PHB_CLASS_FIGHTER", level: 3 }],
    race: "ID_RACE_HUMAN",
  };
  const card = {
    classes: "Fighter 3",
    firstClass: "Fighter",
    species: "Human",
    background: "",
    level: 3,
    hp: 28,
    ac: 16,
    speed: 30,
    abilities: ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"].map((id) => ({ id, score: 12, mod: 1 })),
  };
  await page.evaluate(
    async (rec) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const req = indexedDB.open("charforge");
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      const tx = db.transaction("characters", "readwrite");
      tx.objectStore("characters").put(rec);
      await new Promise<void>((ok, no) => {
        tx.oncomplete = () => ok();
        tx.onerror = () => no(tx.error);
      });
      db.close();
    },
    { id: "old-guard", name: "Old Guard", summary: "Human Fighter 3", updated: Date.now(), data: ch, card },
  );
  await page.reload();
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });

  const banner = page.getByRole("status", { name: "Characters that need updating" });
  await expect(banner).toContainText("1 character needs updating");
  const home = page.locator(".char-card", { hasText: "Old Guard" });
  await expect(home).toContainText("Needs updating");
  await expect(home).toContainText("Level 3 · Human · Fighter 3");
  await expect(home.locator(".cc-hp")).toContainText("28");
  await expect(home.locator(".cc-ac")).toContainText("16");

  // Opened, it has a sheet to read (here the fixture's files do not hold its class, which the view says).
  await home.getByRole("button", { name: "Open Old Guard" }).click();
  const notice = page.getByRole("status", { name: "Built on Aurora content" });
  await notice.getByRole("button", { name: "See its sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Sheet, read only" });
  await expect(sheet).toContainText("Old Guard");
  await expect(sheet).toContainText("does not hold its");
  await sheet.getByRole("button", { name: "Close" }).click();

  // Update all: the files on the computer do not hold its class and nothing was kept with it, but the names that
  // ship with the app know what "ID_WOTC_PHB_CLASS_FIGHTER" is. It is rebuilt from its names on the loaded content:
  // a Human Fighter 3 again, under its own name, the version from before in Recently deleted.
  await tab(page, "Home");
  await banner.getByRole("button", { name: "Update all", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Update all", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Updated 1 character to 5e.tools: Old Guard", { timeout: 60_000 });
  const updated = page.locator(".char-card", { hasText: "Old Guard" });
  await expect(updated).toHaveCount(1);
  await expect(updated).toContainText("Level 3 · Human · Fighter 3");
  await expect(updated).not.toContainText("Needs updating");
  await expect(page.getByRole("button", { name: /Recently deleted \(1\)/ })).toBeVisible();
  expect(seen.errors).toEqual([]);
});

// Chris 2026-11-29: no character is ever unrecoverable. The content a character stands on is kept beside it at every
// save. Here a character built on content this app does not have at all (the fixture's Warden: no file of it on the
// computer, no version of it in the free rules) is still shown with its numbers, has its sheet, says plainly that it
// cannot be updated, and opens as it was built once its kept content is put back.
test("a character whose content is gone is read from what was kept with it, and its content can be put back", async ({ page }) => {
  const seen = watchProblems(page);
  const fixture = loadRegistry("fixtures/content");
  const ch = {
    ...newCharacter(),
    name: "Hollow Warden",
    classes: [{ classId: "ID_SF_CLASS_WARDEN", level: 3 }],
    race: "ID_SF_RACE_HOLLOWFOLK",
    background: "ID_SF_BACKGROUND_WAYFARER",
  };
  const built = resolve(ch, fixture);
  const sheet = buildSheet(built);
  const kept = keptContentOf(built, "test");
  await page.goto("/");
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(
    async ({ rec, kept }) => {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const req = indexedDB.open("charforge");
        req.onsuccess = () => ok(req.result);
        req.onerror = () => no(req.error);
      });
      const tx = db.transaction(["characters", "meta"], "readwrite");
      tx.objectStore("characters").put(rec);
      tx.objectStore("meta").put(kept, `kept:${rec.id}`);
      await new Promise<void>((ok, no) => {
        tx.oncomplete = () => ok();
        tx.onerror = () => no(tx.error);
      });
      db.close();
    },
    {
      rec: { id: "warden", name: "Hollow Warden", summary: "Hollowfolk Warden 3", updated: Date.now(), data: ch },
      kept: JSON.parse(JSON.stringify(kept)),
    },
  );
  await page.reload();
  await expect(page.getByRole("button", { name: /random character/i })).toBeEnabled({ timeout: 60_000 });

  // The card has its numbers, worked out on the kept content.
  const home = page.locator(".char-card", { hasText: "Hollow Warden" });
  await expect(home).toContainText("Level 3 · Hollowfolk · Warden 3");
  await expect(home.locator(".cc-hp")).toContainText(String(sheet.hp));
  await expect(home.locator(".cc-ac")).toContainText(String(sheet.ac.value));
  await expect(home).toContainText("Needs updating");

  // Nothing loaded is a version of the Warden: updating says so and leaves the character as it is.
  const banner = page.getByRole("status", { name: "Characters that need updating" });
  await banner.getByRole("button", { name: "Update all", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Update all", exact: true }).click();
  await expect(page.locator(".notice")).toContainText("Could not be updated: Hollow Warden (the loaded content has no version of its");
  await expect(page.locator(".char-card", { hasText: "Hollow Warden" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Recently deleted/ })).toHaveCount(0);

  // Opened: it has its sheet to read, with its features.
  await home.getByRole("button", { name: "Open Hollow Warden" }).click();
  const notice = page.getByRole("status", { name: "Built on content that is not loaded" });
  await expect(notice).toContainText("what it stands on was kept with it");
  await notice.getByRole("button", { name: "See its sheet" }).click();
  const glance = page.getByRole("dialog", { name: "Sheet, read only" });
  await expect(glance).toContainText("Hollowfolk · Warden 3");
  await expect(glance).toContainText(sheet.features[0].name);
  await glance.getByRole("button", { name: "Close" }).click();

  // Its content put back: the character is whole again, on the board, as it was built.
  await notice.getByRole("button", { name: "Put its content back" }).click();
  await expect(notice).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator("[data-tile=class] h3")).toHaveText("Warden");
  await tab(page, "Content");
  await expect(page.getByText("Kept with Hollow Warden").first()).toBeVisible();
  expect(seen.errors).toEqual([]);
});

test("the tutorial has no Aurora step", async ({ browser }) => {
  const context = await browser.newContext({ storageState: stored({ reduceMotion: true }, { tutorial: true }) });
  const page = await context.newPage();
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "Tutorial" });
  await expect(dialog).toContainText("The free rules (SRD 5.1 and 5.2.1) come with it");
  await expect(dialog).toContainText("Step 1 of 6");
  await dialog.getByRole("button", { name: "Start" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("1. Which rules to show");
  await dialog.getByRole("button", { name: "Next" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("2. Import from 5e.tools or Plutonium");
  await expect(dialog).not.toContainText("Aurora");
  await context.close();
});
