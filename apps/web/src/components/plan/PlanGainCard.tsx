import { useTranslation } from "react-i18next";
import { formatAxisEuro, formatDate, formatMonthYear, formatSignedEuro } from "../../format.ts";
import { type Plan, usePlanSeries } from "../../planQueries.ts";
import { BarChart } from "../charts/BarChart.tsx";
import { ErrorAlert } from "../ErrorText.tsx";

/**
 * "Guadagno per mese" (design.md "Charts"): value minus deposited at each month's end, the current
 * month to today, in gain and loss around zero.
 */
export function PlanGainCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const q = usePlanSeries(plan.id);
  const months = q.data?.gainPerMonth ?? [];

  const body = () => {
    if (q.isError && !q.data) return <ErrorAlert error={q.error} />;
    if (!q.data) return <div className="chart-wrap" aria-busy="true" />;
    if (months.length === 0) return <p className="empty muted">{t("plan.series.empty")}</p>;
    return (
      <BarChart
        label={t("plan.gainPerMonth.title")}
        formatTick={(v, step) => formatAxisEuro(v, step, true)}
        bars={months.map((m) => ({
          key: m.month,
          y: Number(m.gain),
          axis: formatMonthYear(m.date),
          tip: {
            title: formatSignedEuro(m.gain),
            lines: [t("plan.gainPerMonth.at", { date: formatDate(m.date) })],
          },
        }))}
      />
    );
  };

  return (
    <section className="card plan-order-6" aria-label={t("plan.gainPerMonth.title")}>
      <div className="card-head">
        <h2>{t("plan.gainPerMonth.title")}</h2>
      </div>
      {body()}
    </section>
  );
}
