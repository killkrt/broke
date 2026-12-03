import { dec, toDecimalString } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { formatDate, formatPercent } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import type { Plan } from "../../planQueries.ts";

/** What the plan page and the card show of a plan's state (domain.md "End"). */
export interface PlanState {
  state: "active" | "closed";
  closedOn: string | null;
  reached: boolean;
  late: boolean;
}

/** "Raggiunto", "In ritardo", "Chiuso il …" after the title (design.md "Plan headline"). */
export function StateChip({ plan }: { plan: PlanState }) {
  const { t } = useTranslation();
  if (plan.state === "closed") {
    return (
      <span className="chip">
        {t("plan.state.closed", { date: formatDate(plan.closedOn ?? "") })}
      </span>
    );
  }
  if (plan.reached) {
    return (
      <span className="chip plan-chip-gain">
        <Icon name="check" />
        {t("plan.state.reached")}
      </span>
    );
  }
  if (plan.late) {
    return (
      <span className="chip plan-chip-loss">
        <Icon name="warn" />
        {t("plan.state.late")}
      </span>
    );
  }
  return null;
}

/** A fraction as a bar's width, capped at 100%: a display value only. */
export function barWidth(fraction: string | null): string {
  if (fraction === null) return "0%";
  const pct = dec(fraction).times(100);
  return `${Math.max(0, Math.min(100, Number(toDecimalString(pct))))}%`;
}

/** Progress shown up to 100% (domain.md "Numbers"). */
export function cappedPercent(fraction: string): string {
  return formatPercent(dec(fraction).greaterThan(1) ? "1" : fraction);
}

export function ProgressBar(props: { fraction: string | null; label: string; big?: boolean }) {
  const width = barWidth(props.fraction);
  return (
    <div
      className={`progress-bar${props.big ? " plan-progress-big" : ""}`}
      role="progressbar"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Number.parseFloat(width))}
    >
      <span style={{ width }} />
    </div>
  );
}

/**
 * Movimenti on the buys of this month of the plan's securities not linked to it (the filter is
 * M15-T6's): portfolio, plan "not linked", month, securities.
 */
export function notLinkedHref(plan: Plan): string {
  const query = new URLSearchParams({
    portafoglio: String(plan.portfolioId),
    piano: "non-collegati",
    mese: plan.figures.date.slice(0, 7),
    titoli: plan.securities.map((s) => s.assetId).join(","),
  });
  return `/movimenti?${query.toString().replaceAll("%2C", ",")}`;
}

/** The movement form filled for the month's purchase of a security (M15-T6's parameters). */
export function purchaseHref(plan: Plan, assetId: number, units: string): string {
  const query = new URLSearchParams({
    tipo: "buy",
    portafoglio: String(plan.portfolioId),
    titolo: String(assetId),
  });
  if (dec(units).greaterThan(0)) query.set("quantita", units);
  query.set("piano", String(plan.id));
  return `/movimenti/nuovo?${query.toString()}`;
}
