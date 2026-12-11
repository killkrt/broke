import { useTranslation } from "react-i18next";
import { Link, NavLink, useNavigate, useParams } from "react-router";
import { BigValue, Delta } from "../components/Amounts.tsx";
import { NetWorthCard } from "../components/cash/NetWorthCard.tsx";
import { EditLink } from "../components/Editing.tsx";
import { ErrorAlert } from "../components/ErrorText.tsx";
import { InfoTip } from "../components/InfoTip.tsx";
import { LatentTaxCard } from "../components/LatentTaxCard.tsx";
import { CHARTS, type ChartKind, PerformanceCard } from "../components/PerformanceCard.tsx";
import { PositionsMap } from "../components/PositionsMap.tsx";
import { PlanCard } from "../components/plan/PlanCard.tsx";
import { Segmented } from "../components/Segmented.tsx";
import { AllocationCard, CalendarCard } from "../components/SideCards.tsx";
import { usePreference } from "../components/usePreference.ts";
import {
  formatBondPrice,
  formatDateShort,
  formatDayTime,
  formatEuro,
  formatPrice,
  formatQuantity,
  formatSignedEuro,
  formatSignedPercent,
  isGain,
} from "../format.ts";
import { Icon } from "../icons.tsx";
import { useOffline } from "../offline/connection.ts";
import {
  HORIZONS,
  type HorizonState,
  type PositionView,
  useOverview,
  usePerformance,
  usePortfolios,
  usePositionsMap,
  useRefreshPrices,
} from "../queries.ts";
import { TopBar } from "../Shell.tsx";

function PortfolioTabs() {
  const { t } = useTranslation();
  const portfolios = usePortfolios();
  return (
    <nav className="tabs" aria-label={t("nav.portfolios")}>
      <NavLink to="/" end>
        {t("nav.total")}
      </NavLink>
      {portfolios.data?.map((p) => (
        <NavLink key={p.id} to={`/portafogli/${p.id}`}>
          {p.name}
        </NavLink>
      ))}
    </nav>
  );
}

type Figure =
  | "value"
  | "investedCapital"
  | "netDeposits"
  | "change"
  | "gain"
  | "totalGain"
  | "twr"
  | "xirr"
  | "realised"
  | "income"
  | "taxesPaid";

function Updated({ at, className }: { at: string | null; className?: string }) {
  const { t } = useTranslation();
  if (!at) return null;
  return (
    <div className={`updated ${className ?? ""}`}>
      <span className="dot" />
      {t("overview.updated", { when: formatDayTime(at) })}
      <InfoTip label={t("overview.updatedName")} text={t("overview.hints.updated")} />
    </div>
  );
}

/** The change a row shows: gain/loss on cost, or change and return over a horizon. */
type RowDelta = { amount: string; percent: string } | null;

function PositionRow(props: { p: PositionView; portfolioId: number | null; delta: RowDelta }) {
  const { p, portfolioId, delta } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const href = `/posizioni/${p.assetId}${portfolioId === null ? "" : `?portafoglio=${portfolioId}`}`;
  const bond = p.type === "bond";
  const price = bond ? formatBondPrice(p.price) : formatPrice(p.price, p.currency);
  const avg = bond ? formatBondPrice(p.averagePrice) : formatEuro(p.averagePrice);
  const qty = bond
    ? t("overview.nominal", { q: formatQuantity(p.quantity) })
    : `×${formatQuantity(p.quantity)}`;
  const up = delta !== null && isGain(delta.amount);
  return (
    <tr className="clickable" onClick={() => navigate(href)}>
      <td className="grow">
        <div className="asset">
          <div style={{ minWidth: 0 }}>
            <Link
              to={href}
              className="asset-name"
              style={{ display: "block", textDecoration: "none" }}
              onClick={(e) => e.stopPropagation()}
            >
              {p.name}
            </Link>
            <div className="asset-meta">
              {p.ticker ?? p.isin}
              <span className="chip num">{qty}</span>
              {p.currency !== "EUR" && <span className="chip">{p.currency}</span>}
              {p.priceSource === "manual" && (
                <span className="chip">{t("overview.manualPrice")}</span>
              )}
              {p.priceSource === "trade" && (
                <span className="chip" title={t("overview.tradePriceHint")}>
                  {t("overview.tradePrice")}
                </span>
              )}
            </div>
          </div>
        </div>
      </td>
      <td className="hide-phone">
        <div className="two num">
          <span>{formatEuro(p.totalCost)}</span>
          <span>{avg}</span>
        </div>
      </td>
      <td>
        <div className="two num">
          <span>{formatEuro(p.value)}</span>
          <span>{price}</span>
        </div>
        <div className="two num show-phone" style={{ marginTop: 2 }}>
          {delta ? <Delta amount={delta.amount} percent={delta.percent} /> : <span>—</span>}
        </div>
      </td>
      <td className="hide-phone">
        {delta === null ? (
          <div className="two num faint">—</div>
        ) : (
          <div className={`two num ${up ? "gain" : "loss"}`}>
            <span>{formatSignedEuro(delta.amount)}</span>
            <span
              className={`delta ${up ? "gain" : "loss"}`}
              style={{ justifyContent: "flex-end" }}
            >
              <Icon name={up ? "up" : "down"} />
              {formatSignedPercent(delta.percent)}
            </span>
          </div>
        )}
      </td>
    </tr>
  );
}

function isHorizon(v: unknown): v is HorizonState {
  if (typeof v !== "object" || v === null) return false;
  const h = v as Record<string, unknown>;
  const isDate = (x: unknown) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  if (h.kind === "custom") return isDate(h.from) && isDate(h.to);
  return (HORIZONS as readonly unknown[]).includes(h.kind);
}

const isChart = (v: unknown): v is ChartKind => CHARTS.includes(v as ChartKind);

function daysBetween(from: string | undefined, to: string): number {
  return from === undefined ? 0 : (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

/** A sentence with a signed percentage in it, the percentage in `gain` or `loss` (design.md). */
function WithPercent({ of, pct }: { of: string; pct: string }) {
  const { t } = useTranslation();
  const MARK = "\u0001";
  const [before = "", after = ""] = t(of, { pct: MARK }).split(MARK);
  return (
    <>
      {before}
      <span className={isGain(pct) ? "gain" : "loss"}>{formatSignedPercent(pct)}</span>
      {after}
    </>
  );
}

/** A figure's name with its explanation. */
function Named({ of }: { of: Figure }) {
  const { t } = useTranslation();
  const label = t(`overview.${of}`);
  return (
    <>
      {label} <InfoTip label={label} text={t(`overview.hints.${of}`)} />
    </>
  );
}

/** Horizons of the list: gain/loss on cost ("all"), or change over one of the map's horizons. */
const LIST_HORIZONS = ["all", "1d", "1w", "1m", "ytd", "1y"] as const;
type ListHorizon = (typeof LIST_HORIZONS)[number];
const isListHorizon = (v: unknown): v is ListHorizon => LIST_HORIZONS.includes(v as ListHorizon);

/** The positions table, with the horizon of its gain/loss column (design.md "Positions table"). */
function PositionsList(props: { positions: readonly PositionView[]; portfolioId: number | null }) {
  const { t } = useTranslation();
  const [horizon, setHorizon] = usePreference<ListHorizon>(
    "broke.positions.listHorizon",
    "all",
    isListHorizon,
  );
  const over = horizon === "all" ? null : horizon;
  // The map's figures over the same horizon: change and return of each security.
  const q = usePositionsMap(props.portfolioId, over ?? "1d", over !== null);
  const cells = new Map(q.data?.cells.map((c) => [c.assetId, c]));
  const delta = (p: PositionView): RowDelta => {
    if (over === null) return { amount: p.gain, percent: p.gainPercent };
    const c = cells.get(p.assetId);
    return c ? { amount: c.contribution, percent: c.return } : null;
  };
  const loading = over !== null && (q.isPlaceholderData || q.isPending);
  return (
    <>
      <div className="filters">
        <Segmented
          label={t("overview.listHorizon")}
          options={LIST_HORIZONS}
          value={horizon}
          text={(h) => (h === "all" ? t("overview.sinceStart") : t(`charts.h.${h}`))}
          onChange={setHorizon}
        />
      </div>
      <ErrorAlert error={over === null ? null : q.error} shown={q.data !== undefined} />
      <table className={`table ${loading ? "chart-loading" : ""}`}>
        <thead>
          <tr>
            <th>{t("overview.colAsset")}</th>
            <th className="hide-phone">{t("overview.colCost")}</th>
            <th>{t("overview.colValue")}</th>
            <th className="hide-phone">
              {over === null
                ? t("overview.colGain")
                : t("overview.colChange", { h: t(`charts.h.${over}`) })}
            </th>
          </tr>
        </thead>
        <tbody>
          {props.positions.map((p) => (
            <PositionRow key={p.assetId} p={p} portfolioId={props.portfolioId} delta={delta(p)} />
          ))}
        </tbody>
      </table>
    </>
  );
}

/** Totale and single portfolio (design.md "Portfolio" and "Total"). */
const POSITION_VIEWS = ["list", "map"] as const;
type PositionsView = (typeof POSITION_VIEWS)[number];
const isView = (v: unknown): v is PositionsView => POSITION_VIEWS.includes(v as PositionsView);

export function OverviewPage() {
  const { t } = useTranslation();
  const params = useParams();
  const portfolioId = params.id ? Number(params.id) : null;
  const portfolios = usePortfolios();
  const o = useOverview(portfolioId);
  const offline = useOffline();
  const refresh = useRefreshPrices();
  const [horizon, setHorizon] = usePreference<HorizonState>(
    "broke.horizon",
    { kind: "1y" },
    isHorizon,
  );
  const [chart, setChart] = usePreference<ChartKind>("broke.chart", "value", isChart);
  const [view, setView] = usePreference<PositionsView>("broke.positions.view", "list", isView);
  const perfQuery = usePerformance(portfolioId, horizon);
  const perf = perfQuery.data?.performance ?? null;
  const isTotal = portfolioId === null;
  const name = isTotal
    ? t("nav.total")
    : (portfolios.data?.find((p) => p.id === portfolioId)?.name ?? "");
  const newLink = isTotal ? "/movimenti/nuovo" : `/movimenti/nuovo?portafoglio=${portfolioId}`;

  if (portfolios.data?.length === 0) {
    return (
      <>
        <TopBar title={t("nav.total")} hideNew />
        <section className="card empty">
          <p style={{ margin: 0 }}>{t("overview.noPortfolios")}</p>
          <Link to="/portafogli" className="btn btn-primary">
            {t("portfolios.create")}
          </Link>
        </section>
      </>
    );
  }

  const data = o.data;
  const horizonText =
    horizon.kind === "custom"
      ? t("overview.horizon.custom", {
          from: formatDateShort(horizon.from),
          to: formatDateShort(horizon.to),
        })
      : t(`overview.horizon.${horizon.kind}`);
  // While another horizon loads, the old numbers stay but are dimmed.
  const loading = perfQuery.isPlaceholderData ? "chart-loading" : undefined;
  const xirrSub = perf?.xirr
    ? t("overview.xirrSub")
    : perf && daysBetween(perf.points[0]?.date, perf.end) >= 365
      ? t("overview.xirrNone")
      : t("overview.xirrShort");
  return (
    <>
      <TopBar title={name}>
        <button
          type="button"
          className="icon-btn hide-phone"
          aria-label={t("overview.refresh")}
          title={t("overview.refresh")}
          disabled={offline || refresh.isPending}
          onClick={() => refresh.mutate()}
        >
          <Icon name="refresh" />
        </button>
      </TopBar>
      <PortfolioTabs />
      {o.isError && (
        <div style={{ marginBottom: 16 }}>
          <ErrorAlert error={o.error} shown={data !== undefined} />
          {data && !offline && <p className="faint">{t("overview.staleData")}</p>}
        </div>
      )}
      <ErrorAlert error={refresh.error} />
      {data && (
        <div className={data.positions.length > 0 ? "grid" : undefined}>
          <div className="col">
            <section className="card" aria-label={t("overview.value")}>
              <div className="headline">
                <div>
                  <div className="muted" style={{ marginBottom: 8 }}>
                    <Named of="value" />
                  </div>
                  <BigValue value={data.value} />
                  {perf && (
                    <div className={loading}>
                      <div style={{ marginTop: 10 }}>
                        <Delta amount={perf.change} percent={perf.simple} />{" "}
                        <span className="faint" style={{ fontSize: 13 }}>
                          · {horizonText}
                        </span>
                      </div>
                      <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>
                        <Named of="change" />
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <div className="muted" style={{ marginBottom: 8 }}>
                    <Named of="investedCapital" />
                  </div>
                  <div
                    className="num"
                    style={{ fontSize: 28, fontWeight: 500, letterSpacing: "-0.02em" }}
                  >
                    {formatEuro(data.investedCapital)}
                  </div>
                  <div className="faint" style={{ marginTop: 10, fontSize: 13 }}>
                    <Named of="netDeposits" />{" "}
                    <span className="num">{formatEuro(data.netDeposits)}</span>
                  </div>
                </div>
                <div className={loading}>
                  <div className="muted" style={{ marginBottom: 8 }}>
                    <Named of="twr" />
                  </div>
                  <div
                    className={`num ${perf ? (isGain(perf.twr) ? "gain" : "loss") : ""}`}
                    style={{ fontSize: 28, fontWeight: 500, letterSpacing: "-0.02em" }}
                  >
                    {perf ? formatSignedPercent(perf.twr) : "—"}
                  </div>
                  <div className="faint" style={{ marginTop: 10, fontSize: 13 }}>
                    {horizonText}
                  </div>
                </div>
                <div style={{ flex: 1 }} />
                <Updated at={data.pricesAsOf} className="hide-phone" />
              </div>
              <div className="kpis kpis-6">
                <div>
                  <div className="kpi-label">
                    <Named of="gain" />
                  </div>
                  <div className={`kpi-value num ${isGain(data.gain) ? "gain" : "loss"}`}>
                    {formatSignedEuro(data.gain)}
                  </div>
                  <div className="kpi-sub num">
                    <WithPercent of="overview.gainSub" pct={data.gainPercent} />
                  </div>
                </div>
                <div>
                  <div className="kpi-label">
                    <Named of="totalGain" />
                  </div>
                  <div className={`kpi-value num ${isGain(data.totalGain) ? "gain" : "loss"}`}>
                    {formatSignedEuro(data.totalGain)}
                  </div>
                  <div className="kpi-sub num">
                    {data.totalGainPercent === null ? (
                      t("overview.horizon.max")
                    ) : (
                      <WithPercent of="overview.totalGainSub" pct={data.totalGainPercent} />
                    )}
                  </div>
                </div>
                <div className={loading}>
                  <div className="kpi-label">
                    <Named of="xirr" />
                  </div>
                  <div className="kpi-value num">
                    {perf?.xirr ? formatSignedPercent(perf.xirr) : "—"}
                  </div>
                  <div className="kpi-sub">{xirrSub}</div>
                </div>
                <div>
                  <div className="kpi-label">
                    <Named of="realised" />
                  </div>
                  <div className="kpi-value num">{formatSignedEuro(data.realisedGain)}</div>
                  <div className="kpi-sub num">
                    {data.realisedPercent === null ? (
                      t("overview.realisedSub")
                    ) : (
                      <WithPercent of="overview.realisedPct" pct={data.realisedPercent} />
                    )}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">
                    <Named of="income" />
                  </div>
                  <div className="kpi-value num">{formatEuro(data.incomeThisYear)}</div>
                  <div className="kpi-sub">
                    {t("overview.incomeSub", {
                      year: new Date().getFullYear(),
                      total: formatEuro(data.incomeReceived),
                    })}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">
                    <Named of="taxesPaid" />
                  </div>
                  <div className="kpi-value num">{formatEuro(data.taxesPaid)}</div>
                  <div className="kpi-sub">
                    <Link to="/tasse">{t("overview.taxesSub")}</Link>
                  </div>
                </div>
              </div>
              <Updated at={data.pricesAsOf} className="show-phone" />
            </section>

            {(data.positions.length > 0 || data.closedPositions.length > 0) && (
              <PerformanceCard
                portfolioId={portfolioId}
                name={name}
                horizon={horizon}
                onHorizon={setHorizon}
                chart={chart}
                onChart={setChart}
              />
            )}

            {/* On iPhone right after the chart; without the side column, here everywhere. */}
            {portfolioId !== null && (
              <PlanCard
                portfolioId={portfolioId}
                className={data.positions.length > 0 ? "show-phone" : undefined}
              />
            )}

            {isTotal && data.portfolios.length > 0 && (
              <section className="card">
                <div className="card-head">
                  <h2>{t("nav.portfolios")}</h2>
                  <span className="chip">{data.portfolios.length}</span>
                </div>
                <div className="pf-cards">
                  {data.portfolios.map((p) => (
                    <Link key={p.id} className="pf-card" to={`/portafogli/${p.id}`}>
                      <span className="muted">{p.name}</span>
                      <span className="v num">{formatEuro(p.value)}</span>
                      <Delta amount={p.gain} percent={p.gainPercent} />
                      <span className="faint" style={{ fontSize: 12 }}>
                        {t("overview.positionCount", { count: p.positionCount })}
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            <section className="card phone-list" aria-label={t("overview.positions")}>
              <div className="card-head">
                <h2>{t("overview.positions")}</h2>
                <span className="chip">{data.positions.length}</span>
                <div className="spacer" />
                {data.positions.length > 0 && (
                  <Segmented
                    label={t("overview.viewLabel")}
                    options={POSITION_VIEWS}
                    value={view}
                    text={(v) => t(v === "map" ? "overview.viewMap" : "overview.viewList")}
                    onChange={setView}
                  />
                )}
                <EditLink className="btn btn-primary hide-phone" to={newLink}>
                  <Icon name="plus" />
                  {t("movement.new")}
                </EditLink>
              </div>
              {data.positions.length === 0 ? (
                <div className="empty">
                  <p style={{ margin: 0 }}>{t("overview.empty")}</p>
                  <EditLink className="btn btn-primary" to={newLink}>
                    {t("movements.addFirst")}
                  </EditLink>
                </div>
              ) : view === "map" ? (
                <PositionsMap portfolioId={portfolioId} />
              ) : (
                <PositionsList positions={data.positions} portfolioId={portfolioId} />
              )}
              {data.closedPositions.length > 0 && (
                <details style={{ marginTop: 16 }}>
                  <summary className="muted">
                    {t("overview.closed", { count: data.closedPositions.length })}
                  </summary>
                  <div className="list">
                    {data.closedPositions.map((c) => (
                      <Link
                        key={c.assetId}
                        className="summary-row"
                        style={{ textDecoration: "none", color: "inherit" }}
                        to={`/posizioni/${c.assetId}${isTotal ? "" : `?portafoglio=${portfolioId}`}`}
                      >
                        <span>{c.name}</span>
                        <span className="num muted">
                          {t("overview.closedRealised", {
                            amount: formatSignedEuro(c.realisedGain),
                          })}
                        </span>
                      </Link>
                    ))}
                  </div>
                </details>
              )}
            </section>
          </div>
          {data.positions.length > 0 && (
            <div className="col side-cards">
              {isTotal && <NetWorthCard linked />}
              {portfolioId !== null && (
                <PlanCard portfolioId={portfolioId} className="hide-phone" />
              )}
              <AllocationCard portfolioId={portfolioId} />
              <CalendarCard portfolioId={portfolioId} />
              <LatentTaxCard data={data} />
            </div>
          )}
        </div>
      )}
    </>
  );
}
