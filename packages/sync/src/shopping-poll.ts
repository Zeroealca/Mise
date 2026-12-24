import { maxRetries, RetryWindow } from "./retry.js";
import { liveQuery, scope, valid, type LocalStore } from "./store.js";

function nextDelay(empty: number) {
  return empty >= 4
    ? 120000
    : empty >= 2
      ? 60000
      : 20000 + Math.round(Math.random() * 10000);
}

// Every successful shared turn advances the same schedule, including a
// direct kitchen drain with no active polling view or leader in this tab.
export class ShoppingSchedule {
  protected readonly key: string;
  private readonly retries: RetryWindow;
  constructor(protected readonly db: LocalStore) {
    this.retries = new RetryWindow(db);
    this.key = "shopping-poll:" + scope(db.account);
  }
  private async read() {
    const [last = 0, due = 0, empty = 0] = (
      (await this.db.meta.get(this.key)) ?? "0,0,0"
    )
      .split(",")
      .map(Number);
    return { due, empty, last };
  }
  protected async deadline() {
    const retry = await this.retries.read();
    if (retry) return retry.failures > maxRetries ? undefined : retry.due;
    return (await this.read()).due;
  }
  async due() {
    const due = await this.deadline();
    return due !== undefined && due <= Date.now();
  }
  async success(active: boolean, periodic: boolean) {
    const empty = active || !periodic ? 0 : (await this.read()).empty + 1;
    const now = Date.now();
    await this.db.meta.put(
      [now, now + nextDelay(empty), empty].join(","),
      this.key,
    );
  }
}

export class ShoppingPoll extends ShoppingSchedule {
  private leader: AbortController | undefined;
  constructor(
    db: LocalStore,
    private tick: (signal: AbortSignal) => Promise<void>,
    private fail: (error: unknown) => void,
  ) {
    super(db);
  }
  stop() {
    this.leader?.abort();
    this.leader = undefined;
  }
  update(enabled: boolean) {
    if (
      !enabled ||
      !navigator.onLine ||
      document.visibilityState !== "visible" ||
      !valid(this.db.account)
    ) {
      this.stop();
      return;
    }
    if (this.leader) return;
    // Keep leadership across sleeps. Engine.run still owns the short turn lock.
    this.leader = new AbortController();
    const { signal } = this.leader;
    void navigator.locks
      .request(this.key, { signal }, async () => {
        if (signal.aborted) return;
        await new Promise<void>((resolve) => {
          let timer: number | undefined;
          const sub = liveQuery(() => this.deadline()).subscribe({
            next: (due) => {
              clearTimeout(timer);
              if (due === undefined) return;
              const wake = () => {
                if (signal.aborted) return;
                const remaining = due - Date.now();
                if (remaining > 0) timer = window.setTimeout(wake, remaining);
                else void this.tick(signal);
              };
              timer = window.setTimeout(wake, Math.max(0, due - Date.now()));
            },
            error: this.fail,
          });
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              sub.unsubscribe();
              resolve();
            },
            { once: true },
          );
        });
      })
      .catch((error: unknown) => {
        if (!signal.aborted) this.fail(error);
      });
  }
}
