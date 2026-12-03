import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { ApiFailure } from "../api/client.ts";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { StateChip } from "../components/plan/common.tsx";
import { PlanAllocationCard } from "../components/plan/PlanAllocationCard.tsx";
import { closedPlansHref } from "../components/plan/PlanCard.tsx";
import { PlanGainCard } from "../components/plan/PlanGainCard.tsx";
import { PlanHeadline } from "../components/plan/PlanHeadline.tsx";
import { PlanMenu } from "../components/plan/PlanMenu.tsx";
import { PlanMonthsCard } from "../components/plan/PlanMonthsCard.tsx";
import { PlanSeriesCard } from "../components/plan/PlanSeriesCard.tsx";
import { PurchasesCard } from "../components/plan/PurchasesCard.tsx";
import { ThisMonthCard } from "../components/plan/ThisMonthCard.tsx";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import { type Plan, usePlan, usePlans } from "../planQueries.ts";
import { TopBar } from "../Shell.tsx";

/** The other plans of the portfolio, closed: reached from every plan's page. */
function ClosedPlansCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const plans = usePlans(plan.portfolioId);
  const count = plans.data?.filter((p) => p.state === "closed" && p.id !== plan.id).length ?? 0;
  if (count === 0) return null;
  const title = t("plan.closedList.title");
  return (
    <section className="card plan-order-8" aria-label={title}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>{title}</h2>
        <span className="chip">{count}</span>
        <div className="spacer" />
        <Link className="icon-btn" to={closedPlansHref(plan.portfolioId)} aria-label={title}>
          <Icon name="chevron" />
        </Link>
      </div>
    </section>
  );
}

/**
 * A portfolio's savings plan (design.md "Savings plan", Navigation): the portfolio's two columns;
 * on iPhone one column in the order of `plan-order-*`. A closed plan is read-only, at its closing
 * date: no purchases of the month nor this month's figures.
 */
export function PlanPage() {
  const { t } = useTranslation();
  const planId = Number(useParams().planId);
  const q = usePlan(Number.isInteger(planId) ? planId : null);
  const offline = useOffline();
  const plan = q.data;
  const missing = q.error instanceof ApiFailure && q.error.status === 404;

  return (
    <>
      <TopBar
        title={t("plan.title")}
        after={
          plan && (
            <>
              <StateChip plan={{ ...plan, ...plan.figures }} />
              <PlanMenu plan={plan} />
            </>
          )
        }
      />
      {plan && (
        <p className="plan-portfolio faint">
          <Link to={`/portafogli/${plan.portfolioId}`}>{plan.portfolioName}</Link>
        </p>
      )}
      {missing ? (
        <section className="card empty">
          <p style={{ margin: 0 }}>{t("plan.notFound")}</p>
          <Link to="/" className="btn">
            {t("nav.total")}
          </Link>
        </section>
      ) : (
        q.isError && (
          <div style={{ marginBottom: 16 }}>
            <ErrorAlert error={q.error} shown={plan !== undefined} />
            {plan && !offline && <p className="faint">{t("overview.staleData")}</p>}
          </div>
        )
      )}
      {plan && !missing && (
        <div className="grid plan-grid">
          <div className="col">
            <PlanHeadline plan={plan} />
            <PurchasesCard plan={plan} />
            <PlanSeriesCard plan={plan} />
            <PlanMonthsCard plan={plan} />
            <PlanGainCard plan={plan} />
          </div>
          <div className="col side-cards">
            <ThisMonthCard plan={plan} />
            <PlanAllocationCard plan={plan} />
            <ClosedPlansCard plan={plan} />
          </div>
        </div>
      )}
    </>
  );
}
