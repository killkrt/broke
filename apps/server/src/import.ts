import {
  type AssetType,
  type DuplicateCandidate,
  dec,
  draftPrice,
  type ImportDraft,
  type ImportMapping,
  type ImportResult,
  type ImportSecurity,
  importMovements,
  likelyDuplicates,
  orderReference,
  priceFactor,
  readCsv,
  round,
  toDecimalString,
} from "@broke/domain";
import type { Db } from "./db/database.ts";
import { owned } from "./db/owned.ts";
import {
  type Group,
  groupOfBody,
  MovementBody,
  type MovementInput,
  movementStore,
} from "./movement-store.ts";
import { ENGINE_COLUMNS, type QuantityProblem, quantityProblem, toMovements } from "./positions.ts";
import type { Prices } from "./prices/index.ts";

/** The CSV import (domain.md): everything is recomputed from the file at each call (D19). */

export const MAX_ROWS = 20_000;

export class ImportTooLong extends Error {}

export interface ImportRequest {
  readonly content: string;
  readonly mapping: ImportMapping;
  readonly portfolioId: number;
  readonly broker: string | null;
  /** What the user chose for securities of the file, by their key. */
  readonly securities: Readonly<
    Record<
      string,
      { assetId?: number | null; portfolioId?: number | null; skip?: boolean } | undefined
    >
  >;
  /** Keys of the movements to import; null: every new one. */
  readonly include: readonly string[] | null;
}

type MatchedBy = "isin" | "ticker" | "remembered" | "chosen";

interface SecurityMatch extends ImportSecurity {
  readonly asset: { id: number; name: string; type: AssetType } | null;
  readonly matchedBy: MatchedBy | null;
  readonly portfolioId: number;
  readonly skipped: boolean;
}

export type ItemState = "new" | "imported" | "likely" | "unresolved" | "invalid";

export interface ImportItem {
  readonly draft: ImportDraft;
  readonly state: ItemState;
  /** Why it is invalid: an error code of the movement rules. */
  readonly problem: string | null;
  /** The movement it repeats. */
  readonly existing: { id: number; date: string; portfolioName: string } | null;
  /** Already imported, but the movement is not what the file says any more. */
  readonly differs: boolean;
  readonly body: MovementInput | null;
  readonly cashEur: string | null;
}

export interface ImportConflict extends QuantityProblem {
  readonly portfolioId: number;
  readonly assetId: number;
}

export interface ImportPreview {
  readonly result: ImportResult;
  readonly securities: readonly SecurityMatch[];
  readonly items: readonly ImportItem[];
  readonly conflicts: readonly ImportConflict[];
}

/** Money in (+) or out (−) of a movement in EUR. */
export function cashOf(b: MovementInput, type: AssetType | null): string | null {
  switch (b.type) {
    case "buy":
    case "sell":
    case "redemption": {
      const x = dec(b.fxRate);
      const gross = dec(b.quantity)
        .times(dec(b.price))
        .times(priceFactor(type ?? "stock"))
        .plus(dec(b.accruedInterest ?? "0"))
        .div(x);
      return toDecimalString(
        b.type === "buy" ? gross.plus(dec(b.fees)).negated() : gross.minus(dec(b.fees)),
      );
    }
    case "dividend":
    case "coupon":
      return toDecimalString(dec(b.grossAmount).minus(dec(b.taxWithheld)).div(dec(b.fxRate)));
    case "tax":
      return toDecimalString(dec(b.amount).negated());
    case "split":
      return null;
  }
}

/**
 * An order reference is of one order only. A key made of the row's contents is not: the same
 * dividend can arrive from two brokers, or on two accounts.
 */
function sameOrigin(
  key: string,
  stored: { portfolio_id: number; broker: string | null },
  portfolioId: number,
  broker: string | null,
): boolean {
  if (orderReference(key) !== null) return true;
  return stored.portfolio_id === portfolioId && stored.broker === broker;
}

/** An order that grew after it was imported, or a movement edited since. */
function changed(
  d: ImportDraft,
  r: {
    quantity: string | null;
    price: string | null;
    fees: string | null;
    gross_amount: string | null;
    tax_withheld: string | null;
  },
  type: AssetType,
): boolean {
  const same = (a: string | null, b: string | null, places: number) =>
    a === null || b === null ? a === b : round(a, places) === round(b, places);
  if (d.kind === "tax") return false;
  if (d.kind === "income") {
    return !same(d.amount, r.gross_amount, 2) || !same(d.taxWithheld, r.tax_withheld, 2);
  }
  return (
    !same(d.quantity, r.quantity, 8) ||
    !same(draftPrice(d, type), r.price, 6) ||
    !same(d.fees, r.fees, 2)
  );
}

export function importer(deps: { db: Db; prices: Prices; now?: () => Date }) {
  const { db } = deps;
  const store = movementStore(db, deps.now);

  async function match(ownerId: number, request: ImportRequest, list: readonly ImportSecurity[]) {
    const o = owned(db, ownerId);
    const assets = await o
      .assets()
      .select(["assets.id", "assets.name", "assets.type", "assets.ticker"])
      .execute();
    const byId = new Map(assets.map((a) => [a.id, a]));
    const isins = new Map(
      (await db.selectFrom("asset_isins").selectAll().execute())
        .filter((r) => byId.has(r.asset_id))
        .map((r) => [r.isin, r.asset_id]),
    );
    const aliases = new Map(
      (
        await db.selectFrom("import_aliases").selectAll().where("owner_id", "=", ownerId).execute()
      ).map((r) => [r.security_key, r.asset_id]),
    );
    const held = new Set(
      (
        await o
          .movements()
          .select("movements.asset_id")
          .where("movements.asset_id", "is not", null)
          .distinct()
          .execute()
      ).map((r) => r.asset_id),
    );
    return list.map((s): SecurityMatch => {
      const choice = Object.hasOwn(request.securities, s.key)
        ? request.securities[s.key]
        : undefined;
      let id: number | undefined;
      let matchedBy: MatchedBy | null = null;
      const tryId = (candidate: number | null | undefined, by: MatchedBy) => {
        if (id === undefined && candidate && byId.has(candidate)) {
          id = candidate;
          matchedBy = by;
        }
      };
      tryId(choice?.assetId, "chosen");
      tryId(aliases.get(s.key), "remembered");
      if (s.isin) tryId(isins.get(s.isin), "isin");
      else if (s.ticker) {
        // A ticker alone says little: only one of the securities the user already has, or a
        // crypto-asset, whose symbol is its name (BTC).
        const same = assets.filter(
          (a) =>
            (held.has(a.id) || a.type === "crypto") &&
            a.ticker?.toUpperCase() === s.ticker?.toUpperCase(),
        );
        if (same.length === 1) tryId(same[0]?.id, "ticker");
      }
      const asset = id === undefined ? undefined : byId.get(id);
      return {
        ...s,
        asset: asset ? { id: asset.id, name: asset.name, type: asset.type } : null,
        matchedBy,
        portfolioId: choice?.portfolioId ?? request.portfolioId,
        skipped: choice?.skip ?? false,
      };
    });
  }

  /** The ECB rate of the date, downloading the currency's history at its first use. */
  function ecbRates() {
    const asked = new Set<string>();
    const cache = new Map<string, string | null>();
    const find = (currency: string, date: string) =>
      db
        .selectFrom("fx_rates")
        .select("rate")
        .where("currency", "=", currency)
        .where("date", "<=", date)
        .orderBy("date", "desc")
        .limit(1)
        .executeTakeFirst();
    return async (currency: string, date: string): Promise<string | null> => {
      const key = `${currency}|${date}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      let row = await find(currency, date);
      if (!row && !asked.has(currency)) {
        asked.add(currency);
        await deps.prices.service.refreshFx([currency]).catch(() => {});
        row = await find(currency, date);
      }
      cache.set(key, row?.rate ?? null);
      return row?.rate ?? null;
    };
  }

  /** The movement a draft becomes, or why it cannot. */
  async function toBody(
    d: ImportDraft,
    asset: SecurityMatch["asset"],
    portfolioId: number,
    broker: string | null,
    rate: (currency: string, date: string) => Promise<string | null>,
  ): Promise<{ body: MovementInput } | { problem: string }> {
    const common = { portfolioId, date: d.date, broker, note: null };
    const type = asset?.type ?? "stock";
    const fxRate = d.fxRate ?? (await rate(d.currency, d.date));
    if (fxRate === null) return { problem: "fx_rate_not_found" };
    let body: unknown;
    if (d.kind === "tax") {
      body = {
        ...common,
        type: "tax",
        assetId: asset?.id ?? null,
        taxKind: d.taxKind,
        amount: d.taxAmount,
      };
    } else if (d.kind === "income") {
      body = {
        ...common,
        type: type === "bond" ? "coupon" : "dividend",
        assetId: asset?.id,
        grossAmount: d.amount,
        taxWithheld: d.taxWithheld,
        currency: d.currency,
        fxRate,
      };
    } else {
      body = {
        ...common,
        type: d.kind,
        assetId: asset?.id,
        quantity: d.quantity,
        price: draftPrice(d, type),
        fees: d.fees,
        currency: d.currency,
        fxRate,
        accruedInterest: d.accrued,
      };
    }
    const parsed = MovementBody.safeParse(body);
    return parsed.success ? { body: parsed.data } : { problem: "import_invalid" };
  }

  async function preview(ownerId: number, request: ImportRequest): Promise<ImportPreview | null> {
    const table = readCsv(request.content);
    if (!table) return null;
    if (table.rows.length > MAX_ROWS) throw new ImportTooLong();
    const result = importMovements(table, request.mapping);
    const securities = await match(ownerId, request, result.securities);
    const byKey = new Map(securities.map((s) => [s.key, s]));
    const o = owned(db, ownerId);
    const rows = await o
      .movements()
      .select([
        ...ENGINE_COLUMNS.map((c) => `movements.${c}` as const),
        "movements.portfolio_id",
        "movements.asset_id",
        "movements.import_key",
        "movements.generated",
        "movements.broker",
        "portfolios.name as portfolio_name",
      ])
      .execute();
    const byImportKey = new Map<string, (typeof rows)[number][]>();
    for (const r of rows) {
      if (r.import_key === null) continue;
      byImportKey.set(r.import_key, [...(byImportKey.get(r.import_key) ?? []), r]);
    }
    const existing = (r: (typeof rows)[number] | undefined) =>
      r ? { id: r.id, date: r.date, portfolioName: r.portfolio_name } : null;
    const rate = ecbRates();

    const items: ImportItem[] = [];
    for (const draft of result.drafts) {
      const s = draft.security === null ? null : (byKey.get(draft.security) ?? null);
      const base = {
        draft,
        problem: null,
        existing: null,
        differs: false,
        body: null,
        cashEur: null,
      };
      const portfolioId = s?.portfolioId ?? request.portfolioId;
      const sameKey = byImportKey.get(draft.key) ?? [];
      const known = sameKey.find((r) => sameOrigin(draft.key, r, portfolioId, request.broker));
      if (known) {
        items.push({
          ...base,
          state: "imported",
          existing: existing(known),
          differs: changed(draft, known, s?.asset?.type ?? "stock"),
        });
        continue;
      }
      if (s && (s.skipped || !s.asset)) {
        items.push({ ...base, state: "unresolved" });
        continue;
      }
      const made = await toBody(draft, s?.asset ?? null, portfolioId, request.broker, rate);
      if ("problem" in made) {
        items.push({ ...base, state: "invalid", problem: made.problem });
        continue;
      }
      const v = await store.validate(ownerId, made.body);
      const cashEur = cashOf(made.body, s?.asset?.type ?? null);
      if (v.ok && sameKey[0]) {
        // The same row in another broker's or portfolio's file: it may be another account's.
        items.push({
          ...base,
          state: "likely",
          existing: existing(sameKey[0]),
          body: made.body,
          cashEur,
        });
        continue;
      }
      items.push(
        v.ok
          ? { ...base, state: "new", body: made.body, cashEur }
          : { ...base, state: "invalid", problem: v.body.error },
      );
    }

    // Movements entered by hand, generated, or imported from another kind of file, that a row repeats.
    const fileKeys = new Set(result.drafts.map((d) => d.key));
    const candidates = new Map<number | null, DuplicateCandidate[]>();
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const r of rows) {
      if (r.type === "split" || (r.import_key !== null && fileKeys.has(r.import_key))) continue;
      const x = dec(r.fx_rate);
      const income = r.type === "dividend" || r.type === "coupon";
      const list = candidates.get(r.asset_id) ?? [];
      list.push({
        id: r.id,
        key: r.import_key,
        kind: income ? "income" : (r.type as "buy"),
        date: r.date,
        quantity: r.quantity,
        price: r.price,
        netEur: income
          ? toDecimalString(
              dec(r.gross_amount ?? "0")
                .minus(dec(r.tax_withheld ?? "0"))
                .div(x),
            )
          : r.type === "tax"
            ? (r.amount ?? "0")
            : null,
        taxKind: r.type === "tax" ? r.tax_kind : null,
      });
      candidates.set(r.asset_id, list);
    }
    const fresh = new Map<number | null, ImportItem[]>();
    for (const i of items) {
      if (!i.body || i.state !== "new") continue;
      const list = fresh.get(i.body.assetId) ?? [];
      list.push(i);
      fresh.set(i.body.assetId, list);
    }
    const repeats = new Map<string, number>();
    for (const [assetId, list] of fresh) {
      const found = likelyDuplicates(
        list.map(({ draft, body, cashEur }) => ({
          key: draft.key,
          kind: draft.kind,
          date: draft.date,
          quantity: draft.quantity,
          price: body && "price" in body ? body.price : null,
          netEur: draft.kind === "income" ? cashEur : draft.kind === "tax" ? draft.taxAmount : null,
          taxKind: draft.taxKind,
        })),
        candidates.get(assetId) ?? [],
      );
      for (const [key, id] of found) repeats.set(key, id);
    }
    const marked = items.map((i): ImportItem => {
      const id = repeats.get(i.draft.key);
      return id === undefined ? i : { ...i, state: "likely", existing: existing(byId.get(id)) };
    });

    return {
      result,
      securities,
      items: marked,
      conflicts: conflictsOf(chosen(marked, request.include)),
    };

    /** Quantity rules of every position the chosen movements touch. */
    function conflictsOf(list: readonly ImportItem[]): ImportConflict[] {
      const out: ImportConflict[] = [];
      const types = new Map(securities.map((s) => [s.asset?.id, s.asset?.type]));
      const groups = new Map<string, { group: Group; bodies: MovementInput[] }>();
      for (const { body } of list) {
        const group = body ? groupOfBody(body)[0] : undefined;
        if (!body || !group) continue;
        const key = `${group.portfolioId}|${group.assetId}`;
        const g = groups.get(key) ?? { group, bodies: [] };
        g.bodies.push(body);
        groups.set(key, g);
      }
      for (const { group, bodies } of groups.values()) {
        const held = rows.filter(
          (r) =>
            r.portfolio_id === group.portfolioId &&
            r.asset_id === group.assetId &&
            // A generated redemption follows what is imported.
            r.generated === 0,
        );
        const added = bodies.map((b, i) => ({
          id: Number.MAX_SAFE_INTEGER - bodies.length + i,
          type: b.type,
          date: b.date,
          quantity: "quantity" in b ? b.quantity : null,
          price: "price" in b ? b.price : null,
          fees: "fees" in b ? b.fees : null,
          fx_rate: "fxRate" in b ? b.fxRate : "1",
          accrued_interest: "accruedInterest" in b ? b.accruedInterest : null,
          gross_amount: "grossAmount" in b ? b.grossAmount : null,
          tax_withheld: "taxWithheld" in b ? b.taxWithheld : null,
          split_new: null,
          split_old: null,
          tax_kind: null,
          amount: null,
        }));
        const problem = quantityProblem(
          types.get(group.assetId) ?? "stock",
          toMovements([...held, ...added]),
        );
        if (problem) out.push({ ...problem, ...group });
      }
      return out;
    }
  }

  /** The movements a request imports: those named, or every new one. Never one already imported. */
  function chosen(items: readonly ImportItem[], include: readonly string[] | null) {
    const keys = include === null ? null : new Set(include);
    return items.filter(
      (i) => i.body !== null && (keys === null ? i.state === "new" : keys.has(i.draft.key)),
    );
  }

  async function commit(ownerId: number, request: ImportRequest, p: ImportPreview) {
    const list = chosen(p.items, request.include);
    const now = new Date().toISOString();
    const rows: (Awaited<ReturnType<typeof store.values>> & { import_key: string })[] = [];
    for (const i of list) {
      rows.push({
        ...(await store.values(i.body as MovementInput)),
        import_key: i.draft.key,
      });
    }
    const groups = new Map<string, Group>();
    for (const i of list) {
      for (const g of groupOfBody(i.body as MovementInput)) {
        groups.set(`${g.portfolioId}|${g.assetId}`, g);
      }
    }
    return store.guarded(
      async () => rows.map((r) => r.portfolio_id),
      async (trx) => {
        // Confirmed twice at once: what the other request wrote is not written again.
        const written = await trx
          .selectFrom("movements")
          .innerJoin("portfolios", "portfolios.id", "movements.portfolio_id")
          .select(["movements.import_key", "movements.portfolio_id", "movements.broker"])
          .where("portfolios.owner_id", "=", ownerId)
          .where("movements.import_key", "is not", null)
          .execute();
        const todo = rows.filter(
          (row) =>
            !written.some(
              (w) =>
                w.import_key === row.import_key &&
                sameOrigin(row.import_key, w, row.portfolio_id, row.broker),
            ),
        );
        for (const row of todo) {
          await trx
            .insertInto("movements")
            .values({ ...row, created_at: now, updated_at: now })
            .execute();
        }
        // The next file finds the same security without asking.
        for (const s of p.securities) {
          if (s.matchedBy !== "chosen" || !s.asset || s.skipped) continue;
          await trx
            .insertInto("import_aliases")
            .values({ owner_id: ownerId, security_key: s.key, asset_id: s.asset.id })
            .onConflict((oc) =>
              oc.columns(["owner_id", "security_key"]).doUpdateSet({ asset_id: s.asset?.id ?? 0 }),
            )
            .execute();
        }
        return { result: todo.length, groups: [...groups.values()] };
      },
    );
  }

  return { preview, commit, chosen };
}
