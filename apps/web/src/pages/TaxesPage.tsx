import { dec, toDecimalString } from "@broke/domain";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { EditLink } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { formatDate, formatEuro } from "../format.ts";
import { type TaxRow, usePortfolios, useTaxes } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

const KINDS = ["capital_gain", "withholding", "stamp_duty", "other"] as const;

/**
 * Tax register (concept "Taxation"): taxes actually paid per year and per kind, withholding on
 * receipts included, with the rows behind each total. A row opens its movement.
 */
export function TaxesPage() {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  const [portfolioId, setPortfolioId] = useState<number | undefined>(undefined);
  const taxes = useTaxes(portfolioId);
  const years = useMemo(
    () => [...new Set((taxes.data ?? []).map((r) => r.date.slice(0, 4)))],
    [taxes.data],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const year = chosen && years.includes(chosen) ? chosen : (years[0] ?? null);
  const rows = (taxes.data ?? []).filter((r) => r.date.slice(0, 4) === year);
  const sum = (list: TaxRow[]) =>
    toDecimalString(list.reduce((s, r) => s.plus(dec(r.amount)), dec("0")));

  return (
    <>
      <TopBar title={t("taxes.title")} />
      <div className="filters">
        <label className="select">
          {t("movements.portfolio")}
          <select
            aria-label={t("movements.portfolio")}
            style={{ border: 0, background: "transparent", fontWeight: 500 }}
            value={portfolioId ?? ""}
            onChange={(e) => setPortfolioId(e.target.value ? Number(e.target.value) : undefined)}
          >
            <option value="">{t("movements.all")}</option>
            {portfolios.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {years.length > 0 && (
          <fieldset
            className="segmented"
            aria-label={t("taxes.year")}
            style={{ border: 0, margin: 0, padding: 0 }}
          >
            {years.map((y) => (
              <button key={y} type="button" aria-pressed={y === year} onClick={() => setChosen(y)}>
                {y}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      <ErrorAlert error={taxes.error} shown={taxes.data !== undefined} />
      {taxes.data?.length === 0 && (
        <section className="card empty">
          <p style={{ margin: 0 }}>{t("taxes.empty")}</p>
          <EditLink to="/movimenti/nuovo?tipo=tax" className="btn btn-primary">
            {t("taxes.add")}
          </EditLink>
        </section>
      )}
      {year && (
        <div className="col">
          <section className="card" aria-label={t("taxes.totals", { year })}>
            <div className="card-head">
              <h2>{t("taxes.totals", { year })}</h2>
            </div>
            <div className="list">
              {KINDS.map((k) => (
                <div key={k} className="summary-row">
                  <span className="muted">{t(`taxes.kinds.${k}`)}</span>
                  <span className="num">{formatEuro(sum(rows.filter((r) => r.kind === k)))}</span>
                </div>
              ))}
              <div className="summary-row total">
                <span>{t("taxes.total")}</span>
                <span className="num">{formatEuro(sum(rows))}</span>
              </div>
            </div>
          </section>
          <section className="card phone-list" aria-label={t("taxes.rows")}>
            <table className="table">
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.source}${r.movementId}`}>
                    <td className="grow" style={{ textAlign: "left" }}>
                      <Link
                        to={`/movimenti/${r.movementId}`}
                        className="asset-name"
                        style={{ display: "block", fontWeight: 500, textDecoration: "none" }}
                      >
                        {r.assetName ?? t(`movement.taxKinds.${r.kind}`)}
                      </Link>
                      <div className="asset-meta">
                        {formatDate(r.date)}
                        {r.assetName && ` · ${t(`taxes.kinds.${r.kind}`)}`}
                        {r.source !== "tax" && ` · ${t(`taxes.on.${r.source}`)}`}
                      </div>
                    </td>
                    <td className="hide-phone">
                      <span className="chip">{r.portfolioName}</span>
                    </td>
                    <td className="num" style={{ fontWeight: 500 }}>
                      {formatEuro(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </>
  );
}
