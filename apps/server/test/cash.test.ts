import { readFileSync } from "node:fs";
import { dec, round } from "@broke/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setup, type TestContext, userAgent } from "./helpers.ts";

/** Example R (domain.md), the same golden values the engine is tested on, through the API. */
const golden = JSON.parse(
  readFileSync(
    new URL("../../../packages/domain/test/fixtures/cash.json", import.meta.url),
    "utf8",
  ),
);
const NOW = new Date(`${golden.today}T11:00:00Z`);

const money = (v: string | null) => {
  if (v === null) return null;
  const [i, f = ""] = round(v, 2).split(".");
  return `${i}.${f.padEnd(2, "0")}`;
};
const percent = (v: string | null) => (v === null ? null : money(dec(v).times(100).toFixed()));

type Agent = Awaited<ReturnType<typeof userAgent>>;

describe("cash API", () => {
  let ctx: TestContext;
  let anna: Agent;
  let bruno: Agent;

  beforeEach(async () => {
    ctx = await setup({ now: () => NOW });
    anna = await userAgent(ctx, "anna", true);
    bruno = await userAgent(ctx, "bruno");
  });
  afterEach(() => ctx.close());

  const cash = async (as: Agent = anna) => (await as({ method: "GET", url: "/api/cash" })).json();
  const account = async (id: number) =>
    (await cash()).accounts.find((a: { id: number }) => a.id === id);
  const goal = async (id: number) => (await cash()).goals.find((g: { id: number }) => g.id === id);
  const post = (url: string, payload: unknown, as: Agent = anna) =>
    as({ method: "POST", url, payload: payload as Record<string, unknown> });
  const newAccount = async (name: string, balance?: string, date?: string, as: Agent = anna) => {
    const res = await post("/api/cash/accounts", { name, balance, date }, as);
    expect(res.statusCode).toBe(201);
    return res.json().id as number;
  };
  const correct = async (accountId: number, date: string, balance: string) => {
    const res = await post("/api/cash/corrections", { accountId, date, balance });
    expect(res.statusCode).toBe(201);
    return res.json().delta as string;
  };
  const lock = (goalId: number, locks: { accountId: number; amount: string }[]) =>
    anna({ method: "PUT", url: `/api/cash/goals/${goalId}/locks`, payload: { locks } });

  it("follows Example R", async () => {
    // A hand-made security bought at 48 300.00: the Total is worth V = 48 300.00.
    const pf = (await post("/api/portfolios", { name: "P" })).json().id;
    const asset = (
      await post("/api/assets", { type: "stock", name: "X", currency: "EUR", taxClass: "standard" })
    ).json().id;
    const buy = await post("/api/movements", {
      portfolioId: pf,
      type: "buy",
      assetId: asset,
      date: "2026-01-02",
      quantity: "1",
      price: "48300",
      fees: "0",
      currency: "EUR",
      fxRate: "1",
    });
    expect(buy.statusCode).toBe(201);

    // 1.
    const A = await newAccount("Conto", "5000.00", "2026-01-05");
    const B = await newAccount("Deposito", "12000.00", "2026-01-10");
    const t = await post("/api/cash/transfers", {
      fromId: A,
      toId: B,
      date: "2026-01-20",
      amount: "1500.00",
    });
    expect(t.statusCode).toBe(201);
    expect(t.json()).toMatchObject({ effect: "-1500", balanceAfter: "3500" });
    expect(money((await account(A)).balance)).toBe(golden.step1.A);
    expect(money((await account(B)).balance)).toBe(golden.step1.B);

    // 2.
    expect(money(await correct(A, "2026-02-03", "3820.50"))).toBe(golden.step2.delta);

    // 3.
    const auto = (await post("/api/cash/goals", { name: "Auto", target: "15000.00" })).json().id;
    const vacanze = (await post("/api/cash/goals", { name: "Vacanze" })).json().id;
    expect(
      (
        await lock(auto, [
          { accountId: B, amount: "10000.00" },
          { accountId: A, amount: "2000.00" },
        ])
      ).statusCode,
    ).toBe(200);
    expect((await lock(vacanze, [{ accountId: A, amount: "1000.00" }])).statusCode).toBe(200);
    expect(percent((await goal(auto)).progress)).toBe(golden.step3.autoProgress);
    for (const [id, want] of [
      [A, golden.step3.A],
      [B, golden.step3.B],
    ] as const) {
      const a = await account(id);
      expect({
        locked: money(a.locked),
        available: money(a.available),
        short: money(a.short),
      }).toEqual(want);
    }
    let c = await cash();
    expect([money(c.cash), money(c.locked), money(c.available)]).toEqual([
      golden.step3.cash,
      golden.step3.locked,
      golden.step3.available,
    ]);

    // 4.
    const refused = await lock(vacanze, [{ accountId: A, amount: "2000.00" }]);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({
      error: "lock_exceeds_available",
      details: { accountId: A, max: "1820.5" },
    });
    expect(money((await account(A)).locked)).toBe("3000.00");

    // 5.
    expect(money(await correct(A, "2026-02-10", "2400.00"))).toBe(golden.step5.delta);
    const a5 = await account(A);
    expect({ available: money(a5.available), short: money(a5.short) }).toEqual(golden.step5.A);
    expect({ Auto: (await goal(auto)).flagged, Vacanze: (await goal(vacanze)).flagged }).toEqual(
      golden.step5.flagged,
    );

    // 6.
    expect((await lock(vacanze, [{ accountId: A, amount: "500.00" }])).statusCode).toBe(200);
    const a6 = await account(A);
    expect({ available: money(a6.available), short: money(a6.short) }).toEqual(
      golden.step6.afterVacanze.A,
    );
    const lowered = await lock(auto, [
      { accountId: B, amount: "10000.00" },
      { accountId: A, amount: "1900.00" },
    ]);
    expect(lowered.statusCode).toBe(200);
    const want6 = golden.step6.afterAuto;
    const a6b = await account(A);
    expect({ available: money(a6b.available), short: money(a6b.short) }).toEqual(want6.A);
    expect({ Auto: (await goal(auto)).flagged, Vacanze: (await goal(vacanze)).flagged }).toEqual(
      want6.flagged,
    );
    expect(money(lowered.json().locked)).toBe(want6.autoLocked);
    expect(percent(lowered.json().progress)).toBe(want6.autoProgress);

    // 7.
    expect(money(await correct(B, "2026-01-15", "12250.00"))).toBe(golden.step7.delta);
    const b7 = await account(B);
    expect({ balance: money(b7.balance), available: money(b7.available) }).toEqual(golden.step7.B);

    // 8.
    c = await cash();
    expect(money(c.portfolios)).toBe(golden.portfolios);
    expect([money(c.cash), money(c.locked), money(c.available), money(c.netWorth)]).toEqual([
      golden.step8.cash,
      golden.step8.locked,
      golden.step8.available,
      golden.step8.netWorth,
    ]);
    const series = (await anna({ method: "GET", url: "/api/cash/series?horizon=max" })).json()
      .points as { date: string; balance: string }[];
    const changes = series.filter((p, i) => i === 0 || p.balance !== series[i - 1]?.balance);
    expect(changes.map((p) => [p.date, money(p.balance)])).toEqual(
      golden.step8.seriesChanges.filter(
        (p: [string, string], i: number, all: [string, string][]) =>
          i === 0 || p[1] !== all[i - 1]?.[1],
      ),
    );
    expect(series.at(-1)?.date).toBe(golden.today);

    // 10. Net worth day by day: the security bought on 2026-01-02 is worth 48 300.00 throughout.
    const worth = (await anna({ method: "GET", url: "/api/net-worth/series?horizon=max" })).json()
      .points as { date: string; investments: string; cash: string; total: string }[];
    expect(worth[0]).toEqual({
      date: "2026-01-02",
      investments: "48300",
      cash: "0",
      total: "48300",
    });
    expect(worth).toHaveLength(series.length + 3);
    for (const p of worth) {
      expect(dec(p.investments).plus(dec(p.cash)).eq(dec(p.total))).toBe(true);
      expect(p.cash).toBe(series.find((c) => c.date === p.date)?.balance ?? "0");
    }
    expect(money(worth.at(-1)?.total ?? "0")).toBe(golden.step8.netWorth);
    const cut = (
      await anna({
        method: "GET",
        url: "/api/net-worth/series?horizon=custom&from=2026-02-03&to=2026-02-06",
      })
    ).json().points as { date: string; total: string }[];
    expect(cut.map((p) => p.date)).toEqual([
      "2026-02-03",
      "2026-02-04",
      "2026-02-05",
      "2026-02-06",
    ]);
    expect(money(cut[0]?.total ?? "0")).toBe("65870.50");
    // Another user sees nothing of it.
    expect(
      (await bruno({ method: "GET", url: "/api/net-worth/series?horizon=max" })).json().points,
    ).toEqual([]);
    expect(
      (
        await anna({
          method: "GET",
          url: "/api/net-worth/series?horizon=custom&from=2026-02-06&to=2026-02-03",
        })
      ).statusCode,
    ).toBe(400);

    // 9.
    expect((await anna({ method: "DELETE", url: `/api/cash/accounts/${A}` })).statusCode).toBe(204);
    const want9 = golden.step9;
    const left = (
      await anna({ method: "GET", url: `/api/cash/accounts/${B}/movements` })
    ).json() as { type: string; date: string; effect: string }[];
    expect(left.find((m) => m.date === want9.transferBecomes.date)).toMatchObject({
      type: "correction",
      effect: "1500",
    });
    expect(money((await account(B)).balance)).toBe(want9.B);
    expect(money((await goal(auto)).locked)).toBe(want9.autoLocked);
    expect(percent((await goal(auto)).progress)).toBe(want9.autoProgress);
    expect(money((await goal(vacanze)).locked)).toBe(want9.vacanzeLocked);
    expect(money((await cash()).cash)).toBe(want9.cash);
    const after = (await anna({ method: "GET", url: "/api/cash/series?horizon=max" })).json()
      .points as { date: string; balance: string }[];
    expect(after[0]).toEqual({ date: "2026-01-10", balance: "12000" });
  });

  it("lists an account's movements newest first with the balance after each", async () => {
    const A = await newAccount("A", "100", "2026-01-01");
    const B = await newAccount("B");
    await post("/api/cash/transfers", {
      fromId: A,
      toId: B,
      date: "2026-01-03",
      amount: "30",
      note: "giro",
    });
    await correct(A, "2026-01-02", "90");
    const list = (await anna({ method: "GET", url: `/api/cash/accounts/${A}/movements` })).json();
    expect(
      list.map((m: { date: string; effect: string; balanceAfter: string }) => [
        m.date,
        m.effect,
        m.balanceAfter,
      ]),
    ).toEqual([
      ["2026-01-03", "-30", "60"],
      ["2026-01-02", "-10", "90"],
      ["2026-01-01", "100", "100"],
    ]);
    expect(list[0]).toMatchObject({ type: "transfer", accountId: A, toAccountId: B, note: "giro" });
    expect((await account(B)).movementCount).toBe(1);
  });

  it("records nothing for a correction to the same balance, and an edit to it removes it", async () => {
    const A = await newAccount("A", "100", "2026-01-01");
    const same = await post("/api/cash/corrections", {
      accountId: A,
      date: "2026-01-05",
      balance: "100",
    });
    expect(same.statusCode).toBe(200);
    expect(same.json()).toEqual({ id: null, delta: "0" });
    const made = await post("/api/cash/corrections", {
      accountId: A,
      date: "2026-01-05",
      balance: "150",
      note: "interessi",
    });
    const id = made.json().id;
    // Moved earlier and to a new balance: Δ is computed again without itself.
    const edit = await anna({
      method: "PATCH",
      url: `/api/cash/corrections/${id}`,
      payload: { date: "2026-01-03", balance: "120", note: null },
    });
    expect(edit.json()).toEqual({ id, delta: "20" });
    expect((await account(A)).balance).toBe("120");
    const gone = await anna({
      method: "PATCH",
      url: `/api/cash/corrections/${id}`,
      payload: { date: "2026-01-03", balance: "100" },
    });
    expect(gone.json()).toEqual({ id: null, delta: "0" });
    expect((await account(A)).movementCount).toBe(1);
  });

  it("refuses what the rules do not allow", async () => {
    const A = await newAccount("A", "100", "2026-01-01");
    const B = await newAccount("B");
    const bad = async (res: Promise<{ statusCode: number; json: () => unknown }>) => {
      const r = await res;
      return [r.statusCode, (r.json() as { error: string }).error];
    };
    expect(await bad(post("/api/cash/accounts", { name: "A" }))).toEqual([
      409,
      "cash_account_name_taken",
    ]);
    expect(
      await bad(post("/api/cash/accounts", { name: "C", balance: "1", date: "2026-02-13" })),
    ).toEqual([400, "date_in_future"]);
    expect(
      await bad(post("/api/cash/corrections", { accountId: A, date: "2026-02-13", balance: "1" })),
    ).toEqual([400, "date_in_future"]);
    expect(
      await bad(
        post("/api/cash/transfers", { fromId: A, toId: A, date: "2026-01-02", amount: "1" }),
      ),
    ).toEqual([400, "same_account"]);
    for (const amount of ["0", "-5", "1.234", "1e3"]) {
      expect(
        (await post("/api/cash/transfers", { fromId: A, toId: B, date: "2026-01-02", amount }))
          .statusCode,
        amount,
      ).toBe(400);
    }
    const g = (await post("/api/cash/goals", { name: "G", target: "50" })).json().id;
    expect(await bad(post("/api/cash/goals", { name: "G" }))).toEqual([409, "goal_name_taken"]);
    expect(await bad(lock(g, [{ accountId: A, amount: "101" }]))).toEqual([
      409,
      "lock_exceeds_available",
    ]);
    expect(
      await bad(
        lock(g, [
          { accountId: A, amount: "1" },
          { accountId: A, amount: "2" },
        ]),
      ),
    ).toEqual([400, "duplicate_account"]);
    // A refusal on one account leaves the others as they were.
    const mixed = await lock(g, [
      { accountId: A, amount: "60" },
      { accountId: B, amount: "1" },
    ]);
    expect(mixed.statusCode).toBe(409);
    expect((await goal(g)).locks).toEqual([]);
    // Corrections and transfers are never refused because of the locks.
    expect((await lock(g, [{ accountId: A, amount: "100" }])).json()).toMatchObject({
      locked: "100",
      progress: "1",
      reached: true,
    });
    expect(
      (await post("/api/cash/transfers", { fromId: A, toId: B, date: "2026-01-02", amount: "40" }))
        .statusCode,
    ).toBe(201);
    expect(await account(A)).toMatchObject({ balance: "60", available: "-40", short: "40" });
    expect((await goal(g)).flagged).toBe(true);
    expect(
      (
        await anna({
          method: "GET",
          url: "/api/cash/series?horizon=custom&from=2026-01-05&to=2026-01-02",
        })
      ).statusCode,
    ).toBe(400);
  });

  it("series over a horizon, of one account", async () => {
    const A = await newAccount("A", "100", "2025-06-01");
    await newAccount("B", "50", "2026-02-01");
    await correct(A, "2026-02-05", "130");
    const points = (
      await anna({ method: "GET", url: `/api/cash/series?horizon=1m&accountId=${A}` })
    ).json().points;
    expect(points[0]).toEqual({ date: "2026-01-12", balance: "100" });
    expect(points.at(-1)).toEqual({ date: "2026-02-12", balance: "130" });
    const custom = (
      await anna({
        method: "GET",
        url: "/api/cash/series?horizon=custom&from=2026-02-01&to=2026-02-06",
      })
    ).json().points;
    expect(custom.map((p: { balance: string }) => p.balance)).toEqual([
      "150",
      "150",
      "150",
      "150",
      "180",
      "180",
    ]);
  });

  it("keeps every owner's cash to themselves", async () => {
    const A = await newAccount("A", "100", "2026-01-01");
    const g = (await post("/api/cash/goals", { name: "G" })).json().id;
    const mov = (
      await post("/api/cash/corrections", { accountId: A, date: "2026-01-02", balance: "120" })
    ).json().id;
    const X = await newAccount("X", "10", "2026-01-01", bruno);

    const theirs = await cash(bruno);
    expect(theirs.accounts.map((a: { name: string }) => a.name)).toEqual(["X"]);
    expect(theirs.goals).toEqual([]);
    expect(theirs.cash).toBe("10");

    const calls: [string, string, unknown?][] = [
      ["GET", `/api/cash/accounts/${A}/movements`],
      ["GET", `/api/cash/series?horizon=max&accountId=${A}`],
      ["PATCH", `/api/cash/accounts/${A}`, { name: "mia" }],
      ["DELETE", `/api/cash/accounts/${A}`],
      ["PATCH", `/api/cash/corrections/${mov}`, { date: "2026-01-02", balance: "1" }],
      ["DELETE", `/api/cash/movements/${mov}`],
      ["POST", "/api/cash/corrections", { accountId: A, date: "2026-01-02", balance: "1" }],
      ["POST", "/api/cash/transfers", { fromId: X, toId: A, date: "2026-01-02", amount: "1" }],
      ["POST", "/api/cash/transfers", { fromId: A, toId: X, date: "2026-01-02", amount: "1" }],
      ["PATCH", `/api/cash/goals/${g}`, { name: "mia" }],
      ["DELETE", `/api/cash/goals/${g}`],
      ["PUT", `/api/cash/goals/${g}/locks`, { locks: [] }],
    ];
    for (const [method, url, payload] of calls) {
      const res = await bruno({
        method: method as "GET",
        url,
        ...(payload ? { payload: payload as Record<string, unknown> } : {}),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
    const own = (await post("/api/cash/goals", { name: "H" }, bruno)).json().id;
    const res = await bruno({
      method: "PUT",
      url: `/api/cash/goals/${own}/locks`,
      payload: { locks: [{ accountId: A, amount: "1" }] },
    });
    expect(res.statusCode).toBe(404);

    const mine = await cash();
    expect(mine.accounts).toEqual([
      expect.objectContaining({ name: "A", balance: "120", movementCount: 2 }),
    ]);
    expect(mine.goals).toEqual([expect.objectContaining({ name: "G" })]);
  });

  it("renames and deletes goals and accounts", async () => {
    const A = await newAccount("A", "100", "2026-01-01");
    const g = (await post("/api/cash/goals", { name: "G", target: "10" })).json().id;
    await lock(g, [{ accountId: A, amount: "5" }]);
    const renamed = await anna({
      method: "PATCH",
      url: `/api/cash/goals/${g}`,
      payload: { name: "Casa", target: null },
    });
    expect(renamed.json()).toMatchObject({
      name: "Casa",
      target: null,
      progress: null,
      locked: "5",
    });
    expect(
      (
        await anna({ method: "PATCH", url: `/api/cash/accounts/${A}`, payload: { name: "Conto" } })
      ).json(),
    ).toMatchObject({ name: "Conto", locked: "5" });
    expect((await anna({ method: "DELETE", url: `/api/cash/goals/${g}` })).statusCode).toBe(204);
    expect((await account(A)).locked).toBe("0");
    expect((await anna({ method: "DELETE", url: `/api/cash/accounts/${A}` })).statusCode).toBe(204);
    expect(await cash()).toMatchObject({ accounts: [], cash: "0", netWorth: "0" });
  });
});
