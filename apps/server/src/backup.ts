import { randomUUID } from "node:crypto";
import { chmodSync, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { copyFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync, backup as sqliteBackup } from "node:sqlite";
import { type Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DATABASE_FILE, openDatabase } from "./db/database.ts";
import { migrateToLatest, migrations } from "./db/migrate.ts";
import { romeClock, romeDate } from "./prices/time.ts";

/**
 * Copies of the whole database (D20). `auto`: one a day, pruned; `manual`: made by an
 * administrator; `upgrade`: before a migration; `restore`: the data a restore replaced;
 * `uploaded`: a file brought from elsewhere, already checked.
 */
export const BACKUP_KINDS = ["auto", "manual", "upgrade", "restore", "uploaded"] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export interface BackupInfo {
  readonly name: string;
  readonly kind: BackupKind;
  readonly createdAt: string;
  readonly size: number;
}

export type BackupProblem =
  | "backup_not_found"
  | "backup_not_database"
  | "backup_corrupt"
  | "backup_newer"
  | "backup_no_admin"
  | "backup_too_big";

export class BackupError extends Error {
  readonly code: BackupProblem;
  constructor(code: BackupProblem, cause?: unknown) {
    super(code, { cause });
    this.code = code;
  }
}

const NAME = /^broke-(auto|manual|upgrade|restore|uploaded)-(\d{8})T(\d{6})(\d{3})Z\.sqlite$/;
const PENDING = "restore.sqlite";
const STAGING = "restore-staging";
const KEEP_DAYS = 7;
const KEEP_WEEKS = 4;
/** Copies made before upgrades and restores. */
const KEEP_SAFETY = 5;
const MAX_UPLOAD = 1024 * 1024 * 1024;
/** Local hour from which the night's copy is due. */
const NIGHT_HOUR = 3;

function nameOf(kind: BackupKind, at: Date): string {
  return `broke-${kind}-${at.toISOString().replace(/[-:.]/g, "")}.sqlite`;
}

function parseName(name: string): { kind: BackupKind; createdAt: string } | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [d, t] = [m[2] as string, m[3] as string];
  const createdAt = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}.${m[4]}Z`;
  return Number.isNaN(Date.parse(createdAt)) ? null : { kind: m[1] as BackupKind, createdAt };
}

const day = (b: BackupInfo) => romeDate(new Date(b.createdAt));
/** Monday-based week number, only to tell weeks apart. */
const week = (b: BackupInfo) =>
  Math.floor((Date.parse(`${day(b)}T00:00:00Z`) / 86_400_000 + 3) / 7);

/** The copies to delete: daily and weekly ones past their number, old safety ones. */
export function expired(list: readonly BackupInfo[]): BackupInfo[] {
  const newest = [...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const keep = new Set<string>();
  const auto = newest.filter((b) => b.kind === "auto");
  const firstOf = (key: (b: BackupInfo) => string | number, count: number) => {
    const seen = new Set<string | number>();
    for (const b of auto) {
      if (seen.has(key(b))) continue;
      if (seen.size === count) break;
      seen.add(key(b));
      keep.add(b.name);
    }
  };
  firstOf(day, KEEP_DAYS);
  firstOf(week, KEEP_WEEKS);
  for (const kind of ["upgrade", "restore"] as const) {
    for (const b of newest.filter((x) => x.kind === kind).slice(0, KEEP_SAFETY)) keep.add(b.name);
  }
  return newest.filter(
    (b) => (b.kind === "auto" || b.kind === "upgrade" || b.kind === "restore") && !keep.has(b.name),
  );
}

/** A consistent copy of a database file, also while the server writes to it. */
async function copyDatabase(from: string, to: string): Promise<void> {
  const source = new DatabaseSync(from, { readOnly: true });
  const partial = `${to}.partial`;
  try {
    rmSync(partial, { force: true });
    await sqliteBackup(source, partial);
    // Password hashes inside: not for everyone on the machine.
    chmodSync(partial, 0o640);
    renameSync(partial, to);
  } finally {
    source.close();
    rmSync(partial, { force: true });
  }
}

/** Whether a file is a database of broke that this server can open. */
function checkDatabase(file: string): void {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch (error) {
    throw new BackupError("backup_not_database", error);
  }
  try {
    let applied: string[];
    let admins: number;
    try {
      const result = db.prepare("pragma integrity_check").all() as { integrity_check?: string }[];
      if (result.length !== 1 || result[0]?.integrity_check !== "ok") {
        throw new BackupError("backup_corrupt");
      }
      applied = (
        db.prepare("select name from kysely_migration order by name").all() as { name: string }[]
      ).map((r) => r.name);
      admins = (
        db.prepare("select count(*) as n from users where is_admin = 1").get() as { n: number }
      ).n;
    } catch (error) {
      if (error instanceof BackupError) throw error;
      throw new BackupError("backup_not_database", error);
    }
    const known = Object.keys(migrations);
    if (applied.length === 0) throw new BackupError("backup_not_database");
    if (applied.some((name) => !known.includes(name))) throw new BackupError("backup_newer");
    if (applied.some((name, i) => known[i] !== name)) throw new BackupError("backup_corrupt");
    if (admins === 0) throw new BackupError("backup_no_admin");
  } finally {
    db.close();
  }
}

export function backups(options: {
  readonly dataDir: string;
  readonly backupDir: string;
  readonly now?: () => Date;
}) {
  const { dataDir, backupDir } = options;
  const now = options.now ?? (() => new Date());
  const database = path.join(dataDir, DATABASE_FILE);
  let running: Promise<unknown> = Promise.resolve();

  /** One copy or restore at a time. */
  function exclusive<T>(job: () => Promise<T>): Promise<T> {
    const result = running.then(job, job);
    running = result.catch(() => {});
    return result;
  }

  async function list(): Promise<BackupInfo[]> {
    const names = await readdir(backupDir).catch(() => [] as string[]);
    const out: BackupInfo[] = [];
    for (const name of names) {
      const parsed = parseName(name);
      if (!parsed) continue;
      const s = await stat(path.join(backupDir, name)).catch(() => null);
      if (s?.isFile()) out.push({ name, ...parsed, size: s.size });
    }
    return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  async function get(name: string): Promise<BackupInfo & { file: string }> {
    const parsed = parseName(name);
    const file = path.join(backupDir, name);
    const s = parsed ? await stat(file).catch(() => null) : null;
    if (!parsed || !s?.isFile()) throw new BackupError("backup_not_found");
    return { name, ...parsed, size: s.size, file };
  }

  /** A free name: two copies within a millisecond get different ones. */
  function freshName(kind: BackupKind): string {
    let at = now();
    while (existsSync(path.join(backupDir, nameOf(kind, at)))) at = new Date(at.getTime() + 1);
    return nameOf(kind, at);
  }

  async function copy(kind: BackupKind): Promise<BackupInfo> {
    mkdirSync(backupDir, { recursive: true });
    const name = freshName(kind);
    await copyDatabase(database, path.join(backupDir, name));
    const made = await get(name);
    for (const old of expired(await list())) {
      await rm(path.join(backupDir, old.name), { force: true });
    }
    const { file: _, ...info } = made;
    return info;
  }

  async function upload(body: Readable): Promise<BackupInfo> {
    mkdirSync(backupDir, { recursive: true });
    const partial = path.join(backupDir, `upload-${randomUUID()}.partial`);
    let size = 0;
    try {
      // Not exclusive: a slow client must not hold back the night's copy.
      await pipeline(
        body,
        new Transform({
          transform(chunk: Buffer, _encoding, done) {
            size += chunk.length;
            if (size > MAX_UPLOAD) done(new BackupError("backup_too_big"));
            else done(null, chunk);
          },
        }),
        createWriteStream(partial, { mode: 0o640 }),
      );
      return await exclusive(async () => {
        checkDatabase(partial);
        const name = freshName("uploaded");
        renameSync(partial, path.join(backupDir, name));
        const { file: _, ...info } = await get(name);
        return info;
      });
    } finally {
      for (const suffix of ["", "-wal", "-shm"]) await rm(`${partial}${suffix}`, { force: true });
    }
  }

  /**
   * Prepares a file to replace the database at the next start: checked, brought to the current
   * schema, without sessions (a revoked one must not come back). The database in use is untouched.
   */
  async function stage(file: string): Promise<void> {
    return exclusive(async () => {
      const staging = path.join(dataDir, STAGING);
      rmSync(staging, { recursive: true, force: true });
      mkdirSync(staging, { recursive: true });
      try {
        const copied = path.join(staging, DATABASE_FILE);
        await copyFile(file, copied);
        checkDatabase(copied);
        const db = openDatabase(staging);
        try {
          await migrateToLatest(db);
          await db.deleteFrom("sessions").execute();
        } catch (error) {
          throw new BackupError("backup_corrupt", error);
        } finally {
          // The last connection closing writes the log into the file.
          await db.destroy();
        }
        renameSync(copied, path.join(dataDir, PENDING));
      } finally {
        rmSync(staging, { recursive: true, force: true });
      }
    });
  }

  /** Before opening the database: puts a staged file in its place, keeping a copy of the old one. */
  async function applyPending(): Promise<boolean> {
    const pending = path.join(dataDir, PENDING);
    if (!existsSync(pending)) return false;
    if (existsSync(database)) await copy("restore");
    for (const suffix of ["-wal", "-shm"]) rmSync(`${database}${suffix}`, { force: true });
    renameSync(pending, database);
    return true;
  }

  /** Before migrating: a copy of a database the new version is about to change. */
  async function beforeMigrating(): Promise<BackupInfo | null> {
    if (!existsSync(database)) return null;
    const db = new DatabaseSync(database, { readOnly: true });
    let applied: number;
    try {
      applied = (db.prepare("select count(*) as n from kysely_migration").get() as { n: number }).n;
    } catch {
      return null; // A new, empty database.
    } finally {
      db.close();
    }
    if (applied === 0 || applied >= Object.keys(migrations).length) return null;
    return copy("upgrade");
  }

  /** The night's copy, when it is due: also later in the day if the server was off. */
  async function nightly(): Promise<BackupInfo | null> {
    return exclusive(async () => {
      const at = now();
      if (romeClock(at).minutes < NIGHT_HOUR * 60) return null;
      const today = romeDate(at);
      if ((await list()).some((b) => b.kind === "auto" && day(b) === today)) return null;
      return copy("auto");
    });
  }

  return {
    list,
    get,
    create: () => exclusive(() => copy("manual")),
    async remove(name: string) {
      await rm((await get(name)).file, { force: true });
    },
    upload,
    stage,
    applyPending,
    beforeMigrating,
    nightly,
  };
}

export type Backups = ReturnType<typeof backups>;
