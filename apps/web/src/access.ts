import { createContext } from "react";
import { Grants, LocalStore, valid, scope, syncQuery } from "@mise/sync";
import {
  sharedAccessSchema,
  sharedProtocol,
  pageSchema,
  type Access,
} from "@mise/validation";
import { ApiError, request, restore, type SessionState } from "./session";

// Carries the existing Account cancellation signal to private, deferred views.
export const AuthorizationLifetime = createContext<AbortSignal | null>(null);
export const grants = new Grants();
export const gateKey = "mise-access-v2";
export type Denial = "auth" | "forbidden" | "missing" | "closing" | "upgrade";
type Cached = Access & {
  validatedAt?: number;
  generation?: string;
  continuity?: string | null;
};
export const channel =
  typeof BroadcastChannel === "function" ? new BroadcastChannel(gateKey) : null;
const marker = () => localStorage.getItem(gateKey);
const cookieName =
  location.protocol === "https:" ? "__Host-mise-continuity" : "mise-continuity";
function continuity() {
  const matches = document.cookie
    .split("; ")
    .filter((part) => part.startsWith(cookieName + "="));
  return matches.length === 1
    ? matches[0]!.slice(cookieName.length + 1) || null
    : null;
}
// Mark the transition before dispatch. A pending validation may already hold
// the lock, so invalidate its snapshot before waiting for exclusive access.
export async function authenticate(path: string, body: unknown) {
  const transition = "login-" + crypto.randomUUID();
  localStorage.setItem(gateKey, transition);
  channel?.postMessage("transition");
  return navigator.locks.request(gateKey, async () => {
    if (marker() !== transition)
      throw new DOMException("Superseded", "AbortError");
    try {
      await grants.access.delete("active");
      return await request(path, body);
    } finally {
      if (marker() === transition) localStorage.setItem(gateKey, "signed-out");
    }
  });
}
export function validated(a: Access) {
  const validatedAt = Date.now();
  const grantExpiresAt =
    a.workspace.role === "OWNER"
      ? a.expiresAt
      : new Date(
          Math.min(
            Date.parse(a.expiresAt),
            Date.parse(a.grantExpiresAt),
            validatedAt + 86400000,
          ),
        ).toISOString();
  return { ...a, validatedAt, grantExpiresAt };
}
const storedSchema = sharedAccessSchema.strip();
function memberTimeValid(account: Cached) {
  if (account.workspace.role !== "MEMBER") return true;
  const now = Date.now();
  return (
    !!account.validatedAt &&
    now >= account.validatedAt - 60000 &&
    now < account.validatedAt + 86400000 &&
    now < Date.parse(account.grantExpiresAt) &&
    now < Date.parse(account.expiresAt)
  );
}
export function continuous(account: Cached) {
  return (
    valid(account) &&
    account.protocol === sharedProtocol &&
    !!account.validatedAt &&
    memberTimeValid(account) &&
    account.continuity === continuity()
  );
}
export function allowed(account: Cached) {
  return (
    continuous(account) &&
    !!account.generation &&
    marker() === account.generation
  );
}
// Recheck local publication after suspension without initiating a login or
// requiring the network. A later grant for the same user is not continuity.
export function stillPublished(account: Cached) {
  return grants.transaction("r", grants.access, async () => {
    const active: Cached | undefined = await grants.access.get("active");
    return (
      !!active &&
      storedSchema.safeParse(active).success &&
      !(await grants.access.get("closing")) &&
      !!active.continuity &&
      active.generation === account.generation &&
      active.context === account.context &&
      scope(active) === scope(account) &&
      allowed(active) &&
      allowed(account)
    );
  });
}
export function block(
  reason: Denial | "signed-out" | "checking" | "grant-expired",
) {
  // Revoke independently in both stores. The localStorage marker carries no identity.
  try {
    localStorage.setItem(gateKey, reason);
  } catch (error) {
    // A third, best-effort veto if both local stores fail.
    document.cookie =
      cookieName +
      "=; Max-Age=0; Path=/; SameSite=Lax" +
      (location.protocol === "https:" ? "; Secure" : "");
    throw error;
  } finally {
    channel?.postMessage(reason);
  }
}
export async function invalidate(reason: Denial | "signed-out") {
  try {
    block(reason);
  } finally {
    await grants.transaction("rw", grants.access, async () => {
      if (reason === "closing") {
        const active = await grants.access.get("active");
        if (active) await grants.access.put(active, "closing");
      }
      await grants.access.delete("active");
    });
  }
}
// Prepare the owner's existing database before publishing a grant. A crash
// between databases leaves the generation blocked. Each step is repeatable.
async function prepareOwner(a: Access, signal: AbortSignal, check: () => void) {
  if (a.workspace.role !== "OWNER") return;
  const db = new LocalStore(a);
  const id = a.workspace.membershipId;
  try {
    await navigator.locks.request(db.name, { signal }, async () => {
      check();
      const previous = await db.meta.get("owner");
      if (previous === id) return;
      const pending = await db.outbox.count();
      const refresh = previous !== undefined || pending > 0;
      check();
      const page = refresh
        ? pageSchema.parse(
            await request(
              "/sync/bootstrap?" + syncQuery(a),
              undefined,
              signal,
              a.context,
            ),
          )
        : null;
      check();
      if (page?.hasMore) throw new Error("incomplete");
      await db.transaction("rw", db.tables, async () => {
        check();
        if (page) await db.applyPage(page, true, signal);
        if (await db.outbox.where("state").equals("pending").count())
          await db.meta.put(id, "review");
        else await db.meta.delete("review");
        await db.meta.put(id, "owner");
        check();
      });
    });
  } finally {
    db.close();
  }
}

export async function loadAccess(
  signal: AbortSignal,
  manual: boolean,
): Promise<SessionState> {
  // A network operation in another tab must not delay a valid local read.
  const local = await grants.transaction("r", grants.access, async () => {
    const cached: Cached | undefined = await grants.access.get("active");
    if (
      cached?.continuity &&
      cached.context &&
      cached.protocol === sharedProtocol &&
      storedSchema.safeParse(cached).success &&
      allowed(cached) &&
      !(await grants.access.get("closing"))
    )
      return cached;
    return undefined;
  });
  signal.throwIfAborted();
  if (local && allowed(local)) return { ...local, kind: "active" };
  return navigator.locks.request(
    gateKey,
    { signal },
    async (): Promise<SessionState> => {
      let initial = marker();
      let stamp = continuity();
      const check = () => {
        signal.throwIfAborted();
        if (marker() !== initial || stamp !== continuity())
          throw new DOMException("Access changed", "AbortError");
      };
      const cached: Cached | undefined = await grants.access.get("active");
      const closing = await grants.access.get("closing");
      check();
      if (initial === "closing" || closing) {
        if (!navigator.onLine) throw new Error("closing");
        const target = closing ?? cached;
        if (target?.context) {
          try {
            await request("/auth/sign-out", {}, signal, target.context);
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 401))
              throw new Error("closing");
          }
        }
        stamp = continuity();
        check();
        await grants.access.bulkDelete(["active", "closing"]);
        check();
        localStorage.setItem(gateKey, "signed-out");
        initial = "signed-out";
      }
      if (
        !manual &&
        cached &&
        storedSchema.safeParse(cached).success &&
        cached.continuity &&
        allowed(cached) &&
        !closing
      )
        return { ...cached, kind: "active" };
      const updating = !!cached && cached.protocol !== sharedProtocol;
      // Once expiry or a clock rollback has been observed, a restart must
      // not revive that generation even if the wall clock changes again.
      const sharedExpired =
        initial === "grant-expired" ||
        (!!cached && !updating && !memberTimeValid(cached));
      if (sharedExpired && cached?.generation === initial) {
        block("grant-expired");
        initial = "grant-expired";
      }
      if (!manual && initial === "upgrade") throw new Error("upgrade");
      if (!manual && initial?.startsWith("login-")) throw new Error("auth");
      if (!manual && (initial === "forbidden" || initial === "missing"))
        throw new Error(initial);
      if (!navigator.onLine) {
        throw new Error(
          updating
            ? "update"
            : sharedExpired
              ? "grantExpired"
              : cached && !valid(cached)
                ? "expired"
                : "offline",
        );
      }
      // After an identity change a transient response must leave the old view
      // blocked until explicit recovery, even when a new cookie is present.
      const coldStart = manual || (!cached && !initial);
      const result = await restore(
        signal,
        async () => {
          check();
          if (initial !== "signed-out") {
            await invalidate("signed-out");
            initial = "signed-out";
          }
        },
        coldStart,
      );
      check();
      if (result.kind === "unavailable" && (updating || sharedExpired))
        throw new Error(updating ? "validationUnavailable" : "grantExpired");
      if (result.kind !== "active") return result;
      if (initial === "auth" && !manual) throw new Error("auth");
      if (
        !valid(result) ||
        result.protocol !== sharedProtocol ||
        !result.context
      ) {
        localStorage.setItem(gateKey, "blocked");
        await grants.access.delete("active");
        throw new Error(valid(result) ? "upgrade" : "expired");
      }
      const same =
        cached &&
        allowed(cached) &&
        scope(cached) === scope(result) &&
        cached.context === result.context;
      const generation = same ? cached.generation : crypto.randomUUID();
      if (!same) {
        localStorage.setItem(gateKey, "checking");
        initial = "checking";
      }
      const grant = {
        ...validated(result),
        kind: "active" as const,
        generation,
        continuity: stamp,
      };
      await prepareOwner(grant, signal, check);
      check();
      await grants.access.put(grant, "active");
      check();
      if (generation) localStorage.setItem(gateKey, generation);
      return {
        ...grant,
        changedKitchen:
          !!cached &&
          storedSchema.safeParse(cached).success &&
          cached.user.id === grant.user.id &&
          scope(cached) !== scope(grant),
      };
    },
  );
}
