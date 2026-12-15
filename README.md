# Mise — Todo en su lugar

Fase 1 en revisión. Registro por correo, acceso con contraseña o Google y espacio personal.

## Desarrollo con Neon sin Docker

Usa Node 24.14.0 (CI y `.nvmrc`), pnpm 11.21.0. Para la primera instalación ejecuta desde la raíz

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
openssl rand -hex 32
```

Neon es la base de desarrollo habitual. Si ya tienes el archivo raíz `.env` configurado, conserva sus valores. Para una nueva instalación copia las dos URL de la misma rama, base y rol de Neon, con TLS y los parámetros originales. Usa el valor aleatorio como secreto de Better Auth solo si aún no tienes uno. Mantén las URL fuera del historial de shell y de Git.

| Variable                                        | Uso                                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PORT` | Solo Docker. Compose usa mise, mise y 5432 por defecto.                                        |
| `POSTGRES_PASSWORD`                             | Solo Docker. Contraseña local inicial del volumen. Usa otro valor aleatorio.                   |
| `DATABASE_URL`                                  | Conexión agrupada de Neon (host con `-pooler`) para la API y Better Auth.                      |
| `DIRECT_URL`                                    | Conexión directa de Neon (host sin `-pooler`) para Prisma CLI.                                 |
| `BETTER_AUTH_SECRET`                            | Secreto estable de al menos 32 caracteres.                                                     |
| `BETTER_AUTH_URL`                               | Origen público exacto de la web, por defecto `http://localhost:5173`, sin barra final ni /api. |
| `PORT`, `WEB_PORT`                              | API 3000 y Vite 5173. Pasa WEB_PORT en la terminal y ajusta BETTER_AUTH_URL si cambia.         |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`      | Opcionales, se requieren ambas para habilitar Google.                                          |
| `TEST_DATABASE_URL`                             | Solo en la terminal de pruebas, apunta a mise_test local.                                      |

Con la base de Neon ya migrada, el arranque diario desde la raíz solo requiere conexión a Internet y este comando.

```sh
pnpm dev
```

La instalación genera el cliente Prisma y el arranque no aplica migraciones. Para cambios de esquema revisados y autorizados, confirma la base de destino antes de ejecutar `pnpm db:migrate` (prisma migrate deploy). Reinicia la API al cambiar de conexión. Si usas variables de shell para Neon, define ambas URL juntas.

Abre [Mise](http://localhost:5173/), crea una cuenta y comprueba el saludo y «Mi cocina». Recarga, cierra sesión y vuelve a entrar. En otra ventana privada registra otra cuenta. Compara los identificadores en [/api/workspaces](http://localhost:5173/api/workspaces) e intenta consultar el del otro usuario mediante `/api/workspaces/<uuid>`. Debe responder 404. Comprueba [salud](http://127.0.0.1:3000/health) y [Swagger](http://localhost:5173/api/docs). Ctrl+C detiene los servidores.

## Autenticación y API

Vite reenvía /api a la API local. Usa siempre el mismo origen en el navegador. Mantén secretos en el archivo raíz ignorado y fuera de VITE_ y apps/web. La web no guarda tokens. No se exige verificar correo y la recuperación por correo está pendiente.

- Nest publica GET /health y GET /api/providers. Requieren sesión GET /api/me, /api/workspaces, /api/workspaces/personal y /api/workspaces/:id. El documento OpenAPI está en /api/docs-json.
- Bajo /api/auth, Better Auth recibe POST JSON con Origin igual a BETTER_AUTH_URL. Usa /sign-up/email (name, email, password), /sign-in/email (email, password), /sign-out (objeto vacío), /change-password (currentPassword, newPassword) y /sign-in/social (provider google, callbackURL). GET /get-session consulta la sesión. GET /callback/google y /error completan el flujo OAuth. Evita registrar respuestas, cookies o parámetros OAuth.
- Para Google configura un cliente OAuth web en Google Cloud con origen `http://localhost:5173` y redirección exacta `http://localhost:5173/api/auth/callback/google`. Configura los usuarios de prueba del consentimiento si corresponde. Copia ambas variables privadas, reinicia la API y pulsa «Continuar con Google». No se vinculan cuentas automáticamente. Ver [guía de Google para Better Auth](https://better-auth.com/docs/authentication/google).
- En producción se prevé NODE_ENV=production, URL pública HTTPS de la SPA, proxy /api prioritario hacia Render que preserve Origin y Set-Cookie y fallback SPA. Neon usaría URL pooled con TLS en ejecución y directa para migraciones revisadas. No hay despliegue configurado.

## Alternativa local con Docker

Para usar una base local independiente conserva las URL de Neon en el archivo raíz. Define POSTGRES_PASSWORD en ese archivo con una contraseña local alfanumérica y usa los valores por defecto de Compose. En una subshell POSIX ejecuta

```sh
(
  set -e
  export DATABASE_URL="$(node --env-file=.env -p 'new URL("postgresql://mise:"+encodeURIComponent(process.env.POSTGRES_PASSWORD)+"@127.0.0.1:5432/mise").href')"
  export DIRECT_URL="$DATABASE_URL"
  pnpm db:up
  pnpm db:migrate
  pnpm dev
)
```

Tras detener los servidores usa `pnpm db:down` para conservar el volumen. Al salir de la subshell vuelven a regir las URL habituales. No se copian datos entre bases.

## Pruebas con PostgreSQL aislado

El runner de `pnpm test` sustituye ambas URL antes de cargar las pruebas. Sin TEST_DATABASE_URL se omiten dos grupos de integración y se puede probar sin Docker. Las integraciones solo admiten una URL PostgreSQL de localhost o 127.0.0.1, base mise_test y sin parámetros. Para ejecutarlos como en CI, usa una subshell POSIX y un proyecto Compose nuevo. Los datos de prueba permanecen en su volumen.

```sh
(
  set -e
  export COMPOSE_PROJECT_NAME=mise-test-$$ POSTGRES_PORT=55438 POSTGRES_USER=mise POSTGRES_DB=mise_test
  export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
  export TEST_DATABASE_URL="postgresql://mise:${POSTGRES_PASSWORD}@127.0.0.1:55438/mise_test"
  export DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL"
  trap 'docker compose down' EXIT
  pnpm db:up
  NODE_ENV=test pnpm db:migrate
  pnpm test
)
```

## Estructura

- `apps/web` contiene la SPA React, React Router, Vite y Tailwind con tema automático.
- `apps/api` contiene NestJS con Express, salud, Prisma, autenticación y autorización de espacios.
- `packages/types` y `packages/validation` comparten contratos de salud, identidad, formularios y espacios.
- `packages/domain` y `packages/sync` quedan preparados sin lógica de producto.

TypeScript compila los paquetes y la API en orden de dependencias. Vite compila la web. Las versiones directas están fijadas y pnpm exige motores y dependencias pares compatibles. Se eligió TypeScript 6.0.3 porque typescript-eslint 8.76.0 requiere una versión inferior a 6.1. Consulta las guías de [Vite](https://vite.dev/guide/), [Nest](https://docs.nestjs.com/first-steps) y [pnpm](https://pnpm.io/workspaces).

## Compilación por proyecto

Ejecuta `pnpm --filter @mise/api build` y sustituye `api` por `web`, `domain`, `types`, `validation` o `sync` según corresponda. Los proyectos TypeScript referenciados se compilan automáticamente. La web se empaqueta con Vite y se comprueba con `pnpm --filter @mise/web typecheck`. Para ejecutar solo la API después de compilar usa `pnpm --filter @mise/api start`. El comando raíz `pnpm watch` recompila paquetes y API sin iniciar servidores.

## Validación

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

`pnpm format` aplica Prettier. `pnpm typecheck` también genera los artefactos de los proyectos referenciados. `pnpm test` incluye el build y usa el runner de Node para probar HTTP local, el contrato de salud, CORS, puertos inválidos y los recursos de la web. GitHub Actions ejecuta los controles y prueba PostgreSQL en cada push y pull request.

El despliegue queda pendiente. La arquitectura prevista usa Vercel para la SPA, Render para la API y Neon para PostgreSQL. Ver [arquitectura](docs/ARCHITECTURE.md) y [plan](docs/ROADMAP.md).
