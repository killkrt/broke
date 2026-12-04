// The M14 review scenario: the theme chosen on this device (D35). On a dark system the app opens
// dark; Impostazioni picks Chiaro, which applies at once, is there before the app's own code runs
// (no flash of the other theme), and lasts across a reload and a sign-out. On a light system
// Scuro wins; Sistema follows the system again. The switch in the top bar (M16) flips between
// light and dark from any page, Impostazioni stays in step, and it is not there on iPhone.
//   BASE_URL=... [SHOTS=dir] node e2e/m14-scenario.ts
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const SHOTS = process.env.SHOTS ?? "";
const PASSWORD = "password-di-prova";
const BG = { dark: "rgb(0, 0, 0)", light: "rgb(243, 243, 240)" };

const look = (page: Page) =>
  page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    bg: getComputedStyle(document.body).backgroundColor,
    bar: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
  }));

async function expectTheme(page: Page, theme: "dark" | "light") {
  // A change of the system reaches the page as an event, a moment later.
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme, {
    timeout: 2000,
  });
  const seen = await look(page);
  assert.equal(seen.theme, theme);
  assert.equal(seen.bg, BG[theme]);
  assert.equal(seen.bar, theme === "dark" ? "#000000" : "#f3f3f0");
}

async function pick(page: Page, option: string) {
  await page.getByRole("link", { name: "Impostazioni" }).first().click();
  await page.getByRole("heading", { name: "Aspetto" }).waitFor();
  await page.getByRole("group", { name: "Tema" }).getByRole("button", { name: option }).click();
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    locale: "it-IT",
    colorScheme: "dark",
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    const shot = SHOTS !== "" && m.text().startsWith("Refused to apply a stylesheet");
    if (m.type() === "error" && !shot && !m.text().includes("401")) errors.push(m.text());
  });

  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale", exact: true }).first().waitFor();
  await expectTheme(page, "dark");

  // Chiaro, at once.
  await pick(page, "Chiaro");
  await expectTheme(page, "light");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m14-settings-light.png` });

  // After a reload it is there before the app's own code has even arrived.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  // The app's module holds back DOMContentLoaded, so wait only for the page itself.
  await page.reload({ waitUntil: "commit" });
  await page.waitForSelector("#root", { state: "attached" });
  assert.equal(await page.locator("#root").innerHTML(), "", "the app has not started yet");
  await expectTheme(page, "light");
  release();
  await page.getByRole("heading", { name: "Aspetto" }).waitFor();
  const pressed = page.getByRole("group", { name: "Tema" }).getByRole("button", { name: "Chiaro" });
  assert.equal(await pressed.getAttribute("aria-pressed"), "true");

  // Signing out keeps it: it belongs to the device, not to the account.
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await page.getByRole("button", { name: "Accedi" }).waitFor();
  await expectTheme(page, "light");
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  // Signing in again goes back to the page that was open.
  await page.getByRole("heading", { name: "Aspetto" }).waitFor();
  await page.getByRole("link", { name: "Totale" }).first().click();
  await page.getByRole("heading", { name: "Totale", exact: true }).first().waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m14-total-light.png` });

  // A light system: Scuro wins, Sistema follows the system again, also when it changes.
  await page.emulateMedia({ colorScheme: "light" });
  await pick(page, "Scuro");
  await expectTheme(page, "dark");
  await pick(page, "Sistema");
  await expectTheme(page, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expectTheme(page, "dark");

  // The switch in the top bar: from the dark system to Chiaro and back, on any page.
  await page.getByRole("link", { name: "Movimenti" }).first().click();
  await page.getByRole("button", { name: "Passa al tema chiaro" }).click();
  await expectTheme(page, "light");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m16-switch-light.png` });
  await page.getByRole("button", { name: "Passa al tema scuro" }).click();
  await expectTheme(page, "dark");
  // On Impostazioni the card follows the switch at once.
  await page.getByRole("link", { name: "Impostazioni" }).first().click();
  await page.getByRole("button", { name: "Passa al tema chiaro" }).click();
  await expectTheme(page, "light");
  const light = page.getByRole("group", { name: "Tema" }).getByRole("button", { name: "Chiaro" });
  assert.equal(await light.getAttribute("aria-pressed"), "true");
  // iPhone: no switch, the theme is chosen in Impostazioni.
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.getByRole("button", { name: "Passa al tema scuro" }).isVisible(), false);

  assert.deepEqual(errors, []);
  await context.close();
  console.log("m14: theme choice ok");
} finally {
  await browser.close();
}
