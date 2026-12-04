import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNetWorthSeries } from "../../cashQueries.ts";
import {
  formatAxisEuro,
  formatDate,
  formatDayMonth,
  formatEuro,
  formatMonthYear,
} from "../../format.ts";
import type { StatsHorizon } from "../../queries.ts";
import { AreaChart } from "../charts/AreaChart.tsx";
import { ErrorAlert } from "../ErrorText.tsx";
import { HorizonPicker } from "../HorizonPicker.tsx";

const axisDate = (date: string, length: number) =>
  length <= 100 ? formatDayMonth(date) : formatMonthYear(date);

/**
 * Net worth over time (design.md "Charts"): investments below, cash above, the top edge their sum.
 * Shown beside the cash chart, so only when the user has a cash account.
 */
export function NetWorthChartCard() {
  const { t } = useTranslation();
  const [horizon, setHorizon] = useState<StatsHorizon>({ kind: "max" });
  const q = useNetWorthSeries(horizon);
  const points = q.data?.points ?? [];
  const first = points[0];
  const last = points.at(-1);
  const label = t("cash.netWorthChartLabel");

  return (
    <section className="card" aria-label={label}>
      <div className="card-head">
        <h2>{t("cash.netWorthChart")}</h2>
      </div>
      <HorizonPicker
        value={horizon}
        onChange={setHorizon}
        shown={first && last ? { from: first.date, to: last.date } : null}
      />
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && points.length === 0 && <p className="empty muted">{t("charts.empty")}</p>}
      {points.length > 0 && (
        <div className={q.isPlaceholderData ? "chart-loading" : undefined}>
          <AreaChart
            label={label}
            colors={["var(--chart-line)", "var(--series-1)"]}
            formatTick={formatAxisEuro}
            points={points.map((p) => ({
              lower: Number(p.investments),
              total: Number(p.total),
              axis: axisDate(p.date, points.length),
              tip: {
                title: formatEuro(p.total),
                lines: [
                  t("cash.netWorthTipInvestments", { amount: formatEuro(p.investments) }),
                  t("cash.netWorthTipCash", { amount: formatEuro(p.cash) }),
                  formatDate(p.date),
                ],
              },
            }))}
          />
        </div>
      )}
      <div className="legends">
        <span className="legend">
          <i style={{ background: "var(--chart-line)" }} />
          {t("cash.investments")}
        </span>
        <span className="legend">
          <i style={{ background: "var(--series-1)" }} />
          {t("cash.title")}
        </span>
      </div>
    </section>
  );
}
