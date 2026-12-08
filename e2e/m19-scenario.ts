// The M19 review scenario, on the review scenario's data: a BTP Valore bought at issue found by its
// placement ISIN (T1); the allocation by class (T4).
//   BASE_URL=... [SHOTS=dir] node e2e/m19-scenario.ts
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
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

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ locale: "it-IT" });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill("anna");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
  await placementIsin(page);
  await byClass(page);
  await context.close();
} finally {
  await browser.close();
}
