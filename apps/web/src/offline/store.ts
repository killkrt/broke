import type { Schemas } from "../api/client.ts";

/**
 * What the installed app keeps on the device: the signed-in user and the last answers of the
 * server, in IndexedDB. One account at a time. A device that refuses storage has no offline data,
 * nothing else changes: no function here fails.
 */

export interface Answer {
  /** The query key as text. */
  readonly id: string;
  readonly key: readonly unknown[];
  readonly data: unknown;
  readonly updatedAt: number;
}

interface Session {
  readonly user: Schemas["CurrentUser"];
  /** The contract the answers follow: another version of the app may not understand them. */
  readonly contract: string;
}

const NAME = "broke";
const SESSION = "session";

/** Set while there is something to erase: an erasure may fail, or the app be closed before it. */
const DUE = "broke.erase";

const due = {
  get: () => {
    try {
      return localStorage.getItem(DUE) !== null;
    } catch {
      return false;
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(DUE, "1");
      else localStorage.removeItem(DUE);
    } catch {
      // Without it an erasure that fails is not tried again.
    }
  },
};

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("session");
      request.result.createObjectStore("answers", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Opened for each use: iOS drops open databases when it suspends the app. */
async function transaction<T>(
  mode: IDBTransactionMode,
  work: (session: IDBObjectStore, answers: IDBObjectStore) => () => T,
): Promise<T | null> {
  try {
    const db = await open();
    try {
      const tx = db.transaction(["session", "answers"], mode);
      const result = work(tx.objectStore("session"), tx.objectStore("answers"));
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.onerror = () => reject(tx.error);
      });
      return result();
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

/** The stored user and answers, if this version of the app understands them. */
export async function load(
  contract: string,
): Promise<{ user: Schemas["CurrentUser"]; answers: Answer[] } | null> {
  if (due.get()) {
    await erase();
    return null;
  }
  const found = await transaction("readonly", (session, answers) => {
    const s = session.get(SESSION);
    const a = answers.getAll();
    return () => ({ session: s.result as Session | undefined, answers: a.result as Answer[] });
  });
  if (!found?.session || found.session.contract !== contract) return null;
  return { user: found.session.user, answers: found.answers };
}

/** Another account, or answers of another contract, are erased first. */
export async function setUser(user: Schemas["CurrentUser"], contract: string): Promise<void> {
  const overdue = due.get();
  const done = await transaction("readwrite", (session, answers) => {
    const s = session.get(SESSION);
    s.onsuccess = () => {
      const old = s.result as Session | undefined;
      if (overdue || old?.user.id !== user.id || old.contract !== contract) answers.clear();
      session.put({ user, contract } satisfies Session, SESSION);
    };
    return () => true;
  });
  if (done && overdue) due.set(false);
}

/** Only for the account the answers belong to: another window may have signed in since. */
export async function put(userId: number, list: readonly Answer[]): Promise<void> {
  await transaction("readwrite", (session, answers) => {
    const s = session.get(SESSION);
    s.onsuccess = () => {
      if ((s.result as Session | undefined)?.user.id !== userId) return;
      for (const answer of list) answers.put(answer);
    };
    return () => undefined;
  });
}

export async function erase(): Promise<void> {
  due.set(true);
  const done = await transaction("readwrite", (session, answers) => {
    session.clear();
    answers.clear();
    return () => true;
  });
  if (done) due.set(false);
}
