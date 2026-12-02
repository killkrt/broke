import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dateOf, dayNumber, monthsBefore, weekdayOf, weekdaysBetween } from "../src/days.ts";
import { round, toDecimalString } from "../src/decimal.ts";
import { priceOn, tradePrices, valuationSeries } from "../src/series.ts";
import { exampleE, exampleI, exampleJ } from "./series-examples.ts";

/**
 * Golden examples E, I, J (domain.md), computed independently from the spec by a sub-agent that
 * never saw this code. If code and fixture disagree, the spec decides.
 */
const golden = JSON.parse(readFileSync(new URL("./fixtures/returns.json", import.meta.url), "utf8"))
  .series as Record<"E" | "I" | "J", Record<string, string>[]>;

describe("valuation series: golden examples", () => {
  for (const [id, positions] of [
    ["E", exampleE],
    ["I", exampleI],
    ["J", exampleJ],
  ] as const) {
    it(id, () => {
      const expected = golden[id];
      const days = valuationSeries(positions, expected.at(-1)?.date as string);
      expect(
        days.map((d) => ({
          date: d.date,
          value: round(toDecimalString(d.value), 10),
          deposits: round(toDecimalString(d.deposits), 10),
          withdrawals: round(toDecimalString(d.withdrawals), 10),
          income: round(toDecimalString(d.income), 10),
        })),
      ).toEqual(
        expected.map(({ date, value, deposits, withdrawals, income }) => ({
          date,
          value,
          deposits,
          withdrawals,
          income,
        })),
      );
    });
  }

  it("is empty without movements or before the first one", () => {
    expect(valuationSeries([], "2025-06-10")).toEqual([]);
    expect(valuationSeries(exampleI, "2025-06-01")).toEqual([]);
  });
});

describe("prices and splits", () => {
  const split = (date: string, splitNew = "10", splitOld = "1") =>
    ({ id: date, type: "split", date, splitNew, splitOld }) as const;
  const base = {
    type: "etf" as const,
    movements: [split("2025-03-10")],
    restatable: true,
    tradePrices: [],
  };
  const at = (prices: { date: string; price: string }[], date: string, extra = {}) =>
    priceOn({ ...base, prices, ...extra }, date)?.price;

  it("brings restated closes back to the units of their day", () => {
    const prices = [
      { date: "2025-03-07", price: "11" },
      { date: "2025-03-10", price: "11.2" },
    ];
    expect(at(prices, "2025-03-07")).toBe("110");
    expect(at(prices, "2025-03-10")).toBe("11.2");
  });

  it("leaves closes alone when the series jumps at the split", () => {
    const prices = [
      { date: "2025-03-07", price: "110" },
      { date: "2025-03-10", price: "11.2" },
    ];
    expect(at(prices, "2025-03-07")).toBe("110");
    expect(at(prices, "2025-03-10")).toBe("11.2");
  });

  it("carries a price across a split, manual and trade prices included", () => {
    const prices = [{ date: "2025-03-01", price: "110" }];
    expect(at(prices, "2025-03-12", { restatable: false })).toBe("11");
    expect(at([], "2025-03-12", { tradePrices: prices })).toBe("11");
    // A close with nothing after the split yet was published before it.
    expect(at(prices, "2025-03-12")).toBe("11");
  });

  it("handles a reverse split and two restated splits", () => {
    const movements = [split("2025-02-03", "2", "1"), split("2025-03-10", "1", "5")];
    const prices = [
      { date: "2025-01-31", price: "50" },
      { date: "2025-02-03", price: "51" },
      { date: "2025-03-10", price: "49" },
    ];
    const p = (d: string) => priceOn({ ...base, movements, prices }, d)?.price;
    expect(p("2025-01-31")).toBe("20"); // 50 × 2 / 5
    expect(p("2025-02-03")).toBe("10.2");
    expect(p("2025-03-10")).toBe("49");
  });

  it("converts a trade made in another currency", () => {
    const trades = [{ date: "2025-01-10", price: "100", currency: "EUR", fxRate: "1" }];
    expect(tradePrices(trades, "USD", [{ date: "2025-01-09", rate: "1.05" }])).toEqual([
      { date: "2025-01-10", price: "105" },
    ]);
    expect(tradePrices(trades, "EUR", [])).toEqual([{ date: "2025-01-10", price: "100" }]);
  });
});

describe("splits after the sale", () => {
  const trade = (type: "buy" | "sell", date: string, price: string) =>
    ({ id: `${type}${date}`, type, date, quantity: "10", price, fees: "0", fxRate: "1" }) as const;
  const closed = {
    type: "stock" as const,
    movements: [trade("buy", "2025-06-02", "100"), trade("sell", "2025-06-05", "104")],
    // Restated after a 4:1 split on 2025-07-01.
    prices: ["02", "03", "04", "05"].map((d, i) => ({
      date: `2025-06-${d}`,
      price: ["25", "25.5", "25.8", "26"][i] as string,
    })),
    restatable: true,
    rates: null,
    tradeRates: [],
    tradePrices: [
      { date: "2025-06-02", price: "100" },
      { date: "2025-06-05", price: "104" },
    ],
  };
  const values = (p: typeof closed & { otherSplits?: readonly never[] }) =>
    valuationSeries([p], "2025-06-06").map((d) => toDecimalString(d.value));

  it("uses the split recorded in another portfolio", () => {
    const other = { id: 1, type: "split", date: "2025-07-01", splitNew: "4", splitOld: "1" };
    expect(values({ ...closed, otherSplits: [other as never] })).toEqual([
      "1000",
      "1020",
      "1032",
      "0",
      "0",
    ]);
  });

  it("recognises one recorded nowhere from the trades of a closed holding", () => {
    expect(values(closed)).toEqual(["1000", "1020", "1032", "0", "0"]);
  });

  it("leaves alone holdings whose trades agree with the closes, or disagree with each other", () => {
    const normal = { ...closed, tradePrices: [] };
    expect(values(normal)[0]).toBe("250");
    const typo = {
      ...closed,
      tradePrices: [
        { date: "2025-06-02", price: "25" },
        { date: "2025-06-05", price: "104" },
      ],
    };
    expect(values(typo)[0]).toBe("250");
  });

  it("does not use another portfolio's split while this one was holding", () => {
    const other = { id: 1, type: "split", date: "2025-06-04", splitNew: "4", splitOld: "1" };
    const normal = { ...closed, tradePrices: [], otherSplits: [other as never] };
    expect(values(normal)[0]).toBe("250");
  });
});

describe("rates before the first ECB one", () => {
  it("values a purchase made in euro at what was paid", () => {
    const rates = [{ date: "2025-06-10", rate: "1.06" }];
    const trades = [{ date: "2025-06-02", price: "100", currency: "EUR", fxRate: "1" }];
    for (const known of [rates, []]) {
      const days = valuationSeries(
        [
          {
            type: "stock",
            movements: [
              {
                id: 1,
                type: "buy",
                date: "2025-06-02",
                quantity: "10",
                price: "100",
                fees: "0",
                fxRate: "1",
              },
            ],
            prices: [],
            restatable: true,
            tradePrices: tradePrices(trades, "USD", known),
            rates: known,
            tradeRates: [],
          },
        ],
        "2025-06-03",
      );
      expect(round(toDecimalString(days[0]?.value as never), 10)).toBe("1000");
    }
  });
});

describe("stale prices", () => {
  it("marks days whose price is more than five weekdays old", () => {
    const days = valuationSeries(exampleJ, "2025-06-30");
    const stale = days.filter((d) => d.staleSince !== null);
    // Last price Tuesday 2025-06-10: the sixth weekday after it is Wednesday the 18th.
    expect(stale[0]).toMatchObject({ date: "2025-06-18", staleSince: "2025-06-10" });
    expect(stale).toHaveLength(13);
  });
});

describe("days", () => {
  it("converts, counts weekdays and goes back by months", () => {
    expect(dateOf(dayNumber("2024-02-29"))).toBe("2024-02-29");
    expect(weekdayOf(dayNumber("2025-06-02"))).toBe(0);
    expect(weekdayOf(dayNumber("2025-06-08"))).toBe(6);
    // Every pair over a few weeks, against a plain count.
    const start = dayNumber("2025-05-28");
    for (let a = start; a < start + 10; a++) {
      let n = 0;
      for (let b = a; b < a + 20; b++) {
        if (b > a && weekdayOf(b) < 5) n++;
        expect(weekdaysBetween(a, b)).toBe(n);
      }
    }
    expect(monthsBefore("2025-03-31", 1)).toBe("2025-02-28");
    expect(monthsBefore("2024-02-29", 12)).toBe("2023-02-28");
    expect(monthsBefore("2025-01-15", 1)).toBe("2024-12-15");
  });
});
