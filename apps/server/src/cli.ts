// Administration from inside the container, e.g.
//   docker compose exec -it broke node apps/server/src/cli.ts create-user --admin anna "Anna Rossi"
import { mkdirSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { createUser, setPassword } from "./auth/users.ts";
import { backups } from "./backup.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { migrateToLatest } from "./db/migrate.ts";

const USAGE = `Usage:
  cli.ts create-user [--admin] <username> [display name]
  cli.ts set-password <username>
  cli.ts backup
  cli.ts restore <file>     replaces all data at the next start of the server
The password is asked twice on the terminal, or read from the first line of stdin when piped.`;

/** Reads a password without echoing it when stdin is a terminal. */
async function readPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return "";
  }
  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve) => {
    let value = "";
    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          process.stdin.off("data", onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    process.stdin.on("data", onData);
  });
}

async function askNewPassword(): Promise<string> {
  const first = await readPassword("Password: ");
  if (!process.stdin.isTTY) return first;
  const second = await readPassword("Repeat password: ");
  if (first !== second) throw new Error("The two passwords differ");
  return first;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { admin: { type: "boolean", default: false } },
});
const [command, argument, ...rest] = positionals;
const config = loadConfig();

async function users(username: string): Promise<void> {
  const db = openDatabase(config.dataDir);
  try {
    await migrateToLatest(db);
    const password = await askNewPassword();
    if (command === "create-user") {
      await createUser(db, {
        username,
        displayName: rest.join(" "),
        password,
        isAdmin: values.admin ?? false,
      });
      console.log(`Created user ${username}${values.admin ? " (administrator)" : ""}`);
    } else {
      await setPassword(db, username, password);
      console.log(`Password changed for ${username}; every session was signed out`);
    }
  } finally {
    await db.destroy();
  }
}

try {
  if (command === "backup") {
    const copies = backups(config);
    console.log((await copies.get((await copies.create()).name)).file);
  } else if (command === "restore" && argument) {
    mkdirSync(config.dataDir, { recursive: true });
    await backups(config).stage(path.resolve(argument));
    console.log("The file is fine: restart the server to put it in place of the current data.");
  } else if (argument && (command === "create-user" || command === "set-password")) {
    await users(argument);
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
