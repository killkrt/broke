import type { FastifyInstance } from "fastify";

/** The app loads only its own files; inline styles come from React through the DOM, not as markup. */
const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Headers of every answer. No Strict-Transport-Security: it would apply to every port of the
 * host, where Unraid serves its own pages over HTTP.
 */
export function securityHeaders(app: FastifyInstance): void {
  app.addHook("onSend", async (request, reply) => {
    reply.header("content-security-policy", CSP);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("cross-origin-opener-policy", "same-origin");
    // Other people's figures must not stay in a shared browser or in a proxy.
    if (request.url.startsWith("/api/")) reply.header("cache-control", "no-store");
  });
}
