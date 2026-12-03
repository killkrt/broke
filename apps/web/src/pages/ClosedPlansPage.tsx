import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { cappedPercent, ProgressBar } from "../components/plan/common.tsx";
import { formatDate, formatEuro } from "../format.ts";
import { type PlanSummary, usePlans } from "../planQueries.ts";
import { usePortfolios } from "../queries.ts";
import { TopBar } from "../Shell.tsx";

function ClosedRow({ plan }: { plan: PlanSummary }) {
  const { t } = useTranslation();
  return (
    <Link className="cash-row" to={`/piani/${plan.id}`}>
      <div className="cash-row-head">
        <span className="asset-name">
          {t("plan.state.closed", { date: formatDate(plan.closedOn ?? plan.date) })}
        </span>
        <span>
          <span className="num">{formatEuro(plan.deposited)}</span>{" "}
          <span className="faint num">{t("plan.of", { amount: formatEuro(plan.target) })}</span>
        </span>
      </div>
      <ProgressBar fraction={plan.progress} label={t("plan.progress")} />
      <div className="cash-row-foot">
        <span className="faint num">{cappedPercent(plan.progress)}</span>
        <span className="faint">
          {t("plan.closedList.period", {
            from: formatDate(plan.createdOn),
            to: formatDate(plan.targetDate),
          })}
        </span>
      </div>
    </Link>
  );
}

/** A portfolio's closed plans, the last closed first; each opens read-only. */
export function ClosedPlansPage() {
  const { t } = useTranslation();
  const portfolioId = Number(useParams().id);
  const q = usePlans(Number.isInteger(portfolioId) ? portfolioId : null);
  const portfolio = usePortfolios().data?.find((p) => p.id === portfolioId);
  const closed = q.data?.filter((p) => p.state === "closed") ?? [];
  return (
    <>
      <TopBar title={t("plan.closedList.title")} />
      {portfolio && (
        <p className="plan-portfolio faint">
          <Link to={`/portafogli/${portfolio.id}`}>{portfolio.name}</Link>
        </p>
      )}
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && (
        <section className="card" aria-label={t("plan.closedList.title")}>
          {closed.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              {t("plan.closedList.empty")}
            </p>
          ) : (
            <div className="list">
              {closed.map((p) => (
                <ClosedRow key={p.id} plan={p} />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
