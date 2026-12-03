import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { THEME_KEY } from "../src/theme.ts";

/** public/theme.js (D35) runs before the app: it is tested on stand-ins of the browser's objects. */
const SCRIPT = readFileSync(path.resolve(import.meta.dirname, "../public/theme.js"), "utf8");
const TOKENS = readFileSync(path.resolve(import.meta.dirname, "../src/styles/tokens.css"), "utf8");

function page(stored: string | null, systemLight: boolean) {
  const store = new Map<string, string>(stored === null ? [] : [[THEME_KEY, stored]]);
  const listeners = new Map<string, ((e: { key?: string | null }) => void)[]>();
  const on = (name: string, fn: (e: { key?: string | null }) => void) =>
    listeners.set(name, [...(listeners.get(name) ?? []), fn]);
  const system = { matches: systemLight, addEventListener: on };
  const root = { dataset: {} as Record<string, string> };
  const meta = { content: "", setAttribute: (_: string, v: string) => (meta.content = v) };
  vm.runInNewContext(SCRIPT, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null },
    matchMedia: () => system,
    document: { documentElement: root, querySelectorAll: () => [meta] },
    addEventListener: on,
  });
  return {
    theme: () => root.dataset.theme,
    color: () => meta.content,
    set: (value: string) => store.set(THEME_KEY, value),
    fire: (name: string, e: { key?: string | null } = {}) => {
      for (const fn of listeners.get(name) ?? []) fn(e);
    },
    system,
  };
}

const bg = (selector: string) =>
  TOKENS.slice(TOKENS.indexOf(selector)).match(/--bg: (#[0-9a-f]{6});/)?.[1];

describe("theme of this device", () => {
  it("follows the system when nothing is chosen, or the choice is unknown", () => {
    expect(page(null, true).theme()).toBe("light");
    expect(page(null, false).theme()).toBe("dark");
    expect(page('"system"', true).theme()).toBe("light");
    expect(page("not json", false).theme()).toBe("dark");
    expect(page('"sepia"', true).theme()).toBe("light");
  });

  it("uses the choice whatever the system says", () => {
    expect(page('"light"', false).theme()).toBe("light");
    expect(page('"dark"', true).theme()).toBe("dark");
  });

  it("colours the bar around the page with the theme's bg token", () => {
    expect(page('"light"', false).color()).toBe(bg(':root[data-theme="light"]'));
    expect(page('"dark"', true).color()).toBe(bg("/* Dark"));
  });

  it("changes at once when picked here, in another tab, or by the system", () => {
    const p = page(null, false);
    p.set('"light"');
    p.fire("broke-theme");
    expect(p.theme()).toBe("light");
    p.set('"dark"');
    p.fire("storage", { key: "something-else" });
    expect(p.theme()).toBe("light");
    p.fire("storage", { key: THEME_KEY });
    expect(p.theme()).toBe("dark");
    p.set('"system"');
    p.system.matches = true;
    p.fire("change");
    expect(p.theme()).toBe("light");
  });
});
