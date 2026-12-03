// The M6 review scenario: the installed app (PWA) on the data of the M5 one, at iPhone and iPad
// sizes, in WebKit and Chromium. The server is taken away in both ways it happens: not answering
// (paused, as with the VPN off) and refusing (stopped). Real iOS is checked by the user.
//   BASE_URL=... NAME=container START_NEXT="docker run ..." node e2e/m6-scenario.ts
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { type BrowserContext, chromium, type Page, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:18080";
const NAME = process.env.NAME ?? "broke-e2e";
const START_NEXT = process.env.START_NEXT ?? "";
const PASSWORD = "password-di-prova";
const SIZES = {
  iPhone: { width: 390, height: 844 },
  iPad: { width: 820, height: 1180 },
};

const docker = (command: string) => execSync(`docker ${command} ${NAME}`, { stdio: "ignore" });
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function healthy() {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(`${BASE}/api/system/status`).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return;
    await pause(500);
  }
  throw new Error("the server does not answer");
}

const notice = (page: Page) => page.locator(".notice-bar", { hasText: "Server non raggiungibile" });
const NOTICE = { timeout: 45_000 };

async function open(context: BrowserContext, path = "/"): Promise<Page> {
  const page = await context.newPage();
  page.on("pageerror", (e) => {
    // WebKit reports here the requests killed by leaving the page.
    if (!e.message.includes("access control checks")) throw e;
  });
  await page.goto(BASE + path);
  return page;
}

async function login(page: Page, username: string) {
  await page.getByLabel("Nome utente").fill(username);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.getByRole("heading", { name: "Totale" }).waitFor();
}

/** What is on the device: whose, and how many answers. */
const onDevice = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ user: string | null; keys: string[] }>((resolve, reject) => {
        const request = indexedDB.open("broke", 1);
        request.onerror = () => reject(request.error);
        request.onupgradeneeded = () => {
          request.result.createObjectStore("session");
          request.result.createObjectStore("answers", { keyPath: "id" });
        };
        request.onsuccess = () => {
          const tx = request.result.transaction(["session", "answers"]);
          const session = tx.objectStore("session").get("session");
          const keys = tx.objectStore("answers").getAllKeys();
          tx.oncomplete = () => {
            request.result.close();
            resolve({
              user: session.result?.user.username ?? null,
              keys: keys.result as string[],
            });
          };
        };
      }),
  );

async function until<T>(get: () => Promise<T>, good: (v: T) => boolean, what: string): Promise<T> {
  for (let i = 0; i < 60; i++) {
    const value = await get();
    if (good(value)) return value;
    await pause(500);
  }
  throw new Error(what);
}

/**
 * Everything the app keeps has arrived: each portfolio's statistics (the last thing asked for it)
 * and the record of each of its plans (M15), as the queries' keys write them.
 */
async function stored(page: Page, user: string) {
  const get = async (url: string) => (await page.request.get(`${BASE}/api${url}`)).json();
  const portfolios = (await get("/portfolios")) as { id: number }[];
  const wanted = ['["statistics","total"'];
  for (const p of portfolios) {
    wanted.push(`["statistics",${p.id},`);
    for (const plan of (await get(`/portfolios/${p.id}/plans`)) as { id: number }[]) {
      wanted.push(`["plan",${plan.id},"months"]`);
    }
  }
  return until(
    () => onDevice(page),
    (d) => d.user === user && wanted.every((w) => d.keys.some((k) => k.startsWith(w))),
    `nothing stored for ${user}`,
  );
}
const erased = (page: Page) =>
  until(
    () => onDevice(page),
    (d) => d.user === null && d.keys.length === 0,
    "data left on the device",
  );

async function installable() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ locale: "it-IT" });
  await page.goto(BASE);
  const session = await page.context().newCDPSession(page);
  const { installabilityErrors } = await session.send("Page.getInstallabilityErrors");
  assert.deepEqual(
    // A test browser is a private window, which never installs anything.
    installabilityErrors.filter((e) => e.errorId !== "in-incognito"),
    [],
  );
  const manifest = await (await page.request.get(`${BASE}/manifest.webmanifest`)).json();
  assert.equal(manifest.display, "standalone");
  const touch = await page.locator("link[rel=apple-touch-icon]").getAttribute("href");
  for (const src of [...manifest.icons.map((i: { src: string }) => i.src), touch]) {
    const icon = await page.request.get(BASE + src);
    assert.equal(icon.headers()["content-type"], "image/png", src);
  }
  // In a browser nothing is kept.
  await login(page, "anna");
  await pause(4_000);
  const kept = await page.evaluate(async () => [
    (await navigator.serviceWorker.getRegistrations()).length,
    (await indexedDB.databases()).length,
    (await caches.keys()).length,
  ]);
  assert.deepEqual(kept, [0, 0, 0]);
  await browser.close();
}

async function installed(engine: typeof webkit, size: keyof typeof SIZES, update: boolean) {
  const browser = await engine.launch();
  const context = await browser.newContext({
    locale: "it-IT",
    viewport: SIZES[size],
    hasTouch: true,
  });
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { value: true }),
  );
  let page = await open(context);
  await login(page, "anna");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await stored(page, "anna");
  const value = await page.locator(".value-big").first().textContent();
  const portfolios = (await (await page.request.get(`${BASE}/api/portfolios`)).json()) as {
    id: number;
    name: string;
  }[];

  // Back on screen after a while, the figures are asked for again.
  const visible = (on: boolean) =>
    page.evaluate((shown) => {
      const state = shown ? "visible" : "hidden";
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      Object.defineProperty(document, "hidden", { value: !shown, configurable: true });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    }, on);
  await visible(false);
  const asked = page.waitForRequest((r) => r.url().includes("/api/overview"));
  await visible(true);
  await asked;

  for (const [away, back] of [
    ["pause", "unpause"],
    ["stop -t 1", "start"],
  ] as const) {
    docker(away);
    await page.close();
    page = await open(context);
    await page.locator(".value-big").first().waitFor({ timeout: 5_000 });
    assert.equal(
      await page.locator(".value-big").first().textContent(),
      value,
      "the figures of before",
    );
    await notice(page).getByText("dati del").waitFor(NOTICE);
    // Every page, without having opened it before.
    for (const p of portfolios) {
      await page.goto(`${BASE}/portafogli/${p.id}`);
      await page.getByRole("heading", { name: p.name, exact: true }).waitFor();
      await page.locator(".value-big").first().waitFor();
      await notice(page).waitFor(NOTICE);
      assert.equal(await page.locator(".alert").count(), 0);
    }
    for (const [path, title] of [
      ["/allocazione", "Allocazione"],
      ["/calendario", "Calendario"],
      ["/tasse", "Registro tasse"],
      ["/movimenti", "Movimenti"],
    ] as const) {
      await page.goto(BASE + path);
      await page.getByRole("heading", { name: title }).waitFor();
      await notice(page).waitFor(NOTICE);
      assert.equal(await page.locator(".alert, .main .notice:not(.notice-bar)").count(), 0, path);
    }
    assert.ok(await page.locator(".row-check").first().isDisabled());
    await page.locator("tr.clickable").first().click();
    await page.getByRole("heading", { name: /^Modifica movimento/ }).waitFor();
    assert.ok(await page.getByRole("button", { name: "Salva" }).isDisabled());
    assert.ok(await page.getByRole("button", { name: "Elimina" }).isDisabled());
    await page.getByRole("button", { name: "Indietro" }).click();
    await page.getByRole("heading", { name: "Movimenti", exact: true }).waitFor();

    docker(back);
    await healthy();
    await notice(page).waitFor({ state: "hidden", ...NOTICE });
    await page.waitForFunction(() => !document.querySelector(".row-check:disabled"));
    assert.equal(await page.locator(".alert").count(), 0);
  }

  if (update) {
    // A new version: announced, taken when accepted, and then the one that opens offline.
    execSync(START_NEXT, { stdio: "ignore", shell: "/bin/bash" });
    await healthy();
    await page.goto(BASE);
    await page.getByRole("button", { name: "Aggiorna", exact: true }).waitFor({ timeout: 30_000 });
    assert.equal(await page.title(), "broke");
    await page.getByRole("button", { name: "Aggiorna", exact: true }).click();
    await page.waitForFunction(() => document.title === "broke successivo");
    await page.locator(".value-big").first().waitFor();
    assert.equal(await page.evaluate(async () => (await caches.keys()).length), 1);
    docker("pause");
    await page.close();
    page = await open(context);
    await page.locator(".value-big").first().waitFor({ timeout: 5_000 });
    assert.equal(await page.title(), "broke successivo");
    docker("unpause");
    await healthy();
  }

  // Signing out erases; the next account has only its own.
  await page.goto(`${BASE}/impostazioni`);
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await page.getByLabel("Nome utente").waitFor();
  await erased(page);
  await page.goto(BASE);
  await login(page, "bruno");
  await stored(page, "bruno");
  docker("pause");
  await page.close();
  page = await open(context);
  await notice(page).waitFor(NOTICE);
  await page.goto(`${BASE}/portafogli`);
  await page.locator(".main").getByText("Directa", { exact: true }).waitFor();
  for (const p of portfolios) {
    assert.equal(await page.locator(".main").getByText(p.name, { exact: true }).count(), 0);
  }

  // Signing out without a connection erases too, and stays so when the server is back.
  await page.goto(`${BASE}/impostazioni`);
  await notice(page).waitFor(NOTICE);
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await page.getByLabel("Nome utente").waitFor();
  await erased(page);
  docker("unpause");
  await healthy();
  await page.goto(BASE);
  await page.getByLabel("Nome utente").waitFor();
  assert.equal((await page.request.get(`${BASE}/api/auth/me`)).status(), 401);

  // The connection goes away, and before the app knows it the user signs out and closes it.
  await login(page, "anna");
  await stored(page, "anna");
  await page.goto(`${BASE}/impostazioni`);
  await page.getByRole("button", { name: "Esci", exact: true }).waitFor();
  docker("pause");
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await page.getByLabel("Nome utente").waitFor({ timeout: 3_000 });
  await page.close();
  page = await open(context);
  await page.getByLabel("Nome utente").waitFor({ timeout: 20_000 });
  await erased(page);
  docker("unpause");
  await healthy();
  await page.goto(BASE);
  await page.getByLabel("Nome utente").waitFor();

  // A session the server refuses asks to sign in, and erases.
  await login(page, "anna");
  await stored(page, "anna");
  await context.clearCookies();
  await page.goto(BASE);
  await page.getByLabel("Nome utente").waitFor();
  await erased(page);
  await browser.close();
  console.log(`m6: ok (${engine.name()}, ${size}${update ? ", update" : ""})`);
}

await installable();
await installed(webkit, "iPhone", false);
await installed(chromium, "iPad", false);
await installed(webkit, "iPad", true);
