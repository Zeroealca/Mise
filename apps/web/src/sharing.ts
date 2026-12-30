import {
  sharingRequests,
  sharingResponses,
  sharingReason,
  type SharingResponse,
  type SharingRequest,
} from "@mise/validation/sharing";
import type { Access } from "@mise/validation";
import { ApiError, WorkspaceError, request } from "./session";
import { TransitionBlocked } from "./kitchen-transition";
const paths = {
  members: "members",
  invites: "invites",
  rename: "rename",
  issue: "invites",
  revoke: "invites/revoke",
  preview: "invites/preview",
  accept: "invites/accept",
  leave: "leave",
  remove: "remove",
};
export type Action = keyof typeof paths;
export async function command<K extends Action>(
  account: Access,
  action: K,
  params: Omit<SharingRequest<K>, "workspaceId" | "membershipId">,
  signal?: AbortSignal,
): Promise<SharingResponse<K>> {
  const { id: workspaceId, membershipId } = account.workspace;
  const body = sharingRequests[action].parse({
    ...params,
    workspaceId,
    membershipId,
  });
  const list = action === "members" || action === "invites";
  const url =
    "/workspaces/" +
    paths[action] +
    (list ? "?" + new URLSearchParams(body as Record<string, string>) : "");
  const result = await request(
    url,
    list ? undefined : body,
    signal,
    account.context,
  );
  return sharingResponses[action].parse(result) as SharingResponse<K>;
}
export const invalidCode = "El código no es válido o ya no está disponible.";
export function describe(error: unknown) {
  if (error instanceof TransitionBlocked) return error.message;
  if (error instanceof ApiError) {
    const reason = sharingReason.safeParse(
      error instanceof WorkspaceError ? error.reason : null,
    ).data;
    if (reason === "invalid-invite") return invalidCode;
    if (reason === "name-changed")
      return "Cambió el nombre de la cocina. Vuelve a comprobarlo y confirma de nuevo.";
    if (reason === "has-members")
      return "Tu cocina tiene miembros. Primero deben salir o debes retirar su acceso.";
    if (error.status === 429)
      return error instanceof WorkspaceError &&
        error.issuing &&
        reason === "quota"
        ? "Demasiadas solicitudes. Se pueden generar diez códigos por hora. Espera a que se libere un cupo."
        : "Demasiadas solicitudes. Espera un minuto antes de reintentar.";
    if (error.status === 404)
      return "Ya no está disponible. Actualiza la lista.";
    if (error.status === 400) return "Revisa los datos antes de continuar.";
    if (error.status === 426) return "Actualiza Mise para continuar.";
  }
  return "No pudimos confirmar el resultado. Comprueba la conexión y actualiza antes de volver a intentarlo.";
}
