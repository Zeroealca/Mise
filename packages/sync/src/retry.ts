import { scope, type LocalStore } from "./store.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter = 0,
  ) {
    super("HTTP " + status);
  }
}

export const backoff = (n: number) =>
  Math.round(Math.min(60000, 1000 * 2 ** n) * (0.5 + Math.random() * 0.5));

export const maxRetries = 6;
export type Trigger = "poll" | "startup" | "retry" | "ordinary" | "direct";
type Retry = {
  id: string;
  due: number;
  failures: number;
  status: number;
  periodic: boolean;
};

export class Deferred extends HttpError {
  constructor(readonly retry: Retry) {
    super(retry.status, Math.max(0, retry.due - Date.now()));
  }
}

// The database turn lock covers admission, dispatch and publication. The
// timer is only a wake-up hint; its id cannot spend another tab's next turn.
export class RetryWindow {
  private readonly key: string;
  constructor(private db: LocalStore) {
    this.key = "sync-retry:" + scope(db.account);
  }
  async read(): Promise<Retry | undefined> {
    const value = await this.db.meta.get(this.key);
    if (!value) return;
    const retry: Retry = JSON.parse(value);
    if (
      typeof retry.id !== "string" ||
      !retry.id ||
      typeof retry.periodic !== "boolean" ||
      !Number.isSafeInteger(retry.due) ||
      !Number.isInteger(retry.status) ||
      !Number.isInteger(retry.failures) ||
      retry.failures < 1 ||
      retry.failures > maxRetries + 1
    )
      throw new Error("Invalid IndexedDB retry state");
    return retry;
  }
  async turn(
    signal: AbortSignal,
    trigger: Trigger,
    expected: string | undefined,
    work: () => Promise<boolean>,
  ) {
    const previous = await this.read();
    const automatic = trigger !== "ordinary" && trigger !== "direct";
    if (
      previous &&
      (previous.due > Date.now() ||
        (automatic && previous.failures > maxRetries))
    )
      throw new Deferred(previous);
    if (expected && expected !== previous?.id) {
      // A local write may have committed just after the other tab checked
      // its outbox. Never consume that notification as a duplicate timer.
      if (
        previous ||
        !(await this.db.outbox.where("state").equals("pending").count())
      )
        return false;
    }
    signal.throwIfAborted();
    let more: boolean;
    try {
      more = await work();
    } catch (error) {
      const status =
        error instanceof HttpError
          ? error.status
          : error instanceof DOMException && error.name === "TimeoutError"
            ? 504
            : error instanceof TypeError
              ? 0
              : undefined;
      if (
        signal.aborted ||
        status === undefined ||
        (status !== 0 && status !== 429 && status < 500)
      )
        throw error;
      const minimum = error instanceof HttpError ? error.retryAfter : 0;
      // A one-shot personal drain has no automatic retry loop.
      if (
        trigger === "direct" &&
        !previous &&
        !this.db.account.workspace.hasOtherMembers &&
        !minimum &&
        status !== 429
      )
        throw error;
      const used =
        previous && previous.failures <= maxRetries ? previous.failures : 0;
      const retry = {
        id: crypto.randomUUID(),
        periodic: trigger === "poll",
        status,
        failures: used + 1,
        due: Date.now() + Math.max(minimum, backoff(used)),
      };
      await this.db.meta.put(JSON.stringify(retry), this.key);
      throw new Deferred(retry);
    }
    if (!more && previous) await this.db.meta.delete(this.key);
    return more;
  }
}
