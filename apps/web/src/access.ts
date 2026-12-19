import { createContext } from "react";
import { Grants, valid, scope } from "@mise/sync";
import { accessSchema, protocol, type Access } from "@mise/validation";
import { ApiError, request, restore, type SessionState } from "./session";

// Carries the existing Account cancellation signal to private, deferred views.
export const AuthorizationLifetime = createContext<AbortSignal | null>(null);
export const grants = new Grants();
export const gateKey = "mise-access-v2";
export type Denial = "auth" | "forbidden" | "missing" | "closing";
type Cached = Access & { generation?: string; continuity?: string | null };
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
export function allowed(account: Cached) {
  return (
    valid(account) &&
    account.continuity === continuity() &&
    !!account.generation &&
    marker() === account.generation
  );
}
export function block(reason: Denial | "signed-out") {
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
      cached.protocol === protocol &&
      accessSchema.safeParse(cached).success &&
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
      if (!manual && initial?.startsWith("login-")) throw new Error("auth");
      if (!manual && (initial === "forbidden" || initial === "missing"))
        throw new Error(initial);
      if (!navigator.onLine) {
        throw new Error(cached && !valid(cached) ? "expired" : "offline");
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
      if (result.kind !== "active") return result;
      if (initial === "auth" && !manual) throw new Error("auth");
      if (!valid(result) || result.protocol !== protocol || !result.context) {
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
      const grant = { ...result, generation, continuity: stamp };
      await grants.access.put(grant, "active");
      check();
      if (generation) localStorage.setItem(gateKey, generation);
      return grant;
    },
  );
}
