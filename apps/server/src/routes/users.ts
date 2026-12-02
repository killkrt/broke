import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { createUser, deleteUser, setPasswordOf, UserError, updateUser } from "../auth/users.ts";
import type { Db } from "../db/database.ts";
import { DisplayName, NewPassword, User } from "./auth.ts";
import { ApiError, Id } from "./common.ts";

const Account = User.extend({
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime().nullable(),
  movementCount: z.number().int(),
}).meta({ id: "Account" });

const Params = z.object({ id: Id });

const STATUS: Record<UserError["code"], 400 | 404 | 409> = {
  username_invalid: 400,
  password_too_short: 400,
  user_not_found: 404,
  username_taken: 409,
  last_admin: 409,
};

/** The accounts of the server; registered for administrators only. */
export function userRoutes(deps: { db: Db }): FastifyPluginAsyncZod {
  const { db } = deps;

  async function accounts(id?: number) {
    let q = db
      .selectFrom("users")
      .select((eb) => [
        "users.id",
        "users.username",
        "users.display_name",
        "users.is_admin",
        "users.created_at",
        eb
          .selectFrom("sessions")
          .select((s) => s.fn.max("sessions.last_seen_at").as("at"))
          .whereRef("sessions.user_id", "=", "users.id")
          .as("last_seen_at"),
        eb
          .selectFrom("movements")
          .innerJoin("portfolios", "portfolios.id", "movements.portfolio_id")
          .select((s) => s.fn.countAll<number>().as("n"))
          .whereRef("portfolios.owner_id", "=", "users.id")
          .as("movement_count"),
      ])
      .orderBy("users.id");
    if (id !== undefined) q = q.where("users.id", "=", id);
    return (await q.execute()).map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      isAdmin: r.is_admin === 1,
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at,
      movementCount: r.movement_count ?? 0,
    }));
  }

  async function account(id: number) {
    const [found] = await accounts(id);
    if (!found) throw new UserError("user_not_found", "No such user");
    return found;
  }

  async function refusable<T>(reply: FastifyReply, job: () => Promise<T>) {
    try {
      return await job();
    } catch (error) {
      if (!(error instanceof UserError)) throw error;
      return reply.code(STATUS[error.code]).send({ error: error.code }) as never;
    }
  }

  const errors = { 400: ApiError, 401: ApiError, 403: ApiError, 404: ApiError, 409: ApiError };

  return async (app) => {
    app.get(
      "/admin/users",
      {
        schema: {
          operationId: "listAccounts",
          tags: ["admin"],
          response: { 200: z.array(Account), 401: ApiError, 403: ApiError },
        },
      },
      async () => accounts(),
    );

    app.post(
      "/admin/users",
      {
        schema: {
          operationId: "createAccount",
          tags: ["admin"],
          body: z.object({
            username: z.string().trim().min(1).max(64),
            displayName: DisplayName,
            password: NewPassword,
            isAdmin: z.boolean().default(false),
          }),
          response: { 201: Account, ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () =>
          reply.code(201).send(await account(await createUser(db, request.body))),
        ),
    );

    app.patch(
      "/admin/users/:id",
      {
        schema: {
          operationId: "updateAccount",
          tags: ["admin"],
          params: Params,
          body: z
            .object({ displayName: DisplayName, isAdmin: z.boolean() })
            .partial()
            .refine((b) => Object.values(b).some((v) => v !== undefined), "nothing to change"),
          response: { 200: Account, ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () => {
          await updateUser(db, request.params.id, request.body);
          return account(request.params.id);
        }),
    );

    app.post(
      "/admin/users/:id/password",
      {
        schema: {
          operationId: "resetAccountPassword",
          summary: "Set someone else's password; signs out their devices",
          tags: ["admin"],
          params: Params,
          body: z.object({ password: NewPassword }),
          response: { 204: z.null(), ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () => {
          // One's own needs the current password (POST /auth/password).
          if (request.params.id === request.auth.id) {
            return reply.code(409).send({ error: "own_account" });
          }
          await setPasswordOf(db, request.params.id, request.body.password);
          return reply.code(204).send(null);
        }),
    );

    app.delete(
      "/admin/users/:id",
      {
        schema: {
          operationId: "deleteAccount",
          summary: "Delete an account with its portfolios and movements",
          tags: ["admin"],
          params: Params,
          response: { 204: z.null(), ...errors },
        },
      },
      async (request, reply) =>
        refusable(reply, async () => {
          if (request.params.id === request.auth.id) {
            return reply.code(409).send({ error: "own_account" });
          }
          await deleteUser(db, request.params.id);
          return reply.code(204).send(null);
        }),
    );
  };
}
