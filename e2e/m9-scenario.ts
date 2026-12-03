// The M9 review scenario: portfolios reordered in Portafogli, by dragging a row's handle and with
// the keyboard, at desktop size in Chromium and at iPhone size in WebKit. Runs on the portfolios
// of the review scenario and leaves them in the order it found.
//   BASE_URL=... node e2e/m9-scenario.ts
import assert from "node:assert/strict";
import { type Browser, chromium, type Page, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const PASSWORD = "password-di-prova";

const rowNames = (page: Page) => page.locator(".portfolio-row .asset-name").allTextContents();
const tabNames = async (page: Page) =>
  (await page.locator("nav.tabs a").allTextContents()).slice(1); // without "Totale"
const saved = (page: Page) =>
  page.waitForResponse(
    (r) => r.url().endsWith("/api/portfolios/order") && r.request().method() === "PUT",
  );

async function run(browser: Browser, viewport: { width: number; height: number }, label: string) {
  const context = await browser.newContext({ locale: "it-IT", viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();

  await page.goto(`${BASE}/portafogli`);
  await page.locator(".portfolio-row").first().waitFor();
  const before = await rowNames(page);
  assert.ok(before.length >= 2, "at least two portfolios");
  const [first, second] = before as [string, string];

  // Drag the second row's handle above the first one.
  const handles = page.locator(".drag-handle");
  const from = await handles.nth(1).boundingBox();
  const target = await handles.nth(0).boundingBox();
  assert.ok(from && target);
  const done = saved(page);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(
      from.x + from.width / 2,
      from.y + from.height / 2 - (i * (from.y - target.y + 10)) / 8,
    );
  }
  await page.mouse.up();
  assert.equal((await done).status(), 200);
  const swapped = [second, first, ...before.slice(2)];
  assert.deepEqual(await rowNames(page), swapped, `${label}: order after the drag`);

  // The order is the server's: it survives a reload and is the one of the tabs of the overview.
  await page.reload();
  await page.locator(".portfolio-row").first().waitFor();
  assert.deepEqual(await rowNames(page), swapped, `${label}: order after reload`);
  await page.goto(BASE);
  await page.locator("nav.tabs a").nth(swapped.length).waitFor();
  assert.deepEqual(await tabNames(page), swapped, `${label}: order of the tabs`);

  // Keyboard: the first row's handle, arrow down, puts the order back.
  await page.goto(`${BASE}/portafogli`);
  await page.locator(".portfolio-row").first().waitFor();
  const back = saved(page);
  await page.getByRole("button", { name: `Sposta «${second}»` }).focus();
  await page.keyboard.press("ArrowDown");
  assert.equal((await back).status(), 200);
  assert.deepEqual(await rowNames(page), before, `${label}: order after the arrow`);
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
    `Sposta «${second}»: trascina, oppure usa le frecce su e giù`,
    `${label}: focus stays on the moved handle`,
  );
  await context.close();
  console.log(`${label}: reorder ok`);
}

for (const [engine, viewport, label] of [
  [chromium, { width: 1280, height: 900 }, "desktop"],
  [webkit, { width: 390, height: 844 }, "iPhone (WebKit)"],
] as const) {
  const browser = await engine.launch();
  try {
    await run(browser, viewport, label);
  } finally {
    await browser.close();
  }
}
console.log("m9 scenario: ok");
