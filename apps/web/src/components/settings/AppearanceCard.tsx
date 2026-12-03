import { useTranslation } from "react-i18next";
import { THEMES, useTheme } from "../../theme.ts";
import { Segmented } from "../Segmented.tsx";

/** The theme of this device; kept here, not in the account, and usable offline (D35). */
export function AppearanceCard() {
  const { t } = useTranslation();
  const [theme, setTheme] = useTheme();
  return (
    <section className="card stack">
      <div className="card-head" style={{ margin: 0 }}>
        <h2>{t("settings.appearance")}</h2>
      </div>
      <div className="row">
        <div>{t("settings.theme.label")}</div>
        <div className="spacer" />
        <Segmented
          label={t("settings.theme.label")}
          options={THEMES}
          value={theme}
          text={(o) => t(`settings.theme.${o}`)}
          onChange={setTheme}
        />
      </div>
      <p className="muted">{t("settings.theme.hint")}</p>
    </section>
  );
}
