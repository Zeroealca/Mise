# Plan de ejecución
Cada fase requiere revisión antes de iniciar la siguiente. F0 verificada localmente y pendiente de revisión.
- [x] F0: scaffold pnpm, apps y packages, TS estricto, lint, format, CI, Docker Compose, .env.example, scripts y README ejecutable. Verificar builds y tests básicos.
- [ ] F1: esquema Prisma, migraciones, Better Auth, Google opcional por env, workspace personal, guards, Swagger. Tests de aislamiento, sesión y registro. Sin credenciales reales.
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
