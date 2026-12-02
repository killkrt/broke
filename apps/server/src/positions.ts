import {
  type AssetMovement,
  type AssetType,
  computePosition,
  PositionError,
  type TaxPayment,
} from "@broke/domain";
import type { Kysely } from "kysely";
import type { Database, MovementsTable } from "./db/schema.ts";

/** The movement columns the engine needs. */
export const ENGINE_COLUMNS = [
  "id",
  "type",
  "date",
  "quantity",
  "price",
  "fees",
  "fx_rate",
  "accrued_interest",
  "gross_amount",
  "tax_withheld",
  "split_new",
  "split_old",
  "tax_kind",
  "amount",
] as const;

export type EngineRow = Omit<Pick<MovementsTable, (typeof ENGINE_COLUMNS)[number]>, "id"> & {
  id: number;
};

/** Position movements (every type except `tax`) as engine input, creation order as tie-breaker. */
export function toMovements(rows: readonly EngineRow[]): AssetMovement[] {
  const out: AssetMovement[] = [];
  for (const r of rows) {
    const base = { id: r.id, date: r.date, sequence: r.id };
    switch (r.type) {
      case "buy":
      case "sell":
      case "redemption":
        out.push({
          ...base,
          type: r.type,
          quantity: r.quantity ?? "0",
          price: r.price ?? "0",
          fees: r.fees ?? "0",
          fxRate: r.fx_rate,
          accruedInterest: r.accrued_interest,
        });
        break;
      case "dividend":
      case "coupon":
        out.push({
          ...base,
          type: r.type,
          grossAmount: r.gross_amount ?? "0",
          taxWithheld: r.tax_withheld ?? "0",
          fxRate: r.fx_rate,
        });
        break;
      case "split":
        out.push({
          ...base,
          type: "split",
          splitNew: r.split_new ?? "1",
          splitOld: r.split_old ?? "1",
        });
        break;
      case "tax":
        break;
    }
  }
  return out;
}

export function toTaxes(rows: readonly EngineRow[]): TaxPayment[] {
  return rows
    .filter((r) => r.type === "tax")
    .map((r) => ({ id: r.id, date: r.date, kind: r.tax_kind ?? "other", amount: r.amount ?? "0" }));
}

export async function movementsOf(
  db: Kysely<Database>,
  portfolioId: number,
  assetId: number,
): Promise<AssetMovement[]> {
  const rows = await db
    .selectFrom("movements")
    .select(ENGINE_COLUMNS)
    .where("portfolio_id", "=", portfolioId)
    .where("asset_id", "=", assetId)
    .where("type", "<>", "tax")
    .execute();
  return toMovements(rows);
}

export interface QuantityProblem {
  readonly code: "negative_quantity" | "nothing_held";
  readonly date: string;
  readonly held: string;
}

/** Null when every movement is allowed by the quantity held on its date (domain.md). */
export function quantityProblem(
  type: AssetType,
  movements: readonly AssetMovement[],
): QuantityProblem | null {
  try {
    computePosition(type, movements);
    return null;
  } catch (error) {
    if (error instanceof PositionError) {
      return { code: error.code, date: error.date, held: error.held };
    }
    throw error;
  }
}
