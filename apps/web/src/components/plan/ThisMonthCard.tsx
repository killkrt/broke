import { useTranslation } from "react-i18next";
import { formatEuro, formatMonth, formatSignedEuro, isGain } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import type { Plan } from "../../planQueries.ts";
import { InfoTip } from "../InfoTip.tsx";

type Row = "toBuy" | "required" | "monthsLeft" | "capital" | "budget" | "margin" | "budgetAlone";

function Label({ of }: { of: Row }) {
  const { t } = useTranslation();
  const label = t(`plan.thisMonth.${of}`);
  return (
    <span>
      {label} <InfoTip label={label} text={t(`plan.thisMonth.hints.${of}`)} />
    </span>
  );
}

/** "≈ 41.087,10 €": a projection, in the estimate colour without the tag (design.md). */
function Estimate({ amount }: { amount: string }) {
  return <span className="num plan-estimate">≈ {formatEuro(amount)}</span>;
}

/**
 * "Questo mese" (design.md "This month's figures"): to buy, required per month, months left,
 * estimated capital; with a budget its margin and where it alone arrives. Only for an active plan.
 */
export function ThisMonthCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const f = plan.figures;
  const month = f.thisMonth;
  if (!month) return null;
  return (
    <section className="card plan-order-3" aria-label={t("plan.thisMonth.title")}>
      <div className="card-head">
        <h2>{t("plan.thisMonth.title")}</h2>
      </div>
      {f.late && (
        <p className="loss short-note" style={{ marginTop: 0 }}>
          <Icon name="warn" />
          {t("plan.thisMonth.late")}
        </p>
      )}
      <div className="plan-figures">
        <div className="summary-row">
          <Label of="toBuy" />
          <span className="num">{formatEuro(month.proposed)}</span>
        </div>
        <div className="summary-row">
          <Label of="required" />
          <span className="num">{formatEuro(f.requiredPerMonth)}</span>
        </div>
        <div className="summary-row">
          <Label of="monthsLeft" />
          <span className="num">
            {t("plan.thisMonth.monthsUntil", {
              count: f.monthsLeft,
              month: formatMonth(plan.targetDate),
            })}
          </span>
        </div>
        <div className="summary-row">
          <Label of="capital" />
          <Estimate amount={f.capital} />
        </div>
        {plan.budget !== null && (
          <>
            <div className="summary-row plan-figures-gap">
              <Label of="budget" />
              <span className="num">{formatEuro(plan.budget)}</span>
            </div>
            {month.margin !== null && (
              <div className="summary-row">
                <Label of="margin" />
                <span className={`num ${isGain(month.margin) ? "gain" : "loss"}`}>
                  {formatSignedEuro(month.margin)}
                </span>
              </div>
            )}
            {month.budgetAlone !== null && (
              <div className="summary-row">
                <Label of="budgetAlone" />
                <Estimate amount={month.budgetAlone} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
