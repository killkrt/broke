// The M5 review scenario, after review-scenario.ts on the same server: a second account imports the
// Directa file of the tests (invented data, real price sources), exports it, and the administrator
// makes a backup; "restore" brings it to another, empty server.
//   BASE_URL=... BACKUP=file node e2e/m5-scenario.ts first|restore
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright";
import { notePdf } from "./note-pdf.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const BACKUP = process.env.BACKUP ?? "";
const PASSWORD = "password-di-prova";
const FILE = "packages/domain/test/fixtures/directa.csv";
const mode = process.argv[2];

async function login(browser: Browser, username: string, password = PASSWORD): Promise<Page> {
  const page = await (await browser.newContext({ locale: "it-IT" })).newPage();
  page.on("pageerror", (e) => {
    throw e;
  });
  await page.goto(BASE);
  await page.getByLabel("Nome utente").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
  return page;
}

async function choose(page: Page) {
  await page.goto(`${BASE}/importa`);
  await page.locator("input[type=file]").setInputFiles(FILE);
  await page.getByText("Riconosciuto: Directa").waitFor();
  await page.getByRole("button", { name: "Avanti" }).click();
}

async function importFile(page: Page) {
  await choose(page);
  const add = page.getByRole("button", { name: /^Aggiungi \d+ titol/ });
  await add.waitFor({ timeout: 90_000 });
  await page.getByText("Cerco i titoli").waitFor({ state: "hidden", timeout: 90_000 });
  await add.click();
  await add.waitFor({ state: "hidden", timeout: 120_000 });
  // Going on now leaves the BTP Valore out: the last step says so and asks before importing.
  await page.getByRole("button", { name: "Avanti" }).click();
  const out = page.getByRole("region", { name: "Cosa resta fuori" });
  await out.getByText("BTP VALORE SC MG30 CUM").waitFor();
  await page.getByRole("button", { name: /^Importa \d+ movimenti$/ }).waitFor();
  if (await page.getByRole("button", { name: /^Importa \d+ movimenti$/ }).isEnabled()) {
    await page.getByRole("button", { name: /^Importa \d+ movimenti$/ }).click();
    const ask = page.locator("dialog[open]");
    await ask.getByText("BTP VALORE SC MG30 CUM").waitFor();
    await ask.getByRole("button", { name: "Annulla" }).click();
  }
  await out.getByRole("button", { name: "Torna ai titoli" }).click();
  // The BTP Valore of 2024, if the other account has not added it: the frequency is asked.
  const complete = page.getByRole("button", { name: "Completa…" });
  if (await complete.count()) {
    await complete.first().click();
    const create = page.getByRole("button", { name: "Crea titolo" });
    await create.click();
    assert.ok(await create.isVisible(), "without the coupon frequency the bond is not created");
    await page.getByLabel("Frequenza cedola").selectOption({ label: "Trimestrale" });
    await create.click();
    await create.waitFor({ state: "hidden" });
  }
  // Its provisional ISIN is recognised by the name.
  await page.getByRole("button", { name: /^È / }).click({ timeout: 30_000 });
  await page.getByText("Tutti i titoli sono riconosciuti").waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "Avanti" }).click();
  const go = page.getByRole("button", { name: /^Importa \d+ movimenti$/ });
  await go.waitFor();
  const count = Number((await go.textContent())?.match(/\d+/)?.[0]);
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.equal(await out.count(), 0, "nothing stays out any more");
  await go.click();
  await page.getByText(`Importati ${count} movimenti`).waitFor({ timeout: 30_000 });
  return count;
}

/** Directa's order notes in PDF: two good ones, one given twice, and a file that is not a note. */
async function importNotes(page: Page) {
  const xeon = notePdf({
    order: "10000000000002",
    isin: "LU0290358497",
    name: "XTRACKERS II EUR OVNI RATE SWA",
    quantity: 6,
    amount: "889,29",
    price: "148,2150",
  });
  const world = notePdf({
    order: "10000000000003",
    isin: "IE00B3YLTY66",
    name: "SPDR MSCI All Country World In",
    quantity: 75,
    amount: "894,00",
    price: "11,9200",
  });
  const file = (name: string, buffer: Buffer) => ({ name, mimeType: "application/pdf", buffer });
  const pick = async (...files: ReturnType<typeof file>[]) => {
    await page.goto(`${BASE}/importa`);
    await page.locator("input[type=file]").setInputFiles(files);
    await page.getByText("Riconosciuto: Directa").waitFor();
  };
  const other = Buffer.from(
    xeon.toString("latin1").replace("Nota Informativa", "Altra Lettera..."),
  );
  await pick(
    file("a.pdf", xeon),
    file("b.pdf", world),
    file("a-copia.pdf", xeon),
    file("altro.pdf", other),
  );
  await page.getByText("2 note informative").waitFor();
  await page.getByText("altro.pdf: non è una nota informativa di Directa.").waitFor();
  assert.equal(await page.getByRole("alert").locator("li").count(), 1);
  await page.getByRole("button", { name: "Avanti" }).click();
  const add = page.getByRole("button", { name: /^Aggiungi \d+ titol/ });
  const known = page.getByText("Tutti i titoli sono riconosciuti");
  await add.or(known).first().waitFor({ timeout: 90_000 });
  if (await add.count()) {
    await page.getByText("Cerco i titoli").waitFor({ state: "hidden", timeout: 90_000 });
    await add.click();
  }
  await known.waitFor({ timeout: 120_000 });
  await page.getByRole("button", { name: "Avanti" }).click();
  await page.getByRole("button", { name: "Importa 2 movimenti" }).click();
  await page.getByText("Importati 2 movimenti").waitFor({ timeout: 30_000 });

  // The same orders later, from Directa's CSV: recognised.
  const header = readFileSync(FILE, "utf8").split("\r\n").slice(0, 10);
  const row =
    "07-10-2026;09-10-2026;Acquisto;XEON;LU0290358497;;XTRACKERS II EUR OVNI RATE SWA;6;-889,29;0;EUR;10000000000002";
  const csv = Buffer.from([...header, row, ""].join("\r\n"));
  await pick({ name: "movimenti.csv", mimeType: "text/csv", buffer: csv });
  await page.getByRole("button", { name: "Avanti" }).click();
  await known.waitFor();
  await page.getByRole("button", { name: "Avanti" }).click();
  await page.getByRole("button", { name: "Già importati (1)" }).waitFor();
  assert.ok(await page.getByRole("button", { name: /^Importa 0/ }).isDisabled());
}

async function first(browser: Browser) {
  const anna = await login(browser, "anna");
  await anna.goto(`${BASE}/impostazioni`);
  const users = anna.locator("#utenti");
  await users.getByRole("button", { name: "Utente" }).click();
  await users.getByLabel("Nome", { exact: true }).fill("Bruno");
  await users.getByLabel("Nome utente").fill("bruno");
  await users.locator("#user-password").fill(PASSWORD);
  await users.getByRole("button", { name: "Crea utente" }).click();
  await users.getByText("bruno · nessun accesso").waitFor();

  const bruno = await login(browser, "bruno");
  assert.equal((await bruno.request.get(`${BASE}/api/admin/users`)).status(), 403);
  assert.equal((await bruno.request.get(`${BASE}/api/admin/backups`)).status(), 403);
  await bruno.goto(`${BASE}/portafogli`);
  await bruno.getByLabel("Nuovo portafoglio").fill("Directa");
  await bruno.getByRole("button", { name: "Crea portafoglio" }).click();
  await bruno.getByText("0 movimenti").waitFor();
  const count = await importFile(bruno);

  // Importing the same file again proposes nothing.
  await choose(bruno);
  await bruno.getByText("Tutti i titoli sono riconosciuti").waitFor();
  await bruno.getByRole("button", { name: "Avanti" }).click();
  await bruno.getByRole("button", { name: `Già importati (${count})` }).waitFor();
  assert.ok(await bruno.getByRole("button", { name: /^Importa 0/ }).isDisabled());

  // The export holds every movement, and the money of the file to the cent.
  await bruno.goto(`${BASE}/movimenti`);
  const [download] = await Promise.all([
    bruno.waitForEvent("download"),
    bruno.getByRole("button", { name: "Esporta CSV" }).click(),
  ]);
  const euro = (s: string | undefined) => Math.round(Number((s ?? "0").replace(",", ".")) * 100);
  const exported = readFileSync(await download.path(), "utf8")
    .trim()
    .split("\r\n");
  assert.equal(exported.length, count + 1);
  const total = exported.slice(1).reduce((a, l) => a + euro(l.split(";")[18]), 0);
  const inFile = readFileSync(FILE, "utf8")
    .split("\r\n")
    .slice(10)
    .filter((l) => l && !l.includes("bonifico"))
    .reduce((a, l) => a + euro(l.split(";")[8]), 0);
  assert.equal(total, inFile);

  await importNotes(bruno);

  await anna.goto(`${BASE}/impostazioni`);
  const backups = anna.locator("#backup");
  await backups.getByRole("button", { name: "Crea ora" }).click();
  await backups.getByText("Manuale").waitFor();
  const [copy] = await Promise.all([
    anna.waitForEvent("download"),
    backups
      .locator(".list-row", { hasText: "Manuale" })
      .getByRole("link", { name: "Scarica" })
      .click(),
  ]);
  await copy.saveAs(BACKUP);
  console.log(`m5: ok (${count} movements imported from CSV, 2 from PDF)`);
}

async function restore(browser: Browser) {
  const admin = await login(browser, "provvisorio");
  await admin.goto(`${BASE}/impostazioni`);
  const backups = admin.locator("#backup");
  await backups
    .locator("input[type=file]")
    .setInputFiles({ name: "x.sqlite", mimeType: "", buffer: Buffer.from("ciao") });
  await backups.getByRole("alert").filter({ hasText: "non è un backup" }).waitFor();
  await backups.locator("input[type=file]").setInputFiles(BACKUP);
  await backups.getByText("File controllato").waitFor();
  await backups
    .locator(".list-row", { hasText: "Caricato" })
    .getByRole("button", { name: "Ripristina" })
    .click();
  await admin.locator("dialog[open]").getByRole("button", { name: "Ripristina" }).click();
  // The server restarts by itself and everyone signs in again.
  await admin.getByLabel("Nome utente").waitFor({ timeout: 30_000 });
  await login(browser, "anna");
  await login(browser, "bruno");
  const old = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "provvisorio", password: PASSWORD }),
  });
  assert.equal(old.status, 401);
  console.log("restore: ok");
}

const browser = await chromium.launch();
try {
  if (mode === "restore") await restore(browser);
  else await first(browser);
} finally {
  await browser.close();
}
