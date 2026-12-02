import type { FastifyInstance } from "fastify";

/** Every route registered on `scope` after this call is for administrators; after `requireAuth`. */
export function requireAdmin(scope: FastifyInstance): void {
  scope.addHook("onRequest", async (request, reply) => {
    if (!request.auth.isAdmin) return reply.code(403).send({ error: "admin_only" });
  });
}
