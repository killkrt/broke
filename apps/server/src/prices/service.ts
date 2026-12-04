import { dec, round, toDecimalString } from "@broke/domain";
import { sql } from "kysely";
import type { Db } from "../db/database.ts";
import type { EcbClient } from "./ecb.ts";
import { addDays, addYears, isMarketOpen, previousWeekday, romeDate } from "./time.ts";
import type { DailyBar, IntradayBar, PriceProvider } from "./types.ts";

export interface Logger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
}

const silent: Logger = { info: () => {}, warn: () => {} };

/** A client counts as active for this long after its last request (concept: refresh while open). */
const ACTIVE_WINDOW_MS = 5 * 60_000;
/** Outside trading hours prices do not move; refresh rarely. */
const CLOSED_MARKET_INTERVAL_MS = 30 * 60_000;
/** How far back history is downloaded when an asset is first added (D13: about 10 years). */
const HISTORY_YEARS = 10;
/** Each load asks again for this many days before the last close, to pick up corrections. */
const OVERLAP_DAYS = 7;
/** A stored close that differs by more than this means the source rewrote its history (a split). */
const RESTATED_TOLERANCE = "0.01";
/** A source that has nothing new yet is asked again at most this often, per asset. */
const HISTORY_RETRY_MS = 3 * 60 * 60_000;
/** How long a request for the day chart waits for bars that are still being fetched. */
const SESSION_WAIT_MS = 8_000;
/** ECB rates change once a day; a currency is asked for at most this often. */
const FX_INTERVAL_MS = 30 * 60_000;

export interface PriceServiceDeps {
  readonly db: Db;
  readonly providers: Readonly<Record<"borsa_italiana" | "onvista", PriceProvider>>;
  readonly ecb: EcbClient;
  readonly now?: () => Date;
  readonly log?: Logger;
  /** Reference data kept up to date on the same schedule, apart from prices. */
  readonly refreshReference?: (stopped: () => boolean) => Promise<void>;
}

/**
 * Downloads and caches prices and FX rates. Prices are shared reference data (not per user).
 * The scheduler ticks every minute: daily history is always kept complete, latest prices are
 * refreshed only while a client has polled recently.
 */
export function priceService(deps: PriceServiceDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? silent;
  let lastPoll = 0;
  let lastLatest = 0;
  const historyAttempts = new Map<number, number>();
  /** Bars of the last session, as received with the latest price. */
  const intraday = new Map<number, readonly IntradayBar[]>();
  const intradayAttempts = new Map<number, number>();
  const intradayInFlight = new Map<number, Promise<unknown>>();
  const fxAttempts = new Map<string, number>();
  let riskFreeAttempt: number | null = null;
  let running: Promise<void> | null = null;
  let historyRunning: Promise<void> | null = null;
  let referenceRunning: Promise<void> | null = null;
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  const background = new Set<Promise<unknown>>();

  const today = () => romeDate(now());

  async function providerOf(assetId: number) {
    const a = await db
      .selectFrom("assets")
      .select(["price_provider", "price_key", "quote_currency"])
      .where("id", "=", assetId)
      .executeTakeFirst();
    if (!a || a.price_provider === "manual" || !a.price_key) return null;
    return {
      provider: deps.providers[a.price_provider],
      key: a.price_key,
      currency: a.quote_currency,
    };
  }

  async function storeCloses(assetId: number, bars: readonly DailyBar[]): Promise<void> {
    // In chunks: SQLite limits the number of bound values per statement.
    for (let i = 0; i < bars.length; i += 1000) {
      await db
        .insertInto("daily_prices")
        .values(
          bars.slice(i, i + 1000).map((b) => ({ asset_id: assetId, date: b.date, close: b.close })),
        )
        .onConflict((oc) =>
          oc.columns(["asset_id", "date"]).doUpdateSet({ close: sql`excluded.close` }),
        )
        .execute();
    }
  }

  /**
   * Downloads the daily closes missing since the last stored one (about 10 years on first add),
   * correcting the last week. Returns how many days were added. The current day is left out: during
   * the session its row is not a close yet, and the latest quote covers it.
   */
  async function loadHistory(assetId: number): Promise<number> {
    historyAttempts.set(assetId, now().getTime());
    const p = await providerOf(assetId);
    if (!p) return 0;
    const closed = async (from: string) =>
      (await p.provider.daily(p.key, from)).filter((b) => b.date < today());
    const start = addYears(today(), -HISTORY_YEARS);
    const last = await db
      .selectFrom("daily_prices")
      .select((eb) => eb.fn.max("date").as("date"))
      .where("asset_id", "=", assetId)
      .executeTakeFirst();
    const from = last?.date ? addDays(last.date, -OVERLAP_DAYS) : start;
    let bars = await closed(from);
    const stored = new Map(
      (
        await db
          .selectFrom("daily_prices")
          .select(["date", "close"])
          .where("asset_id", "=", assetId)
          .where("date", ">=", from)
          .execute()
      ).map((r) => [r.date, r.close]),
    );
    const added = bars.filter((b) => !stored.has(b.date)).length;
    const restated = bars.some((b) => {
      const old = stored.get(b.date);
      if (old === undefined || dec(old).isZero()) return false;
      return dec(b.close).div(dec(old)).minus(1).abs().greaterThan(dec(RESTATED_TOLERANCE));
    });
    if (restated) {
      bars = await closed(start);
      await rescaleOlder(assetId, bars[0]);
    }
    await storeCloses(assetId, bars);
    try {
      await refreshFx();
    } catch (error) {
      log.warn({ err: String(error) }, "fx refresh failed");
    }
    return added;
  }

  /** Closes older than a restated history follow it, by the ratio at its first day. */
  async function rescaleOlder(assetId: number, first: DailyBar | undefined): Promise<void> {
    if (!first) return;
    const rows = await db
      .selectFrom("daily_prices")
      .select(["date", "close"])
      .where("asset_id", "=", assetId)
      .where("date", "<=", first.date)
      .orderBy("date", "desc")
      .execute();
    const same = rows[0];
    if (same?.date !== first.date || dec(same.close).isZero()) return;
    const ratio = dec(first.close).div(dec(same.close));
    await storeCloses(
      assetId,
      rows.slice(1).map((r) => ({
        date: r.date,
        close: round(toDecimalString(dec(r.close).times(ratio)), 8),
      })),
    );
  }

  /**
   * Keeps every tracked asset's history complete, clients or not: loads those whose last close is
   * older than the last finished weekday. Holidays and sources that publish late are retried every
   * few hours.
   */
  async function ensureHistory(): Promise<void> {
    const ids = await trackedAssets();
    if (ids.length === 0) return;
    const expected = previousWeekday(today());
    const rows = await db
      .selectFrom("assets")
      .leftJoin("daily_prices", "daily_prices.asset_id", "assets.id")
      .select(["assets.id", "assets.maturity_date"])
      .select((eb) => eb.fn.max("daily_prices.date").as("last"))
      .where("assets.id", "in", ids)
      .groupBy("assets.id")
      .execute();
    const due = rows.filter((r) => {
      if (r.last !== null && r.last >= expected) return false;
      // A matured bond is not quoted any more.
      const overdue = r.maturity_date !== null && addDays(r.maturity_date, 7) < today();
      if (overdue && r.last !== null) return false;
      const tried = historyAttempts.get(r.id);
      return tried === undefined || now().getTime() - tried >= HISTORY_RETRY_MS;
    });
    await each(
      due.map((r) => r.id),
      "history",
      loadHistory,
    );
  }

  /** Loads the history of one asset when it is not complete, waiting a few seconds at most. */
  async function ensureHistoryOf(assetId: number): Promise<void> {
    const last = await db
      .selectFrom("daily_prices")
      .select((eb) => eb.fn.max("date").as("date"))
      .where("asset_id", "=", assetId)
      .executeTakeFirst();
    if (last?.date && last.date >= previousWeekday(today())) return;
    const job = loadHistory(assetId)
      .catch((error) => log.warn({ assetId, err: String(error) }, "price history failed"))
      .finally(() => background.delete(job));
    background.add(job);
    let timeout: NodeJS.Timeout | undefined;
    await Promise.race([
      job,
      new Promise((resolve) => {
        timeout = setTimeout(resolve, SESSION_WAIT_MS);
      }),
    ]);
    clearTimeout(timeout);
  }

  async function refreshLatestOf(assetId: number): Promise<boolean> {
    const p = await providerOf(assetId);
    if (!p) return false;
    intradayAttempts.set(assetId, now().getTime());
    const quote = await p.provider.latest(p.key);
    if (!quote) return false;
    intraday.set(assetId, quote.bars ?? []);
    await db
      .insertInto("latest_prices")
      .values({
        asset_id: assetId,
        price: quote.price,
        as_of: quote.asOf,
        fetched_at: now().toISOString(),
      })
      .onConflict((oc) =>
        oc.column("asset_id").doUpdateSet({
          price: sql`excluded.price`,
          as_of: sql`excluded.as_of`,
          fetched_at: sql`excluded.fetched_at`,
        }),
      )
      .execute();
    return true;
  }

  /**
   * Bars of the last session per asset, from memory; assets never asked for since the server
   * started are fetched now (a failed one is retried after a minute). A slow source delays the
   * answer by a few seconds at most: what has not arrived comes with the next request.
   */
  async function sessionBars(ids: readonly number[]): Promise<Map<number, readonly IntradayBar[]>> {
    const t = now().getTime();
    const queue: number[] = [];
    const waiting: Promise<unknown>[] = [];
    for (const id of ids) {
      if (intraday.has(id)) continue;
      const pending = intradayInFlight.get(id);
      if (pending) {
        waiting.push(pending);
        continue;
      }
      const tried = intradayAttempts.get(id);
      if (tried !== undefined && t - tried < 60_000) continue;
      queue.push(id);
    }
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        await each([id], "intraday", refreshLatestOf);
      }
    };
    if (queue.length > 0) {
      const fetched = [...queue];
      const job = Promise.all(Array.from({ length: 4 }, worker)).finally(() => {
        for (const id of fetched) intradayInFlight.delete(id);
        background.delete(job);
      });
      for (const id of fetched) intradayInFlight.set(id, job);
      background.add(job);
      waiting.push(job);
    }
    if (waiting.length > 0) {
      let timeout: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.all(waiting),
        new Promise((resolve) => {
          timeout = setTimeout(resolve, SESSION_WAIT_MS);
        }),
      ]);
      clearTimeout(timeout);
    }
    return new Map(ids.map((id) => [id, intraday.get(id) ?? []]));
  }

  /** Assets that appear in at least one movement or are a benchmark, of any user. */
  async function trackedAssets(): Promise<number[]> {
    const rows = await db
      .selectFrom("assets")
      .select("assets.id")
      .where("assets.price_provider", "<>", "manual")
      .where((eb) =>
        eb.or([
          eb.exists(
            eb
              .selectFrom("movements")
              .select("movements.id")
              .whereRef("movements.asset_id", "=", "assets.id"),
          ),
          eb.exists(
            eb
              .selectFrom("users")
              .select("users.id")
              .whereRef("users.benchmark_asset_id", "=", "assets.id"),
          ),
          eb.exists(
            eb
              .selectFrom("portfolios")
              .select("portfolios.id")
              .whereRef("portfolios.benchmark_asset_id", "=", "assets.id"),
          ),
        ]),
      )
      .execute();
    return rows.map((r) => r.id);
  }

  async function currenciesInUse(extra: readonly string[] = []): Promise<string[]> {
    const a = await db.selectFrom("assets").select("quote_currency as c").distinct().execute();
    const m = await db.selectFrom("movements").select("currency as c").distinct().execute();
    return [...new Set([...a, ...m].map((r) => r.c).concat(extra))]
      .filter((c) => c !== "EUR")
      .sort();
  }

  /** Missing ECB rates of the currencies in use; those in `extra` are asked for regardless. */
  async function refreshFx(extra: readonly string[] = []): Promise<void> {
    for (const currency of await currenciesInUse(extra)) {
      const tried = fxAttempts.get(currency);
      const recent = tried !== undefined && now().getTime() - tried < FX_INTERVAL_MS;
      if (recent && !extra.includes(currency)) continue;
      const last = await db
        .selectFrom("fx_rates")
        .select((eb) => eb.fn.max("date").as("date"))
        .where("currency", "=", currency)
        .executeTakeFirst();
      const from = last?.date ? addDays(last.date, 1) : addYears(today(), -HISTORY_YEARS);
      if (from > today()) continue;
      fxAttempts.set(currency, now().getTime());
      const rates = await deps.ecb.rates([currency], from);
      for (let i = 0; i < rates.length; i += 1000) {
        await db
          .insertInto("fx_rates")
          .values(rates.slice(i, i + 1000))
          .onConflict((oc) =>
            oc.columns(["currency", "date"]).doUpdateSet({ rate: sql`excluded.rate` }),
          )
          .execute();
      }
    }
  }

  /** Missing values of the ECB's short-term rate, the risk-free rate of the statistics. */
  async function refreshRiskFree(): Promise<void> {
    const recent = riskFreeAttempt !== null && now().getTime() - riskFreeAttempt < FX_INTERVAL_MS;
    if (recent) return;
    const last = await db
      .selectFrom("risk_free_rates")
      .select((eb) => eb.fn.max("date").as("date"))
      .executeTakeFirst();
    const from = last?.date ? addDays(last.date, 1) : addYears(today(), -HISTORY_YEARS);
    if (from > today()) return;
    riskFreeAttempt = now().getTime();
    const rates = await deps.ecb.shortTermRate(from);
    for (let i = 0; i < rates.length; i += 1000) {
      await db
        .insertInto("risk_free_rates")
        .values(rates.slice(i, i + 1000))
        .onConflict((oc) => oc.column("date").doUpdateSet({ rate: sql`excluded.rate` }))
        .execute();
    }
  }

  async function each(ids: readonly number[], what: string, fn: (id: number) => Promise<unknown>) {
    for (const id of ids) {
      if (stopped) return;
      try {
        await fn(id);
      } catch (error) {
        log.warn({ assetId: id, err: String(error) }, `price ${what} failed`);
      }
    }
  }

  /** Refreshes latest prices of the given assets (default: every tracked asset) and FX rates. */
  async function refreshNow(ids?: readonly number[]): Promise<void> {
    await each(ids ?? (await trackedAssets()), "latest", refreshLatestOf);
    try {
      await refreshFx();
    } catch (error) {
      log.warn({ err: String(error) }, "fx refresh failed");
    }
    try {
      await refreshRiskFree();
    } catch (error) {
      log.warn({ err: String(error) }, "risk-free rate refresh failed");
    }
    lastLatest = now().getTime();
  }

  async function refreshIfDue(): Promise<void> {
    const t = now().getTime();
    if (t - lastPoll > ACTIVE_WINDOW_MS) return;
    if (isMarketOpen(now()) || t - lastLatest >= CLOSED_MARKET_INTERVAL_MS) await refreshNow();
  }

  /** Runs `job` after the refresh in progress, if any: a requested refresh always happens. */
  function exclusive(job: () => Promise<void>): Promise<void> {
    const before = running ?? Promise.resolve();
    const mine = before
      .catch(() => {})
      .then(job)
      .finally(() => {
        if (running === mine) running = null;
      });
    running = mine;
    return mine;
  }

  /**
   * History loads apart from the latest prices: during an outage of the source it may take long,
   * and must not hold up the refresh.
   */
  function history(): Promise<void> {
    historyRunning ??= ensureHistory().finally(() => {
      historyRunning = null;
    });
    return historyRunning;
  }

  function reference(): Promise<void> {
    referenceRunning ??= (deps.refreshReference?.(() => stopped) ?? Promise.resolve())
      .catch((error) => log.warn({ err: String(error) }, "reference data failed"))
      .finally(() => {
        referenceRunning = null;
      });
    return referenceRunning;
  }

  async function tick(): Promise<void> {
    await Promise.all([history(), reference(), running ?? exclusive(refreshIfDue)]);
  }

  return {
    loadHistory,
    /** Downloads missing ECB rates for the currencies in use plus `extra`. */
    refreshFx,
    /** Starts a history download without waiting for it; `stop()` waits for it. */
    loadHistoryInBackground(assetId: number): void {
      const job = loadHistory(assetId)
        .catch((error) => log.warn({ assetId, err: String(error) }, "price history failed"))
        .finally(() => background.delete(job));
      background.add(job);
    },
    ensureHistoryOf,
    refreshLatestOf,
    sessionBars,
    refreshNow: (ids?: readonly number[]) => exclusive(() => refreshNow(ids)),
    tick,
    /** Called on every authenticated request: a client is open. */
    markPoll(): void {
      lastPoll = now().getTime();
    },
    start(intervalMs = 60_000): void {
      if (timer) return;
      const run = () => {
        void tick().catch((error) => log.warn({ err: String(error) }, "price tick failed"));
      };
      timer = setInterval(run, intervalMs);
      timer.unref();
      run();
    },
    async stop(): Promise<void> {
      if (timer) clearInterval(timer);
      timer = null;
      stopped = true;
      await Promise.allSettled([running, historyRunning, referenceRunning]);
      await Promise.all(background);
    },
  };
}

export type PriceService = ReturnType<typeof priceService>;
