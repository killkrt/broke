import { describe, expect, it } from "vitest";
import {
  formatAxisEuro,
  formatBondPrice,
  formatDate,
  formatEuro,
  formatSignedEuro,
  formatSignedPercent,
  parseMoney,
  parseUserDecimal,
  setFormatLanguage,
  splitEuro,
  toInputText,
} from "../src/format.ts";

const n = (s: string) => s.replace(/\s/g, " ");

describe("formatEuro", () => {
  it("uses Italian grouping and decimal separator", () => {
    expect(n(formatEuro("1234.56"))).toBe("1.234,56 €");
  });

  it("does not lose digits on large values", () => {
    expect(n(formatEuro("12345678901234.56"))).toBe("12.345.678.901.234,56 €");
  });

  it("never shows a negative zero", () => {
    expect(n(formatEuro("-0.004"))).toBe("0,00 €");
  });

  it("rounds half away from zero", () => {
    expect(n(formatEuro("8.125"))).toBe("8,13 €");
    expect(n(formatEuro("-8.125"))).toBe("-8,13 €");
  });
});

describe("signed amounts", () => {
  it("always show a sign, with a real minus", () => {
    expect(n(formatSignedEuro("189"))).toBe("+189,00 €");
    expect(n(formatSignedEuro("-80.625"))).toBe("−80,63 €");
    expect(n(formatSignedEuro("0.001"))).toBe("0,00 €");
    expect(formatSignedPercent("0.2019230769")).toBe("+20,19%");
    expect(formatSignedPercent("-0.0053066765")).toBe("−0,53%");
  });

  it("splits the headline value", () => {
    const { int, rest } = splitEuro("1125");
    expect(n(int + rest)).toBe("1.125,00 €");
    expect(n(rest)).toBe(",00 €");
  });

  it("formats bond prices as a percentage of nominal", () => {
    expect(formatBondPrice("98.5")).toBe("98,50%");
  });
});

describe("parseUserDecimal", () => {
  it("reads Italian input and decimal points", () => {
    expect(parseUserDecimal("1.234,56")).toBe("1234.56");
    expect(parseUserDecimal("126,9")).toBe("126.9");
    expect(parseUserDecimal("126.9")).toBe("126.9");
    expect(parseUserDecimal("0.125")).toBe("0.125");
    expect(parseUserDecimal(" 5 ")).toBe("5");
  });

  it("a lone dot is a decimal point in prices (MOT quotes have 3 decimals)", () => {
    expect(parseUserDecimal("100.413")).toBe("100.413");
    expect(parseUserDecimal("52.180")).toBe("52.18");
  });

  it("euro amounts: a dot before three digits groups thousands, at most two decimals", () => {
    expect(["5.000", "1.500", "1.500,00", "3820,50", "-12,5", "12.000,00"].map(parseMoney)).toEqual(
      ["5000", "1500", "1500", "3820.5", "-12.5", "12000"],
    );
    expect(["1,234", "abc", ""].map(parseMoney)).toEqual([null, null, null]);
  });

  it("in quantities a dot before three digits groups thousands", () => {
    expect(parseUserDecimal("10.000", { groupThousands: true })).toBe("10000");
    expect(parseUserDecimal("0.125", { groupThousands: true })).toBe("0.125");
    expect(parseUserDecimal("10.000.000")).toBe("10000000");
  });

  it("rejects what it cannot read without guessing", () => {
    expect(parseUserDecimal("1,234.56")).toBeNull();
    expect(parseUserDecimal("1,2,3")).toBeNull();
    expect(parseUserDecimal("abc")).toBeNull();
    expect(parseUserDecimal("")).toBeNull();
  });
});

describe("in English (D34)", () => {
  const english = <T>(run: () => T): T => {
    setFormatLanguage("en");
    try {
      return run();
    } finally {
      setFormatLanguage("it");
    }
  };

  it("formats amounts, percentages, dates and axes the British way", () => {
    english(() => {
      expect(formatEuro("1234.56")).toBe("€1,234.56");
      expect(formatSignedEuro("-12")).toBe("−€12.00");
      expect(formatSignedPercent("0.2019")).toBe("+20.19%");
      expect(splitEuro("1234.56")).toEqual({ int: "€1,234", rest: ".56" });
      expect(formatDate("2025-01-10")).toBe("10 January 2025");
      expect(formatAxisEuro(12500, 500)).toBe("12.5k");
    });
    expect(n(formatEuro("1234.56"))).toBe("1.234,56 €");
  });

  it("reads typed numbers as the mirror image of Italian", () => {
    english(() => {
      expect(
        ["1,234.56", "126.9", "126,9", "0.125", "100.413"].map((v) => parseUserDecimal(v)),
      ).toEqual(["1234.56", "126.9", "126.9", "0.125", "100.413"]);
      expect(["5,000", "1,500.00", "3820.50", "-12.5"].map(parseMoney)).toEqual([
        "5000",
        "1500",
        "3820.5",
        "-12.5",
      ]);
      expect(parseUserDecimal("10,000", { groupThousands: true })).toBe("10000");
      expect(parseUserDecimal("1,234,567")).toBe("1234567");
      expect(parseUserDecimal("1.234,56")).toBeNull();
      expect(parseUserDecimal("1.2.3")).toBeNull();
      expect(parseMoney("1.234")).toBeNull();
      // A comma before three digits groups thousands in every field, prices included.
      expect(
        ["1,500", "-1,500", "5,000", "0,125", "1,2345"].map((v) => parseUserDecimal(v)),
      ).toEqual(["1500", "-1500", "5000", "0.125", "1.2345"]);
      expect(toInputText("126.9")).toBe("126.9");
    });
    expect(toInputText("126.9")).toBe("126,9");
  });
});
