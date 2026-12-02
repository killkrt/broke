import { describe, expect, it } from "vitest";
import { createUser } from "../src/auth/users.ts";
import { loadConfig } from "../src/config.ts";
import { PASSWORD, setup } from "./helpers.ts";

describe("reverse proxy", () => {
  it("reads TRUST_PROXY as everyone, no one or a list of addresses", () => {
    const of = (value?: string) => loadConfig({ TRUST_PROXY: value }).trustProxy;
    expect([of("1"), of("true")]).toEqual([true, true]);
    expect([of(undefined), of(""), of("0"), of("false")]).toEqual([false, false, false, false]);
    expect(of("192.168.1.40")).toBe("192.168.1.40");
  });

  it("with an address, takes https and the client's address only from that proxy", async () => {
    const ctx = await setup({ trustProxy: "192.168.1.40" });
    await createUser(ctx.db, {
      username: "anna",
      displayName: "Anna",
      password: PASSWORD,
      isAdmin: true,
    });
    const login = (remoteAddress: string, forwardedFor: string, username = "anna") =>
      ctx.app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress,
        headers: { "x-forwarded-proto": "https", "x-forwarded-for": forwardedFor },
        payload: { username, password: username === "anna" ? PASSWORD : "wrong" },
      });
    const secure = async (from: string) =>
      (await login(from, "192.168.1.7")).cookies.find((c) => c.name === "broke_session")?.secure ??
      false;
    expect(await secure("192.168.1.40")).toBe(true);
    expect(await secure("192.168.1.99")).toBe(false);

    // Around the proxy, a made-up address does not escape the limit per address.
    const direct: number[] = [];
    for (let i = 0; i < 21; i++) {
      direct.push((await login("192.168.1.99", `10.0.0.${i}`, `nobody${i}`)).statusCode);
    }
    expect(direct.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(direct[20]).toBe(429);
    // Through it, different clients are counted apart.
    for (let i = 0; i < 21; i++) {
      const res = await login("192.168.1.40", `10.0.1.${i}`, `noone${i}`);
      expect(res.statusCode).toBe(401);
    }
    await ctx.close();
  });
});
