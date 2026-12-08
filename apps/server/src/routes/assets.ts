import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { compositionOf } from "../allocation.ts";
import type { Db } from "../db/database.ts";
import { owned } from "../db/owned.ts";
import type { AssetsTable } from "../db/schema.ts";
import type { Prices } from "../prices/index.ts";
import { ISIN_PATTERN, proposedTaxClass } from "../prices/search.ts";
import type { AssetCandidate } from "../prices/types.ts";
import { syncAssetRedemptions } from "../redemptions.ts";
import { ApiError, CalendarDate, Decimal, Id } from "./common.ts";

const AssetType = z.enum(["stock", "etf", "etc_etn", "bond", "crypto"]).meta({ id: "AssetType" });
const TaxClass = z.enum(["standard", "government"]).meta({ id: "TaxClass" });
const Provider = z.enum(["borsa_italiana", "onvista", "manual"]).meta({ id: "PriceProvider" });
const Isin = z.string().regex(ISIN_PATTERN);
const Currency = z.string().regex(/^[A-Z]{3}$/);
const CouponFrequency = z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(12)]);

export const Asset = z
  .object({
    id: z.number().int(),
    type: AssetType,
    name: z.string(),
    isins: z.array(z.string()),
    ticker: z.string().nullable(),
    exchange: z.string().nullable(),
    currency: z.string(),
    taxClass: TaxClass,
    maturityDate: CalendarDate.nullable(),
    couponRate: Decimal.nullable().describe('Annual coupon in percent, e.g. "3" for 3%'),
    couponFrequency: CouponFrequency.nullable(),
    provider: Provider,
    priceKey: z.string().nullable(),
    shared: z.boolean().describe("Reference data found through a provider, visible to everyone"),
    latestPrice: z.object({ price: Decimal, asOf: z.iso.datetime() }).nullable(),
  })
  .meta({ id: "Asset" });

const Candidate = z
  .object({
    name: z.string(),
    type: AssetType.nullable(),
    isins: z.array(z.string()),
    ticker: z.string().nullable(),
    exchange: z.string().nullable(),
    currency: z.string().nullable(),
    provider: z.enum(["borsa_italiana", "onvista"]).nullable(),
    priceKey: z.string().nullable(),
    lastPrice: Decimal.nullable(),
    taxClass: TaxClass,
    maturityDate: CalendarDate.nullable(),
    couponRate: Decimal.nullable(),
    couponFrequency: CouponFrequency.nullable(),
    existingAssetId: z.number().int().nullable().describe("Set when this asset already exists"),
  })
  .meta({ id: "AssetCandidate" });

const BondFields = {
  maturityDate: CalendarDate.nullable().default(null),
  couponRate: Decimal.nullable().default(null),
  couponFrequency: CouponFrequency.nullable().default(null),
};

const AssetBody = z
  .object({
    type: AssetType,
    name: z.string().trim().min(1).max(200),
    isins: z.array(Isin).max(5).default([]),
    ticker: z.string().trim().max(20).nullable().default(null),
    exchange: z.string().trim().max(60).nullable().default(null),
    currency: Currency,
    taxClass: TaxClass,
    ...BondFields,
    /** A search result's binding; omitted (or null) for an asset entered by hand (manual price). */
    provider: z.enum(["borsa_italiana", "onvista"]).nullable().default(null),
    priceKey: z.string().max(200).nullable().default(null),
  })
  .meta({ id: "AssetCreateBody" });

const AssetPatch = z
  .object({
    type: AssetType,
    name: z.string().trim().min(1).max(200),
    isins: z.array(Isin).max(5),
    ticker: z.string().trim().max(20).nullable(),
    taxClass: TaxClass,
    ...BondFields,
  })
  .meta({ id: "AssetUpdateBody" });

const AssetClass = z
  .enum(["equity", "bond", "commodity", "crypto", "cash", "other"])
  .meta({ id: "AssetClass" });

const Percent = Decimal.describe("Percent of the security's value: 25 is 25%");

const Composition = z
  .object({
    asOf: CalendarDate.nullable().describe("Date of the published breakdown"),
    choice: AssetClass.nullable().describe("The class the user chose; null: automatic"),
    classSource: z
      .enum(["choice", "type", "published"])
      .nullable()
      .describe(
        "choice: the user's; type: from the type; published: the fund's mix; null: unassigned",
      ),
    classes: z.array(z.object({ key: z.enum([...AssetClass.options]), percent: Percent })),
    countrySource: z
      .enum(["published", "derived"])
      .nullable()
      .describe("published: the fund's breakdown; derived: company, issuer or ISIN"),
    areas: z.array(
      z.object({
        key: z.enum([
          "north_america",
          "latin_america",
          "europe",
          "asia_pacific",
          "middle_east_africa",
          "other",
          "unassigned",
        ]),
        percent: Percent,
        countries: z.array(z.object({ key: z.string(), percent: Percent })),
      }),
    ),
    sectors: z.array(
      z.object({
        key: z.enum([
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
        ]),
        percent: Percent,
      }),
    ),
    asked: z.boolean().describe("The source was asked at least once for this security"),
  })
  .meta({ id: "AssetComposition" });

type Row = Omit<AssetsTable, "id" | "compare_only"> & { id: number };

function bondProblem(b: {
  type: string;
  maturityDate: string | null;
  couponRate: string | null;
  couponFrequency: number | null;
}): string | null {
  if (b.type !== "bond") return null;
  if (!b.maturityDate) return "maturityDate";
  if (b.couponRate === null || b.couponRate.startsWith("-")) return "couponRate";
  if (b.couponFrequency === null) return "couponFrequency";
  return null;
}

export function assetRoutes(deps: { db: Db; prices: Prices }): FastifyPluginAsyncZod {
  const { db } = deps;

  async function load(ownerId: number, ids: readonly number[]) {
    if (ids.length === 0) return [];
    const rows = (await owned(db, ownerId)
      .assets()
      .selectAll("assets")
      .where("assets.id", "in", ids)
      .execute()) as Row[];
    const isins = await db
      .selectFrom("asset_isins")
      .selectAll()
      .where("asset_id", "in", ids)
      .execute();
    const latest = await db
      .selectFrom("latest_prices")
      .selectAll()
      .where("asset_id", "in", ids)
      .execute();
    return rows.map((r) => {
      const lp = latest.find((l) => l.asset_id === r.id);
      return {
        id: r.id,
        type: r.type,
        name: r.name,
        isins: isins.filter((i) => i.asset_id === r.id).map((i) => i.isin),
        ticker: r.ticker,
        exchange: r.exchange,
        currency: r.quote_currency,
        taxClass: r.tax_class,
        maturityDate: r.maturity_date,
        couponRate: r.coupon_rate,
        couponFrequency: r.coupon_frequency as 1 | 2 | 4 | 12 | null,
        provider: r.price_provider,
        priceKey: r.price_key,
        shared: r.owner_id === null,
        latestPrice: lp ? { price: lp.price, asOf: lp.as_of } : null,
      };
    });
  }

  async function loadOne(ownerId: number, id: number) {
    const [asset] = await load(ownerId, [id]);
    if (!asset) throw new Error(`Asset ${id} not visible to ${ownerId}`);
    return asset;
  }

  async function findExisting(
    ownerId: number,
    c: { provider: string | null; priceKey: string | null; isins: readonly string[] },
  ) {
    if (c.provider && c.priceKey) {
      const hit = await db
        .selectFrom("assets")
        .select("id")
        .where("owner_id", "is", null)
        .where("compare_only", "=", 0)
        .where("price_provider", "=", c.provider as "borsa_italiana")
        .where("price_key", "=", c.priceKey)
        .executeTakeFirst();
      if (hit) return hit.id;
    }
    if (c.isins.length > 0) {
      const hit = await owned(db, ownerId)
        .assets()
        .innerJoin("asset_isins", "asset_isins.asset_id", "assets.id")
        .select("assets.id")
        .where("asset_isins.isin", "in", [...c.isins])
        .executeTakeFirst();
      if (hit) return hit.id;
    }
    return null;
  }

  /**
   * A shared listing gains the ISINs the sources found for it, such as the placement ISIN of a
   * bond bought at issue (D39). They come from the sources, never from the client (D15).
   */
  async function addSourceIsins(
    assetId: number,
    provider: string | null,
    priceKey: string | null,
    isins: readonly string[],
  ) {
    if (!provider || !priceKey || isins.length === 0) return;
    const shared = await db
      .selectFrom("assets")
      .select("id")
      .where("id", "=", assetId)
      .where("owner_id", "is", null)
      .where("price_provider", "=", provider as "borsa_italiana")
      .where("price_key", "=", priceKey)
      .executeTakeFirst();
    if (!shared) return;
    const have = await db
      .selectFrom("asset_isins")
      .select("isin")
      .where("asset_id", "=", assetId)
      .execute();
    const missing = isins.filter((i) => !have.some((h) => h.isin === i));
    if (missing.length === 0 || have.length + missing.length > 5) return;
    await db
      .insertInto("asset_isins")
      .values(missing.map((isin) => ({ asset_id: assetId, isin })))
      .onConflict((oc) => oc.doNothing())
      .execute();
  }

  async function toCandidate(ownerId: number, c: AssetCandidate) {
    const existingAssetId = await findExisting(ownerId, c);
    if (existingAssetId !== null && c.isins.length > 1) {
      await addSourceIsins(existingAssetId, c.provider, c.priceKey, c.isins);
    }
    const { bond, ...rest } = c;
    return {
      ...rest,
      isins: [...c.isins],
      taxClass: proposedTaxClass(c.type, c.isins[0], c.name, bond?.government),
      maturityDate: bond?.maturityDate ?? null,
      couponRate: bond?.couponRate ?? null,
      couponFrequency: bond?.couponFrequency ?? null,
      existingAssetId,
    };
  }

  /** Price history and the latest price, fetched after the asset exists; failures only leave it without prices. */
  async function fetchPrices(assetId: number, log: { warn: (o: object, m: string) => void }) {
    try {
      await deps.prices.service.refreshLatestOf(assetId);
    } catch (error) {
      log.warn({ assetId, err: String(error) }, "latest price failed");
    }
    deps.prices.service.loadHistoryInBackground(assetId);
  }

  return async (app) => {
    app.get(
      "/assets",
      {
        schema: {
          operationId: "listAssets",
          summary: "Assets the user can use: shared ones and their own",
          tags: ["assets"],
          response: { 200: z.array(Asset), 401: ApiError },
        },
      },
      async (request) => {
        const ids = await owned(db, request.auth.id)
          .assets()
          .select("assets.id")
          .orderBy("assets.name")
          .execute();
        const list = await load(
          request.auth.id,
          ids.map((r) => r.id),
        );
        return list.sort((a, b) => a.name.localeCompare(b.name, "it"));
      },
    );

    app.get(
      "/assets/search",
      {
        schema: {
          operationId: "searchAssets",
          summary: "Search by ISIN, ticker or name through the price providers",
          tags: ["assets"],
          querystring: z.object({ q: z.string().trim().min(2).max(100) }),
          response: { 200: z.array(Candidate), 401: ApiError, 502: ApiError },
        },
      },
      async (request, reply) => {
        let found: Awaited<ReturnType<Prices["search"]["search"]>>;
        try {
          found = await deps.prices.search.search(request.query.q);
        } catch (error) {
          request.log.warn({ err: String(error) }, "asset search failed");
          return reply.code(502).send({ error: "search_unavailable" });
        }
        const out = [];
        for (const c of found) {
          out.push(await toCandidate(request.auth.id, c));
        }
        return out;
      },
    );

    app.post(
      "/assets/resolve",
      {
        schema: {
          operationId: "resolveAsset",
          summary: "Resolve a name-search result (by ISIN) to its price source",
          tags: ["assets"],
          body: z.object({ isin: Isin }),
          response: { 200: Candidate, 401: ApiError, 404: ApiError, 502: ApiError },
        },
      },
      async (request, reply) => {
        let c: Awaited<ReturnType<Prices["search"]["resolveIsin"]>>;
        try {
          c = await deps.prices.search.resolveIsin(request.body.isin);
        } catch (error) {
          request.log.warn({ err: String(error) }, "asset resolve failed");
          return reply.code(502).send({ error: "search_unavailable" });
        }
        if (!c) return reply.code(404).send({ error: "asset_not_found" });
        return toCandidate(request.auth.id, c);
      },
    );

    app.post(
      "/assets/resolve-many",
      {
        schema: {
          operationId: "resolveAssets",
          summary: "Resolve the ISINs of an imported file, and the symbols of its crypto-assets",
          tags: ["assets"],
          body: z
            .object({
              isins: z.array(Isin).max(10).default([]),
              tickers: z
                .array(z.string().trim().min(1).max(20))
                .max(10)
                .default([])
                .describe("Symbols without an ISIN (BTC): looked up as crypto-assets in euro"),
            })
            .refine((b) => b.isins.length + b.tickers.length > 0, "nothing to resolve"),
          response: {
            200: z.array(
              z.object({
                isin: z.string().nullable(),
                ticker: z.string().nullable(),
                candidate: Candidate.nullable(),
              }),
            ),
            401: ApiError,
            502: ApiError,
          },
        },
      },
      async (request, reply) => {
        const isins = [...new Set(request.body.isins)];
        const tickers = [...new Set(request.body.tickers)];
        try {
          // Without OpenFIGI a security of Milan would be bound to a German venue: better to fail.
          if (isins.length > 0) await deps.prices.search.prime(isins);
          const found = await Promise.all([
            ...isins.map((i) => deps.prices.search.resolveIsin(i)),
            ...tickers.map((t) => deps.prices.search.resolveCrypto(t)),
          ]);
          const asked = [
            ...isins.map((isin) => ({ isin, ticker: null })),
            ...tickers.map((ticker) => ({ isin: null, ticker })),
          ];
          const out = [];
          for (const [k, a] of asked.entries()) {
            const c = found[k];
            out.push({ ...a, candidate: c ? await toCandidate(request.auth.id, c) : null });
          }
          return out;
        } catch (error) {
          request.log.warn({ err: String(error) }, "asset resolve failed");
          return reply.code(502).send({ error: "search_unavailable" });
        }
      },
    );

    app.post(
      "/assets",
      {
        schema: {
          operationId: "createAsset",
          summary: "Create an asset from a search result, or by hand (manual price)",
          tags: ["assets"],
          body: AssetBody,
          response: { 201: Asset, 200: Asset, 400: ApiError, 401: ApiError, 422: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const b = request.body;
        const field = bondProblem(b);
        if (field)
          return reply.code(400).send({ error: "bond_field_required", details: { field } });
        const bound = b.provider !== null && b.priceKey !== null;

        // A provider listing becomes shared data: its identity (ISINs, ticker, exchange, currency)
        // is rebuilt on the server from the provider, never taken from the client. The creator
        // only confirms name, type, tax class and bond fields.
        let identity = {
          isins: b.isins,
          ticker: b.ticker || null,
          exchange: b.exchange || null,
          currency: b.currency,
        };
        if (bound) {
          const provider = b.provider as string;
          const priceKey = b.priceKey as string;
          let found = deps.prices.search.recent(provider, priceKey);
          if (!found) {
            // Every ISIN is asked: a bond bought at issue is found by its placement ISIN too, and
            // the search keeps what each finds for this listing (D39).
            const queries = b.isins.length > 0 ? [...new Set(b.isins)] : b.ticker ? [b.ticker] : [];
            for (const query of queries) {
              const hit = (await deps.prices.search.search(query).catch(() => [])).find(
                (c) => c.provider === provider && c.priceKey === priceKey,
              );
              if (hit) found = deps.prices.search.recent(provider, priceKey) ?? hit;
            }
          }
          if (!found) return reply.code(422).send({ error: "price_source_unavailable" });
          identity = {
            isins: [...found.isins],
            ticker: found.ticker,
            exchange: found.exchange,
            currency: found.currency ?? b.currency,
          };
        }

        const existing = await findExisting(ownerId, {
          provider: b.provider,
          priceKey: b.priceKey,
          isins: identity.isins,
        });
        if (existing !== null) {
          if (bound) await addSourceIsins(existing, b.provider, b.priceKey, identity.isins);
          return reply.code(200).send(await loadOne(ownerId, existing));
        }

        const now = new Date().toISOString();
        const id = await db.transaction().execute(async (trx) => {
          const values = {
            owner_id: bound ? null : ownerId,
            type: b.type,
            name: b.name,
            ticker: identity.ticker,
            exchange: identity.exchange,
            quote_currency: identity.currency,
            tax_class: b.taxClass,
            maturity_date: b.type === "bond" ? b.maturityDate : null,
            coupon_rate: b.type === "bond" ? b.couponRate : null,
            coupon_frequency: b.type === "bond" ? b.couponFrequency : null,
            price_provider: bound ? (b.provider as "borsa_italiana") : "manual",
            price_key: bound ? b.priceKey : null,
            created_at: now,
          } as const;
          // Until now only a benchmark: the creator's confirmed data makes it a security to hold.
          const compared = bound
            ? await trx
                .updateTable("assets")
                .set({ ...values, compare_only: 0 })
                .where("owner_id", "is", null)
                .where("compare_only", "=", 1)
                .where("price_provider", "=", b.provider as "borsa_italiana")
                .where("price_key", "=", b.priceKey)
                .returning("id")
                .executeTakeFirst()
            : undefined;
          const row =
            compared ??
            (await trx
              .insertInto("assets")
              .values(values)
              .returning("id")
              .executeTakeFirstOrThrow());
          for (const isin of new Set(identity.isins)) {
            await trx.insertInto("asset_isins").values({ asset_id: row.id, isin }).execute();
          }
          return row.id;
        });
        if (bound) await fetchPrices(id, request.log);
        return reply.code(201).send(await loadOne(ownerId, id));
      },
    );

    app.get(
      "/assets/:id",
      {
        schema: {
          operationId: "getAsset",
          tags: ["assets"],
          params: z.object({ id: Id }),
          response: { 200: Asset, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const [asset] = await load(request.auth.id, [request.params.id]);
        if (!asset) return reply.code(404).send({ error: "asset_not_found" });
        return asset;
      },
    );

    app.patch(
      "/assets/:id",
      {
        schema: {
          operationId: "updateAsset",
          summary:
            "Correct type, tax class, name, ISINs and bond fields. Shared assets: administrators only.",
          tags: ["assets"],
          params: z.object({ id: Id }),
          body: AssetPatch,
          response: {
            200: Asset,
            400: ApiError,
            401: ApiError,
            403: ApiError,
            404: ApiError,
            409: ApiError,
          },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const { id } = request.params;
        const b = request.body;
        const current = await owned(db, ownerId)
          .assets()
          .select(["assets.owner_id", "assets.type"])
          .where("assets.id", "=", id)
          .executeTakeFirst();
        if (!current) return reply.code(404).send({ error: "asset_not_found" });
        // A shared asset is everyone's reference data: only an administrator may correct it.
        if (current.owner_id === null && !request.auth.isAdmin) {
          return reply.code(403).send({ error: "shared_asset_read_only" });
        }
        const field = bondProblem(b);
        if (field)
          return reply.code(400).send({ error: "bond_field_required", details: { field } });
        if (current.type === "bond" && b.type !== "bond") {
          const withAccrued = await db
            .selectFrom("movements")
            .select("id")
            .where("asset_id", "=", id)
            .where("accrued_interest", "is not", null)
            .executeTakeFirst();
          if (withAccrued) return reply.code(409).send({ error: "asset_has_accrued_interest" });
          const redeemed = await db
            .selectFrom("movements")
            .select("id")
            .where("asset_id", "=", id)
            .where("type", "in", ["redemption", "coupon"])
            .where("generated", "=", 0)
            .executeTakeFirst();
          if (redeemed) return reply.code(409).send({ error: "asset_has_bond_movements" });
        }
        const updated = await db.transaction().execute(async (trx) => {
          if (b.type === "bond" && current.type !== "bond") {
            // A plan never holds a bond held directly (domain.md "Savings plan (PAC)"). Checked in
            // the transaction of the change, so no plan can take the asset in between.
            const inPlan = await trx
              .selectFrom("plan_securities")
              .select("id")
              .where("asset_id", "=", id)
              .executeTakeFirst();
            if (inPlan) return false;
          }
          await trx
            .updateTable("assets")
            .set({
              type: b.type,
              name: b.name,
              ticker: b.ticker || null,
              tax_class: b.taxClass,
              maturity_date: b.type === "bond" ? b.maturityDate : null,
              coupon_rate: b.type === "bond" ? b.couponRate : null,
              coupon_frequency: b.type === "bond" ? b.couponFrequency : null,
            })
            .where("id", "=", id)
            .execute();
          const before = await trx
            .selectFrom("asset_isins")
            .select("isin")
            .where("asset_id", "=", id)
            .execute();
          const isins = new Set(b.isins);
          if (
            b.type !== current.type ||
            before.length !== isins.size ||
            before.some((r) => !isins.has(r.isin))
          ) {
            // Another security to the source: its composition is asked for again.
            for (const table of [
              "asset_profiles",
              "asset_countries",
              "asset_mix",
              "asset_sectors",
            ] as const) {
              await trx.deleteFrom(table).where("asset_id", "=", id).execute();
            }
          }
          await trx.deleteFrom("asset_isins").where("asset_id", "=", id).execute();
          for (const isin of new Set(b.isins)) {
            await trx.insertInto("asset_isins").values({ asset_id: id, isin }).execute();
          }
          // A new maturity, or no longer a bond: generated redemptions follow (domain.md).
          await syncAssetRedemptions(trx, id);
          return true;
        });
        if (!updated) return reply.code(409).send({ error: "asset_in_plan" });
        return loadOne(ownerId, id);
      },
    );
    app.get(
      "/assets/:id/composition",
      {
        schema: {
          operationId: "getAssetComposition",
          summary: "Classes, areas with their countries and sectors of one security",
          tags: ["assets", "analysis"],
          params: z.object({ id: Id }),
          response: { 200: Composition, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const asset = await owned(db, request.auth.id)
          .assets()
          .select(["assets.id", "assets.type"])
          .where("assets.id", "=", request.params.id)
          .executeTakeFirst();
        if (!asset) return reply.code(404).send({ error: "asset_not_found" });
        return compositionOf(db, request.auth.id, asset);
      },
    );

    app.put(
      "/assets/:id/class",
      {
        schema: {
          operationId: "setAssetClass",
          summary: "Choose the class of a security for this user, or null for automatic",
          tags: ["assets", "analysis"],
          params: z.object({ id: Id }),
          body: z.object({ class: AssetClass.nullable() }),
          response: { 200: Composition, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const ownerId = request.auth.id;
        const asset = await owned(db, ownerId)
          .assets()
          .select(["assets.id", "assets.type"])
          .where("assets.id", "=", request.params.id)
          .executeTakeFirst();
        if (!asset) return reply.code(404).send({ error: "asset_not_found" });
        const chosen = request.body.class;
        if (chosen === null) {
          await db
            .deleteFrom("asset_class_choices")
            .where("owner_id", "=", ownerId)
            .where("asset_id", "=", asset.id)
            .execute();
        } else {
          await db
            .insertInto("asset_class_choices")
            .values({ owner_id: ownerId, asset_id: asset.id, class: chosen })
            .onConflict((oc) => oc.columns(["owner_id", "asset_id"]).doUpdateSet({ class: chosen }))
            .execute();
        }
        return compositionOf(db, ownerId, asset);
      },
    );
  };
}
