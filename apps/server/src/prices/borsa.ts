import { parseDecimal } from "@broke/domain";
import { type HttpClient, ok, parseJsonExact } from "./http.ts";
import { romeWallClockToUtc, utcDate } from "./time.ts";
import type { DailyBar, IntradayBar, PriceProvider, Quote } from "./types.ts";

/**
 * Borsa Italiana chart service (D13): unofficial and keyless; prices about 15 minutes delayed.
 * Keys are Borsa topics: `<ticker>.ETF` (ETFplus, ETCs included), `<ticker>.MTA` (shares, including
 * the GEM segment), `<ISIN>.MOT` (bonds).
 *
 * Rows are `[time, price, open, high, low, close, volume]`. Daily rows are midnight "UTC" of the
 * session date and `price` is Borsa's reference price; intraday rows encode Rome wall-clock time
 * as if it were UTC and `close` is the last trade of the minute.
 */
const ENDPOINT =
  "https://charts.borsaitaliana.it/charts/services/ChartWService.asmx/GetPricesWithVolume";

type TimeFrame = "1d" | "1m" | "1y" | "10y";

export function borsaItaliana(http: HttpClient, now: () => Date = () => new Date()): PriceProvider {
  async function rows(key: string, sampleTime: "1d" | "1mm", timeFrame: TimeFrame) {
    const body = JSON.stringify({
      request: {
        SampleTime: sampleTime,
        TimeFrame: timeFrame,
        RequestedDataSetType: "ohlc",
        ChartPriceType: "price",
        Key: key,
        OffSet: 0,
        FromDate: null,
        ToDate: null,
        UseDelay: true,
        KeyType: "Topic",
        KeyType2: "Topic",
        Language: "it-IT",
      },
    });
    const text = await ok(http, {
      method: "POST",
      url: ENDPOINT,
      body,
      headers: { "content-type": "application/json; charset=UTF-8" },
    });
    const parsed = parseJsonExact(text) as { d?: unknown };
    if (!Array.isArray(parsed.d)) return [];
    return parsed.d.filter(
      (r): r is string[] =>
        Array.isArray(r) && r.length >= 6 && r.every((v) => typeof v === "string"),
    );
  }

  const daily = async (key: string, from: string): Promise<DailyBar[]> => {
    const days = (now().getTime() - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
    const timeFrame: TimeFrame = days <= 25 ? "1m" : days <= 350 ? "1y" : "10y";
    return (await rows(key, "1d", timeFrame))
      .map((r) => ({ date: utcDate(Number(r[0])), close: parseDecimal(r[1] as string) }))
      .filter((b) => b.date >= from);
  };

  const intraday = async (key: string): Promise<IntradayBar[]> =>
    (await rows(key, "1mm", "1d")).map((r) => ({
      at: romeWallClockToUtc(Number(r[0])).toISOString(),
      price: parseDecimal(r[5] as string),
    }));

  const latest = async (key: string): Promise<Quote | null> => {
    const bars = await intraday(key);
    const last = bars.at(-1);
    if (last) return { price: last.price, asOf: last.at, bars };
    // No intraday bars (some bonds): the last daily close, timed at the end of the session.
    const days = await rows(key, "1d", "1m");
    const row = days.at(-1);
    if (!row) return null;
    const closeAt = Number(row[0]) + (17 * 60 + 30) * 60_000;
    return {
      price: parseDecimal(row[1] as string),
      asOf: romeWallClockToUtc(closeAt).toISOString(),
    };
  };

  return { id: "borsa_italiana", daily, intraday, latest };
}
