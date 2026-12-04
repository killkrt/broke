import { dec, toDecimalString } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { CalendarRow } from "../components/CalendarRow.tsx";
import { BarChart } from "../components/charts/BarChart.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { InfoTip } from "../components/InfoTip.tsx";
import { PortfolioSelect, usePortfolioParam } from "../components/PortfolioSelect.tsx";
import {
  formatAxisEuro,
  formatEuro,
  formatMonth,
  formatMonthYear,
  formatPercent,
} from "../format.ts";
import { type Calendar, type CalendarEvent, useCalendar } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

const total = (list: readonly CalendarEvent[]) =>
  toDecimalString(list.reduce((s, e) => s.plus(dec(e.net)), dec("0")));

/** "≈" before any sum that contains an estimate. */
const approx = (list: readonly CalendarEvent[]) => (list.some((e) => e.estimate) ? "≈ " : "");

/** Receipts by month (design.md "Charts"): twelve months received, twelve expected, and the yield. */
function MonthsCard({ data }: { data: Calendar }) {
  const { t } = useTranslation();
  const current = data.today.slice(0, 7);
  return (
    <section className="card" aria-label={t("calendar.months")}>
      <div className="card-head">
        <h2>{t("calendar.months")}</h2>
      </div>
      <div className="stat-figures cal-figures">
        <div>
          <div className="kpi-label">{t("calendar.received12")}</div>
          <div className="kpi-value num">{formatEuro(data.received)}</div>
        </div>
        <div>
          <div className="kpi-label">{t("calendar.expected12")}</div>
          <div className="kpi-value num cal-estimate">≈ {formatEuro(data.expected)}</div>
        </div>
        <div>
          <div className="kpi-label">
            {t("calendar.yield")}{" "}
            <InfoTip label={t("calendar.yield")} text={t("calendar.yieldInfo")} />
          </div>
          <div className="kpi-value num cal-estimate">
            {data.yieldOnCost === null ? "—" : `≈ ${formatPercent(data.yieldOnCost)}`}
          </div>
          {data.yieldOnValue !== null && (
            <div className="kpi-sub num">
              ≈ {t("calendar.yieldOnValue", { pct: formatPercent(data.yieldOnValue) })}
            </div>
          )}
        </div>
      </div>
      <BarChart
        label={t("calendar.monthsLabel")}
        formatTick={formatAxisEuro}
        marked={data.months.findIndex((m) => m.month === current)}
        bars={data.months.map((m) => ({
          key: m.month,
          y: Number(m.dividends) + Number(m.coupons) + Number(m.expected),
          axis: formatMonthYear(`${m.month}-01`),
          stack: [
            { key: "dividends", value: Number(m.dividends), color: "var(--series-1)" },
            { key: "coupons", value: Number(m.coupons), color: "var(--series-5)" },
            {
              key: "expected",
              value: Number(m.expected),
              color: "var(--estimate)",
              estimate: true,
            },
          ],
          tip: {
            title: formatMonth(`${m.month}-01`),
            lines: [
              ...(m.month <= current
                ? [
                    t("calendar.tipDividends", { amount: formatEuro(m.dividends) }),
                    t("calendar.tipCoupons", { amount: formatEuro(m.coupons) }),
                  ]
                : []),
              ...(m.month >= current
                ? [t("calendar.tipExpected", { amount: formatEuro(m.expected) })]
                : []),
            ],
          },
        }))}
      />
      <div className="legends">
        <span className="legend">
          <i style={{ background: "var(--series-1)" }} />
          {t("calendar.dividends")}
        </span>
        <span className="legend">
          <i style={{ background: "var(--series-5)" }} />
          {t("calendar.coupons")}
        </span>
        <span className="legend">
          <i style={{ background: "var(--estimate)" }} />
          {t("calendar.expected")}
        </span>
      </div>
      <p className="faint stat-note">{t("calendar.monthsHint")}</p>
    </section>
  );
}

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
        <div className="col">
          {data.months.length > 0 && <MonthsCard data={data} />}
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
                  <>
                    {data.redemptions.length > 1 && (
                      <BarChart
                        label={t("calendar.maturitiesLabel")}
                        formatTick={formatAxisEuro}
                        bars={data.maturities.map((m) => ({
                          key: String(m.year),
                          y: Number(m.amount),
                          color: "var(--series-1)",
                          axis: String(m.year),
                          tip: {
                            title: formatEuro(m.amount),
                            lines: [
                              t("calendar.maturitiesTip", { count: m.count }),
                              String(m.year),
                            ],
                          },
                        }))}
                      />
                    )}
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
                  </>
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
        </div>
      )}
    </>
  );
}
