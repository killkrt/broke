/**
 * Service worker of the installed app (D28): the built files of one version, so the app opens
 * without a connection. It never touches the API: figures are kept by the page, per account, where
 * signing out can erase them.
 */

/** Written by the build (pwa.ts): every file of this version with its hash. */
declare const FILES: readonly { readonly url: string; readonly integrity: string }[];
declare const VERSION: string;

const worker = self as unknown as ServiceWorkerGlobalScope;
const PREFIX = "broke-";
const CACHE = PREFIX + VERSION;
const KNOWN = new Set(FILES.map((f) => f.url));

/** All the files or none. The hash refuses a file of another version, if the server changes now. */
async function install(): Promise<void> {
  const cache = await caches.open(CACHE);
  try {
    await Promise.all(
      FILES.map(async ({ url, integrity }) => {
        const response = await fetch(url, { integrity, cache: "no-cache" });
        if (!response.ok || response.redirected) throw new Error(`${url}: ${response.status}`);
        await cache.put(url, response);
      }),
    );
  } catch (e) {
    await caches.delete(CACHE);
    throw e;
  }
}

async function removeOthers(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(
    names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)),
  );
}

/** The file of this version, or the server when the browser has thrown the copy away. */
async function answer(url: string, request: Request): Promise<Response> {
  try {
    const cache = await caches.open(CACHE);
    const found = await cache.match(url);
    if (found) return found;
  } catch {
    // Storage that fails must not keep anyone from the server.
  }
  return fetch(request);
}

worker.addEventListener("install", (event) => event.waitUntil(install()));
worker.addEventListener("activate", (event) => event.waitUntil(removeOthers()));

// A new version waits until the user accepts it or the app is opened again.
worker.addEventListener("message", (event) => {
  if (event.data === "activate") void worker.skipWaiting();
});

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== worker.location.origin) return;
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return;
  if (KNOWN.has(url.pathname)) event.respondWith(answer(url.pathname, request));
  // The pages of the app are all the same file (as on the server, app.ts).
  else if (request.mode === "navigate" && !url.pathname.split("/").at(-1)?.includes(".")) {
    event.respondWith(answer("/", request));
  }
});
