import { storageMessage, StaleEdit } from "@mise/sync";
export const recipeErrors: Record<string, string> = {
  expired: "Tu autorización local venció. Inicia sesión otra vez.",
  "missing-ingredient":
    "Falta un ingrediente. Edita la receta, reemplázalo y vuelve a confirmar tu edición.",
  "missing-side": "Revisa el acompañamiento vinculado.",
  duplicate: "Ese ingrediente ya existe. Usa el existente o elige otro nombre.",
  "in-use":
    "Hay recetas que usan este ingrediente o acompañamiento, o existen alias vinculados. Revisa los vínculos.",
  "too-large":
    "La receta supera los 16 000 bytes. Acorta las instrucciones o las notas.",
};
export function explain(e: unknown) {
  if (e instanceof StaleEdit) return e.message;
  return (e instanceof Error && recipeErrors[e.message]) || storageMessage(e);
}
