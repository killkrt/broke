import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/database.ts";
import { latestMigration } from "../db/migrate.ts";

export const SystemStatus = z
  .object({
    app: z.literal("broke"),
    version: z.string(),
    serverTime: z.iso.datetime(),
    database: z.object({
      createdAt: z.iso.datetime(),
      schemaVersion: z.string(),
    }),
  })
  .meta({ id: "SystemStatus" });

export function systemRoutes(deps: { db: Db; version: string }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/system/status",
      {
        schema: {
          operationId: "getSystemStatus",
          summary: "Server and database status",
          tags: ["system"],
          response: { 200: SystemStatus },
        },
      },
      async () => {
        const row = await deps.db
          .selectFrom("meta")
          .select("value")
          .where("key", "=", "created_at")
          .executeTakeFirstOrThrow();
        return {
          app: "broke" as const,
          version: deps.version,
          serverTime: new Date().toISOString(),
          database: { createdAt: row.value, schemaVersion: latestMigration },
        };
      },
    );
  };
}
