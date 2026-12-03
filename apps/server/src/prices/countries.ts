import { COUNTRY_CODES, dec, parseDecimal, toDecimalString } from "@broke/domain";
import type { Db } from "../db/database.ts";
import type { AssetType } from "../db/schema.ts";
import { type HttpClient, HttpError, ok, parseJsonExact } from "./http.ts";
import type { Logger } from "./service.ts";

/** Where each asset's money is (D18): onvista, by ISIN. */

export interface CountryData {
  /** Date of the published breakdown; null for a company's or issuer's country. */
  readonly asOf: string | null;
  readonly weights: readonly { readonly country: string; readonly percent: string }[];
}

/** Leveraged funds exceed 100; beyond this the figure is an error of the source. */
const MAX_PERCENT = 1000;

/** Names the source lists but that are no country: counted as "other" (domain.md). */
const NO_COUNTRY = "ZZ";

const GERMAN = new Intl.DisplayNames(["de"], { type: "region" });

const CODES = new Map<string, string>([
  ...COUNTRY_CODES.map((c): [string, string] => [(GERMAN.of(c) ?? c).toLowerCase(), c]),
  // Spellings of the source that differ from the standard ones.
  ["usa", "US"],
  ["großbritannien", "GB"],
  ["hongkong", "HK"],
  ["hong kong", "HK"],
  ["macao", "MO"],
  ["macau", "MO"],
  ["elfenbeinküste", "CI"],
  ["kayman inseln", "KY"],
  ["cayman inseln", "KY"],
  ["jungferninseln (british)", "VG"],
  ["surinam", "SR"],
  ["korea", "KR"],
  ["tschechische republik", "CZ"],
  ["russische föderation", "RU"],
]);

export function countryCode(germanName: string): string {
  return CODES.get(germanName.trim().toLowerCase()) ?? NO_COUNTRY;
}

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};

const single = (code: unknown): CountryData | null =>
  typeof code === "string" && /^[A-Z]{2}$/.test(code)
    ? { asOf: null, weights: [{ country: code, percent: "100" }] }
    : null;

export type CountrySource = (type: AssetType, isin: string) => Promise<CountryData | null>;

export function onvistaCountries(http: HttpClient): CountrySource {
  const get = async (path: string): Promise<Record<string, unknown> | null> => {
    try {
      return record(
        parseJsonExact(
          await ok(http, { method: "GET", url: `https://api.onvista.de/api/v1${path}` }),
        ),
      );
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) return null;
      throw e;
    }
  };

  return async (type, isin) => {
    switch (type) {
      case "etc_etn":
      case "crypto":
        return null;
      case "stock":
        return single(record((await get(`/stocks/ISIN:${isin}/snapshot`))?.company).isoCountry);
      case "bond": {
        const issuer = (await get(`/bonds/ISIN:${isin}/snapshot`))?.bondsIssuer;
        return single(record(issuer).isoCountry);
      }
      case "etf": {
        const breakdown = record((await get(`/funds/ISIN:${isin}/breakdowns`))?.countryBreakdown);
        const list = Array.isArray(breakdown.list) ? breakdown.list.map(record) : [];
        const sums = new Map<string, ReturnType<typeof dec>>();
        for (const row of list) {
          if (typeof row.nameBreakdown !== "string" || typeof row.investmentPct !== "string") {
            continue;
          }
          const percent = dec(parseDecimal(row.investmentPct));
          if (!percent.greaterThan(0) || percent.greaterThan(MAX_PERCENT)) continue;
          const code = countryCode(row.nameBreakdown);
          sums.set(code, percent.plus(sums.get(code) ?? 0));
        }
        if (sums.size === 0) return null;
        const date =
          typeof breakdown.dateMaintenance === "string"
            ? breakdown.dateMaintenance.slice(0, 10)
            : "";
        return {
          asOf: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
          weights: [...sums].map(([country, p]) => ({ country, percent: toDecimalString(p) })),
        };
      }
    }
  };
}

/** Published breakdowns are monthly. */
const REFRESH_MS = 7 * 24 * 60 * 60_000;
/** After a failure of the source, per asset. */
const RETRY_MS = 3 * 60 * 60_000;

/** Keeps the country weights of every asset that appears in a movement. */
export function countryService(deps: {
  db: Db;
  source: CountrySource;
  now: () => Date;
  log: Logger;
}) {
  const { db } = deps;
  const failed = new Map<number, number>();

  async function refresh(asset: { id: number; type: AssetType; isins: string[] }): Promise<void> {
    let found: CountryData | null = null;
    for (const isin of asset.isins) {
      found = await deps.source(asset.type, isin);
      if (found) break;
    }
    const fetchedAt = deps.now().toISOString();
    await db.transaction().execute(async (trx) => {
      // Corrected while the answer was on its way: it is about another security, ask again.
      const now = await trx
        .selectFrom("assets")
        .innerJoin("asset_isins", "asset_isins.asset_id", "assets.id")
        .select(["assets.type", "asset_isins.isin"])
        .where("assets.id", "=", asset.id)
        .orderBy("asset_isins.isin")
        .execute();
      const same =
        now.map((r) => r.isin).join() === asset.isins.join() &&
        now.every((r) => r.type === asset.type);
      if (!same) return;
      // Nothing published now: what was known stays.
      if (found) {
        await trx.deleteFrom("asset_countries").where("asset_id", "=", asset.id).execute();
        await trx
          .insertInto("asset_countries")
          .values(found.weights.map((w) => ({ asset_id: asset.id, ...w })))
          .execute();
      }
      await trx
        .insertInto("asset_profiles")
        .values({ asset_id: asset.id, as_of: found?.asOf ?? null, fetched_at: fetchedAt })
        .onConflict((oc) =>
          oc
            .column("asset_id")
            .doUpdateSet(
              found ? { as_of: found.asOf, fetched_at: fetchedAt } : { fetched_at: fetchedAt },
            ),
        )
        .execute();
    });
  }

  /** One asset after another, so the source is never hurried. */
  async function refreshDue(stopped: () => boolean): Promise<void> {
    const t = deps.now().getTime();
    const before = new Date(t - REFRESH_MS).toISOString();
    const rows = await db
      .selectFrom("assets")
      .innerJoin("asset_isins", "asset_isins.asset_id", "assets.id")
      .leftJoin("asset_profiles", "asset_profiles.asset_id", "assets.id")
      .select(["assets.id", "assets.type", "asset_isins.isin"])
      .where("assets.type", "not in", ["etc_etn", "crypto"])
      .where((eb) =>
        eb.or([
          eb("asset_profiles.fetched_at", "is", null),
          eb("asset_profiles.fetched_at", "<", before),
        ]),
      )
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("movements")
            .select("movements.id")
            .whereRef("movements.asset_id", "=", "assets.id"),
        ),
      )
      .orderBy("assets.id")
      .orderBy("asset_isins.isin")
      .execute();
    const due = new Map<number, { id: number; type: AssetType; isins: string[] }>();
    for (const r of rows) {
      const last = failed.get(r.id);
      if (last !== undefined && t - last < RETRY_MS) continue;
      const entry = due.get(r.id) ?? { id: r.id, type: r.type, isins: [] };
      entry.isins.push(r.isin);
      due.set(r.id, entry);
    }
    for (const asset of due.values()) {
      if (stopped()) return;
      try {
        await refresh(asset);
        failed.delete(asset.id);
      } catch (error) {
        failed.set(asset.id, t);
        deps.log.warn({ assetId: asset.id, err: String(error) }, "country data failed");
      }
    }
  }

  return { refreshDue };
}
