import path from "node:path";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import fastifySwagger from "@fastify/swagger";
import Fastify, { type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { requireAdmin } from "./auth/admin.ts";
import { requireAuth } from "./auth/plugin.ts";
import { LoginLimiter } from "./auth/rate-limit.ts";
import type { Backups } from "./backup.ts";
import type { Db } from "./db/database.ts";
import { seriesCache } from "./performance.ts";
import type { Prices } from "./prices/index.ts";
import { allocationRoutes } from "./routes/allocation.ts";
import { assetRoutes } from "./routes/assets.ts";
import { authRoutes, publicAuthRoutes } from "./routes/auth.ts";
import { backupRoutes } from "./routes/backups.ts";
import { benchmarkRoutes } from "./routes/benchmark.ts";
import { calendarRoutes } from "./routes/calendar.ts";
import { cashRoutes } from "./routes/cash.ts";
import { fxRoutes } from "./routes/fx.ts";
import { importRoutes } from "./routes/import.ts";
import { manualPriceRoutes } from "./routes/manual-prices.ts";
import { movementRoutes } from "./routes/movements.ts";
import { overviewRoutes } from "./routes/overview.ts";
import { performanceRoutes } from "./routes/performance.ts";
import { planRoutes } from "./routes/plans.ts";
import { portfolioRoutes } from "./routes/portfolios.ts";
import { positionRoutes } from "./routes/positions.ts";
import { priceRoutes } from "./routes/prices.ts";
import { statisticsRoutes } from "./routes/statistics.ts";
import { systemRoutes } from "./routes/system.ts";
import { taxRoutes } from "./routes/taxes.ts";
import { userRoutes } from "./routes/users.ts";
import { securityHeaders } from "./security.ts";

export interface AppOptions {
  readonly db: Db;
  readonly version: string;
  readonly webDist?: string | null;
  readonly logger?: boolean;
  readonly limiter?: LoginLimiter;
  readonly prices: Prices;
  readonly trustProxy?: boolean | string;
  readonly backups?: Backups;
  /** Starts the server again on a restored database. */
  readonly restart?: () => void;
  /** The clock of the performance series; tests freeze it. */
  readonly now?: () => Date;
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  // Every error leaves as { error: code, details? } (common.ts ApiError); clients translate the code.
  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issue = error.validation[0];
      const field = issue?.instancePath.replace(/^\//, "").replaceAll("/", ".") ?? "";
      return reply.code(400).send({ error: "validation", details: { field } });
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      request.log.error(error);
      return reply.code(500).send({ error: "server_error" });
    }
    return reply
      .code(status)
      .send({ error: (error as { code?: string }).code?.toLowerCase() ?? "request_failed" });
  });

  securityHeaders(app);
  await app.register(fastifyCookie);
  await app.register(fastifySwagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "broke API", version: "0" },
      components: {
        securitySchemes: {
          cookie: { type: "apiKey", in: "cookie", name: "broke_session" },
          bearer: { type: "http", scheme: "bearer" },
        },
      },
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });

  await app.register(
    async (api) => {
      const { db } = options;
      await api.register(systemRoutes({ db, version: options.version }));
      const limiter = options.limiter ?? new LoginLimiter();
      await api.register(publicAuthRoutes({ db, limiter }));
      // Everything below requires a session.
      await api.register(async (scope) => {
        requireAuth(scope, db, () => options.prices.service.markPoll());
        await scope.register(authRoutes({ db, limiter }));
        await scope.register(portfolioRoutes({ db }));
        await scope.register(priceRoutes({ db, prices: options.prices }));
        await scope.register(assetRoutes({ db, prices: options.prices }));
        const clock = options.now ? { now: options.now } : {};
        await scope.register(movementRoutes({ db, ...clock }));
        await scope.register(importRoutes({ db, prices: options.prices, ...clock }));
        await scope.register(planRoutes({ db, ...clock }));
        await scope.register(fxRoutes({ db, prices: options.prices }));
        await scope.register(overviewRoutes({ db }));
        await scope.register(allocationRoutes({ db }));
        await scope.register(calendarRoutes({ db, ...(options.now ? { now: options.now } : {}) }));
        await scope.register(benchmarkRoutes({ db, prices: options.prices }));
        const series = seriesCache(db, options.now);
        await scope.register(performanceRoutes({ db, prices: options.prices, series }));
        await scope.register(statisticsRoutes({ db, series }));
        await scope.register(positionRoutes({ db, series }));
        await scope.register(taxRoutes({ db }));
        await scope.register(cashRoutes({ db, series, ...clock }));
        await scope.register(manualPriceRoutes({ db }));
        await scope.register(async (admin) => {
          requireAdmin(admin);
          await admin.register(userRoutes({ db }));
          await admin.register(
            backupRoutes({
              backups: options.backups ?? null,
              restart: options.restart ?? (() => {}),
            }),
          );
        });
      });
      api.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "not_found" }));
    },
    { prefix: "/api" },
  );

  const webDist = options.webDist;
  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      wildcard: false,
      cacheControl: false,
      // Built files carry a hash in their name; the page that names them is always asked for.
      setHeaders: (reply, file) => {
        const hashed = file.startsWith(path.join(webDist, "assets") + path.sep);
        reply.header("cache-control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const pathname = (request.url.split("?")[0] ?? "").toLowerCase();
    const isApi = pathname === "/api" || pathname.startsWith("/api/");
    const lastSegment = pathname.split("/").at(-1) ?? "";
    // Single-page app: page routes get index.html; missing files (e.g. stale hashed assets) get 404.
    if (
      webDist &&
      !isApi &&
      !lastSegment.includes(".") &&
      ["GET", "HEAD"].includes(request.method)
    ) {
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: "not_found" });
  });

  return app;
}
