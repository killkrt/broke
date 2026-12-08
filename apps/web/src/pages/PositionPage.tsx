import { dec } from "@broke/domain";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { BigValue, Delta } from "../components/Amounts.tsx";
import { EstimateTag } from "../components/CalendarRow.tsx";
import { CompositionCard } from "../components/CompositionCard.tsx";
import { Editing, EditLink } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { PositionChartCard } from "../components/PositionChartCard.tsx";
import {
  formatBondPrice,
  formatDate,
  formatEuro,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
  parseUserDecimal,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import {
  useAsset,
  useDeleteManualPrice,
  useManualPrices,
  useMovements,
  useOverview,
  useSetManualPrice,
} from "../queries.ts";
import { TopBar } from "../Shell.tsx";
import { movementDetail } from "./MovementsPage.tsx";

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Dated prices of an asset entered by hand; the newest values the position. */
function ManualPrices({
  assetId,
  bond,
  currency,
}: {
  assetId: number;
  bond: boolean;
  currency: string;
}) {
  const { t } = useTranslation();
  const prices = useManualPrices(assetId);
  const set = useSetManualPrice();
  const remove = useDeleteManualPrice();
  const [date, setDate] = useState(today());
  const [text, setText] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const price = parseUserDecimal(text);
  const invalid = price === null || !dec(price).greaterThan(0) || !date || date > today();
  const show = (p: string) => (bond ? formatBondPrice(p) : formatPrice(p, currency));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (invalid || price === null) return;
    set.mutate(
      { assetId, date, price },
      {
        onSuccess: () => {
          setText("");
          setSubmitted(false);
        },
      },
    );
  };

  return (
    <section className="card" aria-label={t("position.manualPrices")}>
      <div className="card-head">
        <h2>{t("position.manualPrices")}</h2>
      </div>
      <p className="faint" style={{ marginTop: 0 }}>
        {t("position.manualPricesHint")}
      </p>
      <form className="form-grid" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="mp-date">{t("movement.date")}</label>
          <input
            id="mp-date"
            type="date"
            className="input-field"
            value={date}
            max={today()}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="mp-price">{bond ? t("movement.price") : t("movement.unitPrice")}</label>
          <div className="input-unit">
            <input
              id="mp-price"
              className="input-field num"
              inputMode="decimal"
              value={text}
              aria-invalid={submitted && invalid}
              onChange={(e) => setText(e.target.value)}
            />
            <span className="unit">{bond ? t("movement.percentOfNominal") : currency}</span>
          </div>
          {submitted && invalid && (
            <span className="field-error">{t("movement.errors.positive")}</span>
          )}
        </div>
        <div className="field" style={{ justifyContent: "flex-end" }}>
          <button type="submit" className="btn btn-primary" disabled={set.isPending}>
            {t("position.addPrice")}
          </button>
        </div>
      </form>
      <ErrorAlert error={set.error ?? remove.error} />
      <ErrorAlert error={prices.error} shown={prices.data !== undefined} />
      {prices.data && prices.data.length > 0 && (
        <div className="list">
          {prices.data.map((p) => (
            <div key={p.date} className="summary-row">
              <span className="muted">{formatDate(p.date)}</span>
              <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <span className="num">{show(p.price)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t("position.deletePrice", { date: formatDate(p.date) })}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ assetId, date: p.date })}
                >
                  <Icon name="trash" />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** One security in one portfolio or in the Total (design.md "Position detail"). */
export function PositionPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const [search] = useSearchParams();
  const assetId = Number(params.assetId);
  const portfolioId = search.get("portafoglio") ? Number(search.get("portafoglio")) : null;
  const asset = useAsset(assetId);
  const overview = useOverview(portfolioId);
  const movements = useMovements({
    assetId,
    portfolioIds: portfolioId === null ? undefined : [portfolioId],
  });
  const p = overview.data?.positions.find((x) => x.assetId === assetId);
  const closed = overview.data?.closedPositions.find((x) => x.assetId === assetId);
  const a = asset.data;
  const bond = a?.type === "bond";
  const scope =
    portfolioId === null
      ? t("nav.total")
      : (overview.data?.portfolios.find((x) => x.id === portfolioId)?.name ?? "");

  if (asset.error && !a) {
    return (
      <>
        <TopBar title={t("position.notFound")} hideNew />
        <section className="card empty">
          <ErrorAlert error={asset.error} />
        </section>
      </>
    );
  }

  const kpi = (label: string, value: string, sub?: string) => (
    <div>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value num">{value}</div>
      {sub && <div className="kpi-sub num">{sub}</div>}
    </div>
  );
  const newLink = `/movimenti/nuovo${portfolioId === null ? "" : `?portafoglio=${portfolioId}`}`;

  return (
    <>
      <TopBar title={a?.name ?? ""} hideNew>
        <EditLink className="btn btn-primary hide-phone" to={newLink}>
          <Icon name="plus" />
          {t("movement.new")}
        </EditLink>
      </TopBar>
      <p className="faint" style={{ marginTop: -8 }}>
        {[scope, a?.ticker, a?.isins[0]].filter(Boolean).join(" · ")}
      </p>
      <div className="col">
        <section className="card" aria-label={t("overview.value")}>
          {p ? (
            <>
              <div className="headline">
                <div>
                  <div className="muted" style={{ marginBottom: 8 }}>
                    {t("overview.value")}
                  </div>
                  <BigValue value={p.value} />
                  <div style={{ marginTop: 10 }}>
                    <Delta amount={p.gain} percent={p.gainPercent} />
                  </div>
                </div>
                <div>
                  <div className="muted" style={{ marginBottom: 8 }}>
                    {t("overview.investedCapital")}
                  </div>
                  <div className="num" style={{ fontSize: 28, fontWeight: 500 }}>
                    {formatEuro(p.totalCost)}
                  </div>
                  <div className="faint num" style={{ marginTop: 10, fontSize: 13 }}>
                    {t("position.average", {
                      price: bond ? formatBondPrice(p.averagePrice) : formatEuro(p.averagePrice),
                    })}
                  </div>
                </div>
              </div>
              <div className="kpis">
                {kpi(
                  bond ? t("movement.nominal") : t("movement.quantity"),
                  formatQuantity(p.quantity),
                  bond ? formatBondPrice(p.price) : formatPrice(p.price, p.currency),
                )}
                {kpi(t("overview.realised"), formatSignedEuro(p.realisedGain))}
                {kpi(t("overview.income"), formatEuro(p.incomeReceived), t("position.incomeSub"))}
                {kpi(t("position.withheld"), formatEuro(p.taxWithheld))}
              </div>
              {!dec(p.latentTax).isZero() && (
                <div className="estimate latent" title={t("latentTax.hint")}>
                  <span>
                    {t("latentTax.title")} <EstimateTag />
                  </span>
                  <span className="num">
                    ≈ {formatEuro(p.latentTax)}
                    <span className="faint">
                      {" "}
                      {t("latentTax.rate", { pct: t(`latentTax.rates.${p.taxClass}`) })}
                    </span>
                  </span>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="muted" style={{ margin: 0 }}>
                {overview.isPending ? "" : t("position.closed")}
              </p>
              {closed && (
                <div className="kpis">
                  {kpi(t("overview.realised"), formatSignedEuro(closed.realisedGain))}
                  {kpi(
                    t("overview.income"),
                    formatEuro(closed.incomeReceived),
                    t("position.incomeSub"),
                  )}
                  {kpi(t("position.withheld"), formatEuro(closed.taxWithheld))}
                </div>
              )}
            </>
          )}
        </section>

        {a && (p || closed) && <PositionChartCard assetId={a.id} portfolioId={portfolioId} />}

        {a && <CompositionCard asset={a} />}

        {a && a.provider === "manual" && !a.shared && (
          <Editing>
            <ManualPrices assetId={a.id} bond={bond} currency={a.currency} />
          </Editing>
        )}

        <section className="card phone-list" aria-label={t("nav.movements")}>
          <div className="card-head">
            <h2>{t("nav.movements")}</h2>
            <span className="chip">{movements.data?.length ?? 0}</span>
          </div>
          <ErrorAlert error={movements.error} shown={movements.data !== undefined} />
          <table className="table">
            <tbody>
              {movements.data?.map((m) => (
                <tr key={m.id} className="clickable" onClick={() => navigate(`/movimenti/${m.id}`)}>
                  <td className="grow" style={{ textAlign: "left" }}>
                    <Link
                      to={`/movimenti/${m.id}`}
                      className="asset-name"
                      style={{ display: "block", fontWeight: 500, textDecoration: "none" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {t(`movement.types.${m.type}`)}
                    </Link>
                    <div className="asset-meta">
                      {formatDate(m.date)} · {movementDetail(m, t)}
                    </div>
                  </td>
                  <td className="hide-phone">
                    <span className="chip">{m.portfolioName}</span>
                  </td>
                  <td className="num" style={{ fontWeight: 500 }}>
                    {m.cashEur !== null && formatSignedEuro(m.cashEur)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
