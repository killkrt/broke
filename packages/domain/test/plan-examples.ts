import type { PlanAsset, PlanClass, PlanDefinition, PlanSecurity } from "../src/plan.ts";
import type { AssetMovement, AssetType, Trade } from "../src/position.ts";
import { type DatedRate, tradePrices, tradeRates } from "../src/series.ts";

/** Inputs of domain.md Examples S and T, as the server would pass them to the engine. */

export interface ExampleMovement {
  readonly id: string;
  readonly asset: string;
  readonly type: "buy" | "sell" | "split";
  readonly date: string;
  readonly quantity?: string;
  readonly price?: string;
  readonly fees?: string;
  readonly fxRate?: string;
  readonly currency?: string;
  readonly ratio?: [string, string];
  readonly linked?: boolean;
}

export interface ExampleAsset {
  readonly id: string;
  readonly type: AssetType;
  readonly currency?: string;
  readonly prices: readonly [string, string][];
  readonly rates?: readonly [string, string][];
}

function movement(m: ExampleMovement): AssetMovement {
  if (m.type === "split") {
    const [splitNew, splitOld] = m.ratio ?? ["1", "1"];
    return { id: m.id, type: "split", date: m.date, splitNew, splitOld };
  }
  return {
    id: m.id,
    type: m.type,
    date: m.date,
    quantity: m.quantity ?? "0",
    price: m.price ?? "0",
    fees: m.fees ?? "0",
    fxRate: m.fxRate ?? "1",
  } satisfies Trade;
}

/** The portfolio's position of each asset, with every movement of it, linked or not. */
export function planAssets(
  assets: readonly ExampleAsset[],
  movements: readonly ExampleMovement[],
): PlanAsset[] {
  return assets.map((a) => {
    const own = movements.filter((m) => m.asset === a.id);
    const currency = a.currency ?? "EUR";
    const rates: DatedRate[] | null = a.rates
      ? a.rates.map(([date, rate]) => ({ date, rate }))
      : null;
    const trades = own
      .filter((m) => m.type !== "split")
      .map((m) => ({
        date: m.date,
        price: m.price ?? "0",
        currency: m.currency ?? currency,
        fxRate: m.fxRate ?? "1",
      }));
    return {
      assetId: a.id,
      position: {
        type: a.type,
        movements: own.map(movement),
        prices: a.prices.map(([date, price]) => ({ date, price })),
        restatable: true,
        tradePrices: tradePrices(trades, currency, rates ?? []),
        rates,
        tradeRates: tradeRates(trades, currency),
      },
    };
  });
}

export const linkedIds = (movements: readonly ExampleMovement[]) =>
  new Set(movements.filter((m) => m.linked).map((m) => m.id));

const cls = (id: string, weight: string, name = id): PlanClass => ({
  id,
  name,
  weight,
  retired: weight === "0",
});

const sec = (id: string, classId: string, share: string, fractional = false): PlanSecurity => ({
  id,
  classId,
  assetId: id,
  share,
  fractional,
  retired: share === "0",
});

// T1: portfolio P1, today 2026-12-10.
export const t1Assets: ExampleAsset[] = [
  {
    id: "X",
    type: "etf",
    prices: [
      ["2026-08-03", "50.00"],
      ["2026-08-21", "25.50"],
      ["2026-09-01", "26.00"],
      ["2026-10-06", "25.00"],
      ["2026-10-27", "28.00"],
      ["2026-11-02", "14.20"],
      ["2026-11-30", "15.00"],
      ["2026-12-02", "15.50"],
      ["2026-12-09", "16.00"],
    ],
  },
  {
    id: "Y",
    type: "stock",
    currency: "USD",
    prices: [
      ["2026-10-06", "100.00"],
      ["2026-10-30", "104.00"],
      ["2026-11-30", "110.00"],
      ["2026-12-09", "120.00"],
    ],
    rates: [
      ["2026-10-06", "1.25"],
      ["2026-10-30", "1.30"],
      ["2026-11-30", "1.25"],
      ["2026-12-09", "1.20"],
    ],
  },
  {
    id: "Z",
    type: "crypto",
    prices: [
      ["2026-10-07", "60000.00"],
      ["2026-10-30", "62000.00"],
      ["2026-11-30", "58000.00"],
      ["2026-12-09", "65000.00"],
    ],
  },
  {
    id: "W",
    type: "etf",
    prices: [
      ["2026-10-06", "30.00"],
      ["2026-10-30", "31.00"],
      ["2026-11-30", "29.00"],
      ["2026-12-09", "32.00"],
    ],
  },
  {
    id: "V",
    type: "etf",
    prices: [
      ["2026-10-01", "10.00"],
      ["2026-10-30", "10.50"],
      ["2026-11-30", "11.00"],
    ],
  },
];

export const t1Movements: ExampleMovement[] = [
  { id: "x1", asset: "X", type: "buy", date: "2026-08-03", quantity: "6", price: "50.00" },
  { id: "x2", asset: "X", type: "split", date: "2026-08-20", ratio: ["2", "1"] },
  {
    id: "x3",
    asset: "X",
    type: "buy",
    date: "2026-09-01",
    quantity: "10",
    price: "26.00",
    fees: "1.00",
    linked: true,
  },
  {
    id: "x4",
    asset: "X",
    type: "buy",
    date: "2026-10-06",
    quantity: "4",
    price: "25.00",
    fees: "1.00",
    linked: true,
  },
  {
    id: "y1",
    asset: "Y",
    type: "buy",
    date: "2026-10-06",
    quantity: "3",
    price: "100.00",
    fxRate: "1.25",
    currency: "USD",
    fees: "2.00",
    linked: true,
  },
  {
    id: "w1",
    asset: "W",
    type: "buy",
    date: "2026-10-06",
    quantity: "20",
    price: "30.00",
    linked: true,
  },
  {
    id: "z1",
    asset: "Z",
    type: "buy",
    date: "2026-10-07",
    quantity: "0.01",
    price: "60000.00",
    fees: "1.00",
    linked: true,
  },
  { id: "x5", asset: "X", type: "split", date: "2026-10-29", ratio: ["2", "1"] },
  { id: "w2", asset: "W", type: "sell", date: "2026-11-20", quantity: "5", price: "29.50" },
  {
    id: "x6",
    asset: "X",
    type: "buy",
    date: "2026-12-02",
    quantity: "6",
    price: "15.50",
    fees: "1.00",
    linked: true,
  },
  {
    id: "x7",
    asset: "X",
    type: "sell",
    date: "2026-12-04",
    quantity: "4",
    price: "15.80",
    fees: "1.00",
    linked: true,
  },
  {
    id: "z2",
    asset: "Z",
    type: "buy",
    date: "2026-12-09",
    quantity: "0.002",
    price: "65000.00",
    fees: "1.00",
  },
];

const t1Base = {
  target: "3000",
  targetDate: "2026-11-30",
  budget: "500",
  createdOn: "2026-10-05",
  closedOn: null,
} as const;

/** Until 2026-11-10. */
export const t1Before: PlanDefinition = {
  ...t1Base,
  classes: [cls("Azioni", "60"), cls("Altro", "40")],
  securities: [
    sec("X", "Azioni", "70"),
    sec("W", "Azioni", "30"),
    sec("Y", "Altro", "40"),
    sec("Z", "Altro", "40", true),
    sec("V", "Altro", "20"),
  ],
};

/** From 2026-11-10: W retired, V removed, "Altro" renamed. */
export const t1After: PlanDefinition = {
  ...t1Base,
  classes: [cls("Azioni", "60"), cls("Altro", "40", "Diversificati")],
  securities: [
    sec("X", "Azioni", "100"),
    sec("W", "Azioni", "0"),
    sec("Y", "Altro", "50"),
    sec("Z", "Altro", "50", true),
  ],
};

// T2 and T3: portfolio P2.
export const p2Assets: ExampleAsset[] = [
  {
    id: "R",
    type: "etf",
    prices: [
      ["2026-10-02", "100.00"],
      ["2026-10-30", "104.00"],
      ["2026-11-02", "103.00"],
      ["2026-11-03", "102.00"],
      ["2026-11-30", "106.00"],
      ["2026-12-04", "108.00"],
      ["2026-12-09", "110.00"],
    ],
  },
];

export const p2Movements: ExampleMovement[] = [
  { id: "r1", asset: "R", type: "buy", date: "2026-10-02", quantity: "5", price: "100.00" },
  {
    id: "r2",
    asset: "R",
    type: "buy",
    date: "2026-11-03",
    quantity: "6",
    price: "102.00",
    fees: "1.00",
  },
];

const oneSecurity = { classes: [cls("Azioni", "100")], securities: [sec("R", "Azioni", "100")] };

export const t3: PlanDefinition = {
  target: "2000",
  targetDate: "2026-10-31",
  budget: null,
  createdOn: "2026-10-01",
  closedOn: "2026-11-02",
  ...oneSecurity,
};

export const t2: PlanDefinition = {
  target: "1000",
  targetDate: "2027-06-30",
  budget: null,
  createdOn: "2026-11-02",
  closedOn: null,
  ...oneSecurity,
};
