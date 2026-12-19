import { useState } from "react";
import { Link } from "react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { authFormSchema } from "@mise/validation";
import { authenticate } from "./access";
import { errorText } from "./session";

type Fields = { name?: string | undefined; email: string; password: string };
export function AuthForm({
  signup,
  google,
  googleOnly,
  refresh,
}: {
  signup: boolean;
  google: boolean;
  googleOnly: boolean;
  refresh: () => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Fields>({ resolver: zodResolver(authFormSchema(signup)) });
  const [message, setMessage] = useState(
    new URLSearchParams(location.search).has("error")
      ? "No se pudo iniciar sesión con Google."
      : "",
  );
  const [redirecting, setRedirecting] = useState(false);
  async function submit(fields: Fields) {
    setMessage("");
    try {
      await authenticate(
        signup ? "/auth/sign-up/email" : "/auth/sign-in/email",
        fields,
      );
      refresh();
    } catch (e) {
      setMessage(errorText(e));
    }
  }
  async function social() {
    setRedirecting(true);
    try {
      const result = await authenticate("/auth/sign-in/social", {
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/ingresar",
        disableRedirect: true,
      });
      if (
        !result ||
        typeof result !== "object" ||
        !("url" in result) ||
        typeof result.url !== "string" ||
        new URL(result.url).origin !== "https://accounts.google.com"
      )
        throw new Error();
      location.assign(result.url);
    } catch (e) {
      setMessage(errorText(e));
      setRedirecting(false);
    }
  }
  function field(
    key: keyof Fields,
    label: string,
    type: string,
    autoComplete: string,
  ) {
    return (
      <label>
        {label}
        <input
          aria-invalid={!!errors[key]}
          aria-describedby={errors[key] ? key : undefined}
          type={type}
          autoComplete={autoComplete}
          required
          {...register(key)}
        />
        {errors[key] && (
          <span id={key} role="alert">
            {errors[key].message}
          </span>
        )}
      </label>
    );
  }
  if (googleOnly)
    return (
      <section className="grid gap-4">
        <h2>Iniciar sesión</h2>
        <button disabled={redirecting} onClick={social}>
          {redirecting
            ? "Iniciando el servidor y abriendo Google…"
            : "Continuar con Google"}
        </button>
        {message && <p role="alert">{message}</p>}
      </section>
    );
  const title = signup ? "Crear cuenta" : "Iniciar sesión";
  return (
    <form noValidate onSubmit={handleSubmit(submit)}>
      <h2>{title}</h2>
      <fieldset disabled={isSubmitting || redirecting} className="grid gap-4">
        {signup && field("name", "Nombre", "text", "name")}
        {field("email", "Correo electrónico", "email", "email")}
        {field(
          "password",
          signup ? "Contraseña (mínimo 8 caracteres)" : "Contraseña",
          "password",
          signup ? "new-password" : "current-password",
        )}
        {signup && (
          <p className="text-sm">
            Guarda tu contraseña. Aún no hay recuperación por correo.
          </p>
        )}
        <button>{isSubmitting ? "Un momento…" : title}</button>
        {google && (
          <button type="button" className="secondary" onClick={social}>
            {redirecting ? "Abriendo Google…" : "Continuar con Google"}
          </button>
        )}
      </fieldset>
      {message && <p role="alert">{message}</p>}
      <p className="mt-5 text-center">
        {signup ? "¿Ya tienes cuenta? " : "¿Primera vez aquí? "}
        <Link to={signup ? "/ingresar" : "/registro"}>
          {signup ? "Inicia sesión" : "Crea tu cuenta"}
        </Link>
      </p>
    </form>
  );
}
