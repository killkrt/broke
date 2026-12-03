import { useSyncExternalStore } from "react";
import { installed } from "../installed.ts";

/**
 * Whether the server can be reached, in the installed app; in a browser it is always assumed. With
 * the VPN off the device has a network and requests hang rather than fail, so the browser's own
 * "offline" says little: the server is asked, with a short wait.
 */

const WAIT = 5_000;
/** How often the server is asked while the app is on screen, in ticks of ten seconds. */
const TICK = 10_000;
const TICKS_ONLINE = 3;

let offline = false;
let asking: Promise<boolean> | null = null;
let onBack: () => void = () => {};
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (!installed || next === offline) return;
  offline = next;
  for (const listener of listeners) listener();
  if (!next) onBack();
}

export const isOffline = (): boolean => offline;

export function useOffline(): boolean {
  // The third one for rendering outside a browser (the component tests).
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isOffline,
    isOffline,
  );
}

/** The server has answered. */
export const reached = (): void => set(false);

/** Asks the server. Something else answering in its place (a hotel's Wi-Fi) is not the server. */
export function probe(): Promise<boolean> {
  asking ??= fetch("/api/system/status", { cache: "no-store", signal: AbortSignal.timeout(WAIT) })
    .then((r) => (r.ok ? r.json() : null))
    .then(
      (body: { app?: unknown } | null) => body?.app === "broke",
      () => false,
    )
    .then((ok) => {
      asking = null;
      set(!ok);
      return ok;
    });
  return asking;
}

/** A request got no answer. Suspending the app kills requests too, so it proves nothing alone. */
export function unanswered(): void {
  if (installed) void probe();
}

/** Keeps asking while the app is on screen. `back` runs when the server is reachable again. */
export function watchConnection(back: () => void): void {
  if (!installed) return;
  onBack = back;
  let ticks = 0;
  setInterval(() => {
    ticks += 1;
    if (!document.hidden && (offline || ticks % TICKS_ONLINE === 0)) void probe();
  }, TICK);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void probe();
  });
  window.addEventListener("online", () => void probe());
  window.addEventListener("offline", () => void probe());
  void probe();
}
