import { dec, toDecimalString } from "@broke/domain";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { BarChart } from "../components/charts/BarChart.tsx";
import { LineChart } from "../components/charts/LineChart.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { InfoTip } from "../components/InfoTip.tsx";
import { CustomRange } from "../components/PerformanceCard.tsx";
import { PortfolioSelect, usePortfolioParam } from "../components/PortfolioSelect.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { usePreference } from "../components/usePreference.ts";
import {
  formatAxisEuro,
  formatAxisPercent,
  formatDate,
  formatDateShort,
  formatDayMonth,
  formatEuro,
  formatMonth,
  formatMonthShort,
  formatMonthYear,
  formatNumber,
  formatPercent,
  formatSignedEuro,
  formatSignedPercent,
  isGain,
  todayRome,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import { STATS_HORIZONS, type Statistics, type StatsHorizon, useStatistics } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

const tone = (v: string) => (dec(v).isZero() ? "" : isGain(v) ? "gain" : "loss");

/** The date labels of an axis depend on how long it is. */
const axisDate = (date: string, length: number) =>
  length <= 100 ? formatDayMonth(date) : formatMonthYear(date);

export function StatisticsPage() {
  const { t } = useTranslation();
  const [portfolioId, setPortfolioId] = usePortfolioParam();
  const [horizon, setHorizon] = useState<StatsHorizon>({ kind: "max" });
  const [picking, setPicking] = useState(false);
  const q = useStatistics(portfolioId, horizon);
  const st = q.data?.statistics ?? null;
  const loading = q.isPlaceholderData ? "chart-loading" : undefined;

  return (
    <>
      <TopBar title={t("statistics.title")} />
      <div className="filters">
        <PortfolioSelect value={portfolioId} onChange={setPortfolioId} />
        <Segmented
          label={t("charts.horizon")}
          options={STATS_HORIZONS}
          value={horizon.kind === "custom" ? ("" as (typeof STATS_HORIZONS)[number]) : horizon.kind}
          text={(h) => t(`charts.h.${h}`)}
          onChange={(kind) => {
            setPicking(false);
            setHorizon({ kind });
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
        {st && (
          <span className="faint chart-note">
            {t("charts.period", {
              from: formatDateShort(st.start),
              to: formatDateShort(st.end),
            })}
          </span>
        )}
      </div>
      {picking && (
        <section className="card">
          <CustomRange
            initial={
              horizon.kind === "custom"
                ? { from: horizon.from, to: horizon.to }
                : { from: st?.start ?? "", to: st?.end ?? todayRome() }
            }
            onApply={(from, to) => {
              setPicking(false);
              setHorizon({ kind: "custom", from, to });
            }}
          />
        </section>
      )}
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {!q.data && !q.error && <div className="card" aria-busy="true" style={{ height: 240 }} />}
      {q.data && !st && (
        <section className="card">
          <p className="empty muted">{t("charts.empty")}</p>
        </section>
      )}
      {st && (
        <div className={`grid stats ${loading ?? ""}`}>
          <div className="col">
            <KeyFigures st={st} />
            <YearsCard st={st} />
            <DrawdownCard st={st} />
            <RollingCard st={st} />
            <DepositsCard st={st} />
            <DistributionCard st={st} />
            <CorrelationCard st={st} />
          </div>
          <div className="col">
            <GainCard st={st} />
            <RiskCard st={st} />
            <SecuritiesCard st={st} portfolioId={portfolioId} />
            <CostsCard st={st} />
          </div>
        </div>
      )}
    </>
  );
}

function Figure(props: { label: string; value: string; tone?: string; sub?: string | null }) {
  return (
    <div>
      <div className="kpi-label">{props.label}</div>
      <div className={`kpi-value num ${props.tone ?? ""}`}>{props.value}</div>
      {props.sub && <div className="kpi-sub">{props.sub}</div>}
    </div>
  );
}

function KeyFigures({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const dash = "—";
  const max = st.drawdown.max;
  const month = (m: { month: string } | null) => (m ? formatMonth(`${m.month}-01`) : null);
  return (
    <section className="card" aria-label={t("statistics.keyFigures")}>
      <div className="card-head">
        <h2>{t("statistics.keyFigures")}</h2>
      </div>
      <div className="stat-figures">
        <Figure
          label={t("statistics.netGain")}
          value={formatSignedEuro(st.gain.net)}
          tone={tone(st.gain.net)}
        />
        <Figure
          label={t("statistics.volatility")}
          value={st.volatility ? formatPercent(st.volatility) : dash}
          sub={st.volatility ? t("statistics.perYear") : t("statistics.tooShort")}
        />
        <Figure
          label={t("statistics.maxDrawdown")}
          value={max ? formatSignedPercent(max.depth) : dash}
          tone={max ? "loss" : ""}
          sub={max ? formatDateShort(max.trough) : null}
        />
        <Figure
          label={t("statistics.positiveMonths")}
          value={`${st.positiveMonths.positive} / ${st.positiveMonths.total}`}
        />
        <Figure
          label={t("statistics.bestDay")}
          value={st.bestDay ? formatSignedPercent(st.bestDay.return) : dash}
          tone={st.bestDay ? tone(st.bestDay.return) : ""}
          sub={st.bestDay && formatDateShort(st.bestDay.date)}
        />
        <Figure
          label={t("statistics.worstDay")}
          value={st.worstDay ? formatSignedPercent(st.worstDay.return) : dash}
          tone={st.worstDay ? tone(st.worstDay.return) : ""}
          sub={st.worstDay && formatDateShort(st.worstDay.date)}
        />
        <Figure
          label={t("statistics.bestMonth")}
          value={st.bestMonth ? formatSignedPercent(st.bestMonth.return) : dash}
          tone={st.bestMonth ? tone(st.bestMonth.return) : ""}
          sub={month(st.bestMonth)}
        />
        <Figure
          label={t("statistics.worstMonth")}
          value={st.worstMonth ? formatSignedPercent(st.worstMonth.return) : dash}
          tone={st.worstMonth ? tone(st.worstMonth.return) : ""}
          sub={month(st.worstMonth)}
        />
      </div>
    </section>
  );
}

/** Tint of a heat map cell: stronger with the size of the return, full at ±5%. */
function cellStyle(v: string | null) {
  if (v === null) return undefined;
  const strength = Math.min(1, Math.abs(Number(v)) / 0.05);
  if (strength === 0) return undefined;
  const colour = Number(v) > 0 ? "var(--gain)" : "var(--loss)";
  return {
    background: `color-mix(in srgb, ${colour} ${Math.round(8 + strength * 42)}%, transparent)`,
  };
}

function YearsCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const months = Array.from({ length: 12 }, (_, i) =>
    formatMonthShort(`2001-${String(i + 1).padStart(2, "0")}-01`),
  );
  const years = [...st.years].reverse();
  const pct = (v: string) =>
    formatNumber(toDecimalString(dec(v).times(100).toDecimalPlaces(1)), 1, 1);
  return (
    <section className="card" aria-label={t("statistics.byMonth")}>
      <div className="card-head">
        <h2>{t("statistics.byMonth")}</h2>
        <div className="spacer" />
        <span className="faint chart-note">{t("statistics.wholeHistory")}</span>
      </div>
      <div className="heat-wrap">
        <table className="heat num">
          <thead>
            <tr>
              <th />
              {months.map((m) => (
                <th key={m}>{m}</th>
              ))}
              <th>{t("statistics.year")}</th>
              {st.benchmarkName && <th title={st.benchmarkName}>{t("statistics.bench")}</th>}
            </tr>
          </thead>
          <tbody>
            {years.map((y) => (
              <tr key={y.year}>
                <th scope="row">{y.year}</th>
                {y.months.map((v, i) => (
                  <td
                    key={months[i]}
                    style={cellStyle(v)}
                    title={v === null ? undefined : formatSignedPercent(v)}
                  >
                    {v === null ? "" : pct(v)}
                  </td>
                ))}
                <td className="heat-year" style={cellStyle(y.total)}>
                  {formatSignedPercent(y.total)}
                </td>
                {st.benchmarkName && <BenchCell total={y.total} bench={y.benchmark} />}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="faint stat-note">
        {st.benchmarkName
          ? t("statistics.byMonthHintBench", { name: st.benchmarkName })
          : t("statistics.byMonthHint")}
      </p>
    </section>
  );
}

/** The benchmark's year, and the portfolio's difference from it under. */
function BenchCell(props: { total: string; bench: string | null }) {
  if (props.bench === null) return <td className="heat-bench">—</td>;
  const diff = toDecimalString(dec(props.total).minus(dec(props.bench)));
  return (
    <td className="heat-bench">
      {formatSignedPercent(props.bench)}
      <span className={`heat-diff ${tone(diff)}`}>{formatSignedPercent(diff)}</span>
    </td>
  );
}

function DrawdownCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const { max, points } = st.drawdown;
  return (
    <section className="card" aria-label={t("statistics.drawdown")}>
      <div className="card-head">
        <h2>{t("statistics.drawdown")}</h2>
        <InfoTip label={t("statistics.drawdown")} text={t("statistics.drawdownInfo")} />
        <div className="spacer" />
        <span className="faint chart-note">
          {t("statistics.current", { pct: formatSignedPercent(st.drawdown.current) })}
        </span>
      </div>
      {points.length > 1 ? (
        <LineChart
          label={t("statistics.drawdown")}
          base={0}
          formatTick={formatAxisPercent}
          points={points.map((p) => ({
            y: Number(p.drawdown) * 100,
            axis: axisDate(p.date, points.length),
            tip: { title: formatSignedPercent(p.drawdown), lines: [formatDate(p.date)] },
          }))}
        />
      ) : (
        <p className="empty muted">{t("charts.empty")}</p>
      )}
      <p className="muted stat-note">
        {max
          ? t(max.recovery ? "statistics.maxText" : "statistics.maxTextOpen", {
              pct: formatSignedPercent(max.depth),
              peak: formatDate(max.peak),
              trough: formatDate(max.trough),
              recovery: max.recovery ? formatDate(max.recovery) : "",
            })
          : t("statistics.noDrawdown")}
      </p>
    </section>
  );
}

function RollingCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const points = st.rolling;
  const bench = st.benchmarkName !== null && points.some((p) => p.benchmark !== null);
  return (
    <section className="card" aria-label={t("statistics.rolling")}>
      <div className="card-head">
        <h2>{t("statistics.rolling")}</h2>
        <InfoTip label={t("statistics.rolling")} text={t("statistics.rollingInfo")} />
      </div>
      {points.length > 1 ? (
        <>
          <LineChart
            label={t("statistics.rollingLabel")}
            base={0}
            plain
            compare={
              bench
                ? points.map((p) => (p.benchmark === null ? null : Number(p.benchmark) * 100))
                : null
            }
            formatTick={formatAxisPercent}
            points={points.map((p) => ({
              y: Number(p.return) * 100,
              axis: axisDate(p.date, points.length),
              tip: {
                title: formatSignedPercent(p.return),
                lines: [
                  ...(bench && p.benchmark !== null
                    ? [
                        t("statistics.rollingTipBench", {
                          name: st.benchmarkName,
                          pct: formatSignedPercent(p.benchmark),
                        }),
                      ]
                    : []),
                  formatDate(p.date),
                ],
              },
            }))}
          />
          {bench && (
            <div className="legends">
              <span className="legend">
                <i style={{ background: "var(--chart-line)" }} />
                {t("statistics.portfolio")}
              </span>
              <span className="legend">
                <i style={{ background: "var(--bench)" }} />
                {st.benchmarkName}
              </span>
            </div>
          )}
        </>
      ) : (
        <p className="empty muted">{t("statistics.rollingShort")}</p>
      )}
    </section>
  );
}

function RiskCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const r = st.risk;
  const short = st.marketDays < 20;
  const ratio = (v: string | null) => (v === null ? "—" : formatNumber(v, 2, 2));
  const line = (label: string, value: string, info: string, sub?: string | null) => (
    <div className="summary-row">
      <span className="muted">
        {label}
        <InfoTip label={label} text={info} />
      </span>
      <span className="num stat-risk-value">
        {value}
        {sub && <span className="faint stat-risk-sub">{sub}</span>}
      </span>
    </div>
  );
  // Why a ratio has no value: too few days, or the rate has not arrived yet.
  const why = short
    ? t("statistics.tooShort")
    : r.riskFreeMean === null
      ? t("statistics.noRate")
      : null;
  return (
    <section className="card" aria-label={t("statistics.risk")}>
      <div className="card-head">
        <h2>{t("statistics.risk")}</h2>
      </div>
      <div className="list stat-lines">
        {line(
          t("statistics.sharpe"),
          ratio(r.sharpe),
          t("statistics.sharpeInfo"),
          r.sharpe === null ? why : null,
        )}
        {line(
          t("statistics.sortino"),
          ratio(r.sortino),
          t("statistics.sortinoInfo"),
          r.sortino === null ? why : null,
        )}
        {line(
          t("statistics.riskFree"),
          r.riskFreeMean === null ? "—" : formatPercent(r.riskFreeMean),
          t("statistics.riskFreeInfo"),
          r.riskFreeMean === null ? t("statistics.noRate") : t("statistics.perYear"),
        )}
      </div>
      {st.benchmarkName === null ? (
        <p className="faint stat-note">{t("statistics.noBenchmark")}</p>
      ) : (
        <>
          <h3 className="stat-sub">{t("statistics.vsBenchmark", { name: st.benchmarkName })}</h3>
          <div className="list stat-lines">
            {line(t("statistics.beta"), ratio(r.beta), t("statistics.betaInfo"))}
            {line(
              t("statistics.benchCorrelation"),
              ratio(r.correlation),
              t("statistics.benchCorrelationInfo"),
            )}
          </div>
          {r.beta === null && <p className="faint stat-note">{t("statistics.benchShort")}</p>}
        </>
      )}
    </section>
  );
}

function DepositsCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const { points, bars, unit } = st.deposits;
  const when = (b: { from: string; to: string }) =>
    unit === "year" ? b.from.slice(0, 4) : formatMonth(b.from);
  return (
    <section className="card" aria-label={t("statistics.deposits")}>
      <div className="card-head">
        <h2>{t("statistics.deposits")}</h2>
      </div>
      {points.length > 1 && (
        <LineChart
          label={t("statistics.deposits")}
          base={null}
          compare={points.map((p) => Number(p.netDeposits))}
          formatTick={formatAxisEuro}
          points={points.map((p) => ({
            y: Number(p.value),
            axis: axisDate(p.date, points.length),
            tip: {
              title: formatEuro(p.value),
              lines: [
                t("statistics.netDepositsTip", { amount: formatEuro(p.netDeposits) }),
                formatDate(p.date),
              ],
            },
          }))}
        />
      )}
      <div className="legends">
        <span className="legend">
          <i style={{ background: "var(--chart-line)" }} />
          {t("statistics.value")}
        </span>
        <span className="legend">
          <i style={{ background: "var(--bench)" }} />
          {t("statistics.netDeposits")}
        </span>
      </div>
      <h3 className="stat-sub">{t(`statistics.flowsBy.${unit}`)}</h3>
      <BarChart
        label={t(`statistics.flowsBy.${unit}`)}
        formatTick={(v, step) => formatAxisEuro(v, step, true)}
        bars={bars.map((b) => ({
          key: b.from,
          y: Number(b.net),
          axis: unit === "year" ? b.from.slice(0, 4) : formatMonthYear(b.from),
          tip: {
            title: formatSignedEuro(b.net),
            lines: [
              t("statistics.flowDeposits", { amount: formatEuro(b.deposits) }),
              t("statistics.flowWithdrawals", { amount: formatEuro(b.withdrawals) }),
              t("statistics.flowIncome", { amount: formatEuro(b.income) }),
              when(b),
            ],
          },
        }))}
      />
      <p className="faint stat-note">{t("statistics.depositsHint")}</p>
    </section>
  );
}

const BIN_EDGES = [-3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3];

function DistributionCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const p = (v: number) => `${v > 0 ? "+" : ""}${formatNumber(String(v), 0, 1)}%`;
  const range = (i: number) =>
    i === 0
      ? t("statistics.below", { pct: p(-3) })
      : i === 13
        ? t("statistics.above", { pct: p(3) })
        : t("statistics.between", { from: p(BIN_EDGES[i - 1] ?? 0), to: p(BIN_EDGES[i] ?? 0) });
  return (
    <section className="card" aria-label={t("statistics.distribution")}>
      <div className="card-head">
        <h2>{t("statistics.distribution")}</h2>
        <InfoTip label={t("statistics.distribution")} text={t("statistics.distributionInfo")} />
        <div className="spacer" />
        <span className="faint chart-note">
          {t("statistics.marketDays", { count: st.marketDays })}
        </span>
      </div>
      <BarChart
        label={t("statistics.distribution")}
        formatTick={(v) => formatNumber(String(v), 0, 0)}
        bars={st.distribution.map((count, i) => ({
          key: String(i),
          y: count,
          color: i < 7 ? "var(--loss)" : "var(--gain)",
          axis: i === 0 ? `<${p(-3)}` : i === 13 ? `≥${p(3)}` : p(BIN_EDGES[i - 1] ?? 0),
          tip: { title: t("statistics.days", { count }), lines: [range(i)] },
        }))}
      />
    </section>
  );
}

/** Tint of a correlation: stronger with its size; positive and negative are not gain and loss. */
function correlationStyle(v: string | null) {
  if (v === null) return undefined;
  const strength = Math.min(1, Math.abs(Number(v)));
  if (strength < 0.005) return undefined;
  const colour = Number(v) > 0 ? "var(--bench)" : "var(--estimate)";
  return {
    background: `color-mix(in srgb, ${colour} ${Math.round(6 + strength * 44)}%, var(--surface-2))`,
  };
}

function CorrelationCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const c = st.correlation;
  const short = (i: { name: string; ticker: string | null }) => i.ticker ?? i.name.slice(0, 8);
  const signed = (v: string) => `${Number(v) > 0 ? "+" : ""}${formatNumber(v, 2, 2)}`;
  return (
    <section className="card" aria-label={t("statistics.corr")}>
      <div className="card-head">
        <h2>{t("statistics.corr")}</h2>
        <InfoTip label={t("statistics.corr")} text={t("statistics.corrInfo")} />
        <div className="spacer" />
        {c && (
          <span className="faint chart-note">
            {t("statistics.corrSample", { count: c.days, from: formatDateShort(c.from) })}
          </span>
        )}
      </div>
      {!c ? (
        <p className="empty muted">{t("statistics.corrNone")}</p>
      ) : (
        <>
          <div className="summary-row">
            <span className="muted">{t("statistics.corrAverage")}</span>
            <span className="num">{c.average === null ? "—" : signed(c.average)}</span>
          </div>
          <div className="heat-wrap corr-wrap">
            <table className="heat corr num" aria-label={t("statistics.corrTable")}>
              <thead>
                <tr>
                  <th />
                  {c.items.map((i) => (
                    <th key={i.assetId} scope="col" title={i.name}>
                      {short(i)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.items.map((row, i) => (
                  <tr key={row.assetId}>
                    <th scope="row" title={row.name}>
                      {short(row)}
                    </th>
                    {c.items.map((col, j) => {
                      const v = c.matrix[i]?.[j] ?? null;
                      return (
                        <td
                          key={col.assetId}
                          style={correlationStyle(v)}
                          className={i === j ? "corr-self" : undefined}
                          title={
                            v === null
                              ? undefined
                              : t("statistics.corrPair", {
                                  a: row.name,
                                  b: col.name,
                                  value: signed(v),
                                })
                          }
                        >
                          {v === null ? (i === j ? "" : "—") : signed(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.from > st.start && (
            <p className="faint stat-note">
              {t("statistics.corrFrom", { from: formatDate(c.from) })}
            </p>
          )}
          <h3 className="stat-sub">
            {t("statistics.corrRisk")}
            <InfoTip label={t("statistics.corrRisk")} text={t("statistics.corrRiskInfo")} />
          </h3>
          <div className="legends">
            <span className="legend">
              <i style={{ background: "var(--series-1)" }} />
              {t("statistics.corrWeight")}
            </span>
            <span className="legend">
              <i style={{ background: "var(--series-5)" }} />
              {t("statistics.corrShare")}
            </span>
          </div>
          <div className="list corr-risk">
            {c.items.map((i) => (
              <div key={i.assetId} className="corr-risk-row">
                <div className="summary-row">
                  <span className="corr-risk-name">{i.name}</span>
                  <span className="num corr-risk-figures">
                    {formatPercent(i.weight)}
                    <span className="faint"> · </span>
                    {i.riskShare === null ? "—" : formatPercent(i.riskShare)}
                  </span>
                </div>
                <div className="corr-bars" aria-hidden="true">
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(0, Number(i.weight) * 100))}%`,
                      background: "var(--series-1)",
                    }}
                  />
                  <span
                    style={{
                      width: `${Math.min(100, Math.max(0, Number(i.riskShare ?? 0) * 100))}%`,
                      background: "var(--series-5)",
                    }}
                  />
                </div>
                <div className="faint corr-risk-sub num">
                  {t("statistics.corrVolatility", { pct: formatPercent(i.volatility) })}
                </div>
              </div>
            ))}
          </div>
          {c.leftOut > 0 && (
            <p className="faint stat-note">
              {t("statistics.corrLeftOut", {
                count: c.leftOut,
                covered: formatPercent(c.covered),
              })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function GainCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const g = st.gain;
  const rows = [
    { key: "prices", value: g.prices },
    { key: "fees", value: g.fees },
    { key: "incomeGross", value: g.incomeGross },
    { key: "taxes", value: g.taxes },
  ] as const;
  const scale = Math.max(
    ...[...rows.map((r) => r.value), g.net].map((v) => Math.abs(Number(v))),
    1,
  );
  const bar = (v: string, total = false) => {
    const width = (Math.abs(Number(v)) / scale) * 50;
    const negative = Number(v) < 0;
    return (
      <div className="wf-track" aria-hidden="true">
        <div
          className={`wf-bar ${total ? "wf-total" : negative ? "wf-loss" : "wf-gain"}`}
          style={{ width: `${width}%`, left: negative ? `${50 - width}%` : "50%" }}
        />
      </div>
    );
  };
  return (
    <section className="card" aria-label={t("statistics.gain")}>
      <div className="card-head">
        <h2>{t("statistics.gain")}</h2>
        <InfoTip label={t("statistics.gain")} text={t("statistics.gainInfo")} />
      </div>
      <div className="wf">
        {rows.map((r) => (
          <div key={r.key} className="wf-row">
            <span className="muted">{t(`statistics.wf.${r.key}`)}</span>
            <span className={`num ${tone(r.value)}`}>{formatSignedEuro(r.value)}</span>
            {bar(r.value)}
          </div>
        ))}
        <div className="wf-row wf-sum">
          <span>{t("statistics.wf.net")}</span>
          <span className={`num ${tone(g.net)}`}>{formatSignedEuro(g.net)}</span>
          {bar(g.net, true)}
        </div>
      </div>
      <div className="summary-row stat-split">
        <span className="muted">{t("statistics.realised")}</span>
        <span className={`num ${tone(g.realised)}`}>{formatSignedEuro(g.realised)}</span>
      </div>
      <div className="summary-row stat-split">
        <span className="muted">{t("statistics.latent")}</span>
        <span className={`num ${tone(g.latent)}`}>{formatSignedEuro(g.latent)}</span>
      </div>
    </section>
  );
}

type Sort = "contribution" | "annual" | "twr";
const SORTS = ["contribution", "annual", "twr"] as const;
const isSort = (v: unknown): v is Sort => SORTS.includes(v as Sort);
const SHOWN = 5;

function SecuritiesCard(props: { st: Statistics; portfolioId: number | null }) {
  const { t } = useTranslation();
  const [sort, setSort] = usePreference<Sort>("broke.statistics.sort", "contribution", isSort);
  const [all, setAll] = useState(false);
  const key = (s: Statistics["securities"][number]) =>
    sort === "contribution"
      ? Number(s.contribution)
      : sort === "twr"
        ? Number(s.twr)
        : s.xirr === null
          ? Number.NEGATIVE_INFINITY
          : Number(s.xirr);
  const sorted = [...props.st.securities].sort((a, b) => key(b) - key(a));
  const ranked = sort === "annual" ? sorted.filter((s) => s.xirr !== null) : sorted;
  const short = sort === "annual" ? sorted.filter((s) => s.xirr === null) : [];
  const split = !all && ranked.length > SHOWN * 2;
  const years = (days: number) =>
    days >= 365
      ? t("statistics.heldYears", { n: formatNumber(String(Math.round(days / 36.5) / 10), 0, 1) })
      : t("statistics.heldDays", { count: days });
  const row = (s: Statistics["securities"][number]) => {
    const href = `/posizioni/${s.assetId}${props.portfolioId === null ? "" : `?portafoglio=${props.portfolioId}`}`;
    const headline =
      sort === "contribution"
        ? formatSignedEuro(s.contribution)
        : formatSignedPercent(sort === "twr" ? s.twr : (s.xirr ?? s.twr));
    const value =
      sort === "contribution" ? s.contribution : sort === "twr" ? s.twr : (s.xirr ?? s.twr);
    return (
      <Link key={s.assetId} to={href} className="list-row stat-sec">
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="stat-sec-name">{s.name}</span>
          <span className="faint stat-sec-sub">
            {[
              sort === "contribution" ? null : formatSignedEuro(s.contribution),
              sort === "twr" ? null : `${t("statistics.twr")} ${formatSignedPercent(s.twr)}`,
              sort === "annual"
                ? null
                : s.xirr === null
                  ? t("statistics.underYear")
                  : `${formatSignedPercent(s.xirr)} ${t("statistics.perYearShort")}`,
              years(s.daysHeld),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className={`num ${tone(value)}`}>
          {headline}
          {sort === "annual" && <span className="faint"> {t("statistics.perYearShort")}</span>}
        </span>
      </Link>
    );
  };
  return (
    <section className="card" aria-label={t("statistics.securities")}>
      <div className="card-head">
        <h2>{t("statistics.securities")}</h2>
        <InfoTip label={t("statistics.securities")} text={t("statistics.securitiesInfo")} />
      </div>
      <Segmented
        label={t("statistics.sortBy")}
        options={SORTS}
        value={sort}
        text={(s) => t(`statistics.sort.${s}`)}
        onChange={setSort}
      />
      {props.st.securities.length === 0 ? (
        <p className="empty muted">{t("charts.empty")}</p>
      ) : (
        <div className="list stat-list">
          {split ? (
            <>
              <div className="stat-group muted">{t("statistics.best")}</div>
              {ranked.slice(0, SHOWN).map(row)}
              <div className="stat-group muted">{t("statistics.worst")}</div>
              {ranked.slice(-SHOWN).map(row)}
            </>
          ) : (
            ranked.map(row)
          )}
          {short.length > 0 && (all || !split) && (
            <>
              <div className="stat-group muted">{t("statistics.underYearGroup")}</div>
              {short.map(row)}
            </>
          )}
        </div>
      )}
      {(split || all) && (
        <button type="button" className="btn btn-ghost" onClick={() => setAll(!all)}>
          {all
            ? t("statistics.showBest")
            : t("statistics.showAll", { count: props.st.securities.length })}
        </button>
      )}
    </section>
  );
}

function CostsCard({ st }: { st: Statistics }) {
  const { t } = useTranslation();
  const c = st.concentration;
  const line = (label: string, value: string, info?: string) => (
    <div className="summary-row">
      <span className="muted">
        {label}
        {info && <InfoTip label={label} text={info} />}
      </span>
      <span className="num">{value}</span>
    </div>
  );
  return (
    <section className="card" aria-label={t("statistics.costs")}>
      <div className="card-head">
        <h2>{t("statistics.costs")}</h2>
      </div>
      <div className="list stat-lines">
        {line(t("statistics.fees"), formatEuro(st.fees))}
        {line(
          t("statistics.feeShare"),
          st.feeShare === null ? "—" : formatPercent(st.feeShare),
          t("statistics.feeShareInfo"),
        )}
      </div>
      <h3 className="stat-sub">{t("statistics.concentration")}</h3>
      {c ? (
        <div className="list stat-lines">
          {line(t("statistics.top", { count: 1 }), formatPercent(c.top1))}
          {c.count > 5 && line(t("statistics.top", { count: 5 }), formatPercent(c.top5))}
          {c.count > 10 && line(t("statistics.top", { count: 10 }), formatPercent(c.top10))}
          {line(t("statistics.held"), String(c.count))}
          {line(
            t("statistics.effective"),
            formatNumber(c.effective, 0, 1),
            t("statistics.effectiveInfo"),
          )}
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {t("statistics.nothingHeld")}
        </p>
      )}
      <h3 className="stat-sub">{t("statistics.counts")}</h3>
      <div className="list stat-lines">
        {line(t("statistics.buys"), String(st.counts.buys))}
        {line(t("statistics.sells"), String(st.counts.sells))}
        {line(t("statistics.incomes"), String(st.counts.income))}
        {line(t("statistics.firstMovement"), formatDate(st.counts.firstMovement))}
      </div>
    </section>
  );
}
