import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** Savings plan API (M15-T4): domain.md "Savings plan (PAC)", Example S through the API. */

type Agent = Awaited<ReturnType<typeof userAgent>>;

const at = (date: string) => new Date(`${date}T12:00:00Z`);

describe("savings plans", () => {
  let ctx: TestContext;
  let anna: Agent;
  let bruno: Agent;
  let clock: Date;
  let lungo: number;
  let breve: number;
  const asset: Record<string, number> = {};

  const post = (as: Agent, url: string, payload: unknown) =>
    as({ method: "POST", url: `/api${url}`, payload: payload as Record<string, unknown> });
  const put = (as: Agent, url: string, payload: unknown) =>
    as({ method: "PUT", url: `/api${url}`, payload: payload as Record<string, unknown> });
  const get = (as: Agent, url: string) => as({ method: "GET", url: `/api${url}` });

  async function newAsset(name: string, type: string, close?: [string, string]) {
    const { id } = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: null,
        type: type as "etf",
        name,
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "manual",
        created_at: "now",
        ...(type === "bond"
          ? { maturity_date: "2030-01-01", coupon_rate: "1", coupon_frequency: 1 }
          : {}),
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    if (close) {
      await ctx.db
        .insertInto("daily_prices")
        .values({ asset_id: id, date: close[0], close: close[1] })
        .execute();
    }
    asset[name] = id;
    return id;
  }

  async function trade(
    type: "buy" | "sell",
    name: string,
    date: string,
    quantity: string,
    price: string,
    portfolioId = lungo,
  ) {
    const res = await post(anna, "/movements", {
      portfolioId,
      type,
      assetId: asset[name],
      date,
      quantity,
      price,
      fees: "0",
      currency: "EUR",
      fxRate: "1",
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().id as number;
  }

  /** Example S's plan, as the form sends it. */
  const exampleS = () => ({
    target: "40000",
    targetDate: "2027-12-31",
    budget: "1400",
    classes: [
      {
        name: "Azioni",
        weight: "70",
        securities: [{ assetId: asset.Equity, share: "100", fractional: false }],
      },
      {
        name: "Commodities",
        weight: "10",
        securities: [{ assetId: asset.Gold, share: "100", fractional: false }],
      },
      {
        name: "Bond",
        weight: "20",
        securities: [
          { assetId: asset.Agg, share: "75", fractional: false },
          { assetId: asset.Infl, share: "25", fractional: false },
        ],
      },
    ],
  });

  /** Example S's buys, all in Lungo. */
  async function exampleBuys() {
    return [
      await trade("buy", "Gold", "2025-07-14", "10", "52.30"),
      await trade("buy", "Gold", "2025-10-01", "12", "55.10"),
      await trade("buy", "Gold", "2026-08-03", "18", "58.75"),
      await trade("buy", "Gold", "2026-11-16", "20", "60.20"),
      await trade("buy", "Equity", "2026-08-03", "400", "22.84"),
      await trade("buy", "Equity", "2026-10-01", "60", "23.61"),
      await trade("buy", "Equity", "2026-11-02", "55", "24.05"),
      await trade("buy", "Infl", "2026-08-03", "15", "96.25"),
      await trade("buy", "Agg", "2026-08-04", "900", "5.064"),
    ];
  }

  async function createPlan(body: unknown = exampleS(), portfolioId = lungo) {
    const res = await post(anna, `/portfolios/${portfolioId}/plans`, body);
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as PlanJson;
  }

  const link = (planId: number, movementIds: number[], linked = true, as = anna) =>
    post(as, `/plans/${planId}/links`, { movementIds, linked });

  interface PlanJson {
    id: number;
    state: string;
    classes: { id: number; name: string; weight: string; retired: boolean }[];
    securities: {
      id: number;
      classId: number;
      assetId: number;
      share: string;
      retired: boolean;
      linked: number;
    }[];
    figures: {
      date: string;
      deposited: string;
      value: string;
      monthsLeft: number;
      left: string;
      capital: string;
      reached: boolean;
      late: boolean;
      securities: Record<string, string | boolean | number | null>[];
      classes: { name: string; weight: string; difference: string }[];
      thisMonth: {
        invested: string;
        proposed: string;
        margin: string | null;
        budgetAlone: string | null;
        notLinked: number;
      } | null;
    };
  }

  const readPlan = async (id: number, as = anna) => {
    const res = await get(as, `/plans/${id}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as PlanJson;
  };
  const of = (plan: PlanJson, name: string) =>
    plan.figures.securities.find((x) => x.assetId === asset[name]) as Record<string, unknown>;
  const round = (v: string, places: number) => Number(v).toFixed(places);

  beforeEach(async () => {
    clock = at("2026-12-03");
    ctx = await setup({ now: () => clock });
    anna = await userAgent(ctx, "anna", true);
    bruno = await userAgent(ctx, "bruno");
    const mk = async (as: Agent, name: string) =>
      (await post(as, "/portfolios", { name })).json().id as number;
    lungo = await mk(anna, "Lungo");
    breve = await mk(anna, "Breve");
    await newAsset("Equity", "etf", ["2026-12-03", "24.50"]);
    await newAsset("Gold", "etc_etn", ["2026-12-03", "61.80"]);
    await newAsset("Agg", "etf", ["2026-12-03", "5.12"]);
    await newAsset("Infl", "etf", ["2026-12-03", "98.40"]);
  });
  afterEach(() => ctx.close());

  it("computes Example S through the API, and follows a buy linked or not", async () => {
    const buys = await exampleBuys();
    const plan = await createPlan();
    expect(plan.state).toBe("active");
    expect(plan.classes.map((c) => [c.name, c.weight])).toEqual([
      ["Azioni", "70"],
      ["Commodities", "10"],
      ["Bond", "20"],
    ]);
    const linked = await link(plan.id, buys);
    expect(linked.json()).toEqual({ changed: 9, unchanged: 0, refused: [] });

    const s = await readPlan(plan.id);
    const f = s.figures;
    expect(f.deposited).toBe("21322.4");
    expect(f.value).toBe("22409.5");
    expect(f.monthsLeft).toBe(13);
    expect(f.left).toBe("18677.6");
    expect(round(f.capital, 2)).toBe("41087.10");
    expect(f.thisMonth?.proposed).toBe("1367.26");
    expect(round(f.thisMonth?.margin ?? "", 2)).toBe("32.74");
    expect(round(f.thisMonth?.budgetAlone ?? "", 2)).toBe("39522.40");
    expect(f.thisMonth?.notLinked).toBe(0);
    expect(of(s, "Equity")).toMatchObject({
      units: "515",
      targetUnits: "1174",
      missing: "659",
      asked: "51",
      toBuyCost: "1249.5",
    });
    expect(of(s, "Agg")).toMatchObject({ asked: "23", toBuyCost: "117.76" });
    expect(of(s, "Gold")).toMatchObject({ asked: "0", missing: "6" });
    expect(s.securities.map((x) => x.linked)).toEqual([3, 4, 1, 1]);

    // The movements say which plans they are linked to; the filter reads the active plan.
    const all = (await get(anna, "/movements")).json() as { id: number; planIds: number[] }[];
    expect(all.every((m) => m.planIds.length === 1 && m.planIds[0] === plan.id)).toBe(true);

    // 2026-12-04: 51 Equity bought, not linked yet: every figure as before, one buy not linked.
    clock = at("2026-12-04");
    const a4 = await trade("buy", "Equity", "2026-12-04", "51", "24.50");
    const unlinked = await readPlan(plan.id);
    expect(unlinked.figures.deposited).toBe("21322.4");
    expect(of(unlinked, "Equity").toBuy).toBe("51");
    expect(unlinked.figures.thisMonth?.notLinked).toBe(1);
    expect(
      ((await get(anna, "/movements?linked=false")).json() as { id: number }[]).map((m) => m.id),
    ).toEqual([a4]);
    expect((await get(anna, "/movements?linked=true")).json()).toHaveLength(9);

    expect((await link(plan.id, [a4])).json()).toEqual({ changed: 1, unchanged: 0, refused: [] });
    const after = await readPlan(plan.id);
    expect(after.figures.deposited).toBe("22571.9");
    expect(after.figures.value).toBe("23659");
    expect(of(after, "Equity")).toMatchObject({
      units: "566",
      missing: "608",
      bought: "51",
      asked: "51",
      toBuy: "0",
    });
    expect(round(after.figures.thisMonth?.proposed ?? "", 2)).toBe("117.76");
    expect(after.figures.thisMonth?.invested).toBe("1249.5");
    expect(round(after.figures.thisMonth?.margin ?? "", 2)).toBe("32.74");
    expect(after.figures.thisMonth?.notLinked).toBe(0);

    // The card's figures.
    const list = (await get(anna, `/portfolios/${lungo}/plans`)).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: plan.id, state: "active", deposited: "22571.9" });

    // Series and month by month answer.
    const series = (await get(anna, `/plans/${plan.id}/series`)).json();
    expect(series.days[0].date).toBe("2025-07-14");
    expect(series.days.at(-1)).toMatchObject({ date: "2026-12-04", deposited: "22571.9" });
    expect(series.projections.map((p: { kind: string }) => p.kind)).toEqual(["target", "budget"]);
    const months = (await get(anna, `/plans/${plan.id}/months`)).json();
    expect(months[0]).toMatchObject({ month: "2025-07", kind: "before", fullyBought: null });
    expect(months.at(-1)).toMatchObject({ month: "2026-12", kind: "live" });
  });

  it("keeps each owner's plans to themselves", async () => {
    const [g1] = await exampleBuys();
    const plan = await createPlan();
    const id = plan.id;
    expect((await get(bruno, `/plans/${id}`)).statusCode).toBe(404);
    expect((await get(bruno, `/plans/${id}/months`)).statusCode).toBe(404);
    expect((await get(bruno, `/plans/${id}/series`)).statusCode).toBe(404);
    expect((await get(bruno, `/portfolios/${lungo}/plans`)).statusCode).toBe(404);
    expect((await post(bruno, `/portfolios/${lungo}/plans`, exampleS())).statusCode).toBe(404);
    expect((await put(bruno, `/plans/${id}`, exampleS())).statusCode).toBe(404);
    expect((await post(bruno, `/plans/${id}/close`, {})).statusCode).toBe(404);
    expect((await link(id, [g1 as number], true, bruno)).statusCode).toBe(404);
    expect((await bruno({ method: "DELETE", url: `/api/plans/${id}` })).statusCode).toBe(404);

    // Anna cannot link Bruno's movement, even to her own plan.
    const own = (await post(bruno, "/portfolios", { name: "B" })).json().id as number;
    const theirs = (
      await post(bruno, "/movements", {
        portfolioId: own,
        type: "buy",
        assetId: asset.Equity,
        date: "2026-11-02",
        quantity: "1",
        price: "11",
        fees: "0",
        currency: "EUR",
        fxRate: "1",
      })
    ).json().id as number;
    const res = await link(id, [theirs]);
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("movement_not_found");
    expect((await readPlan(id)).state).toBe("active");
  });

  it("refuses a definition that breaks a rule", async () => {
    const bond = await newAsset("BTP", "bond");
    const base = exampleS();
    const refused = async (body: unknown, error: string, status = 400) => {
      const res = await post(anna, `/portfolios/${lungo}/plans`, body);
      expect(res.statusCode, res.body).toBe(status);
      expect(res.json().error).toBe(error);
      return res.json();
    };
    const withClasses = (classes: unknown) => ({ ...base, classes });
    const [azioni, commodities, bondClass] = base.classes as [
      (typeof base.classes)[number],
      (typeof base.classes)[number],
      (typeof base.classes)[number],
    ];

    expect(
      (
        await refused(
          withClasses([{ ...azioni, weight: "65" }, commodities, bondClass]),
          "plan_weights_sum",
        )
      ).details,
    ).toEqual({ sum: "95" });
    expect(
      (
        await refused(
          withClasses([
            azioni,
            commodities,
            {
              ...bondClass,
              securities: [{ ...bondClass.securities[0], share: "74" }, bondClass.securities[1]],
            },
          ]),
          "plan_shares_sum",
        )
      ).details,
    ).toEqual({ class: 2, sum: "99" });
    await refused(withClasses([{ ...azioni, weight: "100", securities: [] }]), "plan_class_empty");
    await refused(withClasses([]), "plan_no_class");
    expect(
      (
        await refused(
          withClasses([
            {
              ...azioni,
              securities: [
                { assetId: asset.Equity, share: "50", fractional: false },
                { assetId: bond, share: "50", fractional: false },
              ],
            },
            commodities,
            bondClass,
          ]),
          "plan_bond_not_allowed",
        )
      ).details,
    ).toEqual({ class: 0, security: 1 });
    await refused(
      withClasses([
        azioni,
        {
          ...commodities,
          securities: [{ assetId: asset.Equity, share: "100", fractional: false }],
        },
        bondClass,
      ]),
      "plan_duplicate_security",
    );
    await refused(
      withClasses([
        {
          ...azioni,
          securities: [{ assetId: asset.Equity, share: null, fractional: false }],
        },
        commodities,
        bondClass,
      ]),
      "plan_share_required",
    );
    await refused(
      withClasses([{ ...azioni, weight: "70.001" }, commodities, bondClass]),
      "validation",
    );
    await refused({ ...base, targetDate: "2026-12-02" }, "plan_target_date_past");
    await refused(
      withClasses([
        { ...azioni, securities: [{ assetId: 9999, share: "100", fractional: false }] },
        commodities,
        bondClass,
      ]),
      "asset_not_found",
      404,
    );

    // One active plan per portfolio; another portfolio can have its own.
    const plan = await createPlan();
    await refused(base, "plan_already_active", 409);
    await createPlan(exampleS(), breve);

    // The date may stay in the past once late, not be moved there.
    clock = at("2028-01-10");
    const body = { ...exampleS(), classes: definitionOf(await readPlan(plan.id)) };
    const same = await put(anna, `/plans/${plan.id}`, body);
    expect(same.statusCode, same.body).toBe(200);
    expect(same.json().plan.figures.late).toBe(true);
    const moved = await put(anna, `/plans/${plan.id}`, { ...body, targetDate: "2028-01-09" });
    expect(moved.json().error).toBe("plan_target_date_past");

    // An asset in a plan cannot become a bond.
    const patch = await anna({
      method: "PATCH",
      url: `/api/assets/${asset.Equity}`,
      payload: {
        type: "bond",
        name: "Equity",
        taxClass: "standard",
        isins: [],
        ticker: null,
        maturityDate: "2030-01-01",
        couponRate: "1",
        couponFrequency: 1,
      },
    });
    expect(patch.statusCode, patch.body).toBe(409);
    expect(patch.json().error).toBe("asset_in_plan");
  });

  /** The plan's definition as the form sends it back, ids included. */
  function definitionOf(plan: PlanJson) {
    return plan.classes.map((c) => ({
      id: c.id,
      name: c.name,
      weight: c.retired ? null : c.weight,
      securities: plan.securities
        .filter((x) => x.classId === c.id)
        .map((x) => ({
          id: x.id,
          assetId: x.assetId,
          share: x.retired ? null : x.share,
          fractional: false,
        })),
    }));
  }

  it("refuses links that cannot be, and changes that make the plan's units negative", async () => {
    const other = await newAsset("Other", "etf", ["2026-12-03", "10"]);
    const plan = await createPlan();
    // Not linked: the portfolio holds more than the plan counts.
    await trade("buy", "Equity", "2026-08-03", "10", "11");
    const b1 = await trade("buy", "Equity", "2026-09-01", "10", "11");
    const s1 = await trade("sell", "Equity", "2026-10-01", "8", "11.5");
    const notPlan = await trade("buy", "Other", "2026-09-01", "1", "10");
    const elsewhere = await trade("buy", "Equity", "2026-09-01", "1", "11", breve);
    const dividend = (
      await post(anna, "/movements", {
        portfolioId: lungo,
        type: "dividend",
        assetId: asset.Equity,
        date: "2026-10-02",
        grossAmount: "1",
        taxWithheld: "0",
        currency: "EUR",
        fxRate: "1",
      })
    ).json().id as number;
    expect(other).toBeGreaterThan(0);

    // A sell linked alone would leave the plan with -8 units: none changes.
    const alone = await link(plan.id, [s1]);
    expect(alone.statusCode).toBe(409);
    expect(alone.json()).toEqual({
      error: "plan_units_negative",
      details: { planId: plan.id, assetId: asset.Equity, date: "2026-10-01" },
    });

    const res = await link(plan.id, [b1, s1, notPlan, elsewhere, dividend]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      changed: 2,
      unchanged: 0,
      refused: [
        { movementId: notPlan, code: "not_in_plan" },
        { movementId: elsewhere, code: "other_portfolio" },
        { movementId: dividend, code: "not_a_trade" },
      ],
    });
    expect((await link(plan.id, [b1])).json()).toMatchObject({ changed: 0, unchanged: 1 });

    // Unlinking the buy alone, deleting it, cutting it to 5 or moving it: refused.
    const units = { error: "plan_units_negative" };
    expect((await link(plan.id, [b1], false)).json()).toMatchObject(units);
    const del = await anna({ method: "DELETE", url: `/api/movements/${b1}` });
    expect(del.statusCode).toBe(409);
    expect(del.json()).toMatchObject({ ...units, details: { planId: plan.id } });
    const edit = await put(anna, `/movements/${b1}`, {
      portfolioId: lungo,
      type: "buy",
      assetId: asset.Equity,
      date: "2026-09-01",
      quantity: "5",
      price: "11",
      fees: "0",
      currency: "EUR",
      fxRate: "1",
    });
    expect(edit.statusCode).toBe(409);
    expect(edit.json()).toMatchObject(units);
    // Moving the buy alone drops its link and leaves the linked sell uncovered.
    const alone2 = await post(anna, "/movements/move", { ids: [b1], portfolioId: breve });
    expect(alone2.statusCode).toBe(409);
    expect(alone2.json()).toMatchObject(units);
    const move = await post(anna, "/movements/move", { ids: [b1, s1], portfolioId: breve });
    expect(move.statusCode).toBe(200);
    // Both moved: their links went with the move, the plan counts nothing.
    const after = await readPlan(plan.id);
    expect(after.figures.deposited).toBe("0");
    const moved = (await get(anna, `/movements/${b1}`)).json();
    expect(moved.planIds).toEqual([]);

    // Unlinking together is checked on the result: both at once is fine.
    const b2 = await trade("buy", "Equity", "2026-09-01", "10", "11");
    const s2 = await trade("sell", "Equity", "2026-10-01", "8", "11.5");
    expect((await link(plan.id, [b2, s2])).json()).toMatchObject({ changed: 2 });
    expect((await link(plan.id, [b2, s2], false)).json()).toMatchObject({ changed: 2 });

    // Another asset drops the link; so does another type.
    expect((await link(plan.id, [b2])).json()).toMatchObject({ changed: 1 });
    const retyped = await put(anna, `/movements/${b2}`, {
      portfolioId: lungo,
      type: "buy",
      assetId: asset.Gold,
      date: "2026-09-01",
      quantity: "10",
      price: "300",
      fees: "0",
      currency: "EUR",
      fxRate: "1",
    });
    expect(retyped.statusCode, retyped.body).toBe(200);
    expect(retyped.json().planIds).toEqual([]);

    // A closed plan takes no link.
    expect((await post(anna, `/plans/${plan.id}/close`, {})).statusCode).toBe(200);
    const closed = await link(plan.id, [b2]);
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error).toBe("plan_closed");
    expect((await put(anna, `/plans/${plan.id}`, exampleS())).json().error).toBe("plan_closed");
  });

  it("retires a security with links, removes one without, and brings one back", async () => {
    const [g1] = await exampleBuys();
    const plan = await createPlan();
    await link(plan.id, [g1 as number]);
    const def = definitionOf(plan);
    const [azioni, commodities, bond] = def as [
      (typeof def)[number],
      (typeof def)[number],
      (typeof def)[number],
    ];
    // Gold (linked) and its class left out, Infl (not linked) left out.
    const body = {
      ...exampleS(),
      classes: [
        { ...azioni, weight: "80" },
        { ...bond, securities: [{ ...bond.securities[0], share: "100" }] },
      ],
    };
    const dry = await put(anna, `/plans/${plan.id}?dryRun=true`, body);
    expect(dry.statusCode, dry.body).toBe(200);
    const goldId = commodities.securities[0]?.id;
    const inflId = bond.securities[1]?.id;
    expect(dry.json()).toEqual({
      retired: {
        securities: [{ id: goldId, assetId: asset.Gold }],
        classes: [{ id: commodities.id, name: "Commodities" }],
      },
      removed: { securities: [{ id: inflId, assetId: asset.Infl }], classes: [] },
      plan: null,
    });
    // A dry run saves nothing.
    expect((await readPlan(plan.id)).securities).toHaveLength(4);

    const saved = await put(anna, `/plans/${plan.id}`, body);
    expect(saved.statusCode, saved.body).toBe(200);
    const p = saved.json().plan as PlanJson;
    expect(p.securities.map((x) => [x.assetId, x.share, x.retired])).toEqual([
      [asset.Equity, "100", false],
      [asset.Agg, "100", false],
      [asset.Gold, "0", true],
    ]);
    expect(p.classes.map((c) => [c.name, c.weight, c.retired])).toEqual([
      ["Azioni", "80", false],
      ["Bond", "20", false],
      ["Commodities", "0", true],
    ]);
    // Still counted, never proposed.
    expect(of(p, "Gold")).toMatchObject({ units: "10", asked: "0", toBuy: "0", progress: null });

    // Sent back without a share, it stays retired; with one (and a weight), it comes back.
    const again = definitionOf(p);
    expect(
      (await put(anna, `/plans/${plan.id}`, { ...exampleS(), classes: again })).statusCode,
    ).toBe(200);
    const back = again.map((c) =>
      c.name === "Commodities"
        ? { ...c, weight: "10", securities: c.securities.map((x) => ({ ...x, share: "100" })) }
        : c.name === "Azioni"
          ? { ...c, weight: "70" }
          : c,
    );
    const res = await put(anna, `/plans/${plan.id}`, { ...exampleS(), classes: back });
    expect(res.statusCode, res.body).toBe(200);
    const restored = res.json().plan as PlanJson;
    expect(restored.securities.find((x) => x.assetId === asset.Gold)).toMatchObject({
      id: goldId,
      share: "100",
      retired: false,
    });

    // Infl added again is a new security; a security keeps its id moving between classes.
    const moved = definitionOf(restored).map((c) =>
      c.name === "Bond"
        ? {
            ...c,
            securities: [
              { ...(c.securities[0] as (typeof c.securities)[number]), share: "80" },
              { assetId: asset.Infl, share: "20", fractional: true },
            ],
          }
        : c,
    );
    const r2 = await put(anna, `/plans/${plan.id}`, { ...exampleS(), classes: moved });
    expect(r2.statusCode, r2.body).toBe(200);
    expect((r2.json().plan as PlanJson).securities).toHaveLength(4);

    // Changing a security's asset under its id is refused.
    const wrong = definitionOf(r2.json().plan).map((c) =>
      c.name === "Azioni"
        ? { ...c, securities: c.securities.map((x) => ({ ...x, assetId: asset.Infl })) }
        : c,
    );
    expect(
      (await put(anna, `/plans/${plan.id}`, { ...exampleS(), classes: wrong })).json().error,
    ).toBe("plan_security_asset_changed");
  });

  it("records an ended month once, with the plan and prices of its last day", async () => {
    clock = at("2026-11-15");
    const early = [
      await trade("buy", "Equity", "2026-08-03", "400", "22.84"),
      await trade("buy", "Gold", "2025-07-14", "10", "52.30"),
    ];
    await ctx.db
      .insertInto("daily_prices")
      .values({ asset_id: asset.Equity as number, date: "2026-11-30", close: "11" })
      .execute();
    const plan = await createPlan();
    await link(plan.id, early);

    // December: the first read records November as at 2026-11-30 (Equity at 11).
    clock = at("2026-12-03");
    const months = (await get(anna, `/plans/${plan.id}/months`)).json();
    const november = months.find((m: { month: string }) => m.month === "2026-11");
    expect(november.kind).toBe("recorded");
    const equity = november.rows.find((r: { assetId: number }) => r.assetId === asset.Equity);
    expect(equity.price).toBe("11");
    const recorded = await ctx.db.selectFrom("plan_months").selectAll().execute();
    expect(recorded).toHaveLength(4);

    // A later change of the plan and of the prices leaves November as it was.
    await ctx.db
      .insertInto("daily_prices")
      .values({ asset_id: asset.Equity as number, date: "2026-11-29", close: "20" })
      .execute();
    const def = definitionOf(await readPlan(plan.id));
    const changed = def.map((c) =>
      c.name === "Azioni"
        ? { ...c, weight: "60" }
        : c.name === "Commodities"
          ? { ...c, weight: "20" }
          : c,
    );
    expect(
      (await put(anna, `/plans/${plan.id}`, { ...exampleS(), classes: changed })).statusCode,
    ).toBe(200);
    const again = (await get(anna, `/plans/${plan.id}/months`)).json();
    expect(again.find((m: { month: string }) => m.month === "2026-11")).toEqual(november);
    expect(await ctx.db.selectFrom("plan_months").selectAll().execute()).toEqual(recorded);
    expect(
      (await ctx.db.selectFrom("plans").select("recorded_through").executeTakeFirst())
        ?.recorded_through,
    ).toBe("2026-11");
  });

  it("records ended months before a movement is written in the portfolio", async () => {
    clock = at("2026-11-15");
    const plan = await createPlan();
    const b = await trade("buy", "Equity", "2026-11-02", "10", "24.05");
    await link(plan.id, [b]);
    clock = at("2026-12-03");
    await trade("buy", "Gold", "2026-12-01", "1", "61");
    const rows = await ctx.db.selectFrom("plan_months").selectAll().execute();
    expect(rows.map((r) => r.month)).toEqual(["2026-11", "2026-11", "2026-11", "2026-11"]);
  });

  it("deletes a user's plans with the user, own securities included", async () => {
    const own = (await post(bruno, "/portfolios", { name: "B" })).json().id as number;
    const { id: mine } = await ctx.db
      .insertInto("assets")
      .values({
        owner_id: (
          await ctx.db
            .selectFrom("users")
            .select("id")
            .where("username", "=", "bruno")
            .executeTakeFirstOrThrow()
        ).id,
        type: "etf",
        name: "Mine",
        quote_currency: "EUR",
        tax_class: "standard",
        price_provider: "manual",
        created_at: "now",
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    const res = await post(bruno, `/portfolios/${own}/plans`, {
      target: "1000",
      targetDate: "2027-12-31",
      classes: [{ name: "Azioni", weight: "100", securities: [{ assetId: mine, share: "100" }] }],
    });
    expect(res.statusCode, res.body).toBe(201);
    const b = await ctx.db
      .selectFrom("users")
      .select("id")
      .where("username", "=", "bruno")
      .executeTakeFirstOrThrow();
    const del = await anna({ method: "DELETE", url: `/api/admin/users/${b.id}` });
    expect(del.statusCode, del.body).toBe(204);
    expect(await ctx.db.selectFrom("plans").selectAll().execute()).toEqual([]);
  });

  it("closes a plan, lets a new one start, and deletes without touching movements", async () => {
    const buys = await exampleBuys();
    const plan = await createPlan();
    await link(plan.id, buys);
    const closed = await post(anna, `/plans/${plan.id}/close`, {});
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json()).toMatchObject({ state: "closed", closedOn: "2026-12-03" });
    expect(closed.json().figures.thisMonth).toBeNull();
    expect((await post(anna, `/plans/${plan.id}/close`, {})).statusCode).toBe(409);
    expect(
      (await ctx.db.selectFrom("plan_months").select("month").distinct().execute()).map(
        (r) => r.month,
      ),
    ).toEqual(["2026-12"]);

    // Read later, at its closing date.
    clock = at("2027-02-10");
    const later = await readPlan(plan.id);
    expect(later.figures.date).toBe("2026-12-03");
    expect(later.figures.deposited).toBe("21322.4");
    expect(later.figures.late).toBe(false);

    // A new plan; a movement stays linked to the closed one and is linked to the new one too.
    clock = at("2026-12-03");
    const next = await createPlan();
    expect((await link(next.id, [buys[0] as number])).json()).toMatchObject({ changed: 1 });
    const m = (await get(anna, `/movements/${buys[0]}`)).json();
    expect(m.planIds).toEqual([plan.id, next.id]);
    const list = (await get(anna, `/portfolios/${lungo}/plans`)).json();
    expect(list.map((p: { id: number }) => p.id)).toEqual([next.id, plan.id]);

    expect((await anna({ method: "DELETE", url: `/api/plans/${plan.id}` })).statusCode).toBe(204);
    expect((await get(anna, `/plans/${plan.id}`)).statusCode).toBe(404);
    expect((await get(anna, "/movements")).json()).toHaveLength(9);
    expect((await get(anna, `/movements/${buys[0]}`)).json().planIds).toEqual([next.id]);
  });
});
