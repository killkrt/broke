import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon, type IconName } from "../icons.tsx";
import { TopBar } from "../Shell.tsx";

/** The phone's "Analisi" tab: the pages the sidebar lists on larger screens (design.md). */
export function AnalysisPage() {
  const { t } = useTranslation();
  const pages: { to: string; icon: IconName; label: string; hint: string }[] = [
    { to: "/allocazione", icon: "pie", label: t("nav.allocation"), hint: t("analysis.allocation") },
    {
      to: "/statistiche",
      icon: "stats",
      label: t("nav.statistics"),
      hint: t("analysis.statistics"),
    },
    {
      to: "/calendario",
      icon: "calendar",
      label: t("nav.calendar"),
      hint: t("analysis.calendar"),
    },
    { to: "/tasse", icon: "receipt", label: t("nav.taxes"), hint: t("analysis.taxes") },
  ];
  return (
    <>
      <TopBar title={t("nav.analysis")} />
      <section className="card" aria-label={t("nav.analysis")}>
        <div className="list">
          {pages.map((p) => (
            <Link key={p.to} to={p.to} className="list-row menu-row">
              <Icon name={p.icon} />
              <span style={{ flex: 1 }}>
                <span style={{ display: "block", fontWeight: 500 }}>{p.label}</span>
                <span className="faint" style={{ fontSize: 13 }}>
                  {p.hint}
                </span>
              </span>
              <Icon name="chevron" />
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
