import { describe, expect, it } from "vitest";
import { isinCheckDigit, isinNeighbours, isValidIsin } from "../src/isin.ts";

describe("ISIN check digit", () => {
  it("matches real ISINs, letters included", () => {
    for (const isin of [
      "IT0005672016", // BTP Valore Oct 2032, placement
      "IT0005672024", // and its trading ISIN
      "IT0005594491",
      "IT0005594483",
      "IE00B4L5Y983", // iShares Core MSCI World
      "US0378331005", // Apple
      "NL0011585146", // Ferrari
      "XS2571924070",
      "DE000A1EWWW0", // adidas
    ]) {
      expect(isinCheckDigit(isin.slice(0, 11)), isin).toBe(Number(isin[11]));
      expect(isValidIsin(isin)).toBe(true);
    }
  });

  it("refuses a wrong check digit and malformed text", () => {
    expect(isValidIsin("IT0005672017")).toBe(false);
    expect(isValidIsin("IT000567201")).toBe(false);
    expect(() => isinCheckDigit("it000567201")).toThrow();
  });
});

describe("ISIN neighbours", () => {
  it("are the national numbers one less and one more", () => {
    expect(isinNeighbours("IT0005672016")).toEqual(["IT0005672008", "IT0005672024"]);
    expect(isinNeighbours("IT0005594491")).toEqual(["IT0005594483", "IT0005594509"]);
  });

  it("are none for a national number with letters or an invalid ISIN", () => {
    expect(isinNeighbours("IE00B4L5Y983")).toEqual([]);
    expect(isinNeighbours("IT0005672017")).toEqual([]);
  });
});
