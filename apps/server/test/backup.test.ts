import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { createUser } from "../src/auth/users.ts";
import { type BackupInfo, backups, expired } from "../src/backup.ts";
import { type Db, openDatabase } from "../src/db/database.ts";
import { migrateToLatest } from "../src/db/migrate.ts";
import { offlineHttp } from "../src/prices/http.ts";
import { createPrices } from "../src/prices/index.ts";
import { PASSWORD } from "./helpers.ts";

const user = (db: Db, username: string, isAdmin: boolean) =>
  createUser(db, { username, displayName: username, password: PASSWORD, isAdmin });

describe("backup and restore", () => {
  let dir: string;
  let db: Db;
  let now: Date;
  let copies: ReturnType<typeof backups>;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "broke-backup-"));
    db = openDatabase(dir);
    await migrateToLatest(db);
    await user(db, "anna", true);
    now = new Date("2026-11-30T10:00:00.000Z");
    copies = backups({ dataDir: dir, backupDir: path.join(dir, "backups"), now: () => now });
  });
  afterEach(async () => {
    await db.destroy();
    rmSync(dir, { recursive: true, force: true });
  });

  const names = async (d: Db) =>
    (await d.selectFrom("users").select("username").orderBy("id").execute()).map((r) => r.username);

  it("copies a database in use and restores it at the next start, without sessions", async () => {
    await db
      .insertInto("sessions")
      .values({
        user_id: 1,
        token_hash: "x",
        client: "web",
        created_at: "now",
        last_seen_at: "now",
        expires_at: "2099",
      })
      .execute();
    const made = await copies.create();
    expect(made).toMatchObject({ kind: "manual", createdAt: now.toISOString() });
    await user(db, "bruno", false);

    await copies.stage((await copies.get(made.name)).file);
    // Nothing changes until the restart.
    expect(await names(db)).toEqual(["anna", "bruno"]);
    await db.destroy();
    expect(await copies.applyPending()).toBe(true);
    expect(await copies.applyPending()).toBe(false);
    db = openDatabase(dir);
    expect(await names(db)).toEqual(["anna"]);
    expect(await db.selectFrom("sessions").selectAll().execute()).toEqual([]);

    // What was replaced can be had back.
    const replaced = (await copies.list()).find((b) => b.kind === "restore") as BackupInfo;
    await copies.stage((await copies.get(replaced.name)).file);
    await db.destroy();
    await copies.applyPending();
    db = openDatabase(dir);
    expect(await names(db)).toEqual(["anna", "bruno"]);
  });

  it("restores on a machine with no data, and brings an older schema up to date", async () => {
    const made = await copies.create();
    const file = path.join(dir, "old.sqlite");
    writeFileSync(file, readFileSync((await copies.get(made.name)).file));
    const old = new DatabaseSync(file);
    old.exec(
      `drop table asset_class_choices; drop table asset_sectors; drop table asset_mix; drop table risk_free_rates; drop table plan_months; drop table plan_links; drop table plan_securities;
       drop table plan_classes; drop table plans; drop index portfolios_owner_id;
       drop index movements_portfolio_id;
       drop table cash_locks; drop table goals; drop table cash_movements; drop table cash_accounts;
       alter table portfolios drop column position;
       drop table import_presets; drop table import_aliases; drop index movements_import_key;
       alter table movements drop column import_key; alter table users drop column language;
       delete from kysely_migration where name in ('0008_import', '0009_portfolio_position', '0010_cash', '0011_crypto', '0012_user_language', '0013_plans', '0014_risk_free', '0015_composition', '0016_class_choices')`,
    );
    old.close();
    const second = mkdtempSync(path.join(os.tmpdir(), "broke-second-"));
    const there = backups({ dataDir: second, backupDir: path.join(second, "backups") });
    await there.stage(file);
    expect(await there.applyPending()).toBe(true);
    const restored = openDatabase(second);
    expect(await names(restored)).toEqual(["anna"]);
    expect(await restored.selectFrom("import_presets").selectAll().execute()).toEqual([]);
    expect(await restored.selectFrom("cash_accounts").selectAll().execute()).toEqual([]);
    expect(readdirSync(second).filter((n) => n.startsWith("restore"))).toEqual([]);
    await restored.destroy();
    rmSync(second, { recursive: true, force: true });
  });

  it("makes a copy before migrating, only when there is something to migrate", async () => {
    expect(await copies.beforeMigrating()).toBeNull();
    await db
      .deleteFrom("kysely_migration" as never)
      .where("name" as never, "=", "0008_import" as never)
      .execute();
    expect(await copies.beforeMigrating()).toMatchObject({ kind: "upgrade" });
    const empty = backups({ dataDir: path.join(dir, "none"), backupDir: path.join(dir, "none") });
    expect(await empty.beforeMigrating()).toBeNull();
  });

  it("makes one copy a night, also when the server was off at night", async () => {
    now = new Date("2026-11-30T01:30:00.000Z"); // 02:30 in Rome
    expect(await copies.nightly()).toBeNull();
    now = new Date("2026-11-30T02:30:00.000Z");
    expect(await copies.nightly()).toMatchObject({ kind: "auto" });
    now = new Date("2026-11-30T22:30:00.000Z");
    expect(await copies.nightly()).toBeNull();
    now = new Date("2026-12-01T09:00:00.000Z");
    expect(await copies.nightly()).toMatchObject({ kind: "auto" });
  });

  it("keeps seven days and four weeks, and what was made by hand", () => {
    const list: BackupInfo[] = [];
    for (let i = 0; i < 60; i++) {
      const createdAt = new Date(Date.UTC(2026, 10, 30, 3) - i * 86_400_000).toISOString();
      list.push({ name: `auto${i}`, kind: "auto", createdAt, size: 1 });
      list.push({ name: `manual${i}`, kind: "manual", createdAt, size: 1 });
      list.push({ name: `upgrade${i}`, kind: "upgrade", createdAt, size: 1 });
    }
    const gone = new Set(expired(list).map((b) => b.name));
    const kept = list.filter((b) => !gone.has(b.name)).map((b) => b.name);
    expect(kept.filter((n) => n.startsWith("manual"))).toHaveLength(60);
    expect(kept.filter((n) => n.startsWith("upgrade"))).toEqual([
      "upgrade0",
      "upgrade1",
      "upgrade2",
      "upgrade3",
      "upgrade4",
    ]);
    // 30 November 2026 is a Monday: this week, then the Sundays of the three before.
    expect(kept.filter((n) => n.startsWith("auto"))).toEqual([
      "auto0",
      "auto1",
      "auto2",
      "auto3",
      "auto4",
      "auto5",
      "auto6",
      "auto8",
      "auto15",
    ]);
  });

  it("refuses what is not a usable database, leaving nothing behind", async () => {
    const send = (b: Buffer) => copies.upload(Readable.from([b]));
    const good = readFileSync((await copies.get((await copies.create()).name)).file);
    expect(await send(good)).toMatchObject({ kind: "uploaded" });
    await expect(send(Buffer.from("ciao"))).rejects.toMatchObject({ code: "backup_not_database" });
    await expect(send(Buffer.alloc(0))).rejects.toMatchObject({ code: "backup_not_database" });
    const broken = Buffer.from(good);
    broken.fill(0x5a, 4096 * 3, 4096 * 12);
    await expect(send(broken)).rejects.toMatchObject({
      code: expect.stringMatching(/^backup_(corrupt|not_database)$/),
    });
    const edit = (sql: string) => {
      const f = path.join(dir, "edit.sqlite");
      writeFileSync(f, good);
      const d = new DatabaseSync(f);
      d.exec(sql);
      d.exec("pragma journal_mode = delete");
      d.close();
      return readFileSync(f);
    };
    await expect(
      send(edit("insert into kysely_migration (name, timestamp) values ('9999_future', 'x')")),
    ).rejects.toMatchObject({ code: "backup_newer" });
    await expect(send(edit("update users set is_admin = 0"))).rejects.toMatchObject({
      code: "backup_no_admin",
    });
    const left = readdirSync(path.join(dir, "backups"));
    expect(left.every((n) => n.endsWith(".sqlite"))).toBe(true);
    expect(left).toHaveLength(2);
  });

  it("is for administrators, and restarts after the answer", async () => {
    let restarts = 0;
    const prices = createPrices(db, offlineHttp);
    const app = await buildApp({
      db,
      version: "test",
      prices,
      backups: copies,
      restart: () => {
        restarts++;
      },
    });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}/api`;
    await user(db, "bruno", false);
    const as = async (username: string) => {
      const r = await fetch(`${base}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: PASSWORD, client: "ios" }),
      });
      const { token } = (await r.json()) as { token: string };
      return (url: string, init: RequestInit = {}) =>
        fetch(`${base}${url}`, {
          ...init,
          headers: { authorization: `Bearer ${token}`, ...init.headers },
        });
    };
    const anna = await as("anna");
    const bruno = await as("bruno");
    const calls: [string, string][] = [
      ["GET", "/admin/backups"],
      ["POST", "/admin/backups"],
      ["POST", "/admin/backups/upload"],
      ["GET", "/admin/backups/x/file"],
      ["DELETE", "/admin/backups/x"],
      ["POST", "/admin/backups/x/restore"],
    ];
    for (const [method, url] of calls) {
      expect((await bruno(url, { method })).status).toBe(403);
      expect((await fetch(`${base}${url}`, { method })).status).toBe(401);
    }
    const made = (await (await anna("/admin/backups", { method: "POST" })).json()) as BackupInfo;
    const file = await anna(`/admin/backups/${made.name}/file`);
    expect(file.headers.get("content-disposition")).toContain(made.name);
    const bytes = await file.arrayBuffer();
    expect(bytes.byteLength).toBe(made.size);
    const up = await anna("/admin/backups/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: bytes,
    });
    expect(up.status).toBe(201);
    for (const bad of ["..%2F..%2Fbroke.sqlite", "broke.sqlite"]) {
      expect((await anna(`/admin/backups/${bad}/file`)).status).toBe(404);
      expect((await anna(`/admin/backups/${bad}`, { method: "DELETE" })).status).toBe(404);
    }
    const restore = await anna(`/admin/backups/${made.name}/restore`, { method: "POST" });
    expect(restore.status).toBe(202);
    await new Promise((r) => setTimeout(r, 300));
    expect(restarts).toBe(1);
    expect((await anna(`/admin/backups/${made.name}`, { method: "DELETE" })).status).toBe(204);
    await prices.service.stop();
    await app.close();
  });
});
