import { guessMapping, readCsv } from "@broke/domain";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { movementsCsv } from "../src/export.ts";
import { setFormatLanguage } from "../src/format.ts";
import type { Asset, Movement } from "../src/queries.ts";

const t = ((key: string) => key.split(".").at(-1)) as unknown as TFunction;

const movement = (o: Partial<Movement>): Movement => ({
  id: 1,
  portfolioId: 1,
  portfolioName: "Lungo",
  assetId: 7,
  assetName: 'Titolo; con "virgolette"',
  assetType: "etf",
  type: "buy",
  date: "2026-03-02",
  currency: "EUR",
  fxRate: "1",
  quantity: "1000.5",
  price: "150.6633333333",
  fees: "1.5",
  accruedInterest: null,
  grossAmount: null,
  taxWithheld: null,
  splitNew: null,
  splitOld: null,
  taxKind: null,
  amount: null,
  cashEur: "-150740.165",
  broker: "Directa",
  note: "=1+1",
  generated: false,
  planIds: [],
  createdAt: "2026-03-02T10:00:00.000Z",
  updatedAt: "2026-03-02T10:00:00.000Z",
  ...o,
});

describe("CSV export", () => {
  it("writes Italian numbers, quotes what needs it and defuses formulas", () => {
    const assets = [{ id: 7, isins: ["IE00B4L5Y983"], ticker: "SWDA" }] as Asset[];
    const csv = movementsCsv(
      [movement({}), movement({ id: 2, date: "2026-01-05", cashEur: null })],
      assets,
      t,
    );
    const lines = csv.split("\r\n");
    expect(lines[0]?.startsWith("\uFEFFdate;type;portfolio;asset;isin")).toBe(true);
    expect(lines[1]?.startsWith("05/01/2026;buy;Lungo;")).toBe(true);
    expect(lines[2]).toBe(
      '02/03/2026;buy;Lungo;"Titolo; con ""virgolette""";IE00B4L5Y983;SWDA;1000,5;150,6633333333;EUR;1;1,5;;;;;;;;-150740,17;Directa;\'=1+1;',
    );
    expect(lines[3]).toBe("");
  });

  it("in English: commas between cells, decimal points, ISO dates", () => {
    setFormatLanguage("en");
    try {
      const assets = [{ id: 7, isins: ["IE00B4L5Y983"], ticker: "SWDA" }] as Asset[];
      const lines = movementsCsv([movement({ assetName: "One, two" })], assets, t).split("\r\n");
      expect(lines[0]?.startsWith("\uFEFFdate,type,portfolio,asset,isin")).toBe(true);
      expect(lines[1]).toBe(
        '2026-03-02,buy,Lungo,"One, two",IE00B4L5Y983,SWDA,1000.5,150.6633333333,EUR,1,1.5,,,,,,,,-150740.17,Directa,\'=1+1,',
      );
    } finally {
      setFormatLanguage("it");
    }
  });

  it("names the plans a movement is linked to, which the import then ignores", () => {
    const named = ((key: string, o?: { date?: string }) =>
      key === "export.planLabel"
        ? `PAC dal ${o?.date}`
        : key === "export.columns.plan"
          ? "Piano di accumulo"
          : (key.split(".").at(-1) ?? key)) as unknown as TFunction;
    const csv = movementsCsv(
      [movement({ planIds: [3, 9] }), movement({ id: 2, note: null })],
      [],
      named,
      new Map([[3, "2026-10-05"]]),
    );
    const lines = csv.split("\r\n");
    expect(lines[0]?.endsWith(";note;Piano di accumulo")).toBe(true);
    expect(lines[1]?.endsWith(";'=1+1;PAC dal 05/10/2026, chip")).toBe(true);
    expect(lines[2]?.endsWith(";Directa;;")).toBe(true);
    const table = readCsv(csv.slice(1));
    expect(table).not.toBeNull();
    const mapped = Object.values(guessMapping(table as NonNullable<typeof table>).columns);
    expect(mapped).not.toContain("Piano di accumulo");
    expect(mapped).toContain("date");
  });
});
