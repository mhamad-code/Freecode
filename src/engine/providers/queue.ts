/**
 * Per-provider queue. Free services count requests per IP, so the default is
 * still strictly serial; a provider the user trusts can be raised to 2-3
 * concurrent requests without changing anything else. Ordering per key stays
 * first-in-first-out.
 */

interface Waiter {
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

export class SerialQueue {
  private readonly limits = new Map<string, number>();
  private readonly active = new Map<string, number>();
  private readonly waiting = new Map<string, Waiter[]>();
  private readonly pending = new Map<string, number>();
  private readonly inflight = new Map<string, Set<Promise<unknown>>>();

  constructor(private readonly defaultLimit = 1) {}

  /** How many tasks may run at once for `key` (1 = strictly serial). */
  setLimit(key: string, limit: number): void {
    this.limits.set(key, Math.max(1, Math.floor(limit)));
    this.drain(key);
  }

  limitFor(key: string): number {
    return this.limits.get(key) ?? this.defaultLimit;
  }

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    this.pending.set(key, (this.pending.get(key) ?? 0) + 1);
    const promise = new Promise<T>((resolve, reject) => {
      const list = this.waiting.get(key) ?? [];
      list.push({
        run: task as () => Promise<unknown>,
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      this.waiting.set(key, list);
      this.drain(key);
    });
    const track = this.inflight.get(key) ?? new Set<Promise<unknown>>();
    track.add(promise);
    this.inflight.set(key, track);
    const clear = () => {
      track.delete(promise);
      if (!track.size) this.inflight.delete(key);
    };
    void promise.then(clear, clear);
    return promise;
  }

  private drain(key: string): void {
    const limit = this.limitFor(key);
    const list = this.waiting.get(key);
    if (!list) return;
    while (list.length && (this.active.get(key) ?? 0) < limit) {
      const waiter = list.shift() as Waiter;
      this.active.set(key, (this.active.get(key) ?? 0) + 1);
      void Promise.resolve()
        .then(waiter.run)
        .then(waiter.resolve, waiter.reject)
        .finally(() => {
          this.active.set(key, Math.max(0, (this.active.get(key) ?? 1) - 1));
          this.pending.set(key, Math.max(0, (this.pending.get(key) ?? 1) - 1));
          this.drain(key);
        });
    }
    if (!list.length) this.waiting.delete(key);
  }

  /** Tasks queued or running for a key. */
  pendingCount(key: string): number {
    return this.pending.get(key) ?? 0;
  }

  keys(): string[] {
    return [...this.pending.keys()];
  }

  /** Resolves when everything queued for `key` has settled. */
  async done(key: string): Promise<void> {
    for (;;) {
      const track = this.inflight.get(key);
      if (!track || !track.size) return;
      await Promise.allSettled([...track]);
    }
  }
}
