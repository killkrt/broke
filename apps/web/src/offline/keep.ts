import type { QueryClient } from "@tanstack/react-query";
import type { Schemas } from "../api/client.ts";
import { ME_KEY, signedOutHere } from "../auth.ts";
import {
  cashMovementsQuery,
  cashQuery,
  cashSeriesQuery,
  netWorthSeriesQuery,
} from "../cashQueries.ts";
import { installed } from "../installed.ts";
import { planMonthsQuery, planQuery, planSeriesQuery, plansQuery } from "../planQueries.ts";
import {
  allocationQuery,
  assetsQuery,
  benchmarkQuery,
  brokersQuery,
  calendarQuery,
  HORIZONS,
  manualPricesQuery,
  movementsQuery,
  overviewQuery,
  performanceQuery,
  portfoliosQuery,
  positionChartQuery,
  positionsMapQuery,
  statisticsQuery,
  taxesQuery,
} from "../queries.ts";
import { isOffline, watchConnection } from "./connection.ts";
import { type Answer, erase, load, put, setUser } from "./store.ts";

/** Hash of the API contract, set by the build. */
declare const __CONTRACT__: string;

/** The answers kept on the device, by the first part of their key. */
const KEPT = [
  "portfolios",
  "assets",
  "movements",
  "brokers",
  "overview",
  "performance",
  "allocation",
  "composition",
  "calendar",
  "benchmark",
  "taxes",
  "manual-prices",
  "statistics",
  "position-chart",
  "positions-map",
  "cash",
  "plans",
  "plan",
];

/** Those whose age is shown: the figures, not the names around them. */
const FIGURES = [
  "overview",
  "performance",
  "movements",
  "allocation",
  "calendar",
  "taxes",
  "statistics",
  "position-chart",
  "positions-map",
  "cash",
  "plans",
  "plan",
];

const FLUSH_AFTER = 500;
const WARM_AFTER = 3_000;
const FRESH = 10 * 60_000;
/** Reading the device must not hold the app up. */
const LOAD_WAIT = 2_000;

export function isKept(key: readonly unknown[]): boolean {
  // A custom range is asked for once and would pile up.
  const horizon = key[0] === "cash" ? key[3] : key[2];
  const custom =
    (key[0] === "performance" ||
      key[0] === "statistics" ||
      key[0] === "position-chart" ||
      key[0] === "cash") &&
    (horizon as { kind?: string } | undefined)?.kind === "custom";
  return KEPT.includes(String(key[0])) && !custom;
}

/** Answers about a portfolio that no longer exists are not worth keeping. */
export function isOrphan(answer: Answer, all: readonly Answer[]): boolean {
  const list = all.find((a) => a.key[0] === "portfolios")?.data as { id: number }[] | undefined;
  const scope = answer.key[1];
  // A plan's key holds its own id: it goes with the portfolio its definition names.
  if (answer.key[0] === "plan") {
    const plan = all.find((a) => a.key[0] === "plan" && a.key.length === 2 && a.key[1] === scope);
    const owner = (plan?.data as { portfolioId?: unknown } | undefined)?.portfolioId;
    if (typeof owner !== "number") return false;
    if (list && !list.some((p) => p.id === owner)) return true;
    // Deleted: no longer in its portfolio's list.
    const plans = all.find((a) => a.key[0] === "plans" && a.key[1] === owner)?.data;
    return Array.isArray(plans) && !plans.some((p: { id?: unknown }) => p.id === scope);
  }
  if (!list || typeof scope !== "number" || answer.key[0] === "manual-prices") return false;
  return !list.some((p) => p.id === scope);
}

/** When the oldest figures on screen were downloaded; null when there are none. */
export function shownAt(client: QueryClient): number | null {
  const times = client
    .getQueryCache()
    .findAll({ type: "active" })
    .filter((q) => FIGURES.includes(String(q.queryKey[0])) && q.state.data !== undefined)
    .map((q) => q.state.dataUpdatedAt);
  return times.length === 0 ? null : Math.min(...times);
}

/** Downloads what the pages not opened would show, so they work offline too. */
async function warm(client: QueryClient): Promise<void> {
  const ask = (options: { queryKey: readonly unknown[] }) =>
    client.fetchQuery({ ...options, staleTime: FRESH, retry: false } as Parameters<
      typeof client.fetchQuery
    >[0]);
  await ask(portfoliosQuery);
  const portfolios = client.getQueryData(portfoliosQuery.queryKey) ?? [];
  await ask(assetsQuery);
  for (const a of client.getQueryData(assetsQuery.queryKey) ?? []) {
    if (a.provider === "manual" && !a.shared) await ask(manualPricesQuery(a.id));
  }
  await ask(movementsQuery);
  await ask(brokersQuery);
  await ask(taxesQuery());
  await ask(cashQuery);
  const cash = client.getQueryData(cashQuery.queryKey);
  for (const id of [null, ...(cash?.accounts ?? []).map((a) => a.id)]) {
    if (id !== null) await ask(cashMovementsQuery(id));
    await ask(cashSeriesQuery(id, { kind: "max" }));
  }
  if ((cash?.accounts ?? []).length > 0) await ask(netWorthSeriesQuery({ kind: "max" }));
  // One at a time: the page on screen comes first.
  for (const id of [null, ...portfolios.map((p) => p.id)]) {
    await ask(overviewQuery(id));
    await ask(allocationQuery(id));
    await ask(calendarQuery(id));
    await ask(benchmarkQuery(id));
    if (id !== null) await ask(taxesQuery(id));
    for (const kind of HORIZONS) {
      await ask(performanceQuery(id, { kind }));
      await ask(positionsMapQuery(id, kind));
    }
    await ask(statisticsQuery(id, { kind: "max" }));
    for (const p of client.getQueryData(overviewQuery(id).queryKey)?.positions ?? []) {
      await ask(positionChartQuery(p.assetId, id, { kind: "max" }));
    }
    if (id !== null) {
      await ask(plansQuery(id));
      for (const plan of client.getQueryData(plansQuery(id).queryKey) ?? []) {
        await ask(planQuery(plan.id));
        await ask(planSeriesQuery(plan.id));
        await ask(planMonthsQuery(plan.id));
      }
    }
  }
}

const pause = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

/**
 * Offline data of the installed app (D27): fills the client with what the device has, then keeps
 * the device up to date. Everything is erased as soon as nobody is signed in.
 */
export async function keepOffline(client: QueryClient): Promise<void> {
  if (!installed) return;
  for (const key of KEPT) {
    // Otherwise pages not on screen would be forgotten after a few minutes.
    client.setQueryDefaults([key], { gcTime: Number.POSITIVE_INFINITY });
  }

  let owner: number | null = null;
  if (signedOutHere.get()) await Promise.race([erase(), pause(LOAD_WAIT)]);
  const stored = await Promise.race([
    signedOutHere.get() ? null : load(__CONTRACT__),
    pause(LOAD_WAIT),
  ]);
  if (stored) {
    owner = stored.user.id;
    for (const answer of stored.answers) {
      if (isOrphan(answer, stored.answers)) continue;
      client.setQueryData(answer.key, answer.data, { updatedAt: answer.updatedAt });
    }
    // Shown at once, and asked to the server at the same time.
    client.setQueryData(ME_KEY, stored.user, { updatedAt: 0 });
    void client.invalidateQueries({ queryKey: ME_KEY });
  }

  const dirty = new Map<string, Answer>();
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (owner !== null && dirty.size > 0) void put(owner, [...dirty.values()]);
    dirty.clear();
  };

  let warmTimer: ReturnType<typeof setTimeout> | undefined;
  let warming = false;
  const warmSoon = () => {
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      if (owner === null || isOffline() || document.hidden || warming) return;
      warming = true;
      // The server went away, or the session ended: next time.
      warm(client)
        .catch(() => {})
        .finally(() => {
          warming = false;
        });
    }, WARM_AFTER);
  };

  const signedIn = (user: Schemas["CurrentUser"] | null) => {
    if (user === null) {
      owner = null;
      dirty.clear();
      clearTimeout(warmTimer);
      void erase();
      return;
    }
    const other = owner !== null && owner !== user.id;
    if (other) dirty.clear();
    owner = user.id;
    void setUser(user, __CONTRACT__);
    // What was on the device belongs to someone else.
    if (other) void client.resetQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
    warmSoon();
  };

  client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const { query, action } = event;
    if (action.type === "invalidate" && isKept(query.queryKey)) warmSoon();
    if (action.type !== "success") return;
    if (query.queryKey[0] === ME_KEY[0]) {
      signedIn((query.state.data ?? null) as Schemas["CurrentUser"] | null);
    } else if (owner !== null && !action.manual && isKept(query.queryKey)) {
      dirty.set(query.queryHash, {
        id: query.queryHash,
        key: query.queryKey,
        data: query.state.data,
        updatedAt: query.state.dataUpdatedAt,
      });
      flushTimer ??= setTimeout(flush, FLUSH_AFTER);
    }
  });
  /** Whose session it is; also makes it last (the cookie is renewed). */
  const who = () => (owner === null ? null : client.invalidateQueries({ queryKey: ME_KEY }));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
    else {
      warmSoon();
      void who();
    }
  });
  // A window of a computer shares its session with the browser's tabs.
  window.addEventListener("focus", () => void who());

  watchConnection(async () => {
    // Requests from before may still hang; asking again would wait for them.
    await client.cancelQueries();
    void client.invalidateQueries();
  });
}
