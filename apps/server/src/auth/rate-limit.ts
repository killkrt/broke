/**
 * In-memory login throttle. Keys are `u:<username>` or `ip:<address>`. After 5 failures for the
 * same username, or 20 from the same address, within WINDOW_MS, further attempts are refused until
 * the window has passed. The address limit is higher so that someone mistyping their own password
 * does not lock out the other people on the same network.
 */
const WINDOW_MS = 15 * 60 * 1000;
const maxFailures = (key: string) => (key.startsWith("ip:") ? 20 : 5);

export class LoginLimiter {
  private readonly failures = new Map<string, number[]>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - WINDOW_MS;
    const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length === 0) this.failures.delete(key);
    else this.failures.set(key, list);
    return list;
  }

  /** Seconds to wait before another attempt is allowed, or 0. */
  retryAfter(keys: readonly string[]): number {
    let wait = 0;
    for (const key of keys) {
      const list = this.recent(key);
      const max = maxFailures(key);
      if (list.length >= max) {
        const oldest = list[list.length - max] ?? this.now();
        wait = Math.max(wait, Math.ceil((oldest + WINDOW_MS - this.now()) / 1000));
      }
    }
    return wait;
  }

  fail(keys: readonly string[]): void {
    for (const key of keys) this.failures.set(key, [...this.recent(key), this.now()]);
  }

  /** A successful login: clears the username's failures and takes back the attempt just counted for the address. */
  succeed(keys: readonly string[]): void {
    for (const key of keys) {
      if (key.startsWith("ip:")) this.failures.set(key, this.recent(key).slice(0, -1));
      else this.failures.delete(key);
    }
  }
}
