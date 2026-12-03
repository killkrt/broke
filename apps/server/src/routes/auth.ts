import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { DUMMY_HASH, verifyPassword } from "../auth/password.ts";
import type { LoginLimiter } from "../auth/rate-limit.ts";
import { createSession, deleteSession, expiry, SESSION_COOKIE } from "../auth/sessions.ts";
import { setPasswordOf, UserError, updateUser } from "../auth/users.ts";
import type { Db } from "../db/database.ts";
import { ApiError } from "./common.ts";

export const User = z
  .object({
    id: z.number().int(),
    username: z.string(),
    displayName: z.string(),
    isAdmin: z.boolean(),
  })
  .meta({ id: "User" });

/** Italian or English (D34); null follows the device. */
export const Language = z.enum(["it", "en"]).nullable();

/** The signed-in user, with what only they see. */
export const CurrentUser = User.extend({ language: Language }).meta({ id: "CurrentUser" });

export const DisplayName = z.string().trim().min(1).max(80);
/** The length is checked with its own error code (password_too_short). */
export const NewPassword = z.string().min(1).max(1024);

const LoginRequest = z
  .object({
    username: z.string().min(1).max(64),
    password: z.string().min(1).max(1024),
    /** web: the session is set as an HttpOnly cookie; ios: the token is returned for the bearer header. */
    client: z.enum(["web", "ios"]).default("web"),
  })
  .meta({ id: "LoginRequest" });

const LoginResponse = z
  .object({
    user: CurrentUser,
    expiresAt: z.iso.datetime(),
    token: z.string().optional().describe("Only for client=ios"),
  })
  .meta({ id: "LoginResponse" });

export function publicAuthRoutes(deps: { db: Db; limiter: LoginLimiter }): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/auth/login",
      {
        schema: {
          operationId: "login",
          tags: ["auth"],
          body: LoginRequest,
          response: { 200: LoginResponse, 401: ApiError, 429: ApiError },
        },
      },
      async (request, reply) => {
        const { username, password, client } = request.body;
        const keys = [`u:${username.trim().toLowerCase()}`, `ip:${request.ip}`];
        const wait = deps.limiter.retryAfter(keys);
        if (wait > 0) {
          reply.header("retry-after", String(wait));
          return reply.code(429).send({ error: "too_many_attempts", details: { seconds: wait } });
        }
        // Count the attempt before the (slow) password check, in the same tick as the limit check:
        // parallel requests cannot all slip past the limit. A success clears it.
        deps.limiter.fail(keys);
        const user = await deps.db
          .selectFrom("users")
          .selectAll()
          .where("username", "=", username.trim())
          .executeTakeFirst();
        const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
        if (!user || !ok) {
          return reply.code(401).send({ error: "invalid_credentials" });
        }
        deps.limiter.succeed(keys);
        const session = await createSession(deps.db, user.id, client);
        if (client === "web") {
          setSessionCookie(request, reply, session.token, session.expiresAt);
        }
        return {
          user: {
            id: user.id,
            username: user.username,
            displayName: user.display_name,
            isAdmin: user.is_admin === 1,
            language: user.language,
          },
          expiresAt: session.expiresAt,
          ...(client === "ios" ? { token: session.token } : {}),
        };
      },
    );
  };
}

function setSessionCookie(
  request: FastifyRequest,
  reply: FastifyReply,
  token: string,
  expiresAt: string,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    // With TRUST_PROXY set, a TLS-terminating proxy's X-Forwarded-Proto counts here.
    secure: request.protocol === "https",
    expires: new Date(expiresAt),
  });
}

export function authRoutes(deps: { db: Db; limiter: LoginLimiter }): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/auth/me",
      {
        schema: {
          operationId: "getCurrentUser",
          tags: ["auth"],
          response: { 200: CurrentUser, 401: ApiError },
        },
      },
      async (request, reply) => {
        const { id, username, displayName, isAdmin, language } = request.auth;
        // The session lasts as long as it is used; the cookie must last with it. Asked at every
        // start of the app, so someone who uses it is never signed out.
        const token = request.cookies[SESSION_COOKIE];
        if (token && !request.headers.authorization) {
          setSessionCookie(request, reply, token, expiry(new Date()));
        }
        return { id, username, displayName, isAdmin, language };
      },
    );

    app.patch(
      "/auth/me",
      {
        schema: {
          operationId: "updateCurrentUser",
          tags: ["auth"],
          summary: "Change one's own name or language; a field left out stays as it is",
          body: z.object({ displayName: DisplayName.optional(), language: Language.optional() }),
          response: { 200: CurrentUser, 400: ApiError, 401: ApiError },
        },
      },
      async (request) => {
        const { id, username, isAdmin } = request.auth;
        const { displayName = request.auth.displayName, language = request.auth.language } =
          request.body;
        await updateUser(deps.db, id, { displayName, language });
        return { id, username, displayName, isAdmin, language };
      },
    );

    app.post(
      "/auth/password",
      {
        schema: {
          operationId: "changePassword",
          summary: "Change one's own password; signs out the other devices",
          tags: ["auth"],
          body: z.object({ current: z.string().min(1).max(1024), password: NewPassword }),
          response: { 204: z.null(), 400: ApiError, 401: ApiError, 429: ApiError },
        },
      },
      async (request, reply) => {
        // Throttled like a login: an open session must not be a way to guess the password.
        const keys = [`p:${request.auth.id}`];
        const wait = deps.limiter.retryAfter(keys);
        if (wait > 0) {
          reply.header("retry-after", String(wait));
          return reply.code(429).send({ error: "too_many_attempts", details: { seconds: wait } });
        }
        deps.limiter.fail(keys);
        const { password_hash } = await deps.db
          .selectFrom("users")
          .select("password_hash")
          .where("id", "=", request.auth.id)
          .executeTakeFirstOrThrow();
        if (!(await verifyPassword(request.body.current, password_hash))) {
          return reply.code(400).send({ error: "wrong_password" });
        }
        deps.limiter.succeed(keys);
        try {
          await setPasswordOf(
            deps.db,
            request.auth.id,
            request.body.password,
            request.auth.sessionId,
          );
        } catch (error) {
          if (!(error instanceof UserError)) throw error;
          return reply.code(400).send({ error: error.code });
        }
        return reply.code(204).send(null);
      },
    );

    app.post(
      "/auth/logout-others",
      {
        schema: {
          operationId: "logoutOthers",
          summary: "Sign out every other device",
          tags: ["auth"],
          response: { 200: z.object({ count: z.number().int() }), 401: ApiError },
        },
      },
      async (request) => {
        const gone = await deps.db
          .deleteFrom("sessions")
          .where("user_id", "=", request.auth.id)
          .where("id", "<>", request.auth.sessionId)
          .returning("id")
          .execute();
        return { count: gone.length };
      },
    );

    app.post(
      "/auth/logout",
      {
        schema: {
          operationId: "logout",
          tags: ["auth"],
          response: { 204: z.null(), 401: ApiError },
        },
      },
      async (request, reply) => {
        await deleteSession(deps.db, request.auth.sessionId);
        reply.clearCookie(SESSION_COOKIE, { path: "/" });
        return reply.code(204).send(null);
      },
    );
  };
}
