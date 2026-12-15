import { identitySchema, workspaceSchema } from "@mise/validation";
import type { Identity, Workspace } from "@mise/types";
export type SessionState =
  | { kind: "loading" | "unavailable" }
  | { kind: "guest"; google: boolean }
  | { kind: "active"; user: Identity; workspace: Workspace };

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number) {
    super();
    this.status = status;
  }
}
export async function request(path: string, body?: unknown) {
  const response = await fetch("/api" + path, {
    signal: AbortSignal.timeout(12000),
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<unknown>;
}
export async function restore(): Promise<SessionState> {
  try {
    const user = identitySchema.parse(await request("/me"));
    const workspace = workspaceSchema.parse(
      await request("/workspaces/personal"),
    );
    return { kind: "active", user, workspace };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      const providers = await request("/providers").catch(() => null);
      return {
        kind: "guest",
        google:
          !!providers &&
          typeof providers === "object" &&
          "google" in providers &&
          providers.google === true,
      };
    }
    return { kind: "unavailable" };
  }
}
export function redirectFor(state: SessionState, path: string) {
  if (state.kind === "active" && path !== "/") return "/";
  if (state.kind === "guest" && path !== "/ingresar" && path !== "/registro")
    return "/ingresar";
  return null;
}
export function errorText(error: unknown) {
  if (error instanceof ApiError) {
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
