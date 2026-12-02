import { useTranslation } from "react-i18next";
import type { ImportPreview } from "../../queries.ts";
import { leftOut } from "./leftOut.ts";

/** What will not be imported, security by security. */
export function ExcludedList({ preview }: { preview: ImportPreview }) {
  const { t } = useTranslation();
  const out = leftOut(preview);
  return (
    <ul className="import-issues">
      {out.securities.map((s) => (
        <li key={s.key}>
          <b>{s.name}</b> · {t("import.movementsFound", { count: s.count })} ·{" "}
          <span className="muted">
            {t(s.byChoice ? "import.excluded.byChoice" : "import.excluded.notChosen")}
          </span>
        </li>
      ))}
      {out.invalid > 0 && <li>{t("import.excluded.invalid", { count: out.invalid })}</li>}
      {out.unreadable > 0 && <li>{t("import.excluded.unreadable", { count: out.unreadable })}</li>}
    </ul>
  );
}
