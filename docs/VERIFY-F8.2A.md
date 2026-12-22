# VERIFY-F8.2A · Cocinas compartidas

## 1. Veredicto ejecutivo

**APROBADO CON OBSERVACIONES NO BLOQUEANTES.**

Recomiendo el cierre técnico local de F8.2A y considero que se puede autorizar F8.2B por separado. No encontré una corrección imprescindible antes de implementar la interfaz. La autorización de producción sigue pendiente. Deben mantenerse las rutas cerradas hasta completar la protección local de transiciones, resolver o validar VE-01 y superar las aceptaciones de F8.4 y despliegue. Este informe no cambia el estado de las fases.

La evidencia más relevante es la conservación de las 16 tablas, el rechazo de escrituras con alta obsoleta, el rollback tras expiración real y la recuperación de seis respuestas físicamente interrumpidas. El coste de las consultas administrativas aconseja abrirlas bajo demanda.

**D** observación directa · **T** sonda temporal propia · **P** ejecución propia de pruebas permanentes · **L** lectura · **I** inferencia · **NV** no verificado. Alcance local según F8.0.1 y F8.2A. Los resultados del implementador no se contabilizan como ejecuciones.

## 2. Estado e inventario inicial

D · feature/f8-shared-kitchen en bc636defd26f3858edeb96c408bb2a1b17cf5d69, posterior a 66807ed31806507ad34741b2dbe22f6d3f40e5b0. 188 rutas rastreadas, nueve modificadas y once nuevas. Índice sin diferencias respecto de HEAD. Delta exacto de entrada según git status --porcelain -uall, sin cambios ajenos identificados.

```text
 M README.md
 M apps/api/prisma/schema.prisma
 M apps/api/src/server.ts
 M apps/api/src/workspaces/active.ts
 M apps/api/src/workspaces/workspaces.module.ts
 M apps/api/test/production.test.mjs
 M docs/ARCHITECTURE.md
 M docs/ROADMAP.md
 M packages/validation/package.json
?? apps/api/prisma/migrations/20261222000000_workspace_invites/migration.sql
?? apps/api/src/workspaces/invite-code.ts
?? apps/api/src/workspaces/limits.ts
?? apps/api/src/workspaces/sharing.controller.ts
?? apps/api/src/workspaces/sharing.service.ts
?? apps/api/test/invite-migration.sh
?? apps/api/test/sharing-fixture.mjs
?? apps/api/test/sharing-races.test.mjs
?? apps/api/test/sharing.test.mjs
?? docs/F8.2A.md
?? packages/validation/src/sharing.ts
```

## 3. Entorno y aislamiento

D · macOS, Node 24.14.0, pnpm directo 11.21.0, Prisma 7.10.1 y Chrome 159.0.8154.113. Tres copias sin .git, ignorados ni .env reales. Actual por lista Git con nuevos y verificación de 199 SHA-256. Base e histórico por git archive. MISE_PREVIOUS_DIST apuntó al dist web de 4fde38e2855bc1014acf24ff44650ae7f7755342 con su API compilada.

env -i, HOME y TMPDIR desechables, PATH con binarios seleccionados y sistema. Copias de store v11, metadatos y motores locales. Corepack sin red, pnpm offline sin autogestión ni avisos, fallo de versión configurado como error, autoinstalación Prisma y descargas Playwright desactivadas, mirrors a loopback inservible. Edad mínima cero solo al instalar congelado sin scripts. Builds iniciales en sandbox. Suites y sondas de integración con Seatbelt deny network*, loopback, sockets Unix temporales y Docker. El primer intento de inspección Docker fue denegado y se repitió con permiso. Sin acceso a servicios remotos, auditoría de paquetes, credenciales reales ni cambios globales. El daemon queda fuera de Seatbelt. Sin captura de tráfico del equipo.

D · postgres:17-alpine local sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325, --pull=never, --rm, tmpfs, trust sintético. Antes de migrar se verificaron ID completo, puerto real, versión 17.12, usuario f8synthetic, base mise_test y cero tablas en public. Se exigió igualdad literal de DATABASE_URL, DIRECT_URL y TEST_DATABASE_URL con postgresql://f8synthetic@127.0.0.1:PUERTO/mise_test y se revalidó destino antes de las tandas.

| Puerto solo loopback | ID de contenedor | Uso |
|---|---|---|
|55721|e5793b74b360793755f885e27b6616aff3a54ec0ddecd3794ba021eab4ea7261|Vacío y regresiones|
|55722|3cbd1434b59a43298ae241ad28d1687fba4f3e00987f2fa87b046eb024d9801f|Poblado, transporte y estadísticas|
|55723|8dcd100674c7ed63fe4227984273d427699b6e2b2762652138a07495a251b9d7|Repetición poblada, carreras y contratos|

## 4. Delta auditado

D/L · Las nueve rutas rastreadas suman 107 inserciones y ocho eliminaciones. La exportación separada de validation/sharing no añade dependencias. Sin cambio en lockfile, apps/web, gateway, Dexie ni motor sync. Siguen protocolo 3, operación 1, huella histórica OWNER y separación MEMBER por alta. P · F81-03 y actualización desde 2 ejercitan recibos, visibilidad y recuperación. No aparece otro selector de cocina.

L · server.ts 38–132 adelanta la asignación de IP antes del límite sync. Conserva origen POST, gateway, política de sesión, parser especial de planes de 1 MiB y general de 64 KiB. El manejador nuevo también cubre errores de parser en rutas workspaces previas, incluido access. Reduce el diagnóstico a 400 o 413 antes del controlador. En otras rutas delega. workspaces.module.ts registra SharingController antes del GET genérico retirado. active.ts 19–85 incorpora la cocina relacionada al bloqueo ordenado y distingue un destino recién activo fuera del conjunto inicial. Mantiene comprobaciones de propietario, cardinalidad, sesión y cursor. El acceso normal no invoca charge.

## 5. Migración y conservación

D/T/P · En 55721, pnpm db:migrate aplicó las ocho desde vacío. En 55722 y 55723 se aplicaron siete desde bc636de, después node --test --test-concurrency=1 sobre auth, kitchen, kitchen-integrity y plans de apps/api/test, 36/36 cada vez. Los siete SQL coincidieron byte a byte y por SHA-256 con _prisma_migrations. Octava 20261222000000_workspace_invites, SHA-256 8e6c079666483f6b4482b4f38ac3cada2a22bb5cd393daf264788085f1700768. Cerrar la conexión después del DDL sin COMMIT dejó ausentes ambas tablas. BEGIN, lock_timeout de 5 s y COMMIT protegen la unidad del DDL. NV recuperación del historial Prisma ante caída del proceso.

P · bash apps/api/test/invite-migration.sh con cada nombre de contenedor poblado pasó. El primer comparador T consumió su entrada estándar con docker exec -i y mezcló triggers de otros esquemas. Se descartó su diferencia. Repetición desde cero en 55723 con entrada separada y catálogo limitado a public. Idénticos conteos y SHA-256 de concatenación ordenada de row_to_json por tabla, índices previos incluidos one_owner y one_external, funciones y triggers no internos. SHA-256 del manifiesto de 16 filas de control más catálogo ae6f59c0746eb20cd2ac421ca3bd3b8fa127f4780195e7ff427112c3bf01225f. Las identidades aleatorias cambian entre preparaciones.

| Grupo | Filas antes y después |
|---|---|
|User, Account, Session, Verification|19, 3, 3, 1|
|workspaces, workspace_members|19, 23|
|ingredients, recipes, recipe_ingredients, recipe_steps|19, 29, 26, 26|
|meal_plans, plan_snapshots, meal_plan_entries, shopping_items|6, 27, 147, 4|
|sync_events, sync_receipts|110, 172|

P/L · Preparación con recetas completas e incompletas y membresías externas. Prisma diff vacío en 55721 y 55722 antes de añadir estadísticas. Sin ALTER de tipos anteriores. SQL 1–30 añade UUID, digest único de 64 hexadecimales, timestamptz(3), tres FK restrictivas, índice por cocina/creación/id, clave de límite y caducidad indexada. Solo son opcionales revocación y terna de uso. El UUID aceptado es único sin FK a la membresía eliminable.

T · Doce escrituras inválidas rechazadas. Faltaba receptor, faltaba alta, receptor aislado, uso revocado, autoaceptación, digest repetido, alta repetida, uso posterior, uso anterior, plazo incorrecto, revocación anterior y receptor inexistente. Nueve P2039, dos P2002 y un P2003. Tras baja se conservó la evidencia. L · PostgreSQL impone coherencia temporal y unicidad. El servicio vincula al emisor activo, el código, el nombre confirmado y la identidad de alta y gestiona cuotas. La columna histórica por sí sola no certifica esa relación.

## 6. Seguridad de invitaciones

L/T · invite-code.ts 1–15 y validation/src/sharing.ts 1–9. randomBytes(16), entero desplazado dos bits y 26 grupos fijos de cinco bits. Se conservan ceros y los 128 bits por correspondencia uno a uno, sin reducción modular. Último símbolo en AEIMQUY4. Once vectores de base64.b32encode sin relleno y hashlib.sha256 de ASCII contrastados con la salida compilada en proceso separado con bytes deterministas, incluidos cero, máximo, secuencia y las ocho terminaciones. Rechazo de caracteres fuera del alfabeto, Unicode, minúscula, espacio y relleno. I y O pertenecen al alfabeto elegido. P · 256 muestras, digest, 86 400 000 ms y uso único.

T · Se buscó el valor sintético completo emitido en las 18 tablas públicas de aplicación mediante row_to_json, en 12 resultados de operaciones posteriores y en stdout/stderr interceptados durante la sonda. Cero coincidencias. Incluye evento y recibo tras push. P · JSON roto con código real sintético devolvió 400 sin el prefijo. T · marcador identificable sin reflejo. NV todas las trazas posibles, volcados, registros de proxy, APM, Render, Vercel o canal usado para compartir.

## 7. Autorización y contrato HTTP

T · Nest compilado y PostgreSQL. Las diez rutas dieron 401 sin sesión, con sesión caducada y tras eliminarla. Con sesión válida y protocolo ausente, 2 o 4 dieron 426. Las nueve administrativas dieron 401 sin contexto, con contexto inválido o de otra sesión, y 409 con el par de otra cocina. Los siete POST dieron 403 sin Origin o con origen incorrecto. no-store comprobado por el helper HTTP. Producción simulada con sesión Google admisible y gateway de prueba en copia temporal ampliada del escenario de producción. Access 200 y nueve rutas 404. No se habilitaron en producción.

| Ruta | OWNER elegible | OWNER con miembros | MEMBER vigente o reincorporado |
|---|---|---|---|
|GET access|Original|Original compartida|Destino|
|GET members|200|200|200|
|GET invites|200|200|403|
|POST invites|200|200|403|
|POST rename|200 o 409 por nombre|Permitido|403|
|POST invites/revoke|200 propio sin uso|Igual|403|
|POST invites/preview|200 válido|409 con destino válido|Sin permiso|
|POST invites/accept|200 válido|409 con destino válido|Solo reconciliación exacta|
|POST leave|403|403|200|
|POST remove|404 sin objetivo|200 sobre alta vigente|403|

Matriz de semántica combinada L/P/T, sin afirmar ejecución cartesiana de cada celda. Un expulsado redescubre OWNER. La original suspendida conserva sus filas y el par anterior queda obsoleto. El ajeno solo opera en su alcance. P/T · rol, actor, campos extra, query en POST y limit duplicado rechazados. GET rename 404. JSON malformado 400, text/plain 400 y exceso 413. Los errores de parser no prueban autenticación porque preceden al guard.

## 8. Privacidad

T/P/L · Members proyecta name, role, membershipId e isSelf. Sin correo, ID global ni identidad OAuth en el contrato. Invites proyecta id, state y cuatro fechas. Preview solo entrega inviteId, name, expiresAt y revokesPending. Cursores ajenos e inexistentes dieron igual estado y cuerpo 410 en ambas listas. Remove y revoke ajenos e inexistentes dieron igual 404. Reutilizar UUID ajeno de emisión dio 409 sin datos ni control. Es una señal de ocupación de un UUID conocido. P · desconocido, revocado y vencido tuvieron el mismo 404 invalid-invite. L · los errores de elegibilidad pueden distinguirse de un código inválido, bajo cuota. NV equivalencia temporal. El nombre visible es texto aportado por el usuario.

## 9. Escenario integral independiente

T · Tres registros HTTP nuevos, con helper de transporte y constructores del fixture y secuencia propia. A creó Avena, receta, plan con snapshot y producto manual parcialmente comprado. B creó Habas y receta con recibos y emitió su invitación. Preview dejó usedAt nulo. A renombró a Norte. Accept con nombre anterior exigió name-changed. Nueva preview y aceptación. Se revocó la emisión de B, A mantuvo alta, B recibió otra con minCursor 4 y bootstrap igual al compartido. La original suspendida y el intento de C con el par de A dieron 409.

B creó, cambió y eliminó un ingrediente. Pull de A mostró versiones 1, 2 y 3. Tras remove, push antiguo 409. Volvió el bootstrap personal íntegro. Se esperó la caducidad efectiva de cuotas antes de la segunda alta. Nuevo UUID, minCursor 7, remove histórico 404, push anterior 409 y UUID de operación reutilizado con el alta nueva id-reused. Tras leave se conservó el bootstrap personal y la aceptación histórica. Las tres cuentas acabaron en sus originales.

| Cuenta | Cursor, eventos y recibos cada uno | Snapshots | Productos |
|---|---:|---:|---:|
|A|7|1|1|
|B|2|0|0|
|C|0|0|0|

P · adicionalmente CRUD de los cuatro agregados, rotación de OWNER y compra editada. No se observó copia, fusión ni pérdida en los casos ensayados.

## 10. Concurrencia

T · Conexión Prisma independiente, FOR UPDATE en cocina común o invitación, una solicitud por vez hasta verla en la cadena recursiva de pg_blocking_pids, pg_stat_clear_snapshot entre lecturas y liberación al observar la cola. Se verificaron estados HTTP, altas externas y usos persistidos. Cada celda muestra respuestas en orden de encolado y número final de MEMBER. La cola observada y los efectos respaldan el orden lógico, sin traza WAL del instante de commit.

| Primera acción frente a segunda | Orden indicado | Inverso |
|---|---|---|
|Aceptar / renombrar|200, 200 · 1|200, 409 · 0|
|Aceptar / revocar|200, 404 · 1|200, 404 · 0|
|Aceptar / emitir en original|200, 409 · 1|200, 200 · 1, propia revocada|
|Dos consumidores|200, 404 · 1|200, 404 · 1|
|Dos destinos|200, 409 · 1|200, 409 · 1|
|Cruce mutuo|200, 404 · 1|200, 404 · 1|
|Entrada / alta en original|200, 404 · 1|200, 409 · 1|
|Leave / remove|200, 404 · 0|200, 409 · 0|
|Reingreso / remove antiguo|200, 404 · 1|404, 200 · 1|

T · Ciclo de tres en paralelo sin barrera, 200/409/404 y una arista. Dos códigos para la misma persona y destino, 200/409 y un consumo. Emisión con UUID repetido en paralelo, 200/409 y una fila.

| Push del usuario afectado | Join | Leave | Remove | Efecto del push |
|---|---|---|---|---|
|Push primero en cola|200|200|200|1 ingrediente, evento, recibo y cursor 1|
|Administración primero con push ya esperando|409|409|409|Cero de los cuatro|
|Tras confirmar administración|409|409|409|Cero de los cuatro|
|Tras rollback administrativo|200|200|200|Uno de cada uno|

T · Los seis 409 exigieron stale-membership. Tras join quedó MEMBER y tras bajas OWNER, invertidos en rollback. Se forzó revocación antes del consumo para join y excepción de trigger temporal antes de DELETE para las bajas, con 404/500/500. Se retiró el trigger. La espera muestra que el SELECT de bloqueo ya comenzó. L/I · active.ts 62–76 cubre el destino fuera de la fotografía inicial sin conceder acceso. Siguen los 403 de grafo y rol. NV cobertura de rama instrumentada. No se relajó ninguna aserción permanente.

D/P · Deadlocks acumulados 2/1/1 en orden de puertos, compatibles con dos arranques generales y dos preparaciones que ejecutaron F81-04, kitchen-integrity.test.mjs 290–350. En 55723 el único ocurrió a las 23:26:51 UTC durante preparación, antes de las sondas y se mantuvo en uno. F81-04 exige intentos [1,2] y un aborto. L · máximo dos reintentos para abortos reconocidos, lock_timeout 4 s. NV atribución individual de los demás deadlocks y carga sostenida.

## 11. Rollback y expiración

T · Se fijaron ambas fechas antes del HTTP con 1,5 s restantes y 24 h de vigencia. Se bloqueó la invitación, se observó la espera y se confirmó que aún era válida. La barrera se liberó cuando clock_timestamp() alcanzó expiresAt, sin editar fechas durante el consumo. Resultado 404, mismo OWNER, sin alta externa activa, uso ni revocación propia y cursores, eventos y recibos a cero. L · el UPDATE usa una muestra materializada de clock_timestamp() a milisegundos después del FOR UPDATE. NOW y CURRENT_TIMESTAMP se fijarían al inicio de la transacción y statement_timestamp al inicio de la sentencia. P · eliminar la sesión mientras esperaba por la original produjo 401 sin arista ni consumo. NV sustitución completa de sesión durante una espera posterior al bloqueo compartido de Session.

## 12. Respuestas perdidas

T · Proxy HTTP efímero en 127.0.0.1. Retuvo cada respuesta 200 completa, leyó por otra conexión la fila persistida y destruyó el socket antes de enviar cabeceras al cliente. Se exigió el error de transporte y confirmación SQL en los seis casos.

- Emisión, UUID repetido 409, identificable en listado sin código. Revocación persistida, segunda revocación 200.
- Rename persistido y repetido con éxito. No hay garantía tras ida y vuelta del nombre.
- Aceptación confirmada por receptor y alta. Par anterior 409, access descubrió resultado. En la segunda alta se reconoció el consumo exacto y después de salir se rechazó con 404.
- Remove y leave con alta ya ausente. Repetición de remove tras reingreso 404 y leave repetido 409. Idempotencia de efectos sin igualdad obligatoria de respuestas.

## 13. Cuotas y reinicio de procesos

T · Dos procesos Node hijos independientes, misma base y secreto sintético, ocho usuarios y un socket de origen por conexión local. Se cerró el servidor de preparación. Alternando procesos, 60 listados por cuenta y 180 por IP. El 61 de la primera cuenta y el 181 desde otra dieron 429. Preview y accept alternos con códigos no canónicos llegaron a 400 cinco veces por cuenta y treinta por IP. Sexto y siguiente cuenta fuera de cuota dieron 429. Tras cerrar ambos procesos y crear otro persistieron los topes por IP y las diez emisiones, incluida una revocada. Al rotar secreto y registrar otra cuenta se admitieron lista y validación desde la misma IP. NV continuidad de sesión tras rotación.

T · Una emisión consumida y nueve adicionales agotaron el límite. Un sexto intento rechazado dejó idéntica la fila de cuenta, incluidos attempts y expiresAt. P · diez de catorce emisiones simultáneas y cinco de ocho intentos, sin ampliación por cambiar x-forwarded-for y x-mise-ip. Gateway simulado filtra cabeceras. L · sesión, protocolo y contexto preceden a la cuota y no ejecutan búsqueda de código si fallan. La cuota se confirma aparte antes de validar cuerpo y alcance. Ventanas de 60 s y 1 h por reloj, sin esperar una hora en el ensayo.

L/T · limits.ts 24–41 elimina hasta 32 claves vencidas ordenadas con SKIP LOCKED y luego toma cuenta e IP en orden fijo. Se sembraron 40 caducadas y quedaron 8 y 0 tras dos consultas. El historial por clave está acotado por admisiones recientes. No hay limpieza sin tráfico ni límite global de cuentas. Las invitaciones históricas se acumulan. I · la ordenación reduce contención, sin demostrar ausencia de ciclos al competir limpieza e inserción. NV intercalado determinista de limpieza y renovación de la misma clave.

## 14. Rendimiento y consumo

T · pg_stat_statements en 55722 sin otra suite concurrente. Reinicio de estadísticas antes de cada petición, suma de calls y rows de sentencias superiores excluyendo instrumentación. Control incluye BEGIN, COMMIT, ROLLBACK y SET. DML cuenta INSERT, UPDATE, DELETE y WITH de escritura aunque afecten cero filas. Filas excluyen efectos internos de triggers. Bytes de JSON.stringify en UTF-8, sin cabeceras ni compresión. Una muestra por caso, nombres Eva y cocina por defecto. Acceso y sincronización sobre cocina vacía, push de un ingrediente. Preview y accept consecutivos sin pendientes propios.

| Operación | SQL total | Control | DML | Filas afectadas | Bytes |
|---|---:|---:|---:|---:|---:|
|access|11|3|0|0|469|
|bootstrap|13|4|0|0|97|
|pull válido|13|4|0|0|97|
|push|18|3|4|4|279|
|members 1 inicial|23|6|5|6|127|
|members 1 repetido|23|6|5|2|127|
|members 2|23|6|5|2|227|
|members 25|23|6|5|2|2527|
|invites con una fila|23|6|5|2|202|
|emisión|14|3|1|1|120|
|preview|27|6|5|4|132|
|accept|30|6|8|4|11|

La primera lista incluyó limpieza. Con 40 claves sembradas las dos listas afectaron 34 y 10 filas. Siete sentencias sobre workspace_limits en cada lista, preview y accept. Ninguna en access, bootstrap, pull o push. No se vio N+1 entre 1 y 25 personas. Para 25 se añadieron 23 altas por Prisma. L · access conserva su flujo y añade un predicado al SELECT de bloqueos. NV comparación cronometrada SQL con la base histórica.

D/T · Tras la tanda, 51 invitaciones con media de pg_column_size de 185 B, pg_table_size 49 152 B e índices 65 536 B. Cuatro límites con media de 156 B, tabla 57 344 B e índices 32 768 B. Cuatro y dos índices de 16 384 B respectivamente. Incluyen efectos de asignación y uso previo. EXPLAIN de igualdad por digest eligió Seq Scan con 50 filas, también sin indexscan ni bitmapscan. Con 51 y enable_seqscan desactivado en transacción de diagnóstico apareció workspace_invites_digest_key. La limpieza usó la PK con filtro temporal en el plan forzado. Esto demuestra disponibilidad, sin inferir una mejora de latencia. No se proyecta coste a Neon.

D · diff -qr de ambos dist web F8.1 y F8.2A vacío. Variación cero. 17 entradas, 707,15 KiB y sw.js SHA-256 87b48d2008fd7e351a411701e7b0c0f0833892913825f9a87a51156ea5612edf. El histórico de protocolo 2 tiene 18 entradas y 698,21 KiB.

## 15. Regresiones de F8.1

P · Pruebas generales de identidad, permisos, recibos previos, reingreso, sincronización, recuperación y revisión local. Suite dirigida de diálogos, privacidad y actualización desde API y cliente de protocolo 2 reales, incluida respuesta perdida tras commit. Se mantuvieron las aserciones y tiempos originales. Sin regresión demostrada en esos escenarios. Los resultados dirigidos se solapan con la suite general.

## 16. Investigación de Chrome

P · Tres procesos completos de kitchen-install.mjs con perfiles temporales nuevos. 7/7 en 32,672 s, 31,473 s y 34,150 s. Editor en 5,062 s, 5,035 s y 5,317 s. Sin repetición del bloqueo comunicado. No se activó la condición de repeticiones dirigidas.

L · kitchen-install.mjs 112–144 y recipe-fixture.mjs 34–43. Tras cerrar y sustituir API, la evaluación de la línea 126 crea una lista, instala listeners controllerchange, storage y message y lee localStorage de forma síncrona. No espera promesa de aplicación, petición, controlador ni diálogo dentro de la función. publish, oferta y espera de refused vienen después. La promesa externa de Playwright sí necesita respuesta de la página. NV estado histórico de navegación, diálogos, peticiones, hilo del renderer y canal Playwright en el instante del bloqueo. Causa indeterminada. Si reaparece, registrar con marcas temporales eventos de página, diálogo, navegación, red, cierre, controlador y publicación. Las tres pasadas no excluyen intermitencia.

## 17. Resultados de controles

| Comando o control | Resultado propio |
|---|---|
|pnpm install --offline --frozen-lockfile --ignore-scripts|Tres copias, 672 reutilizados y añadidos por copia, cero descargas|
|pnpm build|Tres correctos, avisos de chunk grande e inlineDynamicImports|
|pnpm --filter @mise/api exec prisma validate|Válido|
|pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script|Vacío en ambas rutas|
|pnpm format:check, pnpm lint, pnpm typecheck|Los tres pasaron en la copia inicial|
|bash apps/api/test/kitchen-migration.sh y bash apps/api/test/invite-migration.sh con contenedor propio|10/10 anterior y dos pasadas de la nueva|
|node --test --test-concurrency=1 apps/api/test/sharing*.test.mjs apps/api/test/production.test.mjs|23/23 en 8,707 s, 19 sharing y cuatro de producción simulada|
|pnpm test|Primer intento interrumpido. Repetición 152/152 en 223,620 s sin omisiones|
|pnpm test:offline|2/2 en 21,333 s|
|node --test --test-concurrency=1 apps/web/test/kitchen-{dialog,upgrade,update-edit,privacy}.mjs|9/9 en 35,509 s|
|node --test apps/web/test/kitchen-install.mjs|21/21 en tres ejecuciones|
|git diff --check y git diff --cached --check|Sin incidencias|

D · Incidencias adicionales. El primer inventario auxiliar carecía de D exportada y falló antes de copiar. Se repitió correctamente. La primera suite general marcó dos fallos en drafts.test.mjs y quedó viva. Una reproducción mínima mostró bind denegado en SingletonSocket de Chrome y salida 21. ps fue denegado dentro de Seatbelt. Se identificó por directorio, comando y grupo el proceso temporal y se terminó solo su grupo. Se permitió el socket Unix del directorio temporal de macOS, se confirmó arranque de Chrome y se repitió la suite completa. I · compatible con fallo de infraestructura en arranque, distinto punto de la espera histórica. T · el primer pull de medición con cursor literal 0 obtuvo 410. Se repitió con nextCursor de bootstrap y dio 200. La repetición del comparador SQL se detalla en §5.

## 18. Hallazgos clasificados

**V82A-01 · P3 · Observación abierta de rendimiento.** L/T · apps/api/src/workspaces/limits.ts 24–41 y sharing.controller.ts 84–99. Con sesión y cuota vigentes, consultar dos veces members de la misma cocina sin cambios y medir la segunda operación como en §14. Se espera contabilizar la admisión en ambas dimensiones. Se observaron 23 sentencias y dos filas actualizadas incluso sin cambios de contenido. Es el coste del diseño persistente, sin incumplimiento funcional. Un sondeo periódico multiplicaría escrituras y consumiría el presupuesto familiar. Recomendación mínima para la interfaz, consultar al abrir el panel y refrescar tras cambios relevantes. Regresión propuesta, contar peticiones al iniciar, editar y abrir el panel y exigir cero listados en las dos primeras acciones y uno al abrir. No bloquea F8.2B, cierre de F8.2A ni producción por sí mismo.

Sin defectos P0, P1 o P2 confirmados en el alcance ensayado.

## 19. Riesgos residuales

I · NAT compartida, pérdida irrecuperable del secreto de emisión, cambios entre páginas, renombrado de ida y vuelta y datos ya descargados sin conexión. Ningún servidor puede determinar si quedan borradores en otro dispositivo. La revocación offline depende de revalidación y vigencia.

Heredados de F8.4, separados de V82A-01. VE-01 exige resolver o validar el rechazo de inventario IndexedDB en perfil migrado antes de producción. VE-02 mantiene la oferta histórica repetida y cierre sin candidato. Siguen pendientes dispositivos físicos, Android e iOS, navegadores objetivo, bfcache real, suspensión prolongada, escala, cachés de proveedor, auditoría externa de dependencias y ensayo autorizado de transición y reversión.

## 20. Recomendaciones para F8.2B

- Reutilizar de access nombre, rol, membershipId, hasOtherMembers, contexto y vigencia. No pedir listas al iniciar, navegar, escribir, guardar, hacer pull o push.
- Consultar members al abrir personas y invites solo al abrir invitaciones como OWNER. Paginar bajo demanda, invalidar al cambiar de alta y reiniciar ante 410. Respetar 429.
- Conservar el código solo en memoria y el UUID de emisión hasta reconciliar. Ante pérdida, localizar, revocar y emitir otro. Volver a confirmar si cambia el nombre.
- Antes de entrar o salir, coordinar pestañas, formularios, outbox y conflictos. Persistir la marca de transición y mostrar vista neutra. No mantener IndexedDB abierto en transacción durante la red. Redescubrir acceso tras respuesta incierta o 409 de alta. No sustituir el UUID de un remove histórico.

## 21. Límites de verificación

La revisión cubre contratos funcionales y controles defensivos locales. No incluye pruebas ofensivas, proveedores reales ni garantía general de ausencia de filtraciones. No se ejecutaron todas las combinaciones de identidad, método y cuerpo. Ciclo triple y duplicados paralelos sin imponer todas las permutaciones. NV trazado exhaustivo de locks, carreras de limpieza bajo alta cardinalidad, fronteras exactas de todas las ventanas, caída física del daemon y telemetría de terceros. La lectura de antecedentes se centró en las secciones aplicables. Las sondas compartieron helpers de preparación y transporte, con secuencias y aserciones propias. No se conservaron sus fuentes por restricción del encargo.

## 22. Comparación final de huellas

D · Las 199 rutas originales y el índice coinciden byte a byte. Tras una primera comparación limpia y al verificar de nuevo con el informe escrito, apareció .codex/config.toml sin seguimiento. Esta ruta inesperada no estaba en la copia auditada. Origen NV. Se dejó intacta. El estado global difiere del inicial. Excluyendo solo el informe, los SHA-256 finales de lista, manifiesto y estado son 157d0b4ebf067b750f4f4c1fccf9b157c76663796a7b9753ed2799825abf98b3, 4b2d8382d27e9453065ad384a4447ffd8930647ec6eaf0eaa5db1b26ce46eb04 y 86e2a11c640454ddd828ce30363512eff0bd46dbc7ba03160773bbce714e2b86. La tabla compara el conjunto original separando ambos archivos nuevos. Desde la raíz, LC_ALL=C y GIT_OPTIONAL_LOCKS=0. Lista de git ls-files -co --exclude-standard ordenada con sort, una ruta por línea. Manifiesto generado con xargs shasum -a256 sobre esa lista. Estado porcelain sin cabecera y con todos los nuevos.

| Entrada | SHA-256 común |
|---|---|
|199 rutas|b6659a88c0b9ec80b0c1da01c4b39971ef6936429896f3346058227b554eec88|
|Manifiesto de contenidos|4a00159086107c98caaed765b9169b55b2b83bf2796c94340a4e9110fb7b4821|
|git ls-files -s|c10e29d7d5585915a9478e1ff48b8636ad650e92cf750850106ecdf4afd680af|
|.git/index|dfd31ccafa716435be0d10bfefb5c8555d5edcc7023450ac45e6faacf42f075a|
|git status --porcelain -uall|ae8f26fc957a57884f46a435658d8ecd805eb8d3388c61043de62ab77b9fb802|

## 23. Limpieza de recursos

D · Se detuvieron por ID los tres contenedores propios con --rm y se comprobó su ausencia con docker ps -aq --no-trunc filtrado por ID. Se retiraron las copias, perfiles, registros y sondas temporales. Sin staging, commits, cambios de ROADMAP, publicación, despliegue ni inicio de F8.2B.
