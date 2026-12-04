import { useSyncExternalStore } from "react";

/** The themes one can pick on this device (D35); "system" follows the device's own setting. */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** Read also by public/theme.js, before the page is painted. */
export const THEME_KEY = "broke.theme";

/** Sent after a choice is written; public/theme.js applies it, every useTheme re-reads it. */
const CHANGED = "broke-theme";

const isTheme = (v: unknown): v is Theme => THEMES.includes(v as Theme);

function chosen(): Theme {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(THEME_KEY) ?? "null");
    return isTheme(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function onChoice(changed: () => void) {
  addEventListener(CHANGED, changed);
  addEventListener("storage", changed);
  return () => {
    removeEventListener(CHANGED, changed);
    removeEventListener("storage", changed);
  };
}

function choose(theme: Theme) {
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(theme));
  } catch {
    // Storage may be unavailable (private browsing): nothing to remember the choice in.
  }
  dispatchEvent(new Event(CHANGED));
}

/**
 * The theme chosen on this device; picking one applies it at once (public/theme.js). Shared by
 * every component that shows it: Impostazioni and the switch in the top bar stay in step.
 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  return [useSyncExternalStore(onChoice, chosen), choose];
}

type Shown = "light" | "dark";

function onShown(changed: () => void) {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

const shown = (): Shown => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

/** The theme on screen now, whether chosen or the system's (set by public/theme.js). */
export function useShownTheme(): Shown {
  return useSyncExternalStore(onShown, shown);
}
