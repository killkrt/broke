import { describe, expect, it } from "vitest";
import { round } from "../src/decimal.ts";
import {
  type AssetType,
  computePosition,
  NegativeQuantityError,
  type Trade,
  totals,
  valuePosition,
} from "../src/position.ts";
import fixtures from "./fixtures/positions.json" with { type: "json" };

/**
 * Golden examples computed independently from docs/domain.md (by a sub-agent that never saw this
 * code). If code and fixture disagree, the spec decides; the fixture is never adjusted to the code.
 */
interface Example {
  id: string;
  assetType: string;
  movements: (Trade & { type: "buy" | "sell" })[];
  error?: string;
  date?: string;
  after?: Record<string, string>[];
  valuation?: Record<string, string>;
}

const at10 = (v: string) => round(v, 10);

describe("positions: golden examples", () => {
  for (const ex of fixtures.examples as Example[]) {
    const type = ex.assetType as AssetType;
    it(ex.id, () => {
      if (ex.error) {
        expect(ex.error).toBe("negative_quantity");
        let caught: unknown;
        try {
          computePosition(type, ex.movements);
        } catch (e) {
          caught = e;
        }
        expect(caught).toBeInstanceOf(NegativeQuantityError);
        expect((caught as NegativeQuantityError).date).toBe(ex.date);
        return;
      }
      const position = computePosition(type, ex.movements);
      expect(
        position.steps.map((s) => ({
          movementId: s.movementId,
          quantity: at10(s.quantity),
          totalCost: at10(s.totalCost),
          averagePrice: at10(s.averagePrice),
          realisedGain: at10(s.realisedGain),
        })),
      ).toEqual(ex.after);

      const v = ex.valuation as Record<string, string>;
      const valuation = valuePosition(type, position.state, v.price as string, v.fxRate as string);
      const sum = totals([{ state: position.state, valuation }]);
      expect({
        price: v.price,
        fxRate: v.fxRate,
        quantity: at10(position.state.quantity),
        value: at10(valuation.value),
        investedCapital: at10(sum.investedCapital),
        gain: at10(valuation.gain),
        gainPercent: at10(valuation.gainPercent),
        netDeposits: at10(sum.netDeposits),
        realisedGain: at10(position.state.realisedGain),
        accruedIncome: at10(position.state.accruedIncome),
      }).toEqual(v);
      expect(at10(sum.gain)).toBe(v.gain);
    });
  }
});

describe("totals", () => {
  it("sums positions and computes the percentage on the sum, never averaging", () => {
    const a = computePosition("etf", [
      {
        id: 1,
        type: "buy",
        date: "2025-01-01",
        quantity: "10",
        price: "100",
        fees: "0",
        fxRate: "1",
      },
    ]);
    const b = computePosition("etf", [
      {
        id: 2,
        type: "buy",
        date: "2025-01-01",
        quantity: "1",
        price: "1000",
        fees: "0",
        fxRate: "1",
      },
    ]);
    const t = totals([
      { state: a.state, valuation: valuePosition("etf", a.state, "110", "1") },
      { state: b.state, valuation: valuePosition("etf", b.state, "900", "1") },
    ]);
    expect(t).toEqual({
      value: "2000",
      investedCapital: "2000",
      gain: "0",
      gainPercent: "0",
      netDeposits: "2000",
      realisedGain: "0",
      incomeReceived: "0",
      taxesPaid: "0",
      totalGain: "0",
      totalGainPercent: "0",
      realisedPercent: null,
    });
  });
});
