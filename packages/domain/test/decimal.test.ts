import { describe, expect, it } from "vitest";
import {
  dec,
  isCanonicalDecimal,
  isDecimalString,
  round,
  sum,
  toDecimalString,
} from "../src/index.ts";

describe("decimal", () => {
  it("adds without binary float error", () => {
    expect(sum(["0.1", "0.2"])).toBe("0.3");
  });

  it("canonicalises trailing zeros and negative zero", () => {
    expect(toDecimalString(dec("12.3400"))).toBe("12.34");
    expect(toDecimalString(dec("-0.000"))).toBe("0");
    expect(toDecimalString(dec("100"))).toBe("100");
  });

  it("never uses exponent notation", () => {
    expect(toDecimalString(dec("0.00000000012"))).toBe("0.00000000012");
    expect(toDecimalString(dec("123456789012345678901234567890"))).toBe(
      "123456789012345678901234567890",
    );
  });

  it("rejects malformed input", () => {
    expect(isDecimalString("1,5")).toBe(false);
    expect(isDecimalString("1e3")).toBe(false);
    expect(() => dec("abc")).toThrow(RangeError);
  });

  it("rounds half away from zero (domain.md)", () => {
    expect(round("8.125", 2)).toBe("8.13");
    expect(round("-8.125", 2)).toBe("-8.13");
    expect(round("8.124999", 2)).toBe("8.12");
  });

  it("divides at 50 significant digits", () => {
    expect(toDecimalString(dec("1500").div(dec("1.10")))).toBe(
      "1363.6363636363636363636363636363636363636363636364",
    );
  });

  it("recognises the canonical form", () => {
    for (const v of ["0", "12.34", "-0.5", "100"]) expect(isCanonicalDecimal(v), v).toBe(true);
    for (const v of ["12.3400", "007", "-0", "1.", ".5", "1e3"])
      expect(isCanonicalDecimal(v), v).toBe(false);
  });
});

describe("parseDecimal", () => {
  it("turns provider literals into canonical decimals without floats", async () => {
    const { parseDecimal } = await import("../src/decimal.ts");
    expect(parseDecimal("127.1099")).toBe("127.1099");
    expect(parseDecimal("1.10")).toBe("1.1");
    // Written out in full these would fill the memory.
    expect(() => parseDecimal("1e200000000")).toThrow(RangeError);
    expect(() => parseDecimal("9".repeat(101))).toThrow(RangeError);
    expect(parseDecimal("1e3")).toBe("1000");
    expect(parseDecimal("1.5E-7")).toBe("0.00000015");
    expect(parseDecimal("0.1")).toBe("0.1");
    expect(parseDecimal("-0")).toBe("0");
    expect(() => parseDecimal("abc")).toThrow(RangeError);
    expect(() => parseDecimal("")).toThrow(RangeError);
  });
});
