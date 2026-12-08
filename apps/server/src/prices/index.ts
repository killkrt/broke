import type { Db } from "../db/database.ts";
import { borsaItaliana } from "./borsa.ts";
import { compositionService, onvistaComposition } from "./composition.ts";
import { ecb } from "./ecb.ts";
import type { HttpClient } from "./http.ts";
import { onvista } from "./onvista.ts";
import { openFigi } from "./openfigi.ts";
import { type AssetSearch, assetSearch } from "./search.ts";
import { type Logger, type PriceService, priceService } from "./service.ts";

export interface Prices {
  readonly service: PriceService;
  readonly search: AssetSearch;
}

/** Wires every provider on one HTTP client: the real network in production, fixtures in tests. */
export function createPrices(
  db: Db,
  http: HttpClient,
  opts: { now?: () => Date; log?: Logger } = {},
): Prices {
  const now = opts.now ?? (() => new Date());
  const borsa = borsaItaliana(http, now);
  const onv = onvista(http, now);
  const figi = openFigi(http);
  const composition = compositionService({
    db,
    source: onvistaComposition(http),
    now,
    log: opts.log ?? { info: () => {}, warn: () => {} },
  });
  return {
    service: priceService({
      db,
      providers: { borsa_italiana: borsa, onvista: onv },
      ecb: ecb(http),
      now,
      refreshReference: composition.refreshDue,
      ...(opts.log ? { log: opts.log } : {}),
    }),
    search: assetSearch({ borsa, onvista: onv, figi }),
  };
}
