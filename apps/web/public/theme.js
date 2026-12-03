// The theme of this device (D35), set on the root before the page is first painted. A classic
// script of its own because the CSP forbids inline ones and the app's module runs too late.
// Settings writes the choice and sends "broke-theme"; a choice made in another tab arrives as
// "storage"; with no choice the system decides, also when it changes while the app is open.
(() => {
  const KEY = "broke.theme";
  // The `bg` token of each theme (styles/tokens.css): the colour around the page.
  const BG = { dark: "#000000", light: "#f3f3f0" };
  const system = matchMedia("(prefers-color-scheme: light)");

  function chosen() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  }

  function apply() {
    const theme = chosen() ?? (system.matches ? "light" : "dark");
    document.documentElement.dataset.theme = theme;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.setAttribute("content", BG[theme]);
    }
  }

  apply();
  system.addEventListener("change", apply);
  addEventListener("broke-theme", apply);
  addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) apply();
  });
})();
