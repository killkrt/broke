import { borsaItaliana } from "../src/prices/borsa.ts";
import { onvistaComposition } from "../src/prices/composition.ts";
import { ecb } from "../src/prices/ecb.ts";
import type { HttpClient } from "../src/prices/http.ts";
import { onvista } from "../src/prices/onvista.ts";
import { openFigi } from "../src/prices/openfigi.ts";
import { assetSearch } from "../src/prices/search.ts";

/** The instant the fixtures were recorded; tests run with the clock frozen here. */
export const RECORDED_AT = new Date("2026-11-29T20:00:00Z");

export function clients(http: HttpClient) {
  const now = () => RECORDED_AT;
  const borsa = borsaItaliana(http, now);
  const onv = onvista(http, now);
  const figi = openFigi(http);
  return {
    borsa,
    onvista: onv,
    figi,
    ecb: ecb(http),
    composition: onvistaComposition(http),
    search: assetSearch({ borsa, onvista: onv, figi }),
  };
}

/**
 * Every provider call the tests make. `scripts/record-price-fixtures.ts` runs these against the
 * real services once and stores the answers; tests replay them.
 */
export const scenarios = {
  searchSwdaByIsin: (c: ReturnType<typeof clients>) => c.search.search("IE00B4L5Y983"),
  searchBtpByIsin: (c: ReturnType<typeof clients>) => c.search.search("IT0005547408"),
  searchXetraEtfByIsin: (c: ReturnType<typeof clients>) => c.search.search("IE0000UJ3480"),
  searchEtcByIsin: (c: ReturnType<typeof clients>) => c.search.search("IE00B579F325"),
  searchTicker: (c: ReturnType<typeof clients>) => c.search.search("LDO"),
  searchName: (c: ReturnType<typeof clients>) => c.search.search("vanguard all-world"),
  searchBtpValoreByIsin: (c: ReturnType<typeof clients>) => c.search.search("IT0005594483"),
  searchBtpValore2032ByPlacementIsin: (c: ReturnType<typeof clients>) =>
    c.search.search("IT0005672016"),
  searchBtpValore2030ByPlacementIsin: (c: ReturnType<typeof clients>) =>
    c.search.search("IT0005594491"),
  importBtpValoreByPlacementIsin: async (c: ReturnType<typeof clients>) => {
    await c.search.prime(["IT0005672016"]);
    return c.search.resolveIsin("IT0005672016");
  },
  searchUnknown: (c: ReturnType<typeof clients>) => c.search.search("XS0000000009"),
  dailySwda: (c: ReturnType<typeof clients>) => c.borsa.daily("SWDA.ETF", "2016-11-29"),
  dailySwdaRecent: (c: ReturnType<typeof clients>) => c.borsa.daily("SWDA.ETF", "2026-11-20"),
  dailyBtp: (c: ReturnType<typeof clients>) => c.borsa.daily("IT0005547408.MOT", "2016-11-29"),
  intradaySwda: (c: ReturnType<typeof clients>) => c.borsa.intraday("SWDA.ETF"),
  latestMaturedBot: (c: ReturnType<typeof clients>) => c.borsa.latest("IT0005655037.MOT"),
  dailyOnvista: (c: ReturnType<typeof clients>) =>
    c.onvista.daily("FUND/242988611@429795400", "2016-11-29"),
  latestOnvista: (c: ReturnType<typeof clients>) => c.onvista.latest("FUND/242988611@429795400"),
  fxUsd: (c: ReturnType<typeof clients>) => c.ecb.rates(["USD"], "2016-11-29"),
  fxUsdRecent: (c: ReturnType<typeof clients>) => c.ecb.rates(["USD"], "2026-11-30"),
  shortTermRate: (c: ReturnType<typeof clients>) => c.ecb.shortTermRate("2016-11-29"),
  countriesSwda: (c: ReturnType<typeof clients>) => c.composition("etf", "IE00B4L5Y983"),
  countryStock: (c: ReturnType<typeof clients>) => c.composition("stock", "NL0011585146"),
  countryBond: (c: ReturnType<typeof clients>) => c.composition("bond", "XS2571924070"),
  indexMsciWorld: (c: ReturnType<typeof clients>) => c.search.resolveIndex("10370091"),
  indexSp500: (c: ReturnType<typeof clients>) => c.search.resolveIndex("4359526"),
  searchIndex: (c: ReturnType<typeof clients>) => c.search.raw("FTSE MIB"),
  dailyIndex: (c: ReturnType<typeof clients>) =>
    c.onvista.daily("INDEX/4359526@4359526", "2016-11-29"),
  latestIndex: (c: ReturnType<typeof clients>) => c.onvista.latest("INDEX/4359526@4359526"),
  searchIndexIsin: (c: ReturnType<typeof clients>) => c.search.search("US78378X1072"),
  compositionBondEtf: (c: ReturnType<typeof clients>) => c.composition("etf", "IE00B3F81R35"),
  compositionMultiAsset: (c: ReturnType<typeof clients>) => c.composition("etf", "LU0397221945"),
  compositionSectorEtf: (c: ReturnType<typeof clients>) => c.composition("etf", "IE00BM67HT60"),
  compositionGoldEtc: (c: ReturnType<typeof clients>) => c.composition("etf", "IE00B579F325"),
  countryUnknown: (c: ReturnType<typeof clients>) => c.composition("stock", "XS0000000009"),
} as const;
