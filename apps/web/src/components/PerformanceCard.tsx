import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  formatAxisEuro,
  formatAxisPercent,
  formatDate,
  formatDateShort,
  formatDayMonth,
  formatDayTime,
  formatEuro,
  formatMonthYear,
  formatSignedEuro,
  formatSignedPercent,
  formatTime,
  todayRome,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import {
  HORIZONS,
  type HorizonState,
  type Performance,
  useBenchmark,
  usePerformance,
} from "../queries.ts";
import { BenchmarkDialog } from "./BenchmarkDialog.tsx";
import { BarChart } from "./charts/BarChart.tsx";
import { LineChart } from "./charts/LineChart.tsx";
import { ErrorAlert } from "./ErrorText.tsx";
import { Segmented } from "./Segmented.tsx";
import { usePreference } from "./usePreference.ts";

export const CHARTS = ["value", "deposited", "gain", "twr", "bars", "drawdown"] as const;
export type ChartKind = (typeof CHARTS)[number];
/** Charts made of daily points that one day cannot fill: "1G" shows the last month for them. */
const MONTH_ON_DAY: readonly ChartKind[] = ["deposited", "gain", "bars", "drawdown"];
/** The gain chart: on the cost of what is held (as Getquin) or in all, in euro or in percent. */
const GAIN_BASES = ["onCost", "total"] as const;
type GainBasis = (typeof GAIN_BASES)[number];
const GAIN_UNITS = ["eur", "pct"] as const;
type GainUnit = (typeof GAIN_UNITS)[number];
const isBasis = (v: unknown): v is GainBasis => GAIN_BASES.includes(v as GainBasis);
const isUnit = (v: unknown): v is GainUnit => GAIN_UNITS.includes(v as GainUnit);

type Points = Performance["points"];

/** The date labels of an axis depend on how long it is. */
function axisDate(date: string, length: number): string {
  return length <= 100 ? formatDayMonth(date) : formatMonthYear(date);
}

function isWeekend(date: string): boolean {
  return [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
}

export function CustomRange(props: {
  initial: { from: string; to: string };
  onApply: (from: string, to: string) => void;
}) {
  const { t } = useTranslation();
  const [from, setFrom] = useState(props.initial.from);
  const [to, setTo] = useState(props.initial.to);
  const today = todayRome();
  const valid = /^\d{4}-/.test(from) && /^\d{4}-/.test(to) && from < to && to <= today;
  return (
    <form
      className="custom-range"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) props.onApply(from, to);
      }}
    >
      <label>
        <span className="muted">{t("charts.from")}</span>
        <input
          className="input-field"
          type="date"
          value={from}
          max={today}
          onChange={(e) => setFrom(e.target.value)}
        />
      </label>
      <label>
        <span className="muted">{t("charts.to")}</span>
        <input
          className="input-field"
          type="date"
          value={to}
          max={today}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={!valid}>
        {t("charts.apply")}
      </button>
      {from !== "" && to !== "" && !valid && (
        <span className="field-error">{t("charts.invalidRange")}</span>
      )}
    </form>
  );
}

export function PerformanceCard(props: {
  portfolioId: number | null;
  /** Of the portfolio, for the legend. */
  name: string;
  horizon: HorizonState;
  onHorizon: (h: HorizonState) => void;
  chart: ChartKind;
  onChart: (c: ChartKind) => void;
}) {
  const { t } = useTranslation();
  const { horizon, chart } = props;
  const offline = useOffline();
  const [picking, setPicking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [basis, setBasis] = usePreference<GainBasis>("broke.chart.gainBasis", "onCost", isBasis);
  const [unit, setUnit] = usePreference<GainUnit>("broke.chart.gainUnit", "eur", isUnit);
  const benchmark = useBenchmark(props.portfolioId).data?.benchmark ?? null;
  const main = usePerformance(props.portfolioId, horizon);
  // One day has a single bar or point: "1G" shows the days of the last month instead.
  const dayBars = horizon.kind === "1d" && MONTH_ON_DAY.includes(chart);
  const month = usePerformance(props.portfolioId, { kind: "1m" }, dayBars);
  const q = dayBars ? month : main;
  const p = q.data?.performance ?? null;
  const session = main.data?.session ?? null;
  // The line of a benchmark just changed is the old one until the new answer arrives.
  const loaded = main.data?.benchmark ?? null;
  const line = loaded && loaded.assetId === benchmark?.assetId ? loaded : null;
  const percentLine = (points: readonly (string | null)[] | null | undefined) =>
    points?.map((v) => (v === null ? null : Number(v) * 100)) ?? null;
  const compareTip = (v: string | null | undefined) =>
    line && v != null
      ? [t("charts.compareTip", { name: line.name, pct: formatSignedPercent(v) })]
      : [];

  // The gain chart counts from the start of the horizon; before the first movement, from that.
  const fromStart = p !== null && p.points[0]?.date === p.start;

  const staleLine = (since: string | null) =>
    since === null ? [] : [t("charts.stale", { date: formatDateShort(since) })];

  const body = () => {
    if (q.isError && !q.data) return <ErrorAlert error={q.error} />;
    if (!q.data) return <div className="chart-wrap" aria-busy="true" />;
    if (!p) return <p className="empty muted">{t("charts.empty")}</p>;
    switch (chart) {
      case "bars":
        return bars(p);
      case "deposited":
        return deposited(p.points);
      case "gain":
        if (basis === "total") return unit === "eur" ? gain(p.points) : simple(p.points);
        return unit === "eur" ? onCost(p.points) : onCostPct(p.points);
      case "drawdown":
        return drawdown(p.points);
    }
    if (horizon.kind === "1d") return day();
    return chart === "value" ? value(p.points) : twr(p.points);
  };

  const deposited = (points: Points) => (
    <LineChart
      label={t("charts.depositedLabel")}
      base={null}
      compare={points.map((x) => Number(x.deposited))}
      compareSteps
      formatTick={formatAxisEuro}
      points={points.map((x) => ({
        y: Number(x.value),
        dashed: x.staleSince !== null,
        axis: axisDate(x.date, points.length),
        tip: {
          title: formatEuro(x.value),
          lines: [
            t("charts.depositedTip", { amount: formatEuro(x.deposited) }),
            formatDate(x.date),
            ...staleLine(x.staleSince),
          ],
        },
      }))}
    />
  );

  const gain = (points: Points) => (
    <LineChart
      label={t("charts.gainLabel")}
      base={0}
      formatTick={(v, step) => formatAxisEuro(v, step, true)}
      points={points.map((x) => ({
        y: Number(x.gain),
        dashed: x.staleSince !== null,
        axis: axisDate(x.date, points.length),
        tip: {
          title: formatSignedEuro(x.gain),
          lines: [
            ...(x.simple === null
              ? []
              : [
                  t(fromStart ? "charts.onBase" : "charts.onDeposited", {
                    pct: formatSignedPercent(x.simple),
                    base: formatEuro(x.gainBase),
                  }),
                ]),
            formatDate(x.date),
            ...staleLine(x.staleSince),
          ],
        },
      }))}
    />
  );

  const onCost = (points: Points) => (
    <LineChart
      label={t("charts.onCostLabel")}
      base={0}
      formatTick={(v, step) => formatAxisEuro(v, step, true)}
      points={points.map((x) => ({
        y: Number(x.onCost),
        dashed: x.staleSince !== null,
        axis: axisDate(x.date, points.length),
        tip: {
          title: formatSignedEuro(x.onCost),
          lines: [
            x.onCostPercent === null
              ? t("charts.costTip", { cost: formatEuro(x.cost) })
              : t(fromStart ? "charts.onCostTipFrom" : "charts.onCostTip", {
                  pct: formatSignedPercent(x.onCostPercent),
                  cost: formatEuro(x.cost),
                }),
            formatDate(x.date),
            ...staleLine(x.staleSince),
          ],
        },
      }))}
    />
  );

  const onCostPct = (all: Points) => {
    // Nothing held: no percentage.
    const points = all.filter((x) => x.onCostPercent !== null);
    if (points.length === 0) return <p className="empty muted">{t("charts.noOnCost")}</p>;
    return (
      <LineChart
        label={t("charts.onCostPctLabel")}
        base={0}
        formatTick={formatAxisPercent}
        points={points.map((x) => ({
          y: Number(x.onCostPercent) * 100,
          dashed: x.staleSince !== null,
          axis: axisDate(x.date, points.length),
          tip: {
            title: formatSignedPercent(x.onCostPercent ?? "0"),
            lines: [
              t(fromStart ? "charts.onCostTipFrom" : "charts.onCostTip", {
                pct: formatSignedEuro(x.onCost),
                cost: formatEuro(x.cost),
              }),
              formatDate(x.date),
              ...staleLine(x.staleSince),
            ],
          },
        }))}
      />
    );
  };

  const simple = (all: Points) => {
    // No simple return while more was taken out than put in.
    const points = all.filter((x) => x.simple !== null);
    if (points.length === 0) return <p className="empty muted">{t("charts.noSimple")}</p>;
    return (
      <LineChart
        label={t("charts.simpleLabel")}
        base={0}
        formatTick={formatAxisPercent}
        points={points.map((x) => ({
          y: Number(x.simple) * 100,
          dashed: x.staleSince !== null,
          axis: axisDate(x.date, points.length),
          tip: {
            title: formatSignedPercent(x.simple ?? "0"),
            lines: [
              t(fromStart ? "charts.simpleTipFrom" : "charts.simpleTip", {
                gain: formatSignedEuro(x.gain),
                deposited: formatEuro(x.gainBase),
              }),
              formatDate(x.date),
              ...staleLine(x.staleSince),
            ],
          },
        }))}
      />
    );
  };

  const drawdown = (points: Points) => (
    <LineChart
      label={t("charts.drawdownLabel")}
      base={0}
      plain
      formatTick={formatAxisPercent}
      points={points.map((x) => ({
        y: Number(x.drawdown) * 100,
        dashed: x.staleSince !== null,
        axis: axisDate(x.date, points.length),
        tip: {
          title: formatSignedPercent(x.drawdown),
          lines: [formatDate(x.date), ...staleLine(x.staleSince)],
        },
      }))}
    />
  );

  const value = (points: Points) => (
    <LineChart
      label={t("charts.valueLabel")}
      base={Number(points[0]?.value ?? 0)}
      formatTick={formatAxisEuro}
      points={points.map((x) => ({
        y: Number(x.value),
        dashed: x.staleSince !== null,
        axis: axisDate(x.date, points.length),
        tip: {
          title: formatEuro(x.value),
          lines: [formatDate(x.date), ...staleLine(x.staleSince)],
        },
      }))}
    />
  );

  const twr = (points: Points) => (
    <LineChart
      label={t("charts.twrLabel")}
      base={0}
      compare={percentLine(line?.points)}
      formatTick={formatAxisPercent}
      points={points.map((x, i) => ({
        y: Number(x.twr) * 100,
        dashed: x.staleSince !== null,
        axis: axisDate(x.date, points.length),
        tip: {
          title: formatSignedPercent(x.twr),
          lines: [...compareTip(line?.points[i]), formatDate(x.date), ...staleLine(x.staleSince)],
        },
      }))}
    />
  );

  const day = () => {
    if (!session && main.isPlaceholderData) return <div className="chart-wrap" aria-busy="true" />;
    if (!session) return <p className="empty muted">{t("charts.noIntraday")}</p>;
    const percent = chart === "twr";
    const baseline = Number(session.baseline);
    return (
      <LineChart
        label={t(percent ? "charts.twrLabel" : "charts.valueLabel")}
        // Selling most of a holding in the session can push the line below zero: no line then.
        base={percent ? 0 : baseline > 0 ? baseline : null}
        compare={percent ? percentLine(line?.session) : null}
        formatTick={percent ? formatAxisPercent : formatAxisEuro}
        points={session.points.map((x, i) => ({
          y: percent ? Number(x.twr) * 100 : Number(x.value),
          axis: formatTime(x.at),
          tip: {
            title: percent ? formatSignedPercent(x.twr) : formatEuro(x.value),
            lines: [...(percent ? compareTip(line?.session?.[i]) : []), formatDayTime(x.at)],
          },
        }))}
      />
    );
  };

  const bars = (perf: Performance) => {
    // Markets are closed at weekends: an empty bar there would only be a hole in the chart.
    const list =
      perf.barUnit === "day"
        ? perf.bars.filter((b) => Number(b.change) !== 0 || !isWeekend(b.from))
        : perf.bars;
    const when = (b: { from: string; to: string }) =>
      b.from === b.to
        ? formatDate(b.from)
        : t("charts.period", { from: formatDateShort(b.from), to: formatDateShort(b.to) });
    return (
      <BarChart
        label={t("charts.barsLabel")}
        formatTick={(v, step) => formatAxisEuro(v, step, true)}
        bars={list.map((b) => ({
          key: b.from,
          y: Number(b.change),
          axis: perf.barUnit === "month" ? formatMonthYear(b.from) : formatDayMonth(b.from),
          tip: { title: formatSignedEuro(b.change), lines: [when(b)] },
        }))}
      />
    );
  };

  const note =
    chart === "bars"
      ? dayBars
        ? t("charts.barsLastMonth")
        : p && t(`charts.barsBy.${p.barUnit}`)
      : dayBars
        ? t("charts.lastMonth")
        : horizon.kind === "1d" && session
          ? t("charts.session", { date: formatDate(session.date) })
          : horizon.kind === "custom"
            ? t("charts.period", {
                from: formatDateShort(horizon.from),
                to: formatDateShort(horizon.to),
              })
            : null;

  return (
    <section className="card" aria-label={t("charts.title")}>
      <div className="card-head chart-head">
        <Segmented
          label={t("charts.kind")}
          options={CHARTS}
          value={chart}
          text={(c) => t(`charts.${c}`)}
          hint={(c) => t(`charts.hint.${c}`)}
          onChange={props.onChart}
        />
        <div className="spacer" />
        {note && <span className="faint chart-note">{note}</span>}
        <button
          type="button"
          className="btn btn-ghost bench-btn"
          aria-haspopup="dialog"
          title={t(offline ? "connection.readOnly" : "benchmark.title")}
          disabled={offline}
          onClick={() => setChoosing(true)}
        >
          <Icon name={benchmark ? "bench" : "plus"} />
          <span>{benchmark?.name ?? t("benchmark.compare")}</span>
        </button>
      </div>
      {chart === "gain" && (
        <div className="filters">
          <Segmented
            label={t("charts.gainBasis")}
            options={GAIN_BASES}
            value={basis}
            text={(b) => t(b === "onCost" ? "charts.onCostBasis" : "charts.totalBasis")}
            hint={(b) => t(`charts.hint.${b}`)}
            onChange={setBasis}
          />
          <Segmented
            label={t("charts.gainUnit")}
            options={GAIN_UNITS}
            value={unit}
            text={(u) => (u === "eur" ? "€" : "%")}
            hint={(u) => t(`charts.hint.${u}`)}
            onChange={setUnit}
          />
        </div>
      )}
      <div className={q.isPlaceholderData ? "chart-loading" : undefined}>{body()}</div>
      <div className="chart-foot">
        <Segmented
          label={t("charts.horizon")}
          options={HORIZONS}
          value={horizon.kind === "custom" ? ("" as (typeof HORIZONS)[number]) : horizon.kind}
          text={(h) => t(`charts.h.${h}`)}
          onChange={(kind) => {
            setPicking(false);
            props.onHorizon({ kind });
          }}
        >
          <button
            type="button"
            className="calendar-btn"
            aria-pressed={horizon.kind === "custom"}
            aria-expanded={picking}
            aria-label={t("charts.custom")}
            title={t("charts.custom")}
            onClick={() => setPicking(!picking)}
          >
            <Icon name="calendar" />
          </button>
        </Segmented>
        {chart === "deposited" && p && (
          <div className="legends">
            <span className="legend">
              <i style={{ background: "var(--chart-line)" }} />
              {t("charts.value")} <b className="num">{formatEuro(p.endValue)}</b>
            </span>
            <span className="legend">
              <i style={{ background: "var(--series-1)" }} />
              {t("charts.depositedNet")}{" "}
              <b className="num">{formatEuro(p.points.at(-1)?.deposited ?? "0")}</b>
            </span>
          </div>
        )}
        {chart === "twr" && benchmark && p && (
          <div className="legends">
            <span className="legend">
              <i style={{ background: "var(--chart-line)" }} />
              {props.name} <b className="num">{formatSignedPercent(p.twr)}</b>
            </span>
            <span className="legend">
              <i style={{ background: "var(--bench)" }} />
              {benchmark.name}{" "}
              {line ? (
                <>
                  <b className="num">{formatSignedPercent(line.twr)}</b>
                  {line.since > p.start && (
                    <span className="faint">
                      {t("benchmark.since", { date: formatDateShort(line.since) })}
                    </span>
                  )}
                </>
              ) : (
                <span className="faint">
                  {t(main.isFetching ? "benchmark.loading" : "benchmark.noPrices")}
                </span>
              )}
            </span>
          </div>
        )}
      </div>
      {choosing && (
        <BenchmarkDialog
          portfolioId={props.portfolioId}
          name={props.name}
          current={benchmark}
          onClose={() => setChoosing(false)}
          onChosen={() => {
            setChoosing(false);
            props.onChart("twr");
          }}
        />
      )}
      {picking && (
        <CustomRange
          initial={
            horizon.kind === "custom"
              ? { from: horizon.from, to: horizon.to }
              : { from: p?.start ?? "", to: p?.end ?? todayRome() }
          }
          onApply={(from, to) => {
            setPicking(false);
            props.onHorizon({ kind: "custom", from, to });
          }}
        />
      )}
      {main.isError && main.data && <ErrorAlert error={main.error} shown />}
    </section>
  );
}
