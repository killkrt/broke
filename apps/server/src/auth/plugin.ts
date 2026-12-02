import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../db/database.ts";
import { type AuthUser, resolveSession, SESSION_COOKIE } from "./sessions.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** The signed-in user. Set on every route registered through `requireAuth`. */
    auth: AuthUser;
  }
}

function tokenOf(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || null;
  return request.cookies[SESSION_COOKIE] ?? null;
}

/**
 * Every route registered on `scope` after this call requires a session. The owner of every query is
 * `request.auth.id` (guardrail 6); it is never read from the request body or path.
 */
export function requireAuth(
  scope: FastifyInstance,
  db: Db,
  onActivity: () => void = () => {},
): void {
  scope.decorateRequest("auth", null as unknown as AuthUser);
  scope.addHook("onRequest", async (request, reply) => {
    const token = tokenOf(request);
    const user = token ? await resolveSession(db, token) : null;
    if (!user) return reply.code(401).send({ error: "unauthenticated" });
    request.auth = user;
    onActivity();
  });
}
