import {
  computePosition,
  type DayPosition,
  dateOf,
  dayChart,
  dayNumber,
  dec,
  type HorizonKind,
  horizonStart,
  type Performance,
  performance,
  priceOn,
  round,
  type SeriesDay,
  type SeriesPosition,
  type TaxPayment,
  toDecimalString,
  valuationSeries,
} from "@broke/domain";
import { sql } from "kysely";
import type { Db } from "./db/database.ts";
import { toTaxes } from "./positions.ts";
import type { PriceService } from "./prices/service.ts";
import { romeDate } from "./prices/time.ts";
import {
  assetPricing,
  ownerMovements,
  type PositionGroup,
  positionGroups,
  rateNow,
  seriesPosition,
} from "./valuation.ts";

export type Horizon =
  | { readonly kind: HorizonKind }
  | { readonly kind: "custom"; readonly from: string; readonly to: string };

export interface OwnerSeries {
  readonly today: string;
  readonly days: readonly SeriesDay[];
  readonly groups: readonly PositionGroup[];
  /** One per group. */
  readonly positions: readonly SeriesPosition[];
  /** Rome date of the most recent quote among the open positions; today when none has one. */
  readonly session: string;
  readonly taxes: readonly TaxPayment[];
  /** The series of each position on its own (one per group), built when first asked for. */
  readonly positionDays: () => readonly (readonly SeriesDay[])[];
}

async function buildSeries(
  db: Db,
  ownerId: number,
  portfolioId: number | null,
  today: string,
): Promise<OwnerSeries> {
  const everything = await ownerMovements(db, ownerId);
  const rows =
    portfolioId === null ? everything : everything.filter((r) => r.portfolio_id === portfolioId);
  const ids = [...new Set(rows.flatMap((r) => (r.asset_id === null ? [] : [r.asset_id])))];
  const assets = await assetPricing(db, ownerId, ids, everything, "all");
  const groups = positionGroups(rows, assets);
  const positions = groups.map((g) => seriesPosition(g, everything));

  let session: string | null = null;
  for (const [i, p] of positions.entries()) {
    const known = groups[i]?.asset.known;
    if (known?.source !== "latest") continue;
    if (dec(computePosition(p.type, p.movements).state.quantity).isZero()) continue;
    const date = romeDate(new Date(known.asOf));
    if (session === null || date > session) session = date;
  }
  let own: SeriesDay[][] | null = null;
  return {
    today,
    days: valuationSeries(positions, today),
    groups,
    positions,
    session: session === null || session > today ? today : session,
    taxes: toTaxes(rows),
    positionDays: () => {
      own ??= positions.map((p) => valuationSeries([p], today));
      return own;
    },
  };
}

/**
 * The owner's valuation series, rebuilt only when something in the database has changed since
 * (switching horizon or chart does not recompute years of history).
 */
export function seriesCache(db: Db, now: () => Date = () => new Date()) {
  const cache = new Map<string, { version: number; series: OwnerSeries }>();
  const MAX_ENTRIES = 20;

  return async (ownerId: number, portfolioId: number | null): Promise<OwnerSeries> => {
    const key = `${ownerId}:${portfolioId ?? "total"}`;
    const today = romeDate(now());
    // Rows written so far on the server's only database connection.
    const row = await sql<{ n: number }>`select total_changes() as n`.execute(db);
    const version = row.rows[0]?.n ?? -1;
    const hit = cache.get(key);
    if (hit && hit.version === version && hit.series.today === today) return hit.series;
    const series = await buildSeries(db, ownerId, portfolioId, today);
    cache.delete(key);
    cache.set(key, { version, series });
    const oldest = cache.keys().next().value;
    if (cache.size > MAX_ENTRIES && oldest !== undefined) cache.delete(oldest);
    return series;
  };
}

export type SeriesCache = ReturnType<typeof seriesCache>;

/** Null when there is nothing to show in the horizon (no movements, or a range before the first). */
export function performanceOf(series: OwnerSeries, horizon: Horizon) {
  const { days, today, session, positions } = series;
  const p =
    horizon.kind === "custom"
      ? performance(days, horizon.from, horizon.to, positions)
      : performance(days, horizonStart(horizon.kind, today, session), today, positions);
  if (!p) return null;
  // Points and bars are only drawn: display precision keeps the answer small.
  return {
    ...p,
    points: p.points.map((x) => ({
      ...x,
      value: round(x.value, 2),
      twr: round(x.twr, 6),
      deposited: round(x.deposited, 2),
      gain: round(x.gain, 2),
      gainBase: round(x.gainBase, 2),
      simple: x.simple === null ? null : round(x.simple, 6),
      cost: round(x.cost, 2),
      onCost: round(x.onCost, 2),
      onCostPercent: x.onCostPercent === null ? null : round(x.onCostPercent, 6),
      drawdown: round(x.drawdown, 6),
    })),
    bars: p.bars.map((b) => ({ ...b, change: round(b.change, 2) })),
  };
}

/** Assets of the open positions, whose bars the day chart needs. */
export function openAssetIds(series: OwnerSeries): number[] {
  const ids = series.groups.flatMap((g, i) => {
    const p = series.positions[i] as SeriesPosition;
    const { quantity } = computePosition(p.type, p.movements).state;
    return dec(quantity).isZero() ? [] : [g.asset.id];
  });
  return [...new Set(ids)];
}

/**
 * The last session minute by minute, against the previous close (domain.md "Horizons"); null when
 * no open position has intraday data.
 */
export function sessionChart(
  series: OwnerSeries,
  day: Pick<Performance, "change" | "base">,
  bars: Awaited<ReturnType<PriceService["sessionBars"]>>,
) {
  const before = dateOf(dayNumber(series.session) - 1);
  const positions: DayPosition[] = [];
  for (const [i, g] of series.groups.entries()) {
    const p = series.positions[i] as SeriesPosition;
    const { quantity } = computePosition(p.type, p.movements).state;
    const price = priceOn(p, series.today)?.price;
    if (dec(quantity).isZero() || price === undefined) continue;
    const { known } = g.asset;
    // A manual price has no time of day: it counts for the whole session.
    const quoted = known?.source === "latest" && romeDate(new Date(known.asOf)) === series.session;
    positions.push({
      type: p.type,
      quantity,
      fxRate: rateNow(g.asset),
      price,
      quotedAt: quoted ? known.asOf : null,
      previousPrice: priceOn(p, before, series.today)?.price ?? price,
      bars: quoted
        ? (bars.get(g.asset.id) ?? []).filter(
            (b) => romeDate(new Date(b.at)) === series.session && b.at <= known.asOf,
          )
        : [],
    });
  }
  const points = dayChart(positions);
  const last = points.at(-1);
  if (!last) return null;
  const baseline = dec(last.value).minus(dec(day.change));
  const base = dec(day.base);
  return {
    date: series.session,
    baseline: round(toDecimalString(baseline), 2),
    points: points.map((x) => ({
      at: x.at,
      value: round(x.value, 2),
      // The last one is the return of the day: change / (starting value + deposits).
      twr: base.isZero() ? "0" : round(toDecimalString(dec(x.value).minus(baseline).div(base)), 6),
    })),
  };
}
