import { describe, expect, it } from "vitest";
import {
  byPlan,
  canLink,
  dropsLinks,
  filterFromSearch,
  isLinked,
  linkOutcome,
} from "../src/planLink.ts";
import { isFiltered, type Movement, matches } from "../src/queries.ts";

const m = (o: Partial<Movement>) =>
  ({
    id: 1,
    portfolioId: 1,
    assetId: 7,
    type: "buy",
    date: "2026-12-02",
    broker: null,
    planIds: [],
    ...o,
  }) as Movement;

/** Portfolio 1 has plan 10 active (plan 5 closed); portfolio 2 has none. */
const plans = new Map([[1, 10]]);

describe("the switch in the movement form", () => {
  const planAssets = new Set([7, 8]);
  it("shows for a buy or a sell of a security of the active plan", () => {
    expect(canLink("buy", 7, planAssets)).toBe(true);
    expect(canLink("sell", 8, planAssets)).toBe(true);
  });
  it("hides for another type, another security, no security or no plan", () => {
    for (const type of ["dividend", "split", "tax", "redemption", "coupon"] as const) {
      expect(canLink(type, 7, planAssets)).toBe(false);
    }
    expect(canLink("buy", 9, planAssets)).toBe(false);
    expect(canLink("buy", null, planAssets)).toBe(false);
    expect(canLink("buy", 7, null)).toBe(false);
  });
  it("says when an edit drops the links", () => {
    const linked = m({ planIds: [10] });
    const same = { type: "buy" as const, portfolioId: 1, assetId: 7 };
    expect(dropsLinks(linked, same)).toBe(false);
    expect(dropsLinks(linked, { ...same, type: "sell" })).toBe(false);
    expect(dropsLinks(linked, { ...same, portfolioId: 2 })).toBe(true);
    expect(dropsLinks(linked, { ...same, assetId: 8 })).toBe(true);
    expect(dropsLinks(linked, { ...same, type: "dividend" })).toBe(true);
    expect(dropsLinks(m({}), { ...same, portfolioId: 2 })).toBe(false);
    expect(dropsLinks(null, same)).toBe(false);
  });
});

describe("the filter on links", () => {
  const list = [
    m({ id: 1, planIds: [10] }),
    m({ id: 2, planIds: [5] }), // linked to a closed plan only
    m({ id: 3 }),
    m({ id: 4, portfolioId: 2 }),
    m({ id: 5, assetId: 8, date: "2026-11-30", planIds: [10] }),
  ];
  const ids = (f: Parameters<typeof matches>[1]) =>
    list.filter((x) => matches(x, f, plans)).map((x) => x.id);

  it("counts only the active plan of the movement's portfolio", () => {
    expect(isLinked(list[0] as Movement, plans)).toBe(true);
    expect(isLinked(list[1] as Movement, plans)).toBe(false);
    expect(ids({ links: ["linked"] })).toEqual([1, 5]);
    expect(ids({ links: ["not_linked"] })).toEqual([2, 3, 4]);
    expect(ids({ links: ["linked", "not_linked"] })).toEqual([1, 2, 3, 4, 5]);
  });
  it("filters by month and securities, with the other filters", () => {
    expect(ids({ months: ["2026-12"] })).toEqual([1, 2, 3, 4]);
    expect(ids({ assetIds: [8] })).toEqual([5]);
    expect(ids({ portfolioIds: [1], links: ["not_linked"], months: ["2026-12"] })).toEqual([2, 3]);
    expect(isFiltered({ months: ["2026-12"] })).toBe(true);
    expect(isFiltered({ links: [] })).toBe(false);
  });
  it("reads the address of the note on purchases not linked", () => {
    const f = filterFromSearch(
      new URLSearchParams("portafoglio=1&piano=non-collegati&mese=2026-12&titoli=7,8"),
    );
    expect(f).toEqual({
      portfolioIds: [1],
      links: ["not_linked"],
      months: ["2026-12"],
      assetIds: [7, 8],
      types: ["buy"],
    });
    expect(list.filter((x) => matches(x, f ?? {}, plans)).map((x) => x.id)).toEqual([2, 3]);
    expect(filterFromSearch(new URLSearchParams("mese=2026-13&titoli=x"))).toBeNull();
    expect(filterFromSearch(new URLSearchParams(""))).toBeNull();
  });
});

describe("bulk link and unlink", () => {
  it("sends each movement to the active plan of its portfolio", () => {
    const { groups, noPlan } = byPlan(
      [m({ id: 1 }), m({ id: 2, portfolioId: 2 }), m({ id: 3 })],
      plans,
    );
    expect([...groups]).toEqual([[10, [1, 3]]]);
    expect(noPlan).toEqual([2]);
  });
  it("says how many were linked and why the others were not", () => {
    const o = linkOutcome(
      true,
      [
        {
          changed: 2,
          unchanged: 1,
          refused: [
            { movementId: 4, code: "not_in_plan" },
            { movementId: 5, code: "not_a_trade" },
            { movementId: 6, code: "not_in_plan" },
          ],
        },
      ],
      [7],
    );
    expect(o).toEqual({
      linked: true,
      changed: 2,
      unchanged: 1,
      refused: [
        ["not_a_trade", 1],
        ["not_in_plan", 2],
        ["no_plan", 1],
      ],
    });
  });
  it("unlinking a movement without a plan changes nothing and refuses nothing", () => {
    const o = linkOutcome(false, [{ changed: 1, unchanged: 0, refused: [] }], [7, 8]);
    expect(o).toEqual({ linked: false, changed: 1, unchanged: 2, refused: [] });
  });
});
