# Mise · Migración y publicación

**Procedimiento vigente** · [Publicación de V1.1](#publicación-de-v11). El procedimiento de V1.0 se conserva para consulta histórica. Las aprobaciones de integración y publicación son independientes.

F7.1 prepara archivos locales. Ningún destino está provisionado por esta intervención. El objetivo de 0 USD supone uso personal, cuotas disponibles, gastos adicionales desactivados y aceptación de suspensión. Revisar también [F7.0](F7.0.md). No se promete disponibilidad continua.

## Variables y secretos

| Variable | Desarrollo | Producción y responsable |
| --- | --- | --- |
| NODE_ENV | Sin definir para desarrollo y builds de prueba | production en ejecución de Render. La API rechaza RENDER=true en otro modo |
| PORT | 3000 por defecto | El asignado por Render, escucha 0.0.0.0. GET /health solo comprueba el proceso |
| DATABASE_URL | Base de desarrollo o loopback de pruebas | Render, PostgreSQL 17 de producción, pooled con TLS y permisos mínimos. Nunca en el frontend |
| DIRECT_URL | Administración controlada | Solo en sesión administrativa aislada, misma base y rama. Omitir en runtime y en Vercel |
| BETTER_AUTH_URL | http://localhost:5173 | Render, origen HTTPS canónico de Vercel sin ruta ni barra final |
| BETTER_AUTH_SECRET | Secreto propio de desarrollo | Render, material aleatorio independiente de al menos 32 caracteres. Custodiar de forma estable por el cifrado de tokens |
| GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET | Opcionales juntos | Render, cliente OAuth web de producción obligatorio |
| ALLOWED_EMAILS | No aplica | Solo Render. Correos completos separados por comas, sin entradas vacías. Se recortan extremos y se pasa a minúsculas. Puntos y sufijos + se conservan |
| MISE_PROXY_SECRET | No aplica | Render y función de Vercel, 32 bytes aleatorios en 64 caracteres hexadecimales, distintos del secreto de sesión. Rotación coordinada |
| MISE_WEB_ORIGIN | No aplica | Solo función, exactamente el mismo valor que BETTER_AUTH_URL |
| MISE_API_ORIGIN | No aplica | Solo función, origen HTTPS real del servicio *.onrender.com, sin barra final |
| VERCEL, VERCEL_ENV | Sin definir | Variables de sistema de Vercel. Habilitar exposición al build y función. La función requiere production y el origen canónico |
| MISE_SHARING_MODE | Solo pruebas locales | Render en `closed` durante V1.0 |
| TEST_DATABASE_URL, POSTGRES_* | Exclusivos del ensayo Compose aislado | Ausentes |

No usar VITE_* para estos valores. No colocar credenciales en vercel.json, URL de scripts, archivos públicos, pruebas, pantallazos o logs. Asignar las variables de función únicamente al entorno Production. No compartir secretos entre desarrollo y producción. Revalidar el artefacto antes de publicar.

## F7.2 · Identidad, custodia y separación de Neon

Requiere permiso explícito. Antes de cambiar nada, sincronizar en el dispositivo propietario, anotar pendientes y resolver conflictos con el propietario. Guardar exportación JSON privada y copia SQL cifrada con prueba de restauración aislada. JSON no incluye toda la outbox, sesiones ni el historial técnico. Si quedan escrituras locales, mantener intactos perfil, origen y base de desarrollo.

En una sesión autorizada de solo lectura, identificar el workspace por las recetas que reconoce el propietario y su membresía OWNER. Contrastar personalOwnerId con el identificador de la sesión autenticada y el propietario del espacio. Con los UUID de espacio ($1) y usuario ($2) como parámetros enlazados, comprobar solo los indicadores siguientes. No consultar tokens ni hashes de contraseña.

```sql
SELECT u."emailVerified",
       EXISTS (SELECT 1 FROM "Account" a
               WHERE a."userId" = u.id AND a."providerId" = 'google') AS google_linked
FROM "User" u
JOIN workspaces w ON w."personalOwnerId" = u.id
JOIN workspace_members m ON m."workspaceId" = w.id AND m."userId" = u.id AND m.role = 'OWNER'
WHERE w.id = $1::uuid AND u.id = $2::uuid;
```

Exigir una fila, correo autorizado y Google verificado. La existencia del vínculo por sí sola no demuestra control. Probar OAuth bajo control del titular y comprobar la misma identidad y workspace. Si falta el vínculo, detener la transición. Diseñar y autorizar aparte una vinculación explícita con reautenticación reciente de la cuenta original, consentimiento del titular, desafío OAuth con estado y nonce, sub de Google verificado y libre de colisiones. Vincular mediante un flujo soportado en el entorno controlado, conservar UUID y workspace, verificar antes y después y poder deshacer en la copia. Ese flujo no existe en F7.1. No insertar cuentas manualmente por igualdad de correo, ni habilitar contraseñas en producción.

Preparar un destino PostgreSQL 17 separado, sin compartir sesiones, clientes OAuth ni credenciales con desarrollo. Decidir explícitamente qué datos de dominio transferir conservando referencias y propiedad. No copiar sesiones, verificaciones temporales, tokens cifrados con otra clave ni credenciales de desarrollo. Diseñar la reprovisión autenticada del vínculo en el destino antes del traspaso. Comprobar rama, base, TLS, seis migraciones y checksums. Solo si faltan migraciones y existe autorización específica, usar sesión administrativa con DIRECT_URL y `pnpm db:migrate`. Detenerse ante divergencias. No automatizar migraciones en build o arranque.

## F7.3 · Preparación de proveedores y Google

Desde la raíz, Node 24.14.0 y pnpm 11.21.0 de referencia. Verificar la versión efectiva en cada proveedor. Instalar también dependencias de desarrollo para compilar. Desde F7.1.1, el build raíz ejecuta `pnpm db:generate` antes de `tsc -b`, incluso si postinstall no se ejecutó. Este paso solo genera el cliente y no aplica migraciones. No usar el build filtrado de la API como sustituto del build raíz.

```sh
node --version
pnpm --version
pnpm install --prod=false --frozen-lockfile
pnpm build
```

- Render Free, servicio Node, raíz del monorepo, build `pnpm install --prod=false --frozen-lockfile && pnpm build`, inicio `pnpm --filter @mise/api start`. Fijar NODE_VERSION y habilitar la versión pnpm del proyecto. Desactivar despliegues automáticos. [Servicio web](https://render.com/docs/web-services) y [limitaciones gratuitas](https://render.com/docs/free).
- Vercel Hobby, raíz del repositorio, instalación `pnpm install --prod=false --frozen-lockfile`, build `pnpm build`, preset Other, Node 24.x compatible, usar packageManager con Corepack. [vercel.json](../vercel.json) define instalación, build, salida apps/web/dist y [función Node](../api/gateway.js). No publicar el directorio raíz como estático. Reservar el alias estable de producción antes de configurar los orígenes. No usar URLs efímeras. Las rutas SPA actuales son /, /ingresar y /registro. Los recursos y worker conservan sus rutas. [Runtime](https://vercel.com/docs/functions/runtimes/node-js), [rewrites](https://vercel.com/docs/rewrites) y [cabeceras](https://vercel.com/docs/headers/request-headers).
- Google OAuth web personal, origen exacto del alias y retorno `https://<alias-de-produccion>/api/auth/callback/google`. Comprobar admisión del alias, audiencia, consentimiento y cuentas permitidas antes de usar datos reales. Solicitar solo identidad básica y correo. [Google](https://developers.google.com/identity/protocols/oauth2/web-server) y [Better Auth](https://better-auth.com/docs/authentication/google).

Una función por solicitud API permite guardar el secreto de salto fuera del cliente. A diferencia de la estimación inicial, consume invocaciones, CPU y memoria. Hobby incluye un millón de invocaciones, 4 horas de CPU activa y 360 GB-h de memoria aprovisionada. Habilitar Fluid Compute y verificar presupuesto de 120 s, límite por defecto de 4,5 MB y streaming de respuestas grandes. [Cuotas](https://vercel.com/docs/plans/hobby) y [límites](https://vercel.com/docs/functions/limitations). Un acceso directo rechazado aún puede despertar Render. El secreto evita acceso a la aplicación, no el consumo de red ni la suspensión por abuso. Sin keep-alive.

## F7.4 · Ensayo alojado con datos sintéticos

Solo con permiso de despliegue. Verificar CI del SHA, nodo y gestor, aislamiento de previews y rechazo del host alternativo. Ensayar /api, rutas anidadas, parámetros de OAuth, origen, métodos, cuerpo de plan, 401/403/413/429/5xx, varias Set-Cookie, Location, CSP compatible con el arranque del tema y no-store. Confirmar que la plataforma sobrescribe x-vercel-forwarded-for con una sola IP fiable y que inyectar cabeceras desde el cliente no altera los límites. Si falla, suspender el piloto y revisar la topología. Revisar redacción y retención de logs de ambos proveedores antes de autorizar Google real.

Probar consentimiento, cancelación, identidad fuera de lista, revocación tras reiniciar Render y cierre en dos pestañas. Repetir con más de 15 min de inactividad, comprobar reactivación, recuperación manual y respuesta tardía. Confirmar sesión segura y marcador, ausencia de API en Cache Storage, PWA instalada, apertura sin conexión, actualización con outbox pendiente y convergencia sin duplicados. Medir memoria, latencia y consumo. Probar teléfono objetivo, impresión y restauración.

## F7.5 · Piloto personal y reversión

Con autorización adicional, transferir solo datos aprobados y comparar conteos, titularidad, snapshots, compras y cursor. Si cambian los orígenes, IndexedDB no viaja entre ellos. No borrar el perfil anterior. Ante mezcla de cuentas, error de autorización, escritura perdida o exposición de secretos, suspender el servicio y conservar colas y evidencias redactadas. Volver solo a un par de artefactos compatible que mantenga la política cerrada. F6.1 no es un rollback público seguro. Sin versión segura anterior, dejar suspendido. Restaurar en una copia, reconciliar escrituras y pedir autorización para cualquier sustitución. No degradar esquema ni borrar IndexedDB.

## F7.6 · Aceptación y seguimiento

Validar con el propietario los recorridos pendientes, medir arranques fríos y cuotas semanales, revisar a partir del 80 % y detener consumos evitables. Documentar incidentes y decidir continuidad. Consultar el estado vigente en ROADMAP.

## Actualización del recetario con secciones

El [registro del 28 de diciembre](ROADMAP.md#neon--migración-de-secciones-aplicada) confirma nueve migraciones vigentes en aquel momento. Secciones ya se aplicó. El intento revertido de active_kitchen tiene una aplicación correcta posterior. No ejecutar los procedimientos históricos de seis a ocho ni de ocho a nueve. Confirmar el estado real durante el corte.

### F6.4 y F6.5 · Rama de revisión

La rama `feat/f6-4-5` y `main` tienen despliegues Git desactivados en vercel.json. Conservar esas reglas y Render sin publicación automática. Usar `[skip render]` en el mensaje de integración. No abrir el modo compartido.

### V1.0 · Recetario vinculado y actualización de PWA

La única migración esperada es `20261230000000_recipe_links`. Añade `recipes.isSide`, `recipes.sideIds` e `ingredients.aliasIds`. No transforma registros históricos. Las comprobaciones locales y límites figuran en [F6.6](F6.6.md).

## Publicación de V1.0

### 1. Separar integración de publicación

Sin autorización de publicación, detenerse tras preparar la integración. Comprobar CI verde del SHA exacto, revisión de cambios, reglas de protección de rama y publicación automática desactivada en ambos proveedores. Con autorización de integración y si se permite avance directo, desde un árbol limpio ejecutar lo siguiente en Bash. Sustituir SHA por el valor completo verificado.

```bash
set -euo pipefail
: "${SHA:?Falta SHA aprobado}"
git fetch origin main feat/f6-4-5
test "$(git rev-parse origin/feat/f6-4-5)" = "$SHA"
git merge-base --is-ancestor origin/main "$SHA"
git diff --check origin/main "$SHA"
git switch main
git merge --ff-only origin/main
git merge --ff-only "$SHA"
test "$(git rev-parse HEAD)" = "$SHA"
git push origin main
```

Si se exige PR, integrarla según la protección de main. No forzar ni saltar controles. Si cambia el SHA, revisar el diff frente al candidato y usar el SHA integrado con su propio CI verde en todos los pasos. Conservar el mismo origen HTTPS, callback, secretos, allowlist y perfil del navegador. Antes del corte completar [la aceptación externa](F6.6.md#decisión) y acordar ventana, responsables y contingencia. No activar invitaciones.

### 2. Preparar y detener escrituras

En un checkout limpio del SHA aprobado, Node 24.14.0, pnpm 11.21.0 y herramientas PostgreSQL 17. Verificar las variables de la tabla inicial. Guardar ediciones, sincronizar y resolver conflictos en cada dispositivo. Exportar respaldo JSON por cocina. Mantener IndexedDB, recibos y outbox locales, incluso si hay un dispositivo ausente. El JSON no conserva toda la cola. Bloquear el tráfico privado y drenar solicitudes de todas las instancias antes de hacer la copia. Mantener el bloqueo hasta verificar ambas publicaciones.

Sesión administrativa aislada, sin trazas de shell. Configurar fuera del repositorio `PGSERVICE=mise_prod` y `DIRECT_URL` para la misma rama, base y rol de administración, conexión directa TLS. Verificar host y destino fuera de logs. Configurar `mise_restore` para otra base vacía y aislada. Definir `BACKUP_ROOT` en un volumen cifrado fuera del repositorio. Conservar esta sesión de Bash para los siguientes bloques.

```bash
set -euo pipefail
umask 077
unset TEST_DATABASE_URL NODE_ENV
: "${DIRECT_URL:?Falta conexión administrativa}" "${BACKUP_ROOT:?Falta volumen cifrado}"
export PGSERVICE=mise_prod PGTZ=UTC
test "$(git rev-parse HEAD)" = "$SHA"
pnpm install --prod=false --frozen-lockfile
out=$(mktemp -d "$BACKUP_ROOT/mise-v1.XXXXXXXX")
psql -X -v ON_ERROR_STOP=1 -c 'SELECT current_database(),current_user,version()'
psql -X -v ON_ERROR_STOP=1 -c 'SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY started_at'
shasum -a 256 apps/api/prisma/migrations/*/migration.sql
pnpm --filter @mise/api exec prisma migrate status || echo 'Revisar estado antes de continuar'
```

**Punto de parada.** Prisma puede devolver 1 por una migración pendiente. Exigir nueve aplicaciones terminadas vigentes con checksums idénticos, cero fallos sin resolver y solo recipe_links pendiente. Si ya hay diez, no reaplicar. Investigar cualquier divergencia o cambio de destino antes de continuar.

### 3. Respaldar y demostrar restauración

```bash
pg_dump -Fc --no-owner --no-acl -f "$out/mise.dump"
shasum -a 256 "$out/mise.dump" > "$out/mise.sha256"
shasum -a 256 -c "$out/mise.sha256"
PGSERVICE=mise_restore pg_restore -e -1 --no-owner --no-acl -d 'service=mise_restore' "$out/mise.dump"
snapshot_v1() {
  PGSERVICE="$1" psql -XqAt -v ON_ERROR_STOP=1 -f docs/v1-integrity.sql
}
snapshot_v1 mise_prod > "$out/before"
snapshot_v1 mise_restore > "$out/restored"
test "$(wc -l < "$out/before")" -eq 19
diff -u "$out/before" "$out/restored"
```

Exigir coincidencia de las 19 tablas, incluidos planes, snapshots, recibos, sesiones y compras. Verificar triggers y permisos en la copia. Mantenerla aislada y protegida. El cálculo de huellas recorre los datos y no debe ejecutarse en un bucle.

### 4. Aplicar la migración una sola vez

```bash
pnpm db:migrate
pnpm --filter @mise/api exec prisma migrate status
pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
snapshot_v1 mise_prod > "$out/after"
diff -u "$out/before" "$out/after"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT count(*) AS vigentes FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
SELECT count(*) AS recetas_inesperadas FROM recipes WHERE "isSide" IS DISTINCT FROM false OR "sideIds" IS DISTINCT FROM ARRAY[]::uuid[];
SELECT count(*) AS ingredientes_inesperados FROM ingredients WHERE "aliasIds" IS DISTINCT FROM ARRAY[]::uuid[];
SQL
```

Exigir estado al día, ambos diff vacíos y resultados 10, 0, 0 antes de habilitar escrituras. Las huellas omiten solo las tres columnas nuevas. Si falla cualquier paso, mantener la pausa, inspeccionar bloqueos y registro de Prisma. Sin reset, resolve automático ni reintentos ciegos.

### 5. Publicar y comprobar el mismo SHA

1. Render primero. Seleccionar manualmente el commit revisado. Build raíz `pnpm install --prod=false --frozen-lockfile && pnpm build`, inicio `pnpm --filter @mise/api start`. Revisar `NODE_ENV=production`, `MISE_SHARING_MODE=closed`, conexión pooled y ausencia de DIRECT_URL. Retirar instancias antiguas y comprobar GET /health con 200. Health no verifica la base.
2. Vercel después. Publicar manualmente el mismo SHA como Production, raíz del repositorio y salida `apps/web/dist`. Confirmar gateway, dominio canónico y secretos originales. Verificar index, manifiesto, módulos con MIME correcto, `/health/actualizar.html` y `/sw.js` revalidable. No purgar los recursos necesarios por clientes abiertos. No exponer respuestas privadas en caché.
3. Abrir solo al titular para pruebas. Verificar Google autorizado y cuenta denegada, cookies, proxy, GET /api/workspaces/access con protocolo 3, modo closed y 426 ante protocolo 2. Confirmar paso de X-Mise-Context, X-Mise-Sync, X-Mise-Sections, X-Mise-Links y X-Mise-Plan. Un cliente sin soporte de enlaces recibe 426 al existir datos extendidos. No sembrar datos de prueba en producción.
4. En clientes F6.5 o posteriores, pulsar «Actualizar Mise». Guardar o cancelar ediciones en cada ventana y reanudar pestañas suspendidas. El cliente nuevo reintenta automáticamente. Si el cliente de origen no reintenta, pulsar otra vez tras guardar. Para el frontend anterior a F6.5 que solo pide cerrar ventanas, guardar y abrir `/health/actualizar.html` en cada pestaña del mismo origen y pulsar «Actualizar Mise». En perfiles de protocolo 2 revisar el consentimiento antes del primer envío. Nunca reinstalar ni borrar el perfil para resolver un 426.
5. Comprobar cambio de bundle una vez por pestaña, identidad y cocina correctas, acceso sin red, cola preservada y sincronización al reconectar. Comparar con el inventario anterior. Validar en entorno aislado conversión, alias, compras parciales y PDF histórico. Abrir tráfico gradualmente y vigilar errores, 429, p95, bytes y cuotas. Registrar SHA, CI, estado de migraciones y resultados sin datos privados.

### 6. Contingencia

Ante discrepancias, mezcla de versiones, fallo de OAuth o pérdida de cola, suspender tráfico privado y preservar evidencias. Mantener el esquema aditivo. Antes de cualquier escritura extendida solo considerar una pareja previa de API y web si se ha descartado también la existencia de cambios offline nuevos. En caso de duda, o tras la primera escritura extendida, corregir hacia delante con soporte de protocolo 3, secciones y enlaces. Publicar un worker corregido con bytes distintos. Una restauración requiere autorización independiente, destino aislado y conciliación de escrituras posteriores. No sobrescribir producción con el dump.

## Publicación de V1.1

Este procedimiento parte de V1.0 con diez migraciones vigentes hasta `20261230000000_recipe_links`. El candidato se revisa en `feat/v1-1-despensa`. La única migración nueva es `20261231020000_v11`, SHA-256 `7bfd1fa6b338f45f746e9be56c66e6c0c251f9fd0e4134e84f77a490459e81ee`. En una transacción crea el índice parcial del diario y sustituye la comprobación de recetas para que solo los acompañamientos puedan tener categorías vacías. Conserva las filas. El límite de espera de bloqueo es de cinco segundos. Reservar tiempo para construir el índice y validar la restricción.

1. **Autorizar el corte.** Registrar el SHA completo revisado y su CI aprobado. Validar dispositivos, responsables, ventana, cuotas, permisos, orígenes y despliegues automáticos desactivados. Integrar solo con autorización aparte. Si cambia el SHA, revisar el diff y exigir CI verde del SHA que se va a publicar. Usar el mismo commit en ambos proveedores, sin activar invitaciones ni cambiar secretos.
2. **Preparar.** En un checkout limpio con Node 24 y pnpm 11.21.0, guardar ediciones y revisar colas en todos los dispositivos. Exportar JSON cuando sea posible. Un respaldo que excede 5 000 registros o 10 MB falla explícitamente. El JSON no sustituye a la copia de la base ni incluye el outbox. Conservar los perfiles locales. Pausar tráfico privado, detener escrituras y drenar solicitudes. Mantener la pausa durante copia, migración y publicación.
3. **Verificar origen e historial.** Usar Bash y herramientas PostgreSQL 17. Configurar fuera del repositorio PGSERVICE=mise_prod y DIRECT_URL administrativa para la misma base y rama. Verificar por separado que mise_restore apunta a una base vacía aislada. No imprimir cadenas de conexión. Definir SHA y BACKUP_ROOT en un volumen cifrado.

```bash
set -euo pipefail
umask 077
unset TEST_DATABASE_URL NODE_ENV
: "${SHA:?Falta SHA aprobado}" "${DIRECT_URL:?Falta conexión directa}" "${BACKUP_ROOT:?Falta destino cifrado}"
export PGSERVICE=mise_prod PGTZ=UTC
test "$(git rev-parse HEAD)" = "$SHA"
pnpm install --prod=false --frozen-lockfile
out=$(mktemp -d "$BACKUP_ROOT/mise-v11.XXXXXXXX")
psql -X -v ON_ERROR_STOP=1 -c 'SELECT current_database(),current_user,version()'
psql -X -v ON_ERROR_STOP=1 -c 'SELECT migration_name,finished_at,rolled_back_at FROM _prisma_migrations ORDER BY started_at'
shasum -a 256 apps/api/prisma/migrations/*/migration.sql | awk -F'[ /]+' '{print $6"|"$1}' > "$out/expected"
history_v11() {
  psql -XqAt -v ON_ERROR_STOP=1 -c 'SELECT migration_name,checksum FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name'
}
history_v11 > "$out/applied"
test "$(wc -l < "$out/expected")" -eq 11
head -n 10 "$out/expected" > "$out/v10"
diff -u "$out/v10" "$out/applied"
pnpm --filter @mise/api exec prisma migrate status || echo 'Comprobar que solo está pendiente 20261231020000_v11'
```

**Detenerse ante cualquier divergencia.** Revisar el estado de Prisma y exigir cero fallos sin resolver. Si ya coinciden las once migraciones, no volver a aplicar. Si aparecen los ensayos provisionales `20261231000000_pantry` o `20261231010000_side_categories`, suspender el corte y reconciliar el historial en una copia. Nunca borrar filas de Prisma, forzar resolve ni hacer reset.

4. **Respaldar y demostrar restauración.** Ejecutar solo con los destinos confirmados. La opción v11 incluye las columnas de alias y acompañamientos en las huellas. Comparar también triggers, permisos e identidad del destino en el ensayo.

```bash
pg_dump -Fc --no-owner --no-acl -f "$out/mise.dump"
shasum -a 256 "$out/mise.dump" > "$out/mise.sha256"
shasum -a 256 -c "$out/mise.sha256"
PGSERVICE=mise_restore pg_restore -e -1 --no-owner --no-acl -d 'service=mise_restore' "$out/mise.dump"
snapshot_v11() {
  PGSERVICE="$1" psql -XqAt -v ON_ERROR_STOP=1 -v v11=1 -f docs/v1-integrity.sql
}
snapshot_v11 mise_prod > "$out/before"
snapshot_v11 mise_restore > "$out/restored"
test "$(wc -l < "$out/before")" -eq 19
diff -u "$out/before" "$out/restored"
```

5. **Migrar una sola vez tras la autorización.** Exigir las 19 huellas sin cambios, las once migraciones vigentes y sus checksums, diff vacío, índice válido y restricción validada. Ante fallo mantener la pausa y diagnosticar antes de reintentar.

```bash
pnpm db:migrate
pnpm --filter @mise/api exec prisma migrate status
pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code
history_v11 > "$out/after-migrations"
diff -u "$out/expected" "$out/after-migrations"
snapshot_v11 mise_prod > "$out/after"
diff -u "$out/before" "$out/after"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT indisvalid,pg_get_indexdef(indexrelid) FROM pg_index WHERE indexrelid='sync_events_pantry_workspace'::regclass;
SELECT convalidated,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='recipes'::regclass AND conname='recipes_check';
SQL
```

6. **Publicar manualmente Render y después Vercel.** Usar el build y las variables de V1.0, retirar instancias antiguas y verificar SHA, salud y acceso autenticado en Render antes de subir la SPA y el gateway. Confirmar las cabeceras anteriores y `X-Mise-Pantry: 1` y `X-Mise-Side-Groups: 1`. Con datos incompatibles, un cliente antiguo debe recibir 426. No guardar respuestas privadas en caché.
7. **Reabrir gradualmente.** Actualizar la PWA en el perfil original tras guardar ediciones en todas las pestañas. Comprobar identidad, versión del worker, recarga offline, conservación de la cola y sincronización al reconectar. Verificar por lectura planes, compras, snapshots y saldos. Reservar conversiones, consumos y pruebas de reintento con datos sintéticos para el entorno aislado. Vigilar 4xx, 5xx, latencia, bytes y cuotas.
8. **Contingencia.** Si falla el corte, bloquear tráfico privado y preservar colas y recibos. No retroceder a V1.0 si existen movimientos, acompañamientos sin categorías o conversiones múltiples, incluso en dispositivos offline. Corregir hacia delante con API y PWA compatibles. Toda restauración requiere autorización independiente, destino aislado y conciliación de las escrituras posteriores.
