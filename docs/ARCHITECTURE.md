# Arquitectura
## Monorepo
apps/web, apps/api; packages/domain (funciones puras), packages/types (contratos), packages/validation (Zod), packages/sync (protocolo y cliente sin dependencias UI). Evitar ciclos; no importar Prisma en web. pnpm, lockfile, scripts root dev/build/lint/typecheck/test. Fijar versiones compatibles tras verificar documentación.
### Implementación de F0
Los seis proyectos son privados y usan ESM. La API NestJS consume `@mise/types` y `@mise/validation` mediante `workspace:*`. Validación depende solo de Zod y de los tipos compartidos. TypeScript compila las referencias y publica las entradas locales en `dist`. La SPA React se compila con Vite y arranca independientemente de la API. Los paquetes de dominio y sincronización tienen entradas vacías. No hay persistencia, llamadas de producto ni autenticación en F0.

En desarrollo, la API escucha en 127.0.0.1 sin CORS y ofrece `GET /health`. El archivo raíz `.env` se reserva para Node y Compose. Vite utiliza la raíz de `apps/web` y recibe `WEB_PORT` del entorno de ejecución. Los apartados siguientes describen la arquitectura prevista para fases posteriores.

## PostgreSQL de desarrollo

Neon es la base principal de F1 para desarrollo habitual. El comando `pnpm dev` inicia la SPA y NestJS sin Docker. PrismaService y el adaptador de Better Auth comparten el cliente PrismaPg con DATABASE_URL agrupada y TLS. El tiempo de espera de conexión es de 10 segundos para tolerar la reactivación de la base. Prisma CLI lee DIRECT_URL directa para migraciones explícitas. Ambas conexiones deben apuntar a la misma rama, base y rol. Para pruebas aisladas se admite loopback. Las variables de conexión exportadas en el shell se consideran una configuración independiente del archivo raíz.

Las pruebas de integración requieren PostgreSQL local dedicado en mise_test. El runner sustituye DATABASE_URL y DIRECT_URL antes de importar las pruebas. Prisma CLI con NODE_ENV=test exige TEST_DATABASE_URL local y omite el archivo raíz. El workflow crea una base de Compose independiente y aplica allí las migraciones. El registro, las sesiones y el aislamiento entre cuentas se prueban exclusivamente en esa base.

## Persistencia
PostgreSQL: tablas de Better Auth, workspaces, workspace_members, recipes, recipe_categories, ingredients, recipe_ingredients, recipe_steps, meal_plans, meal_plan_entries, shopping_lists, shopping_list_items, sync_events, sync_receipts. Invitaciones V2. UUID cliente, workspaceId, version, timestamps servidor, deletedAt; FK y constraints. Receta con hijos se sincroniza como agregado atómico; entradas de plan individualmente, regeneración como lote atómico. Snapshots históricos independientes de borrado de receta. Índices por workspace y cursor.
## Protocolo
GET /sync/bootstrap: snapshot consistente + cursor de la misma vista transaccional. GET /sync/pull?cursor=...: eventos ordenados paginados, nextCursor, hasMore. POST /sync/push: operaciones con operationId UUID, aggregateId, baseVersion, tipo y payload validado. Respuestas por operación applied/conflict/rejected con versión y estado canónico. Lotes dependientes atómicos. Reintentos con mismo operationId y recibo persistente, no duplicar efectos. Cursor opaco por workspace; garantizar orden de commit (p.ej. contador por workspace bloqueado dentro de transacción), no usar timestamps o secuencia asignada antes de commit sin garantías. Retención/tombstones y reset explícito para cursor expirado, preservar outbox. Pull aplica eventos y cursor en una transacción local. No sobrescribir cambios locales pendientes; reconciliar base remota y overlay local. Conflicto misma entidad: conservar ambas versiones y ofrecer resolución; no last-write-wins silencioso. Cambios independientes se conservan. Backoff con jitter, single-flight por cuenta/workspace, coordinación entre pestañas, reintentos al abrir/online/focus; no depender de Background Sync. Evitar polling continuo y keep-alive artificial.
## Auth y seguridad
Better Auth integrado en NestJS; revisar documentación y compatibilidad Prisma. Preferir proxy same-origin /api en Vercel hacia Render para cookies first-party; validar OAuth callback, origin, trusted origins, CSRF, Secure/HttpOnly/SameSite y rutas SPA. No asumir que cookies cross-site funcionarán. Primer login requiere red. Sesión expirada: acceso local previamente autorizado según política explícita; sincronización bloqueada hasta reautenticar. Logout/cambio cuenta: bloquear acceso local anterior, advertir pendientes y no descartarlos silenciosamente. IndexedDB no es cifrado ni control de acceso fuerte frente a acceso al dispositivo; documentar revocación offline y riesgo de pérdida. Rate limit auth y sync; validar membresía en servidor; secretos solo servidor.
## Despliegue
Vercel SPA estática con rewrite de rutas y proxy API prioritario; Render NestJS, Neon PostgreSQL. Docker Compose se reserva para pruebas aisladas locales y de CI. No migrar automáticamente en cada arranque sin estrategia revisada. Health endpoint, logs sin datos sensibles. Cold starts no bloquean UI; primer login sí depende de red. Cuotas gratuitas y condiciones deben verificarse antes de publicar. Sin dominio propio ni Resend.

## Implementación F1

- Prisma 7.10.1 usa el generador ESM local en postinstall y PrismaPg con pool diferido. Nest cierra el cliente al apagarse. La API requiere configuración válida al arrancar. La salud del proceso no consulta PostgreSQL. Prisma 8 RC queda fuera del rango del [adaptador oficial](https://better-auth.com/docs/adapters/prisma). La excepción de pnpm para effect 3.22.1 corrige GHSA-7589-6fvf-x4pw en @prisma/config. Revisar al actualizar Prisma.
- User tiene varias Session y Account. Verification soporta los estados de OAuth. UUID nativos, fechas timestamptz(3) y unicidad de correo, token y par proveedor/cuenta. El trigger de la migración inserta Workspace personal y WorkspaceMember OWNER dentro de la misma transacción que User. La unicidad de personalOwnerId y la PK compuesta impiden duplicados. El propietario nullable permite otros espacios futuros. Conservar el trigger en migraciones posteriores, Prisma no lo describe en su esquema.
- [Integración Express](https://better-auth.com/docs/integrations/express) mediante toNodeHandler antes del parser. Solo rutas permitidas, origen exacto en POST, CSRF de Better Auth activo, sin CORS, respuestas privadas no-store. Cookies HttpOnly SameSite=Lax y Secure con HTTPS. El cliente usa fetch de mismo origen. No registra ni persiste tokens. Límites por ruta en memoria por dirección del socket, 10 intentos de ingreso y 5 registros por minuto. Detrás de un proxy se comparte la cuota. Validar proxies confiables y límites distribuidos antes de escalar. No se confía en cabeceras IP del cliente.
- SessionGuard obtiene la identidad de Better Auth. WorkspaceAccess exige membresía en cada lectura y verifica OWNER en el personal. Los recursos ajenos dan 404. El navegador mantiene únicamente la vista actual en memoria. Al recargar, 401 confirma falta de sesión y un fallo de red o 5xx permite reintentar. Sin almacenamiento local ni acceso desconectado en F1. Para F2 quedan la política de caducidad y revocación offline, aislamiento por user.id y workspace.id, coordinación entre pestañas y bloqueo de datos al cambiar de cuenta sin perder cambios pendientes.

## Implementación F2

Descripción histórica de la primera entrega. Para los contratos vigentes, consultar [Estabilización F2.1](#estabilización-f21).

Esta sección concreta las rutas anteriores con el prefijo público `/api`. Sustituye la política en memoria de F1. La migración aditiva `20261216000000_sync` conserva el trigger de registro. No hay tareas programadas, WebSockets ni migraciones automáticas.

### Protocolo

Todas las llamadas requieren cookie de Better Auth. El servidor deriva la identidad con SessionGuard, comprueba membresía en cada transacción y exige OWNER para escribir. Un espacio ajeno devuelve 404. Se exige Origin exacto en POST, con JSON limitado a 64 KiB. El límite de sync es 180 solicitudes por minuto por dirección de socket en memoria. Un proxy puede compartir la cuota entre usuarios.

| Ruta | Contrato |
| --- | --- |
| GET /api/workspaces/access | Usuario, workspace personal y expiresAt en UTC en una sola respuesta, sin token. |
| GET /api/sync/bootstrap?workspaceId=… | Último estado por agregado, incluidas bajas, y nextCursor de la misma vista Repeatable Read. Snapshot completo, hasMore falso. |
| GET /api/sync/pull?workspaceId=…&cursor=…&limit=50 | De 1 a 100 eventos por página, orden ascendente, records, nextCursor y hasMore. Un cursor inválido, ajeno, futuro o con huecos devuelve 410 y obliga a rehacer bootstrap sin tocar borradores ni cola. |
| POST /api/sync/push | workspaceId y operations, entre 1 y 20 operaciones independientes, sin repetir agregado ni operationId. Devuelve resultados en orden. Entrada inválida devuelve 400 antes de escribir. |

Cada operación lleva dos UUID del cliente, operationId y aggregateId, baseVersion entera (0 al crear), type y payload. El agregado mínimo admite `put` con `{"text":"ejemplo"}` de 1 a 512 caracteres y `delete` con null. No modela recetas ni relaciones de fases futuras. Una baja agrega versión con deletedAt y payload nulo. Un put explícito sobre esa versión restaura el recurso. El último evento es el estado canónico. No hay tabla de producto duplicada.

- PostgreSQL bloquea la fila del workspace hasta commit y protege la membresía durante la escritura. Incrementa syncCursor solo al aplicar. El cursor opaco codifica espacio y contador, nunca confiere permisos. Ni la hora del dispositivo ni una secuencia previa al commit deciden el orden.
- El lote se confirma en una transacción con eventos y recibos. Un fallo técnico revierte el lote. Cada operación independiente tiene su propio resultado de negocio. No se aceptan cadenas dependientes dentro del lote. Un mismo agregado se envía en orden en peticiones sucesivas.
- `sync_receipts` tiene clave por espacio y operación. Se verifica actor y SHA-256 del contrato normalizado para devolver el recibo original. Reutilizar el ID con otra intención da rejected sin revelar ni sustituir el recibo. Una respuesta perdida se reintenta con el ID original.
- `applied` confirma la versión siguiente. `conflict` conserva la versión canónica y la edición local. `rejected` cubre además bajas inexistentes o repetidas y versiones agotadas. No hay desempate por tiempo. Solo se retira una operación con acuse válido o decisión explícita. Resolver acepta la base actual o vuelve a encolar el último borrador con UUID nuevo y versión remota. Ambas opciones sustituyen la cadena pendiente del agregado tras confirmación.

### Persistencia y recuperación

Dexie mantiene una base por par usuario y workspace. En v1 hay remote, drafts, meta y outbox. V2 añade el índice de estado y migra filas antiguas a pending. La vista lee primero drafts y luego remote. La escritura optimista y la outbox comparten una transacción. Los recibos se verifican y aplican en otra. Cada página y su cursor se guardan juntos. Pull solo avanza la base remota y respeta el borrador. Un fallo de cuota revierte la escritura y debe comunicarse al usuario. No se puede garantizar persistencia si el navegador expulsa el origen, se borra el perfil o falla el dispositivo.

El motor usa Web Locks por cuenta y espacio y liveQuery entre pestañas. Al abrir, volver al foco, detectar trabajo, recuperar red o reintentar, verifica acceso antes de bootstrap, push y pull. Los fallos temporales, timeouts y 429 usan hasta seis reintentos exponenciales con jitter antes de esperar otro disparador. No hay polling continuo. La PWA precarga únicamente HTML, JS, CSS, iconos y manifiesto locales. Excluye API y salud del fallback de navegación. La actualización pide confirmación y conserva IndexedDB.

### Acceso local

La base mise-access contiene la última autorización local, nunca credenciales ni tokens. El primer ingreso requiere red. Se permite el acceso hasta el expiresAt conocido, sin prolongación por fallo de red. Se comprueba al abrir, por temporizador y al volver a la página. Una respuesta 401 antes de esa fecha indica sesión inválida o posiblemente revocada. Better Auth no permite deducir la causa exacta de cada 401. Al cambiar identidad o perder autorización se bloquea el contexto previo. La sincronización requiere validación online. Salir advierte sobre pendientes, retira el acceso local entre pestañas y conserva la cola por cuenta. Si falla la salida remota, se guarda la marca de cierre y se reintenta antes de volver a entrar.

Una revocación remota no se conoce sin red. El reloj local, IndexedDB y el perfil de navegador no son barreras frente a quien controla el dispositivo. Los datos locales no están cifrados. Se requiere contexto seguro con Web Locks, IndexedDB y service workers para el flujo completo. No se purgan eventos, recibos, tombstones ni datos de cuentas cerradas. El snapshot completo y esta retención requieren evaluar volumen y una política de compactación antes de escalar. No se fijó una caducidad de datos adicional.

## Estabilización F2.1

Esta etapa corrige la infraestructura de F2. Sustituye los contratos de put, acceso, actualización y coordinación anteriores. No incorpora módulos de producto.

### Identidad y bloqueo

- **Validación online.** Al reabrir o recuperar red se desmonta la vista privada. Solo una respuesta válida de GET /api/workspaces/access autoriza a mostrarla. Cada solicitud tiene 12 s de plazo. Una demora o un fallo de red no prueban revocación ni permiten identificar la cookie mediante IndexedDB. Se ofrece reintento en una pantalla neutra. La SPA no sustituye silenciosamente la identidad por la última conocida.
- **Restauración sin red.** Si navigator.onLine es falso al abrir, se requiere una autorización en mise-access v2, protocolo compatible, vencimiento futuro y coincidencia con una generación aleatoria local. localStorage solo contiene el marcador de coordinación o bloqueo. No es una base de datos, credencial ni prueba de identidad. Se sigue usando IndexedDB para los datos. Se comprueba el plazo al cargar, por temporizador y al volver a la página. La primera apertura tras la actualización de la concesión v1 requiere red. Ninguna comprobación offline puede detectar revocaciones remotas todavía desconocidas.
- **Sesión confirmada.** El guard valida la cookie en Better Auth. Devuelve una huella SHA-256 del UUID de sesión en context, separada del token y sin poder de autenticación. Sync exige X-Mise-Context y compara con la sesión actual. La identidad y los permisos proceden del servidor. El cierre diferido utiliza la huella para evitar cerrar una sesión sustituta.
- **Bloqueo.** Tras la confirmación de salida, o al recibir una denegación, se invalidan la ejecución y el estado en memoria antes de esperar IndexedDB. BroadcastChannel y el evento storage notifican a otras pestañas. Una marca independiente invalida la concesión aunque falle la escritura en Dexie. Si falta la marca, no hay coincidencia o el almacenamiento no está disponible, no se abre la vista offline. Si fallan simultáneamente todos los canales persistentes, no se puede garantizar una marca duradera después de reiniciar el dispositivo. El perfil local y su reloj forman parte del límite de confianza. Evitar perfiles compartidos.
- 401 requiere autenticación. 403 y 404 bloquean el espacio con mensajes distintos, sin reautenticación automática. El reintento explícito exige revalidar. Un cambio de identidad detectado durante sync detiene esa generación y vuelve a pantalla neutra. 429 y 5xx conservan la cola y usan reintentos acotados con jitter. Sin Web Locks se informa el requisito y se bloquea la entrada. No hay segundo escritor sin coordinación.

### Edición, protocolo y adaptadores

El frontend 2.1 declara application-version en el HTML. El protocolo 2 se anuncia en access y se exige mediante X-Mise-Sync en los tres endpoints. El servidor devuelve 426 ante una versión ausente o distinta. Un frontend nuevo no envía mutaciones a un servidor que no anuncie compatibilidad. El service worker identifica los builds mediante hashes de recursos y mantiene la activación con confirmación. Actualizar primero el servidor, luego el cliente y reabrir las pestañas antiguas. No restablecer IndexedDB para solucionar incompatibilidades.

La operación de formato 1 incluye entity, aggregateId, operationId, baseVersion, type y payload. Un agregado se identifica con un UUID único dentro de su espacio, independientemente del tipo. El registro de producción no habilita entidades todavía. Los tests inyectan dos adaptadores en memoria. Cada adaptador declara esquema Zod y autorización. Nunca se interpretan nombres de tablas recibidos del cliente. Los eventos contienen el tipo y el valor en la columna JSON existente, también en tombstones. El historial experimental anterior de fixtures no se usa en producción. No hubo cambios en las dos migraciones.

1. Para dar de alta, utilizar store.create(entity) y guardar con create y versión cero. Para editar, abrir con store.edit(id), mantener el EditContext y los datos juntos durante todo el formulario. El contexto incluye ámbito, identidad del agregado, tipo, baseVersion observada y condición de baja.
2. Guardar mediante store.write(context, type, payload). Una nueva edición sucesiva vuelve a abrir el borrador. Nunca sustituir el contexto de un formulario abierto por la versión de un pull. Un update normal no puede restaurar una baja. La intención restore requiere una baja y versión corriente. Delete lleva payload nulo.
3. Validar en ambos extremos los datos del adaptador, caracteres nulos, UTF-16 sin pareja y tamaño de la operación (16.000 bytes). El lote admite hasta 20 agregados distintos, un máximo local conservador de 64.000 bytes y 64 KiB HTTP. Las envolturas inválidas se rechazan antes del lote. Una operación identificable con datos inválidos obtiene rejected y motivo. Los recibos se vinculan a actor, espacio, UUID y contenido canónico. Una caída técnica revierte la transacción completa.
4. La cabeza de cada cadena puede estar pending, rejected, conflict o incompatible. Los seguidores quedan waiting. Dexie v3 selecciona solo cabezas pendientes mediante [state+seq]. El acuse válido promueve al siguiente en la misma transacción. La migración conserva cursor, borradores y operaciones no interpretables. No reescribe una operación ya enviada. Un cliente antiguo no puede abrir una versión superior de la base con su versión anterior.
5. Las operaciones rechazadas conservan dato y motivo. El formulario futuro debe corregir el borrador y llamar a resolve con la elección, revisión observada y payload corregido. La decisión confirma la sustitución de la cadena completa por un UUID nuevo o la aceptación del estado remoto. Se comparan el UUID de cabeza, la revisión del último borrador y ambas versiones para detectar carreras. Si vuelve a cambiar la base, se conserva otro conflicto. Las incompatibles requieren un adaptador o migración compatible y no se descartan.
6. Cada turno toma un Web Lock por cuenta y espacio, verifica identidad, procesa como máximo un lote y una página incremental y libera el lock antes del siguiente turno. El controlador de ejecución cancela esperas y fetch. Una cancelación no deshace un commit remoto. Se reenvía la misma intención con el mismo UUID cuando corresponda. No se permite que un acuse posterior reactive una generación detenida.

Los agregados futuros deben encapsular las relaciones que se confirman juntas, con reglas de autorización y validación en servidor. Por ejemplo, una receta y sus hijos podrán viajar como una sola operación y una entrada independiente como otra. Un cambio compuesto debe validarse como unidad y escribirse bajo la misma transacción y recibo. No basta agrupar operaciones independientes en un lote para obtener atomicidad de negocio. No se adelantan las tablas ni los servicios de producto. El bootstrap completo y la retención siguen sujetos al plan de compactación del informe de auditoría.

La estrategia histórica de activación inmediata queda sustituida por la activación natural de F8.1E. En navegadores que no anuncien la recuperación de red se dispone de «Sincronizar ahora» y «Reintentar». La prueba de Firefox emplea esta ruta manual.

## Estabilización F2.2

Esta decisión sustituye la barrera de arranque online de F2.1. El primer ingreso requiere conexión. No hay PIN, sondeos de mantenimiento ni ampliación del plazo en caso de error.

| Condición | Evidencia y efecto |
| --- | --- |
| Identidad local autorizada | Concesión válida del perfil en mise-access, usuario y espacio, protocolo, contexto, expiresAt, generación coincidente, marcador de continuidad y ausencia de cierre pendiente. Permite leer y editar sin esperar el lock de red. |
| Sesión remota confirmada | GET /api/workspaces/access validado y correspondiente al mismo usuario, espacio y contexto. La confirmación previa no autoriza un turno nuevo. |
| Disponibilidad | navigator.onLine orienta los intentos. Timeout, fallo de transporte, 429 y 5xx mantienen vista, plazo y cola. La reconexión activa al motor sin desmontar los formularios. |
| Sincronización | Cada turno revalida sesión y concesión. Cada endpoint exige contexto de sesión, versión y permisos en el servidor. El marcador público nunca decide permisos. |

### Continuidad y privacidad

El plugin de Better Auth 1.7.30 observa los encabezados Set-Cookie de sesión en onResponse y añade un UUID aleatorio independiente con el mismo plazo, Path=/ y SameSite=Lax. Usa __Host-mise-continuity y Secure en HTTPS, mise-continuity en desarrollo HTTP. El cierre elimina el marcador. La cookie de autenticación permanece HttpOnly. Véanse [plugins](https://better-auth.com/docs/concepts/plugins) y [cookies](https://better-auth.com/docs/concepts/cookies).

El cliente anuncia cada login antes del envío, invalida la generación y serializa la petición con la validación. El retorno OAuth queda sujeto al marcador emitido por el servidor y a una nueva comprobación de identidad. El cierre cancela el contexto antes de esperar la persistencia. El arranque compara generación y cookie antes y después del acceso remoto y al publicar la concesión. Si cambia, descarta la respuesta. Sin marcador solo se permite la entrada confirmada por red. Una instalación anterior requiere nuevo ingreso para obtener continuidad offline. Actualizar primero el servidor y después la SPA, cerrar pestañas antiguas y comprobar que el proxy conserva ambos encabezados.

La rotación cubre también un ingreso directo a la API de Mise fuera de la SPA. En navegadores con Cookie Store se escucha el cambio de la cookie pública. También se comprueba al recuperar el foco, reanudar, validar y sincronizar. El navegador no permite a JavaScript observar directamente la cookie HttpOnly. El par de cookies no constituye una transacción y el aviso de cambio es asíncrono. Un navegador sin eventos puede mantener una vista ya abierta hasta la siguiente comprobación. No hay garantía ante alteración exclusiva de la cookie privada por herramientas privilegiadas, un proxy que filtre el marcador, XSS o manipulación del perfil. Usar perfiles separados en dispositivos compartidos. Las revocaciones remotas desconocidas no se detectan sin red. No se cifra IndexedDB y se confía en el reloj del dispositivo.

Ante 401, 403, 404 o cierre, la vista se bloquea y se intenta invalidar en localStorage e IndexedDB independientemente. Si falla la escritura del marcador local se intenta eliminar además la cookie pública. BroadcastChannel y storage propagan la transición. Si todo soporte persistente falla, no se garantiza el bloqueo tras reiniciar. Nunca se elimina la outbox al bloquear.

### Procedencia y recuperación

Dexie v4 conserva las tablas anteriores. EditContext incluye el ámbito de usuario y espacio, entidad, versión remota observada, baseVersion, baja y draftId. write contrasta la revisión en la transacción de guardado. El último UUID aplicado por agregado se guarda con el acuse. Solo ese acuse puede convertir un borrador observado en la misma versión confirmada. Una edición originalmente canónica mantiene su base para que el servidor detecte conflictos. Si el borrador cambió o se descartó, se guarda una copia separada en recovery y se comunica StaleEdit. La copia nunca es una operación para enviar. La vista muestra hasta veinte copias para revisión manual.

La actualización examina una vez las cadenas antiguas y bloquea la cabeza si faltan metadatos o el formato es incompatible, incluidos conflictos y rechazos. No se infiere si un put era una restauración. recover exige una selección explícita, cabeza y versión vigentes, intención y datos válidos para el adaptador. Archiva la cadena y el borrador al reconstruir con otro UUID en una sola transacción. Ante un fallo se conserva el original. Sin adaptador de producto, la interfaz informa y conserva el contenido. No hay conversión automática ni purga.

## Aprobación técnica de F2 para el MVP

La [auditoría inicial](AUDIT-F2.md), la [reauditoría de F2.1](REAUDIT-F2.md) y la [verificación de F2.2](VERIFY-F2.2.md) conservan las decisiones y resultados de cada ronda. F2.1 reforzó cancelación, aislamiento e integridad. F2.2 permite abrir una concesión local vigente y vuelve a comprobar la identidad antes de enviar. El propietario acepta las limitaciones del perfil confiable, la notificación asíncrona de cookies, la revocación diferida sin red y la recuperación explícita de formatos antiguos.

El comando pnpm test con PostgreSQL aislado incluye dos controles en Chrome. El observador de identidad contrasta el marcador durante las mutaciones del DOM desde el arranque. La recuperación usa el transporte de la SPA e IndexedDB real, detiene la validación, conserva el UUID al reabrir y comprueba un único evento y recibo tras perder el acuse. El cliente instrumental se compila en memoria exclusivamente para la prueba. El registro de producción sigue vacío.

La migración aditiva de F2 inicializa syncCursor a cero y crea sync_events y sync_receipts. Las claves foráneas con borrado en cascada solo afectan a bajas futuras del espacio. El arranque de desarrollo no migra la base. El [registro de cierre](ROADMAP.md#cierre-técnico-de-f2) distingue la validación aislada del estado de Neon.

En F6 se medirán el coste de migración y el crecimiento de la cola en móviles, la necesidad de compactación y la instalación y actualización de la PWA en Android, iOS y Safari reales. Quedan por validar el proxy HTTPS, ambos Set-Cookie por separado, el retorno de Google, la salida y el arranque en frío con los proveedores reales.

## F3 · Recetas e ingredientes

Se mantienen el protocolo 2, formato 1, el contexto de F2.2 y los tres endpoints de sincronización. El registro productivo expone solo recipe e ingredient con escritura OWNER. Swagger describe ambas variantes en push. El workspace y el UUID provienen de la envoltura autorizada. El servidor obtiene actor y permisos de la sesión y la membresía. El adaptador de persistencia se ejecuta dentro de SyncService, bajo el bloqueo del espacio y después de contrastar recibo, tipo, intención y versión.

- Ingredient guarda nombre visible y clave normalizada por NFC, recorte, espacios simples y minúsculas. Se preservan los acentos y no se infieren plurales. La clave única por espacio se libera al marcar la baja. La FK compuesta y el control de actividad excluyen referencias ajenas o eliminadas. Una referencia activa impide la baja.
- Recipe lleva nombre, categorías de enum PostgreSQL, porciones y kcal opcionales por persona. Ambas raíces guardan UUID, workspace, versión y fechas de creación, actualización y baja. RecipeIngredient y RecipeStep se identifican por espacio, receta y UUID estable. Las posiciones son contiguas desde cero, únicas por colección. Se reemplazan ambas colecciones en la misma transacción que la raíz, evento, cursor y recibo. Las bajas mantienen las filas históricas y publican payload nulo. Restaurar vuelve a validar las referencias.
- quantity es texto decimal con coma o punto, entero o fracción positiva. Máximo doce cifras por componente. El dominio usa BigInt para numerador, denominador, escalado y reducción. No hay conversión entre dimensiones. Unidades g, kg, ml, l, unit, tsp, tbsp, cup, clove, pinch y taste. Solo taste exige cantidad nula. La nota y las kcal desconocidas se representan con null. Nombres de hasta 120 caracteres, notas de 300 e instrucciones de 2000. Se conserva el límite de 16 000 bytes por operación.
- Dexie v4 conserva remote, drafts, recovery y la outbox indexada. La vista reactiva superpone borradores por UUID. Se comprueban referencias y duplicados dentro de la transacción de escritura. El formulario conserva el EditContext de apertura. El orden se reconstruye al guardar. Las fechas locales de borradores solo ordenan la vista. El servidor determina la versión.
- El alta del ingrediente se encola antes de la receta. La selección por secuencia y el procesamiento secuencial permiten que el servidor vea altas anteriores incluso en el mismo lote. Una receta no se aplica parcialmente. Si falla una dependencia, la cabeza queda rechazada con recibo y se conservan borrador y seguidores. Las decisiones reemplazan toda la cadena y vuelven a comprobar las revisiones. Los fallos de transporte reutilizan el UUID original.

## F3.1 · Recuperación de líneas y decisiones de descarte

Se mantienen Dexie v4, protocolo 2 y las migraciones originales. Cada borrador guardado de receta añade un mapa opcional local `references`. La clave es el UUID estable de RecipeIngredient. El valor contiene el UUID de Ingredient y el nombre al guardar. El rótulo solo se usa si coinciden ambas identidades. No concede acceso, no habilita ingredientes eliminados y no forma parte del payload, la huella ni el recibo. Se escribe junto al borrador y la outbox. Antes de aplicar bajas, rehacer bootstrap o retirar una intención de catálogo se completan los borradores anteriores con los nombres todavía presentes. Un nombre que ya se perdió en F3 no puede reconstruirse a partir del UUID.

El catálogo activo del espacio es la fuente de reemplazos. Las altas rechazadas, incompatibles o en conflicto se excluyen de las opciones y se vuelven a comprobar al guardar. Ante una baja o un duplicado, cada línea muestra el nombre anterior y permite elegir un sustituto. Dos líneas pueden apuntar al mismo ingrediente. Cambiar la referencia no agrupa líneas ni modifica cantidades, notas, unidades o pasos. El reordenamiento explícito cambia posiciones. Hay que resolver todas las líneas no disponibles para guardar. Se admite hacerlo offline. Si todavía no hay sustituto se puede crear desde el formulario. Quitar la línea adicional de esa creación si solo se necesita el ingrediente en la línea original. El servidor valida de nuevo las referencias y la membresía antes de confirmar.

| Situación | Decisión |
| --- | --- |
| Versión remota activa | Aceptar la versión existente o reenviar el contenido local sobre la revisión observada. |
| Tombstone | Aceptar la eliminación o restaurar explícitamente el contenido válido. |
| Alta rechazada sin versión remota | Corregir el contenido y confirmar el reenvío o descartar explícitamente la copia local. La opción remota se rechaza también en el almacén. |
| Dependencia rechazada o eliminada | Reemplazar por línea y guardar. Ante duplicate se puede corregir el nombre de la intención de catálogo o elegir el UUID existente en cada receta. Ante in-use retirar primero las referencias o aceptar el ingrediente remoto. |
| Fallo de transporte | Mantener la operación y su UUID. El motor de F2 reintenta sin recomponer el agregado. |
| Operación incompatible | Mantener bloqueada y conservar la cadena. La resolución normal no permite descartarla. |

Descartar exige ausencia de registro remoto y confirmación. La misma transacción archiva en recovery el borrador y la cadena completa, incluidos los recibos disponibles, y retira la copia activa y sus operaciones. Si falla el archivo se revierte todo. Las recetas dependientes mantienen sus propios borradores y referencias. El archivo es de consulta manual, no se reenvía. La resolución de un rechazo emplea una operación nueva tras verificar la revisión de la cabeza, del borrador y de la base remota. Ningún cambio modifica una operación ya enviada.

Los formularios comunican solo su estado modificado a SyncPanel. El cierre voluntario distingue los campos sin guardar de la cola persistente y permite cancelar sin desmontar el formulario. Revocación, caducidad y cambios de identidad siguen el bloqueo de F2 sin pedir permiso. No hay autoguardado ni persistencia de pulsaciones.

### Consulta del archivo de recuperación

El panel cuenta las filas de recovery en la base de la cuenta y espacio activos. Solo al abrir el archivo lee el contenido de la página elegida, hasta veinte filas en orden de clave primaria autoincremental. El desplazamiento es estable porque las copias solo se añaden. Cambiar de ámbito desmonta el panel y sus suscripciones. Al volver se inicia en la primera página. Consultar o cambiar de página no escribe en outbox. La [reconstrucción manual](../README.md#recuperar-una-receta-en-f31) crea una intención nueva y deja el archivo original intacto.

La regresión de paginación comprueba el límite exacto de cinco páginas y la incorporación reactiva de una sexta desde otra pestaña. La fecha del borrador puede repetirse. La clave primaria del archivo mantiene el orden. Si se incorporan purgas en el futuro, habrá que revisar la estabilidad del desplazamiento.

## F4 · Plan como agregado

El adaptador `plan` comparte protocolo 2, formato 1 y Dexie v4 con el recetario. Solo OWNER escribe. Cada fila visible se lee en la misma transacción que su contexto de edición. El formulario conserva ese contexto hasta guardar. Cada acción produce una revisión completa con una única operación y una única transacción local. La identidad y el acceso siguen las reglas de F2.2. Se mantienen las dos revisiones en conflicto hasta una elección explícita y el archivo por cuenta de F3.1.

La raíz MealPlan guarda el intervalo por inicio y semanas. MealPlanEntry identifica por UUID cada fecha y comida, con índice único compuesto. PlanSnapshot comparte contenido dentro de una revisión, con claves compuestas por espacio y plan. La FK de receta admite bajas lógicas. La API comprueba las identidades de ingredientes dentro del mismo espacio. Los contenidos históricos proceden del cliente y no acreditan una versión canónica. Nunca autorizan cambios en el catálogo. Las entradas y fichas se reponen dentro de la transacción de evento y recibo. El servidor contrasta los UUID de las posiciones existentes incluso al restaurar.

Los planes salen individualmente con X-Mise-Plan igual a 1 en el push JSON. El parser permite 1 MiB en ese caso y la operación normalizada admite hasta 1 000 000 bytes UTF-8. Los demás envíos conservan el parser de 64 KiB, los lotes de 64 000 bytes y las operaciones de 16 000. Bootstrap y pull conservan sus contratos y cursores. Clientes antiguos desconocen la entidad y necesitan actualizar la PWA para aplicar una página con planes. Véanse [algoritmo, medidas y aceptación](F4.md).

### F4.1 · Transición de entradas bloqueadas

Para actualizar o restaurar, SyncService autoriza, serializa por workspace, consulta el recibo y contrasta la versión base antes de invocar [persistPlan](../apps/api/src/plans/persist.ts). En la misma transacción, antes de cualquier escritura del agregado, se comparan las posiciones persistidas con las entrantes por UUID, fecha y comida. La validación Zod de una sola revisión sigue comprobando el calendario, las referencias y la regla de repetición.

El bloqueo relevante es el de la entrada persistida. Se leen por espacio y plan las fichas protegidas, una vez por posición distinta. Se compara su JSON canónico completo con el de la ficha resuelta en la revisión entrante. El orden de claves de objeto y el índice interno pueden variar. El UUID de receta, versión, nombres históricos, líneas, cantidades, porciones, pasos, orden de los arreglos y demás valores deben coincidir. La misma condición rige al desbloquear y al restaurar una baja. La baja completa conserva las filas históricas.

Una versión obsoleta produce conflicto. Con versión vigente y datos estructuralmente válidos, alterar una ficha protegida devuelve `rejected` con motivo `locked-entry`, estado canónico vigente y recibo idempotente. Se conservan versión, cursor, agregado y eventos. La cola mantiene el borrador y detiene la cadena rechazada hasta una decisión expresa. El desbloqueo y la sustitución generan dos revisiones locales independientes y ordenadas. La segunda espera el acuse de la primera. No cambia el formato de operaciones, el protocolo 2 ni Dexie v4.

### Estado de persistencia de F4.1

En Neon de desarrollo el plan completo constituye la unidad de versión, evento y recibo. Las tablas físicas son meal_plans, meal_plan_entries y plan_snapshots. La referencia a la ficha incluye espacio y plan. Un rechazo conserva el recibo sin adelantar el cursor. El [informe de verificación](VERIFY-F4.1.md) recoge la restauración y las comprobaciones de la migración aditiva.

## F4.2 · Recetas incompletas

La migración `20261218000000_recipe_drafts` añade `recipes.pendingReview` nullable y reemplaza el CHECK de las líneas dentro de una transacción. Se conserva la posición no negativa. La cantidad es nula exactamente para `pending` o `taste`. La primera unidad impide planificar. Los hijos pueden estar vacíos. El estado se deriva en cada lectura. Al resolver la revisión se omite la propiedad en el payload y se limpia la columna en PostgreSQL.

`recipeSchema` admite borradores. `plannableRecipeSchema` exige líneas resueltas, pasos y ausencia de revisión. Las fichas de planes usan el segundo contrato. La elegibilidad de nuevas selecciones se resuelve con el catálogo local disponible antes de calcular Hall. No se reevalúan las fichas históricas contra la receta de hoy. Se conservan la protección de bloqueos de F4.1 y las comprobaciones de referencias del servidor.

Se mantiene Dexie v4, protocolo 2 y formato 1. No cambian las tablas locales, los índices, la outbox ni la resolución de conflictos por agregado. El concepto de receta incompleta es independiente del overlay de ediciones sin confirmar. El contrato de contenido se amplía y exige actualizar los lectores antiguos. La CLI de servidor reutiliza `SyncService.pushInTransaction` sin añadir rutas HTTP. Véase [transacción y compatibilidad](F4.2.md).

## F5 · Compras y portabilidad

Cada intervalo es una proyección de MealPlan y de los ShoppingItem del mismo workspace, plan y listId. La migración aditiva 20261218120000_shopping crea shopping_items con clave compuesta, FK al plan, índice por lista y versión positiva. El contrato Zod shopping separa manuales de estados derivados. Solo las filas editadas generan eventos. Se conserva el protocolo 2, formato 1 y Dexie v4. Un cliente anterior desconoce shopping y puede detener el pull. Actualizar todos los clientes antes de generar eventos de F5.

Las fechas y UUID deterministas se validan en el servidor bajo el bloqueo del workspace. El bootstrap y pull usan los eventos existentes. La importación local confirma toda la copia con la outbox en una transacción Dexie. Cada operación se valida y sincroniza después según F2. El módulo de impresión usa DOM de texto y CSS local, se precachea y se carga al imprimir. Workbox reclama las pestañas al activar el worker para que la primera visita instalada pueda cargar módulos sin conexión. Se conserva la confirmación de actualización.

Véanse [contratos, algoritmo, límites y pruebas](F5.md).

### F5.1 · Ámbito de impresión y revisión del total comprado

Account expone la señal de cancelación de la autorización activa mediante AuthorizationLifetime. La impresión se limita a esa señal, a la cuenta y workspace de LocalStore y a la generación que verifica allowed. La lista cancela una solicitud anterior, la carga diferida comprueba su vigencia antes de publicar y el documento retira su propio nodo y escuchas al invalidarse. La propiedad temporal del nodo no depende de recibir afterprint. El diálogo y los archivos externos quedan fuera de la aplicación.

El editor de cantidades conserva la fila de apertura y su EditContext por producto dentro de la lista. La proyección puede cambiar durante la edición. Se vuelve a comparar versión local, revisión remota y UUID de borrador al enviar. Aplicar una divergencia exige revisar la propuesta frente al total vigente. Una segunda modificación invalida esa revisión. El guardado sigue pasando por LocalStore.write y la misma outbox transaccional. Véase [F5.1](F5.1.md).

## Verificación independiente de F5.1

El total comprado conserva su revisión en Checklist. El formulario manual se vuelve a montar al cambiar baseVersion y pierde los campos sin enviar antes de que puedan llegar a Dexie. Véase [F5-05](VERIFY-F5.1.md).

## F5.2 · Campos del producto manual

[Política de edición](F5.2.md). Checklist separa la revisión inicial, los campos sin enviar y la fila reactiva por UUID dentro del intervalo. Compara nombre, nota y medida (cantidad y unidad juntas) con la base antes de usar el contexto vigente. El total comprado conserva su propia revisión. No se persiste la edición sin guardar al desmontar la lista.

## Esquema de desarrollo tras F5

Neon tiene las seis migraciones hasta 20261218120000_shopping. El cliente y la API deben reconocer shopping antes de sincronizar. Se mantienen el protocolo 2, el formato 1 y Dexie v4. [Comprobación de restauración, migración y compatibilidad](VERIFY-F5.2.md).

## F6.1 · Navegación y autorización

React Router conserva el acceso público y la raíz autenticada. Dentro de esa raíz, SyncPanel monta AppShell, mantiene el motor y coordina la vista activa. Los cuatro destinos son vistas internas. No se añaden rutas públicas, historial por pantalla ni datos de plan en URL. La recarga vuelve a Hoy. El cambio voluntario de módulo consulta el indicador de edición antes de desmontar. El perfil abre un diálogo sin desmontar la pantalla. Denegación y revocación mantienen la prioridad del bloqueo de F2.

La clave de cuenta y espacio del panel limita la selección de Hoy, la última lista y el mapa de intervalos en memoria. Se conservan exclusivamente durante ese montaje. Compras valida el plan contra la vista local y sigue calculando la identidad a partir del plan y de las fechas inclusivas. Un cambio de día no redirige la lista abierta. El único ajuste visual persistente es mise-theme, común al navegador, sin identificadores. El arranque lo lee antes de pintar y vuelve al sistema si falta. Workbox incluye los dos WOFF2 del build.

Hoy utiliza la consulta reactiva del planificador sobre remote, drafts y outbox. Solo considera planes visibles con entradas de la fecha civil local. Se recalcula al llegar la siguiente medianoche local, al volver al foco, al restaurar la página o cambiar su visibilidad. No hay sondeo. La consulta de una ficha usa el snapshot del plan con su escala exacta. Se conservan Dexie v4, protocolo 2, formato 1, permisos, sesiones y autorización de impresión.

## F7.1 · Política del piloto personal

Esta sección actualiza las previsiones de F1 y F7.0. [Implementación y evidencia](F7.1.md) y [configuración por entorno](DEPLOYMENT-PLAN.md). La SPA consulta /api en su propio origen. En desarrollo Vite mantiene su proxy local. En producción la función Node de Vercel reenvía solo las cabeceras previstas y autentica el salto a Render. El servidor ignora la cadena X-Forwarded-For y solo acepta la IP validada junto con la clave de salto. Health verifica proceso. El guard sigue comprobando identidad antes de acceder a membresías o datos.

El callback Google vincula la sesión emitida a correo normalizado y sujeto del proveedor. Se rechazan sesiones antiguas sin esa procedencia. La configuración de la lista se carga al iniciar la API. Tras aplicar un cambio y reiniciar, el siguiente control remoto rechaza al usuario retirado. Una concesión offline válida puede usarse hasta su vencimiento si todavía desconoce la revocación. La denegación conocida invalida el acceso local sin eliminar la cola. No hubo cambios en Dexie, protocolo, formato, recibos ni fechas de caducidad.

## F8.1A · Autorización de una sola cocina activa

[Implementación local y evidencias](F8.1A.md). Cada cuenta conserva su cocina original con personalOwnerId y OWNER. La existencia de una única relación MEMBER válida sustituye temporalmente el acceso a la original. Al incorporarse se captura minCursor del destino y rota membershipId de la original. La baja elimina la relación externa y el reingreso genera un ámbito nuevo. La pertenencia a una original inactiva no concede acceso al contenido ni a sus recibos.

El guard autentica la sesión y el [resolvedor](../apps/api/src/workspaces/active.ts) verifica su vigencia y la cocina en la transacción de datos. Todas las escrituras culinarias siguen pasando por SyncService. Bloquear cocinas por UUID ascendente, luego membresías por cocina y usuario y finalmente la sesión. Toda transición futura debe respetar el orden y revalidar tras esperar. Leer bajo bloqueo compartido y escribir bajo bloqueo exclusivo. El CLI simula con una instantánea de solo lectura.

Protocolo 3 usa X-Mise-Sync, X-Mise-Context y membershipId junto a workspaceId. Mantiene formato 1 y el cursor del propietario. El 2 se admite temporalmente solo para la original activa. La PWA sigue en 2 y LocalStore v4. Antes de invitar se requiere actualizarla, revalidar online, adaptar mise-access y retirar el protocolo antiguo. Esta fase no se despliega de forma independiente.

## F8.1B · Cliente de protocolo 3 y continuidad local

[Implementación y evidencia local](F8.1B.md). Esta sección sustituye las reglas de acceso de cliente de F2 y F8.1A donde difieran. El primer montaje tras pasar de protocolo 2 a 3 requiere validación online. Las actualizaciones posteriores del shell conservan el acceso local válido. El cliente usa exclusivamente protocolo 3 y operaciones de formato 1. La compatibilidad 2 del servidor continúa limitada al OWNER original activo hasta el corte coordinado.

- **Acceso.** mise-access v3 conserva active y closing. El cliente exige continuidad, generación publicada, identidad y contexto, rol, cocina, UUID de autorización y plazos válidos. Se conserva el nombre histórico mise-access-v2 del bloqueo y de la señal compartida entre versiones. Solo se guarda una generación opaca o un estado de bloqueo en localStorage.
- **Datos.** LocalStore v4 mantiene la original en `mise:<userId>:<workspaceId>`. La autorización OWNER se registra en meta.owner. MEMBER usa `mise:<userId>:<workspaceId>:<membershipId>`. Cada editor y turno verifica el ámbito. Ningún proceso recorre otras bases para enviarlas o limpiarlas.
- **Cambio.** Una autorización distinta invalida la generación y desmonta los componentes privados. Antes de publicar un OWNER rotado se actualizan registros remotos, cursor y marcas de recuperación en una sola transacción de su base. meta.review suspende los envíos hasta una decisión explícita. La publicación en mise-access y luego en localStorage se puede repetir tras una interrupción. Una incorporación MEMBER nueva comienza en otra base.
- **Plazos.** OWNER conserva expiresAt. MEMBER queda limitado por la sesión, grantExpiresAt y 24 h desde la validación. El vencimiento observado o un retroceso de reloj superior a un minuto respecto de la validación bloquean la generación hasta verificar de nuevo. Solo un acceso online aceptado puede renovar la concesión.
- **Privacidad.** Ambas funciones pueden editar contenido e imprimir. El respaldo JSON administrativo exige OWNER. Las bases suspendidas permanecen en el perfil sin purga ni recuperación compartida. El dispositivo no es una frontera de seguridad frente a quien controla su almacenamiento.

F8.1B no incluía invitaciones, administración de miembros, cambio voluntario de cocina, sondeo periódico ni compactación. La publicación y la retirada del contrato antiguo requieren decisión separada.

## F8.1C · Revisión y continuidad de la autorización

[Correcciones y pruebas locales](F8.1C.md). Se mantienen los protocolos, el esquema SQL y ambos esquemas IndexedDB. Los términos siguientes precisan las garantías de F8.1A/B.

- La decisión OWNER se vincula en memoria al ámbito, sesión, generación, outbox completa por secuencia y versiones observadas de los agregados y referencias de dominio. Incluye cadenas y resultados individuales. La comparación y eliminación de review se serializan en una transacción de meta, remote y outbox. Una decisión caducada no abre el envío. Después de una confirmación válida se permiten nuevas ediciones. El motor revalida antes de enviar y conserva las bases originales. Los cambios aún desconocidos se resuelven por versión en PostgreSQL.
- En pagehide persistido se desconecta del documento el contenedor del portal privado. React conserva el editor en memoria mientras siga autorizado. pageshow verifica la concesión local publicada, el contexto, la generación, la cookie, los plazos y la ausencia de cierre. Una invalidación desmonta el editor y cancela la restauración. La impresión se cancela al salir. No se serializan formularios ni se presupone que el navegador conservará el proceso.
- Para MEMBER son visibles la última versión activa y las bajas posteriores a minCursor. El pull comienza como mínimo en esa frontera, sin incluir el propio evento del límite. Una baja oculta no se materializa como conflicto ni admite restauración en esa alta. Su respuesta es rejected con reason forbidden y record null. La repetición exige actor y huella vigentes. Para un recibo anterior que contiene una baja se comprueba el cursor de esa revisión exacta. OWNER mantiene sus permisos y la recuperación de acuses. Los snapshots funcionales del plan autorizado se conservan.
- La transacción completa admite dos reintentos por P2034 o P2010 con SQLSTATE 40P01 o 40001, incluido el formato de PrismaPg. Cada intento vuelve a resolver permisos bajo los bloqueos originales. Los callbacks no deben publicar efectos fuera de la transacción. Un commit ambiguo no habilita este reintento.

## F8.1D · Contrato privado vigente en local

Esta sección sustituye la coexistencia de transportes de F8.1A–C. Tras autenticar, las rutas de cocina exigen exactamente una cabecera X-Mise-Sync con valor 3. La ausencia, duplicación o incompatibilidad da 426 antes de resolver la cocina. GET /api/workspaces/access descubre la cocina activa y el contexto sin exigir el alta de antemano. Las antiguas consultas de lista, personal y por id se retiran (404 en 3). Bootstrap, pull y push validan también el contexto de la sesión y el par workspaceId y membershipId dentro del ámbito autorizado. La importación local comprueba propiedad activa y pasa el alta resuelta en la misma transacción. La huella de OWNER sigue siendo compatible con operaciones históricas. No hay conversión del formato 1, DDL nuevo ni cambio de versión de IndexedDB.

La primera publicación de acceso 3 sobre una instalación 2 sigue requiriendo red. Un 426 detiene el motor y conserva la sesión y la cola. Una edición abierta puede guardarse antes de mostrar el bloqueo de actualización. Desde F8.1E se debe guardar y cerrar todas las ventanas para completar la activación natural. Al suspender el portal se cierra Mi cuenta. Solo se recupera el foco en el mismo host después de validar la generación. Véanse [ensayos y límites](F8.1D.md).

Antes de emitir un lote OWNER no vacío, el motor relee conjuntamente owner y review en la base local. Exige que el alta siga coincidiendo y que no haya revisión pendiente. Revalida la autorización local después de esa lectura. El servidor sigue comprobando el alta dentro de la transacción ante cualquier rotación posterior.

Si el turno de sincronización de OWNER empieza con revisión pendiente y esta se libera durante la validación, la respuesta iniciada antes del consentimiento no habilita el envío. El motor vuelve a pedir acceso en un turno nuevo antes de construir el lote.

## F8.1E · Actualización de la PWA

[Implementación y pruebas locales](F8.1E.md). El registro nativo de sw.js y el worker de injectManifest sustituyen la activación por mensaje y la recarga. La instalación incluye la descarga del conjunto de recursos de la aplicación con Cache.addAll dentro de install.waitUntil. Se comprueba la integridad de los archivos del build mediante Fetch. Un fallo rechaza la instalación. La caché de Mise se identifica por el manifiesto. Las cachés previas de ese prefijo se retiran en activate. Solo se sirven recursos enumerados y la navegación de la aplicación. API y health no participan.

El worker nunca adelanta la activación, tampoco para la ventana que la pide. Mientras haya clientes controlados por la versión anterior se permite guardar y seguir usando esa versión dentro de la autorización vigente. El navegador puede activar al desaparecer el último cliente anterior. clients.claim no solicita recarga. Una primera instalación puede activarse directamente.

La generación de acceso es independiente del controlador. Antes de montar Account, si la marca de sesión corresponde al formato de generación y mise-access sigue en la versión nativa 20, se pide por MessageChannel la conformidad del worker activo. Solo responde favorablemente cuando la única ventana visible para clients.matchAll, incluidas las no controladas, es la solicitante. Sin confirmación se muestra un aviso neutro. Guardar, cerrar todas las ventanas y abrir una sola permite reintentar. Esta comprobación complementa la activación natural y no es un bloqueo atómico. Después siguen vigentes la validación online inicial, la revisión explícita y las invalidaciones de identidad habituales.

## Cierre técnico local de F8.1 · V1

**APROBADO CON OBSERVACIONES NO BLOQUEANTES**. [Verificación independiente](VERIFY-F8.1E.md) de V81D-01, V81D-02 y V81D-03 completada. Sin publicación ni despliegue. El [seguimiento de F8.4](ROADMAP.md) incluye VE-01 como requisito previo a producción y VE-02.

## F8.2A · Administración local de la cocina activa

[Contratos HTTP, pruebas y límites](F8.2A.md). Los comandos de administración son exclusivamente online en esta fase. Se mantienen el alta automática, el único resolvedor, el contexto de sesión y el protocolo 3. El ámbito observado incluye workspaceId y membershipId. El cliente no selecciona la cocina. La cuenta conserva su OWNER y como máximo una relación externa MEMBER. La retirada elimina solo esa relación. No hay traslado de contenido ni cambios del almacenamiento web.

La octava migración añade workspace_invites y workspace_limits. La primera conserva el digest y la evidencia del consumo incluso tras la baja. La segunda guarda ventanas rodantes seudonimizadas de intentos y listados. Las emisiones se cuentan directamente en las invitaciones de la cocina con su bloqueo exclusivo. La autorización y el consumo se confirman juntos, mientras que el coste de validar un código se registra en una transacción previa independiente.

La resolución transaccional admite incluir otra cocina identificada por el servidor en el conjunto de bloqueos ordenados. En una incorporación se bloquean la original y el destino antes de releer el alta y la invitación. El trigger bind_membership sigue siendo el único responsable de rotar OWNER y asignar el nuevo membershipId y minCursor. Si un cambio concurrente dejó el destino fuera de la primera lectura de bloqueos se devuelve 409 stale-membership. Se debe revalidar access antes de continuar. Las rutas administrativas responden 404 bajo la política de producción tras los controles de sesión y protocolo. F8.2B conserva la responsabilidad de proteger formularios, pendientes y transiciones entre pestañas.

## Secciones opcionales de recetas

La migración aditiva `20261228000000_recipe_sections` crea `recipe_sections` y dos claves foráneas opcionales por espacio, receta y sección. Aplicar antes de actualizar la API y después publicar la web. Las filas existentes permanecen sin sección. El contrato Zod acepta recetas y fichas antiguas sin `sections`. Cuando existe, el arreglo contiene UUID, nombre y posición correlativa. Cada `sectionId` debe apuntar a una sección de la receta. Sin referencia, la línea pertenece a General.

El editor ordena las listas por sección al guardar y recalcula las posiciones globales. La ficha histórica asocia cada nombre con la posición global del ingrediente. La presentación agrupa las líneas sin modificar la ficha y renumera los pasos localmente. El respaldo mise-workspace-v1 conserva los identificadores internos porque su alcance es la receta. La importación remapea las referencias externas como antes.

Se conserva el agregado completo, incluida la transacción de IndexedDB con outbox, el control de versión y la resolución explícita de conflictos. No hay cambios de índices locales. La web anuncia `X-Mise-Sections: 1` en sincronización. Sin esta cabecera, la API devuelve 426 cuando una lectura o actualización alcanza una receta o ficha vigente con secciones. Los clientes anteriores deben actualizarse para continuar. No borrar el almacenamiento local ni las operaciones pendientes.

## F6.5 · Activación coordinada

La instalación sigue verificando la integridad del conjunto de recursos. «Actualizar Mise» envía una solicitud al worker en espera. Este intenta adquirir el bloqueo exclusivo `mise-update` sin esperar, compatible con los bloqueos ya usados para edición y cambio de cocina. Consulta mediante canales privados de mensajes a las ventanas del origen, incluidas las no controladas. Cada una valida el remitente contra su registro, veta una edición, diálogo o impresión y, si acepta, queda temporalmente inerte antes de responder.

Se exigen respuestas afirmativas y el mismo conjunto de clientes en una segunda lectura dentro de tres segundos. La activación mediante `skipWaiting` es exclusiva de ese camino. Un mensaje antiguo `SKIP_WAITING` sigue sin autorizarla. Cada cliente recarga solo al detectar que el worker que preparó es ahora su controlador. Ante un veto se libera la interfaz y se muestra el aplazamiento. Si se pierde la respuesta del worker, la ventana abandona la preparación a los diez segundos. Una ventana nueva entre la última lectura y la activación no recibe una recarga forzada.

El formulario permanece en la pestaña que veta. No se serializan credenciales, códigos ni campos. El arranque vuelve a comprobar la sesión y la concesión offline por los mecanismos normales. El cambio de versión no requiere vaciar la cola, enviar al servidor, cambiar de alta ni borrar IndexedDB. Una ventana anterior a este protocolo no puede votar. Se conserva la activación natural del navegador como respaldo y se mantienen las comprobaciones de concesiones antiguas.

## Referencias del recetario

Una receta editable admite `isSide: true` o una lista única de `sideIds`. El tipo se fija al crear. La API valida destino activo, tipo y cocina bajo el bloqueo del workspace. El planificador solo recibe platos expandidos. Escala cada línea del acompañamiento a las porciones del plato con fracciones exactas antes de crear el snapshot. Proteínas, compras e impresión usan la misma ficha. Las recetas enlazadas se resuelven en lectura, sin replicar contenido en sus padres.

La conversión escribe entre uno y diecinueve acompañamientos y después el plato, con un `conversionId` común en una transacción Dexie. El motor reserva un lote para todo el grupo ordenado. Se respetan los límites de 20 operaciones y 64 KiB del envío. Cada sección conserva sus kcal y permite excluirlas de la resta. La migración `20261231020000_v11` sustituye en una sola sentencia la comprobación de recetas para admitir categorías vacías exclusivamente en acompañamientos. Conserva los registros anteriores. El cliente y el gateway anuncian `X-Mise-Side-Groups: 1` para evitar que un cliente antiguo lea recetas incompatibles. La API usa un punto de guardado en la transacción del workspace. Ante conflicto revierte el grupo completo, sus eventos y recibos provisionales y registra los resultados definitivos para el reintento. La revisión conserva los borradores locales.

La fusión es una única actualización versionada del ingrediente principal. `aliasIds` enlaza identificadores existentes, reservando sus nombres normalizados. El servidor verifica `aliasVersions`, pertenencia, unicidad y ausencia de ciclos. La resolución transitiva cambia la referencia efectiva de todas las líneas. Se conserva la clave física anterior hasta editar la receta. Las compras históricas mantienen las claves por lista, ingrediente y unidad. La proyección agrupada omite exclusiones y suma compras y demanda con aritmética racional, sin modificar las fichas. Los respaldos ordenan las altas de dependencias antes de sus consumidores.

El cliente y el gateway envían `X-Mise-Links: 1`. Una cocina con datos extendidos exige esa capacidad en sync. Los clientes anteriores reciben 426 y mantienen su cola para actualizar en el mismo perfil.

### Actualización entre builds

El aviso reserva espacio por encima del área desplazable en móvil. El navegador comprueba el worker sin usar la caché HTTP de scripts y vuelve a comprobarlo al recuperar visibilidad o conexión. Al aceptar, una edición o una pestaña sin voto aplaza la activación. La pestaña solicitante reintenta mientras espera el mismo worker. El worker obtiene el bloqueo exclusivo, congela las ventanas que consienten y verifica el conjunto antes de llamar a `skipWaiting`. Al activarse reclama los clientes antes de retirar las cachés antiguas de Mise. Cada pestaña recarga una vez al reconocer el controlador preparado. La página de transición anterior a F6.5 está excluida del precache y del fallback de navegación.

Para repetir la prueba de CI, construir web con `VITE_MISE_REVISION=previous`, guardar la salida aparte y ejecutar `pnpm build`. Con PostgreSQL local de prueba migrado, establecer `MISE_PREVIOUS_DIST` en el directorio guardado y ejecutar `MISE_AUTO_RETRY=1 node --test apps/web/test/build-transition.mjs`. Para la instalación antigua, usar `MISE_LEGACY_DIST` con una compilación anterior a F6.5 y ejecutar `node --test apps/web/test/legacy-bridge.mjs`.

## V1.1 · Diario de despensa

Cada confirmación crea un agregado pantry inmutable de versión 1. El registro y el outbox comparten la transacción Dexie. El servidor usa la identidad y membresía activas, el bloqueo de escritura del workspace, el recibo y el cursor transaccional de sync. La migración consolidada `20261231020000_v11` añade un índice parcial sobre sync_events y ajusta la restricción de categorías en una transacción. Cada movimiento es la última versión de su propio agregado y debe conservarse en cualquier compactación futura. No se requiere cambio de versión de IndexedDB. API y gateway admiten X-Mise-Pantry. Sin valor 1 la API devuelve 426 al intentar escribir despensa o sincronizar una cocina con movimientos. Actualizar la PWA en el mismo perfil, sin borrar la cola.

El saldo se calcula con fracciones exactas por raíz efectiva del catálogo y unidad base. Solo kg y L se convierten a g y ml. El orden lógico local y el UUID permiten reconstruir el diario independientemente del orden del bootstrap. La hora del dispositivo es informativa. Se recalcula el saldo bajo bloqueo y se verifica también el orden de reproducción si llegaron cambios concurrentes. Los mínimos comprueban el identificador de la revisión previa. Una inversión apunta al original una sola vez y exige saldo suficiente. Los rechazos quedan en revisión sin afectar al saldo efectivo.

La pareja plan y entrada identifica la preparación. La API contrasta las líneas con la ficha vigente de esa entrada y la disponibilidad al confirmar. Cada línea de compra conserva el identificador del producto y el acumulado previamente incorporado. La suma se valida contra la compra y su unidad. El límite por confirmación es 500 líneas y 58 000 bytes. La copia JSON v1 admite pantry opcional, remapea dependencias y reproduce los movimientos en orden. Solo el propietario puede restaurar movimientos históricos sin exigir que las compras o los planes originales sigan vigentes. Se mantienen los controles de catálogo del espacio, saldo, duplicidad e inversión.

La lectura del diario es lineal más la ordenación por cocina. El saldo solo se reutiliza dentro de la transacción de importación o del lote de sincronización de una cocina. Una operación de catálogo invalida la proyección del lote. Un movimiento tardío fuerza la validación en orden de reproducción y descarta la copia temporal. Cada alta conserva su validación y autorización. El cliente calcula el saldo completo y presenta el historial en grupos de 80. Se mantienen los límites de 5 000 registros totales y 10 MB del respaldo. El exceso provoca un error explícito sin exportación parcial.
