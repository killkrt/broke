import { describe, expect, it } from "vitest";
import { niceTicks, paddedRange, runs, spread } from "../src/components/charts/scale.ts";
import { tintStrength, treemap } from "../src/components/charts/treemap.ts";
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

describe("positions map", () => {
  const area = (r: { width: number; height: number }) => r.width * r.height;

  it("fills the box with areas proportional to the values, without overlaps", () => {
    const values = [40, 25, 15, 10, 6, 3, 1];
    const rects = treemap(values, 600, 320);
    const total = values.reduce((a, v) => a + v, 0);
    for (const [i, r] of rects.entries()) {
      expect(area(r)).toBeCloseTo(((values[i] as number) / total) * 600 * 320, 6);
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.width).toBeLessThanOrEqual(600 + 1e-6);
      expect(r.y + r.height).toBeLessThanOrEqual(320 + 1e-6);
    }
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapX <= 1e-6 || overlapY <= 1e-6).toBe(true);
      }
    }
  });

  it("keeps tiles close to squares", () => {
    const rects = treemap([6, 6, 4, 3, 2, 2, 1], 600, 400);
    // The example of the paper that describes the layout: no tile is a thin strip.
    for (const r of rects) {
      expect(Math.max(r.width / r.height, r.height / r.width)).toBeLessThan(3.1);
    }
    expect(rects[0]).toMatchObject({ x: 0, y: 0 });
  });

  it("one value takes everything; none, or no room, gives empty tiles", () => {
    expect(treemap([5], 300, 200)).toEqual([{ x: 0, y: 0, width: 300, height: 200 }]);
    expect(treemap([], 300, 200)).toEqual([]);
    expect(treemap([3, 0], 300, 200)[1]).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(area(treemap([3, 1], 0, 200)[0] ?? { width: 1, height: 1 })).toBe(0);
  });

  it("tints up to the full strength of the horizon", () => {
    expect(tintStrength(0.01, 0.02)).toBe(0.5);
    expect(tintStrength(-0.05, 0.02)).toBe(1);
    expect(tintStrength(0, 0.25)).toBe(0);
  });
});
