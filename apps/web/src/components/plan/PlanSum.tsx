import { dec, toDecimalString } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { formatPercent } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import type { SumState } from "./planDraft.ts";

/**
 * The sum of weights or shares as the user types (design.md "Plan form"): "100,00%" with a check,
 * or "Mancano 5,00%" / "Oltre di 5,00%" in the loss colour.
 */
export function PlanSum({ state, label }: { state: SumState; label: string }) {
  const { t } = useTranslation();
  const pct = (v: string) => formatPercent(toDecimalString(dec(v).div(100)));
  return (
    <div className={`plan-sum plan-sum-${state.kind}`} aria-live="polite">
      <span className="muted">{label}</span>
      <span className="num">
        {state.kind === "ok" ? (
          <>
            <Icon name="check" />
            {pct("100")}
          </>
        ) : state.kind === "missing" ? (
          t("planForm.missing", { value: pct(state.gap) })
        ) : (
          t("planForm.over", { value: pct(state.gap) })
        )}
      </span>
    </div>
  );
}
