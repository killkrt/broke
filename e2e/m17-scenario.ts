// The M17 review scenario: the seven charts and statistics added in M17, on the review scenario's
// data (with the cash of M11), at desktop size in Chromium and at iPhone size in WebKit. What the
// pages show is compared with the API; the numbers themselves are the engine's golden examples.
//   BASE_URL=... [SHOTS=dir] node e2e/m17-scenario.ts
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
const euro = (v: string) => euroFormat.format(Number(v));
const decimals = (v: string, places = 2) =>
  new Intl.NumberFormat("it-IT", {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  }).format(Number(v));
/** A flat line has no height, which Playwright calls hidden: being in the page is enough. */
const DRAWN = { state: "attached" } as const;

/** Spaces as the page writes them or as Intl does: the same for a comparison. */
const plain = (s: string | null) => (s ?? "").replace(/\s/g, " ");

const get = async (page: Page, path: string) =>
  (await page.request.get(`${BASE}/api${path}`)).json();

async function open(page: Page, phone: boolean, name: string, heading = name) {
  if (phone && ["Statistiche", "Calendario"].includes(name)) {
    await page.getByRole("link", { name: "Analisi" }).click();
    await page.getByRole("link", { name: new RegExp(name) }).click();
  } else {
    await page.getByRole("link", { name, exact: true }).first().click();
  }
  await page.getByRole("heading", { name: heading, exact: true }).waitFor();
}

/** The last point of a chart, read through the keyboard as a screen reader user would. */
async function lastTip(page: Page, region: string) {
  const chart = page.getByRole("region", { name: region }).getByRole("slider");
  await chart.scrollIntoViewIfNeeded();
  await chart.focus();
  await page.keyboard.press("End");
  return plain(
    await page.getByRole("region", { name: region }).locator(".chart-tip").textContent(),
  );
}

async function run(browser: Browser, viewport: { width: number; height: number }, label: string) {
  const phone = viewport.width < 700;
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
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  page.on("console", (m) => {
    // WebKit: the style Playwright adds to hide the caret in a screenshot is refused by the CSP.
    const shot = SHOTS !== "" && m.text().startsWith("Refused to apply a stylesheet");
    if (m.type() === "error" && !shot) errors.push(m.text());
  });
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/m17-${label}-${name}.png`, fullPage: true });
  };

  // 1. The positions map: one tile per security held, its figures under the map, the way to the
  // position; the choice is kept on the device.
  const positions = page.getByRole("region", { name: "Posizioni", exact: true });
  await positions.getByRole("button", { name: "Mappa" }).click();
  await positions.locator(".posmap").waitFor();
  await positions.getByRole("button", { name: "Max" }).click();
  const map = await get(page, "/positions/map?horizon=max");
  assert.ok(map.cells.length > 0, `${label}: the map has securities`);
  const tiles = positions.locator(".posmap-tile");
  await tiles.first().waitFor();
  assert.equal(await tiles.count(), map.cells.length, `${label}: one tile per security held`);
  const weights = map.cells.reduce((a: number, c: { weight: string }) => a + Number(c.weight), 0);
  assert.ok(Math.abs(weights - 1) < 1e-4, `${label}: the weights add up to 100%`);
  const largest = map.cells[0];
  await tiles.first().focus();
  await positions.locator(".posmap-detail b", { hasText: largest.name }).waitFor();
  assert.ok(
    plain(await positions.locator(".posmap-detail").textContent()).includes(
      plain(euro(largest.value)),
    ),
    `${label}: the value of the largest security under the map`,
  );
  await shot("map");
  await page.reload();
  await page
    .getByRole("region", { name: "Posizioni", exact: true })
    .locator(".posmap-tile")
    .first()
    .waitFor();

  // 1b (M18). The list's horizon: the gain/loss column shows each security's change over 1M, the
  // map's figure; the column (on iPhone, the line under the value) follows; back to Sempre.
  {
    const list = page.getByRole("region", { name: "Posizioni", exact: true });
    await list.getByRole("button", { name: "Lista" }).click();
    await list.getByRole("button", { name: "1M" }).click();
    const month = await get(page, "/positions/map?horizon=1m");
    const first = month.cells[0];
    const row = list.locator("tbody tr", { hasText: first.name });
    const change = euro(String(Math.abs(Number(first.contribution))));
    await page.waitForFunction(
      ([name, text]) =>
        [...document.querySelectorAll("tbody tr")].some(
          (r) =>
            r.textContent?.includes(name) &&
            r.textContent.replace(/\s/g, " ").includes(text.replace(/\s/g, " ")) &&
            !r.closest(".chart-loading"),
        ),
      [first.name, change] as const,
    );
    if (!phone) await list.getByRole("columnheader", { name: "Variazione · 1M" }).waitFor();
    assert.ok(plain(await row.textContent()).includes(plain(change)), `${label}: 1M change`);
    await shot("list-1m");
    await list.getByRole("button", { name: "Sempre" }).click();
    if (!phone) await list.getByRole("columnheader", { name: "Guadagno/perdita" }).waitFor();
    await list.getByRole("button", { name: "Mappa" }).click();
    await list.locator(".posmap-tile").first().waitFor();
    // M18: two of the new charts, for the screenshots; the review scenario checks their numbers.
    const charts = page.getByRole("region", { name: "Grafici" });
    await charts.getByRole("button", { name: "Versato", exact: true }).click();
    await charts.getByRole("slider", { name: "Valore e versato netto nel tempo" }).waitFor();
    await shot("chart-deposited");
    await charts.getByRole("button", { name: "Guadagno", exact: true }).click();
    await charts.getByRole("slider", { name: "Guadagno/perdita sul carico nel tempo" }).waitFor();
    await shot("chart-gain");
    await charts.getByRole("button", { name: "Valore", exact: true }).click();
  }

  // 2. Price and purchases, on the position the largest tile opens.
  await page
    .getByRole("region", { name: "Posizioni", exact: true })
    .locator(".posmap-tile")
    .first()
    .press("Enter");
  await page.getByRole("heading", { name: largest.name, exact: true }).waitFor();
  const chart = (await get(page, `/positions/chart?assetId=${largest.assetId}&horizon=max`)).chart;
  assert.ok(chart && chart.points.length > 1, `${label}: the position has a price chart`);
  const priceCard = page.getByRole("region", { name: /^Prezzo del titolo nel tempo/ });
  await priceCard.locator(".chart-wrap svg path").first().waitFor(DRAWN);
  assert.equal(
    await priceCard.locator("circle.line-marker").count(),
    chart.trades.length,
    `${label}: one mark per trade`,
  );
  assert.ok(chart.trades.length > 0, `${label}: the position has trades`);
  const average = chart.points.at(-1).average;
  if (average !== null) {
    await priceCard.getByText("Prezzo medio di carico").waitFor();
    const tip = await lastTip(
      page,
      "Prezzo del titolo nel tempo, con acquisti, vendite e prezzo medio di carico",
    );
    assert.ok(tip.includes("Prezzo medio"), `${label}: the average cost in the tooltip (${tip})`);
  }
  // A shorter horizon keeps only its own trades.
  const month = (await get(page, `/positions/chart?assetId=${largest.assetId}&horizon=1m`)).chart;
  await priceCard.getByRole("button", { name: "1M" }).click();
  await assert.doesNotReject(async () => {
    await page.waitForFunction(
      ([selector, count]) =>
        document.querySelectorAll(`${selector} circle.line-marker`).length === count,
      ['section[aria-label^="Prezzo del titolo"]', month?.trades.length ?? 0] as const,
    );
  }, `${label}: the trades of the last month alone`);
  await shot("position");

  // Back to the list, as the other scenarios expect it.
  await page.goBack();
  const back = page.getByRole("region", { name: "Posizioni", exact: true });
  await back.getByRole("button", { name: "Lista" }).click();
  await back.locator("table.table tbody tr").first().waitFor();

  // 3. Net worth over time, beside the cash chart.
  await open(page, phone, "Liquidità");
  const worth = (await get(page, "/net-worth/series?horizon=max")).points as {
    date: string;
    investments: string;
    cash: string;
    total: string;
  }[];
  const cash = await get(page, "/cash");
  assert.ok(worth.length > 1, `${label}: net worth series`);
  const today = worth.at(-1);
  assert.ok(today);
  assert.ok(
    Math.abs(Number(today.total) - Number(cash.netWorth)) < 0.011,
    `${label}: the last point is today's net worth (${today.total} / ${cash.netWorth})`,
  );
  assert.ok(
    Math.abs(Number(today.cash) - Number(cash.cash)) < 0.011,
    `${label}: its cash is today's cash`,
  );
  const worthLabel = "Patrimonio nel tempo: investimenti e liquidità";
  await page
    .getByRole("region", { name: worthLabel })
    .locator(".chart-wrap svg path")
    .first()
    .waitFor(DRAWN);
  const worthTip = await lastTip(page, worthLabel);
  assert.ok(
    worthTip.includes(plain(euro(today.total))),
    `${label}: today's net worth in the tooltip (${worthTip})`,
  );
  await shot("net-worth");

  // 4. Receipts by month, the expected yield, the maturities per year.
  await open(page, phone, "Calendario");
  const calendar = await get(page, "/calendar");
  assert.equal(calendar.months.length, 24, `${label}: 24 months`);
  const months = page.getByRole("region", { name: "Entrate per mese" });
  await months
    .getByText(plain(euro(calendar.received)).replace(/ /g, " "))
    .first()
    .waitFor();
  const figures = plain(await months.locator(".cal-figures").textContent());
  assert.ok(
    figures.includes(`≈ ${plain(euro(calendar.expected))}`),
    `${label}: expected in 12 months (${figures})`,
  );
  if (calendar.yieldOnCost !== null) {
    const pct = `${decimals(String(Number(calendar.yieldOnCost) * 100))}%`;
    assert.ok(figures.includes(pct), `${label}: expected yield on cost ${pct} (${figures})`);
  }
  const receipts = calendar.receipts.reduce(
    (a: number, e: { net: string }) => a + Number(e.net),
    0,
  );
  assert.ok(
    Math.abs(receipts - Number(calendar.expected)) < 0.011,
    `${label}: the expected total is the sum of the receipts listed`,
  );
  const parts = calendar.months.flatMap((m: Record<string, string>) =>
    [m.dividends, m.coupons, m.expected].filter((v) => Number(v) > 0),
  );
  if (parts.length > 0) await months.locator("rect.bar").first().waitFor();
  assert.equal(
    await months.locator("rect.bar").count(),
    parts.length,
    `${label}: one piece of bar per amount`,
  );
  const maturities = page.getByRole("region", { name: "Scadenze delle obbligazioni" });
  const ladder = maturities.getByRole("slider");
  if (calendar.redemptions.length > 1) {
    await ladder.waitFor();
    await maturities.locator("rect.bar").first().waitFor();
    assert.equal(
      await maturities.locator("rect.bar").count(),
      calendar.maturities.length,
      `${label}: one bar per year, empty years included`,
    );
  } else {
    assert.equal(await ladder.count(), 0, `${label}: no ladder for one bond`);
  }
  await shot("calendar");

  // 5. Risk, rolling return and correlation in Statistiche.
  await open(page, phone, "Statistiche");
  const st = (await get(page, "/statistics?horizon=max")).statistics;
  assert.ok(st, `${label}: statistics`);
  const risk = page.getByRole("region", { name: "Rischio e rendimento" });
  await risk.waitFor();
  const riskText = plain(await risk.textContent());
  for (const [name, value] of [
    ["Sharpe", st.risk.sharpe],
    ["Sortino", st.risk.sortino],
    ["beta", st.risk.beta],
  ] as const) {
    if (value !== null) {
      assert.ok(riskText.includes(decimals(value)), `${label}: ${name} ${value} (${riskText})`);
    }
  }
  assert.ok(st.risk.riskFreeMean !== null, `${label}: the €STR has been downloaded`);
  assert.ok(st.risk.sharpe !== null, `${label}: a Sharpe ratio on the review data`);
  const rolling = page.getByRole("region", { name: "Rendimento mobile a 12 mesi" });
  if (st.rolling.length > 1) {
    await rolling.locator(".chart-wrap svg path").first().waitFor(DRAWN);
  } else {
    await rolling.getByText("Serve almeno un anno di storia").waitFor();
  }
  const corr = page.getByRole("region", { name: "Correlazione tra titoli" });
  if (st.correlation) {
    const c = st.correlation;
    assert.equal(
      await corr.locator("table.corr tbody tr").count(),
      c.items.length,
      `${label}: one row per security`,
    );
    const shares = c.items.reduce(
      (a: number, i: { riskShare: string | null }) => a + Number(i.riskShare ?? 0),
      0,
    );
    assert.ok(Math.abs(shares - 1) < 1e-4, `${label}: the shares of the risk add up to 100%`);
    for (const [i, row] of c.matrix.entries()) {
      assert.equal(row[i], null, `${label}: nothing on the diagonal`);
      for (const [j, v] of row.entries()) {
        assert.equal(v, c.matrix[j][i], `${label}: the matrix is symmetric`);
        if (v !== null) assert.ok(Math.abs(Number(v)) <= 1, `${label}: a correlation within ±1`);
      }
    }
  } else {
    await corr.getByText("Servono almeno due titoli").waitFor();
  }
  await shot("statistics");

  // A shorter horizon: under 20 market days the ratios say so instead of a number.
  const short = (await get(page, "/statistics?horizon=1m")).statistics;
  await page.getByRole("group", { name: "Orizzonte" }).getByRole("button", { name: "1M" }).click();
  if (short && short.risk.sharpe === null) {
    await risk.getByText("meno di 20 giorni di borsa").first().waitFor();
  }

  assert.deepEqual(errors, [], `${label}: no errors in the page`);
  await context.close();
  console.log(`${label}: the charts of M17 ok`);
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
