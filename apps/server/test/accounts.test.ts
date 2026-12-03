import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PASSWORD, setup, type TestContext, userAgent } from "./helpers.ts";

const NEW = "una password nuova";

describe("accounts", () => {
  let ctx: TestContext;
  let anna: Awaited<ReturnType<typeof userAgent>>;
  let bruno: Awaited<ReturnType<typeof userAgent>>;

  beforeEach(async () => {
    ctx = await setup();
    anna = await userAgent(ctx, "anna", true);
    bruno = await userAgent(ctx, "bruno");
  });
  afterEach(() => ctx.close());

  const login = async (username: string, password: string) =>
    (
      await ctx.app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { username, password, client: "ios" },
      })
    ).statusCode;
  const me = async (as: typeof anna) =>
    (await as({ method: "GET", url: "/api/auth/me" })).statusCode;

  it("is for administrators only", async () => {
    const calls = [
      ["GET", "/api/admin/users"],
      ["POST", "/api/admin/users"],
      ["PATCH", "/api/admin/users/2"],
      ["POST", "/api/admin/users/1/password"],
      ["DELETE", "/api/admin/users/1"],
    ] as const;
    for (const [method, url] of calls) {
      const res = await bruno({ method, url, ...(method === "GET" ? {} : { payload: {} }) });
      expect([method, url, res.statusCode]).toEqual([method, url, 403]);
    }
  });

  it("creates accounts and explains what is wrong", async () => {
    const create = (payload: object) => anna({ method: "POST", url: "/api/admin/users", payload });
    const carla = { username: "carla", displayName: "Carla", password: PASSWORD };
    const ok = await create(carla);
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ username: "carla", isAdmin: false, lastSeenAt: null });
    expect(await login("carla", PASSWORD)).toBe(200);
    expect((await create(carla)).json()).toEqual({ error: "username_taken" });
    expect((await create({ ...carla, username: "due parole" })).json()).toEqual({
      error: "username_invalid",
    });
    expect((await create({ ...carla, username: "d", password: "corta" })).json()).toEqual({
      error: "password_too_short",
    });
    const list = (await anna({ method: "GET", url: "/api/admin/users" })).json();
    expect(list.map((u: { username: string }) => u.username)).toEqual(["anna", "bruno", "carla"]);
    expect(JSON.stringify(list)).not.toContain("scrypt");
  });

  it("always leaves an administrator", async () => {
    const patch = (id: number, isAdmin: boolean) =>
      anna({ method: "PATCH", url: `/api/admin/users/${id}`, payload: { isAdmin } });
    expect((await patch(1, false)).json()).toEqual({ error: "last_admin" });
    expect((await patch(2, true)).json()).toMatchObject({ isAdmin: true });
    expect((await patch(1, false)).statusCode).toBe(200);
    // From the next request.
    expect((await anna({ method: "GET", url: "/api/admin/users" })).statusCode).toBe(403);
  });

  it("resets someone's password and signs them out", async () => {
    const reset = (id: number) =>
      anna({ method: "POST", url: `/api/admin/users/${id}/password`, payload: { password: NEW } });
    expect((await reset(2)).statusCode).toBe(204);
    expect(await me(bruno)).toBe(401);
    expect(await login("bruno", PASSWORD)).toBe(401);
    expect(await login("bruno", NEW)).toBe(200);
    expect((await reset(1)).json()).toEqual({ error: "own_account" });
    expect((await reset(99)).statusCode).toBe(404);
  });

  it("deletes an account with its data and leaves the others alone", async () => {
    for (const as of [anna, bruno]) {
      const pf = (
        await as({ method: "POST", url: "/api/portfolios", payload: { name: "P" } })
      ).json().id;
      const asset = (
        await as({
          method: "POST",
          url: "/api/assets",
          payload: { type: "stock", name: "A mano", currency: "EUR", taxClass: "standard" },
        })
      ).json().id;
      const made = await as({
        method: "POST",
        url: "/api/movements",
        payload: {
          portfolioId: pf,
          type: "buy",
          assetId: asset,
          date: "2026-01-05",
          quantity: "1",
          price: "1",
          fees: "0",
          currency: "EUR",
          fxRate: "1",
        },
      });
      expect(made.statusCode).toBe(201);
    }
    // Cash of both (anna is 1, bruno 2): a transfer and a lock keep accounts from going by mistake.
    for (const owner of [1, 2]) {
      const [a, b] = await ctx.db
        .insertInto("cash_accounts")
        .values([
          { owner_id: owner, name: "A", created_at: "now" },
          { owner_id: owner, name: "B", created_at: "now" },
        ])
        .returning("id")
        .execute();
      if (!a || !b) throw new Error("no accounts");
      await ctx.db
        .insertInto("cash_movements")
        .values({
          owner_id: owner,
          type: "transfer",
          date: "2026-01-05",
          amount: "10",
          account_id: a.id,
          to_account_id: b.id,
          created_at: "now",
          updated_at: "now",
        })
        .execute();
      const goal = await ctx.db
        .insertInto("goals")
        .values({ owner_id: owner, name: "G", target: null, created_at: "now" })
        .returning("id")
        .executeTakeFirstOrThrow();
      await ctx.db
        .insertInto("cash_locks")
        .values({ owner_id: owner, goal_id: goal.id, account_id: b.id, amount: "5" })
        .execute();
    }
    expect((await anna({ method: "DELETE", url: "/api/admin/users/1" })).json()).toEqual({
      error: "own_account",
    });
    expect((await anna({ method: "DELETE", url: "/api/admin/users/2" })).statusCode).toBe(204);
    expect(await me(bruno)).toBe(401);
    for (const table of ["users", "portfolios", "movements", "assets"] as const) {
      expect(await ctx.db.selectFrom(table).selectAll().execute()).toHaveLength(1);
    }
    expect(await ctx.db.selectFrom("cash_accounts").select("owner_id").execute()).toEqual([
      { owner_id: 1 },
      { owner_id: 1 },
    ]);
    for (const table of ["cash_movements", "goals", "cash_locks"] as const) {
      expect(await ctx.db.selectFrom(table).select("owner_id").execute()).toEqual([
        { owner_id: 1 },
      ]);
    }
    expect((await anna({ method: "DELETE", url: "/api/admin/users/2" })).statusCode).toBe(404);
  });

  it("keeps each account's language; null follows the device", async () => {
    const get = async (as: typeof anna) =>
      (await as({ method: "GET", url: "/api/auth/me" })).json();
    expect((await get(bruno)).language).toBeNull();
    const set = await bruno({ method: "PATCH", url: "/api/auth/me", payload: { language: "en" } });
    expect(set.json()).toMatchObject({ displayName: "bruno", language: "en" });
    expect((await get(bruno)).language).toBe("en");
    expect((await get(anna)).language).toBeNull();
    // A rename leaves the language as it is, and the other way round.
    await bruno({ method: "PATCH", url: "/api/auth/me", payload: { displayName: "Bruno B." } });
    expect(await get(bruno)).toMatchObject({ displayName: "Bruno B.", language: "en" });
    const back = await bruno({ method: "PATCH", url: "/api/auth/me", payload: { language: null } });
    expect(back.json()).toMatchObject({ displayName: "Bruno B.", language: null });
    const wrong = await bruno({
      method: "PATCH",
      url: "/api/auth/me",
      payload: { language: "de" },
    });
    expect(wrong.statusCode).toBe(400);
    const signedIn = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { username: "bruno", password: PASSWORD, client: "ios" },
    });
    expect(signedIn.json().user.language).toBeNull();
  });

  it("lets everyone change their own name and password", async () => {
    const other = await login("bruno", PASSWORD);
    expect(other).toBe(200);
    const rename = await bruno({
      method: "PATCH",
      url: "/api/auth/me",
      payload: { displayName: "Bruno B." },
    });
    expect(rename.json()).toMatchObject({ displayName: "Bruno B.", isAdmin: false });
    const change = (current: string, password: string) =>
      bruno({ method: "POST", url: "/api/auth/password", payload: { current, password } });
    expect((await change("sbagliata", NEW)).json()).toEqual({ error: "wrong_password" });
    expect((await change(PASSWORD, "corta")).json()).toEqual({ error: "password_too_short" });
    expect((await change(PASSWORD, NEW)).statusCode).toBe(204);
    expect(await me(bruno)).toBe(200);
    expect(
      await ctx.db.selectFrom("sessions").selectAll().where("user_id", "=", 2).execute(),
    ).toHaveLength(1);
    expect(await login("bruno", NEW)).toBe(200);
    const out = await bruno({ method: "POST", url: "/api/auth/logout-others" });
    expect(out.json()).toEqual({ count: 1 });
    expect(await me(bruno)).toBe(200);
    expect(await me(anna)).toBe(200);
    for (let i = 0; i < 5; i++) await change("sbagliata", NEW);
    expect((await change(NEW, PASSWORD)).statusCode).toBe(429);
  });
});
