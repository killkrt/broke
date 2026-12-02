import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setup, type TestContext } from "./helpers.ts";

/** What the built web app needs from the server to be installed (M6). */
describe("web app files", () => {
  const webDist = mkdtempSync(path.join(tmpdir(), "broke-web-"));
  let ctx: TestContext;

  beforeAll(async () => {
    mkdirSync(path.join(webDist, "assets"));
    for (const file of ["index.html", "sw.js", "manifest.webmanifest", "assets/index-abc.js"]) {
      writeFileSync(path.join(webDist, file), "{}");
    }
    ctx = await setup({ webDist });
  });

  afterAll(async () => {
    await ctx.close();
    rmSync(webDist, { recursive: true });
  });

  it.each([
    ["/", "text/html", "no-cache"],
    ["/movimenti/nuovo", "text/html", "no-cache"],
    ["/manifest.webmanifest", "application/manifest+json", "no-cache"],
    ["/sw.js", "application/javascript", "no-cache"],
    ["/assets/index-abc.js", "application/javascript", "public, max-age=31536000, immutable"],
  ])("%s is %s, %s", async (url, type, cache) => {
    const { statusCode, headers } = await ctx.app.inject({ method: "GET", url });
    expect(statusCode).toBe(200);
    expect(headers["content-type"]).toContain(type);
    expect(headers["cache-control"]).toBe(cache);
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
  });

  it("a file that is not there is an error, not the page", async () => {
    for (const url of ["/assets/index-old.js", "/sw-old.js"]) {
      expect((await ctx.app.inject({ method: "GET", url })).statusCode).toBe(404);
    }
  });
});
