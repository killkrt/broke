import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { Schemas } from "../src/api/client.ts";
import { PlanSum } from "../src/components/plan/PlanSum.tsx";
import {
  classesSum,
  type Draft,
  type DraftClass,
  type DraftSecurity,
  draftErrors,
  draftFromPlan,
  isClassRetired,
  isRetired,
  moveSecurity,
  parsePercent,
  placeServerError,
  removalLists,
  removeClass,
  removeSecurity,
  sharesSum,
  sumState,
  sumsOk,
  takesSomethingOut,
  targetWeights,
  toBody,
} from "../src/components/plan/planDraft.ts";
import { RemovalSummary } from "../src/components/plan/RemovalSummary.tsx";
import { setFormatLanguage } from "../src/format.ts";
import i18n from "../src/i18n/index.ts";

type Plan = Schemas["Plan"];

const security = (
  key: string,
  share: string,
  extra: Partial<DraftSecurity> = {},
): DraftSecurity => ({
  key,
  id: null,
  assetId: Number(key.replace(/\D/g, "")) || 1,
  name: key.toUpperCase(),
  ticker: null,
  isin: null,
  type: "etf",
  share,
  fractional: false,
  linked: 0,
  parked: false,
  ...extra,
});

const klass = (key: string, weight: string, securities: DraftSecurity[]): DraftClass => ({
  key,
  id: null,
  name: key,
  weight,
  securities,
});

/** Example S (domain.md) as typed in Italian. */
const exampleS = (): Draft => ({
  target: "40.000",
  targetDate: "2027-12-31",
  budget: "1000",
  classes: [
    klass("Azioni", "70", [security("equity1", "100")]),
    klass("Commodities", "10", [security("gold2", "100")]),
    klass("Bond", "20", [security("agg3", "75"), security("infl4", "25")]),
  ],
});

/** A saved plan: Gold (linked) and Silver (not linked) in Commodities, Equity in Azioni. */
const savedPlan = (): Plan =>
  ({
    id: 7,
    portfolioId: 3,
    portfolioName: "Fineco",
    state: "active",
    target: "40000",
    targetDate: "2027-12-31",
    budget: null,
    createdOn: "2026-12-03",
    closedOn: null,
    classes: [
      { id: 1, name: "Azioni", weight: "70", retired: false },
      { id: 2, name: "Commodities", weight: "30", retired: false },
    ],
    securities: [
      sec(11, 1, 101, "Equity", "100", 3),
      sec(12, 2, 102, "Gold", "60", 2),
      sec(13, 2, 103, "Silver", "40", 0),
    ],
  }) as unknown as Plan;

function sec(
  id: number,
  classId: number,
  assetId: number,
  name: string,
  share: string,
  linked: number,
) {
  return {
    id,
    classId,
    assetId,
    name,
    ticker: null,
    isin: null,
    assetType: "etf",
    currency: "EUR",
    share,
    fractional: false,
    retired: false,
    linked,
  };
}

afterEach(() => {
  setFormatLanguage("it");
  void i18n.changeLanguage("it");
});

describe("plan form: percentages and sums", () => {
  it("reads percentages in the language's format, > 0, ≤ 100, 2 decimals", () => {
    expect(parsePercent("20,3")).toEqual({ value: "20.3" });
    expect(parsePercent("70%")).toEqual({ value: "70" });
    expect(parsePercent("")).toBeNull();
    expect(parsePercent("0")).toEqual({ error: "range" });
    expect(parsePercent("100,01")).toEqual({ error: "range" });
    expect(parsePercent("33,333")).toEqual({ error: "decimals" });
    expect(parsePercent("abc")).toEqual({ error: "invalid" });
    setFormatLanguage("en");
    expect(parsePercent("20.3")).toEqual({ value: "20.3" });
  });

  it("sums exactly, without floats: 70,3 + 29,7 is 100", () => {
    expect(sumState(["70,3", "29,7"])).toEqual({ kind: "ok", sum: "100", gap: "0" });
    expect(sumState(["33,33", "33,33", "33,33"])).toEqual({
      kind: "missing",
      sum: "99.99",
      gap: "0.01",
    });
    expect(sumState(["60", "45"])).toEqual({ kind: "over", sum: "105", gap: "5" });
    // A field not readable yet counts 0.
    expect(sumState(["60", "x"]).kind).toBe("missing");
  });

  it("Example S: every sum 100%, target weights 70 / 10 / 15 / 5", () => {
    const d = exampleS();
    expect(classesSum(d).kind).toBe("ok");
    expect(d.classes.map((c) => sharesSum(c)?.kind)).toEqual(["ok", "ok", "ok"]);
    expect(sumsOk(d)).toBe(true);
    expect(targetWeights(d).map((r) => r.weight)).toEqual(["0.7", "0.1", "0.15", "0.05"]);
  });

  it("save waits until every sum is 100%", () => {
    const d = exampleS();
    const bond = d.classes[2] as DraftClass;
    const off: Draft = {
      ...d,
      classes: [d.classes[0] as DraftClass, d.classes[1] as DraftClass, { ...bond, weight: "15" }],
    };
    expect(classesSum(off)).toMatchObject({ kind: "missing", gap: "5" });
    expect(sumsOk(off)).toBe(false);
    const empty: Draft = { ...d, classes: [...d.classes, klass("Altro", "", [])] };
    expect(sumsOk(empty)).toBe(false);
  });

  it("the new plan's classes are empty: nothing adds up yet", () => {
    const d: Draft = {
      target: "",
      targetDate: "",
      budget: "",
      classes: [klass("Azioni", "", []), klass("Commodities", "", []), klass("Bond", "", [])],
    };
    expect(classesSum(d)).toMatchObject({ kind: "missing", gap: "100" });
    expect(sumsOk(d)).toBe(false);
    const e = draftErrors(d, "2026-12-03", null);
    expect(e.target).toBe("targetRequired");
    expect(e.classes.get("Azioni")?.empty).toBe("classEmpty");
  });

  it("the target date: not in the past, unless left as saved", () => {
    const d = { ...exampleS(), targetDate: "2026-11-30" };
    expect(draftErrors(d, "2026-12-03", null).targetDate).toBe("datePast");
    expect(draftErrors(d, "2026-12-03", "2026-11-30").targetDate).toBeNull();
  });
});

describe("plan form: sums as shown", () => {
  const html = (texts: string[]) =>
    renderToStaticMarkup(createElement(PlanSum, { state: sumState(texts), label: "Totale" }));

  it("100,00% with a check, Mancano / Oltre di in the loss colour", () => {
    const ok = html(["70", "10", "20"]);
    expect(ok).toContain("100,00%");
    expect(ok).toContain("plan-sum-ok");
    expect(ok).toContain("<svg");
    const missing = html(["70", "25"]);
    expect(missing).toContain("Mancano 5,00%");
    expect(missing).toContain("plan-sum-missing");
    expect(html(["70", "35"])).toContain("Oltre di 5,00%");
  });

  it("in English", async () => {
    setFormatLanguage("en");
    await i18n.changeLanguage("en");
    expect(html(["70", "29.5"])).toContain("0.50% missing");
  });
});

describe("plan form: removing", () => {
  it("a security with links is retired in place; one without is dropped", () => {
    const d = draftFromPlan(savedPlan());
    const commodities = d.classes[1] as DraftClass;
    const [gold, silver] = commodities.securities as [DraftSecurity, DraftSecurity];
    const afterGold = removeSecurity(d, commodities.key, gold.key);
    const g = afterGold.classes[1]?.securities[0] as DraftSecurity;
    expect(g.key).toBe(gold.key);
    expect(isRetired(g)).toBe(true);
    expect(sharesSum(afterGold.classes[1] as DraftClass)).toMatchObject({
      kind: "missing",
      gap: "60",
    });
    const afterSilver = removeSecurity(d, commodities.key, silver.key);
    expect(afterSilver.classes[1]?.securities.map((x) => x.name)).toEqual(["Gold"]);
  });

  it("typing a share brings a retired security back", () => {
    const d = draftFromPlan(savedPlan());
    const c = d.classes[1] as DraftClass;
    const gold = c.securities[0] as DraftSecurity;
    const retired = removeSecurity(d, c.key, gold.key);
    const back = retired.classes[1]?.securities[0] as DraftSecurity;
    expect(isRetired({ ...back, share: "60" })).toBe(false);
  });

  it("a class keeps its linked securities retired, and is retired with them", () => {
    const d = draftFromPlan(savedPlan());
    const c = d.classes[1] as DraftClass;
    const after = removeClass(d, c.key);
    const kept = after.classes[1] as DraftClass;
    expect(kept.securities.map((x) => x.name)).toEqual(["Gold"]);
    expect(isClassRetired(kept)).toBe(true);
    expect(classesSum(after)).toMatchObject({ kind: "missing", gap: "30" });
    // Without linked securities the class goes.
    const azioni = d.classes[0] as DraftClass;
    const unlinked = {
      ...d,
      classes: [{ ...azioni, securities: azioni.securities.map((x) => ({ ...x, linked: 0 })) }],
    };
    expect(removeClass(unlinked, azioni.key).classes).toEqual([]);
  });

  it("the body: retired with null, kept ids, the form's order", () => {
    const d = draftFromPlan(savedPlan());
    const c = d.classes[1] as DraftClass;
    const after = removeClass(d, c.key);
    const body = toBody({
      ...after,
      classes: [
        { ...(after.classes[0] as DraftClass), weight: "100" },
        after.classes[1] as DraftClass,
      ],
    });
    expect(body.classes).toEqual([
      {
        id: 1,
        name: "Azioni",
        weight: "100",
        securities: [{ id: 11, assetId: 101, share: "100", fractional: false }],
      },
      {
        id: 2,
        name: "Commodities",
        weight: null,
        securities: [{ id: 12, assetId: 102, share: null, fractional: false }],
      },
    ]);
  });

  it("asks the server first only when something saved goes", () => {
    const plan = savedPlan();
    const d = draftFromPlan(plan);
    expect(takesSomethingOut(plan, d)).toBe(false);
    const c = d.classes[1] as DraftClass;
    expect(takesSomethingOut(plan, removeSecurity(d, c.key, c.securities[0]?.key ?? ""))).toBe(
      true,
    );
    expect(takesSomethingOut(plan, removeSecurity(d, c.key, c.securities[1]?.key ?? ""))).toBe(
      true,
    );
    // Moving a security keeps it: nothing goes.
    const moved = moveSecurity(d, c.key, c.securities[1]?.key ?? "", d.classes[0]?.key ?? "");
    expect(takesSomethingOut(plan, moved)).toBe(false);
  });

  it("the confirmation lists the retired and the removed by name", () => {
    const plan = savedPlan();
    const lists = removalLists(plan, {
      retired: {
        securities: [{ id: 12, assetId: 102 }],
        classes: [{ id: 2, name: "Commodities" }],
      },
      removed: { securities: [{ id: 13, assetId: 103 }], classes: [] },
    });
    expect(lists).toEqual({
      retired: ["Gold"],
      removed: ["Silver"],
      retiredClasses: ["Commodities"],
      removedClasses: [],
    });
    const html = renderToStaticMarkup(createElement(RemovalSummary, lists));
    expect(html).toContain("Ritirato");
    expect(html).toContain("<li>Gold</li>");
    expect(html).toContain("Rimosso");
    expect(html).toContain("<li>Silver</li>");
    expect(html).toContain("Classe ritirata");
    expect(html).not.toContain("Classe rimossa");
    expect(html).toContain("con i loro acquisti e lo storico");
  });
});

describe("plan form: server refusals at the field", () => {
  it("indices of the body point at the form's class and security", () => {
    const d = exampleS();
    expect(placeServerError(d, "plan_shares_sum", { class: 2, sum: "99" })).toMatchObject({
      field: "class",
      classKey: "Bond",
      securityKey: null,
    });
    expect(placeServerError(d, "plan_bond_not_allowed", { class: 2, security: 1 })).toMatchObject({
      field: "security",
      securityKey: "infl4",
    });
    expect(placeServerError(d, "plan_weights_sum", { sum: "95" }).field).toBe("classes");
    expect(placeServerError(d, "plan_target_date_past", {}).field).toBe("targetDate");
    expect(placeServerError(d, "plan_already_active", {}).field).toBeNull();
  });
});
