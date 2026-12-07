import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { round } from "../src/decimal.ts";
import {
  type AssetMovement,
  type AssetType,
  computePosition,
  PositionError,
  type TaxPayment,
  totals,
  valuePosition,
} from "../src/position.ts";

/**
 * Engine part 1 golden examples (domain.md C, D, G, H), computed independently from the spec by a
 * sub-agent that never saw this code. If code and fixture disagree, the spec decides.
 */
interface Example {
  id: string;
  assetType: AssetType;
  movements: AssetMovement[];
  taxes: TaxPayment[];
  error?: string;
  errorDate?: string;
  errorMovementId?: string;
  after?: Record<string, string>[];
  valuation?: Record<string, string>;
  summary?: Record<string, string>;
}

const path = new URL("./fixtures/movements.json", import.meta.url);
const examples: Example[] = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).examples : [];
const at10 = (v: string) => round(v, 10);

describe("engine part 1: golden examples", () => {
  it("has the fixture", () => expect(examples.length).toBeGreaterThan(0));

  for (const ex of examples) {
    it(ex.id, () => {
      if (ex.error) {
        let caught: unknown;
        try {
          computePosition(ex.assetType, ex.movements);
        } catch (e) {
          caught = e;
        }
        expect(caught).toBeInstanceOf(PositionError);
        const e = caught as PositionError;
        expect({ code: e.code, date: e.date, movementId: e.movementId }).toEqual({
          code: ex.error,
          date: ex.errorDate,
          movementId: ex.errorMovementId,
        });
        return;
      }
      const position = computePosition(ex.assetType, ex.movements);
      const keys = Object.keys(ex.after?.[0] ?? {}).filter((k) => k !== "movementId");
      expect(
        position.steps.map((s) => ({
          movementId: s.movementId,
          ...Object.fromEntries(keys.map((k) => [k, at10(s[k as keyof typeof s] as string)])),
        })),
      ).toEqual(ex.after);

      const v = ex.valuation;
      const valuation = v
        ? valuePosition(ex.assetType, position.state, v.price as string, v.fxRate as string)
        : { value: "0", gain: "0", gainPercent: "0" };
      if (v) {
        expect({
          price: v.price,
          fxRate: v.fxRate,
          value: at10(valuation.value),
          gain: at10(valuation.gain),
          gainPercent: at10(valuation.gainPercent),
        }).toEqual(v);
      }
      const sum = totals([{ state: position.state, valuation }], ex.taxes);
      const s = ex.summary ?? {};
      expect(
        Object.fromEntries(
          Object.keys(s).map((k) => [
            k,
            (sum[k as keyof typeof sum] ?? null) === null
              ? null
              : at10(sum[k as keyof typeof sum] as string),
          ]),
        ),
      ).toEqual(s);
    });
  }
});

describe("incomeBetween", () => {
  it("sums net income and accrued interest of the movements in the range", async () => {
    const { incomeBetween } = await import("../src/position.ts");
    const ms: AssetMovement[] = [
      {
        id: 1,
        type: "buy",
        date: "2025-11-10",
        quantity: "10000",
        price: "98.5",
        fees: "5",
        fxRate: "1",
        accruedInterest: "58.01",
      },
      {
        id: 2,
        type: "coupon",
        date: "2026-03-01",
        grossAmount: "150",
        taxWithheld: "18.75",
        fxRate: "1",
      },
      {
        id: 3,
        type: "dividend",
        date: "2026-05-01",
        grossAmount: "11",
        taxWithheld: "0",
        fxRate: "1.1",
      },
      { id: 4, type: "split", date: "2026-06-01", splitNew: "2", splitOld: "1" },
    ];
    expect(incomeBetween(ms, "2026-01-01", "2026-12-31")).toBe("141.25");
    expect(incomeBetween(ms, "2025-01-01", "2026-03-01")).toBe("73.24");
  });
});

describe("split precision", () => {
  it("truncates the quantity after a split to 8 decimals, so the leftover can be sold", () => {
    const ms: AssetMovement[] = [
      {
        id: 1,
        type: "buy",
        date: "2025-01-01",
        quantity: "10",
        price: "3",
        fees: "0",
        fxRate: "1",
      },
      { id: 2, type: "split", date: "2025-02-01", splitNew: "1", splitOld: "3" },
      {
        id: 3,
        type: "sell",
        date: "2025-02-02",
        quantity: "0.33333333",
        price: "9",
        fees: "0",
        fxRate: "1",
      },
      {
        id: 4,
        type: "sell",
        date: "2025-02-03",
        quantity: "3",
        price: "9",
        fees: "0",
        fxRate: "1",
      },
    ];
    const p = computePosition("etf", ms);
    expect(p.steps[1]?.quantity).toBe("3.33333333");
    expect(p.state).toMatchObject({ quantity: "0", totalCost: "0" });
  });
});
