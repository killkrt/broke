import { useSyncExternalStore } from "react";
import { installed } from "./installed.ts";
import { probe } from "./offline/connection.ts";
import { erase } from "./offline/store.ts";

/** Minutes between two looks for a new version while the app stays open. */
const CHECK_EVERY = 60;

let waiting: ServiceWorker | null = null;
const listeners = new Set<() => void>();

function setWaiting(worker: ServiceWorker | null): void {
  waiting = worker;
  for (const listener of listeners) listener();
}

/** Keeps the app's files on the device, only in the installed app (D28). */
export async function startWorker(): Promise<void> {
  if (!installed || !("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  const registration = await navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .catch(() => null);
  if (!registration) return;

  // The first version has nothing to replace.
  const look = () => {
    if (navigator.serviceWorker.controller) setWaiting(registration.waiting);
  };
  look();
  registration.addEventListener("updatefound", () => {
    registration.installing?.addEventListener("statechange", look);
  });

  let checkedAt = Date.now();
  const check = () => {
    if (document.hidden || Date.now() - checkedAt < CHECK_EVERY * 60_000) return;
    checkedAt = Date.now();
    // The server may be unreachable: next time.
    registration.update().catch(() => {});
  };
  document.addEventListener("visibilitychange", check);
  setInterval(check, 60_000);
}

/** Whether a newer version is ready on the device. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => waiting !== null,
  );
}

/** Goes to the new version; the page starts again on its files. */
export function applyUpdate(): void {
  if (!waiting) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), {
    once: true,
  });
  waiting.postMessage("activate");
}

/** Without a connection there would be nothing to load in a browser. */
export async function reloadIfReachable(): Promise<void> {
  if (await probe()) window.location.reload();
}

/**
 * Starts again after a failure: from the server's files and figures, in case it is the ones on the
 * device that do not work any more. Without a connection they are all there is.
 */
export async function startOver(): Promise<void> {
  if (await probe()) {
    await erase();
    if ("serviceWorker" in navigator) {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    }
  }
  window.location.assign("/");
}
