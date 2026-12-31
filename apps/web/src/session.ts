import { sharedProtocol, type Access } from "@mise/validation";
import { HttpError, parseAccess } from "@mise/sync";
export class WorkspaceError extends HttpError {
  readonly reason: unknown;
  readonly issuing: boolean;
  constructor(status: number, reason: unknown, issuing = false) {
    super(status);
    this.reason = reason;
    this.issuing = issuing;
  }
}
export { HttpError as ApiError };
export type SessionState =
  | { kind: "loading" | "unavailable" }
  | { kind: "guest"; google: boolean; googleOnly: boolean }
  | ({ kind: "active"; changedKitchen?: boolean } & Access);

export async function request(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  context?: string,
  timeout = path === "/auth/sign-in/social" || path === "/auth/sign-out"
    ? 95000
    : 12000,
) {
  const response = await fetch("/api" + path, {
    signal: AbortSignal.any([
      AbortSignal.timeout(timeout),
      ...(signal ? [signal] : []),
    ]),
    headers: {
      ...(path.startsWith("/sync/")
        ? {
            "X-Mise-Sections": "1",
            "X-Mise-Links": "1",
            "X-Mise-Pantry": "1",
            "X-Mise-Side-Groups": "1",
          }
        : {}),
      ...(path === "/sync/push" &&
      (body as { operations?: { entity: string }[] })?.operations?.[0]
        ?.entity === "plan"
        ? { "X-Mise-Plan": "1" }
        : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(path === "/workspaces/access" || context
        ? { "X-Mise-Sync": String(sharedProtocol) }
        : {}),
      ...(context ? { "X-Mise-Context": context } : {}),
    },
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) {
    if (context && path.startsWith("/workspaces/")) {
      const problem = await response.json().catch(() => null);
      throw new WorkspaceError(
        response.status,
        problem?.reason,
        path === "/workspaces/invites" && !!body,
      );
    }
    const retry = response.headers.get("Retry-After");
    const delay =
      retry && /^\d+$/.test(retry)
        ? Number(retry) * 1000
        : Date.parse(retry ?? "") - Date.now();
    throw new HttpError(
      response.status,
      Math.min(2147483647, Math.max(0, delay || 0)),
    );
  }
  return response.json() as Promise<unknown>;
}
// Only anonymous startup and explicit reauthentication use this longer GET budget.
export async function readAccess(signal?: AbortSignal) {
  const budget = AbortSignal.timeout(95000);
  const combined = signal ? AbortSignal.any([budget, signal]) : budget;
  try {
    return await request(
      "/workspaces/access",
      undefined,
      combined,
      undefined,
      70000,
    );
  } catch (error) {
    if (
      combined.aborted ||
      !(
        (error instanceof DOMException && error.name === "TimeoutError") ||
        (error instanceof HttpError && [502, 503, 504].includes(error.status))
      )
    )
      throw error;
    await new Promise((resolve) =>
      setTimeout(resolve, 1000 + Math.random() * 1000),
    );
    combined.throwIfAborted();
    return request("/workspaces/access", undefined, combined, undefined, 70000);
  }
}
export async function restore(
  signal?: AbortSignal,
  onGuest?: () => Promise<void>,
  coldStart = true,
): Promise<SessionState> {
  try {
    return {
      kind: "active",
      ...parseAccess(
        await (coldStart
          ? readAccess(signal)
          : request("/workspaces/access", undefined, signal)),
      ),
    };
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      await onGuest?.();
      const providers = await request("/providers", undefined, signal).catch(
        () => null,
      );
      const googleOnly =
        !!providers &&
        typeof providers === "object" &&
        "googleOnly" in providers &&
        providers.googleOnly === true;
      if (import.meta.env?.VERCEL_BUILD && !googleOnly)
        return { kind: "unavailable" };
      return {
        kind: "guest",
        googleOnly,
        google:
          !!providers &&
          typeof providers === "object" &&
          "google" in providers &&
          providers.google === true,
      };
    }
    if (
      error instanceof HttpError &&
      [400, 403, 404, 409, 426].includes(error.status)
    )
      throw error;
    return { kind: "unavailable" };
  }
}
export function redirectFor(state: SessionState, path: string) {
  if (state.kind === "active" && path !== "/") return "/";
  if (state.kind === "guest" && state.googleOnly && path === "/registro")
    return "/ingresar";
  if (state.kind === "guest" && path !== "/ingresar" && path !== "/registro")
    return "/ingresar";
  return null;
}
export function errorText(error: unknown) {
  if (error instanceof HttpError) {
    if (error.status >= 500)
      return "El servidor de Mise no pudo completar la solicitud. Inténtalo de nuevo en unos minutos.";
    if (error.status === 401) return "Correo o contraseña incorrectos.";
    if (error.status === 429)
      return "Demasiados intentos. Espera un minuto y vuelve a probar.";
    if (error.status === 422)
      return "No pudimos crear la cuenta. Si ya tienes una, inicia sesión.";

    return "No pudimos completar la solicitud. Revisa los datos e inténtalo otra vez.";
  }
  return "No pudimos conectar con Mise. Comprueba tu conexión e inténtalo de nuevo.";
}
