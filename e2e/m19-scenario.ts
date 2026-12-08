// The M19 review scenario, on the review scenario's data: a BTP Valore bought at issue found by its
// placement ISIN (T1); the allocation by class (T4); the card "Composizione" of a security (T5),
// also at iPhone and iPad sizes in WebKit.
//   BASE_URL=... [SHOTS=dir] node e2e/m19-scenario.ts
import assert from "node:assert/strict";
import { type Browser, chromium, type Page, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const SHOTS = process.env.SHOTS ?? "";
const PASSWORD = "password-di-prova";

const get = async (page: Page, path: string) =>
  (await page.request.get(`${BASE}/api${path}`)).json();

type Asset = { id: number; name: string; isins: string[]; priceKey: string | null };

/** T1: the placement ISIN finds the trading listing on MOT and both ISINs stay with it. */
async function placementIsin(page: Page) {
  // The review scenario holds the BTP Valore May 2030 under its trading ISIN: searching the
  // placement one finds it, and it keeps that ISIN too.
  await page.goto(`${BASE}/movimenti/nuovo?tipo=buy`);
  await page.getByLabel(/^Titolo/).fill("IT0005594491");
  await page
    .getByRole("option", { name: /IT0005594483/ })
    .first()
    .waitFor({ timeout: 60_000 });
  const may = ((await get(page, "/assets")) as Asset[]).find((a) =>
    a.isins.includes("IT0005594483"),
  );
  assert.deepEqual(may?.isins, ["IT0005594483", "IT0005594491"]);

  // The October 2032 one is new: the dialog says under which ISIN it was found.
  await page.getByLabel(/^Titolo/).fill("IT0005672016");
  await page
    .getByRole("option", { name: /IT0005672024/ })
    .first()
    .click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog");
  await dialog
    .getByText(
      "Trovato con il suo ISIN di negoziazione IT0005672024: l'ISIN cercato, IT0005672016, resta associato al titolo.",
    )
    .waitFor();
  await dialog.getByLabel("Frequenza cedola").selectOption("2");
  await dialog.getByRole("button", { name: "Crea titolo" }).click();
  await page.getByRole("button", { name: "Cambia" }).waitFor();
  const oct = ((await get(page, "/assets")) as Asset[]).find((a) =>
    a.isins.includes("IT0005672016"),
  );
  assert.equal(oct?.priceKey, "IT0005672024.MOT");
  assert.deepEqual(oct?.isins, ["IT0005672016", "IT0005672024"]);
  console.log("M19 placement ISIN: ok");
}

const CLASSES: Record<string, string> = {
  equity: "Azioni",
  bond: "Obbligazioni",
  commodity: "Commodities",
  crypto: "Cripto",
  cash: "Liquidità",
  other: "Altro",
  unassigned: "Non assegnato",
};

type Group = { key: string; value: string };

/** T4: "Classe" is the first grouping and the default; its groups are the API's, adding up. */
async function byClass(page: Page) {
  // The ETFs' mix arrives in the background after the start, as their countries do.
  let all = await get(page, "/allocation");
  for (let i = 0; i < 24 && all.byClass.some((g: Group) => g.key === "unassigned"); i++) {
    await page.waitForTimeout(5_000);
    all = await get(page, "/allocation");
  }
  assert.ok(
    !all.byClass.some((g: Group) => g.key === "unassigned"),
    "every ETF of the scenario has its mix from the source",
  );
  assert.ok(all.byClass.some((g: Group) => g.key === "equity"));
  assert.ok(all.byClass.some((g: Group) => g.key === "bond"));

  const portfolios = (await get(page, "/portfolios")) as { id: number; name: string }[];
  const reddito = portfolios.find((p) => p.name === "Reddito")?.id;
  assert.ok(reddito);
  for (const query of ["", `?portafoglio=${reddito}`]) {
    const data = await get(page, `/allocation${query ? `?portfolioId=${reddito}` : ""}`);
    const sum = data.byClass.reduce((t: number, g: Group) => t + Number(g.value), 0);
    assert.ok(Math.abs(sum - Number(data.total)) < 0.01, `classes add up to the total ${query}`);
    await page.goto(`${BASE}/allocazione${query}`);
    const region = page.getByRole("region", { name: "Allocazione" });
    const pressed = region.getByRole("button", { name: "Classe", exact: true });
    assert.equal(await pressed.getAttribute("aria-pressed"), "true");
    for (const g of data.byClass as Group[]) {
      await region.locator(".alloc-name", { hasText: CLASSES[g.key] }).first().waitFor();
    }
    await region.getByRole("button", { name: "Cosa significa «Classe»" }).click();
    await page.getByText("Gli ETF sono ripartiti secondo ciò che contengono").waitFor();
    await page.keyboard.press("Escape");
  }
  // The card of the overview follows the same choice.
  await page.goto(BASE);
  const card = page.getByRole("region", { name: "Allocazione" });
  assert.equal(
    await card.getByRole("button", { name: "Classe", exact: true }).getAttribute("aria-pressed"),
    "true",
  );
  console.log("M19 allocation by class: ok");
}

const assetId = async (page: Page, priceKey: string) =>
  ((await get(page, "/assets")) as Asset[]).find((a) => a.priceKey === priceKey)?.id;

/** T5: what an ETF and a bond are made of; the class chosen by hand moves the allocation. */
async function composition(page: Page) {
  const etf = await assetId(page, "SWDA.ETF");
  assert.ok(etf);
  await page.goto(`${BASE}/posizioni/${etf}`);
  const card = page.getByRole("region", { name: "Composizione" });
  await card.getByText(/^Dati al /).waitFor({ timeout: 30_000 });
  await card.getByRole("heading", { name: "Settori" }).waitFor();
  await card.getByText("Tecnologia e telecomunicazioni").waitFor();
  await card.getByText("Da ciò che l'ETF contiene, secondo la fonte.").waitFor();
  await card.getByRole("button", { name: /Nord America/ }).click();
  await card.getByText("Stati Uniti").waitFor();

  const bondOf = async () =>
    Number(
      ((await get(page, "/allocation")).byClass as Group[]).find((g) => g.key === "bond")?.value ??
        0,
    );
  const before = await bondOf();
  await card.getByLabel("Classe nelle tue allocazioni").selectOption({ label: "Obbligazioni" });
  await card.getByText("Scelta da te: vale in ogni tua allocazione.", { exact: false }).waitFor();
  assert.ok((await bondOf()) > before, "the choice moves the allocation");
  await card.getByLabel("Classe nelle tue allocazioni").selectOption({ label: "Automatica" });
  await card.getByText("Da ciò che l'ETF contiene, secondo la fonte.").waitFor();
  assert.equal(await bondOf(), before);

  const bond = await assetId(page, "IT0005594483.MOT");
  assert.ok(bond);
  await page.goto(`${BASE}/posizioni/${bond}`);
  await card.getByText("Dal tipo del titolo.").waitFor();
  await card.locator(".alloc-name", { hasText: "Obbligazioni" }).waitFor();
  await card.getByRole("button", { name: /Europa/ }).click();
  await card.getByText("Italia").waitFor();
  assert.equal(await card.getByRole("heading", { name: "Settori" }).count(), 0);
  console.log("M19 composition: ok");
}

/** T5 at the sizes of the installed app: the card fits the screen. */
async function sizes(browser: Browser) {
  for (const [label, viewport] of [
    ["iphone", { width: 390, height: 844 }],
    ["ipad", { width: 820, height: 1180 }],
  ] as const) {
    const context = await browser.newContext({ locale: "it-IT", viewport, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    await login(page);
    const etf = await assetId(page, "SWDA.ETF");
    await page.goto(`${BASE}/posizioni/${etf}`);
    const card = page.getByRole("region", { name: "Composizione" });
    await card.getByRole("heading", { name: "Settori" }).waitFor();
    await card.scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(overflow <= 0, `${label}: the page does not scroll sideways`);
    const box = await card.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= viewport.width, `${label}: card fits`);
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/m19-composition-${label}.png` });
    await context.close();
  }
  console.log("M19 composition at iPhone and iPad sizes: ok");
}

async function login(page: Page) {
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ locale: "it-IT" });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await login(page);
  await placementIsin(page);
  await byClass(page);
  await composition(page);
  await context.close();
} finally {
  await browser.close();
}
const phone = await webkit.launch();
try {
  await sizes(phone);
} finally {
  await phone.close();
}
