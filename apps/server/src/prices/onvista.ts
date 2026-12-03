import { parseDecimal } from "@broke/domain";
import { type HttpClient, HttpError, ok, parseJsonExact } from "./http.ts";
import { addYears } from "./time.ts";
import type { DailyBar, PriceProvider, Quote } from "./types.ts";

/**
 * onvista (D13): unofficial and keyless. Used for search by ISIN or name and for securities not
 * listed in Milan (German venues first). Key: `<entityType>/<entityValue>@<idNotation>`, e.g.
 * `FUND/242988611@429795400` (an ETF on Xetra). No intraday series is available.
 */
const API = "https://api.onvista.de/api/v1";

export interface OnvistaKey {
  readonly entityType: string;
  readonly entityValue: string;
  readonly idNotation: string;
}

export function parseOnvistaKey(key: string): OnvistaKey {
  // A crypto-asset's entity is its pair (BTCEUR), every other one a number.
  const m = /^([A-Z_]+)\/(\d+|[A-Z0-9]{2,16})@(\d+)$/.exec(key);
  if (!m) throw new Error(`Invalid onvista key ${key}`);
  return { entityType: m[1] as string, entityValue: m[2] as string, idNotation: m[3] as string };
}

export const onvistaKey = (k: OnvistaKey) => `${k.entityType}/${k.entityValue}@${k.idNotation}`;

export interface OnvistaSearchResult {
  readonly entityType: string;
  readonly entitySubType: string | null;
  readonly entityValue: string;
  readonly name: string;
  readonly isin: string | null;
  readonly symbol: string | null;
}

export interface OnvistaListing {
  readonly idNotation: string;
  readonly market: string;
  readonly codeMarket: string;
  readonly currency: string;
  readonly last: string | null;
  readonly datetimeLast: string | null;
}

export interface OnvistaClient extends PriceProvider {
  search(query: string): Promise<OnvistaSearchResult[]>;
  listings(entityType: string, entityValue: string): Promise<OnvistaListing[]>;
  instrument(
    entityType: string,
    entityValue: string,
  ): Promise<{ name: string | null; isin: string | null; list: OnvistaListing[] }>;
}

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

export function onvista(http: HttpClient, now: () => Date = () => new Date()): OnvistaClient {
  const get = async (path: string) =>
    parseJsonExact(await ok(http, { method: "GET", url: `${API}${path}` }));

  const search = async (query: string): Promise<OnvistaSearchResult[]> => {
    const data = (await get(
      `/instruments/search/facet?searchValue=${encodeURIComponent(query)}`,
    )) as { facets?: { results?: Record<string, unknown>[] | null }[] };
    const out: OnvistaSearchResult[] = [];
    for (const facet of data.facets ?? []) {
      for (const r of facet.results ?? []) {
        const entityType = str(r.entityType);
        const entityValue = str(r.entityValue);
        const name = str(r.name);
        if (!entityType || !entityValue || !name) continue;
        out.push({
          entityType,
          entitySubType: str(r.entitySubType),
          entityValue,
          name,
          isin: str(r.isin),
          symbol: str(r.symbol),
        });
      }
    }
    return out;
  };

  const instrument = async (entityType: string, entityValue: string) => {
    const data = (await get(`/instruments/${entityType}/${entityValue}/snapshot`)) as {
      instrument?: { name?: unknown; isin?: unknown };
      quoteList?: { list?: Record<string, unknown>[] };
    };
    const out: OnvistaListing[] = [];
    for (const q of data.quoteList?.list ?? []) {
      const market = (q.market ?? {}) as Record<string, unknown>;
      const idNotation = str(market.idNotation);
      const currency = str(q.isoCurrency);
      if (!idNotation || !currency) continue;
      out.push({
        idNotation,
        market: str(market.name) ?? "",
        codeMarket: str(market.codeMarket) ?? "",
        currency,
        last: str(q.last),
        datetimeLast: str(q.datetimeLast),
      });
    }
    return { name: str(data.instrument?.name), isin: str(data.instrument?.isin), list: out };
  };

  const listings = async (entityType: string, entityValue: string) =>
    (await instrument(entityType, entityValue)).list;

  const daily = async (key: string, from: string): Promise<DailyBar[]> => {
    const k = parseOnvistaKey(key);
    // The service returns at most `range` from startDate; ask for 10 years at a time.
    const bars: DailyBar[] = [];
    let start = from;
    const today = now().toISOString().slice(0, 10);
    do {
      const data = (await get(
        `/instruments/${k.entityType}/${k.entityValue}/eod_history?idNotation=${k.idNotation}&range=Y10&startDate=${start}`,
      )) as { datetimeLast?: string[]; last?: string[] };
      const times = data.datetimeLast ?? [];
      const closes = data.last ?? [];
      for (const [i, t] of times.entries()) {
        const close = closes[i];
        if (close === undefined) continue;
        const date = new Date(Number(t) * 1000).toISOString().slice(0, 10);
        if (date >= from) bars.push({ date, close: parseDecimal(close) });
      }
      start = addYears(start, 10);
    } while (start < today);
    return bars;
  };

  const latest = async (key: string): Promise<Quote | null> => {
    const k = parseOnvistaKey(key);
    let list: OnvistaListing[];
    try {
      list = await listings(k.entityType, k.entityValue);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
    const q = list.find((l) => l.idNotation === k.idNotation);
    if (!q?.last || !q.datetimeLast) return null;
    return { price: parseDecimal(q.last), asOf: new Date(q.datetimeLast).toISOString() };
  };

  return { id: "onvista", daily, intraday: async () => [], latest, search, listings, instrument };
}
