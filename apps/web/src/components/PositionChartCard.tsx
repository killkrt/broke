import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  formatBondPrice,
  formatDate,
  formatDayMonth,
  formatMonthYear,
  formatNumber,
  formatPrice,
  formatQuantity,
} from "../format.ts";
import { type PriceChart, type StatsHorizon, usePositionChart } from "../queries.ts";
import { LineChart, type LineMarker } from "./charts/LineChart.tsx";
import { ErrorAlert } from "./ErrorText.tsx";
import { HorizonPicker } from "./HorizonPicker.tsx";

const axisDate = (date: string, length: number) =>
  length <= 100 ? formatDayMonth(date) : formatMonthYear(date);

/**
 * Price and purchases (design.md "Charts"): the price of the security in units of today, the
 * average cost while something is held, and a mark on each trade at its own price.
 */
export function PositionChartCard(props: { assetId: number; portfolioId: number | null }) {
  const { t } = useTranslation();
  const [horizon, setHorizon] = useState<StatsHorizon>({ kind: "max" });
  const q = usePositionChart(props.assetId, props.portfolioId, horizon);
  const chart: PriceChart | null = q.data?.chart ?? null;
  // Before any price there is nothing to draw.
  const points = (chart?.points ?? []).filter((p) => p.price !== null);
  const first = points[0];
  const last = points.at(-1);
  const percent = chart?.unit === "percent";
  // A price, not an amount: as many decimals as it needs (a crypto-asset under a cent).
  const money = (v: string) => (percent ? formatBondPrice(v) : formatPrice(v, "EUR"));
  const indexOf = new Map(points.map((p, i) => [p.date, i]));
  const tradesOn = new Map<string, PriceChart["trades"]>();
  const markers: LineMarker[] = [];
  for (const trade of chart?.trades ?? []) {
    tradesOn.set(trade.date, [...(tradesOn.get(trade.date) ?? []), trade]);
    const index = indexOf.get(trade.date);
    if (index !== undefined) {
      markers.push({ index, y: Number(trade.price), ring: trade.type !== "buy" });
    }
  }
  const label = t("position.chartLabel");
  const hasAverage = points.some((p) => p.average !== null);
  const kinds = new Set((chart?.trades ?? []).map((x) => (x.type === "buy" ? "buy" : "sell")));

  return (
    <section className="card" aria-label={label}>
      <div className="card-head">
        <h2>{t("position.chart")}</h2>
        <div className="spacer" />
        <span className="faint chart-note">
          {percent ? t("position.chartUnitPercent") : t("position.chartUnit")}
        </span>
      </div>
      <HorizonPicker
        value={horizon}
        onChange={setHorizon}
        shown={first && last ? { from: first.date, to: last.date } : null}
      />
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && points.length < 2 && <p className="empty muted">{t("charts.empty")}</p>}
      {points.length > 1 && (
        <div className={q.isPlaceholderData ? "chart-loading" : undefined}>
          <LineChart
            label={label}
            base={null}
            plain
            compare={points.map((p) => (p.average === null ? null : Number(p.average)))}
            markers={markers}
            formatTick={(v, step) =>
              percent
                ? formatNumber(String(v), 0, step < 1 ? 2 : 0)
                : formatNumber(String(v), step < 1 ? 2 : 0, step < 1 ? 2 : 0)
            }
            points={points.map((p) => ({
              y: Number(p.price),
              dashed: p.stale,
              axis: axisDate(p.date, points.length),
              tip: {
                title: money(p.price as string),
                lines: [
                  ...(p.average === null
                    ? []
                    : [t("position.chartAverage", { price: money(p.average) })]),
                  ...(tradesOn.get(p.date) ?? []).map((x) =>
                    t("position.chartTrade", {
                      type: t(`movement.types.${x.type}`),
                      quantity: formatQuantity(x.quantity),
                      price: money(x.price),
                    }),
                  ),
                  formatDate(p.date),
                  ...(p.stale ? [t("position.chartStale")] : []),
                ],
              },
            }))}
          />
        </div>
      )}
      {points.length > 1 && (
        <div className="legends">
          <span className="legend">
            <i style={{ background: "var(--chart-line)" }} />
            {t("position.chartPrice")}
          </span>
          {hasAverage && (
            <span className="legend">
              <i style={{ background: "var(--bench)" }} />
              {t("position.chartAverageLegend")}
            </span>
          )}
          {kinds.has("buy") && (
            <span className="legend">
              <i className="legend-dot" style={{ background: "var(--series-1)" }} />
              {t("position.chartBuys")}
            </span>
          )}
          {kinds.has("sell") && (
            <span className="legend">
              <i className="legend-dot legend-ring" />
              {t("position.chartSells")}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
