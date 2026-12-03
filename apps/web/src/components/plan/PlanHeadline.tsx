import { useTranslation } from "react-i18next";
import { formatDate, formatEuro } from "../../format.ts";
import type { Plan } from "../../planQueries.ts";
import { BigValue, Delta } from "../Amounts.tsx";
import { InfoTip } from "../InfoTip.tsx";
import { cappedPercent, ProgressBar } from "./common.tsx";

type Figure = "value" | "deposited" | "gain" | "progress";

/** A figure's name with its explanation. */
function Named({ of }: { of: Figure }) {
  const { t } = useTranslation();
  const label = t(`plan.${of}`);
  return (
    <>
      {label} <InfoTip label={label} text={t(`plan.hints.${of}`)} />
    </>
  );
}

/** Value, deposited of the target, gain, progress, date and months left (design.md "Plan headline"). */
export function PlanHeadline({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const f = plan.figures;
  return (
    <section className="card plan-order-1" aria-label={t("plan.value")}>
      <div className="headline">
        <div>
          <div className="muted" style={{ marginBottom: 8 }}>
            <Named of="value" />
          </div>
          <BigValue value={f.value} />
        </div>
        <div className="plan-headline-side">
          <div>
            <span className="muted">
              <Named of="deposited" />
            </span>{" "}
            <span className="num">{formatEuro(f.deposited)}</span>{" "}
            <span className="faint num">{t("plan.of", { amount: formatEuro(plan.target) })}</span>
          </div>
          <div>
            <span className="muted">
              <Named of="gain" />
            </span>{" "}
            {f.gainPercent === null ? (
              <Delta amount={f.gain} />
            ) : (
              <Delta amount={f.gain} percent={f.gainPercent} />
            )}
          </div>
        </div>
      </div>
      <div className="plan-progress">
        <div className="muted">
          <Named of="progress" />
        </div>
        <ProgressBar fraction={f.progress} label={t("plan.progress")} big />
        <div className="cash-row-foot">
          <span className="num">{cappedPercent(f.progress)}</span>
          <span className="faint">
            {f.closed
              ? t("plan.atClosing", { date: formatDate(f.date) })
              : t("plan.until", {
                  date: formatDate(plan.targetDate),
                  months: t("plan.monthsLeft", { count: f.monthsLeft }),
                })}
          </span>
        </div>
      </div>
    </section>
  );
}
