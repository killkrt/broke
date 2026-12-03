import { dec } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatEuro, formatMonth } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { type PlanSummary, usePlans } from "../../planQueries.ts";
import { EditLink } from "../Editing.tsx";
import { ErrorAlert } from "../ErrorText.tsx";
import { cappedPercent, ProgressBar } from "./common.tsx";

/** Where a new plan is made (M15-T5's form). */
export const newPlanHref = (portfolioId: number) => `/portafogli/${portfolioId}/piano/nuovo`;
export const closedPlansHref = (portfolioId: number) => `/portafogli/${portfolioId}/piani`;

/** "Piani chiusi", when the portfolio has some. */
function ClosedLink({ portfolioId, count }: { portfolioId: number; count: number }) {
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <Link to={closedPlansHref(portfolioId)} className="plan-closed-link">
      {t("plan.card.closed", { count })}
    </Link>
  );
}

/** The card's content, from the portfolio's plans (design.md "Plan card"). */
export function PlanCardView({
  portfolioId,
  plans,
}: {
  portfolioId: number;
  plans: PlanSummary[];
}) {
  const { t } = useTranslation();
  const active = plans.find((p) => p.state === "active");
  const closed = plans.filter((p) => p.state === "closed").length;

  if (!active) {
    return (
      <div className="row plan-card-none">
        <h2 className="plan-card-title">{t("plan.title")}</h2>
        <div className="spacer" />
        <ClosedLink portfolioId={portfolioId} count={closed} />
        <EditLink to={newPlanHref(portfolioId)} className="btn">
          <Icon name="plus" />
          {t("plan.card.create")}
        </EditLink>
      </div>
    );
  }

  const href = `/piani/${active.id}`;
  const toBuy = active.proposed !== null && dec(active.proposed).greaterThan(0);
  return (
    <>
      <div className="card-head">
        <h2>{t("plan.title")}</h2>
        <div className="spacer" />
        <Link className="icon-btn" to={href} aria-label={t("plan.open")} title={t("plan.open")}>
          <Icon name="chevron" />
        </Link>
      </div>
      <div className="plan-card-body">
        <div>
          <span className="num">{formatEuro(active.deposited)}</span>{" "}
          <span className="faint num">{t("plan.of", { amount: formatEuro(active.target) })}</span>
        </div>
        <ProgressBar fraction={active.progress} label={t("plan.progress")} />
        <div className="cash-row-foot">
          <span className="faint num">{cappedPercent(active.progress)}</span>
          <span className="faint">
            {t("plan.card.by", { month: formatMonth(active.targetDate) })}
          </span>
        </div>
        {active.reached ? (
          <span className="gain short-note">
            <Icon name="check" />
            {t("plan.card.reached")}
          </span>
        ) : (
          <>
            {active.late && (
              <span className="loss short-note">
                <Icon name="warn" />
                {t("plan.card.late")}
              </span>
            )}
            {toBuy ? (
              <div className="summary-row">
                <span>{t("plan.card.toBuy")}</span>
                <span className="num">{formatEuro(active.proposed ?? "0")}</span>
              </div>
            ) : (
              <span className="short-note">
                <Icon name="check" />
                {t("plan.card.done")}
              </span>
            )}
          </>
        )}
        {(active.notLinked ?? 0) > 0 && (
          <Link to={href} className="plan-note-link">
            {t("plan.card.notLinked", { count: active.notLinked ?? 0 })}
          </Link>
        )}
        {closed > 0 && (
          <div>
            <ClosedLink portfolioId={portfolioId} count={closed} />
          </div>
        )}
      </div>
    </>
  );
}

/** First side card of a portfolio (after the chart on iPhone); Totale has none. */
export function PlanCard(props: { portfolioId: number; className?: string | undefined }) {
  const { portfolioId, className } = props;
  const { t } = useTranslation();
  const q = usePlans(portfolioId);
  if (!q.data && !q.isError) return null;
  return (
    <section className={`card plan-card ${className ?? ""}`} aria-label={t("plan.title")}>
      <ErrorAlert error={q.error} shown={q.data !== undefined} />
      {q.data && <PlanCardView portfolioId={portfolioId} plans={q.data} />}
    </section>
  );
}
