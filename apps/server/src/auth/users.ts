import type { Transaction } from "kysely";
import type { Db } from "../db/database.ts";
import type { Database, Language } from "../db/schema.ts";
import { hashPassword } from "./password.ts";

export interface NewUser {
  readonly username: string;
  readonly displayName: string;
  readonly password: string;
  readonly isAdmin: boolean;
}

export const MIN_PASSWORD_LENGTH = 10;

/** Why an account cannot be created or changed; the code goes to the clients. */
export class UserError extends Error {
  readonly code:
    | "username_invalid"
    | "username_taken"
    | "password_too_short"
    | "user_not_found"
    | "last_admin";
  constructor(code: UserError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const tooShort = () =>
  new UserError(
    "password_too_short",
    `Password must have at least ${MIN_PASSWORD_LENGTH} characters`,
  );

export async function createUser(db: Db, user: NewUser, now = new Date()): Promise<number> {
  const username = user.username.trim();
  if (!/^[\p{L}\p{N}._-]{1,64}$/u.test(username)) {
    throw new UserError("username_invalid", "Username: 1–64 letters, digits, '.', '_' or '-'");
  }
  if (user.password.length < MIN_PASSWORD_LENGTH) {
    throw tooShort();
  }
  const existing = await db
    .selectFrom("users")
    .select("id")
    .where("username", "=", username)
    .executeTakeFirst();
  if (existing) throw new UserError("username_taken", `User ${username} already exists`);
  const row = await db
    .insertInto("users")
    .values({
      username,
      display_name: user.displayName.trim() || username,
      password_hash: await hashPassword(user.password),
      is_admin: user.isAdmin ? 1 : 0,
      created_at: now.toISOString(),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

/** Signs out every device, except `keepSession` (the one changing its own password). */
export async function setPasswordOf(
  db: Db,
  userId: number,
  password: string,
  keepSession: number | null = null,
): Promise<void> {
  if (password.length < MIN_PASSWORD_LENGTH) throw tooShort();
  const password_hash = await hashPassword(password);
  await db.transaction().execute(async (trx) => {
    const row = await trx
      .updateTable("users")
      .set({ password_hash })
      .where("id", "=", userId)
      .returning("id")
      .executeTakeFirst();
    if (!row) throw new UserError("user_not_found", "No such user");
    let others = trx.deleteFrom("sessions").where("user_id", "=", userId);
    if (keepSession !== null) others = others.where("id", "<>", keepSession);
    await others.execute();
  });
}

export async function setPassword(db: Db, username: string, password: string): Promise<void> {
  const user = await db
    .selectFrom("users")
    .select("id")
    .where("username", "=", username)
    .executeTakeFirst();
  if (!user) throw new UserError("user_not_found", `No user ${username}`);
  await setPasswordOf(db, user.id, password);
}

/** Someone must be able to manage the server. */
async function requireAnotherAdmin(trx: Transaction<Database>, userId: number): Promise<void> {
  const other = await trx
    .selectFrom("users")
    .select("id")
    .where("is_admin", "=", 1)
    .where("id", "<>", userId)
    .executeTakeFirst();
  if (!other) throw new UserError("last_admin", "The last administrator cannot be removed");
}

export async function updateUser(
  db: Db,
  userId: number,
  patch: {
    displayName?: string | undefined;
    isAdmin?: boolean | undefined;
    language?: Language | null | undefined;
  },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    if (patch.isAdmin === false) await requireAnotherAdmin(trx, userId);
    const row = await trx
      .updateTable("users")
      .set({
        ...(patch.displayName === undefined ? {} : { display_name: patch.displayName }),
        ...(patch.isAdmin === undefined ? {} : { is_admin: patch.isAdmin ? 1 : 0 }),
        ...(patch.language === undefined ? {} : { language: patch.language }),
      })
      .where("id", "=", userId)
      .returning("id")
      .executeTakeFirst();
    if (!row) throw new UserError("user_not_found", "No such user");
  });
}

/** Deletes the account with everything that is its own; shared securities stay. */
export async function deleteUser(db: Db, userId: number): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await requireAnotherAdmin(trx, userId);
    // Plans hold their securities' assets (on delete restrict): they go before the user's assets.
    await trx.deleteFrom("plans").where("owner_id", "=", userId).execute();
    // Movements keep portfolios and securities from being deleted by mistake: they go first.
    await trx
      .deleteFrom("movements")
      .where(
        "portfolio_id",
        "in",
        trx.selectFrom("portfolios").select("id").where("owner_id", "=", userId),
      )
      .execute();
    // Cash movements keep cash accounts from being deleted (domain.md): they go first too.
    await trx.deleteFrom("cash_movements").where("owner_id", "=", userId).execute();
    const row = await trx
      .deleteFrom("users")
      .where("id", "=", userId)
      .returning("id")
      .executeTakeFirst();
    if (!row) throw new UserError("user_not_found", "No such user");
  });
}
