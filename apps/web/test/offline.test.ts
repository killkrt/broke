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

  it("cash: the accounts, each account's movements and its series, not a custom range", () => {
    for (const key of [
      ["cash"],
      ["cash", "movements", 3],
      ["cash", "series", "total", { kind: "max" }],
      ["cash", "series", 3, { kind: "1y" }],
    ]) {
      expect(isKept(key)).toBe(true);
    }
    expect(isKept(["cash", "series", 3, { kind: "custom", from: "a", to: "b" }])).toBe(false);
    // Account ids are not portfolio ids: kept even when no portfolio has that number.
    const all = [answer(["portfolios"], [{ id: 1 }])];
    expect(isOrphan(answer(["cash", "movements", 7]), all)).toBe(false);
  });

  it("plans: a portfolio's list and each plan, gone with their portfolio or when deleted", () => {
    for (const key of [
      ["plans", 1],
      ["plan", 4],
      ["plan", 4, "months"],
      ["plan", 4, "series"],
    ]) {
      expect(isKept(key)).toBe(true);
    }
    const all = [
      answer(["portfolios"], [{ id: 1 }]),
      answer(["plans", 1], [{ id: 4 }]),
      answer(["plan", 4], { portfolioId: 1 }),
      answer(["plan", 9], { portfolioId: 2 }),
      answer(["plan", 5], { portfolioId: 1 }),
    ];
    // A plan's id is not a portfolio's: plan 4 stays though no portfolio 4 exists.
    expect(isOrphan(answer(["plan", 4], { portfolioId: 1 }), all)).toBe(false);
    expect(isOrphan(answer(["plan", 4, "months"]), all)).toBe(false);
    expect(isOrphan(answer(["plan", 9], { portfolioId: 2 }), all)).toBe(true);
    expect(isOrphan(answer(["plan", 9, "series"]), all)).toBe(true);
    // Deleted: no longer in its portfolio's list.
    expect(isOrphan(answer(["plan", 5], { portfolioId: 1 }), all)).toBe(true);
    expect(isOrphan(answer(["plans", 2]), all)).toBe(true);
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
  expect(matches(m, { portfolioIds: [], types: [], brokers: [], years: [] })).toBe(true);
  expect(
    matches(m, {
      portfolioIds: [1],
      assetId: 2,
      types: ["buy"],
      brokers: ["Directa"],
      years: ["2025"],
    }),
  ).toBe(true);
  // Several values of one filter: any of them.
  expect(matches(m, { types: ["sell", "buy"], years: ["2024", "2025"] })).toBe(true);
  expect(matches({ ...m, broker: null }, { brokers: ["Directa"] })).toBe(false);
  for (const other of [
    { portfolioIds: [2, 3] },
    { assetId: 1 },
    { types: ["sell" as const, "dividend" as const] },
    { brokers: ["Fineco"] },
    { years: ["2024"] },
  ]) {
    expect(matches(m, other)).toBe(false);
  }
  expect(matches({ ...m, assetId: null }, { assetId: 2 })).toBe(false);
});
