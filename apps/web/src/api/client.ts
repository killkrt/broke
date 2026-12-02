import createClient from "openapi-fetch";
import { reached, unanswered } from "../offline/connection.ts";
import type { components, paths } from "./schema.ts";

/** With the VPN off a request would hang for minutes. What changes data is left to its time. */
const READ_WAIT = 60_000;

export const api = createClient<paths>({
  baseUrl: "/",
  credentials: "same-origin",
  fetch: (request) =>
    request.method === "GET"
      ? fetch(request, {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(READ_WAIT)]),
        })
      : fetch(request),
});

export type Schemas = components["schemas"];
export type ApiErrorBody = Schemas["ApiError"];

/** A failed API call: HTTP status plus the server's error code and details (translated by the UI). */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, string | number>;

  constructor(status: number, body: Partial<ApiErrorBody> | undefined) {
    super(body?.error ?? `http_${status}`);
    this.status = status;
    this.code = body?.error ?? (status >= 500 ? "server_error" : "request_failed");
    this.details = body?.details ?? {};
  }
}

/** The server does not know the session (any more): not a wrong password, nor a proxy's own 401. */
function isRefused(status: number, body: unknown): boolean {
  return status === 401 && (body as Partial<ApiErrorBody>)?.error === "unauthenticated";
}

let onUnauthenticated: () => void = () => {};

/** Called when the server refuses the session of any request, so the app can return to the login screen. */
export function setUnauthenticatedHandler(handler: () => void): void {
  onUnauthenticated = handler;
}

/** A proxy answering because the server behind it does not. */
function fromGateway(status: number, body: unknown): boolean {
  return [502, 503, 504].includes(status) && typeof (body as ApiErrorBody)?.error !== "string";
}

/** Unwraps an openapi-fetch result: returns the data or throws an ApiFailure. */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let result: Awaited<typeof call>;
  try {
    result = await call;
  } catch {
    unanswered();
    throw new ApiFailure(0, { error: "network_error" });
  }
  const { data, error, response } = result;
  if (fromGateway(response.status, error)) {
    unanswered();
    throw new ApiFailure(0, { error: "network_error" });
  }
  reached();
  if (!response.ok) {
    if (isRefused(response.status, error)) onUnauthenticated();
    throw new ApiFailure(response.status, error as Partial<ApiErrorBody> | undefined);
  }
  return data as T;
}
