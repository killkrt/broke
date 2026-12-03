import { dec } from "@broke/domain";
import { useTranslation } from "react-i18next";
import { formatPercent, formatQuantity, formatSignedPoints } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import type { Plan, PlanClassFigures, PlanSecurityFigures } from "../../planQueries.ts";
import { ProgressBar } from "./common.tsx";

type Security = Plan["securities"][number];

/** Active first, in the plan's order; retired ones last (design.md "Plan allocation"). */
const activeFirst = <T extends { retired: boolean }>(list: readonly T[]): T[] => [
  ...list.filter((x) => !x.retired),
  ...list.filter((x) => x.retired),
];

/** Target and current weight, and the difference in points: not a gain nor a loss. */
function Weights({
  target,
  weight,
  difference,
}: Record<"target" | "weight" | "difference", string>) {
  return (
    <span className="plan-weights num">
      <span>
        {formatPercent(target)} → {formatPercent(weight)}
      </span>
      <span className="muted">{formatSignedPoints(difference)}</span>
    </span>
  );
}

function SecurityRow({ s, f }: { s: Security; f: PlanSecurityFigures }) {
  const { t } = useTranslation();
  return (
    <div className={`plan-security${s.retired ? " retired" : ""}`}>
      <div className="cash-row-head">
        <span className="asset-name">{s.name}</span>
        {s.retired ? (
          <span className="faint">{t("plan.allocation.retired")}</span>
        ) : (
          dec(f.missing).greaterThan(0) && (
            <span className="faint num">
              {t("plan.allocation.missing", { units: formatQuantity(f.missing) })}
            </span>
          )
        )}
      </div>
      {s.retired ? (
        <Weights target="0" weight={f.weight} difference={f.difference} />
      ) : (
        <>
          <ProgressBar
            fraction={f.progress}
            label={t("plan.allocation.progress", { name: s.name })}
          />
          <span className="faint num">
            {t("plan.allocation.units", {
              held: formatQuantity(f.units),
              target: formatQuantity(f.targetUnits),
            })}
            {f.progress !== null && ` · ${formatPercent(f.progress)}`}
          </span>
        </>
      )}
      {f.noPrice && (
        <span className="loss short-note">
          <Icon name="warn" />
          {t("plan.allocation.noPrice")}
        </span>
      )}
      {f.moreThanHeld && (
        <span className="loss short-note">
          <Icon name="warn" />
          {t("plan.allocation.moreThanHeld", {
            units: formatQuantity(f.units),
            held: formatQuantity(f.held),
          })}
        </span>
      )}
    </div>
  );
}

function ClassRow(props: {
  c: PlanClassFigures;
  securities: { s: Security; f: PlanSecurityFigures }[];
  scale: number;
}) {
  const { t } = useTranslation();
  const { c, securities, scale } = props;
  const flagged = securities.some(({ f }) => f.noPrice || f.moreThanHeld);
  const width = (fraction: string) =>
    `${Math.max(0, Math.min(100, (Number(fraction) / scale) * 100))}%`;
  return (
    <details className={`plan-class${c.retired ? " retired" : ""}`}>
      <summary aria-label={t("plan.allocation.open", { name: c.name })}>
        <div className="cash-row-head">
          <span className="asset-name">
            {c.name}
            {flagged && <Icon name="warn" />}
          </span>
          <Weights
            target={c.retired ? "0" : c.target}
            weight={c.weight}
            difference={c.difference}
          />
        </div>
        <div className="plan-bars" aria-hidden="true">
          <span className="plan-bar-target" style={{ width: width(c.target) }} />
          <span className="plan-bar-current" style={{ width: width(c.weight) }} />
        </div>
      </summary>
      <div className="plan-securities">
        {securities.map(({ s, f }) => (
          <SecurityRow key={s.id} s={s} f={f} />
        ))}
      </div>
    </details>
  );
}

/** "Allocazione del piano": classes with target and current weight, opening on their securities. */
export function PlanAllocationCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const figures = new Map(plan.figures.securities.map((f) => [f.securityId, f]));
  const classes = activeFirst(plan.figures.classes);
  // The longest bar fills the row; lengths only, so a float is enough.
  const scale = Math.max(0.01, ...classes.flatMap((c) => [Number(c.target), Number(c.weight)]));
  return (
    <section className="card plan-order-4" aria-label={t("plan.allocation.title")}>
      <div className="card-head plan-wrap-head">
        <h2>{t("plan.allocation.title")}</h2>
        <div className="spacer" />
        <span className="plan-legend faint">
          <i className="plan-bar-target" /> {t("plan.allocation.target")}
          <i className="plan-bar-current" /> {t("plan.allocation.current")}
        </span>
      </div>
      <div className="list">
        {classes.map((c) => (
          <ClassRow
            key={c.classId}
            c={c}
            scale={scale}
            securities={activeFirst(plan.securities.filter((s) => s.classId === c.classId)).flatMap(
              (s) => {
                const f = figures.get(s.id);
                return f ? [{ s, f }] : [];
              },
            )}
          />
        ))}
      </div>
    </section>
  );
}
