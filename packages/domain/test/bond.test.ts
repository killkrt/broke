import { describe, expect, it } from "vitest";
import { couponAmount, couponDates } from "../src/bond.ts";

describe("coupon schedule", () => {
  it("matches domain.md Example C", () => {
    expect(couponDates("2030-03-01", 2, "2026-11-30", "2030-12-31")).toEqual([
      "2027-03-01",
      "2027-09-01",
      "2028-03-01",
      "2028-09-01",
      "2029-03-01",
      "2029-09-01",
      "2030-03-01",
    ]);
    expect(couponAmount("10000", "3", 2)).toBe("150");
  });

  it("keeps the last day of the month when maturity is one", () => {
    expect(couponDates("2031-08-31", 4, "2030-01-01", "2030-12-31")).toEqual([
      "2030-02-28",
      "2030-05-31",
      "2030-08-31",
      "2030-11-30",
    ]);
  });

  it("clamps other days to the month length", () => {
    expect(couponDates("2031-08-30", 2, "2031-01-01", "2031-12-31")).toEqual([
      "2031-02-28",
      "2031-08-30",
    ]);
  });

  it("includes both ends of the range and rejects odd frequencies", () => {
    expect(couponDates("2030-03-01", 1, "2029-03-01", "2030-03-01")).toEqual([
      "2029-03-01",
      "2030-03-01",
    ]);
    expect(() => couponDates("2030-03-01", 3, "2029-01-01", "2030-12-31")).toThrow(RangeError);
  });
});
