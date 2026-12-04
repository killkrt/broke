// The M11 review scenario: Liquidità on an account with no cash yet, following domain.md Example R
// through the forms (accounts, transfer, corrections in the past), at desktop size in Chromium;
// then the same pages at iPhone size in WebKit. The figures are the golden ones of Example R.
//   BASE_URL=... [SHOTS=dir] node e2e/m11-scenario.ts
import assert from "node:assert/strict";
import { type Browser, chromium, type Page, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const SHOTS = process.env.SHOTS ?? "";
const PASSWORD = "password-di-prova";

async function signIn(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ locale: "it-IT", viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on("console", (m) => {
    const shot = SHOTS !== "" && m.text().startsWith("Refused to apply a stylesheet");
    if (m.type() === "error" && !shot) errors.push(m.text());
  });
  return { context, page, errors };
}

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true }).waitFor();

async function newAccount(page: Page, name: string, balance: string, date: string) {
  await page
    .getByRole("link", { name: /^(Conto|Aggiungi un conto)$/ })
    .first()
    .click();
  await heading(page, "Nuovo conto");
  await page.getByLabel("Nome del conto").fill(name);
  await page.getByLabel("Saldo di apertura").fill(balance);
  await page.getByLabel("Data").fill(date);
  await page.getByRole("button", { name: "Salva" }).click();
  await heading(page, name);
}

/** Opens the account's page from Liquidità. */
async function openAccount(page: Page, name: string) {
  await page.getByRole("link", { name: "Liquidità" }).first().click();
  await heading(page, "Liquidità");
  await page.locator('a.cash-row[href^="/liquidita/conti/"]', { hasText: name }).click();
  await heading(page, name);
}

/** A correction from the account's page; checks the live summary before saving. */
async function correct(
  page: Page,
  date: string,
  balance: string,
  expect: { difference: string; today: string },
) {
  await page.getByRole("link", { name: "Correggi saldo" }).click();
  await heading(page, "Correggi saldo");
  await page.getByLabel("Data").fill(date);
  await page.getByLabel("Nuovo saldo").fill(balance);
  const summary = page.locator(".summary");
  await summary.getByText(expect.difference, { exact: true }).waitFor();
  await summary.getByText(expect.today, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Salva" }).click();
}

/** Whole euros as the headline writes them ("17.570"). */
const euros = (v: string) =>
  new Intl.NumberFormat("it-IT", { useGrouping: "always" }).format(Math.trunc(Number(v)));

/**
 * The net worth card: the Total's value plus the cash, here and, when the Total has positions, in
 * its side column with the way to Liquidità. The value of the Total is the API's.
 */
async function netWorth(page: Page, cash: string) {
  const api = await (await page.request.get(`${BASE}/api/cash`)).json();
  assert.equal(api.cash, cash, "cash total");
  const sum = Math.round(Number(api.portfolios) * 100) + Math.round(Number(cash) * 100);
  assert.equal(Math.round(Number(api.netWorth) * 100), sum, "net worth = portfolios + cash");
  const card = page.getByRole("region", { name: "Patrimonio", exact: true });
  await card.locator(".value-big", { hasText: euros(api.netWorth) }).waitFor();
  if (Number(api.portfolios) === 0) return;
  await page.getByRole("link", { name: "Totale" }).first().click();
  await heading(page, "Totale");
  await card.locator(".value-big", { hasText: euros(api.netWorth) }).waitFor();
  await card.getByRole("link", { name: "Apri Liquidità" }).click();
  await heading(page, "Liquidità");
}

/** Creates a goal from Liquidità with its target and locks; checks the progress before saving. */
async function goalForm(
  page: Page,
  name: string,
  target: string,
  locks: Record<string, string>,
  progress: string | null,
) {
  await page.getByRole("link", { name: "Obiettivo", exact: true }).click();
  await heading(page, "Nuovo obiettivo");
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByLabel("Traguardo").fill(target);
  for (const [account, amount] of Object.entries(locks)) {
    await page.getByLabel(account, { exact: true }).fill(amount);
  }
  if (progress) await page.locator(".summary").getByText(progress).waitFor();
  await page.getByRole("button", { name: "Salva" }).click();
  await heading(page, "Liquidità");
}

async function desktop(browser: Browser) {
  const { context, page, errors } = await signIn(browser, { width: 1280, height: 900 });
  await page.getByRole("link", { name: "Liquidità" }).click();
  await heading(page, "Liquidità");
  await page.getByText("Nessun conto").waitFor();

  // Example R, 1: two accounts and a transfer.
  await newAccount(page, "Conto", "5000", "2026-01-05");
  await page.getByRole("link", { name: "Liquidità" }).click();
  await newAccount(page, "Deposito", "12.000,00", "2026-01-10");
  await openAccount(page, "Conto");
  await page.getByRole("link", { name: "Trasferisci" }).click();
  await heading(page, "Trasferisci");
  await page.getByLabel("A", { exact: true }).selectOption({ label: "Deposito" });
  await page.getByLabel("Importo").fill("1500");
  await page.getByLabel("Data").fill("2026-01-20");
  await page.locator(".summary").getByText("3.500,00 €", { exact: true }).waitFor();
  await page.locator(".summary").getByText("13.500,00 €", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Salva" }).click();
  await heading(page, "Conto");
  await page.getByText("Trasferimento a Deposito").waitFor();

  // 2: a correction stores the difference.
  await correct(page, "2026-02-03", "3820,50", { difference: "+320,50 €", today: "3.820,50 €" });
  await heading(page, "Conto");
  await page
    .locator(".list-row", { hasText: "Correzione" })
    .first()
    .getByText("+320,50 €")
    .waitFor();

  // 7: a correction in the past moves the balance of today.
  await openAccount(page, "Deposito");
  await correct(page, "2026-01-15", "12250", { difference: "+250,00 €", today: "13.750,00 €" });
  await heading(page, "Deposito");
  await page.locator(".value-big", { hasText: "13.750" }).waitFor();

  // A wrong entry is edited, then deleted; the balance comes back.
  await correct(page, "2026-02-01", "14000", { difference: "+250,00 €", today: "14.000,00 €" });
  await heading(page, "Deposito");
  // Two corrections of +250,00 € once the list has the new one: the newest comes first.
  await page.locator(".list-row", { hasText: "+250,00 €" }).nth(1).waitFor();
  const wrong = page.locator(".list-row", { hasText: "+250,00 €" }).first();
  await wrong.getByRole("link", { name: "Modifica" }).click();
  await heading(page, "Modifica correzione");
  assert.equal(await page.getByLabel("Nuovo saldo").inputValue(), "14000");
  await page.getByLabel("Nuovo saldo").fill("14100");
  await page.locator(".summary").getByText("+350,00 €").waitFor();
  await page.getByRole("button", { name: "Salva" }).click();
  await page.locator(".value-big", { hasText: "14.100" }).waitFor();
  await page
    .locator(".list-row", { hasText: "+350,00 €" })
    .getByRole("button", { name: "Elimina" })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Elimina" }).click();
  await page.locator(".value-big", { hasText: "13.750" }).waitFor();

  // Liquidità: Example R's cash before the goals (17 570,50); net worth is the portfolios plus it.
  await page.getByRole("link", { name: "Liquidità" }).click();
  await heading(page, "Liquidità");
  await page.locator(".value-big", { hasText: "17.570" }).first().waitFor();
  await netWorth(page, "17570.5");
  await page.getByRole("region", { name: "Liquidità nel tempo" }).locator("svg").first().waitFor();

  // 3: goals lock cash.
  await goalForm(page, "Auto", "15000", { Deposito: "10000", Conto: "2000" }, "80,00%");
  await goalForm(page, "Vacanze", "", { Conto: "1000" }, null);
  const row = (name: string) => page.locator(".cash-row", { hasText: name }).first();
  await row("Conto").getByText("Disponibili 820,50 €").waitFor();
  await row("Auto").getByText("80,00%").waitFor();

  // 4: raising a lock beyond what is available is refused in the field.
  await row("Vacanze").click();
  await heading(page, "Modifica obiettivo");
  await page.getByLabel("Conto", { exact: true }).fill("2000");
  await page.getByText("Al massimo 1.820,50 €.").waitFor();
  await page.getByRole("button", { name: "Annulla" }).click();
  await heading(page, "Liquidità");

  // 5: a correction below the locks is accepted, said before saving, and flags account and goals.
  await openAccount(page, "Conto");
  await page.getByRole("link", { name: "Correggi saldo" }).click();
  await page.getByLabel("Data").fill("2026-02-10");
  await page.getByLabel("Nuovo saldo").fill("2400");
  await page.locator(".summary").getByText("−1.420,50 €", { exact: true }).waitFor();
  await page.getByText("Il conto resterà scoperto di 600,00 €").waitFor();
  await page.getByRole("button", { name: "Salva" }).click();
  await heading(page, "Conto");
  await page.getByText("Scoperto di 600,00 €").first().waitFor();
  await page.getByRole("link", { name: "Liquidità" }).first().click();
  await row("Conto").getByText("Scoperto di 600,00 €").waitFor();
  for (const goal of ["Auto", "Vacanze"]) {
    await row(goal).getByText("abbassa i vincoli", { exact: false }).waitFor();
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m11-desktop-short.png`, fullPage: true });

  // 6: lowering the locks clears it.
  await row("Vacanze").click();
  await page.getByLabel("Conto", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Salva" }).click();
  await row("Conto").getByText("Scoperto di 100,00 €").waitFor();
  await row("Auto").click();
  await page.getByLabel("Conto", { exact: true }).fill("1900");
  await page.locator(".summary").getByText("79,33%").waitFor();
  await page.getByRole("button", { name: "Salva" }).click();
  await row("Conto").getByText("Disponibili 0,00 €").waitFor();
  await row("Auto").getByText("79,33%").waitFor();

  // 8: totals.
  await page.locator(".value-big", { hasText: "16.150" }).first().waitFor();
  await netWorth(page, "16150");
  const kpi = async (label: string) =>
    (
      await page.locator(".kpis > div", { hasText: label }).locator(".kpi-value").textContent()
    )?.replace(/\s/g, " ");
  assert.equal(await kpi("Vincolata"), "12.400,00 €");
  assert.equal(await kpi("Disponibile"), "3.750,00 €");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m11-desktop-cash.png`, fullPage: true });

  // 9: deleting an account keeps the other balances; its locks go.
  await openAccount(page, "Conto");
  await page.getByRole("button", { name: "Elimina" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("diventa una correzione", { exact: false }).waitFor();
  await dialog.getByText("Auto, Vacanze", { exact: false }).waitFor();
  await dialog.getByRole("button", { name: "Elimina" }).click();
  await heading(page, "Liquidità");
  await row("Deposito").getByText("13.750,00 €").waitFor();
  await row("Auto").getByText("66,67%").waitFor();
  await page.locator(".value-big", { hasText: "13.750" }).first().waitFor();

  assert.deepEqual(errors, [], "desktop: no errors in the page");
  await context.close();
  console.log("desktop: cash accounts and goals ok");
}

async function iphone(browser: Browser) {
  const { context, page, errors } = await signIn(browser, { width: 390, height: 844 });
  await page
    .getByRole("navigation", { name: "Navigazione principale" })
    .last()
    .getByRole("link", { name: "Liquidità" })
    .click();
  await heading(page, "Liquidità");
  await page.locator(".value-big", { hasText: "13.750" }).first().waitFor();
  assert.equal(await page.locator(".fab").count(), 0, "iphone: no add button in Liquidità");
  await page
    .getByRole("region", { name: "Liquidità nel tempo" })
    .locator("svg path")
    .first()
    .waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m11-iphone-cash.png`, fullPage: true });
  await page.locator('a.cash-row[href^="/liquidita/conti/"]', { hasText: "Deposito" }).click();
  await heading(page, "Deposito");
  await page.getByRole("link", { name: "Correggi saldo" }).click();
  await heading(page, "Correggi saldo");
  await page.getByLabel("Nuovo saldo").fill("14000");
  await page.locator(".summary").getByText("+250,00 €", { exact: true }).waitFor();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m11-iphone-correction.png`, fullPage: true });
  await page.getByRole("button", { name: "Annulla" }).click();
  await heading(page, "Deposito");
  await page.getByRole("link", { name: "Auto" }).click();
  await heading(page, "Modifica obiettivo");
  assert.equal(await page.getByLabel("Deposito", { exact: true }).inputValue(), "10000");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m11-iphone-goal.png`, fullPage: true });
  assert.deepEqual(errors, [], "iphone: no errors in the page");
  await context.close();
  console.log("iphone: cash accounts and goals ok");
}

for (const [engine, run] of [
  [chromium, desktop],
  [webkit, iphone],
] as const) {
  const browser = await engine.launch();
  try {
    await run(browser);
  } finally {
    await browser.close();
  }
}
