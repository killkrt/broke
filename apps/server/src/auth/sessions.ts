import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db/database.ts";
import type { Language, SessionClient } from "../db/schema.ts";

/** Opaque random tokens, stored hashed (D11). One table for web (cookie) and iOS (bearer). */
export const SESSION_COOKIE = "broke_session";
const LIFETIME_DAYS = 30;
/** last_seen_at and the sliding expiry are refreshed at most this often. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export interface AuthUser {
  readonly id: number;
  readonly username: string;
  readonly displayName: string;
  readonly isAdmin: boolean;
  readonly language: Language | null;
  readonly sessionId: number;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");

export const expiry = (now: Date) =>
  new Date(now.getTime() + LIFETIME_DAYS * 86_400_000).toISOString();

export async function createSession(
  db: Db,
  userId: number,
  client: SessionClient,
  now = new Date(),
): Promise<{ token: string; expiresAt: string }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = expiry(now);
  await db
    .insertInto("sessions")
    .values({
      user_id: userId,
      token_hash: hashToken(token),
      client,
      created_at: now.toISOString(),
      last_seen_at: now.toISOString(),
      expires_at: expiresAt,
    })
    .execute();
  return { token, expiresAt };
}

export async function resolveSession(
  db: Db,
  token: string,
  now = new Date(),
): Promise<AuthUser | null> {
  const row = await db
    .selectFrom("sessions")
    .innerJoin("users", "users.id", "sessions.user_id")
    .select([
      "sessions.id as sessionId",
      "sessions.expires_at",
      "sessions.last_seen_at",
      "users.id",
      "users.username",
      "users.display_name",
      "users.is_admin",
      "users.language",
    ])
    .where("sessions.token_hash", "=", hashToken(token))
    .executeTakeFirst();
  if (!row) return null;
  if (row.expires_at <= now.toISOString()) {
    await db.deleteFrom("sessions").where("id", "=", row.sessionId).execute();
    return null;
  }
  if (now.getTime() - Date.parse(row.last_seen_at) > TOUCH_INTERVAL_MS) {
    await db
      .updateTable("sessions")
      .set({ last_seen_at: now.toISOString(), expires_at: expiry(now) })
      .where("id", "=", row.sessionId)
      .execute();
  }
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    isAdmin: row.is_admin === 1,
    language: row.language,
    sessionId: row.sessionId,
  };
}

export async function deleteSession(db: Db, sessionId: number): Promise<void> {
  await db.deleteFrom("sessions").where("id", "=", sessionId).execute();
}
