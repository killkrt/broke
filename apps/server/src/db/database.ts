import { accessSync, constants, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  type DialectAdapter,
  Kysely,
  SqliteAdapter,
  type SqliteDatabase,
  SqliteDialect,
  type SqliteStatement,
} from "kysely";
import type { Database } from "./schema.ts";

export type Db = Kysely<Database>;

export const DATABASE_FILE = "broke.sqlite";

/** node:sqlite binds only null, numbers, bigints, strings and bytes. */
function toSqlValue(value: unknown): SQLInputValue {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "string" ||
    value instanceof Uint8Array
  ) {
    return value;
  }
  // Dates and other objects must be converted explicitly (ISO strings, decimal strings).
  throw new TypeError(`Cannot bind ${value === undefined ? "undefined" : typeof value} to SQLite`);
}

/** SQLite supports transactional DDL; Kysely's default adapter says it does not, so migrations would not roll back. */
class TransactionalSqliteAdapter extends SqliteAdapter {
  override get supportsTransactionalDdl(): boolean {
    return true;
  }
}

class BrokeSqliteDialect extends SqliteDialect {
  override createAdapter(): DialectAdapter {
    return new TransactionalSqliteAdapter();
  }
}

/** Adapts Node's built-in SQLite driver to the interface Kysely's SQLite dialect expects. */
function adapt(sqlite: DatabaseSync): SqliteDatabase {
  return {
    close: () => sqlite.close(),
    prepare: (sql): SqliteStatement => {
      const stmt = sqlite.prepare(sql);
      const params = (p: ReadonlyArray<unknown>): SQLInputValue[] => p.map(toSqlValue);
      return {
        reader: stmt.columns().length > 0,
        all: (p) => stmt.all(...params(p)),
        run: (p) => stmt.run(...params(p)),
        iterate: (p) => stmt.iterate(...params(p)),
      };
    },
  };
}

/** Opens the database file in dataDir, or an in-memory database when dataDir is ":memory:". */
export function openDatabase(dataDir: string): Db {
  let sqlite: DatabaseSync;
  if (dataDir === ":memory:") {
    sqlite = new DatabaseSync(":memory:");
  } else {
    try {
      mkdirSync(dataDir, { recursive: true });
      accessSync(dataDir, constants.W_OK);
    } catch (cause) {
      throw new Error(
        `Data directory ${dataDir} is not writable by uid ${process.getuid?.()}. ` +
          "On Unraid run the container as the owner of the appdata folder (e.g. --user 99:100).",
        { cause },
      );
    }
    sqlite = new DatabaseSync(path.join(dataDir, DATABASE_FILE));
    sqlite.exec("pragma journal_mode = WAL");
  }
  sqlite.exec("pragma foreign_keys = ON");
  sqlite.exec("pragma busy_timeout = 5000");
  const db = new Kysely<Database>({ dialect: new BrokeSqliteDialect({ database: adapt(sqlite) }) });
  connections.set(db, sqlite);
  return db;
}

const connections = new WeakMap<Db, DatabaseSync>();

/**
 * Lets the migrations edit the schema text (`writable_schema`), which SQLite's defensive mode
 * forbids: the only way to widen a CHECK inside a transaction, since a table cannot be rebuilt
 * there without its foreign keys deleting or refusing the rows that point to it (D33).
 */
export function allowSchemaEdits(db: Db, allow: boolean): void {
  connections.get(db)?.enableDefensive(!allow);
}
