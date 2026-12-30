import { ShoppingPoll, ShoppingSchedule } from "./shopping-poll.js";
import {
  pageSchema,
  sharedAccessSchema,
  resultsSchema,
  type Access,
} from "@mise/validation";
import { LocalStore, scope, valid, liveQuery } from "./store.js";
import {
  Deferred,
  HttpError,
  maxRetries,
  RetryWindow,
  type Trigger,
} from "./retry.js";
export * from "./store.js";
export { backoff, HttpError } from "./retry.js";
export function parseAccess(raw: unknown) {
  const result = sharedAccessSchema.safeParse(raw);
  if (!result.success) throw new HttpError(426);
  return result.data;
}
export function syncQuery(a: Access) {
  return new URLSearchParams({
    workspaceId: a.workspace.id,
    membershipId: a.workspace.membershipId,
  }).toString();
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
  | "invalid"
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
export class Engine {
  constructor(
    readonly db: LocalStore,
    private request: Requester,
    private verified: (a: Access) => Promise<void>,
  ) {}
  async run(
    signal: AbortSignal = new AbortController().signal,
    schedule: ShoppingSchedule = new ShoppingSchedule(this.db),
    trigger: Trigger = "direct",
    retryId?: string,
    onAccess?: () => void,
  ) {
    const periodic = trigger === "poll";
    const retries = new RetryWindow(this.db);
    signal.throwIfAborted();
    this.db.assertActive();
    // A focus or manual turn queued behind a successful retry must not
    // repeat it. A later edit is still observed through the outbox.
    const observed =
      retryId ?? (periodic ? undefined : (await retries.read())?.id);
    let active = false,
      first = true;
    const check = () => {
      signal.throwIfAborted();
      this.db.assertActive();
    };
    const send = async (path: string, body?: unknown, context?: string) => {
      check();
      const value = await cancellable(
        signal,
        this.request(path, body, signal, context),
      );
      check();
      return value;
    };
    let more = true,
      reset = false;
    const work = async () => {
      first = false;
      // A retained confirmation can release review while an earlier
      // access response is in flight. That turn cannot authorize a push.
      const held =
        this.db.account.workspace.role === "OWNER" &&
        (await this.db.meta.get("review")) !== undefined;
      onAccess?.();
      const a = parseAccess(await send("/workspaces/access"));
      if (!valid(a)) throw new HttpError(401);
      if (scope(a) !== scope(this.db.account)) throw new AccountChanged();

      if (this.db.account.context && a.context !== this.db.account.context)
        throw new AccountChanged();
      await cancellable(signal, this.verified(a));
      check();
      if (periodic && !a.workspace.hasOtherMembers) return false;
      const workspaceId = a.workspace.id;
      const bootstrap = async () => {
        const page = pageSchema.parse(
          await send("/sync/bootstrap?" + syncQuery(a), undefined, a.context),
        );
        if (page.hasMore) throw new Error("Incomplete snapshot");
        await this.db.applyPage(page, true, signal);
        check();
        return page.nextCursor;
      };
      const cursor = (await this.db.meta.get("cursor")) ?? (await bootstrap());
      check();
      const reviewing = await this.db.meta.get("review");
      if (held && reviewing === undefined) return true;
      const batch = reviewing ? [] : await this.db.batch();
      check();
      if (batch.length) {
        active = true;
        // A native dialog can pause a tab while it prepares a batch.
        // Read both fences again in a fresh IDB transaction at dispatch.
        if (a.workspace.role === "OWNER") {
          const [owner, review] = await this.db.meta.bulkGet([
            "owner",
            "review",
          ]);
          check();
          if (owner !== a.workspace.membershipId) throw new AccountChanged();
          if (review !== undefined) return false;
        }
        const results = resultsSchema.parse(
          await send(
            "/sync/push",
            {
              workspaceId,
              membershipId: a.workspace.membershipId,
              operations: batch.map((e) => e.op),
            },
            a.context,
          ),
        );
        await this.db.acknowledge(batch, results, signal);
        check();
      }
      try {
        const page = pageSchema.parse(
          await send(
            "/sync/pull?" +
              syncQuery(a) +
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
        active ||= page.records.length > 0;
        await this.db.applyPage(page, false, signal);
        check();
        if (page.hasMore) return true;
      } catch (e) {
        if (reset || !(e instanceof HttpError && e.status === 410)) throw e;
        reset = true;
        await bootstrap();
      }
      const pending =
        !reviewing &&
        !!(await this.db.outbox.where("state").equals("pending").count());
      // Publish before RetryWindow clears the retry and releases the turn
      // lock. A queued poll then observes the new deadline.
      if (!pending && a.workspace.hasOtherMembers)
        await schedule.success(active, periodic);
      return pending;
    };
    while (more) {
      check();
      more = await navigator.locks.request(
        this.db.name,
        { signal },
        async () => {
          if (first && periodic && !(await schedule.due())) return false;
          return retries.turn(
            signal,
            trigger,
            first ? observed : undefined,
            work,
          );
        },
      );
    }
  }
  start(report: (s: State, error?: unknown) => void) {
    const generation = new AbortController();
    let stopped = false,
      running = false,
      again = false,
      timer: number | undefined;
    let shopping = false;
    let pendingEdit = false;
    let lastSuccess = 0;
    const poll = new ShoppingPoll(
      this.db,
      (signal) => sync("poll", signal),
      (e) => report("storage", e),
    );
    const update = () =>
      poll.update(
        !stopped && shopping && this.db.account.workspace.hasOtherMembers,
      );
    // Only share a resume signal until the access request is dispatched.
    // A later focus must validate again even if the first response is pending.
    let resumePending = false;
    const resume = () => {
      if (resumePending) return;
      if (!running && navigator.onLine) resumePending = true;
      void sync();
    };
    const trigger = () => {
      void sync();
    };
    const retries = new RetryWindow(this.db);
    let waiting: { unsubscribe(): void } | undefined;
    const cancelRetry = () => {
      waiting?.unsubscribe();
      waiting = undefined;
      clearTimeout(timer);
      timer = undefined;
    };
    const sync = async (
      trigger: Trigger = "ordinary",
      periodic?: AbortSignal,
      retryId?: string,
    ) => {
      if (stopped) return;
      if (running) {
        if (!periodic && !retryId) again = true;
        return;
      }
      if (periodic && (timer !== undefined || periodic.aborted)) return;
      cancelRetry();
      if (!navigator.onLine) {
        report("offline");
        return;
      }
      running = true;
      report("busy");
      try {
        await this.run(
          periodic ?? generation.signal,
          poll,
          trigger,
          retryId,
          () => {
            resumePending = false;
          },
        );
        pendingEdit = false;
        lastSuccess = Date.now();
        if (!stopped) report("ready");
      } catch (e) {
        if (stopped) return;
        if (periodic?.aborted) {
          report(navigator.onLine ? "ready" : "offline");
          return;
        }
        if (
          e instanceof HttpError &&
          [401, 403, 404, 409, 426].includes(e.status)
        ) {
          stop();
          report(
            e instanceof AccountChanged || e.status === 409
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
        if (e instanceof HttpError && e.status === 400) {
          report("invalid");
          again = false;
          return;
        }
        const temporary =
          (e instanceof HttpError && (e.status >= 500 || e.status === 429)) ||
          (e instanceof DOMException && e.name === "TimeoutError");
        const network =
          e instanceof TypeError ||
          (e instanceof Deferred && e.status === 0) ||
          !navigator.onLine;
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
        if (e instanceof Deferred) {
          // A peer may finish the retry. Clear the stale error without
          // starting another turn or turning a poll into background traffic.
          waiting = liveQuery(() => retries.read()).subscribe({
            next: (retry) => {
              if (stopped || running || !waiting) return;
              clearTimeout(timer);
              timer = undefined;
              if (!retry) {
                cancelRetry();
                if (navigator.onLine) report("ready");
              } else if (
                retry.failures <= maxRetries &&
                (!retry.periodic || pendingEdit)
              ) {
                timer = window.setTimeout(
                  () => {
                    void sync("retry", undefined, retry.id);
                  },
                  Math.max(0, retry.due - Date.now()),
                );
              }
            },
            error: (error) => report("storage", error),
          });
        }
      } finally {
        resumePending = false;
        running = false;
        update();
        if (again && !stopped) {
          again = false;
          void sync();
        }
      }
    };
    const offline = () => {
      cancelRetry();
      poll.stop();
      report("offline");
    };
    const visible = () => {
      update();
      if (document.visibilityState === "visible") resume();
    };
    if (typeof document !== "undefined")
      document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", resume);
    const events = ["online", "pageshow"];
    for (const name of events) window.addEventListener(name, trigger);
    window.addEventListener("offline", offline);
    let last = 0;
    const subscription = liveQuery(() =>
      this.db.outbox.orderBy("seq").last(),
    ).subscribe({
      next: (e) => {
        if (e?.seq && e.seq > last) {
          last = e.seq;
          if (e.state === "pending") {
            pendingEdit = true;
            void sync();
          }
        }
      },
      error: (e) => report("storage", e),
    });
    void sync("startup");
    function stop() {
      poll.stop();
      generation.abort();
      stopped = true;
      cancelRetry();
      subscription.unsubscribe();
      if (typeof document !== "undefined")
        document.removeEventListener("visibilitychange", visible);
      for (const name of events) window.removeEventListener(name, trigger);
      window.removeEventListener("focus", resume);
      window.removeEventListener("offline", offline);
    }
    return {
      sync: () => sync(),
      stop,
      setShopping: (open: boolean) => {
        const entering = open && !shopping;
        shopping = open;
        // Reuse a recent turn when navigating back and forth through Today.
        if (
          entering &&
          !running &&
          document.visibilityState === "visible" &&
          Date.now() - lastSuccess >= 20000
        )
          trigger();
        update();
      },
    };
  }
}
export * from "./backup.js";
