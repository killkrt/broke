import type { AssetMovement, Trade } from "../src/position.ts";
import type { SeriesPosition } from "../src/series.ts";

/** Inputs of domain.md Examples E, I and J. */
const trade = (
  type: "buy" | "sell",
  date: string,
  quantity: string,
  price: string,
  extra: Partial<Trade> = {},
): Trade => ({
  id: `${type}-${date}`,
  type,
  date,
  quantity,
  price,
  fees: "0",
  fxRate: "1",
  ...extra,
});

const asPrices = (movements: readonly AssetMovement[]) =>
  movements.flatMap((m) => ("price" in m ? [{ date: m.date, price: m.price }] : []));
const asRates = (movements: readonly AssetMovement[]) =>
  movements.flatMap((m) => ("price" in m ? [{ date: m.date, rate: m.fxRate }] : []));

function position(
  p: Pick<SeriesPosition, "type" | "movements" | "prices"> & Partial<SeriesPosition>,
): SeriesPosition {
  return {
    restatable: true,
    rates: null,
    tradePrices: asPrices(p.movements),
    tradeRates: asRates(p.movements),
    ...p,
  };
}

const prices = (...list: [string, string][]) => list.map(([date, price]) => ({ date, price }));

export const exampleE = [
  position({
    type: "etf",
    movements: [
      trade("buy", "2025-01-06", "10", "100"),
      trade("buy", "2025-01-08", "10", "110"),
      trade("sell", "2025-01-09", "5", "105"),
    ],
    prices: prices(
      ["2025-01-06", "100"],
      ["2025-01-07", "110"],
      ["2025-01-08", "99"],
      ["2025-01-09", "105"],
    ),
  }),
];

/** Example E, continued (domain.md "Total gain and simple return"): a dividend of 30.00 on day 4. */
export const exampleE4 = [
  position({
    type: "etf",
    movements: [
      ...((exampleE[0] as SeriesPosition).movements as AssetMovement[]),
      {
        id: "dividend",
        type: "dividend",
        date: "2025-01-10",
        grossAmount: "30",
        taxWithheld: "0",
        fxRate: "1",
      },
    ],
    prices: prices(
      ["2025-01-06", "100"],
      ["2025-01-07", "110"],
      ["2025-01-08", "99"],
      ["2025-01-09", "105"],
      ["2025-01-10", "105"],
    ),
  }),
];

export const exampleI = [
  position({
    type: "stock",
    movements: [
      trade("buy", "2025-06-02", "10", "100", { fxRate: "1.11", fees: "3" }),
      { id: "split", type: "split", date: "2025-06-06", splitNew: "4", splitOld: "1" },
      {
        id: "dividend",
        type: "dividend",
        date: "2025-06-09",
        grossAmount: "12",
        taxWithheld: "3",
        fxRate: "1.07",
      },
      trade("sell", "2025-06-10", "20", "28", { fxRate: "1.05", fees: "3" }),
      trade("sell", "2025-06-11", "20", "27.5", { fxRate: "1.05", fees: "3" }),
    ],
    prices: prices(
      ["2025-06-03", "25"],
      ["2025-06-04", "26"],
      ["2025-06-05", "25.5"],
      ["2025-06-06", "27"],
      ["2025-06-09", "26.5"],
      ["2025-06-10", "28"],
    ),
    rates: [
      { date: "2025-06-02", rate: "1.1" },
      { date: "2025-06-03", rate: "1.12" },
      { date: "2025-06-05", rate: "1.08" },
      { date: "2025-06-10", rate: "1.05" },
    ],
  }),
  position({
    type: "bond",
    movements: [
      trade("buy", "2025-06-04", "5000", "99", { fees: "2", accruedInterest: "15" }),
      trade("sell", "2025-06-11", "5000", "100", { fees: "2", accruedInterest: "20" }),
      {
        id: "coupon",
        type: "coupon",
        date: "2025-06-13",
        grossAmount: "50",
        taxWithheld: "6.25",
        fxRate: "1",
      },
    ],
    prices: prices(["2025-06-04", "99.2"], ["2025-06-06", "99.5"]),
  }),
];

export const exampleJ = [
  position({
    type: "etf",
    movements: [
      trade("buy", "2025-06-02", "10", "50"),
      trade("buy", "2025-06-03", "5", "51", { fees: "1" }),
      { id: "split", type: "split", date: "2025-06-06", splitNew: "2", splitOld: "1" },
    ],
    prices: prices(["2025-06-04", "52"], ["2025-06-10", "27"]),
    restatable: false,
  }),
];

/** Example Q (domain.md "Statistics"): ETF A and stock B, EUR. */
export const exampleQ = {
  A: position({
    type: "etf",
    movements: [
      trade("buy", "2025-12-22", "10", "100", { fees: "2" }),
      trade("buy", "2026-01-07", "5", "96", { fees: "1" }),
      trade("sell", "2026-01-28", "6", "104", { fees: "1.5" }),
    ],
    prices: prices(
      ["2025-12-22", "100"],
      ["2025-12-23", "101"],
      ["2025-12-29", "98"],
      ["2025-12-31", "99.5"],
      ["2026-01-05", "95"],
      ["2026-01-07", "96"],
      ["2026-01-12", "97.5"],
      ["2026-01-19", "101"],
      ["2026-01-26", "103"],
      ["2026-01-28", "104"],
      ["2026-02-02", "102"],
      ["2026-02-05", "105"],
    ),
  }),
  B: position({
    type: "stock",
    movements: [
      trade("buy", "2026-01-02", "20", "50", { fees: "2" }),
      {
        id: "dividend-q",
        type: "dividend",
        date: "2026-01-21",
        grossAmount: "10",
        taxWithheld: "2.6",
        fxRate: "1",
      },
    ],
    prices: prices(
      ["2026-01-02", "50"],
      ["2026-01-09", "47"],
      ["2026-01-16", "45.5"],
      ["2026-01-23", "48"],
      ["2026-01-30", "49"],
      ["2026-02-04", "51"],
    ),
  }),
  taxes: [
    { id: "cg", date: "2026-01-29", kind: "capital_gain" as const, amount: "5" },
    { id: "bollo", date: "2026-01-31", kind: "stamp_duty" as const, amount: "3" },
  ],
};

/** domain.md Example U: the USD stock of Example G with no known price (trades give price and rate). */
export const exampleU = position({
  type: "stock",
  movements: [
    trade("buy", "2025-02-03", "20", "50", { fxRate: "1.04", fees: "2" }),
    {
      id: "dividend-1",
      type: "dividend",
      date: "2025-05-15",
      grossAmount: "10",
      taxWithheld: "2.6",
      fxRate: "1.12",
    },
    { id: "split", type: "split", date: "2025-06-10", splitNew: "2", splitOld: "1" },
    trade("sell", "2025-06-10", "10", "30", { fxRate: "1.14", fees: "2" }),
    trade("buy", "2025-09-01", "5", "28", { fxRate: "1.17", fees: "1" }),
    {
      id: "dividend-2",
      type: "dividend",
      date: "2025-11-14",
      grossAmount: "7",
      taxWithheld: "1.82",
      fxRate: "1.16",
    },
  ],
  prices: [],
  rates: [],
});

/** domain.md Example V: what Example Q is compared with. */
export const exampleV = {
  riskFree: [
    { date: "2025-12-19", rate: "2" },
    { date: "2026-01-16", rate: "1.9" },
  ],
  benchmark: prices(
    ["2025-12-22", "200"],
    ["2025-12-23", "201"],
    ["2025-12-29", "198"],
    ["2025-12-31", "199"],
    ["2026-01-05", "196"],
    ["2026-01-07", "197"],
    ["2026-01-12", "199"],
    ["2026-01-14", "200"],
    ["2026-01-19", "202"],
    ["2026-01-21", "201"],
    ["2026-01-26", "204"],
    ["2026-01-28", "205"],
    ["2026-02-02", "203"],
    ["2026-02-05", "206"],
  ),
};

/** domain.md "Rolling return": one ETF held for a little more than a year. */
export const exampleRolling = position({
  type: "etf",
  movements: [trade("buy", "2025-01-31", "10", "100")],
  prices: prices(
    ["2025-01-31", "100"],
    ["2025-02-28", "105"],
    ["2026-01-30", "110"],
    ["2026-02-27", "121"],
    ["2026-03-10", "126"],
  ),
});
