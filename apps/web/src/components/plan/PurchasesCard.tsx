import { dec } from "@broke/domain";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatEuro, formatQuantity } from "../../format.ts";
import { Icon } from "../../icons.tsx";
import { useOffline } from "../../offline/connection.ts";
import type { Plan, PlanSecurityFigures } from "../../planQueries.ts";
import { notLinkedHref, purchaseHref } from "./common.tsx";

type Security = Plan["securities"][number];

/** A row opens the movement form; without a connection nothing can be recorded. */
function RowLink(props: { to: string; className: string; label: string; children: ReactNode }) {
  const { t } = useTranslation();
  if (useOffline()) {
    return (
      <div className={`${props.className} disabled`} title={t("connection.readOnly")}>
        {props.children}
      </div>
    );
  }
  return (
    <Link to={props.to} className={props.className} aria-label={props.label}>
      {props.children}
    </Link>
  );
}

function PurchaseRow({ plan, s, f }: { plan: Plan; s: Security; f: PlanSecurityFigures }) {
  const { t } = useTranslation();
  const nothing = !dec(f.toBuy).greaterThan(0);
  const done = nothing && dec(f.bought).greaterThan(0);
  const units = f.noPrice ? (
    <span className="loss short-note" title={t("plan.allocation.noPrice")}>
      <Icon name="warn" />
      {t("plan.purchases.noPrice")}
    </span>
  ) : s.fractional ? (
    <span className="faint">{t("plan.purchases.fractional")}</span>
  ) : (
    <span className="num">{formatQuantity(f.toBuy)}</span>
  );
  const bought = (
    <>
      {done && <Icon name="check" />}
      {formatQuantity(f.bought)}
    </>
  );
  return (
    <RowLink
      to={purchaseHref(plan, s.assetId, f.toBuy)}
      className={`plan-buy-row${nothing ? " muted-row" : ""}`}
      label={t("plan.purchases.record", { name: s.name })}
    >
      <div className="plan-buy-name">
        <span className="asset-name">{s.name}</span>
        <span className="asset-meta">
          {s.ticker ?? s.isin}
          <span className="show-phone num">
            {t("plan.purchases.boughtShort", { units: formatQuantity(f.bought) })}
          </span>
        </span>
      </div>
      <div className="plan-buy-units">
        {units}
        <span className="show-phone num faint">{formatEuro(f.toBuyCost)}</span>
      </div>
      <div className="num hide-phone">{formatEuro(f.toBuyCost)}</div>
      <div className="num hide-phone plan-buy-bought">{bought}</div>
      <Icon name="chevron" />
    </RowLink>
  );
}

/**
 * "Acquisti del mese" (design.md): one row per security of the active classes, grouped by class;
 * the total; the note on the buys of this month not linked. Only for an active plan.
 */
export function PurchasesCard({ plan }: { plan: Plan }) {
  const { t } = useTranslation();
  const month = plan.figures.thisMonth;
  if (!month) return null;
  const figures = new Map(plan.figures.securities.map((f) => [f.securityId, f]));
  const classes = plan.classes.filter((c) => !c.retired);
  return (
    <section className="card plan-order-2" aria-label={t("plan.purchases.title")}>
      <div className="card-head">
        <h2>{t("plan.purchases.title")}</h2>
      </div>
      {month.notLinked > 0 && (
        <div className="plan-note">
          <Icon name="warn" />
          <span>{t("plan.purchases.notLinked", { count: month.notLinked })}</span>
          <div className="spacer" />
          <Link to={notLinkedHref(plan)} className="btn">
            {t("plan.purchases.link")}
          </Link>
        </div>
      )}
      {plan.figures.reached && <p className="muted">{t("plan.purchases.reached")}</p>}
      <div className="plan-buy-head hide-phone" aria-hidden>
        <span />
        <span>{t("plan.purchases.toBuy")}</span>
        <span>{t("plan.purchases.cost")}</span>
        <span>{t("plan.purchases.bought")}</span>
        <span />
      </div>
      {classes.map((c) => {
        const rows = plan.securities.filter((s) => s.classId === c.id && !s.retired);
        return (
          <div key={c.id} className="plan-buy-group">
            <div className="plan-group-name">{c.name}</div>
            {rows.map((s) => {
              const f = figures.get(s.id);
              return f ? <PurchaseRow key={s.id} plan={plan} s={s} f={f} /> : null;
            })}
          </div>
        );
      })}
      <div className="summary">
        <div className="summary-row total">
          <span>{t("plan.purchases.total")}</span>
          <span className="num">{formatEuro(month.proposed)}</span>
        </div>
        {dec(month.invested).greaterThan(0) && (
          <div className="summary-row faint">
            <span>{t("plan.purchases.invested")}</span>
            <span className="num">{formatEuro(month.invested)}</span>
          </div>
        )}
      </div>
    </section>
  );
}
