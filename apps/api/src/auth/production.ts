import { APIError } from "better-auth/api";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { loginSchema } from "@mise/validation";

export const denied = () =>
  new APIError("FOUND", undefined, {
    location: "/ingresar?error=access_denied",
  });
const normalize = (email: string) => email.trim().toLowerCase();
type Profile = { email: string; sub: string };
const tag = ({ email, sub }: Profile) =>
  "g1_" +
  createHash("sha256")
    .update(JSON.stringify([email, sub]))
    .digest("hex") +
  "_";

export function productionPolicy() {
  if (process.env.RENDER === "true" && process.env.NODE_ENV !== "production")
    throw new Error("Invalid Render environment");
  if (process.env.NODE_ENV !== "production") return null;
  const env = process.env;
  const addresses = (env.ALLOWED_EMAILS ?? "").split(",").map(normalize);
  const key = env.MISE_PROXY_SECRET;
  if (
    !key ||
    !/^[a-f0-9]{64}$/i.test(key) ||
    key === env.BETTER_AUTH_SECRET ||
    !env.GOOGLE_CLIENT_ID?.trim() ||
    !env.GOOGLE_CLIENT_SECRET?.trim() ||
    !addresses.every(
      (email) => loginSchema.shape.email.safeParse(email).success,
    )
  )
    throw new Error("Invalid production authentication configuration");
  const allowed = new Set(addresses);
  // Bind the provider claims to this callback, never to a process-wide last login.
  const current = new AsyncLocalStorage<{ profile?: Profile }>();
  return {
    key,
    current,
    mapProfileToUser(profile: {
      email: string;
      email_verified: boolean;
      sub: string;
    }) {
      const scope = current.getStore();
      const email = normalize(profile.email);
      if (
        !scope ||
        profile.email_verified !== true ||
        !allowed.has(email) ||
        !profile.sub?.trim()
      )
        throw denied();
      scope.profile = { email, sub: profile.sub };
      return { email };
    },
    permits(user: { email: string; emailVerified: boolean }) {
      return (
        user.emailVerified &&
        current.getStore()?.profile?.email === normalize(user.email)
      );
    },
    stamp(token: string) {
      const profile = current.getStore()?.profile;
      return profile ? tag(profile) + token : null;
    },
    accepts(
      user: { email: string; emailVerified: boolean },
      token: string,
      subjects: string[],
    ) {
      const email = normalize(user.email);
      return (
        user.emailVerified &&
        allowed.has(email) &&
        subjects.some((sub) => token.startsWith(tag({ email, sub })))
      );
    },
  };
}
