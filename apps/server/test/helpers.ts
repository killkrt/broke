import path from "node:path";
import type { FastifyInstance, InjectOptions } from "fastify";
import { buildApp } from "../src/app.ts";
import { LoginLimiter } from "../src/auth/rate-limit.ts";
import { createUser } from "../src/auth/users.ts";
import { type Db, openDatabase } from "../src/db/database.ts";
import { migrateToLatest } from "../src/db/migrate.ts";
import { fixtureHttp } from "../src/prices/http.ts";
import { createPrices, type Prices } from "../src/prices/index.ts";
import { RECORDED_AT } from "./price-scenarios.ts";

export const FIXTURES = path.resolve(import.meta.dirname, "fixtures", "prices");

export interface TestContext {
  db: Db;
  app: FastifyInstance;
  prices: Prices;
  close: () => Promise<void>;
}

export async function setup(
  extra: Partial<Parameters<typeof buildApp>[0]> = {},
): Promise<TestContext> {
  const db = openDatabase(":memory:");
  await migrateToLatest(db);
  const prices = createPrices(db, fixtureHttp(FIXTURES), { now: () => RECORDED_AT });
  const app = await buildApp({
    db,
    version: "test",
    limiter: new LoginLimiter(),
    prices,
    ...extra,
  });
  return {
    db,
    app,
    prices,
    close: async () => {
      await prices.service.stop();
      await app.close();
      await db.destroy();
    },
  };
}

export const PASSWORD = "correct horse battery";

/** Creates a user and returns a function that sends requests as that user (bearer token). */
export async function userAgent(ctx: TestContext, username: string, isAdmin = false) {
  await createUser(ctx.db, { username, displayName: username, password: PASSWORD, isAdmin });
  const res = await ctx.app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { username, password: PASSWORD, client: "ios" },
  });
  const token = res.json().token as string;
  return (opts: InjectOptions) =>
    ctx.app.inject({
      ...opts,
      headers: { ...(opts.headers ?? {}), authorization: `Bearer ${token}` },
    });
}
