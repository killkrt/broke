import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { type Db, openDatabase } from "../src/db/database.ts";
import { latestMigration, migrateToLatest } from "../src/db/migrate.ts";
import { offlineHttp } from "../src/prices/http.ts";
import { createPrices } from "../src/prices/index.ts";

describe("GET /api/system/status", () => {
  let db: Db;
  let app: FastifyInstance;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await migrateToLatest(db);
    app = await buildApp({ db, version: "1.2.3", prices: createPrices(db, offlineHttp) });
  });

  afterEach(async () => {
    await app.close();
    await db.destroy();
  });

  it("answers with the security headers, errors included", async () => {
    for (const url of ["/api/system/status", "/api/none", "/api/movements"]) {
      const { headers } = await app.inject({ method: "GET", url });
      expect(headers["content-security-policy"]).toContain("default-src 'self'");
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["cache-control"]).toBe("no-store");
    }
  });

  it("reports version and database state", async () => {
    const res = await app.inject({ method: "GET", url: "/api/system/status" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.app).toBe("broke");
    expect(body.version).toBe("1.2.3");
    expect(body.database.schemaVersion).toBe(latestMigration);
    expect(Number.isNaN(Date.parse(body.database.createdAt))).toBe(false);
  });

  it("migrations are idempotent", async () => {
    await migrateToLatest(db);
    const res = await app.inject({ method: "GET", url: "/api/system/status" });
    expect(res.statusCode).toBe(200);
  });

  it("returns 404 JSON for unknown API routes", async () => {
    const res = await app.inject({ method: "GET", url: "/api/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "not_found" });
  });
});
