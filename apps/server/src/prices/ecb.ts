import { parseDecimal } from "@broke/domain";
import { type HttpClient, ok } from "./http.ts";

/**
 * ECB reference rates (D13), official. Rates are units of currency per 1 EUR, as domain.md wants.
 * Published on TARGET working days around 16:00 CET.
 */
const API = "https://data-api.ecb.europa.eu/service/data/EXR";

const ESTR = "https://data-api.ecb.europa.eu/service/data/EST/B.EU000A2X2A25.WT";

export interface RiskFreeRate {
  readonly date: string;
  /** Percent per year. */
  readonly rate: string;
}

export interface FxRate {
  readonly currency: string;
  readonly date: string;
  readonly rate: string;
}

export function ecb(http: HttpClient) {
  return {
    async rates(currencies: readonly string[], from: string): Promise<FxRate[]> {
      const list = currencies.filter((c) => /^[A-Z]{3}$/.test(c) && c !== "EUR");
      if (list.length === 0) return [];
      const res = await http({
        method: "GET",
        url: `${API}/D.${list.join("+")}.EUR.SP00.A?startPeriod=${from}&format=csvdata&detail=dataonly`,
      });
      // The ECB answers 404 when there is no observation in the period (e.g. a weekend).
      if (res.status === 404) return [];
      const text = await ok(async () => res, { method: "GET", url: API });
      if (text.trim() === "") return []; // no observation yet (weekend, holiday, before 16:00)
      const [header, ...lines] = text.trim().split(/\r?\n/);
      const cols = (header ?? "").split(",");
      const iCur = cols.indexOf("CURRENCY");
      const iDate = cols.indexOf("TIME_PERIOD");
      const iValue = cols.indexOf("OBS_VALUE");
      if (iCur < 0 || iDate < 0 || iValue < 0) throw new Error("Unexpected ECB CSV header");
      const out: FxRate[] = [];
      for (const line of lines) {
        const f = line.split(",");
        const value = f[iValue];
        if (!value) continue; // missing observation (holiday)
        out.push({
          currency: f[iCur] as string,
          date: f[iDate] as string,
          rate: parseDecimal(value),
        });
      }
      return out;
    },

    /**
     * The euro short-term rate (€STR), volume-weighted trimmed mean, percent per year: one value
     * per TARGET day from `from` on, published the morning after. Since 2019-10-01.
     */
    async shortTermRate(from: string): Promise<RiskFreeRate[]> {
      const url = `${ESTR}?startPeriod=${from}&format=csvdata&detail=dataonly`;
      const res = await http({ method: "GET", url });
      if (res.status === 404) return [];
      const text = await ok(async () => res, { method: "GET", url: ESTR });
      if (text.trim() === "") return [];
      const [header, ...lines] = text.trim().split(/\r?\n/);
      const cols = (header ?? "").split(",");
      const iDate = cols.indexOf("TIME_PERIOD");
      const iValue = cols.indexOf("OBS_VALUE");
      if (iDate < 0 || iValue < 0) throw new Error("Unexpected ECB CSV header");
      const out: RiskFreeRate[] = [];
      for (const line of lines) {
        const f = line.split(",");
        const value = f[iValue];
        if (!value) continue;
        out.push({ date: f[iDate] as string, rate: parseDecimal(value) });
      }
      return out;
    },
  };
}

export type EcbClient = ReturnType<typeof ecb>;
