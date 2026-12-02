import { readFileSync } from "node:fs";
import path from "node:path";

export interface Config {
  readonly port: number;
  readonly host: string;
  readonly dataDir: string;
  /** Where the copies of the database go. */
  readonly backupDir: string;
  readonly webDist: string | null;
  /**
   * Behind a reverse proxy: whose X-Forwarded-* headers (client address, https) to trust. Anyone's,
   * or only those of the given addresses (comma-separated, CIDR allowed).
   */
  readonly trustProxy: boolean | string;
  readonly version: string;
}

const serverRoot = path.resolve(import.meta.dirname, "..");

function readVersion(): string {
  const pkg: unknown = JSON.parse(
    readFileSync(path.join(serverRoot, "..", "..", "package.json"), "utf8"),
  );
  const version = (pkg as { version?: unknown }).version;
  return typeof version === "string" ? version : "0.0.0";
}

function parseTrustProxy(value = ""): boolean | string {
  const v = value.trim();
  if (v === "1" || v === "true") return true;
  if (v === "" || v === "0" || v === "false") return false;
  return v;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number.parseInt(env.PORT ?? "3000", 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }
  const dataDir = path.resolve(env.DATA_DIR ?? path.join(serverRoot, "..", "..", "data"));
  return {
    port,
    host: env.HOST ?? "127.0.0.1",
    dataDir,
    backupDir: path.resolve(env.BACKUP_DIR ?? path.join(dataDir, "backups")),
    webDist: env.WEB_DIST ? path.resolve(env.WEB_DIST) : null,
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    version: env.BROKE_VERSION || readVersion(),
  };
}
