import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/password.ts";
import { LoginLimiter } from "../src/auth/rate-limit.ts";
import { createUser, setPassword } from "../src/auth/users.ts";
import { PASSWORD, setup, type TestContext } from "./helpers.ts";

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const hash = await hashPassword("segreto lungo");
    expect(hash).toMatch(/^scrypt\$/);
    expect(await verifyPassword("segreto lungo", hash)).toBe(true);
    expect(await verifyPassword("segreto lungO", hash)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});

describe("login and sessions", () => {
  let ctx: TestContext;

  beforeEach(async () => {
    ctx = await setup();
    await createUser(ctx.db, {
      username: "anna",
      displayName: "Anna",
      password: PASSWORD,
      isAdmin: true,
    });
  });

  afterEach(() => ctx.close());

  const login = (body: object) =>
    ctx.app.inject({ method: "POST", url: "/api/auth/login", payload: body });

  it("web login sets an HttpOnly SameSite=Strict cookie and no token in the body", async () => {
    const res = await login({ username: "Anna", password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json().token).toBeUndefined();
    expect(res.json().user).toEqual({
      id: 1,
      username: "anna",
      displayName: "Anna",
      isAdmin: true,
      language: null,
    });
    const cookie = res.cookies.find((c) => c.name === "broke_session");
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("Strict");
    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { broke_session: cookie?.value ?? "" },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().username).toBe("anna");
    // The cookie lasts as long as the session, which lasts while it is used.
    const again = me.cookies.find((c) => c.name === "broke_session");
    expect(again?.value).toBe(cookie?.value);
    expect(again?.httpOnly).toBe(true);
    expect(again?.sameSite).toBe("Strict");
    expect(again?.expires?.getTime()).toBeGreaterThanOrEqual(cookie?.expires?.getTime() ?? 0);
    const refused = await ctx.app.inject({
      method: "GET",
      url: "/api/auth/me",
      cookies: { broke_session: "x" },
    });
    expect(refused.cookies).toEqual([]);
  });

  it("ios login returns a bearer token on the same sessions; logout revokes it", async () => {
    const res = await login({ username: "anna", password: PASSWORD, client: "ios" });
    const token = res.json().token as string;
    const headers = { authorization: `Bearer ${token}` };
    expect((await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers })).statusCode).toBe(
      200,
    );
    const out = await ctx.app.inject({ method: "POST", url: "/api/auth/logout", headers });
    expect(out.statusCode).toBe(204);
    expect((await ctx.app.inject({ method: "GET", url: "/api/auth/me", headers })).statusCode).toBe(
      401,
    );
    const rows = await ctx.db.selectFrom("sessions").selectAll().execute();
    expect(rows).toEqual([]);
  });

  it("stores only the hash of the token", async () => {
    const res = await login({ username: "anna", password: PASSWORD, client: "ios" });
    const row = await ctx.db.selectFrom("sessions").selectAll().executeTakeFirstOrThrow();
    expect(row.token_hash).not.toContain(res.json().token);
  });

  it("refuses wrong passwords, unknown users and missing sessions with the same answer", async () => {
    const wrong = await login({ username: "anna", password: "nope" });
    const unknown = await login({ username: "bruno", password: "nope" });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    expect((await ctx.app.inject({ method: "GET", url: "/api/auth/me" })).json()).toEqual({
      error: "unauthenticated",
    });
  });

  it("changing the password signs out every session", async () => {
    const res = await login({ username: "anna", password: PASSWORD, client: "ios" });
    await setPassword(ctx.db, "anna", "un'altra password");
    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${res.json().token}` },
    });
    expect(me.statusCode).toBe(401);
  });

  it("expired sessions are refused", async () => {
    const res = await login({ username: "anna", password: PASSWORD, client: "ios" });
    await ctx.db.updateTable("sessions").set({ expires_at: "2000-01-01T00:00:00.000Z" }).execute();
    const me = await ctx.app.inject({
      method: "GET",
      url: "/api/auth/me",
      headers: { authorization: `Bearer ${res.json().token}` },
    });
    expect(me.statusCode).toBe(401);
  });

  it("rate limits repeated failures, even with the right password", async () => {
    for (let i = 0; i < 5; i++) {
      expect((await login({ username: "anna", password: "nope" })).statusCode).toBe(401);
    }
    const blocked = await login({ username: "anna", password: PASSWORD });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error).toBe("too_many_attempts");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  });
});

describe("LoginLimiter", () => {
  it("lets attempts through again after the window", () => {
    let now = 0;
    const limiter = new LoginLimiter(() => now);
    for (let i = 0; i < 5; i++) limiter.fail(["k"]);
    expect(limiter.retryAfter(["k"])).toBe(900);
    now = 15 * 60 * 1000 + 1;
    expect(limiter.retryAfter(["k"])).toBe(0);
  });
});

describe("users", () => {
  let ctx: TestContext;
  beforeEach(async () => {
    ctx = await setup();
  });
  afterEach(() => ctx.close());

  it("rejects short passwords and duplicate usernames", async () => {
    const base = { username: "anna", displayName: "", isAdmin: false };
    await expect(createUser(ctx.db, { ...base, password: "short" })).rejects.toThrow(/at least/);
    await createUser(ctx.db, { ...base, password: PASSWORD });
    await expect(
      createUser(ctx.db, { ...base, username: "ANNA", password: PASSWORD }),
    ).rejects.toThrow(/exists/);
  });
});
