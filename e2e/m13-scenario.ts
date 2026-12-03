// The M13 review scenario: the interface in English (D34). A browser in English signs in to an
// English page; Settings switches the account to Italian and back, which lasts across a reload; an
// amount typed the English way is read and shown the English way; "Device" puts the account back
// on the browser's language, and an Italian browser still sees Italian.
//   BASE_URL=... [SHOTS=dir] node e2e/m13-scenario.ts
import assert from "node:assert/strict";
import { type Browser, chromium, type Page } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const SHOTS = process.env.SHOTS ?? "";
const PASSWORD = "password-di-prova";

async function open(browser: Browser, locale: string) {
  const context = await browser.newContext({ locale, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on("console", (m) => {
    const shot = SHOTS !== "" && m.text().startsWith("Refused to apply a stylesheet");
    if (m.type() === "error" && !shot) errors.push(m.text());
  });
  await page.goto(BASE);
  return { context, page, errors };
}

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true }).first().waitFor();

const lang = (page: Page) => page.evaluate(() => document.documentElement.lang);

async function chooseLanguage(page: Page, label: string, option: string) {
  await page
    .getByRole("link", { name: /^(Settings|Impostazioni)$/ })
    .first()
    .click();
  await page.getByRole("group", { name: label }).getByRole("button", { name: option }).click();
}

const browser = await chromium.launch();
try {
  // An English browser: the sign-in page is in English before any account is known.
  const en = await open(browser, "en-GB");
  await en.page.getByLabel("Username").fill("anna");
  await en.page.getByLabel("Password").fill(PASSWORD);
  await en.page.getByRole("button", { name: "Sign in" }).click();
  await heading(en.page, "Total");
  // Before signing in /auth/me answers 401, as it should.
  en.errors.length = 0;
  assert.equal(await lang(en.page), "en");
  // Amounts the English way, and none the Italian way.
  await en.page
    .getByText(/^€[\d,]+\.\d{2}$/)
    .first()
    .waitFor();
  assert.equal(await en.page.getByText(/^[\d.]+,\d{2}\s€$/).count(), 0, "no Italian amounts");
  if (SHOTS) await en.page.screenshot({ path: `${SHOTS}/m13-total-en.png` });

  // The account chooses Italian: at once, and after a reload.
  await chooseLanguage(en.page, "Language", "Italiano");
  await heading(en.page, "Impostazioni");
  assert.equal(await lang(en.page), "it");
  await en.page.reload();
  await heading(en.page, "Impostazioni");

  // And English, chosen this time rather than the device's.
  await chooseLanguage(en.page, "Lingua", "English");
  await heading(en.page, "Settings");
  const pressed = en.page.getByRole("group", { name: "Language" }).getByRole("button", {
    name: "English",
  });
  assert.equal(await pressed.getAttribute("aria-pressed"), "true");

  // An amount typed the English way.
  await en.page.getByRole("link", { name: "Cash" }).first().click();
  await heading(en.page, "Cash");
  await en.page
    .getByRole("link", { name: /^(Account|Add an account)$/ })
    .first()
    .click();
  await heading(en.page, "New account");
  await en.page.getByLabel("Account name").fill("English account");
  await en.page.getByLabel("Opening balance").fill("1,234.50");
  await en.page.getByLabel("Date").fill("2026-01-05");
  await en.page.getByRole("button", { name: "Save" }).click();
  await heading(en.page, "English account");
  await en.page.getByText("€1,234.50").first().waitFor();
  if (SHOTS) await en.page.screenshot({ path: `${SHOTS}/m13-account-en.png` });

  // Back to the device's language: the English browser stays English.
  await chooseLanguage(en.page, "Language", "Device");
  await heading(en.page, "Settings");
  assert.deepEqual(en.errors, []);
  await en.context.close();

  // An Italian browser on the same account: Italian, as before M13.
  const it = await open(browser, "it-IT");
  await it.page.getByLabel("Nome utente").fill("anna");
  await it.page.getByLabel("Password").fill(PASSWORD);
  await it.page.getByRole("button", { name: "Accedi" }).click();
  await heading(it.page, "Totale");
  it.errors.length = 0;
  assert.equal(await lang(it.page), "it");
  await it.page
    .getByText(/^[\d.]+,\d{2}\s€$/)
    .first()
    .waitFor();
  assert.deepEqual(it.errors, []);
  await it.context.close();
  console.log("m13: English interface ok");
} finally {
  await browser.close();
}
