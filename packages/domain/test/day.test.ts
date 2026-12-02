import { describe, expect, it } from "vitest";
import { type DayPosition, dayChart } from "../src/day.ts";

const at = (time: string) => `2026-11-27T${time}:00.000Z`;
const etf: DayPosition = {
  type: "etf",
  quantity: "10",
  fxRate: "1",
  price: "102",
  quotedAt: at("09:02"),
  previousPrice: "99",
  bars: [
    { at: at("09:00"), price: "100" },
    { at: at("09:02"), price: "102" },
  ],
};

describe("day chart", () => {
  it("keeps a position without bars at its previous close until its quote", () => {
    const bond: DayPosition = {
      type: "bond",
      quantity: "1000",
      fxRate: "1",
      price: "101",
      quotedAt: at("09:05"),
      previousPrice: "100",
      bars: [],
    };
    expect(dayChart([etf, bond])).toEqual([
      { at: at("09:00"), value: "2000" },
      { at: at("09:02"), value: "2020" },
      { at: at("09:05"), value: "2030" },
    ]);
  });

  it("values a position not quoted in the session at its price now, and a late one at its close", () => {
    const old: DayPosition = { ...etf, quantity: "1", quotedAt: null, bars: [], price: "50" };
    const late: DayPosition = {
      ...etf,
      quantity: "1",
      price: "12",
      previousPrice: "10",
      quotedAt: at("09:02"),
      bars: [{ at: at("09:01"), price: "11" }],
    };
    expect(dayChart([etf, old, late]).map((p) => p.value)).toEqual(["1060", "1061", "1082"]);
  });

  it("is empty when no position has bars", () => {
    expect(dayChart([{ ...etf, bars: [] }])).toEqual([]);
    expect(dayChart([])).toEqual([]);
  });
});
