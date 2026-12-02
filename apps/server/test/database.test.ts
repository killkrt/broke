import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { type Db, openDatabase } from "../src/db/database.ts";
import { migrateToLatest } from "../src/db/migrate.ts";
import { offlineHttp } from "../src/prices/http.ts";
import { createPrices } from "../src/prices/index.ts";

describe("database", () => {
  let db: Db;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("rolls back every pending migration when one fails", async () => {
    const ok: Migration = {
      up: async (k: Kysely<unknown>) => {
        await k.schema.createTable("first").addColumn("id", "integer").execute();
      },
    };
    const failing: Migration = {
      up: async (k: Kysely<unknown>) => {
        await k.schema.createTable("second").addColumn("id", "integer").execute();
        await sql`insert into nope values (1)`.execute(k);
      },
    };
    await expect(migrateToLatest(db, { "0001_a": ok, "0002_b": failing })).rejects.toThrow(
      /Migration failed/,
    );
    const tables = await sql<{
      name: string;
    }>`select name from sqlite_master where type = 'table' and name in ('first', 'second')`.execute(
      db,
    );
    expect(tables.rows).toEqual([]);
    // After fixing the migration, a retry succeeds.
    await migrateToLatest(db, { "0001_a": ok });
  });

  it("binds booleans as integers and rejects values SQLite cannot store", async () => {
    await sql`create table t (b integer)`.execute(db);
    await sql`insert into t (b) values (${true}), (${false})`.execute(db);
    const rows = await sql<{ b: number }>`select b from t order by b`.execute(db);
    expect(rows.rows.map((r) => r.b)).toEqual([0, 1]);
    await expect(sql`insert into t (b) values (${new Date()})`.execute(db)).rejects.toThrow(
      /Cannot bind object/,
    );
  });

  it("explains an unwritable data directory", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "broke-")), "a-file");
    writeFileSync(file, "");
    expect(() => openDatabase(path.join(file, "data"))).toThrow(/not writable/);
  });
});

describe("web app serving", () => {
  let db: Db;
  let webDist: string;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await migrateToLatest(db);
    webDist = mkdtempSync(path.join(tmpdir(), "broke-web-"));
    writeFileSync(path.join(webDist, "index.html"), "<!doctype html><title>broke</title>");
    writeFileSync(path.join(webDist, "app.js"), "console.log(1)");
  });

  afterEach(async () => {
    await db.destroy();
  });

  it("serves files, falls back to index.html for page routes, 404s for the rest", async () => {
    const app = await buildApp({
      db,
      version: "t",
      webDist,
      prices: createPrices(db, offlineHttp),
    });
    const get = (url: string, method: "GET" | "HEAD" = "GET") => app.inject({ method, url });
    expect((await get("/app.js")).statusCode).toBe(200);
    const page = await get("/portafoglio/lungo?x=1");
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toMatch(/text\/html/);
    expect((await get("/portafoglio", "HEAD")).statusCode).toBe(200);
    for (const url of ["/assets/old-123.js", "/api", "/API/x", "/api/nope"]) {
      const res = await get(url);
      expect(res.statusCode, url).toBe(404);
      expect(res.json(), url).toEqual({ error: "not_found" });
    }
    await app.close();
  });
});
