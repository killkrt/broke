import { describe, expect, it } from "vitest";
import { searchMovements } from "../src/movementSearch.ts";
import type { Asset, Movement } from "../src/queries.ts";

const m = (o: Partial<Movement>) =>
  ({
    id: 1,
    assetId: null,
    assetName: null,
    note: null,
    type: "buy",
    taxKind: null,
    ...o,
  }) as Movement;

const assets = [
  { id: 7, name: "iShares Core MSCI World", isins: ["IE00B4L5Y983"], ticker: "SWDA" },
  { id: 8, name: "Società Generale", isins: ["FR0000130809"], ticker: null },
] as Asset[];
const list = [
  m({ id: 1, assetId: 7, assetName: "iShares Core MSCI World" }),
  m({ id: 2, assetId: 8, assetName: "Società Generale", note: "Ordine 123" }),
  m({ id: 3, type: "tax", taxKind: "stamp_duty" }),
];
const label = (k: string) => (k === "stamp_duty" ? "Imposta di bollo" : k);
const ids = (q: string) => searchMovements(list, q, assets, label).map((x) => x.id);

describe("movement search", () => {
  it("keeps everything for an empty query", () => {
    expect(ids("  ")).toEqual([1, 2, 3]);
  });
  it("matches name, ticker, ISIN, note and tax kind", () => {
    expect(ids("world")).toEqual([1]);
    expect(ids("swda")).toEqual([1]);
    expect(ids("fr00001")).toEqual([2]);
    expect(ids("ordine")).toEqual([2]);
    expect(ids("bollo")).toEqual([3]);
  });
  it("ignores case and accents and needs every word", () => {
    expect(ids("SOCIETA")).toEqual([2]);
    expect(ids("società 123")).toEqual([2]);
    expect(ids("società 999")).toEqual([]);
  });
});
