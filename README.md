# Mise — Todo en su lugar

Fase 0. La pantalla de inicio y el endpoint de salud funcionan sin base de datos ni credenciales. La web no espera a la API.

## Inicio local

Usa Node 24.14.0 (versión de CI en `.nvmrc`) y pnpm 11.21.0. Con nvm y Corepack puedes ejecutar `nvm install` y `corepack enable pnpm`. Desde la raíz ejecuta

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Abre [Mise](http://localhost:5173/) y comprueba [GET /health](http://127.0.0.1:3000/health) en otra pestaña. Debe devolver `{"status":"ok"}`. Usa Ctrl+C para detener ambos servidores. El puerto de Vite es fijo. Para cambiar el de la API define `PORT` en el archivo raíz `.env` y reinicia.

## PostgreSQL local

Con Docker y Compose activos, copia la plantilla una sola vez y define una contraseña local en `POSTGRES_PASSWORD` antes de iniciar el servicio. Mantén el archivo fuera de Git.

```sh
cp -n .env.example .env
# Edita .env antes de continuar
pnpm db:up
docker compose exec -T postgres psql -U mise -d mise -c 'SELECT 1'
pnpm db:down
```

PostgreSQL 17 escucha en 127.0.0.1 con `POSTGRES_PORT` 5432 por defecto. Si cambias `POSTGRES_USER` o `POSTGRES_DB`, ajusta la consulta. El volumen persiste tras apagar Compose. Las credenciales se inicializan al crear el volumen. F0 no ejecuta migraciones ni conecta la API con PostgreSQL.

## Estructura

- `apps/web` contiene la SPA React, React Router, Vite y Tailwind con tema automático.
- `apps/api` contiene NestJS con Express y el controlador de salud.
- `packages/types` y `packages/validation` comparten el contrato de salud y su esquema Zod.
- `packages/domain` y `packages/sync` quedan preparados sin lógica de producto.

TypeScript compila los paquetes y la API en orden de dependencias. Vite compila la web. Las versiones directas están fijadas y pnpm exige motores y dependencias pares compatibles. Se eligió TypeScript 6.0.3 porque typescript-eslint 8.76.0 requiere una versión inferior a 6.1. Consulta las guías de [Vite](https://vite.dev/guide/), [Nest](https://docs.nestjs.com/first-steps) y [pnpm](https://pnpm.io/workspaces).

## Validación

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

`pnpm format` aplica Prettier. `pnpm typecheck` también genera los artefactos de los proyectos referenciados. `pnpm test` incluye el build y usa el runner de Node para probar HTTP local, el contrato de salud y los recursos de la web. GitHub Actions ejecuta los controles y prueba PostgreSQL en cada push y pull request.

El despliegue queda pendiente. La arquitectura prevista usa Vercel para la SPA, Render para la API y Neon para PostgreSQL. Ver [arquitectura](docs/ARCHITECTURE.md) y [plan](docs/ROADMAP.md).
