// Runs broke on a PC without Docker, for someone who is not a developer: run-broke.bat at the
// repository root starts it with a double click. It installs the libraries and builds the web app
// when the code changed, creates the first user, starts the server and opens the browser.
// Messages are in Italian, for whoever double-clicked. On macOS and Linux: node deploy/local/start.ts
//
// Data and backups live outside the repository (%LOCALAPPDATA%\broke on Windows, ~/.broke
// elsewhere), so a newer copy of the code can replace the folder without losing them.
// BROKE_HOME and PORT override the defaults.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { DatabaseSync } from "node:sqlite";

const root = path.resolve(import.meta.dirname, "..", "..");
const windows = process.platform === "win32";
const home =
  process.env.BROKE_HOME ??
  (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, "broke")
    : path.join(homedir(), ".broke"));
const dataDir = path.join(home, "data");
const logFile = path.join(home, "broke.log");
const port = process.env.PORT ?? "3000";
const url = `http://localhost:${port}`;
const webDist = path.join(root, "apps", "web", "dist");

const serverEnv = {
  ...process.env,
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  PORT: port,
  DATA_DIR: dataDir,
  BACKUP_DIR: path.join(home, "backups"),
  WEB_DIST: webDist,
};

/** A problem the person can understand; anything else is shown as it is. */
class Failure extends Error {}

function npm(...args: string[]): void {
  // npm is a .cmd script on Windows: only a shell can run it.
  const run = spawnSync("npm", args, { cwd: root, stdio: "inherit", shell: windows });
  if (run.status !== 0) {
    throw new Failure(
      "La preparazione non è andata a buon fine. Serve la connessione a Internet: controllala e riprova.",
    );
  }
}

/** Hash of the repository files, skipping what is generated or not part of the app. */
function fingerprint(): string {
  const skip = new Set([".git", "node_modules", "dist", "data", "private", "docs", "e2e"]);
  const hash = createHash("sha256");
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        hash.update(path.relative(root, full).replaceAll("\\", "/"));
        hash.update(readFileSync(full));
      }
    }
  };
  walk(root);
  return hash.digest("hex");
}

/** Runs `step` unless `stamp` already holds `value`; then records it. */
function once(stamp: string, value: string, done: boolean, step: () => void): void {
  const previous = existsSync(stamp) ? readFileSync(stamp, "utf8") : "";
  if (done && previous === value) return;
  step();
  writeFileSync(stamp, value);
}

function prepare(): void {
  const lock = createHash("sha256")
    .update(readFileSync(path.join(root, "package-lock.json")))
    .digest("hex");
  const installed = path.join(root, "node_modules", ".broke-installed");
  once(installed, lock, existsSync(installed), () => {
    console.log("Preparo broke: la prima volta ci vogliono alcuni minuti...\n");
    npm("ci", "--ignore-scripts", "--no-audit", "--no-fund");
  });
  // In node_modules, so that a new installation builds again.
  const built = path.join(root, "node_modules", ".broke-built");
  once(built, fingerprint(), existsSync(path.join(webDist, "index.html")), () => {
    console.log("\nPreparo l'app (un minuto circa)...\n");
    npm("run", "contract");
    npm("run", "build");
  });
}

function hasUsers(): boolean {
  const file = path.join(dataDir, "broke.sqlite");
  if (!existsSync(file)) return false;
  const db = new DatabaseSync(file);
  try {
    const row = db.prepare("select count(*) as n from users").get();
    return Number(row?.n) > 0;
  } catch {
    return false;
  } finally {
    db.close();
  }
}

async function createFirstUser(): Promise<void> {
  console.log("\nPrima volta: crea il tuo utente per entrare in broke.\n");
  for (;;) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const name = (await rl.question("Nome utente (una parola, senza spazi): ")).trim();
    rl.close();
    if (!name) continue;
    console.log(
      "\nOra la password, due volte: almeno 10 caratteri.\n" +
        "Mentre la scrivi non compare niente: è normale. Poi premi Invio.\n",
    );
    const run = spawnSync(
      process.execPath,
      ["apps/server/src/cli.ts", "create-user", "--admin", name],
      { cwd: root, env: serverEnv, stdio: "inherit" },
    );
    if (run.status === 0) {
      console.log(`\nFatto. Per entrare userai "${name}" e questa password: segnatela.\n`);
      return;
    }
    console.log("\nNon è andata: leggi il messaggio qui sopra e riprova.\n");
  }
}

async function isRunning(): Promise<boolean> {
  try {
    const response = await fetch(`${url}/api/system/status`, {
      signal: AbortSignal.timeout(1000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function openBrowser(): void {
  const [command, args] = windows
    ? ["cmd", ["/c", "start", '""', url]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(command, args, {
    stdio: "ignore",
    detached: true,
    windowsVerbatimArguments: windows,
  }).unref();
}

function lastLines(): string {
  try {
    return readFileSync(logFile, "utf8").trimEnd().split("\n").slice(-15).join("\n");
  } catch {
    return "";
  }
}

async function main(): Promise<void> {
  if (await isRunning()) {
    console.log(`broke è già acceso: apro ${url}`);
    openBrowser();
    return;
  }
  prepare();
  mkdirSync(dataDir, { recursive: true });
  if (!hasUsers()) await createFirstUser();

  console.log("Accendo broke...");
  const log = openSync(logFile, "w");
  const server = spawn(process.execPath, ["apps/server/src/main.ts"], {
    cwd: root,
    env: serverEnv,
    stdio: ["ignore", log, log],
  });
  const exited = new Promise<number>((resolve) => server.on("exit", (code) => resolve(code ?? 1)));

  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    const stopped = await Promise.race([
      exited.then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), 500)),
    ]);
    if (stopped) break;
    ready = await isRunning();
  }
  if (!ready) {
    server.kill();
    throw new Failure(
      `broke non è partito. Ultimi messaggi (tutti in ${logFile}):\n\n${lastLines()}`,
    );
  }

  openBrowser();
  console.log(
    `\nbroke è acceso: ${url}\n\n` +
      "Lascia aperta questa finestra mentre usi broke. Per spegnerlo, chiudila.\n",
  );
  const code = await exited;
  if (code !== 0) {
    throw new Failure(
      `broke si è fermato. Ultimi messaggi (tutti in ${logFile}):\n\n${lastLines()}`,
    );
  }
}

try {
  await main();
} catch (error) {
  console.error(`\n${error instanceof Failure ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
