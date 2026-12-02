import { describe, expect, it } from "vitest";
import { niceTicks, paddedRange, runs, spread } from "../src/components/charts/scale.ts";
import {
  formatAxisEuro,
  formatAxisPercent,
  formatDayMonth,
  formatMonthYear,
  todayRome,
} from "../src/format.ts";

describe("chart scales", () => {
  it("picks round ticks inside the range", () => {
    expect(niceTicks(0, 100).values).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(-3, 7).values).toEqual([-2.5, 0, 2.5, 5]);
    expect(niceTicks(5, 5).values.length).toBeGreaterThan(0);
  });

  it("never gives an empty range, for flat lines too", () => {
    const [min, max] = paddedRange([100, 100]);
    expect(max).toBeGreaterThan(min);
    expect(paddedRange([0, 0])).toEqual([-1, 1]);
  });

  it("splits a line where it becomes stale", () => {
    expect(runs([false, false, true, true, false])).toEqual([
      { from: 0, to: 1, flag: false },
      { from: 1, to: 3, flag: true },
      { from: 3, to: 4, flag: false },
    ]);
    expect(runs([false])).toEqual([]);
  });

  it("spreads labels over the first and last point", () => {
    expect(spread(11, 3)).toEqual([0, 5, 10]);
    expect(spread(2, 5)).toEqual([0, 1]);
    expect(spread(1, 5)).toEqual([0]);
    expect(spread(0, 5)).toEqual([]);
  });
});

describe("axis formats", () => {
  it("abbreviates thousands only when the labels stay distinct", () => {
    expect(formatAxisEuro(120_000, 20_000)).toBe("120k");
    expect(formatAxisEuro(12_500, 500)).toBe("12,5k");
    expect(formatAxisEuro(900, 100)).toBe("900");
    expect(formatAxisEuro(10_020, 20)).toBe("10.020");
    expect(formatAxisEuro(2.5, 2.5)).toBe("2,5");
    expect(formatAxisEuro(-2000, 1000, true)).toBe("−2k");
    expect(formatAxisEuro(2000, 1000, true)).toBe("+2k");
  });

  it("signs percentages", () => {
    expect(formatAxisPercent(0, 5)).toBe("0%");
    expect(formatAxisPercent(7.5, 2.5)).toBe("+7,5%");
    expect(formatAxisPercent(-5, 5)).toBe("−5%");
  });

  it("formats dates and finds today in Rome", () => {
    expect(formatDayMonth("2026-11-27")).toBe("27 nov");
    expect(formatMonthYear("2026-11-27")).toBe("nov 26");
    expect(todayRome(new Date("2026-11-29T23:30:00Z"))).toBe("2026-11-30");
  });
});
