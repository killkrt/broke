import { COUNTRY_CODES, dec, parseDecimal, toDecimalString } from "@broke/domain";
import type { Db } from "../db/database.ts";
import type { AssetType } from "../db/schema.ts";
import { type HttpClient, HttpError, ok, parseJsonExact } from "./http.ts";
import type { Logger } from "./service.ts";

/** Where each asset's money is and what it holds (D18): onvista, by ISIN. */

export type MixClass = "equity" | "bond" | "cash" | "commodity" | "other";
export const MIX_CLASSES: readonly MixClass[] = ["equity", "bond", "cash", "commodity", "other"];

export type Sector =
  | "technology"
  | "financials"
  | "consumer"
  | "industrials"
  | "health_care"
  | "energy"
  | "materials"
  | "utilities"
  | "real_estate"
  | "cash"
  | "other";
export const SECTORS: readonly Sector[] = [
  "technology",
  "financials",
  "consumer",
  "industrials",
  "health_care",
  "energy",
  "materials",
  "utilities",
  "real_estate",
  "cash",
  "other",
];

export interface CompositionData {
  /** Date of the published breakdown; null for a company's or issuer's country. */
  readonly asOf: string | null;
  readonly weights: readonly { readonly country: string; readonly percent: string }[];
  /** What a fund holds by asset class; empty when the source does not say. */
  readonly mix: readonly { readonly class: MixClass; readonly percent: string }[];
  readonly sectors: readonly { readonly sector: Sector; readonly percent: string }[];
  /** Names of the source not in the tables below, counted as other: to be added. */
  readonly unknown: readonly string[];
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

/** `instrumentBreakdown` names seen on 2026-12-08 in about thirty ETFs of every kind. */
const CLASS_NAMES = new Map<string, MixClass>([
  ["aktien", "equity"],
  ["anleihen", "bond"],
  ["renten", "bond"],
  ["barmittel", "cash"],
  ["barmittel und sonst. vm", "cash"],
  ["geldmarkt", "cash"],
  ["kasse", "cash"],
  ["rohstoffe", "commodity"],
  ["edelmetalle", "commodity"],
  ["fonds", "other"],
  ["sonst. vm", "other"],
  ["sonstige", "other"],
  ["derivate", "other"],
]);

/**
 * `branchBreakdown` names seen on 2026-12-08. Equity funds use broad groups (IT and telecoms
 * together, consumer goods as one), so the keys follow them rather than GICS; sector funds and
 * bond funds use finer names, folded into those groups. Funds of government bonds publish none.
 */
const SECTOR_NAMES = new Map<string, Sector>([
  ["it/telekommunikation", "technology"],
  ["telekommunikation", "technology"],
  ["telekomdienste", "technology"],
  ["medien", "technology"],
  ["software", "technology"],
  ["halbleiterelektronik", "technology"],
  ["halbleiter ausstattung", "technology"],
  ["computer hardware", "technology"],
  ["computer und zubehör", "technology"],
  ["computerherstellung", "technology"],
  ["it services", "technology"],
  ["internet service", "technology"],
  ["elektrokomponenten", "technology"],
  ["finanzen", "financials"],
  ["banken", "financials"],
  ["versicherung", "financials"],
  ["konsumgüter", "consumer"],
  ["konsumgüter zyklisch", "consumer"],
  ["basiskonsumgüter", "consumer"],
  ["industrie", "industrials"],
  ["transport/logistik", "industrials"],
  ["gesundheitswesen", "health_care"],
  ["energie", "energy"],
  ["rohstoffe", "materials"],
  ["versorger", "utilities"],
  ["immobilien", "real_estate"],
  ["barmittel", "cash"],
  ["barmittel und sonst. vm", "cash"],
  ["diverse branchen", "other"],
]);

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};

const single = (code: unknown): CompositionData | null =>
  typeof code === "string" && /^[A-Z]{2}$/.test(code)
    ? {
        asOf: null,
        weights: [{ country: code, percent: "100" }],
        mix: [],
        sectors: [],
        unknown: [],
      }
    : null;

const dateOf = (breakdown: Record<string, unknown>): string | null => {
  const date =
    typeof breakdown.dateMaintenance === "string" ? breakdown.dateMaintenance.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
};

/**
 * The rows of one breakdown summed by key. Percentages that are not positive, or beyond what a
 * fund can hold, are errors of the source and left out (domain.md, Allocation).
 */
function sumBy<K extends string>(
  breakdown: Record<string, unknown>,
  keyOf: (name: string) => K | null,
): Map<K, ReturnType<typeof dec>> {
  const list = Array.isArray(breakdown.list) ? breakdown.list.map(record) : [];
  const sums = new Map<K, ReturnType<typeof dec>>();
  for (const row of list) {
    if (typeof row.nameBreakdown !== "string" || typeof row.investmentPct !== "string") continue;
    const percent = dec(parseDecimal(row.investmentPct));
    if (!percent.greaterThan(0) || percent.greaterThan(MAX_PERCENT)) continue;
    const key = keyOf(row.nameBreakdown);
    if (key === null) continue;
    sums.set(key, percent.plus(sums.get(key) ?? 0));
  }
  return sums;
}

export type CompositionSource = (type: AssetType, isin: string) => Promise<CompositionData | null>;

export function onvistaComposition(http: HttpClient): CompositionSource {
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
        const all = await get(`/funds/ISIN:${isin}/breakdowns`);
        const countries = record(all?.countryBreakdown);
        const instruments = record(all?.instrumentBreakdown);
        const unknown = new Set<string>();
        const lookup =
          <K extends string>(table: Map<string, K>, fallback: K) =>
          (name: string): K => {
            const hit = table.get(name.trim().toLowerCase());
            if (hit === undefined) unknown.add(name.trim());
            return hit ?? fallback;
          };
        const weights = sumBy(countries, countryCode);
        const mix = sumBy(instruments, lookup(CLASS_NAMES, "other" as MixClass));
        const sectors = sumBy(
          record(all?.branchBreakdown),
          lookup(SECTOR_NAMES, "other" as Sector),
        );
        if (weights.size + mix.size + sectors.size === 0) return null;
        const list = <K extends string>(m: Map<K, ReturnType<typeof dec>>) =>
          [...m].map(([key, p]) => [key, toDecimalString(p)] as const);
        return {
          asOf: dateOf(countries) ?? dateOf(instruments),
          weights: list(weights).map(([country, percent]) => ({ country, percent })),
          mix: list(mix).map(([cls, percent]) => ({ class: cls, percent })),
          sectors: list(sectors).map(([sector, percent]) => ({ sector, percent })),
          unknown: [...unknown],
        };
      }
    }
  };
}

/** Published breakdowns are monthly. */
const REFRESH_MS = 7 * 24 * 60 * 60_000;
/** After a failure of the source, per asset. */
const RETRY_MS = 3 * 60 * 60_000;

/** Keeps the countries, classes and sectors of every asset that appears in a movement. */
export function compositionService(deps: {
  db: Db;
  source: CompositionSource;
  now: () => Date;
  log: Logger;
}) {
  const { db } = deps;
  const failed = new Map<number, number>();
  /** Each name of the source missing from the tables is logged once. */
  const reported = new Set<string>();

  async function refresh(asset: { id: number; type: AssetType; isins: string[] }): Promise<void> {
    let found: CompositionData | null = null;
    for (const isin of asset.isins) {
      found = await deps.source(asset.type, isin);
      if (found) break;
    }
    for (const name of found?.unknown ?? []) {
      if (reported.has(name)) continue;
      reported.add(name);
      deps.log.warn({ assetId: asset.id, name }, "composition name not known, counted as other");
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
        for (const table of ["asset_countries", "asset_mix", "asset_sectors"] as const) {
          await trx.deleteFrom(table).where("asset_id", "=", asset.id).execute();
        }
        const id = asset.id;
        if (found.weights.length > 0) {
          await trx
            .insertInto("asset_countries")
            .values(found.weights.map((w) => ({ asset_id: id, ...w })))
            .execute();
        }
        if (found.mix.length > 0) {
          await trx
            .insertInto("asset_mix")
            .values(found.mix.map((m) => ({ asset_id: id, ...m })))
            .execute();
        }
        if (found.sectors.length > 0) {
          await trx
            .insertInto("asset_sectors")
            .values(found.sectors.map((m) => ({ asset_id: id, ...m })))
            .execute();
        }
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
        deps.log.warn({ assetId: asset.id, err: String(error) }, "composition data failed");
      }
    }
  }

  return { refreshDue };
}
