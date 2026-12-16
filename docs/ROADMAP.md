# Plan de ejecución
Cada fase requiere revisión antes de iniciar la siguiente. F0 aprobada por el usuario tras validación local y en GitHub Actions. F1 aprobada funcionalmente por el propietario.
- [x] F0: scaffold pnpm, apps y packages, TS estricto, lint, format, CI, Docker Compose, .env.example, scripts y README ejecutable. Verificar builds y tests básicos.
- [x] F1: esquema Prisma, migraciones, Better Auth, Google opcional por env, workspace personal, guards, Swagger. Tests de aislamiento, sesión y registro. Sin credenciales reales.
- [ ] F2: Dexie, app shell PWA, outbox, bootstrap/push/pull, conflictos, estados de sync y separación por cuenta. Probar dos clientes, pérdida de respuesta, duplicados, concurrencia, borrado, cursor expirado, backend caído, recarga offline. No avanzar si hay pérdida de datos.
- [ ] F3: CRUD recetas e ingredientes, escalado y unidades, validación, pruebas de dominio y CRUD offline.
- [ ] F4: generador con semilla opcional para pruebas, restricciones, detección de inviabilidad, snapshots, calendario, edición y regeneración atómica. Probar bloqueos, reglas globales y fechas locales sin desfases UTC.
- [ ] F5: compras derivadas, checks, manuales, PDF local y respaldo JSON. Probar cambios de cantidades, unidades incompatibles, kcal desconocidas, PDF offline y restauración validada.
- [ ] F6: UX responsive, accesibilidad, tema, instalación y actualizaciones PWA, E2E con red interrumpida, seguridad, documentación de deploy. Verificar Vercel/Render/Neon y OAuth con credenciales aportadas por usuario; no desplegar sin autorización.
- [ ] V2 (fuera de alcance): favoritos ponderados, invitaciones y espacios compartidos.

## Evidencia F0 · 2026-12-15

- Copia limpia con Node 24.14.0 y pnpm 11.21.0. Pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm test` con build incluido. Tres pruebas aprobadas de HTTP, contrato Zod y recursos compilados de la SPA.
- Node 26.5.0. Pasaron `pnpm build` y `pnpm dev`. Se comprobó la pantalla en el navegador y la respuesta de `GET /health`. `pnpm audit --audit-level=high` no reportó vulnerabilidades.
- Compose validado con `docker compose config --quiet`. PostgreSQL 17 alcanzó estado saludable con `pnpm db:up` y devolvió 1 para `SELECT 1` en un proyecto temporal ya retirado.
- Workflow configurado en `.github/workflows/ci.yml`. Pendiente la ejecución remota en GitHub Actions. No se inició F1.

## Auditoría final F0 · 2026-12-15

- La [ejecución remota de CI](https://github.com/Zeroealca/Mise/actions/runs/49668250458) del commit `94652ea` falló en `setup-node` al buscar pnpm antes de instalarlo. Se desactivó la caché automática en ese paso. El workflow corregido queda pendiente de ejecución remota.
- En macOS, copia limpia con Node 24.14.0 y pnpm 11.21.0. Pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` y `pnpm test` (4/4, incluidos CORS y puertos inválidos). Pasaron los seis builds por filtro, con limpieza de artefactos de TypeScript entre proyectos. Se verificaron enlaces internos, ausencia de ciclos y entradas ESM.
- `pnpm audit` sin avisos conocidos y `pnpm dedupe --check` sin cambios propuestos. Las cuatro excepciones de antigüedad de pnpm están limitadas a Nest 12.7.0 y Vite 8.4.4. La instalación experimental sin ellas falló por antigüedad. Revisarlas después de la ventana de 24 horas.
- Otra instancia de Vite impidió iniciar la web en el directorio original. En una copia aislada, `WEB_PORT=15173 PORT=13000 pnpm dev` inició ambas aplicaciones. Navegador verificado, salud HTTP 200, acceso al archivo privado de prueba bloqueado con 403 y marcador privado ausente del build.
- Compose y consulta SQL comprobados con PostgreSQL 17.12 en un proyecto temporal retirado. F0 pendiente de aprobación. F1 sin iniciar.

## Evidencia inicial F1 · 2026-12-15

- Copia limpia, Node 24.14.0, pnpm 11.21.0 y PostgreSQL 17 local aislado con Docker Compose. Pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (13/13, sin omisiones, incluidas las cuatro de F0), `pnpm build` y `pnpm audit`. Se corrigió la generación de UUID de Better Auth y se fijó la dependencia indirecta effect tras la primera auditoría.
- `pnpm db:migrate` aplicó 20261215000000_identity sobre base vacía. Prisma migrate diff sin diferencias. Se comprobaron dos cuentas, 404 en ambos sentidos, unicidad concurrente, sesión persistida y revocada, credenciales inválidas, Origin, cookies, límites, Swagger y salud con PostgreSQL inaccesible.
- `pnpm dev` en copia independiente por bloqueo de Vite preexistente. Chrome a 375 × 780 mediante Playwright temporal, puertos 15179 y 13019. Validación de campos, registro, recarga, salida, ingreso, interrupción de /api/me, reintento y salida correctos. Los servidores se detuvieron al finalizar. No se detectaron las credenciales temporales en archivos versionables ni en los recursos compilados.
- Se verificó el inicio OAuth sin salir a Google con credenciales ficticias y callback HTTPS. Pendientes el flujo real con Google y la ejecución remota de CI de F1. Sin despliegue, commit, push ni inicio de F2.

### Diagnóstico local de acceso

- Se corrigió la URL de conexión local y se inicializó PostgreSQL de desarrollo con la migración de F1. A través de Vite, el inicio de Google devolvió HTTP 200 y el callback esperado, y el ingreso con credenciales ficticias recibió 401. Pendiente completar el consentimiento real.
- La interfaz distingue errores HTTP 5xx de fallos de conexión. Pasaron lint, typecheck y las cuatro pruebas web, incluida la nueva regresión de mensajes.

### F1 · Neon como base habitual de desarrollo

- Ambas conexiones de Neon apuntaron a la misma base PostgreSQL 17 con TLS verificado por el cliente. Se confirmó que estaba vacía antes de aplicar 20261215000000_identity mediante prisma migrate deploy por DIRECT_URL. Migrate status al día y diff sin diferencias. Se verificaron checksum, seis tablas de aplicación, 14 índices válidos (incluidas seis PK y cuatro índices únicos adicionales), cinco FK y el trigger activo con su función.
- NestJS consultó las seis tablas con DATABASE_URL agrupada incluso sin una conexión directa utilizable. Health y consulta de sesión respondieron 200. Usuario privado sin sesión y acceso con credenciales ficticias respondieron 401. Las seis tablas permanecieron vacías. Registro y acceso exitoso se probaron en PostgreSQL aislado.
- Pasaron formato, lint, typecheck y build. Sin URL de prueba pasaron nueve pruebas y se omitieron dos grupos de integración. Con Compose aislado pasaron 15/15. Prisma CLI en modo test rechazó destinos remotos, inválidos y ausentes. Workflow actualizado, pendiente de ejecución remota. F1 sigue en revisión.

### Cierre funcional de F1

- El propietario confirmó el registro con correo y contraseña, el flujo completo de Google OAuth, la persistencia de sesiones, la creación de workspaces y la persistencia en Neon. Neon sigue siendo la base principal de desarrollo. Docker queda para pruebas aisladas y desarrollo local alternativo.
- [GitHub Actions](https://github.com/Zeroealca/Mise/actions/runs/49676857388) completó correctamente el workflow CI de `main` en `d45d4f3`, incluida la integración con PostgreSQL.
- En una copia limpia de ese commit con Node 26.5.0 y pnpm 11.21.0 pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`. `pnpm audit` no detectó vulnerabilidades conocidas.
- La revisión de archivos versionados e historial local no detectó credenciales reales ni coincidencias con los secretos locales. Git ignora `.env` y solo versiona `.env.example`.
- Se aplicó la migración de F1 en PostgreSQL 17 temporal (mise_test). Pasaron las 15 pruebas de `pnpm test` sin omisiones y `git diff --check`. Se retiraron el contenedor, la red y el volumen de prueba.
