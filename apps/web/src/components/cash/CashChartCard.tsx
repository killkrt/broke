import { useState } from "react";
import { useTranslation } from "react-i18next";
import { type CashAccount, useCashSeries } from "../../cashQueries.ts";
import {
  formatAxisEuro,
  formatDate,
  formatDateShort,
  formatDayMonth,
  formatEuro,
  formatMonthYear,
  todayRome,
} from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { STATS_HORIZONS, type StatsHorizon } from "../../queries.ts";
import { LineChart } from "../charts/LineChart.tsx";
import { ErrorAlert } from "../ErrorText.tsx";
import { CustomRange } from "../PerformanceCard.tsx";
import { Segmented } from "../Segmented.tsx";

const axisDate = (date: string, length: number) =>
  length <= 100 ? formatDayMonth(date) : formatMonthYear(date);

/**
 * Cash over time (design.md "Charts"): a stepped line, since a balance changes only on the day of
 * a movement. Of every account, or of one; `accounts` lets the user pick.
 */
export function CashChartCard(props: {
  accountId: number | null;
  accounts?: readonly CashAccount[];
  /** While its account is being deleted: nothing more to ask for. */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [horizon, setHorizon] = useState<StatsHorizon>({ kind: "max" });
  const [picked, setPicked] = useState<number | null>(props.accountId);
  const [picking, setPicking] = useState(false);
  const accountId = props.accounts ? picked : props.accountId;
  const q = useCashSeries(accountId, horizon, !props.disabled);
  const points = q.data?.points ?? [];
  const first = points[0];
  const last = points.at(-1);
  const label = t("cash.chartLabel");

  return (
    <section className="card" aria-label={label}>
      <div className="card-head">
        <h2>{t("cash.chart")}</h2>
        <div className="spacer" />
        {props.accounts && props.accounts.length > 1 && (
          <select
            className="input-field"
            style={{ width: "auto" }}
            aria-label={t("cash.chartAccount")}
            value={picked ?? ""}
            onChange={(e) => setPicked(e.target.value === "" ? null : Number(e.target.value))}
          >
            <option value="">{t("cash.allAccounts")}</option>
            {props.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="filters">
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
        {first && last && (
          <span className="faint chart-note">
            {t("charts.period", {
              from: formatDateShort(first.date),
              to: formatDateShort(last.date),
            })}
          </span>
        )}
      </div>
      {picking && (
        <CustomRange
          initial={
            horizon.kind === "custom"
              ? { from: horizon.from, to: horizon.to }
              : { from: first?.date ?? "", to: last?.date ?? todayRome() }
          }
          onApply={(from, to) => {
            setPicking(false);
            setHorizon({ kind: "custom", from, to });
          }}
        />
      )}
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && points.length === 0 && <p className="empty muted">{t("charts.empty")}</p>}
      {points.length > 0 && (
        <div className={q.isPlaceholderData ? "chart-loading" : undefined}>
          <LineChart
            label={label}
            base={null}
            stepped
            formatTick={formatAxisEuro}
            points={points.map((p) => ({
              y: Number(p.balance),
              axis: axisDate(p.date, points.length),
              tip: { title: formatEuro(p.balance), lines: [formatDate(p.date)] },
            }))}
          />
        </div>
      )}
    </section>
  );
}
