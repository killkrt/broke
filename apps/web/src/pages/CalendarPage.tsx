import { dec, toDecimalString } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { CalendarRow } from "../components/CalendarRow.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { PortfolioSelect, usePortfolioParam } from "../components/PortfolioSelect.tsx";
import { formatEuro, formatMonth } from "../format.ts";
import { type CalendarEvent, useCalendar } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

const total = (list: readonly CalendarEvent[]) =>
  toDecimalString(list.reduce((s, e) => s.plus(dec(e.net)), dec("0")));

/** "≈" before any sum that contains an estimate. */
const approx = (list: readonly CalendarEvent[]) => (list.some((e) => e.estimate) ? "≈ " : "");

export function CalendarPage() {
  const { t } = useTranslation();
  const [portfolioId, setPortfolioId] = usePortfolioParam();
  const q = useCalendar(portfolioId);
  const data = q.data;
  const months = new Map<string, CalendarEvent[]>();
  for (const e of data?.receipts ?? []) {
    const month = e.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), e]);
  }
  return (
    <>
      <TopBar title={t("calendar.title")} />
      <div className="filters">
        <PortfolioSelect value={portfolioId} onChange={setPortfolioId} />
      </div>
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {data && (
        <div className="grid">
          <section className="card" aria-label={t("calendar.year")}>
            <div className="card-head">
              <h2>{t("calendar.year")}</h2>
              <div className="spacer" />
              {data.receipts.length > 0 && (
                <span className="num" title={t("calendar.total")}>
                  {approx(data.receipts)}
                  {formatEuro(total(data.receipts))}
                </span>
              )}
            </div>
            {data.receipts.length === 0 ? (
              <p className="empty muted">{t("calendar.empty")}</p>
            ) : (
              [...months].map(([month, events]) => (
                <div key={month} className="cal-month">
                  <div className="summary-row">
                    <span className="muted cal-month-name">{formatMonth(`${month}-01`)}</span>
                    <span className="num muted">
                      {approx(events)}
                      {formatEuro(total(events))}
                    </span>
                  </div>
                  <div className="list">
                    {events.map((e) => (
                      <CalendarRow
                        key={`${e.date}${e.kind}${e.assetId}`}
                        event={e}
                        portfolioId={portfolioId}
                      />
                    ))}
                  </div>
                </div>
              ))
            )}
            <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>
              {t("calendar.hint")}
            </p>
          </section>
          <div className="col">
            <section className="card" aria-label={t("calendar.redemptions")}>
              <div className="card-head">
                <h2>{t("calendar.redemptions")}</h2>
              </div>
              {data.redemptions.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  {t("calendar.noRedemptions")}
                </p>
              ) : (
                <div className="list">
                  {data.redemptions.map((e) => (
                    <CalendarRow
                      key={`${e.date}${e.assetId}`}
                      event={e}
                      portfolioId={portfolioId}
                      withYear
                    />
                  ))}
                </div>
              )}
            </section>
            <section className="card" aria-label={t("calendar.received")}>
              <div className="card-head">
                <h2>{t("calendar.received")}</h2>
              </div>
              {data.years.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  {t("calendar.none")}
                </p>
              ) : (
                <>
                  <div className="list">
                    {data.years.map((y) => (
                      <details key={y.year} className="cal-year">
                        <summary className="summary-row">
                          <span>{y.year}</span>
                          <span className="num">{formatEuro(y.total)}</span>
                        </summary>
                        {(["dividends", "coupons", "accrued"] as const).map((k) => (
                          <div key={k} className="summary-row">
                            <span className="muted">{t(`calendar.${k}`)}</span>
                            <span className="num muted">{formatEuro(y[k])}</span>
                          </div>
                        ))}
                      </details>
                    ))}
                  </div>
                  <p className="faint" style={{ fontSize: 13, marginBottom: 0 }}>
                    {t("calendar.receivedHint")}
                  </p>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </>
  );
}
