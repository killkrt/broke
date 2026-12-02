import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { isKept, isOrphan, shownAt } from "../src/offline/keep.ts";
import { type Movement, matches } from "../src/queries.ts";

const answer = (key: unknown[], data: unknown = null) => ({
  id: JSON.stringify(key),
  key,
  data,
  updatedAt: 0,
});

describe("what the installed app keeps", () => {
  it("figures and lists, not sessions, forms, searches or administration", () => {
    for (const key of [["movements"], ["overview", "total"], ["performance", 1, { kind: "1y" }]]) {
      expect(isKept(key)).toBe(true);
    }
    for (const key of [["me"], ["movement", 3], ["accounts"], ["backups"], ["asset-search", "x"]]) {
      expect(isKept(key)).toBe(false);
    }
    expect(isKept(["performance", 1, { kind: "custom", from: "a", to: "b" }])).toBe(false);
  });

  it("drops the answers of a portfolio that was deleted", () => {
    const all = [answer(["portfolios"], [{ id: 1 }]), answer(["overview", 1])];
    expect(isOrphan(answer(["overview", 1]), all)).toBe(false);
    expect(isOrphan(answer(["overview", 2]), all)).toBe(true);
    expect(isOrphan(answer(["overview", "total"]), all)).toBe(false);
    expect(isOrphan(answer(["manual-prices", 2]), all)).toBe(false);
    expect(isOrphan(answer(["overview", 2]), [])).toBe(false);
  });

  it("no figures on screen, no time to show", () => {
    const client = new QueryClient();
    client.setQueryData(["overview", "total"], {}, { updatedAt: 5 });
    expect(shownAt(client)).toBe(null);
  });
});

it("filters movements as the server does", () => {
  const m = {
    portfolioId: 1,
    assetId: 2,
    type: "buy",
    broker: "Directa",
    date: "2025-03-04",
  } as Movement;
  expect(matches(m, {})).toBe(true);
  expect(
    matches(m, { portfolioId: 1, assetId: 2, type: "buy", broker: "Directa", year: 2025 }),
  ).toBe(true);
  for (const other of [
    { portfolioId: 2 },
    { assetId: 1 },
    { type: "sell" as const },
    { broker: "Fineco" },
    { year: 2024 },
  ]) {
    expect(matches(m, other)).toBe(false);
  }
  expect(matches({ ...m, assetId: null }, { assetId: 2 })).toBe(false);
});
