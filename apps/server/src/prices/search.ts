import { ISIN_PATTERN, isinNeighbours } from "@broke/domain";
import type { AssetType, TaxClass } from "../db/schema.ts";
import { HttpError } from "./http.ts";
import type { OnvistaClient, OnvistaListing, OnvistaSearchResult } from "./onvista.ts";
import { onvistaKey } from "./onvista.ts";
import type { OpenFigiClient } from "./openfigi.ts";
import type { AssetCandidate, PriceProvider } from "./types.ts";

export { ISIN_PATTERN };

/**
 * Finds assets by ISIN, ticker or name and decides where their prices come from, in the D13
 * order: Borsa Italiana (`<ISIN>.MOT` for bonds, else the Milan ticker from OpenFIGI as `.ETF`
 * then `.MTA`), then onvista (German venues first), else no provider (manual price).
 */
export function assetSearch(deps: {
  borsa: PriceProvider;
  onvista: OnvistaClient;
  figi: OpenFigiClient;
}) {
  const { borsa, onvista, figi } = deps;

  /** A Borsa key is valid when it has at least one recent daily close. */
  async function borsaQuote(key: string) {
    try {
      return await borsa.latest(key);
    } catch {
      return null;
    }
  }

  /** The last close of a bond no longer quoted: a matured one keeps its history. */
  async function borsaLastClose(key: string) {
    try {
      return (await borsa.daily(key, "2000-01-01")).at(-1)?.close ?? null;
    } catch {
      return null;
    }
  }

  function typeFrom(
    onv: OnvistaSearchResult | undefined,
    figiType: string,
    name: string,
  ): AssetType | null {
    if (onv?.entityType === "CRYPTO") return "crypto";
    if (/\b(ETC|ETN|ETP)\b/i.test(name) || /physical/i.test(name)) return "etc_etn";
    if (onv?.entityType === "BOND") return "bond";
    if (onv?.entitySubType === "ETF" || figiType === "ETP") return "etf";
    if (onv?.entityType === "STOCK" || /common stock/i.test(figiType)) return "stock";
    return null;
  }

  /** onvista names a crypto-asset by its pair ("Bitcoin Kurs in Euro"). */
  const cleanName = (r: OnvistaSearchResult): string =>
    r.entityType === "CRYPTO" ? r.name.replace(/\s+Kurs in (Euro|US Dollar)$/i, "") : r.name;

  function onvistaPreferred(list: OnvistaListing[]): OnvistaListing | undefined {
    const order = ["_GER", "_GAT", "_FRA", "_TRO", "_STU", "_MUN"];
    for (const code of order) {
      const hit = list.find((l) => l.codeMarket === code && l.last);
      if (hit) return hit;
    }
    return list.find((l) => l.currency === "EUR" && l.last) ?? list.find((l) => l.last);
  }

  async function onvistaByIsin(isin: string): Promise<OnvistaSearchResult | undefined> {
    try {
      // An index has an ISIN too, but cannot be held.
      return (await onvista.search(isin)).find((r) => r.isin === isin && r.entityType !== "INDEX");
    } catch {
      return undefined;
    }
  }

  /** What was resolved lately, so that creating an asset does not ask the sources again. */
  const resolved = new Map<string, { candidate: AssetCandidate; at: number }>();
  const RECENT_MS = 60 * 60_000;

  function remember(c: AssetCandidate | null): AssetCandidate | null {
    if (c?.provider && c.priceKey) {
      if (resolved.size > 1000) resolved.clear();
      const key = `${c.provider}|${c.priceKey}`;
      // The same listing found by its placement ISIN and by its trading one: keep both.
      const before = recent(c.provider, c.priceKey)?.isins ?? [];
      const isins = [...new Set([...c.isins, ...before])];
      resolved.set(key, { candidate: { ...c, isins }, at: Date.now() });
    }
    return c;
  }

  async function resolveIsin(isin: string): Promise<AssetCandidate | null> {
    return remember((await resolveNow(isin)) ?? (await byPlacementIsin(isin)));
  }

  function recent(provider: string, priceKey: string): AssetCandidate | null {
    const hit = resolved.get(`${provider}|${priceKey}`);
    return hit && Date.now() - hit.at < RECENT_MS ? hit.candidate : null;
  }

  /** A bond quoted on MOT under this ISIN, priced by Borsa: its last price, or its last close. */
  async function motCandidate(
    isin: string,
    onv: OnvistaSearchResult | undefined,
  ): Promise<AssetCandidate | null> {
    const key = `${isin}.MOT`;
    const lastPrice = (await borsaQuote(key))?.price ?? (await borsaLastClose(key));
    if (!lastPrice) return null;
    const figiBond = await figi.bondByIsin(isin).catch(() => null);
    return {
      name: onv?.name ?? figiBond?.description ?? isin,
      type: "bond",
      bond: {
        government: figiBond?.government ?? false,
        couponRate: figiBond?.couponRate ?? null,
        maturityDate: figiBond?.maturityDate ?? null,
        // Italian BTPs pay twice a year; zero-coupon bills once (at maturity). BTP Valore (four times or
        // two, by issue) and others: ask.
        couponFrequency:
          figiBond?.couponRate === "0"
            ? 1
            : !figiBond?.retail && /^BTPS?\b/.test(figiBond?.description ?? "")
              ? 2
              : null,
      },
      isins: [isin],
      ticker: null,
      exchange: "MOT",
      currency: "EUR",
      provider: "borsa_italiana",
      priceKey: key,
      lastPrice,
    };
  }

  /**
   * An Italian government bond bought at issue has a placement ISIN that no source knows; its
   * trading ISIN has the national number next to it (D39). A neighbour counts only when it is
   * quoted on MOT and OpenFIGI calls it a government bond; when both do, only a single retail
   * issue (BTP Valore) is taken, else nothing is guessed. Both ISINs stay, the trading one first.
   */
  async function byPlacementIsin(isin: string): Promise<AssetCandidate | null> {
    if (!isin.startsWith("IT")) return null;
    const found: { candidate: AssetCandidate; retail: boolean }[] = [];
    for (const next of isinNeighbours(isin)) {
      const hit = await motCandidate(next, undefined);
      if (hit?.bond?.government) {
        const retail = (await figi.bondByIsin(next).catch(() => null))?.retail ?? false;
        found.push({ candidate: hit, retail });
      }
    }
    const retail = found.filter((f) => f.retail);
    const pick = found.length === 1 ? found[0] : retail.length === 1 ? retail[0] : undefined;
    if (!pick) return null;
    const trading = pick.candidate.isins[0] as string;
    const onv = await onvistaByIsin(trading);
    return { ...pick.candidate, name: onv?.name ?? pick.candidate.name, isins: [trading, isin] };
  }

  async function resolveNow(isin: string): Promise<AssetCandidate | null> {
    const onv = await onvistaByIsin(isin);
    // Italian shares have ISINs that start like those of government bonds.
    const isBond = onv ? onv.entityType === "BOND" : /^IT000/.test(isin);
    const onMot = () => motCandidate(isin, onv);

    if (isBond) {
      const hit = await onMot();
      if (hit) return hit;
    }
    if (onv?.entityType !== "BOND") {
      const listing = await figi.milanByIsin(isin).catch(() => null);
      if (listing) {
        for (const suffix of ["ETF", "MTA"] as const) {
          const key = `${listing.ticker}.${suffix}`;
          const q = await borsaQuote(key);
          if (q) {
            const name = onv?.name ?? listing.name;
            return {
              name,
              type: typeFrom(onv, listing.securityType, `${name} ${listing.name}`),
              isins: [isin],
              ticker: listing.ticker,
              exchange: suffix === "ETF" ? "ETFplus" : "Euronext Milan",
              currency: "EUR",
              provider: "borsa_italiana",
              priceKey: key,
              lastPrice: q.price,
            };
          }
        }
      }
      // Foreign government bonds on MOT are not always known to onvista.
      if (!onv && !isBond) {
        const hit = await onMot();
        if (hit) return hit;
      }
    }

    if (onv) {
      const list = await onvista.listings(onv.entityType, onv.entityValue).catch(() => []);
      const pick = onvistaPreferred(list);
      if (pick) {
        return {
          name: cleanName(onv),
          type: typeFrom(onv, "", onv.name),
          isins: [isin],
          ticker: onv.symbol,
          exchange: pick.market,
          currency: pick.currency,
          provider: "onvista",
          priceKey: onvistaKey({
            entityType: onv.entityType,
            entityValue: onv.entityValue,
            idNotation: pick.idNotation,
          }),
          lastPrice: pick.last,
        };
      }
      return {
        name: onv.name,
        type: typeFrom(onv, "", onv.name),
        isins: [isin],
        ticker: onv.symbol,
        exchange: null,
        currency: null,
        provider: null,
        priceKey: null,
        lastPrice: null,
      };
    }
    return null;
  }

  async function byMilanTicker(ticker: string): Promise<AssetCandidate | null> {
    const listing = await figi.milanByTicker(ticker).catch(() => null);
    if (!listing) return null;
    for (const suffix of ["ETF", "MTA"] as const) {
      const key = `${listing.ticker}.${suffix}`;
      const q = await borsaQuote(key);
      if (q) {
        return {
          name: listing.name,
          type: typeFrom(undefined, listing.securityType, listing.name),
          isins: [],
          ticker: listing.ticker,
          exchange: suffix === "ETF" ? "ETFplus" : "Euronext Milan",
          currency: "EUR",
          provider: "borsa_italiana",
          priceKey: key,
          lastPrice: q.price,
        };
      }
    }
    return null;
  }

  /**
   * Results for a free-text query. An ISIN is resolved completely; a ticker is tried in Milan;
   * names go to onvista, whose results are resolved when the user picks one (by ISIN).
   */
  async function search(query: string): Promise<AssetCandidate[]> {
    const q = query.trim();
    const upper = q.toUpperCase();
    if (ISIN_PATTERN.test(upper)) {
      const hit = await resolveIsin(upper);
      return hit ? [hit] : [];
    }
    const out: AssetCandidate[] = [];
    if (/^[A-Z0-9]{1,8}$/.test(upper)) {
      const hit = await byMilanTicker(upper);
      if (hit) out.push(hit);
    }
    if (q.length >= 3) {
      const results = await onvista.search(q).catch(() => []);
      for (const r of results.slice(0, 15)) {
        if (!r.isin || out.some((c) => c.isins.includes(r.isin as string))) continue;
        if (!["STOCK", "FUND", "BOND", "CRYPTO"].includes(r.entityType)) continue;
        // A crypto-asset is listed once per currency: the one in euro.
        if (r.entityType === "CRYPTO" && !r.entityValue.endsWith("EUR")) continue;
        if (r.entityType === "FUND" && r.entitySubType !== "ETF") continue; // mutual funds are out of scope
        out.push({
          name: cleanName(r),
          type: typeFrom(r, "", r.name),
          isins: [r.isin],
          ticker: r.symbol,
          exchange: null,
          currency: null,
          provider: null,
          priceKey: null,
          lastPrice: null,
        });
      }
    }
    return out;
  }

  /**
   * A crypto-asset by its symbol (BTC), quoted in euro: what a broker's file gives for it instead
   * of an ISIN. Null when onvista has no such pair.
   */
  async function resolveCrypto(symbol: string): Promise<AssetCandidate | null> {
    return remember(await cryptoNow(symbol));
  }

  async function cryptoNow(symbol: string): Promise<AssetCandidate | null> {
    const upper = symbol.trim().toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(upper)) return null;
    let found: Awaited<ReturnType<OnvistaClient["instrument"]>>;
    try {
      found = await onvista.instrument("CRYPTO", `${upper}EUR`);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
    const pick = found.list.find((l) => l.currency === "EUR" && l.last);
    if (!pick || !found.name) return null;
    return {
      name: found.name,
      type: "crypto",
      isins: found.isin && ISIN_PATTERN.test(found.isin) ? [found.isin] : [],
      ticker: upper,
      exchange: pick.market,
      currency: "EUR",
      provider: "onvista",
      priceKey: onvistaKey({
        entityType: "CRYPTO",
        entityValue: `${upper}EUR`,
        idNotation: pick.idNotation,
      }),
      lastPrice: pick.last,
    };
  }

  /** An index of the source with its own series; indications of banks and brokers are left out. */
  async function resolveIndex(entityValue: string) {
    const { name, list } = await onvista.instrument("INDEX", entityValue);
    const quoted = list.filter((l) => l.last);
    const pick = quoted.find((l) => !/indikation/i.test(l.market)) ?? quoted[0];
    if (!pick || !name) return null;
    return {
      name,
      exchange: pick.market,
      currency: pick.currency,
      priceKey: onvistaKey({ entityType: "INDEX", entityValue, idNotation: pick.idNotation }),
    };
  }

  return {
    search,
    resolveIsin,
    resolveCrypto,
    recent,
    /** To call before resolving many ISINs: OpenFIGI allows few requests, but takes many at once. */
    prime: (isins: readonly string[]) => figi.prime(isins),
    resolveIndex,
    /** Everything the source lists, indices included. */
    raw: (query: string) => onvista.search(query),
  };
}

export type AssetSearch = ReturnType<typeof assetSearch>;

/** Government bonds of Italy and white-list states are taxed at 12.5% (concept). Proposed, editable. */
export function proposedTaxClass(
  type: AssetType | null,
  isin: string | undefined,
  name: string,
  government?: boolean,
): TaxClass {
  if (type !== "bond") return "standard";
  if (government) return "government";
  if (isin?.startsWith("IT") && /\b(BTP|BOT|CCT|CTZ|B\.T\.P|Republik|Repubblica)\b/i.test(name)) {
    return "government";
  }
  if (
    /(Republi|Kingdom|Königreich|Bundesrepublik|Bund\b|Österreich|Austria|France|Frankreich|Spain|Spanien|Treasury|Government|Gov\b|Staat)/i.test(
      name,
    )
  ) {
    return "government";
  }
  return "standard";
}
