import {
  pageSchema,
  protocol,
  resultsSchema,
  accessSchema,
  type Access,
} from "@mise/validation";
import { LocalStore, scope, valid, liveQuery } from "./store.js";
export * from "./store.js";
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("HTTP " + status);
    this.status = status;
  }
}
class AccountChanged extends HttpError {
  constructor() {
    super(401);
  }
}
function cancellable<T>(signal: AbortSignal, work: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", cancel));
  });
}
export type Requester = (
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  context?: string,
) => Promise<unknown>;
export type State =
  | "changed"
  | "forbidden"
  | "missing"
  | "upgrade"
  | "limited"
  | "offline"
  | "busy"
  | "ready"
  | "unavailable"
  | "error"
  | "auth"
  | "storage";
export const backoff = (n: number) =>
  Math.round(Math.min(60000, 1000 * 2 ** n) * (0.5 + Math.random() * 0.5));
export class Engine {
  constructor(
    readonly db: LocalStore,
    private request: Requester,
    private verified: (a: Access) => Promise<void>,
  ) {}
  async run(signal: AbortSignal = new AbortController().signal) {
    const check = () => signal.throwIfAborted();
    const send = async (path: string, body?: unknown, context?: string) => {
      check();
      const value = await cancellable(
        signal,
        this.request(path, body, signal, context),
      );
      check();
      return value;
    };
    let more = true;
    while (more) {
      check();
      more = await navigator.locks.request(
        this.db.name,
        { signal },
        async () => {
          const a = accessSchema.parse(await send("/workspaces/access"));
          if (!valid(a)) throw new HttpError(401);
          if (scope(a) !== scope(this.db.account)) throw new AccountChanged();
          if (a.protocol !== protocol || !a.context) throw new HttpError(426);
          if (this.db.account.context && a.context !== this.db.account.context)
            throw new AccountChanged();
          await cancellable(signal, this.verified(a));
          check();
          const workspaceId = a.workspace.id;
          const bootstrap = async () => {
            const page = pageSchema.parse(
              await send(
                "/sync/bootstrap?workspaceId=" + workspaceId,
                undefined,
                a.context,
              ),
            );
            if (page.hasMore) throw new Error("Incomplete snapshot");
            await this.db.applyPage(page, true, signal);
            check();
            return page.nextCursor;
          };
          const cursor =
            (await this.db.meta.get("cursor")) ?? (await bootstrap());
          check();
          const batch = await this.db.batch();
          check();
          if (batch.length) {
            const results = resultsSchema.parse(
              await send(
                "/sync/push",
                { workspaceId, operations: batch.map((e) => e.op) },
                a.context,
              ),
            );
            await this.db.acknowledge(batch, results, signal);
            check();
          }
          try {
            const page = pageSchema.parse(
              await send(
                "/sync/pull?workspaceId=" +
                  workspaceId +
                  "&cursor=" +
                  encodeURIComponent(cursor),
                undefined,
                a.context,
              ),
            );
            if (
              (page.hasMore && !page.records.length) ||
              (page.records.length && page.nextCursor === cursor)
            )
              throw new Error("Stalled cursor");
            await this.db.applyPage(page, false, signal);
            check();
            if (page.hasMore) return true;
          } catch (e) {
            if (!(e instanceof HttpError && e.status === 410)) throw e;
            await bootstrap();
          }
          return !!(await this.db.outbox
            .where("state")
            .equals("pending")
            .count());
        },
      );
    }
  }
  start(report: (s: State, error?: unknown) => void) {
    const generation = new AbortController();
    let stopped = false,
      running = false,
      again = false,
      attempt = 0,
      timer: number | undefined;
    const sync = async () => {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      clearTimeout(timer);
      if (!navigator.onLine) {
        report("offline");
        return;
      }
      running = true;
      report("busy");
      try {
        await this.run(generation.signal);
        attempt = 0;
        if (!stopped) report("ready");
      } catch (e) {
        if (stopped) return;
        if (e instanceof HttpError && [401, 403, 404, 426].includes(e.status)) {
          stop();
          report(
            e instanceof AccountChanged
              ? "changed"
              : e.status === 401
                ? "auth"
                : e.status === 403
                  ? "forbidden"
                  : e.status === 404
                    ? "missing"
                    : "upgrade",
          );
          return;
        }
        const temporary =
          (e instanceof HttpError && (e.status >= 500 || e.status === 429)) ||
          (e instanceof DOMException && e.name === "TimeoutError");
        const network = e instanceof TypeError || !navigator.onLine;
        const storage =
          e instanceof Error &&
          /Quota|Database|IndexedDB|OpenFailed|VersionError/.test(e.name);
        report(
          storage
            ? "storage"
            : temporary
              ? e instanceof HttpError && e.status === 429
                ? "limited"
                : "unavailable"
              : network
                ? "offline"
                : "error",
          e,
        );
        again = false;
        if ((temporary || network) && attempt < 6)
          timer = window.setTimeout(sync, backoff(attempt++));
      } finally {
        running = false;
        if (again && !stopped) {
          again = false;
          void sync();
        }
      }
    };
    const offline = () => report("offline");
    const events = ["online", "focus", "pageshow"];
    for (const name of events) window.addEventListener(name, sync);
    window.addEventListener("offline", offline);
    let last = 0;
    const subscription = liveQuery(() =>
      this.db.outbox.orderBy("seq").last(),
    ).subscribe({
      next: (e) => {
        if (e?.seq && e.seq > last) {
          last = e.seq;
          if (e.state === "pending") void sync();
        }
      },
      error: (e) => report("storage", e),
    });
    void sync();
    function stop() {
      generation.abort();
      stopped = true;
      clearTimeout(timer);
      subscription.unsubscribe();
      for (const name of events) window.removeEventListener(name, sync);
      window.removeEventListener("offline", offline);
    }
    return { sync, stop };
  }
}
export * from "./backup.js";
