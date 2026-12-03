import { dec } from "@broke/domain";
import { useTranslation } from "react-i18next";
import {
  formatAxisEuro,
  formatEuro,
  formatMonth,
  formatMonthYear,
  formatQuantity,
} from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { type Plan, type PlanMonth, usePlanMonths } from "../../planQueries.ts";
import { ChartFrame, Grid, type Tip } from "../charts/ChartFrame.tsx";
import { type Box, niceTicks, spread } from "../charts/scale.ts";
import { ErrorAlert } from "../ErrorText.tsx";
import {
  type MonthBar,
  type MonthCell,
  type MonthClass,
  monthBars,
  monthCell,
  monthClasses,
  monthColumns,
} from "./planCharts.ts";

type Security = Plan["securities"][number];

const firstDay = (month: string) => `${month}-01`;

/** "bought / asked" in units, or in euro for a fractional security; bought only before the plan. */
export function cellText(cell: MonthCell | null): string {
  if (!cell) return "—";
  const f = cell.amounts ? formatEuro : formatQuantity;
  return cell.asked === null ? f(cell.bought) : `${f(cell.bought)} / ${f(cell.asked)}`;
}

/** A month's total in euro: bought of asked. */
function totalText(bar: MonthBar): string {
  return bar.asked === null
    ? formatEuro(bar.bought)
    : `${formatEuro(bar.bought)} / ${formatEuro(bar.asked)}`;
}

function Done({ bar }: { bar: MonthBar }) {
  const { t } = useTranslation();
  return bar.fullyBought ? (
    <span className="plan-done" title={t("plan.months.done")}>
      <Icon name="check" />
      <span className="visually-hidden">{t("plan.months.done")}</span>
    </span>
  ) : null;
}

/**
 * For each month two bars side by side, asked (the class colours, light) and bought (solid), each
 * stacked by class; a check above the months fully bought.
 */
function MonthBarsChart(props: {
  bars: readonly MonthBar[];
  label: string;
  tip: (b: MonthBar) => Tip;
}) {
  const { bars } = props;
  const n = bars.length;
  const slot = (box: Box) => (box.width - box.left - box.right) / Math.max(1, n);
  const xOf = (i: number, box: Box) => box.left + (i + 0.5) * slot(box);
  return (
    <ChartFrame
      label={props.label}
      count={n}
      xOf={xOf}
      indexAt={(x, box) => Math.floor((x - box.left) / slot(box))}
      tip={(i) => props.tip(bars[i] as MonthBar)}
    >
      {(box, active) => {
        const top = Math.max(1, ...bars.flatMap((b) => [Number(b.asked ?? 0), Number(b.bought)]));
        const ticks = niceTicks(0, top);
        const max = Math.max(top * 1.15, ticks.values.at(-1) ?? top);
        const bottom = box.height - box.bottom;
        const y = (v: number) => box.top + (1 - v / max) * (bottom - box.top);
        const step = slot(box);
        const group = Math.max(3, Math.min(step * 0.72, step - 2, 56));
        const width = Math.max(1, (group - 2) / 2);
        const stack = (b: MonthBar, i: number, pick: "asked" | "bought", x: number) => {
          let at = 0;
          return b.stacks.map((s) => {
            const v = Number(s[pick] ?? 0);
            if (v <= 0) return null;
            const from = at;
            at += v;
            return (
              <rect
                key={`${i}-${pick}-${s.cls.key}`}
                className={`bar plan-bar-${pick}`}
                x={x}
                width={width}
                y={y(at)}
                height={Math.max(1, y(from) - y(at))}
                fill={s.cls.color}
                fillOpacity={pick === "asked" ? 0.4 : 1}
              />
            );
          });
        };
        return (
          <>
            <Grid
              box={box}
              ticks={ticks.values}
              y={y}
              format={(v) => formatAxisEuro(v, ticks.step)}
            />
            {active !== null && (
              <rect
                x={box.left + active * step}
                y={box.top}
                width={step}
                height={bottom - box.top}
                rx="4"
                fill="var(--surface-2)"
              />
            )}
            {bars.map((b, i) => {
              const center = xOf(i, box);
              const high = Math.max(Number(b.asked ?? 0), Number(b.bought));
              return (
                <g key={b.month}>
                  {b.asked !== null && stack(b, i, "asked", center - width - 1)}
                  {stack(b, i, "bought", b.asked === null ? center - width / 2 : center + 1)}
                  {b.fullyBought && (
                    <path
                      className="plan-bar-done"
                      d={`M${center - 4},${y(high) - 10}l3,3l5,-6`}
                      fill="none"
                      stroke="var(--gain)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}
            <line
              x1={box.left}
              x2={box.width - box.right}
              y1={y(0)}
              y2={y(0)}
              stroke="var(--text-3)"
            />
            {spread(n, box.width < 480 ? 3 : 6).map((i) => (
              <text
                key={i}
                x={xOf(i, box)}
                y={box.height - 6}
                fontSize="11"
                fill="var(--text-3)"
                textAnchor="middle"
              >
                {formatMonthYear(firstDay((bars[i] as MonthBar).month))}
              </text>
            ))}
          </>
        );
      }}
    </ChartFrame>
  );
}

/** Desktop and iPad landscape: months as rows, newest first; securities as columns. */
function MonthsMatrix(props: {
  months: readonly PlanMonth[];
  bars: ReadonlyMap<string, MonthBar>;
  columns: readonly Security[];
  plan: Plan;
}) {
  const { t } = useTranslation();
  const { columns, plan } = props;
  const groups: { classId: number; count: number }[] = [];
  for (const s of columns) {
    const last = groups.at(-1);
    if (last && last.classId === s.classId) last.count++;
    else groups.push({ classId: s.classId, count: 1 });
  }
  const className = (id: number) => plan.classes.find((c) => c.id === id);
  return (
    <div className="plan-months-matrix">
      <table className="plan-months-table num">
        <thead>
          <tr>
            <th rowSpan={2} scope="col">
              {t("plan.months.month")}
            </th>
            {groups.map((g) => (
              <th
                key={g.classId}
                colSpan={g.count}
                scope="colgroup"
                className={className(g.classId)?.retired ? "retired" : undefined}
              >
                {className(g.classId)?.name}
              </th>
            ))}
            <th rowSpan={2} scope="col">
              {t("plan.months.total")}
            </th>
            <th rowSpan={2} scope="col">
              <span className="visually-hidden">{t("plan.months.done")}</span>
            </th>
          </tr>
          <tr>
            {columns.map((s) => (
              <th
                key={s.id}
                scope="col"
                title={s.name}
                className={s.retired ? "retired" : undefined}
              >
                {s.ticker ?? s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.months.map((m) => {
            const bar = props.bars.get(m.month) as MonthBar;
            return (
              <tr key={m.month} className={m.kind === "before" ? "muted" : undefined}>
                <th scope="row">
                  {formatMonth(firstDay(m.month))}
                  {m.kind === "live" && <span className="faint"> · {t("plan.months.live")}</span>}
                </th>
                {columns.map((s) => (
                  <td key={s.id} className={s.retired ? "retired" : undefined}>
                    {cellText(monthCell(m, s))}
                  </td>
                ))}
                <td>{totalText(bar)}</td>
                <td>
                  <Done bar={bar} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** iPhone and iPad portrait: one row per month, opening on its securities. */
function MonthsList(props: {
  months: readonly PlanMonth[];
  bars: ReadonlyMap<string, MonthBar>;
  columns: readonly Security[];
}) {
  const { t } = useTranslation();
  return (
    <div className="plan-months-list">
      {props.months.map((m) => {
        const bar = props.bars.get(m.month) as MonthBar;
        const name = formatMonth(firstDay(m.month));
        return (
          <details key={m.month} className={`plan-month${m.kind === "before" ? " muted" : ""}`}>
            <summary aria-label={t("plan.months.open", { month: name })}>
              <div className="cash-row-head">
                <span className="asset-name">
                  {name}
                  {m.kind === "live" && <span className="faint"> · {t("plan.months.live")}</span>}
                </span>
                <Done bar={bar} />
              </div>
              <span className="faint num">
                {bar.asked === null
                  ? t("plan.months.boughtOnly", { bought: formatEuro(bar.bought) })
                  : t("plan.months.boughtOf", {
                      bought: formatEuro(bar.bought),
                      asked: formatEuro(bar.asked),
                    })}
              </span>
            </summary>
            <div className="plan-securities">
              {props.columns.map((s) => {
                const cell = monthCell(m, s);
                if (!cell) return null;
                return (
                  <div key={s.id} className={`cash-row-head${s.retired ? " retired" : ""}`}>
                    <span>{s.name}</span>
                    <span className="num">{cellText(cell)}</span>
                  </div>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  );
}

/** "Mese per mese" (design.md "Charts"): the bars, then the table of the months. */
export function PlanMonthsCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const q = usePlanMonths(plan.id);
  const months = q.data ?? [];
  const classes: MonthClass[] = monthClasses(plan, months);
  const bars = monthBars(months, classes);
  const byMonth = new Map(bars.map((b) => [b.month, b]));
  // Months before the plan without a buy say nothing in the table; the chart keeps them as time.
  const newest = [...months]
    .reverse()
    .filter((m) => m.kind !== "before" || m.rows.some((r) => dec(r.boughtCost).greaterThan(0)));
  const columns = monthColumns(plan);
  const shown = classes.filter((c) => bars.some((b) => b.stacks.some((s) => s.cls.key === c.key)));

  const tip = (b: MonthBar): Tip => ({
    title: `${formatMonth(firstDay(b.month))}${b.kind === "live" ? ` · ${t("plan.months.live")}` : ""}`,
    lines: [
      b.asked === null
        ? t("plan.months.boughtOnly", { bought: formatEuro(b.bought) })
        : t("plan.months.boughtOf", { bought: formatEuro(b.bought), asked: formatEuro(b.asked) }),
      ...b.stacks.map(
        (s) =>
          `${s.cls.name}: ${
            s.asked === null
              ? formatEuro(s.bought)
              : `${formatEuro(s.bought)} / ${formatEuro(s.asked)}`
          }`,
      ),
      ...(b.fullyBought ? [t("plan.months.done")] : []),
    ],
  });

  const body = () => {
    if (q.isError && !q.data) return <ErrorAlert error={q.error} />;
    if (!q.data) return <div className="chart-wrap" aria-busy="true" />;
    if (months.length === 0) return <p className="empty muted">{t("plan.series.empty")}</p>;
    return (
      <>
        <MonthBarsChart bars={bars} label={t("plan.months.title")} tip={tip} />
        <div className="legends plan-legends">
          {shown.map((c) => (
            <span key={c.key} className={`legend${c.retired ? " retired" : ""}`}>
              <i className="legend-swatch" style={{ background: c.color }} />
              {c.name}
            </span>
          ))}
          <span className="legend faint">
            <i className="legend-asked" />
            {t("plan.months.asked")}
            <i className="legend-bought" />
            {t("plan.months.bought")}
          </span>
        </div>
        <MonthsMatrix months={newest} bars={byMonth} columns={columns} plan={plan} />
        <MonthsList months={newest} bars={byMonth} columns={columns} />
      </>
    );
  };

  return (
    <section className="card plan-order-7" aria-label={t("plan.months.title")}>
      <div className="card-head">
        <h2>{t("plan.months.title")}</h2>
      </div>
      {body()}
    </section>
  );
}
