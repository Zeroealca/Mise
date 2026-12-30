# Primer piloto de Mise · Plan pendiente de autorización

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

Validar con el propietario los recorridos pendientes, medir arranques fríos y cuotas semanales, revisar a partir del 80 % y detener consumos evitables. Documentar incidentes y decidir continuidad. F6.2–F6.5 siguen aplazadas.

## Condición adicional para una futura transición F8

[Transición local de F8.1E](F8.1E.md) tras la [verificación de F8.1D](VERIFY-F8.1D.md). Sigue prohibida la publicación sin verificación independiente y autorización separada. Antes de la primera incorporación externa, avisar de que hay que guardar las ediciones en todas las pestañas, disponer de ambos artefactos verificados y comprobar la entrega del worker autónomo y los recursos de ambas generaciones. Mantener disponibles los recursos anteriores. Servir los bytes exactos del build con MIME correcto y sin sustituir módulos por HTML. Verificar el manifiesto y los estáticos antes de exponer sw.js en su ruta estable, con revalidación. No se requiere un nuevo update-guard.js. Cortar primero el transporte antiguo en todas las instancias, verificar 426 a través del gateway y publicar la PWA 3 en la misma ventana. Cerrar todas las pestañas y abrir con red para terminar la validación. Confirmar explícitamente los pendientes después de revisarlos. Un respaldo JSON no sustituye la cola.

Detener ante aceptación de 2, mezcla de instancias, pérdida de sesión o datos, reenvío sin consentimiento, error de activación o indisponibilidad sostenida. Mantener cerradas las altas. Preferir recuperación hacia delante conservando IndexedDB y recibos. Después de la primera incorporación externa solo se admiten versiones con autorización 3 estricta. Ante duda suspender el tráfico privado y reparar. Nunca degradar el servidor a 2 con cocinas compartidas.

Para una futura publicación autorizada, ensayar primero en un origen de prueba la actualización desde la instalación histórica y el arranque offline anterior tras una descarga incompleta. El cliente histórico puede ofrecer actualizar inmediatamente. Su aceptación deja el worker esperando. No forzar activación ni recarga. Guardar, cerrar todas las ventanas y abrir una sola con conexión. Confirmar el cambio de recursos mediante una navegación real, la revisión sin envíos prematuros, la sincronización y una recarga offline autorizada. Si falla una instalación, restituir los recursos correctos y reintentar. Si ya se activó un worker defectuoso, distribuir una revisión válida con bytes diferentes de sw.js. Conservar los datos y evitar limpiar el perfil.

## Actualización del recetario con secciones

Procedimiento pendiente de autorización para producción. La entrada rápida y la rotación de proteínas se distribuyen con la aplicación. La única migración de esta entrega es `20261228000000_recipe_sections`.

1. Antes de publicar, confirmar que API, gateway y web se construyen desde la misma revisión y desactivar publicaciones automáticas descoordinadas. Completar los controles locales y preparar los artefactos según F7.3. Sincronizar los dispositivos, resolver conflictos y conservar pendientes locales. Acordar una ventana sin escrituras. Guardar un respaldo JSON y una copia de base de datos con restauración comprobada.
2. En una sesión administrativa aislada comprobar el destino de DIRECT_URL, sin imprimir credenciales. Dejar TEST_DATABASE_URL ausente. Ejecutar `pnpm --filter @mise/api exec prisma migrate status`. Continuar únicamente si las ocho migraciones previas están aplicadas sin divergencias y solo falta la de secciones. Registrar conteos de recetas, ingredientes de receta, pasos y fichas de plan. Considerar el bloqueo de tablas durante la creación de claves foráneas.
3. Ejecutar una vez `pnpm db:migrate`. Repetir el estado y ejecutar `pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code`. Exigir salida 0, nueve migraciones aplicadas, mismos conteos, tabla recipe_sections vacía y sectionId nulo en las líneas previas. Detener la publicación ante cualquier discrepancia.
4. Publicar primero la API en Render y retirar instancias anteriores. Verificar health y sincronización autenticada de una receta antigua. Publicar después gateway y web en Vercel. Verificar que el gateway reenvía X-Mise-Sections con valor 1 en bootstrap, pull y push del protocolo 3. Guardar y cerrar todas las ventanas de la PWA antes de reabrirla con conexión. Ante HTTP 426 actualizar el cliente conservando IndexedDB y la cola local.
5. Con una cuenta autorizada de prueba, importar sin red una receta con secciones, guardar, reconectar, editar desde otro navegador y comprobar el retorno. Verificar una ficha histórica sin secciones, compras escaladas, PDF y respaldo. Comprobar el rechazo 426 de una lectura antigua con secciones. Reabrir escrituras al completar estas comprobaciones.

**Contingencia.** Si falla la migración, mantener las escrituras suspendidas y revisar el estado de Prisma antes de intervenir. Si ya se aplicó, conservar el esquema aditivo. Antes de cualquier escritura con secciones puede recuperarse la versión previa coordinada tras comprobar que no hay eventos, recibos, fichas ni colas locales con secciones. Si existen o hay dudas, mantener la API compatible y su protección 426, suspender escrituras y corregir hacia adelante. Evitar volver a clientes que descarten campos, borrar almacenamiento, ejecutar reset o restaurar una copia sobre datos posteriores.

**Control de la rama de entrega.** La regla `git.deploymentEnabled` de [vercel.json](../vercel.json) deshabilita los despliegues automáticos de `feat/protein-variety` y `main` según la [configuración Git de Vercel](https://vercel.com/docs/project-configuration/git-configuration). CI se ejecuta en GitHub Actions. Tras la migración verificada en Neon, el commit de integración incluye `[skip render]` solo para ese push. Publicar manualmente ese SHA en Render y, tras verificar la API, en Vercel. Para reactivar publicaciones Git de Vercel en main, retirar la entrada de main en una entrega posterior coordinada. Si un dispositivo conserva cambios pendientes al recibir 426, guardar la edición, cerrar las ventanas y actualizar en el mismo origen y perfil. Verificar la cola y resolver conflictos antes de retirar el perfil anterior.

### F6.4 y F6.5 · Rama de revisión

`feat/f6-4-5` y `main` tienen los despliegues Git desactivados en Vercel. Usar `[skip render]` en la entrega de revisión. No reactivar automatismos hasta validar migraciones y compatibilidad de API, gateway y web. La [activación coordinada](ARCHITECTURE.md#f65--activación-coordinada) sustituye el paso de cierre manual en clientes compatibles. Una ventana antigua o suspendida sin respuesta aplaza la operación. Conservar su trabajo y esperar a que vuelva a estar disponible una versión compatible. No borrar el almacenamiento.

### V1.0 · Recetario vinculado y actualización de PWA

El ROADMAP registra la aplicación de `20261228000000_recipe_sections` en Neon el 28 de diciembre. No repetir ni editar las nueve migraciones anteriores. Al autorizar una publicación, verificar destino, checksums y estado real del entorno. Si el historial difiere, detenerse. Sobre esa base la única nueva migración prevista es `20261230000000_recipe_links`, que añade columnas con valores iniciales vacíos o falsos. No requiere deduplicar ni borrar registros.

1. Respaldar y ensayar restauración. Detener escrituras y confirmar el mismo SHA en artefactos de API, gateway y web. Mantener desactivadas las publicaciones automáticas.
2. Solo con autorización, aplicar la migración aditiva, comprobar estado y publicar primero la API. Verificar el reenvío de ambas cabeceras de capacidades antes de habilitar el cliente nuevo. No volver a una API que ignore enlaces después de la primera escritura extendida.
3. Probar el cambio entre dos builds en el mismo origen. «Actualizar Mise» requiere el voto de todas las ventanas. Si hay una edición, guardarla o cancelarla. El cliente nuevo reintenta automáticamente. Si una pestaña está suspendida, reanudarla. No forzar recargas de clientes que no responden.
4. En instalaciones anteriores a F6.5 que solo muestran el aviso de cerrar ventanas, guardar las ediciones y navegar en cada pestaña antigua a `/health/actualizar.html` del mismo origen. Esta ruta de transición queda fuera del fallback de navegación histórico. Pulsar «Actualizar Mise» con la nueva versión disponible. No reinstalar ni borrar datos del sitio.
5. Confirmar que cambió el recurso JS, que la sesión y la cola siguen disponibles y que no hay recargas repetidas. Si falla la descarga, conservar caché y datos y corregir los recursos. Verificar sincronización, conflictos, lectura sin conexión y exportación antes de abrir el acceso. Una reversión tras crear vínculos requiere una versión compatible que conserve las columnas y eventos.
