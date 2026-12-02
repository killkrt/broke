import { createReadStream } from "node:fs";
import type { Readable } from "node:stream";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { BACKUP_KINDS, BackupError, type Backups } from "../backup.ts";
import { ApiError } from "./common.ts";

const Backup = z
  .object({
    name: z.string(),
    kind: z.enum(BACKUP_KINDS),
    createdAt: z.iso.datetime(),
    size: z.number().int().describe("Bytes"),
  })
  .meta({ id: "Backup" });

const RESTART_AFTER_MS = 200;
/** An upload that stops sending is dropped. */
const STALL_MS = 60_000;

const Params = z.object({ name: z.string().max(100) });

const STATUS: Partial<Record<string, 400 | 404 | 413>> = {
  backup_not_found: 404,
  backup_too_big: 413,
};

/** Copies of the whole server; registered for administrators only. */
export function backupRoutes(deps: {
  backups: Backups | null;
  /** Stops the server and starts it again in this process, on the restored database. */
  restart: () => void;
}): FastifyPluginAsyncZod {
  return async (app) => {
    // An uploaded file goes straight to disk.
    app.addContentTypeParser("application/octet-stream", (_request, payload, done) => {
      done(null, payload);
    });

    const errors = { 401: ApiError, 403: ApiError, 503: ApiError };

    function need(): Backups {
      if (!deps.backups) throw Object.assign(new Error("no backups"), { statusCode: 503 });
      return deps.backups;
    }

    async function refusable<T>(reply: FastifyReply, job: () => Promise<T>) {
      try {
        return await job();
      } catch (error) {
        if (!(error instanceof BackupError)) throw error;
        return reply.code(STATUS[error.code] ?? 400).send({ error: error.code }) as never;
      }
    }

    app.get(
      "/admin/backups",
      {
        schema: {
          operationId: "listBackups",
          tags: ["admin"],
          response: { 200: z.array(Backup), ...errors },
        },
      },
      async () => need().list(),
    );

    app.post(
      "/admin/backups",
      {
        schema: {
          operationId: "createBackup",
          tags: ["admin"],
          response: { 201: Backup, ...errors },
        },
      },
      async (_request, reply) => reply.code(201).send(await need().create()),
    );

    app.post(
      "/admin/backups/upload",
      {
        schema: {
          operationId: "uploadBackup",
          summary: "Bring a copy from elsewhere (application/octet-stream); checked, not restored",
          tags: ["admin"],
          response: { 201: Backup, 400: ApiError, 413: ApiError, 415: ApiError, ...errors },
        },
      },
      async (request, reply) => {
        const body = request.body as Readable | undefined | null;
        if (!body || typeof body.pipe !== "function") {
          return reply.code(400).send({ error: "backup_not_database" });
        }
        request.raw.setTimeout(STALL_MS, () => request.raw.destroy());
        return refusable(reply, async () => reply.code(201).send(await need().upload(body)));
      },
    );

    app.get(
      "/admin/backups/:name/file",
      {
        schema: {
          operationId: "downloadBackup",
          tags: ["admin"],
          params: Params,
          response: { 404: ApiError, ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () => {
          const b = await need().get(request.params.name);
          return reply
            .header("content-disposition", `attachment; filename="${b.name}"`)
            .header("content-length", b.size)
            .header("cache-control", "no-store")
            .type("application/vnd.sqlite3")
            .send(createReadStream(b.file) as never);
        }),
    );

    app.delete(
      "/admin/backups/:name",
      {
        schema: {
          operationId: "deleteBackup",
          tags: ["admin"],
          params: Params,
          response: { 204: z.null(), 404: ApiError, ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () => {
          await need().remove(request.params.name);
          return reply.code(204).send(null);
        }),
    );

    app.post(
      "/admin/backups/:name/restore",
      {
        schema: {
          operationId: "restoreBackup",
          summary:
            "Replace all data with the copy; the server restarts and everyone signs in again",
          tags: ["admin"],
          params: Params,
          response: { 202: z.null(), 400: ApiError, 404: ApiError, ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () => {
          const { file } = await need().get(request.params.name);
          await need().stage(file);
          // Once the answer has left, also when the client is gone: a prepared restore must not wait
          // for some later restart.
          setTimeout(deps.restart, RESTART_AFTER_MS);
          return reply.code(202).send(null);
        }),
    );
  };
}
