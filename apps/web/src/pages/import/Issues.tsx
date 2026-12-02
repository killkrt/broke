import { useTranslation } from "react-i18next";
import type { ImportPreview } from "../../queries.ts";

const SHOWN = 20;

/** Rows of the file that cannot be read, with the reason. */
export function Issues(props: { issues: ImportPreview["issues"]; count: number }) {
  const { t } = useTranslation();
  if (props.count === 0) return null;
  const shown = props.issues.slice(0, SHOWN);
  return (
    <section className="card stack">
      <h2 className="card-title">{t("import.issuesTitle", { count: props.count })}</h2>
      <ul className="import-issues">
        {shown.map((i) => (
          <li key={`${i.line}${i.code}`}>
            <span className="num">{t("import.issueLine", { line: i.line })}</span>{" "}
            <span className="muted">
              {i.label && `${i.label} · `}
              {t(`import.issues.${i.code}`, { text: i.text })}
            </span>
          </li>
        ))}
      </ul>
      {props.count > shown.length && (
        <span className="faint">{t("import.more", { count: props.count - shown.length })}</span>
      )}
    </section>
  );
}
