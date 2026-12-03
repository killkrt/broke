import { usePreference } from "./components/usePreference.ts";

/** The themes one can pick on this device (D35); "system" follows the device's own setting. */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** Read also by public/theme.js, before the page is painted. */
export const THEME_KEY = "broke.theme";

const isTheme = (v: unknown): v is Theme => THEMES.includes(v as Theme);

/** The theme chosen on this device; picking one applies it at once (public/theme.js). */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = usePreference<Theme>(THEME_KEY, "system", isTheme);
  return [
    theme,
    (next) => {
      setTheme(next);
      window.dispatchEvent(new Event("broke-theme"));
    },
  ];
}
