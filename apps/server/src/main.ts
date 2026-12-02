import { buildApp } from "./app.ts";
import { backups } from "./backup.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { migrateToLatest } from "./db/migrate.ts";
import { realHttp } from "./prices/http.ts";
import { createPrices } from "./prices/index.ts";
import { syncAllRedemptions } from "./redemptions.ts";

const config = loadConfig();
const copies = backups(config);
const HOUR = 60 * 60_000;
const CLOSE_AFTER_MS = 5_000;

interface Running {
  stop: () => Promise<void>;
}

async function start(): Promise<Running> {
  const restored = await copies.applyPending();
  const safety = await copies.beforeMigrating();
  const db = openDatabase(config.dataDir);
  await migrateToLatest(db);

  // The service logs through the server it is part of.
  const log: { current: Awaited<ReturnType<typeof buildApp>>["log"] | null } = { current: null };
  const prices = createPrices(db, realHttp(), {
    log: {
      info: (obj, msg) => log.current?.info(obj, msg),
      warn: (obj, msg) => log.current?.warn(obj, msg),
    },
  });
  const app = await buildApp({
    db,
    version: config.version,
    webDist: config.webDist,
    trustProxy: config.trustProxy,
    logger: true,
    prices,
    backups: copies,
    restart,
  });
  log.current = app.log;
  if (restored) app.log.info("database restored from a backup");
  if (safety) app.log.info({ name: safety.name }, "backup made before migrating");

  await app.listen({ port: config.port, host: config.host });
  prices.service.start();

  // Bond redemptions on maturity (domain.md): at startup, then hourly so a new day is picked up.
  const hourly = async () => {
    await syncAllRedemptions(db).catch((error: unknown) =>
      app.log.error({ err: error }, "redemption sync failed"),
    );
    await copies
      .nightly()
      .catch((error: unknown) => app.log.error({ err: error }, "backup failed"));
  };
  let job = hourly();
  const timer = setInterval(() => {
    job = hourly();
  }, HOUR);
  timer.unref();

  return {
    stop: async () => {
      clearInterval(timer);
      await prices.service.stop();
      // A client that stopped reading a download must not keep the server closed.
      const cut = setTimeout(() => app.server.closeAllConnections(), CLOSE_AFTER_MS);
      await app.close();
      clearTimeout(cut);
      await job;
      await db.destroy();
    },
  };
}

let running = start();

function restart(): void {
  running = running.then(async (r) => {
    await r.stop();
    return start();
  });
  running.catch(fatal);
}

function fatal(error: unknown): void {
  console.error(error);
  process.exit(1);
}

const shutdown = async (): Promise<void> => {
  await (await running).stop();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown().catch(fatal));
process.on("SIGINT", () => void shutdown().catch(fatal));
running.catch(fatal);
