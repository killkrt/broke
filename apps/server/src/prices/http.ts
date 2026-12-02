import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/** The only way price code reaches the network. Tests replace it with recorded fixtures (guardrail 3). */
export interface HttpRequest {
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly body?: string;
  readonly headers?: Record<string, string>;
}

export interface HttpResponse {
  readonly status: number;
  readonly body: string;
}

export type HttpClient = (request: HttpRequest) => Promise<HttpResponse>;

export class HttpError extends Error {
  readonly status: number;
  constructor(request: HttpRequest, status: number) {
    super(
      `${request.method} ${new URL(request.url).host}${new URL(request.url).pathname} → ${status}`,
    );
    this.name = "HttpError";
    this.status = status;
  }
}

const USER_AGENT = "Mozilla/5.0 (compatible; broke personal portfolio tracker)";

export function realHttp(timeoutMs = 20_000): HttpClient {
  return async (request) => {
    const res = await fetch(request.url, {
      method: request.method,
      headers: { "user-agent": USER_AGENT, accept: "*/*", ...request.headers },
      ...(request.body !== undefined ? { body: request.body } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: res.status, body: await res.text() };
  };
}

/** Fixture file name of a request: readable host plus a hash of method, URL and body. */
export function fixtureName(request: HttpRequest): string {
  const hash = createHash("sha256")
    .update(`${request.method} ${request.url}\n${request.body ?? ""}`)
    .digest("hex")
    .slice(0, 16);
  return `${new URL(request.url).host.replace(/[^a-z0-9]+/gi, "-")}-${hash}.json`;
}

interface Fixture {
  request: HttpRequest;
  response: HttpResponse;
}

/** Answers from recorded fixtures; an unrecorded request fails the test instead of reaching the network. */
export function fixtureHttp(dir: string): HttpClient & { requests: HttpRequest[] } {
  const requests: HttpRequest[] = [];
  const client = async (request: HttpRequest) => {
    requests.push(request);
    const file = path.join(dir, fixtureName(request));
    if (!existsSync(file)) {
      throw new Error(
        `No fixture for ${request.method} ${request.url} ${request.body ?? ""} (${path.basename(file)})`,
      );
    }
    return (JSON.parse(readFileSync(file, "utf8")) as Fixture).response;
  };
  return Object.assign(client, { requests });
}

/** Wraps a client and writes every exchange as a fixture. Used only by the recording script. */
export function recordingHttp(inner: HttpClient, dir: string): HttpClient {
  mkdirSync(dir, { recursive: true });
  return async (request) => {
    const response = await inner(request);
    const fixture: Fixture = { request: { ...request, headers: {} }, response };
    writeFileSync(path.join(dir, fixtureName(request)), `${JSON.stringify(fixture, null, 1)}\n`);
    return response;
  };
}

/** Throws HttpError unless the status is 2xx. */
export async function ok(client: HttpClient, request: HttpRequest): Promise<string> {
  const res = await client(request);
  if (res.status < 200 || res.status >= 300) throw new HttpError(request, res.status);
  return res.body;
}

/** JSON.parse that keeps every number as its exact source text (D10: no binary floats). */
export function parseJsonExact(text: string): unknown {
  return JSON.parse(text, (_key, value, context?: { source?: string }) =>
    typeof value === "number" && context?.source !== undefined ? context.source : value,
  );
}

/** A client that never reaches the network: for the contract export and as a safe default. */
export const offlineHttp: HttpClient = async (request) => {
  throw new Error(`Network disabled: ${request.method} ${request.url}`);
};
