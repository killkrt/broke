// The M1 to M4 review scenarios (M5 in m5-scenario.ts), end to end in a real browser against a running server (the Docker
// image in e2e/run.sh). Uses the real price providers, so it needs the network.
//   BASE_URL=http://localhost:18080 USERNAME=anna PASSWORD=... SHOTS=dir node e2e/review-scenario.ts [check]
// "check" only logs in and verifies the data of a previous run is still there (after a restart
// or an upgrade).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const USERNAME = process.env.USERNAME_E2E ?? "anna";
const PASSWORD = process.env.PASSWORD_E2E ?? "password-di-prova";
const SHOTS = process.env.SHOTS ?? "";
const checkOnly = process.argv[2] === "check";
/** Set by e2e/run.sh when onvista, the only source of the indices, refuses this address (429). */
const SKIP_BENCHMARK = process.env.SKIP_BENCHMARK === "1";

/**
 * Expected invested capital after the scenario: ETF (domain.md example A, then a 2:1 split that
 * leaves the cost unchanged) 936 + BTP 10 000 + a manual-price bond 1 000.
 */
const EXPECTED_INVESTED = "11.936,00 €";

const nbsp = (s: string) => s.replace(/\s/g, " ");

async function login(page: Page) {
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill(USERNAME);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
}

async function trade(
  page: Page,
  t: {
    type: "Acquisto" | "Vendita";
    query: string;
    pick: RegExp;
    portfolio: string;
    date: string;
    quantity: string;
    price: string;
    fees?: string;
    accrued?: string;
    bond?: boolean;
  },
) {
  await page.goto(`${BASE}/movimenti/nuovo`);
  await page.getByRole("button", { name: t.type, exact: true }).click();
  await page.getByLabel("Titolo", { exact: true }).fill(t.query);
  await page.getByRole("option", { name: t.pick }).first().click({ timeout: 30_000 });
  // A new asset opens the confirmation dialog; a known one is selected directly.
  const create = page.getByRole("button", { name: "Crea titolo" });
  const chosen = page.getByRole("button", { name: "Cambia" });
  await create.or(chosen).first().waitFor({ timeout: 30_000 });
  if (await create.isVisible()) {
    // A BTP Valore: the sources do not tell how many coupons it pays a year.
    const frequency = page.getByLabel("Frequenza cedola");
    if ((await frequency.count()) && !(await frequency.inputValue())) {
      await frequency.selectOption({ label: "Trimestrale" });
    }
    await create.click();
    await chosen.waitFor({ timeout: 30_000 });
  }
  await page.getByLabel("Portafoglio").selectOption({ label: t.portfolio });
  await page.getByLabel("Data").fill(t.date);
  await page.getByLabel(t.bond ? "Valore nominale" : "Quantità").fill(t.quantity);
  await page.getByLabel(t.bond ? "Prezzo" : "Prezzo unitario").fill(t.price);
  if (t.fees) await page.getByLabel("Commissioni").fill(t.fees);
  if (t.accrued) await page.getByLabel(/Rateo/).fill(t.accrued);
  await page.getByLabel("Broker").fill("Directa");
  await page.getByRole("button", { name: "Salva" }).click();
  await page.waitForURL(/\/portafogli\/\d+$/, { timeout: 15_000 });
}

async function screenshots(browser: Browser) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const scheme of ["dark", "light"] as const) {
    for (const [device, viewport] of [
      ["desktop", { width: 1440, height: 960 }],
      ["iphone", { width: 390, height: 844 }],
    ] as const) {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme, locale: "it-IT" });
      const page = await ctx.newPage();
      await login(page);
      await page.getByText(EXPECTED_INVESTED).first().waitFor();
      await page.getByRole("button", { name: "Rendimento", exact: true }).click();
      if (!SKIP_BENCHMARK) await page.locator("path.line-compare").waitFor();
      await page.screenshot({
        path: path.join(SHOTS, `totale-${device}-${scheme}.png`),
        fullPage: true,
      });
      for (const name of ["allocazione", "calendario"]) {
        await page.goto(`${BASE}/${name}`);
        await page.locator("main section").first().waitFor();
        await page.waitForTimeout(500);
        await page.screenshot({
          path: path.join(SHOTS, `${name}-${device}-${scheme}.png`),
          fullPage: true,
        });
      }
      await ctx.close();
    }
  }
}

async function verify(page: Page) {
  await page.goto(BASE);
  await page.getByText(EXPECTED_INVESTED).first().waitFor({ timeout: 30_000 });
  const body = nbsp((await page.locator("main").textContent()) ?? "");
  assert.match(body, /Valore attuale/);
  assert.match(body, /Aggiornato /, "the time of the last price update is shown");
  assert.doesNotMatch(body, /NaN|undefined|null/);
  const rows = page.locator("section[aria-label='Posizioni'] tbody tr");
  assert.equal(await rows.count(), 3, "three open positions: the ETF, the BTP, the manual bond");
  assert.match(body, /prezzo manuale/);
  assert.match(body, /×18/, "the split doubled the ETF quantity (9 → 18)");
  // Every headline figure explains itself when its (i) is pressed, one at a time (M5-T13).
  const infos = page.locator(".info-btn:visible");
  // The last ones arrive with the returns and the allocation.
  await infos.nth(12).waitFor({ timeout: 30_000 });
  assert.equal(
    await infos.count(),
    13,
    "11 figures, from M18 the total gain, from M19 the class of the allocation card",
  );
  for (let i = 0; i < 13; i++) {
    await infos.nth(i).click();
    const open = page.locator(".info-tip:popover-open");
    await open.waitFor();
    assert.equal(await open.count(), 1);
    assert.ok(((await open.textContent()) ?? "").length > 60);
    // A missing text would show its key.
    assert.doesNotMatch((await open.textContent()) ?? "", /overview\./);
  }
  await page.keyboard.press("Escape");
}

/** Picks a known asset in the movement form. */
async function pickKnown(page: Page, query: string, name: RegExp) {
  await page.getByLabel(/^Titolo/).fill(query);
  await page.getByRole("option", { name }).first().click({ timeout: 30_000 });
  await page.getByRole("button", { name: "Cambia" }).waitFor();
}

async function save(page: Page) {
  await page.getByRole("button", { name: "Salva" }).click();
  await page.waitForURL(/\/portafogli\/\d+$/, { timeout: 15_000 });
}

/** M7: several types at once; search by ticker, ISIN and tax kind. */
async function movementFilters(page: Page) {
  const rows = page.locator("tbody tr.clickable");
  const typesOf = () => rows.locator(".tx-type").allInnerTexts();
  await page.getByRole("button", { name: /^Tipo/ }).click();
  const types = page.getByRole("group", { name: "Tipo" });
  await types.getByLabel("Dividendo").check();
  await types.getByLabel("Frazionamento").check();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Tipo Dividendo +1" }).waitFor();
  await rows.first().waitFor();
  assert.deepEqual(new Set(await typesOf()), new Set(["Dividendo", "Frazionamento"]));
  await page.getByRole("button", { name: /^Tipo/ }).click();
  await types.getByLabel("Tutti").check();
  await page.keyboard.press("Escape");

  const search = page.getByLabel("Cerca");
  for (const q of ["swda", "IE00B4L5Y983"]) {
    await search.fill(q);
    await page.waitForFunction(() => {
      const names = [...document.querySelectorAll("tbody tr.clickable .asset-name")];
      return names.length > 0 && names.every((e) => e.textContent?.includes("MSCI World"));
    });
  }
  await search.fill("bollo");
  await rows.filter({ hasText: "Imposta di bollo" }).first().waitFor();
  assert.equal(await rows.count(), 1);

  // M8: search and selection are still there after opening a movement and coming back.
  await rows.first().locator(".row-check").check();
  await rows.first().locator(".asset-name").click();
  await page.waitForURL(/\/movimenti\/\d+$/);
  await page.goBack();
  await page.waitForURL(/\/movimenti$/);
  await rows.filter({ hasText: "Imposta di bollo" }).first().waitFor();
  assert.equal(await search.inputValue(), "bollo");
  assert.equal(await rows.count(), 1);
  assert.ok(await rows.first().locator(".row-check").isChecked());
  await page.getByRole("button", { name: "Annulla selezione" }).click();
  await search.fill("");
}

/** M2: every other movement type, manual price, move, tax register. */
async function m2(page: Page) {
  // Coupon on the BTP: gross and withholding typed (the schedule may also propose them).
  await page.goto(`${BASE}/movimenti/nuovo?tipo=coupon`);
  await pickKnown(page, "IT0005594483", /BTP/);
  await page.getByLabel("Portafoglio").selectOption({ label: "Reddito" });
  await page.getByLabel("Data").fill("2024-09-18");
  await page.getByLabel("Importo lordo").fill("100");
  await page.getByLabel("Ritenuta").fill("12,50");
  await page.getByText("Netto incassato").waitFor();
  await save(page);

  // Dividend, then a 2:1 split with the before → after summary.
  await page.goto(`${BASE}/movimenti/nuovo?tipo=dividend`);
  await pickKnown(page, "SWDA", /MSCI World/);
  await page.getByLabel("Portafoglio").selectOption({ label: "Lungo termine" });
  await page.getByLabel("Data").fill("2025-06-20");
  await page.getByLabel("Importo lordo").fill("10");
  await page.getByLabel("Ritenuta").fill("2,60");
  await save(page);
  await page.goto(`${BASE}/movimenti/nuovo?tipo=split`);
  await pickKnown(page, "SWDA", /MSCI World/);
  await page.getByLabel("Portafoglio").selectOption({ label: "Lungo termine" });
  await page.getByLabel("Data").fill("2025-07-01");
  await page.getByLabel("Nuove azioni").fill("2");
  await page.getByLabel("Vecchie azioni").fill("1");
  await page.getByText(/9\s*→\s*18/).waitFor();
  await save(page);

  // Stamp duty without a security, recorded in the wrong portfolio and then moved.
  await page.goto(`${BASE}/movimenti/nuovo?tipo=tax`);
  await page.getByLabel("Portafoglio").selectOption({ label: "Lungo termine" });
  await page.getByLabel("Data").fill("2025-12-31");
  await page.getByLabel("Importo").fill("34,20");
  await save(page);
  await page.goto(`${BASE}/movimenti`);
  await movementFilters(page);
  await page.getByRole("button", { name: /^Tipo/ }).click();
  await page.getByRole("group", { name: "Tipo" }).getByLabel("Tassa").check();
  await page.keyboard.press("Escape");
  await page.getByLabel(/^Seleziona Imposta di bollo/).check();
  await page.getByRole("button", { name: "Sposta in…" }).click();
  await page.locator("#move-target").selectOption({ label: "Reddito" });
  await page.getByRole("button", { name: "Sposta", exact: true }).click();
  await page.getByRole("toolbar").waitFor({ state: "detached" });
  await page.locator("tbody tr.clickable").filter({ hasText: "Reddito" }).waitFor();

  // Tax register: withholdings on receipts plus the stamp duty.
  await page.goto(`${BASE}/tasse`);
  await page.getByRole("button", { name: "2025", exact: true }).click();
  await page.getByText("36,80 €").waitFor(); // 2,60 + 34,20

  // A bond no provider covers: created by hand, valued at a manual price.
  const created = await page.request.post(`${BASE}/api/assets`, {
    data: {
      type: "bond",
      name: "Obbligazione EuroTLX 4% 2029",
      isins: [],
      ticker: null,
      exchange: "EuroTLX",
      currency: "EUR",
      taxClass: "standard",
      maturityDate: "2029-06-30",
      couponRate: "4",
      couponFrequency: 1,
      provider: null,
      priceKey: null,
    },
  });
  assert.equal(created.status(), 201);
  await trade(page, {
    type: "Acquisto",
    query: "EuroTLX",
    pick: /EuroTLX/,
    portfolio: "Reddito",
    date: "2025-02-10",
    quantity: "1.000",
    price: "100",
    bond: true,
  });
  await page.goto(BASE);
  await page.getByRole("link", { name: "Obbligazione EuroTLX 4% 2029", exact: true }).click();
  await page.getByLabel("Prezzo", { exact: true }).fill("101,5");
  await page.getByRole("button", { name: "Aggiungi prezzo" }).click();
  await page.getByText("1.015,00").first().waitFor();
}

/** M3: charts, horizons and returns on the data of the scenario. */
async function m3(page: Page) {
  await page.goto(BASE);
  const card = page.getByRole("region", { name: "Grafici" });
  const chart = card.getByRole("slider");
  const tip = async () => nbsp((await chart.getAttribute("aria-valuetext")) ?? "");
  const main = async () => nbsp((await page.locator("main").textContent()) ?? "");

  // Max: value, TWR and the personal annual return (the history is longer than one year).
  await card.getByRole("button", { name: "Max", exact: true }).click();
  await page.getByText("· dall'inizio").waitFor();
  await chart.waitFor();
  assert.match(await tip(), /^[\d.]+,\d{2} €, \d+ \p{L}+ \d{4}/u, "the value chart ends today");
  // Wait for the XIRR of the new horizon.
  await page.waitForFunction(() =>
    /Rendimento annuo personale[^%]*[+−]\d/.test(document.querySelector("main")?.textContent ?? ""),
  );
  assert.match(await main(), /Rendimento TWR\s*[+−]?\d+,\d{2}%dall'inizio/);

  // The last point of the series is the headline value.
  const overview = await (await page.request.get(`${BASE}/api/overview`)).json();
  const max = await (await page.request.get(`${BASE}/api/performance?horizon=max`)).json();
  assert.equal(Number(max.performance.endValue).toFixed(2), Number(overview.value).toFixed(2));
  // Over the whole history: change = value − net deposits + income (domain.md "Change per period").
  const expected =
    Number(overview.value) - Number(overview.netDeposits) + Number(overview.incomeReceived);
  assert.ok(Math.abs(Number(max.performance.change) - expected) < 0.01, "change over the history");
  // The ETF's 2:1 split (2025-07-01, invented: the real closes do not jump there, like a restated
  // history) leaves no jump around it. Earlier trades are at invented prices, so they are left out.
  const points = max.performance.points.filter((p: { date: string }) => p.date > "2025-06-03");
  const twr = points.map((p: { twr: string }) => 1 + Number(p.twr));
  for (let i = 1; i < twr.length; i++) {
    assert.ok(Math.abs(twr[i] / twr[i - 1] - 1) < 0.25, `jump on ${points[i].date}`);
  }

  // M18: total gain in the headline and its charts (domain.md "Total gain and simple return").
  assert.ok(Math.abs(Number(overview.totalGain) - expected) < 0.01, "total gain");
  const lastPoint = max.performance.points.at(-1);
  assert.ok(Math.abs(Number(lastPoint.gain) - expected) < 0.01, "the gain line ends there");
  assert.equal(Number(lastPoint.deposited).toFixed(2), Number(overview.netDeposits).toFixed(2));
  assert.ok(
    max.performance.points.every((p: { drawdown: string }) => Number(p.drawdown) <= 0),
    "drawdown never above 0",
  );
  const signed = (v: string) =>
    `${Number(v) < 0 ? "−" : "+"}${nbsp(
      new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR",
        useGrouping: "always",
      }).format(Math.abs(Number(v))),
    )}`;
  assert.ok((await main()).includes(signed(overview.totalGain)), "total gain among the figures");
  // M21: under the value, the gain of the horizon and its simple return, never the TWR (domain.md
  // "Under the headline value"); over the whole history they are the total gain on net deposits.
  const underValue = async (perf: { change: string; simple: string }, horizon: string) => {
    const amount = signed(perf.change).replace(/[.+]/g, "\\$&");
    const shown = (await main()).match(
      new RegExp(`${amount} \\(([+−]?)([\\d.]+),(\\d{2})%\\) · ${horizon}`),
    );
    assert.ok(shown, `gain and percent under the value, ${horizon}`);
    const percent = Number(
      `${shown[1] === "−" ? "-" : ""}${shown[2]?.replace(/\./g, "")}.${shown[3]}`,
    );
    assert.ok(Math.abs(percent - Number(perf.simple) * 100) < 0.011, `simple return, ${horizon}`);
  };
  assert.ok(
    Math.abs(Number(max.performance.simple) - Number(overview.totalGainPercent)) < 1e-6,
    "over the history the simple return is the total gain on net deposits",
  );
  await underValue(max.performance, "dall'inizio");
  assert.match(await main(), /Guadagno nel periodo/);
  assert.match(
    await main(),
    /Guadagno totale\s*[+−]?[\d.]+,\d{2} €[+−]?\d+,\d{2}% sul versato netto/,
  );
  for (const [tab, slider] of [
    ["Versato", "Valore e versato netto nel tempo"],
    ["Drawdown", /^Drawdown nel tempo/],
    ["Guadagno", "Guadagno/perdita sul carico nel tempo"],
  ] as const) {
    await card.getByRole("button", { name: tab, exact: true }).click();
    await page.getByRole("slider", { name: slider }).waitFor();
  }
  // Gain on cost ends at the headline gain/loss; the total one at the total gain.
  assert.ok(
    (await tip()).startsWith(signed(overview.gain)),
    "the gain on cost ends at the headline",
  );
  await card.getByRole("button", { name: "%", exact: true }).click();
  await page
    .getByRole("slider", { name: /^Guadagno\/perdita sul carico in percentuale/ })
    .waitFor();
  await card.getByRole("button", { name: "Totale", exact: true }).click();
  await page.getByRole("slider", { name: /^Rendimento semplice nel tempo/ }).waitFor();
  await card.getByRole("button", { name: "€", exact: true }).click();
  await page.getByRole("slider", { name: "Guadagno totale nel tempo" }).waitFor();
  assert.ok((await tip()).startsWith(signed(lastPoint.gain)), "the gain chart ends at the total");
  assert.ok(Math.abs(Number(lastPoint.onCost) - Number(overview.gain)) < 0.01, "gain on cost");

  await card.getByRole("button", { name: "Rendimento", exact: true }).click();
  await page.getByRole("slider", { name: "Rendimento TWR nel tempo" }).waitFor();
  assert.match(await tip(), /%, \d+ /);
  await card.getByRole("button", { name: "Variazioni", exact: true }).click();
  await page.getByRole("slider", { name: /Variazione per periodo/ }).waitFor();
  await card.getByText("per mese, al netto dei depositi").waitFor();
  await card.getByRole("button", { name: "1M", exact: true }).click();
  await card.getByText("per giorno, al netto dei depositi").waitFor();
  assert.match(await main(), /solo da 1 anno in su/);

  // M20: over a horizon the gain chart counts from its start (domain.md "Gain over a horizon").
  const month = (await (await page.request.get(`${BASE}/api/performance?horizon=1m`)).json())
    .performance;
  const [monthFirst, monthLast] = [month.points[0], month.points.at(-1)];
  assert.equal(monthFirst.date, month.start, "the month starts after the first movement");
  assert.deepEqual(
    [monthFirst.gain, monthFirst.simple, monthFirst.onCost, monthFirst.onCostPercent].map(Number),
    [0, 0, 0, 0],
    "the gain of the month starts from 0",
  );
  assert.equal(Number(monthFirst.cost).toFixed(2), Number(month.startValue).toFixed(2));
  assert.ok(
    Math.abs(Number(monthLast.gain) - Number(month.change)) < 0.01,
    "the total gain of the month is its change",
  );
  assert.ok(
    Math.abs(Number(monthLast.simple) - Number(month.simple)) < 1e-6,
    "the simple return of the month is the last point of its chart",
  );
  await page.getByText("· ultimo mese").waitFor();
  await underValue(month, "ultimo mese");
  assert.match(await main(), /Rendimento TWR\s*[+−]?\d+,\d{2}%ultimo mese/);
  await card.getByRole("button", { name: "Guadagno", exact: true }).click();
  await page.getByRole("slider", { name: "Guadagno totale nel tempo" }).waitFor();
  assert.ok((await tip()).startsWith(signed(monthLast.gain)), "the gain chart shows the month");
  await card.getByRole("button", { name: "Variazioni", exact: true }).click();
  await page.getByRole("slider", { name: /Variazione per periodo/ }).waitFor();

  // Custom range; the choice survives a reload and applies to a single portfolio too.
  await card.getByRole("button", { name: "Periodo personalizzato" }).click();
  await card.getByLabel("Dalla chiusura del").fill("2025-06-30");
  await card.getByLabel("Al", { exact: true }).fill("2025-07-31");
  await card.getByRole("button", { name: "Mostra" }).click();
  await page.getByText("· dal 30/06/2025 al 31/07/2025").waitFor();
  await page.reload();
  await page.getByText("· dal 30/06/2025 al 31/07/2025").waitFor();
  await page.getByRole("link", { name: "Lungo termine", exact: true }).first().click();
  await page.getByText("· dal 30/06/2025 al 31/07/2025").waitFor();

  // The last session by minute.
  await card.getByRole("button", { name: "Valore", exact: true }).click();
  await card.getByRole("button", { name: "1G", exact: true }).click();
  await card.getByText(/^seduta del /).waitFor({ timeout: 30_000 });
  assert.match(await tip(), /\d{2}:\d{2}$/);
  await card.getByRole("button", { name: "1A", exact: true }).click();
  await page.getByText("· ultimo anno").waitFor();
}

/** Benchmark: an index, then a security found by search, then none. Leaves the Total open. */
async function benchmark(page: Page) {
  const card = page.getByRole("region", { name: "Grafici" });
  await card.getByRole("button", { name: "1A", exact: true }).click();
  await card.locator(".bench-btn").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^EURO STOXX 50/ }).click();
  await card.locator("path.line-compare").waitFor({ timeout: 30_000 });
  await card
    .getByText(/EURO STOXX 50/)
    .first()
    .waitFor();
  const tip = nbsp(
    (await card.getByRole("slider", { name: /TWR/ }).getAttribute("aria-valuetext")) ?? "",
  );
  assert.match(tip, /EURO STOXX 50[^,]* [+−]?\d+,\d{2}%/, "the tooltip compares");
  await page.getByRole("link", { name: "Reddito", exact: true }).first().click();
  // Another portfolio has its own: none yet on the first run.
  await card.locator(".bench-btn").click();
  await dialog.getByLabel(/Cerca un indice/).fill("SWDA");
  await dialog
    .getByRole("button", { name: /MSCI World/ })
    .first()
    .click({ timeout: 30_000 });
  await card.locator(".bench-btn").filter({ hasText: "MSCI World" }).waitFor({ timeout: 30_000 });
  await card.locator("path.line-compare").waitFor();
  await page.goto(BASE);
  await card.locator(".bench-btn").filter({ hasText: "EURO STOXX 50" }).waitFor();
  await card.locator("path.line-compare").waitFor();
}

/** M4: allocation, benchmark, calendar and latent tax. */
async function m4(page: Page) {
  const main = async () => nbsp((await page.locator("main").textContent()) ?? "");
  const api = async (path: string) => (await page.request.get(`${BASE}/api${path}`)).json();
  const overview = await api("/overview");

  // Allocation: the groups add up to the value; the ETF's countries arrive in the background.
  await page.goto(`${BASE}/allocazione`);
  const alloc = page.getByRole("region", { name: "Allocazione" });
  await alloc.getByRole("button", { name: "Tipo", exact: true }).click();
  await alloc.getByText("Obbligazioni").waitFor();
  await alloc.getByRole("button", { name: "Area", exact: true }).click();
  let allocation = await api("/allocation");
  for (let i = 0; i < 24 && !hasArea(allocation, "north_america"); i++) {
    await page.waitForTimeout(5_000);
    allocation = await api("/allocation");
  }
  assert.ok(hasArea(allocation, "north_america"), "country data from the source");
  for (const by of ["byType", "byCurrency", "bySecurity", "byArea"]) {
    const sum = allocation[by].reduce((t: number, g: { value: string }) => t + Number(g.value), 0);
    assert.ok(Math.abs(sum - Number(allocation.total)) < 0.01, `${by} adds up to the total`);
  }
  await page.reload();
  await alloc.getByText("Nord America").waitFor();
  await alloc.getByText("Stati Uniti").waitFor();
  await alloc.getByText("Italia", { exact: true }).waitFor();
  assert.doesNotMatch(await main(), /NaN|undefined|null/);

  // Calendar: coupons of the next 12 months, maturities, income per year.
  await page.goto(`${BASE}/calendario`);
  await page.getByRole("heading", { name: "Prossimi 12 mesi" }).waitFor();
  const calendar = await api("/calendar");
  assert.ok(calendar.receipts.some((e: { kind: string }) => e.kind === "coupon"));
  assert.deepEqual(
    calendar.redemptions.map((e: { date: string; net: string }) => [e.date, e.net]).sort(),
    [
      ["2029-06-30", "1000"],
      [calendar.redemptions.find((e: { net: string }) => e.net === "10000").date, "10000"],
    ].sort(),
  );
  const received = calendar.years.reduce(
    (t: number, y: { total: string }) => t + Number(y.total),
    0,
  );
  assert.ok(Math.abs(received - Number(overview.incomeReceived)) < 0.01, "years add up");
  await page
    .getByRole("region", { name: "Scadenze delle obbligazioni" })
    .getByText("giu 2029")
    .waitFor();

  await page.goto(BASE);
  if (SKIP_BENCHMARK) console.log("SKIPPED: benchmark (onvista answers 429)");
  else await benchmark(page);

  // Latent tax and the cards beside the chart.
  const latent = page.getByRole("region", { name: "Tasse latenti" });
  assert.match(nbsp((await latent.textContent()) ?? ""), /≈ [\d.]+,\d{2} €/);
  const sum = overview.positions.reduce(
    (t: number, p: { latentTax: string }) => t + Number(p.latentTax),
    0,
  );
  assert.ok(Math.abs(sum - Number(overview.latentTax)) < 0.0001);
  await page
    .getByRole("region", { name: "Prossimi incassi" })
    .getByText("Cedola")
    .first()
    .waitFor();
  assert.doesNotMatch(await main(), /NaN|undefined|null/);
}

const hasArea = (a: { byArea: { key: string }[] }, key: string) =>
  a.byArea.some((g) => g.key === key);

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ locale: "it-IT" })).newPage();
  page.setDefaultTimeout(15_000);
  await login(page);
  if (!checkOnly) {
    await page.goto(`${BASE}/portafogli`);
    for (const name of ["Lungo termine", "Reddito"]) {
      await page.getByLabel("Nuovo portafoglio").fill(name);
      await page.getByRole("button", { name: "Crea portafoglio" }).click();
      await page.getByRole("link", { name, exact: true }).first().waitFor();
    }
    const etf = { query: "IE00B4L5Y983", pick: /MSCI World/, portfolio: "Lungo termine" };
    await trade(page, {
      ...etf,
      type: "Acquisto",
      date: "2025-01-10",
      quantity: "10",
      price: "100",
      fees: "5",
    });
    await trade(page, {
      ...etf,
      type: "Acquisto",
      date: "2025-03-05",
      quantity: "5",
      price: "110",
      fees: "5",
    });
    // Selling more than held on that date is refused with an explanation.
    await page.goto(`${BASE}/movimenti/nuovo`);
    await page.getByRole("button", { name: "Vendita", exact: true }).click();
    await page.getByLabel("Titolo", { exact: true }).fill("SWDA");
    await page
      .getByRole("option", { name: /MSCI World/ })
      .first()
      .click({ timeout: 30_000 });
    await page.getByLabel("Data").fill("2025-02-01");
    await page.getByLabel("Quantità").fill("11");
    await page.getByLabel("Prezzo unitario").fill("120");
    await page.getByRole("button", { name: "Salva" }).click();
    await page.getByRole("alert").filter({ hasText: "sotto zero" }).waitFor();
    await trade(page, {
      ...etf,
      type: "Vendita",
      date: "2025-06-02",
      quantity: "6",
      price: "120",
      fees: "5",
    });
    await trade(page, {
      type: "Acquisto",
      query: "IT0005594483",
      pick: /BTP/,
      portfolio: "Reddito",
      date: "2024-06-18",
      quantity: "10.000",
      price: "100",
      accrued: "12,35",
      bond: true,
    });
    await m2(page);
  }
  await verify(page);
  await m3(page);
  await m4(page);
  // Logout returns to the login screen and the session no longer works.
  await page.goto(`${BASE}/impostazioni`);
  const ended = page.waitForResponse((r) => r.url().endsWith("/api/auth/logout"));
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await page.getByRole("button", { name: "Accedi" }).waitFor();
  await ended;
  assert.equal((await page.request.get(`${BASE}/api/auth/me`)).status(), 401);
  await screenshots(browser);
  console.log(checkOnly ? "check: data still there" : "scenario: ok");
} finally {
  await browser.close();
}
