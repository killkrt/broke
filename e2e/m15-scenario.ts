// The M15 review scenario: domain.md Example S (invented data) built in the running app. The securities, their
// prices and the buys are recorded through the API (they are not what M15 changed); the plan is
// made with its form, the buys are linked from Movimenti and from the movement form, then the
// figures and the purchases of the month are checked, the 51 Equity are bought from their row, a
// security is retired and brought back, one without links removed, the plan closed and a new one
// made. The plan page is checked at iPhone size in WebKit too.
//
// Example S is dated 2026-12-03 with its target at the end of December 2027. Run in another month,
// every date is moved by the same number of months: the figures do not change (13 months left).
//   BASE_URL=... [SHOTS=dir] node e2e/m15-scenario.ts
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { type Browser, chromium, type Page, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const SHOTS = process.env.SHOTS ?? "";
const PASSWORD = "password-di-prova";

const pad = (n: number) => String(n).padStart(2, "0");
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
/** Months from Example S's (December 2026) to this one. */
const SHIFT = (now.getFullYear() - 2026) * 12 + now.getMonth() - 11;
/** A date of Example S moved to the same place relative to this month. */
function shifted(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const months = y * 12 + (m - 1) + SHIFT;
  return `${Math.floor(months / 12)}-${pad((months % 12) + 1)}-${pad(d)}`;
}
/** D: the last day of the twelfth month after this one. */
const TARGET_DATE = (() => {
  const end = new Date(now.getFullYear(), now.getMonth() + 13, 0);
  return `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
})();

const SECURITIES = {
  equity: { name: "PAC World Equity", ticker: "PACW", type: "etf", price: "24.50" },
  gold: { name: "PAC Gold", ticker: "PACG", type: "etc_etn", price: "61.80" },
  agg: { name: "PAC Global Agg", ticker: "PACA", type: "etf", price: "5.12" },
  infl: { name: "PAC Inflation Linked", ticker: "PACI", type: "etf", price: "98.40" },
  extra: { name: "PAC Extra", ticker: "PACX", type: "etf", price: "50" },
} as const;
type Key = keyof typeof SECURITIES;

/** Example S's buys, plus one of a security not in the plan. */
const BUYS: [Key, string, string, string][] = [
  ["gold", "2025-07-14", "10", "52.30"],
  ["gold", "2025-10-01", "12", "55.10"],
  ["gold", "2026-08-03", "18", "58.75"],
  ["gold", "2026-11-16", "20", "60.20"],
  ["equity", "2026-08-03", "400", "22.84"],
  ["equity", "2026-10-01", "60", "23.61"],
  ["equity", "2026-11-02", "55", "24.05"],
  ["infl", "2026-08-03", "15", "96.25"],
  ["agg", "2026-08-04", "900", "5.064"],
  ["extra", "2026-10-15", "10", "48"],
];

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
  page.getByRole("heading", { name, exact: true }).first().waitFor();

/** A region's text with the spaces of the number formats made plain. */
async function text(page: Page, region: string): Promise<string> {
  const t = (await page.getByRole("region", { name: region }).first().textContent()) ?? "";
  return t.replace(/[  ]/g, " ").replace(/\s+/g, " ");
}

/** Waits until a region shows every piece. */
async function shows(page: Page, region: string, pieces: string[]) {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const t = await text(page, region);
    const missing = pieces.filter((p) => !t.includes(p));
    if (missing.length === 0) return;
    if (Date.now() > deadline) assert.fail(`${region}: missing ${missing.join(" | ")} in: ${t}`);
    await page.waitForTimeout(200);
  }
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

/** The portfolio, the securities with today's price, the buys. Returns the ids. */
async function setup(page: Page) {
  const post = async (url: string, data: object) => {
    const r = await page.request.post(`${BASE}/api${url}`, { data });
    assert.equal(r.status(), 201, `${url}: ${await r.text()}`);
    return (await r.json()) as { id: number };
  };
  const portfolio = (await post("/portfolios", { name: "Accumulo" })).id;
  const assets = {} as Record<Key, number>;
  for (const [key, s] of Object.entries(SECURITIES) as [Key, (typeof SECURITIES)[Key]][]) {
    const asset = await post("/assets", {
      type: s.type,
      name: s.name,
      ticker: s.ticker,
      currency: "EUR",
      taxClass: "standard",
    });
    assets[key] = asset.id;
    const r = await page.request.put(`${BASE}/api/assets/${asset.id}/prices/${TODAY}`, {
      data: { price: s.price },
    });
    assert.ok(r.ok(), `price of ${s.name}: ${await r.text()}`);
  }
  for (const [key, date, quantity, price] of BUYS) {
    await post("/movements", {
      portfolioId: portfolio,
      type: "buy",
      date: shifted(date),
      assetId: assets[key],
      quantity,
      price,
      fees: "0",
      currency: "EUR",
      fxRate: "1",
      broker: "Directa",
    });
  }
  return { portfolio, assets };
}

/** Adds a security to a class of the plan form, with its share. */
async function addSecurity(page: Page, className: string, key: Key, share: string) {
  const card = page.getByRole("region", { name: className, exact: true });
  await card.getByRole("button", { name: "Aggiungi titolo" }).click();
  await card.getByPlaceholder("Cerca per ISIN, ticker o nome").fill(SECURITIES[key].ticker);
  await page
    .getByRole("option", { name: new RegExp(SECURITIES[key].name) })
    .first()
    .click();
  await share_(page, key, share);
}

const share_ = (page: Page, key: Key, share: string) =>
  page.getByLabel(`Quota di ${SECURITIES[key].name} nella classe`).fill(share);

async function savePlan(page: Page) {
  const save = page.getByRole("button", { name: "Salva", exact: true });
  await assert.doesNotReject(save.click({ trial: true }), "save is enabled");
  await save.click();
}

/** The plan's menu. */
async function menu(page: Page, item: string) {
  await page.getByRole("button", { name: "Altre azioni del piano" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

const api = async (page: Page, url: string) => {
  const r = await page.request.get(`${BASE}/api${url}`);
  assert.ok(r.ok(), url);
  return r.json();
};

async function desktop(browser: Browser) {
  const { context, page, errors } = await signIn(browser, { width: 1280, height: 900 });
  const { portfolio, assets } = await setup(page);

  // The plan, from the portfolio's card. A new plan starts with Azioni, Commodities and Bond.
  await page.goto(`${BASE}/portafogli/${portfolio}`);
  await page.getByRole("region", { name: "Piano di accumulo" }).getByText("Crea").click();
  await heading(page, "Nuovo piano di accumulo");
  await page.getByLabel("Importo da versare").fill("40.000");
  await page.getByLabel("Entro il").fill(TARGET_DATE);
  await page.getByLabel("Budget mensile").fill("1400");
  await page.getByLabel("Peso di Azioni nel piano").fill("70");
  await page.getByLabel("Peso di Commodities nel piano").fill("10");
  await page.getByLabel("Peso di Bond nel piano").fill("20");
  await addSecurity(page, "Azioni", "equity", "100");
  await addSecurity(page, "Commodities", "gold", "100");
  await addSecurity(page, "Bond", "agg", "75");
  await addSecurity(page, "Bond", "infl", "24,3");
  // Save waits for the sums.
  assert.ok(await page.getByRole("button", { name: "Salva", exact: true }).isDisabled());
  await page.getByText("Mancano 0,7").first().waitFor();
  await share_(page, "infl", "25");
  await page.getByText("15,00%").first().waitFor();
  await page.getByText("5,00%").first().waitFor();
  await shot(page, "m15-form-desktop");
  await savePlan(page);
  await page.waitForURL(/\/piani\/\d+$/);
  const planId = Number(page.url().split("/").pop());

  // Linked from Movimenti: eight of Example S's buys and one of a security not in the plan.
  await page.goto(`${BASE}/movimenti?portafoglio=${portfolio}`);
  await page
    .locator("tr.clickable")
    .nth(BUYS.length - 1)
    .waitFor();
  for (const key of ["gold", "equity", "infl", "extra"] as Key[]) {
    const boxes = page.getByLabel(new RegExp(`^Seleziona ${SECURITIES[key].name} del`));
    for (const box of await boxes.all()) await box.check();
  }
  const toolbar = page.getByRole("toolbar");
  await toolbar.getByText("9", { exact: true }).waitFor();
  await toolbar.getByRole("button", { name: "Collega al piano" }).click();
  const outcome = page.locator(".link-result");
  await outcome.waitFor();
  assert.equal(
    (await outcome.textContent())?.trim(),
    "8 movimenti collegati al piano. 1 non è un titolo del piano.",
  );
  await page
    .locator("tr", { hasText: SECURITIES.gold.name })
    .first()
    .locator(".plan-chip")
    .waitFor();

  // The ninth from the movement form's switch.
  await page.getByRole("link", { name: SECURITIES.agg.name, exact: true }).click();
  const link = page.getByRole("switch", { name: "Collegato al piano di accumulo" });
  assert.equal(await link.isChecked(), false);
  await link.check();
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.waitForURL((u) => !/\/movimenti\/\d+$/.test(u.pathname));

  // Example S, first step.
  await page.goto(`${BASE}/piani/${planId}`);
  await shows(page, "Valore", ["22.409", "21.322,40 €", "40.000,00 €", "+1.087,10 €", "53,31%"]);
  await shows(page, "Questo mese", [
    "1.367,26 €",
    "1.436,74 €",
    "13 · fino a",
    "≈ 41.087,10 €",
    "1.400,00 €",
    "+32,74 €",
    "≈ 39.522,40 €",
  ]);
  await shows(page, "Acquisti del mese", ["1.367,26 €", "1.249,50 €", "117,76 €"]);
  const equityRow = page.getByRole("link", {
    name: `Registra l'acquisto di ${SECURITIES.equity.name}`,
  });
  assert.match((await equityRow.textContent()) ?? "", /51/);
  const s1 = await api(page, `/plans/${planId}`);
  assert.equal(s1.figures.deposited, "21322.4");
  assert.equal(s1.figures.value, "22409.5");
  await shot(page, "m15-plan-desktop");

  // The portfolio's card.
  await page.goto(`${BASE}/portafogli/${portfolio}`);
  await shows(page, "Piano di accumulo", ["21.322,40 €", "Da comprare questo mese", "1.367,26 €"]);

  // The 51 Equity bought from their row: the form comes filled and linked.
  await page.goto(`${BASE}/piani/${planId}`);
  await equityRow.click();
  await page.getByRole("heading", { name: /^Nuovo movimento/ }).waitFor();
  assert.equal(await page.getByLabel("Quantità").inputValue(), "51");
  assert.equal(await link.isChecked(), true);
  assert.equal(await page.getByLabel("Data").inputValue(), TODAY);
  await page.getByLabel("Prezzo unitario").fill("24,50");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/movimenti/nuovo"));

  // Second step: the Equity proposal drops to zero, the rest unchanged.
  await page.goto(`${BASE}/piani/${planId}`);
  await shows(page, "Valore", ["23.659", "22.571,90 €"]);
  await shows(page, "Questo mese", ["117,76 €", "1.340,62 €", "≈ 41.087,10 €", "+32,74 €"]);
  await shows(page, "Acquisti del mese", ["117,76 €", "Già investiti questo mese", "1.249,50 €"]);
  const s2 = await api(page, `/plans/${planId}`);
  const equity = s2.figures.securities.find(
    (f: { securityId: number }) =>
      s2.securities.find((s: { id: number }) => s.id === f.securityId).assetId === assets.equity,
  );
  assert.equal(equity.toBuy, "0");
  assert.equal(s2.figures.thisMonth.proposed, "117.76");

  // A security without links added, then removed; one with links retired; one confirmation.
  await menu(page, "Modifica");
  await heading(page, "Modifica piano di accumulo");
  await addSecurity(page, "Azioni", "extra", "10");
  await share_(page, "equity", "90");
  await savePlan(page);
  await page.waitForURL(/\/piani\/\d+$/);
  await menu(page, "Modifica");
  await heading(page, "Modifica piano di accumulo");
  await page.getByRole("button", { name: `Rimuovi «${SECURITIES.extra.name}» dal piano` }).click();
  await share_(page, "equity", "100");
  await page.getByRole("button", { name: `Rimuovi «${SECURITIES.infl.name}» dal piano` }).click();
  await page.getByText("Ritirato").first().waitFor();
  await share_(page, "agg", "100");
  await savePlan(page);
  const dialog = page.getByRole("dialog");
  await dialog.getByText(SECURITIES.infl.name).waitFor();
  await dialog.getByText(SECURITIES.extra.name).waitFor();
  const lists = (await dialog.textContent()) ?? "";
  assert.ok(lists.indexOf("Ritirato") < lists.indexOf(SECURITIES.infl.name), lists);
  assert.ok(lists.indexOf("Rimosso") < lists.indexOf(SECURITIES.extra.name), lists);
  await dialog.getByRole("button", { name: "Salva" }).click();
  await page.waitForURL(/\/piani\/\d+$/);
  await shows(page, "Allocazione del piano", ["Ritirato"]);
  const retired = await api(page, `/plans/${planId}`);
  const byAsset = (id: number) =>
    retired.securities.find((s: { assetId: number }) => s.assetId === id);
  assert.equal(byAsset(assets.infl).retired, true);
  assert.equal(byAsset(assets.extra), undefined);
  assert.equal(retired.figures.deposited, s2.figures.deposited, "a retired security still counts");

  // Brought back by typing its share.
  await menu(page, "Modifica");
  await heading(page, "Modifica piano di accumulo");
  await share_(page, "infl", "25");
  await share_(page, "agg", "75");
  await savePlan(page);
  await page.waitForURL(/\/piani\/\d+$/);
  await shows(page, "Acquisti del mese", ["117,76 €"]);
  const back = await api(page, `/plans/${planId}`);
  assert.deepEqual(back.figures, s2.figures, "the figures of before the removals");

  assert.deepEqual(errors, []);
  await context.close();
  return { portfolio, planId };
}

/** The plan page and the portfolio's card at iPhone size. */
async function iphone(browser: Browser, portfolio: number, planId: number) {
  const { context, page, errors } = await signIn(browser, { width: 390, height: 844 });
  await page.goto(`${BASE}/piani/${planId}`);
  await shows(page, "Valore", ["23.659", "22.571,90 €"]);
  await shows(page, "Acquisti del mese", ["già comprati 51", "117,76 €"]);
  await page.getByRole("region", { name: "Mese per mese" }).waitFor();
  await shot(page, "m15-plan-iphone");
  await page.goto(`${BASE}/portafogli/${portfolio}`);
  await shows(page, "Piano di accumulo", ["22.571,90 €", "117,76 €"]);
  assert.deepEqual(errors, []);
  await context.close();
}

/** Closed, then a new plan on the same portfolio. */
async function closeAndNew(browser: Browser, portfolio: number, planId: number) {
  const { context, page, errors } = await signIn(browser, { width: 1280, height: 900 });
  await page.goto(`${BASE}/piani/${planId}`);
  await menu(page, "Chiudi piano");
  await page.getByRole("dialog").getByRole("button", { name: "Chiudi piano" }).click();
  await page
    .getByText(/Chiuso il/)
    .first()
    .waitFor();
  await shows(page, "Valore", ["situazione al"]);
  await page.getByRole("region", { name: "Acquisti del mese" }).waitFor({ state: "detached" });

  await page.goto(`${BASE}/portafogli/${portfolio}`);
  const card = page.getByRole("region", { name: "Piano di accumulo" });
  await card.getByText("1 piano chiuso").waitFor();
  await card.getByText("Crea").click();
  await heading(page, "Nuovo piano di accumulo");
  await page.getByLabel("Importo da versare").fill("20000");
  await page.getByLabel("Entro il").fill(TARGET_DATE);
  await page.getByRole("button", { name: "Rimuovi la classe «Commodities»" }).click();
  await page.getByRole("button", { name: "Rimuovi la classe «Bond»" }).click();
  await page.getByLabel("Peso di Azioni nel piano").fill("100");
  await addSecurity(page, "Azioni", "equity", "100");
  await savePlan(page);
  await page.waitForURL(/\/piani\/\d+$/);
  await shows(page, "Valore", ["0,00 €", "20.000,00 €"]);
  const plans = await api(page, `/portfolios/${portfolio}/plans`);
  assert.deepEqual(
    plans.map((p: { state: string }) => p.state).sort(),
    ["active", "closed"],
    "a closed plan and the new one",
  );
  assert.deepEqual(errors, []);
  await context.close();
}

const chrome = await chromium.launch();
const { portfolio, planId } = await desktop(chrome);
const safari = await webkit.launch();
await iphone(safari, portfolio, planId);
await safari.close();
await closeAndNew(chrome, portfolio, planId);
await chrome.close();
console.log("M15 scenario: ok");
