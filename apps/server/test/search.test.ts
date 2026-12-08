import { describe, expect, it } from "vitest";
import { HttpError } from "../src/prices/http.ts";
import { parseOnvistaKey } from "../src/prices/onvista.ts";
import { assetSearch } from "../src/prices/search.ts";

/** Sources that know one security each; everything else is not found. */
function search(entityType: "STOCK" | "BOND", quoted: string[], history: string[] = []) {
  return assetSearch({
    borsa: {
      id: "borsa_italiana",
      latest: async (key: string) =>
        quoted.includes(key) ? { price: "10", asOf: "2026-11-30T16:30:00.000Z" } : null,
      daily: async (key: string) =>
        history.includes(key) ? [{ date: "2026-06-09", close: "99.99" }] : [],
      intraday: async () => [],
    },
    onvista: {
      search: async (isin: string) => [
        { isin, name: "Nome", symbol: "X", entityType, entitySubType: "", entityValue: "1" },
      ],
      listings: async () => [],
    },
    figi: {
      prime: async () => {},
      milanByIsin: async () => ({ ticker: "LDO", name: "LEONARDO", securityType: "Common Stock" }),
      milanByTicker: async () => null,
      bondByIsin: async () => ({
        name: "BOTS",
        description: "BOTS 0 06/12/26",
        government: true,
        retail: false,
        couponRate: "0",
        maturityDate: "2026-06-12",
      }),
    },
    // biome-ignore lint/suspicious/noExplicitAny: only what the search uses
  } as any);
}

describe("asset search", () => {
  it("does not take an Italian share for a government bond", async () => {
    expect(await search("STOCK", ["LDO.MTA"]).resolveIsin("IT0003856405")).toMatchObject({
      type: "stock",
      priceKey: "LDO.MTA",
    });
  });

  it("keeps the source of a matured bond that only has its history", async () => {
    expect(
      await search("BOND", [], ["IT0005655037.MOT"]).resolveIsin("IT0005655037"),
    ).toMatchObject({
      type: "bond",
      priceKey: "IT0005655037.MOT",
      lastPrice: "99.99",
      bond: { maturityDate: "2026-06-12", couponFrequency: 1 },
    });
  });

  it("finds a crypto-asset by its symbol, quoted in euro, and by name", async () => {
    const listing = (currency: string, idNotation: string) => ({
      idNotation,
      market: "Bitfinex",
      codeMarket: "_BFN",
      currency,
      last: "48107",
      datetimeLast: null,
    });
    const s = assetSearch({
      onvista: {
        instrument: async (type: string, value: string) => {
          if (type !== "CRYPTO" || value !== "BTCEUR")
            throw new HttpError({ method: "GET", url: "https://api.onvista.de/x" }, 404);
          return {
            name: "Bitcoin",
            isin: "EU000A2YZK67",
            list: [listing("USD", "2"), listing("EUR", "1")],
          };
        },
        search: async () => [
          {
            entityType: "CRYPTO",
            entitySubType: null,
            entityValue: "BTCUSD",
            name: "Bitcoin (BTC) Kurs in US Dollar",
            isin: "XC000A2YY636",
            symbol: null,
          },
          {
            entityType: "CRYPTO",
            entitySubType: null,
            entityValue: "BTCEUR",
            name: "Bitcoin Kurs in Euro",
            isin: "EU000A2YZK67",
            symbol: null,
          },
        ],
      },
      figi: { milanByTicker: async () => null },
      // biome-ignore lint/suspicious/noExplicitAny: only what the search uses
    } as any);
    const c = await s.resolveCrypto("btc");
    expect(c).toMatchObject({
      name: "Bitcoin",
      type: "crypto",
      isins: ["EU000A2YZK67"],
      ticker: "BTC",
      currency: "EUR",
      provider: "onvista",
      priceKey: "CRYPTO/BTCEUR@1",
    });
    expect(s.recent("onvista", "CRYPTO/BTCEUR@1")).toEqual(c);
    expect(parseOnvistaKey("CRYPTO/BTCEUR@1")).toEqual({
      entityType: "CRYPTO",
      entityValue: "BTCEUR",
      idNotation: "1",
    });
    expect(await s.resolveCrypto("ENI")).toBeNull();
    expect((await s.search("Bitcoin")).map((r) => [r.name, r.type, r.isins])).toEqual([
      ["Bitcoin", "crypto", ["EU000A2YZK67"]],
    ]);
  });

  describe("placement ISIN of a bond bought at issue", () => {
    /** Sources that know nothing of the searched ISIN; `bonds` are what OpenFIGI says of others. */
    function sources(
      quoted: string[],
      bonds: Record<string, { government: boolean; retail: boolean }>,
    ) {
      const asked: string[] = [];
      const s = assetSearch({
        borsa: {
          id: "borsa_italiana",
          latest: async (key: string) => {
            asked.push(key);
            return quoted.includes(key) ? { price: "99", asOf: "2026-12-07T16:30:00.000Z" } : null;
          },
          daily: async () => [],
          intraday: async () => [],
        },
        onvista: { search: async () => [], listings: async () => [] },
        figi: {
          prime: async () => {},
          milanByIsin: async () => null,
          milanByTicker: async () => null,
          bondByIsin: async (isin: string) => {
            const b = bonds[isin];
            return b
              ? {
                  name: "X",
                  description: "BTPS 2.6 10/28/32",
                  couponRate: "2.6",
                  maturityDate: "2032-10-28",
                  ...b,
                }
              : null;
          },
        },
        // biome-ignore lint/suspicious/noExplicitAny: only what the search uses
      } as any);
      return { s, asked };
    }

    it("refuses a neighbour that is not a government bond", async () => {
      const { s } = sources(["IT0005672024.MOT"], {
        IT0005672024: { government: false, retail: false },
      });
      expect(await s.resolveIsin("IT0005672016")).toBeNull();
    });

    it("refuses a neighbour not quoted on MOT", async () => {
      const { s } = sources([], { IT0005672024: { government: true, retail: true } });
      expect(await s.resolveIsin("IT0005672016")).toBeNull();
    });

    it("takes only a retail issue, and only when one neighbour is", async () => {
      const both = ["IT0005672008.MOT", "IT0005672024.MOT"];
      const { s } = sources(both, {
        IT0005672008: { government: true, retail: false },
        IT0005672024: { government: true, retail: true },
      });
      expect((await s.resolveIsin("IT0005672016"))?.isins).toEqual([
        "IT0005672024",
        "IT0005672016",
      ]);
      // A plain BTP next to a number nobody knows: not issued yet, or not listed yet.
      const { s: plain } = sources(["IT0005672024.MOT"], {
        IT0005672024: { government: true, retail: false },
      });
      expect(await plain.resolveIsin("IT0005672016")).toBeNull();
      const { s: twice } = sources(both, {
        IT0005672008: { government: true, retail: true },
        IT0005672024: { government: true, retail: true },
      });
      expect(await twice.resolveIsin("IT0005672016")).toBeNull();
    });

    it("does not try a foreign ISIN", async () => {
      const { s, asked } = sources([], {});
      expect(await s.resolveIsin("DE000A1EWWW0")).toBeNull();
      expect(asked.filter((k) => k !== "DE000A1EWWW0.MOT")).toEqual([]);
    });
  });
});
