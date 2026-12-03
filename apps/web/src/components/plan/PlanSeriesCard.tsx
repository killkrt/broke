import { dateOf } from "@broke/domain";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { formatAxisEuro, formatDate, formatEuro, formatMonthYear } from "../../format.ts";
import { type Plan, usePlanSeries } from "../../planQueries.ts";
import { ChartFrame, Grid, type Tip } from "../charts/ChartFrame.tsx";
import { type Box, niceTicks, paddedRange } from "../charts/scale.ts";
import { ErrorAlert } from "../ErrorText.tsx";
import { type SeriesPoint, seriesPoints } from "./planCharts.ts";

const num = (v: string | null) => (v === null ? null : Number(v));

/**
 * Value (line with the gain fill) and deposited (steps) by date, then the projected deposits to
 * the target (dashed) and with the budget alone (dotted). The x axis is by date: the days up to
 * today are many, the projection's points one a month.
 */
function SeriesChart(props: {
  points: readonly SeriesPoint[];
  label: string;
  tip: (p: SeriesPoint) => Tip;
}) {
  const id = useId();
  const { points } = props;
  const n = points.length;
  const first = (points[0] as SeriesPoint).day;
  const span = Math.max(1, (points[n - 1] as SeriesPoint).day - first);
  const xAt = (day: number, box: Box) =>
    n <= 1
      ? box.width - box.right
      : box.left + ((day - first) / span) * (box.width - box.left - box.right);
  const xOf = (i: number, box: Box) => xAt((points[i] as SeriesPoint).day, box);
  const indexAt = (x: number, box: Box) => {
    const day = first + ((x - box.left) / (box.width - box.left - box.right)) * span;
    // The nearest point by date: the first at or after it, or the one before.
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((points[mid] as SeriesPoint).day < day) lo = mid + 1;
      else hi = mid;
    }
    const before = points[lo - 1];
    return before && day - before.day < (points[lo] as SeriesPoint).day - day ? lo - 1 : lo;
  };
  const past = points.filter((p) => p.value !== null);
  const future = points.filter((p) => p.target !== null);
  // The projection starts where the deposits are today.
  const today = past.at(-1);

  return (
    <ChartFrame
      label={props.label}
      count={n}
      xOf={xOf}
      indexAt={indexAt}
      tip={(i) => props.tip(points[i] as SeriesPoint)}
    >
      {(box, active) => {
        const [min, max] = paddedRange(
          points.flatMap((p) =>
            [p.value, p.deposited, p.target, p.budget].map(num).filter((v) => v !== null),
          ),
        );
        const bottom = box.height - box.bottom;
        const y = (v: number) => box.top + (1 - (v - min) / (max - min)) * (bottom - box.top);
        const at = (p: SeriesPoint, v: string | null) =>
          `${xAt(p.day, box).toFixed(1)},${y(Number(v)).toFixed(1)}`;
        const line = (list: readonly SeriesPoint[], pick: (p: SeriesPoint) => string | null) =>
          list.map((p, i) => `${i === 0 ? "M" : "L"}${at(p, pick(p))}`).join("");
        const steps = past
          .map((p, i) =>
            i === 0
              ? `M${at(p, p.deposited)}`
              : `L${xAt(p.day, box).toFixed(1)},${y(Number((past[i - 1] as SeriesPoint).deposited)).toFixed(1)}L${at(p, p.deposited)}`,
          )
          .join("");
        const projection = (pick: (p: SeriesPoint) => string | null) =>
          today && future.length > 0
            ? `M${at(today, today.deposited)}${future.map((p) => `L${at(p, pick(p))}`).join("")}`
            : "";
        const ticks = niceTicks(min, max);
        const count = box.width < 480 ? 3 : 5;
        // Distinct days: a series of one day has a single label.
        const labels = [
          ...new Set(
            Array.from({ length: count }, (_, i) => Math.round(first + (i / (count - 1)) * span)),
          ),
        ];
        const shown = active === null ? null : (points[active] as SeriesPoint);
        const shownX = active === null ? 0 : xOf(active, box);
        const dot = (v: string | null, color: string) =>
          v !== null && (
            <circle
              cx={shownX}
              cy={y(Number(v))}
              r="4.5"
              fill={color}
              stroke="var(--surface)"
              strokeWidth="2"
            />
          );
        return (
          <>
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--chart-fill-top)" />
                <stop offset="1" stopColor="var(--chart-fill-top)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <Grid
              box={box}
              ticks={ticks.values}
              y={y}
              format={(v) => formatAxisEuro(v, ticks.step)}
            />
            {past.length > 1 && (
              <path
                d={`${line(past, (p) => p.value)}L${xAt((today as SeriesPoint).day, box)},${bottom}L${xAt(first, box)},${bottom}Z`}
                fill={`url(#${id})`}
              />
            )}
            <path
              d={line(past, (p) => p.value)}
              fill="none"
              stroke="var(--chart-line)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d={steps}
              fill="none"
              stroke="var(--series-1)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              className="plan-projection"
              d={projection((p) => p.target)}
              fill="none"
              stroke="var(--estimate)"
              strokeWidth="1.6"
              strokeDasharray="6 4"
            />
            {future.some((p) => p.budget !== null) && (
              <path
                className="plan-projection-budget"
                d={projection((p) => p.budget)}
                fill="none"
                stroke="var(--estimate)"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeDasharray="0.5 5"
              />
            )}
            {labels.map((day, i) => (
              <text
                key={day}
                x={xAt(day, box)}
                y={box.height - 6}
                fontSize="11"
                fill="var(--text-3)"
                textAnchor={i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle"}
              >
                {formatMonthYear(dateOf(day))}
              </text>
            ))}
            {shown && (
              <>
                <line x1={shownX} x2={shownX} y1={box.top} y2={bottom} stroke="var(--text-3)" />
                {dot(shown.value, "var(--chart-line)")}
                {dot(shown.deposited, "var(--series-1)")}
                {dot(shown.target, "var(--estimate)")}
                {dot(shown.budget, "var(--estimate)")}
              </>
            )}
          </>
        );
      }}
    </ChartFrame>
  );
}

/** "Versato e valore" (design.md "Charts"): from the first linked movement to the target date. */
export function PlanSeriesCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const q = usePlanSeries(plan.id);
  const series = q.data;
  const points = series ? seriesPoints(series) : [];
  const budget = points.some((p) => p.budget !== null);
  const tip = (p: SeriesPoint): Tip =>
    p.value !== null
      ? {
          title: formatEuro(p.value),
          lines: [
            t("plan.series.depositedTip", { amount: formatEuro(p.deposited ?? "0") }),
            formatDate(p.date),
          ],
        }
      : {
          title: `≈ ${formatEuro(p.target ?? "0")}`,
          lines: [
            t("plan.series.projectedTip"),
            ...(p.budget === null
              ? []
              : [t("plan.series.budgetTip", { amount: `≈ ${formatEuro(p.budget)}` })]),
            formatDate(p.date),
          ],
        };

  const body = () => {
    if (q.isError && !series) return <ErrorAlert error={q.error} />;
    if (!series) return <div className="chart-wrap" aria-busy="true" />;
    if (points.length === 0) return <p className="empty muted">{t("plan.series.empty")}</p>;
    return <SeriesChart points={points} label={t("plan.series.title")} tip={tip} />;
  };

  return (
    <section className="card plan-order-5" aria-label={t("plan.series.title")}>
      <div className="card-head">
        <h2>{t("plan.series.title")}</h2>
      </div>
      {body()}
      {points.length > 0 && (
        <div className="legends plan-legends">
          <span className="legend">
            <i style={{ background: "var(--chart-line)" }} />
            {t("plan.value")}
          </span>
          <span className="legend">
            <i style={{ background: "var(--series-1)" }} />
            {t("plan.deposited")}
          </span>
          {points.some((p) => p.target !== null) && (
            <span className="legend">
              <i className="legend-dashed" />
              {t("plan.series.projected")}
            </span>
          )}
          {budget && (
            <span className="legend">
              <i className="legend-dotted" />
              {t("plan.series.budget")}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
