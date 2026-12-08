import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type AssetClass,
  allocation,
  benchmarkSeries,
  calendarEvents,
  classWeights,
  expectedIncome,
  type Holding,
  incomeByMonth,
  incomeByYear,
  latentTax,
  type MixClass,
  maturitiesByYear,
} from "../src/analysis.ts";
import { areaOf, countryOfIsin } from "../src/countries.ts";
import { dateOf, dayNumber } from "../src/days.ts";
import { round, sum } from "../src/decimal.ts";
import type { AssetMovement, Income, Trade } from "../src/position.ts";

/** Golden examples L, M, N, P, computed independently from domain.md. */
const golden = JSON.parse(
  readFileSync(new URL("./fixtures/analysis.json", import.meta.url), "utf8"),
);

/** Example N continued (months, yield, maturities), computed independently from domain.md. */
const charts = JSON.parse(readFileSync(new URL("./fixtures/charts.json", import.meta.url), "utf8"));

/** Every decimal of a result at the fixtures' precision. */
function at10(v: unknown): unknown {
  if (typeof v === "string") return /^-?\d+(\.\d+)?$/.test(v) ? round(v, 10) : v;
  if (Array.isArray(v)) return v.map(at10);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, at10(x)]));
  }
  return v;
}

const weights = (...list: [string, string][]) =>
  list.map(([country, percent]) => ({ country, percent }));
const holding = (h: Partial<Holding> & Pick<Holding, "key" | "value">): Holding => ({
  type: "etf",
  currency: "EUR",
  countries: null,
  classes: null,
  ...h,
});

/** Area groups without the countries' shares, which the fixtures leave out. */
const areas = (a: ReturnType<typeof allocation>) =>
  a.area.map((g) => ({
    key: g.key,
    value: g.value,
    share: g.share,
    countries: g.countries.map((c) => ({ key: c.key, value: c.value })),
  }));

let id = 0;
const trade = (
  type: Trade["type"],
  date: string,
  quantity: string,
  price: string,
  more: Partial<Trade> = {},
): Trade => ({ id: ++id, type, date, quantity, price, fees: "0", fxRate: "1", ...more });
const income = (
  type: Income["type"],
  date: string,
  grossAmount: string,
  taxWithheld: string,
  fxRate = "1",
): Income => ({ id: ++id, type, date, grossAmount, taxWithheld, fxRate });
const split = (date: string, splitNew: string, splitOld: string): AssetMovement => ({
  id: ++id,
  type: "split",
  date,
  splitNew,
  splitOld,
});

/** The fixtures have every number as a string. */
const years = (list: ReturnType<typeof incomeByYear>) =>
  at10(list.map((y) => ({ ...y, year: String(y.year) })));

describe("allocation", () => {
  it("L: type, currency, area", () => {
    const a = allocation([
      holding({
        key: "A",
        value: "6000",
        countries: weights(["US", "70"], ["JP", "10"], ["GB", "15"]),
      }),
      holding({
        key: "B",
        type: "stock",
        currency: "USD",
        value: "3000",
        countries: weights(["US", "100"]),
      }),
      holding({ key: "C", type: "bond", value: "1000", countries: weights(["IT", "100"]) }),
      holding({ key: "D", type: "etc_etn", value: "2000" }),
    ]);
    expect(at10({ total: a.total, type: a.type, currency: a.currency, area: areas(a) })).toEqual(
      golden.L,
    );
    expect(a.security.map((s) => s.key)).toEqual(["A", "B", "D", "C"]);
  });

  it("L2: percentages above 100, negative ones, ISIN as fallback", () => {
    const fromIsin = (isin: string) => {
      const c = countryOfIsin(isin);
      return c ? weights([c, "100"]) : null;
    };
    const a = allocation([
      holding({
        key: "A",
        value: "1000",
        countries: weights(["US", "80"], ["JP", "30"], ["GB", "-5"]),
      }),
      holding({
        key: "B",
        type: "stock",
        value: "500",
        countries: fromIsin("US0378331005"),
      }),
      holding({ key: "C", type: "bond", value: "250", countries: fromIsin("XS2571924070") }),
    ]);
    expect(at10(areas(a))).toEqual(golden.L2.area ?? golden.L2);
  });

  it("L3: by class, with a choice by hand", () => {
    const mix = (...list: [MixClass, string][]) =>
      list.map(([cls, percent]) => ({ class: cls, percent }));
    const of = (
      type: Holding["type"],
      m: ReturnType<typeof mix> | null,
      choice: AssetClass | null = null,
    ) => classWeights(type, m, choice);
    const list = [
      holding({ key: "A", value: "6000", classes: of("etf", null) }),
      holding({ key: "B", type: "stock", value: "3000", classes: of("stock", null) }),
      holding({ key: "C", type: "bond", value: "1000", classes: of("bond", null) }),
      holding({ key: "D", type: "etc_etn", value: "2000", classes: of("etc_etn", null) }),
      holding({
        key: "E",
        value: "4000",
        classes: of("etf", mix(["bond", "99.88"], ["cash", "0.12"])),
      }),
      holding({
        key: "F",
        value: "2000",
        classes: of("etf", mix(["equity", "58.42"], ["bond", "41.58"])),
      }),
      holding({
        key: "G",
        value: "1000",
        classes: of("etf", mix(["equity", "97"], ["cash", "1"]), "bond"),
      }),
      holding({
        key: "H",
        value: "500",
        classes: of("etf", mix(["equity", "90"], ["cash", "20"], ["other", "-3"])),
      }),
    ];
    const alone = (key: string) =>
      allocation(list.filter((h) => h.key === key)).class.map((c) => ({
        key: c.key,
        value: c.value,
      }));
    expect(
      at10({
        total: allocation(list).total,
        class: allocation(list).class,
        F: alone("F"),
        H: alone("H"),
      }),
    ).toEqual(golden.L3);
  });

  it("class: what a mix leaves out is other; type and choice need no mix", () => {
    const a = allocation([
      holding({
        key: "A",
        value: "1000",
        classes: classWeights("etf", [{ class: "equity", percent: "97" }], null),
      }),
    ]);
    expect(a.class.map((c) => [c.key, c.value])).toEqual([
      ["equity", "970"],
      ["other", "30"],
    ]);
    expect(classWeights("crypto", null, null)).toEqual([{ class: "crypto", percent: "100" }]);
    expect(classWeights("etf", [], null)).toBeNull();
    expect(classWeights("etc_etn", null, "crypto")).toEqual([{ class: "crypto", percent: "100" }]);
  });

  it("the same security in two portfolios is one group; worthless and empty ones are left out", () => {
    const a = allocation([
      holding({ key: "A", value: "60" }),
      holding({ key: "A", value: "40" }),
      holding({ key: "B", value: "0" }),
    ]);
    expect(a.security).toEqual([{ key: "A", value: "100", share: "1" }]);
    expect(allocation([]).total).toBe("0");
  });

  it("an unknown country is other, an ETC is unassigned whatever its ISIN", () => {
    const a = allocation([
      holding({ key: "A", value: "10", countries: weights(["QQ", "100"]) }),
      holding({ key: "B", type: "etc_etn", value: "5", countries: weights(["JE", "100"]) }),
    ]);
    expect(a.area.map((g) => [g.key, g.value])).toEqual([
      ["other", "10"],
      ["unassigned", "5"],
    ]);
    expect(areaOf("TR")).toBe("europe");
    expect(areaOf("AU")).toBe("asia_pacific");
  });

  it("parts add up to the value", () => {
    const a = allocation([
      holding({
        key: "A",
        value: "1000",
        countries: weights(["US", "33.33"], ["JP", "33.34"], ["FR", "33.33"], ["IT", "7"]),
      }),
    ]);
    expect(round(sum(a.area.map((g) => g.value)), 10)).toBe("1000");
  });
});

describe("latent tax", () => {
  it("P: no offset between positions", () => {
    const bond = latentTax("65", "government", "bond");
    const p1 = latentTax("100", "standard", "etf");
    const p2 = sum([latentTax("-40", "standard", "stock"), bond]);
    expect(at10({ portfolio1: p1, portfolio2: p2, total: sum([p1, p2]) })).toEqual(golden.P);
  });

  it("crypto-assets at 33%, whatever their tax class", () => {
    expect(latentTax("200", "standard", "crypto")).toBe("66");
    expect(latentTax("-50", "standard", "crypto")).toBe("0");
  });
});

describe("calendar", () => {
  const btp = [
    trade("buy", "2025-11-10", "10000", "98.5", { fees: "5", accruedInterest: "58.01" }),
    income("coupon", "2026-03-01", "150", "18.75"),
    income("coupon", "2026-09-01", "150", "18.75"),
  ];
  const stock = [
    trade("buy", "2025-06-02", "100", "10"),
    income("dividend", "2025-11-20", "40", "10.4"),
    income("dividend", "2026-05-20", "50", "13"),
    split("2026-07-01", "2", "1"),
    trade("buy", "2026-09-01", "50", "6"),
  ];
  const events = (today: string, list: [string, Parameters<typeof calendarEvents>[0]][]): unknown =>
    at10(
      list
        .flatMap(([asset, p]) => calendarEvents(p, today).map((e) => ({ ...e, asset })))
        .sort((a, b) => a.date.localeCompare(b.date)),
    );
  const base = { fxRate: "1", rateOf: () => "1", bond: null } as const;

  it("N: splits, dividends older than a year, coupons and maturity", () => {
    expect(
      events("2026-11-30", [
        ["stock", { ...base, type: "stock", taxClass: "standard", movements: stock }],
        [
          "btp",
          {
            ...base,
            type: "bond",
            taxClass: "government",
            movements: btp,
            bond: { maturity: "2030-03-01", rate: "3", frequency: 2 },
          },
        ],
      ]),
    ).toEqual(golden.N.events);
    expect(years(incomeByYear([...stock, ...btp], 2026))).toEqual(golden.N.years);
  });

  it("N continued: income by month, expected yield, maturities per year", () => {
    const today = "2026-11-30";
    const list = [
      ...calendarEvents({ ...base, type: "stock", taxClass: "standard", movements: stock }, today),
      ...calendarEvents(
        {
          ...base,
          type: "bond",
          taxClass: "government",
          movements: btp,
          bond: { maturity: "2030-03-01", rate: "3", frequency: 2 },
        },
        today,
      ),
    ];
    const want = charts.N;
    expect(at10(incomeByMonth([...stock, ...btp], list, today))).toEqual(want.months);
    // K = 1 300 + 9 855, V = 1 625 + 9 920.
    const expected = expectedIncome(list, "11155", "11545");
    expect([round(expected.total, 10), expected.onCost, expected.onValue].map(at10)).toEqual([
      want.expectedTotal,
      want.yieldOnCost,
      want.yieldOnValue,
    ]);
    expect(expectedIncome(list, "0", "0")).toMatchObject({ onCost: null, onValue: null });
    expect(at10(maturitiesByYear(list))).toEqual(want.maturities);
  });

  it("maturities per year: empty years in between count 0; months outside the window are left out", () => {
    const redemption = (date: string, gross: string) => ({
      date,
      kind: "redemption" as const,
      gross,
    });
    expect(
      maturitiesByYear([
        redemption("2027-03-01", "1000"),
        redemption("2030-06-01", "500"),
        redemption("2027-09-01", "2500"),
      ]),
    ).toEqual([
      { year: 2027, amount: "3500", count: 2 },
      { year: 2028, amount: "0", count: 0 },
      { year: 2029, amount: "0", count: 0 },
      { year: 2030, amount: "500", count: 1 },
    ]);
    expect(maturitiesByYear([])).toEqual([]);
    const months = incomeByMonth(
      [income("dividend", "2024-01-10", "10", "0"), income("dividend", "2026-01-10", "10", "2")],
      [{ date: "2028-01-01", kind: "dividend", net: "5" }],
      "2026-01-31",
    );
    expect(months).toHaveLength(24);
    expect([months[0]?.month, months.at(-1)?.month]).toEqual(["2025-02", "2027-01"]);
    expect(months.find((m) => m.month === "2026-01")).toMatchObject({ dividends: "8" });
    expect(months.every((m) => m.expected === "0")).toBe(true);
  });

  it("N2: leap day, reverse split, foreign currency, recorded coupon", () => {
    const usd = [
      trade("buy", "2027-01-04", "10", "50", { fxRate: "1.04" }),
      income("dividend", "2027-06-15", "8", "1.2", "1.05"),
      split("2027-06-15", "1", "2"),
      income("dividend", "2028-02-29", "4", "0.6", "1.08"),
      trade("sell", "2028-02-29", "1", "90", { fxRate: "1.08" }),
    ];
    const bond = [
      trade("buy", "2027-10-01", "5000", "99", { accruedInterest: "17" }),
      income("coupon", "2027-11-30", "50", "13"),
      income("coupon", "2028-02-29", "50", "13"),
    ];
    const sorted = (list: { date: string; kind: string }[]) =>
      [...list].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
    expect(
      sorted(
        events("2028-02-29", [
          [
            "stock",
            {
              ...base,
              type: "stock",
              taxClass: "standard",
              movements: usd,
              fxRate: "1.1",
              rateOf: () => "1.1",
            },
          ],
          [
            "btp",
            {
              ...base,
              type: "bond",
              taxClass: "standard",
              movements: bond,
              bond: { maturity: "2028-08-31", rate: "4", frequency: 4 },
            },
          ],
        ]) as { date: string; kind: string }[],
      ),
    ).toEqual(
      sorted(
        golden.N2.events.map((e: { asset: string }) => ({
          ...e,
          asset: e.asset === "stock" ? "stock" : "btp",
        })),
      ),
    );
    expect(years(incomeByYear([...usd, ...bond], 2028))).toEqual(golden.N2.years);
  });

  it("nothing is expected from a closed position, nor from a dividend with nothing held before it", () => {
    const closed = [...stock, trade("sell", "2026-10-01", "250", "6")];
    expect(
      calendarEvents(
        { ...base, type: "stock", taxClass: "standard", movements: closed },
        "2026-11-30",
      ),
    ).toEqual([]);
    const late = [
      trade("buy", "2026-05-20", "10", "10"),
      income("dividend", "2026-05-20", "5", "1"),
    ];
    expect(
      calendarEvents(
        { ...base, type: "stock", taxClass: "standard", movements: late },
        "2026-11-30",
      ),
    ).toEqual([]);
  });

  it("the coupon of today is expected until it is recorded", () => {
    const p = {
      ...base,
      type: "bond" as const,
      taxClass: "government" as const,
      bond: { maturity: "2030-03-01", rate: "3", frequency: 2 },
    };
    const before = calendarEvents({ ...p, movements: btp.slice(0, 2) }, "2026-09-01");
    expect(before[0]).toMatchObject({ date: "2026-09-01", kind: "coupon", net: "131.25" });
    expect(calendarEvents({ ...p, movements: btp }, "2026-09-01")[0]?.date).toBe("2027-03-01");
  });
});

describe("benchmark", () => {
  const input = {
    prices: [
      { date: "2025-01-02", price: "100" },
      { date: "2025-01-03", price: "102" },
      { date: "2025-01-07", price: "101" },
    ],
    rates: [
      { date: "2025-01-02", rate: "1" },
      { date: "2025-01-03", rate: "1.02" },
      { date: "2025-01-06", rate: "1.01" },
    ],
  };
  const days = (from: string, to: string) =>
    Array.from({ length: dayNumber(to) - dayNumber(from) + 1 }, (_, i) =>
      dateOf(dayNumber(from) + i),
    );
  const run = (start: string, dates: string[]) => {
    const b = benchmarkSeries(input, start, dates);
    return {
      since: b?.since,
      values: at10(dates.map((date, i) => ({ date, value: b?.values[i] ?? null }))),
    };
  };

  it("M: carried forward, converted day by day", () => {
    expect(run("2025-01-02", days("2025-01-03", "2025-01-07")).values).toEqual(golden.M.s0102);
    expect(run("2025-01-01", days("2025-01-02", "2025-01-07"))).toEqual(golden.M.s0101);
  });

  it("none in a currency without any rate", () => {
    expect(benchmarkSeries({ ...input, rates: [] }, "2025-01-02", ["2025-01-03"])).toBeNull();
  });

  it("none without a price in the horizon", () => {
    expect(benchmarkSeries(input, "2024-12-01", ["2024-12-02", "2025-01-01"])).toBeNull();
    expect(benchmarkSeries({ prices: [], rates: null }, "2025-01-01", ["2025-01-02"])).toBeNull();
  });
});
