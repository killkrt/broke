import { type HttpClient, ok } from "./http.ts";

/** OpenFIGI (keyless, 25 requests a minute): maps an ISIN or a ticker to its listing in Milan. */
const API = "https://api.openfigi.com/v3/mapping";

export interface FigiListing {
  readonly ticker: string;
  readonly name: string;
  readonly securityType: string;
}

/** What OpenFIGI says about a bond: e.g. ticker "BTPS 3.35 05/14/30", sector "Govt". */
export interface FigiBond {
  readonly name: string;
  readonly description: string;
  readonly government: boolean;
  /** A BTP Valore: the description does not tell how many coupons it pays a year. */
  readonly retail: boolean;
  /** Annual coupon in percent as a decimal string, when the description carries it. */
  readonly couponRate: string | null;
  readonly maturityDate: string | null;
}

/** Parses "<issuer> <rate> <MM/DD/YY>" descriptions such as "BTPS 3.35 05/14/30" or "BOTS 0 06/12/26". */
export function parseBondDescription(text: string): {
  couponRate: string | null;
  maturityDate: string | null;
} {
  const m = /\s(\d+(?:\.\d+)?)\s+(\d{2})\/(\d{2})\/(\d{2})\b/.exec(text);
  if (!m) return { couponRate: null, maturityDate: null };
  const year = 2000 + Number(m[4]);
  return { couponRate: m[1] as string, maturityDate: `${year}-${m[2]}-${m[3]}` };
}

type Rows = Record<string, unknown>[];

/** Jobs a keyless request may carry. */
const BATCH = 10;

async function post(http: HttpClient, jobs: Record<string, string>[]): Promise<Rows[]> {
  const text = await ok(http, {
    method: "POST",
    url: API,
    body: JSON.stringify(jobs),
    headers: { "content-type": "application/json" },
  });
  const results = JSON.parse(text) as { data?: Rows; error?: string }[];
  return jobs.map((_, i) => {
    const r = results[i];
    // "Not found" comes as a warning; an error says nothing about the security.
    if (!r || r.error) throw new Error(`OpenFIGI: ${r?.error ?? "no answer"}`);
    return r.data ?? [];
  });
}

const PRIMED_MAX = 2000;
const EMPTY_MS = 60 * 60_000;

export function openFigi(http: HttpClient) {
  /** Answers asked in batches ahead of time; an empty one may change when a security is new. */
  const primed = new Map<string, { rows: Rows; at: number }>();
  const known = (job: Record<string, string>): Rows | undefined => {
    const hit = primed.get(JSON.stringify(job));
    if (hit && hit.rows.length === 0 && Date.now() - hit.at > EMPTY_MS) return undefined;
    return hit?.rows;
  };

  async function rows(job: Record<string, string>): Promise<Rows> {
    return known(job) ?? (await post(http, [job]))[0] ?? [];
  }

  const inMilan = (job: Record<string, string>) => ({ ...job, exchCode: "IM" });
  const byIsin = (isin: string) => ({ idType: "ID_ISIN", idValue: isin });

  /** Asks for many ISINs at once, so that the searches that follow stay within the limit. */
  async function prime(isins: readonly string[]): Promise<void> {
    const ask = async (jobs: Record<string, string>[]) => {
      const todo = jobs.filter((j) => known(j) === undefined);
      for (let i = 0; i < todo.length; i += BATCH) {
        const batch = todo.slice(i, i + BATCH);
        const found = await post(http, batch);
        if (primed.size > PRIMED_MAX) primed.clear();
        for (const [k, job] of batch.entries())
          primed.set(JSON.stringify(job), { rows: found[k] ?? [], at: Date.now() });
      }
    };
    await ask(isins.map((i) => inMilan(byIsin(i))));
    // Bonds are not listed there for OpenFIGI: ask what they are.
    await ask(isins.filter((i) => known(inMilan(byIsin(i)))?.length === 0).map((i) => byIsin(i)));
  }

  async function map(job: Record<string, string>): Promise<FigiListing | null> {
    const first = (await rows(inMilan(job)))[0];
    if (!first || typeof first.ticker !== "string" || typeof first.name !== "string") return null;
    return {
      ticker: first.ticker,
      name: first.name,
      securityType: typeof first.securityType === "string" ? first.securityType : "",
    };
  }
  async function bondByIsin(isin: string): Promise<FigiBond | null> {
    const first = (await rows(byIsin(isin)))[0];
    if (!first || typeof first.name !== "string") return null;
    const description =
      typeof first.securityDescription === "string" ? first.securityDescription : first.name;
    // The description writes rates as fractions ("BTPS 1 3/4 07/01/24"), the ticker in decimals.
    const ticker = typeof first.ticker === "string" ? first.ticker : "";
    const fromTicker = parseBondDescription(` ${ticker}`);
    return {
      name: first.name,
      description,
      retail: /\bVALR\b/.test(ticker),
      government: first.marketSector === "Govt",
      ...(fromTicker.maturityDate ? fromTicker : parseBondDescription(` ${description}`)),
    };
  }

  return {
    prime,
    bondByIsin,
    milanByIsin: (isin: string) => map(byIsin(isin)),
    milanByTicker: (ticker: string) => map({ idType: "TICKER", idValue: ticker }),
  };
}

export type OpenFigiClient = ReturnType<typeof openFigi>;
