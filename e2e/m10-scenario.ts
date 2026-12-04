// The M10 review scenario: the Statistiche page on the review scenario's data, for the Total and
// one portfolio, on a few horizons, at desktop size in Chromium and at iPhone size in WebKit.
// The figures shown are the API's (the numbers themselves are the engine's golden Example Q).
//   BASE_URL=... [SHOTS=dir] node e2e/m10-scenario.ts
import assert from "node:assert/strict";
import { type Browser, chromium, type Page, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const SHOTS = process.env.SHOTS ?? "";
const PASSWORD = "password-di-prova";

const euroFormat = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  useGrouping: "always",
});
/** As the page writes a signed amount. */
const euro = (v: string) =>
  `${Number(v) < 0 ? "−" : Number(v) > 0 ? "+" : ""}${euroFormat.format(Math.abs(Number(v)))}`;

const api = async (page: Page, query: string) =>
  (await (await page.request.get(`${BASE}/api/statistics?${query}`)).json()).statistics;

async function run(browser: Browser, viewport: { width: number; height: number }, label: string) {
  const context = await browser.newContext({ locale: "it-IT", viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
  // From here on: the 401 of the session check before signing in is expected.
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    // WebKit: the style Playwright adds to hide the caret in a screenshot is refused by the CSP.
    const shot = SHOTS !== "" && m.text().startsWith("Refused to apply a stylesheet");
    if (m.type() === "error" && !shot) errors.push(m.text());
  });

  // Reached from the sidebar, or from Analisi on the phone.
  if (viewport.width < 700) {
    await page.getByRole("link", { name: "Analisi" }).click();
    await page.getByRole("link", { name: /Statistiche/ }).click();
  } else {
    await page.getByRole("link", { name: "Statistiche" }).click();
  }
  await page.getByRole("heading", { name: "Statistiche" }).waitFor();
  const cards = [
    "In sintesi",
    "Rendimenti per mese",
    "Ribasso dal massimo",
    "Versato e valore",
    "Distribuzione dei giorni",
    "Da dove viene il guadagno",
    "Titoli",
    "Costi e concentrazione",
  ];
  for (const name of cards) await page.getByRole("region", { name, exact: true }).waitFor();

  const total = await api(page, "horizon=max");
  assert.ok(total, `${label}: statistics for the Total`);
  const net = page
    .getByRole("region", { name: "Da dove viene il guadagno" })
    .locator(".wf-sum .num");
  assert.equal(await net.textContent(), euro(total.gain.net), `${label}: net gain of the Total`);
  const years = page.getByRole("region", { name: "Rendimenti per mese" }).locator(".heat tbody tr");
  assert.equal(await years.count(), total.years.length, `${label}: one row per year`);
  const rows = page.getByRole("region", { name: "Titoli", exact: true }).locator(".stat-sec");
  assert.ok((await rows.count()) > 0, `${label}: securities listed`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m10-${label}-total.png`, fullPage: true });

  // Another horizon, then sorted by annualised return.
  const year = await api(page, "horizon=1y");
  await page.getByRole("group", { name: "Orizzonte" }).getByRole("button", { name: "1A" }).click();
  await assert.doesNotReject(
    net.filter({ hasText: euro(year.gain.net) }).waitFor(),
    `${label}: net gain over one year`,
  );
  await page.getByRole("button", { name: "% annuo" }).click();
  await page
    .getByRole("region", { name: "Titoli", exact: true })
    .locator(".stat-sec")
    .first()
    .waitFor();

  // One portfolio: its own figures; the address keeps it.
  const portfolios = (await (await page.request.get(`${BASE}/api/portfolios`)).json()) as {
    id: number;
    name: string;
  }[];
  const first = portfolios[0];
  assert.ok(first);
  await page.getByLabel("Portafoglio").selectOption(String(first.id));
  const own = await api(page, `portfolioId=${first.id}&horizon=1y`);
  if (own) {
    await assert.doesNotReject(
      net.filter({ hasText: euro(own.gain.net) }).waitFor(),
      `${label}: net gain of ${first.name}`,
    );
  }
  assert.ok(page.url().includes(`portafoglio=${first.id}`), `${label}: portfolio in the address`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/m10-${label}-portfolio.png`, fullPage: true });

  assert.deepEqual(errors, [], `${label}: no errors in the page`);
  await context.close();
  console.log(`${label}: statistics ok`);
}

for (const [engine, viewport, label] of [
  [chromium, { width: 1280, height: 900 }, "desktop"],
  [webkit, { width: 390, height: 844 }, "iphone"],
] as const) {
  const browser = await engine.launch();
  try {
    await run(browser, viewport, label);
  } finally {
    await browser.close();
  }
}
