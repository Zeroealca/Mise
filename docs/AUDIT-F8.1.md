# AUDIT-F8.1 — Revisión independiente conjunta de F8.1A y F8.1B

## Dictamen

**NO APROBADO.** Una confirmación antigua puede liberar una cola que cambió en otra pestaña. Se reprodujo con dos recetas persistidas en PostgreSQL. Además, un conflicto devuelve metadatos de una baja previa al alta y el reintento de interbloqueos falla con el adaptador instalado. Hay pérdida de campos en la simulación de restauración de pestaña. Las 113 regresiones generales pasaron aun con estos resultados.

Recomiendo limitar el siguiente trabajo local a corregir y volver a verificar F8.1, previa autorización. **Aplazar F8.2A.** No habilitar invitaciones ni desplegar. La compatibilidad 2 añade un riesgo independiente que se materializa si se permiten altas y retornos. No encontré una escritura en otra cocina ni contenido culinario de otra cuenta en los casos ejecutados. La cobertura parcial impide certificar su ausencia general.

## Corte, método y aislamiento

Rama local feature/f8-shared-kitchen, HEAD 4fde38e2855bc1014acf24ff44650ae7f7755342. Índice vacío de cambios. Estado previo de 35 archivos modificados (+921/−246) y 11 nuevos. Se contrastaron status, diff de trabajo e índice, historial, archivos nuevos y base archivada. Los cambios abarcan esquema Prisma, autenticación, importador, workspaces, sync, acceso y vistas web, contratos y persistencia compartidos, pruebas, arquitectura y roadmap. Los nuevos son el SQL active_kitchen, active.ts, kitchen-migration.sh, kitchen.mjs y kitchen.test.mjs de API, kitchen-continuity.test.mjs, kitchen-privacy.mjs, kitchen-upgrade.mjs y kitchen.test.mjs de web y ambos informes F8.1. Sin modificación de las seis migraciones anteriores.

Contexto revisado por temas en AGENTS raíz/API/web, seis skills locales, PRODUCT, ARCHITECTURE, ROADMAP, F8.0.1, F8.1A/B, F7.0/7.1/7.1.2, DEPLOYMENT-PLAN, AUDIT F2–F5, REAUDIT F2, VERIFY F2.2/3.1/4.1/5.1/5.2, F4.2 y notas F5. Las afirmaciones previas sirven para definir pruebas. En lo que sigue **R** indica reproducción nueva, **S** una suite existente repetida, **I** inspección estática, **H** inferencia y **NV** falta de comprobación. Las sondas de observación registran resultados, incluso si el ejecutor termina en verde ante un defecto.

- Copias privadas en /private/tmp. Inventario con git ls-files -co --exclude-standard sin .env*, .git, dependencias, volcados, datos de importación ni builds previos. 167 archivos cotejados mediante SHA-256 antes y después. SHA-256 del manifiesto de shasum -a 256 en orden de inventario, bf064fb5d8e06b3b8883c44c63af81e06bc122c4ebd3720c3db20d66fcfd3a84. Cliente 2 real reconstruido con git archive de HEAD. Es la base anterior local, sin atribuirle identidad binaria con el dist intermedio F8.1A.
- Ejecución con env -i, HOME temporal, Node 24.14.0 de nvm, pnpm 11.21.0 local, Prisma 7.10.1, Chrome 159.0.8154.110, Playwright, IndexedDB y Service Worker reales. Docker por socket Unix, postgres:17-alpine local 17.12, --pull=never, --rm, tmpfs, mise_test y f8synthetic. Las tres URL de BD coincidieron por proceso en 127.0.0.1, puertos 55489 y 55491. Segundo contenedor para OAuth simulado. Secretos efímeros.
- Incidencia de aislamiento inicial. El shim Corepack intentó resolver registry.npmjs.org y falló en DNS, sin descargar. Se desactivó su red y se seleccionó el ejecutable instalado. La primera instalación offline con HOME vacío carecía de metadatos. Se reutilizaron caché y store locales con modo offline, 672 reutilizados, 0 descargados. Sin consultas a Neon, Google, Render ni Vercel. Los proveedores y el salto de producción de las pruebas son dobles locales. Sin auditoría externa de tráfico de fondo del navegador.
- Pruebas adicionales solo en la copia temporal. Sin editar suites originales. Puertos propios 51801–51803, 51806, 51811–51812 y 51816, sin solapar suites con puertos fijos compartidos. Los experimentos usan fixture de recipe-fixture.mjs, acciones de shopping-fixture.mjs, PrismaService y SyncService reales. Se inspeccionaron estados intermedios y respuestas, además del estado final.

## Hallazgos confirmados

### F81-01 · P1 · Revisión obsoleta libera operaciones adicionales (R)

**Ubicación y causa.** packages/sync/src/store.ts:343–383, apps/web/src/sync-panel.tsx:448–469 y packages/sync/src/index.ts:117–134. review devuelve dos recuentos de cabezas pendientes. resume solo abre meta y compara rol, owner y review con el UUID actual. La decisión carece de identidad de cola o revisión remota. La confirmación puede quedar abierta mientras cambia IndexedDB.

**Reproducción.** Con sesión real abrir la original, desconectar, guardar «Uno». Insertar y borrar la relación MEMBER desde otra conexión mientras el cliente está offline. Reconectar y esperar «Recupera los cambios de tu cocina». Abrir otra pestaña del mismo perfil y esperar el mismo aviso. En la primera iniciar Reanudar y retener el evento dialog de Playwright. En la segunda guardar «Dos», esperar Pendientes: 2 y consultar los POST. Aceptar el primer diálogo y contar recetas por workspaceId.

**Esperado.** Invalidar la decisión al cambiar la cola y volver a mostrar el alcance. **Observado.** Cero envíos antes de aceptar. Un push con [Uno, Dos] y dos recetas en servidor después. El primer intento de la sonda esperaba equivocadamente Sincronizado en una cola suspendida. Se corrigió la espera de la sonda a la pantalla de revisión. La aplicación mantuvo el mismo usuario y autorización.

**Impacto y salida.** Recuperación incorrecta de pendientes. El usuario ve cantidades y una advertencia de conflicto, sin identificar operaciones, dependencias o posibles acuses perdidos. Vincular la decisión a una revisión de cola y versiones observadas, comprobarla y retirar review en la misma transacción. Explicar si se reanuda la cola completa. Regresión con el diálogo retenido, cambios de otra pestaña en el mismo y distinto agregado, cambios remotos y doble confirmación. Exigir cero envíos hasta una decisión vigente.

### F81-02 · P1 · Pérdida de edición al simular restauración (R acotada)

**Ubicación y causa.** apps/web/src/main.tsx:101–117,236–247. pagehide desmonta la vista privada y pageshow persistido vuelve a ejecutar refresh incondicionalmente. Los campos en memoria desaparecen incluso con concesión vigente.

**Reproducción.** En Chrome abrir Nueva receta, escribir «Sin guardar», comprobar el valor después de revalidar y desconectar. Ejecutar en la página el mismo estímulo de reanudación usado en las pruebas de continuidad.

```js
dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))
```

**Esperado.** Conservar la edición si siguen vigentes cuenta, sesión, cocina y alta. **Observado.** El campo existía offline inmediatamente antes. A los 500 ms había cero campos de nombre y se mostraba Hoy, misma cuenta, sin aviso. Pérdida silenciosa de texto en memoria en esta simulación. No hubo pérdida de una operación guardada. El evento se inyectó sin navegación física ni pagehide previo. **NV** frecuencia o reproducción natural en bfcache, incluida la interacción con beforeunload.

**Salida.** Separar la retirada del DOM privado de la conservación temporal del estado del editor dentro de la misma autorización, descartándolo ante cualquier invalidación. Cubrir evento aislado y navegación real atrás/adelante con autorización igual, vencida y sustituida. Verificar DOM intermedio y campos al regresar.

### F81-03 · P2 · El conflicto revela una baja omitida por bootstrap (R)

**Ubicación y causa.** apps/api/src/sync/sync.service.ts:60–75,143–161,181–196,231–234. El filtro de minCursor del bootstrap no se aplica al construir el registro de conflicto del push. El resultado se guarda como recibo.

**Reproducción.** OWNER crea un ingrediente, lo actualiza y elimina. Incorporar MEMBER después de la baja. Con el UUID conocido, por ejemplo de una incorporación anterior, enviar create válido con baseVersion 0, otro nombre y operationId nuevo en la autorización actual. Comparar cuerpos completos. **Esperado.** Una negativa sin transmitir la revisión histórica oculta. **Observado.** Bootstrap vacío, push HTTP 200 con conflict, entity ingredient, aggregateId, version 3, updatedAt y deletedAt iguales y payload null. Se repitió en dos bases lógicas de prueba.

**Impacto y salida.** Confirma existencia, tipo, versión y momento de la baja. No se obtuvo el nombre anterior, contenido, otra cuenta ni una escritura aplicada. Requiere conocer el UUID. La restricción documentada se formula para bootstrap y pull. La discrepancia afecta la privacidad técnica solicitada. Definir explícitamente qué puede restaurar el nuevo miembro y aplicar una respuesta opaca coherente antes de materializar conflicto o recibo. Probar UUID conocido tras reingreso, otra entidad, repetición del recibo y baja posterior legítimamente visible.

### F81-04 · P2 · El adaptador no activa el reintento por interbloqueo (R)

**Ubicación y causa.** apps/api/src/workspaces/active.ts:102–127. El código busca P2010 con meta.code. PrismaPg instalado entrega el SQLSTATE en meta.driverAdapterError.cause.originalCode.

**Reproducción.** Dos PrismaService, dos cocinas sintéticas. Ejecutar retryTransaction en ambas conexiones. Dentro de cada callback incrementar un contador, tomar SELECT id … FOR UPDATE sobre una cocina diferente, esperar una barrera de dos participantes y solicitar la otra fila en orden inverso. Liberar la barrera también en reintentos. Registrar Promise.allSettled y campos de error, sin datos de sesión.

**Esperado.** Una víctima revertida vuelve a intentar la transacción completa. **Observado.** Tres ejecuciones con contadores [1,1], una fulfilled y otra rejected P2010. En dos se registró además 40P01, TransactionWriteConflict y deadlock detected. No se provocó mediante dos rutas normales que respeten el orden global. No implica corrupción ni prueba de que el tráfico ordinario cause ciclos.

**Salida.** Reconocer de forma tipada el error de rollback del adaptador real, conservando límites y exclusión de confirmaciones ambiguas. Repetir la barrera, verificar un único efecto por operación y cubrir por separado 40001, timeout y denegaciones.

## Compatibilidad transitoria y corte

**F81-T1 · P1 condicionado a altas y retorno, reproducido.** apps/api/src/sync/sync.module.ts:67–84, workspaces/active.ts:90–99 y sync/sync.service.ts:143–161. En 2 se comprueban contexto, identidad y OWNER activo, sin UUID de alta. La huella OWNER conserva compatibilidad para recuperar acuses. El servidor no puede saber cuándo se creó una operación inédita. Es una limitación deliberada de transición, bloqueante antes de altas externas. No existe interfaz de altas en este corte.

| Cliente y estado | Resultado y evidencia |
| --- | --- |
| 2, original activa individual | R acceso, bootstrap, pull y edición en cliente real. S push y replay OWNER. |
| 2, OWNER con invitados | I conserva lista, personal, detalle propio, access, lectura y escritura. hasOtherMembers no es condición de rechazo. NV matriz completa en PWA 2 compartida. |
| 2, titular con original suspendida | R bootstrap de ambas cocinas 404. S access, lista, personal y detalle 404. I mismo requireScope para pull/push. |
| 2, retorno a original rotada | R operación antigua inédita aplicada sin revisión. Sigue siendo el titular activo. |
| 3 | R mismo contexto con UUID ajeno o anterior 409, ámbito actual aceptado. S contexto ajeno 401 y CLI de original suspendida 404 en ambos modos. |
| Sin versión, híbrido o degradado | R access sin cabecera devuelve 2 para OWNER. Sync sin versión 426. Parámetro role extra, workspaceId duplicado o membershipId en 2 dan 400. S 3 sin UUID 400. Elegir 2 expresamente conserva sus facultades para OWNER. |
| Dos pestañas antiguas y actualización | R activación normal recargó también la segunda. En convivencia forzada quedó una pestaña 2 capaz de enviar. |

**Reproducción obligatoria en dos variantes.** Servir dist de HEAD a dos pestañas del mismo origen con worker listo. Desconectar y guardar «Anterior» en la segunda. Retener la API con 503 al reconectar, pasar el servidor de recursos al nuevo dist. En el ensayo normal solicitar update y SKIP_WAITING. Ambas mostraron el bloqueo de actualización, cero push y cero recetas remotas en la ventana observada. En otra ejecución usar Network.setBypassServiceWorker solo en la primera pestaña para cargar la nueva compilación sin activar el worker para la segunda. Se observaron index-Csx7-4Rw.js y index-Dc26AMjV.js respectivamente. La nueva quedó sin validar. Simular el segundo dispositivo insertando MEMBER por Prisma, comprobar access 3 MEMBER, eliminar la relación y verificar UUID OWNER distinto. Retirar el 503 y disparar focus en la antigua. Hubo un push con versión 2, una receta en PostgreSQL y Pendientes: 0. Se esperaba exigir revisión ante la rotación. Esta variante fuerza coexistencia de código real. No acredita dos workers controladores distintos ni una pestaña 3 plenamente validada simultánea.

**Corte recomendado.** Mantener cerradas las altas. Preparar una actualización que preserve outbox, muestre el bloqueo y requiera red para validar 3. Antes de la primera alta, exigir 3 en servidor para discovery y sync, rechazar 2 y ausencia de cabecera con 426 y retirar lista, personal y detalle heredados. Conservar la comprobación de recibos históricos OWNER detrás de la autorización 3. Probar el corte con cliente archivado, downgrade explícito, pestañas mixtas, reingreso y acuses perdidos. Exigir que eventos, recibos y cursor no cambien ante intentos antiguos. No depender de adopción estimada ni de que el worker recargue todas las pestañas. No se efectuó el corte.

## Migración y persistencia

**I/S.** Esquema y SQL de 20261220000000_active_kitchen. FK y PK compuesta conservadas, personalOwnerId único pero nullable. Trigger user_workspace para nuevos usuarios. Índices one_owner por cocina y one_external por usuario imponen máximos. UUID único de membresía, frontera BIGINT no negativa. bind_membership fija cero para OWNER, bloquea original y destino por UUID, toma el contador, rota la original y genera UUID externo. Impide editar pareja, rol, frontera o UUID MEMBER. No garantiza por sí solo la existencia perpetua del OWNER ante SQL administrativo. El resolvedor vuelve a verificar las relaciones. La diferencia vacía de Prisma no demuestra conservación de triggers, CHECK o índices manuales en futuros DDL.

**S.** Siete migraciones limpias. Diez escenarios clean, populated, missing, orphan, duplicate, wrong, absent, external, cycle y chain pasaron. Las anomalías esperadas detuvieron el alta de columnas. No se repararon datos. NV cursor negativo introducido expresamente, coste WAL y espera real bajo carga.

**R.** En esquema nuevo aplicar los seis SQL históricos. Usar snapshot repeatable read de fixtures sintéticos, desactivar solo el trigger de aprovisionamiento del esquema vacío durante copia y reactivarlo antes del commit. Convertir por jsonb_populate_record al tipo de destino en orden de FK, solo OWNER. Añadir sesiones ±2 horas, vínculo google ficticio y verificación vigente. Aplicar el séptimo SQL. Para cada tabla ordenar la representación textual JSONB excluyendo únicamente membershipId y minCursor, concatenar sin separador y calcular MD5. Comparar archivos de tabla, cantidad y huella antes y después. Diff vacío, ambos SHA-256 **81997731837dd79797a9d1858233c1d658ae05ab77af47f6e1babff2cb79557a**. Los UUID aleatorios hacen que la huella cambie al regenerar fixtures.

| Tablas en orden | Filas antes y después |
| --- | --- |
| User, Session, Account, Verification | 57, 42, 35, 2 |
| workspaces, workspace_members | 57, 57 |
| ingredients, recipes, recipe_ingredients, recipe_steps | 58, 117, 119, 49 |
| meal_plans, plan_snapshots, meal_plan_entries | 17, 39, 917 |
| shopping_items, sync_events, sync_receipts | 8, 316, 371 |

70 recetas sin pasos. 41 sesiones vigentes y una vencida. 57 UUID distintos y frontera máxima inicial cero. Cursor máximo 9007199254740994. Se verificó preservación de Verification, sin consumir un desafío pendiente.

**R adicional.** Segundo PostgreSQL con seis migraciones, política de producción local y proveedor simulado del fixture production.test.mjs. Emitir dos sesiones del mismo sujeto verificado, vencer la segunda, conservar cookies en memoria, aplicar el SQL 7 y repetir /api/me. Sesión válida 200 antes y después, vencida 401 después, nuevo callback 200 en me y una sola cuenta vinculada. Sin OAuth externo.

## Matriz de garantías del servidor

| Garantía | Implementación y evidencia |
| --- | --- |
| Identidad y rutas | I auth/auth.module.ts:190–210 deriva sesión, identidad y contexto. server.ts restringe rutas Better Auth, proxy e IP. api/gateway.js:24–53 filtra cabeceras y query. /health y providers sin datos culinarios, me autenticado. I/S WorkspacesController y SyncController usan guard y resolución. Sin endpoint independiente de recibos. |
| Cocina activa | I active.ts:15–87 comprueba original, titular, número de relaciones, destino, OWNER y frontera bajo bloqueo. S altas múltiples inválidas y ciclos, CLI import/run.ts:56–60,207, preview de solo lectura y aplicación. NV todas las corrupciones posibles después del DDL. |
| Adaptadores | I sync.service.ts valida actor, huella, contrato, canWrite y versión antes de persistir por workspace. S MEMBER real en ingredientes, recetas, planes y compras. Plan bloqueado compara snapshot completo y admite fuentes históricas. Un snapshot del plan vigente constituye contenido compartido. |
| Historia técnica | R ingrediente creado, revisado y eliminado antes del alta. Bootstrap vacío, sin nombre previo. F81-03 en conflicto. S planes, snapshots y compras por separado. NV secuencia histórica combinada de todos los agregados y bajas en ambas incorporaciones. |
| Idempotencia | R dos peticiones simultáneas del mismo actor y operación dieron applied dos veces con un efecto. Payload diferente con el mismo ID dio id-reused. Otra alta del mismo usuario tampoco recuperó el recibo. S actor distinto sin registro ajeno. |
| Concurrencia | R dos actualizaciones del mismo ingrediente desde v1 dieron applied y conflict. Una v2. S barreras de retirada, repetición, sesión y denegación del UUID anterior. F81-04 para orden inverso artificial. |

**R cursores y barrera HTTP.** Fijar syncCursor de una cocina vacía a 9007199254740993 para ensayar precisión sin generar millones de eventos. Crear, actualizar y borrar el ingrediente. Alta en 9007199254740996. Codificar workspaceId, dos puntos y decimal en base64url. Cero, mínimo menos uno, futuro y sufijo no decimal dieron 410, mínimo exacto 200. Dos páginas limit=1 terminaron en 9007199254740997 y 9007199254740998, hasMore true y false, versiones 1 y 2. El cursor leído de meta en IndexedDB decodificó exactamente 9007199254740998.

Mantener DELETE de MEMBER sin confirmar. Lanzar lote nuevo de dos altas, repetición de recibo, bootstrap y pull por HTTP. La primera sonda no alcanzó la barrera al consultar pg_stat_activity y se descartó esa ejecución. En una cocina nueva contar cuatro PID distintos esperando en pg_locks con granted falso antes del commit. Después, cuatro 409. Las pruebas S verifican además pg_blocking_pids individualmente. Crear «entre» como OWNER y reingresar con frontera 9007199254740999. Cursor previo 410, recibo antiguo id-reused, bootstrap solo «entre» y «rojo». Totales de la cocina, seis eventos, ocho recibos, tres ingredientes contando la baja, contador 9007199254740999. Cuadran con tres revisiones previas, una creación, una actualización, otra creación y dos conflictos registrados. Sin efectos del lote revocado.

**R orden contrario.** Mantener escritura OWNER sin commit, lanzar alta y esperar bloqueo comprobando pg_blocking_pids. Alta capturó 1 después del commit. Ejecutar pushInTransaction MEMBER con dos operaciones y mantenerlo abierto mientras DELETE espera. Otra conexión vio solo un evento antes del commit y tres eventos y tres recibos después. La retirada posterior es legítima. NV interrupción a mitad de recepción del cuerpo HTTP, bootstrap simultáneo al instante de alta, dos dispositivos físicos y rotación directa por UPDATE durante una petición.

## Cliente, recuperación y privacidad

**I.** apps/web/src/access.ts y packages/sync/src/store.ts separan Grants v3, LocalStore v4 y marcador mise-access-v2. La cookie acredita continuidad local. El Web Lock de acceso protege la transición y el de base coordina preparación y motor. El registro antiguo no monta contenido 3. Durante checking se refrescan remote, cursor, referencias, review y owner en una transacción. Luego se escribe active y finalmente la generación. closing conserva el contexto para terminar el cierre. BroadcastChannel y storage notifican, sin atomicidad entre bases, cookie y marcador.

**R fallos de publicación y acuse perdido.** Interceptar push real con route.fetch, esperar commit y abortar solo la entrega. Comprobar un evento. Pasar a MEMBER y retirar la relación offline. En cada reapertura inyectar QuotaExceededError antes de una operación nativa específica mediante addInitScript. Para generación interceptar Storage.setItem cuando la clave sea mise-access-v2 y el valor tenga longitud 36. Leer ambas bases y marcador tras cada fallo.

| Punto alcanzado | Estado observado |
| --- | --- |
| clear de remote, put de cursor, review u owner, cuatro intentos | checking, generación sin correspondencia, owner y review distintos, aviso de espacio, sin otro push |
| put de active | owner y review ya coinciden, checking y generación sin publicar |
| publicación en localStorage | preparación conservada, checking y active sin generación concordante |
| recarga sin fallo | generación coincide, revisión visible, aún un solo intento de push acumulado |
| dos pestañas intentan aceptar | dos intentos de transporte en total contando el acuse perdido, misma operación JSON completa, un evento y un recibo |

No se instrumentó que ambos diálogos simultáneos llegasen a aceptar antes de desaparecer el botón. No se atribuye doble ejecución a partir de los clics. S kitchen-upgrade cubre además conflicto y recovery durante v2→v3, sin envíos previos. S kitchen-continuity conserva baseVersion frente a una edición remota y termina en conflicto tras confirmar, incluso al recuperar de 426. I el motor suspende el envío pero sigue leyendo pull. H una revisión remota que cambie durante el diálogo también puede quedar desactualizada. No se demostró una sobrescritura.

**Cuarentena.** I store.ts:45–61,86–98 añade UUID solo a la base MEMBER. S dos altas de la misma cuenta y cocina dejan outbox anterior intacta y nueva vacía, sin el pendiente anterior ni push cruzado. Se observaron 991 B JSON en cinco tablas suspendidas (262+310+94+323+2), sin índices ni coste físico. La retención crece por alta. Sin purga ni recorrido periódico identificado. NV prueba combinada con archivo, rechazo, conflicto, plan, compra parcial y manual exclusivos de A, cálculo y PDF de B. Inspeccionar el perfil deliberadamente queda fuera de la frontera de privacidad.

**Formularios.** R nombre de receta conservado ante 429, 500, 502, 503, 504, foco, validación 200 con cambio real de nombre de cocina y desconexión. MEMBER conservó «Marca81» después de retener access 15 s y observar a los 12,2 s. F81-02 en pageshow. S F3–F5 incluyen edición, parciales, notas, cambios de unidad y productos manuales con trabajo concurrente. NV producto cartesiano de formularios, modales y causas, en especial cambio exclusivo de hasOtherMembers, renovación ordinaria y actualización desde otra pestaña con campos sucios.

**Plazos.** I validación OWNER hasta expiresAt incluso compartiendo. MEMBER usa mínimo de sesión, concesión y 24 h locales. Retroceso superior a un minuto frente a validatedAt exige red. R adelantar Date.now al valor exacto de grantExpiresAt leído en IndexedDB, desconectar y emitir focus. Cero campos privados y marcador grant-expired. Recarga con reloj normal siguió bloqueada. S impresión retirada por temporizador, suspensión simulada, reapertura persistente offline y errores transitorios. Intento de acortar Session a 450 s terminó con renovación de Better Auth a 604800 s. **NV sesión efectiva menor de 24 h**, expiración durante commit local y pestañas con validaciones desfasadas. Una baja desconocida offline no es detectable hasta revalidación. Un error de red o 5xx no equivale a denegación conocida.

**Privacidad transitoria.** S kitchen-privacy observó mutaciones, texto, nodos añadidos, inputs y textareas durante reingreso directo y retuvo access real hasta cambiar cuenta. Sin marcadores indebidos detectados en esa ventana. S F2/F3 añaden aislamiento entre perfiles, almacenamiento degradado y respuesta tardía. I main.tsx aborta el montaje y desmonta campos con flushSync. NV vigilancia continua conjunta de nodos retirados, opciones, todos los modales, descargas, errores, JSON e impresión en A→B→A, resultados ya procesados pendientes de React, atrás real y bfcache físico. Una captura final no acredita estos intervalos.

**Impresión y JSON.** S Chrome con impresión OWNER, vista imprimible MEMBER, retirada por vencimiento y revocación, eventos tardíos, varias pestañas, ausencia de afterprint, lectura JSON retenida y cambio de autorización. I apps/web/src/backup.tsx:27–75 valida montaje, señal, concesión y rol antes de publicar y descargar. packages/sync/src/backup.ts:24–29,62,80–81,168–183 exige OWNER también en exportación, preview y transacción de importación. Panel local sin ruta administrativa directa identificada. NV descarga iniciada justo al cambiar de cuenta, importación ya en commit tras baja, reutilización deliberada de referencias y archivo PDF final de MEMBER verificado página a página. Un archivo ya entregado no es revocable.

**PWA.** S trabajador instalado, actualización aplazada y activación offline, nueva apertura bloqueada en 1073 ms, reintento en dos pestañas en 72 ms, versiones nativas 30/40, cero entradas API en Cache Storage y recarga offline después de validar. R convivencia descrita en T1. I main.tsx:52–74 y sync-panel.tsx:122–138 coordinan actualización solicitada mediante mise-update. El cliente antiguo no participa. NV recurso individual ausente, fallo a mitad de precaché, inspección byte a byte de todos los recursos, instalación nativa, Safari, Firefox, iOS, Android, cierre forzado del SO y agotamiento físico del disco.

## Rendimiento y regresiones

**R/S.** Apertura fría con cuatro solicitudes en orden access, access, bootstrap, pull. La primera descubre y publica ámbito cuando falta autorización local (access.ts, loadAccess). La segunda es la validación del primer turno bajo lock de base antes de leer o enviar (packages/sync/src/index.ts:88–119). Repite datos en el arranque inmediato sin cambios, pero cubre el intervalo entre publicación y uso y también se necesita cuando se arranca desde caché. No se demostró seguro eliminarla. I sync-panel.tsx:315–347 evita reescribir OWNER idéntico, MEMBER guarda la validación. Eventos de foco, visibilidad, pageshow y outbox pueden solicitar otro turno. El lock serializa, sin deduplicar todas las pestañas. Hasta seis reintentos temporales por secuencia, sin polling o keep-alive identificado.

| Recarga con autorización vigente, una muestra por condición | Hasta «Hola, Eva» | Solicitudes API hasta 450 ms después |
| --- | ---: | ---: |
| API local disponible | 52 ms | 2 |
| Navegador online, ruta API abortada | 42 ms | 1 |
| Offline | 53 ms | 0 |

Otra medición S hasta la receta offline dio 850 ms y cero API. Los hitos son diferentes. Sin percentiles ni seguimiento prolongado de actividad, escrituras o contención entre múltiples pestañas. Sin evidencia de bucle sostenido en estas ventanas. Para F8.4 quedan 1.000–100.000 eventos, coste de DISTINCT ON sobre historial, bloqueos, WAL, almacenamiento por reincorporación y política de retención. No se ejecutó crecimiento masivo.

**Revisión de pruebas modificadas.** Comparación de diff con HEAD y archivos nuevos. En los cambios de pruebas se adaptan acceso, scope, cabeceras y fixtures. No identifiqué supresión de aserciones de limpieza ni aumentos de timeout para conseguir verde. En shopping-context.test.mjs:85–135 se sustituyó la reasignación artificial de titular por alta y baja Prisma reales, comprobación 404 antigua, UUID 3 y vuelta a original. Permanecen limpieza de impresión, campo de nota y retorno. No hay respuesta vacía simulada en esa transición final. El dist F8.1A intermedio y el historial intermedio de cambios sin commit no están disponibles para comparación exacta.

| Regresión | Evidencia S y límite |
| --- | --- |
| F2.1/2.2 | Sesión tardía, continuidad, reinicio, cuota, colas y revisiones. Parte de los casos usa transporte sintético o fake-indexeddb. |
| F3.1 | Nombres y referencias tras bajas, dependencias rechazadas, descarte atómico, archivo paginado y observación de identidad en Chrome. |
| F4.1/4.2 | Bloqueos y snapshots en PostgreSQL, desbloqueo offline y acuse perdido, incompletas fuera del plan e importación. |
| F5.1/5.2 | Retirada de impresión, totales divergentes, edición manual y propuestas parciales. Cambio real de cocina descrito arriba. |
| F7.1/7.1.2 | Política de proveedor, proxy, cabeceras y ruta de sincronización con rewrite local simulada. Sin proveedor ni infraestructura alojada. |

Los scripts de upgrade y privacy requieren ejecución aparte. El comando general por sí solo no los cubre. Los fixtures de puertos fijos y límites de registro requieren controlar solapamientos. No se permutó todo el orden de ejecución.

## Controles ejecutados

| Comando en copia actual salvo indicación | Resultado |
| --- | --- |
| pnpm install --offline --frozen-lockfile | Pasó en ambas copias tras resolver la caché local. |
| pnpm db:generate, invocado por postinstall y build | Pasó. |
| pnpm --filter @mise/api exec prisma validate | Válido. |
| pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script | Diferencia vacía. |
| pnpm db:migrate | 7/7 sobre base nueva. |
| bash apps/api/test/kitchen-migration.sh mise-f8-prtc6p | 10/10. |
| pnpm format:check, pnpm lint, pnpm typecheck | Pasaron en la copia previa al informe. |
| pnpm build | Pasó en ambos cortes. Precaché 18 recursos, 698,21 y 704,63 KiB. Aviso de chunk superior a 500 kB. |
| pnpm test | 113/113 en 166,34 s, cero omitidas. Incluye F8.1A y kitchen.test.mjs web. |
| pnpm test:offline | 2/2 en 19,47 s. |
| MISE_PREVIOUS_DIST=$PWD/../old/apps/web/dist node --test apps/web/test/kitchen-upgrade.mjs | 1/1 en 5,96 s. |
| node --test apps/web/test/kitchen-privacy.mjs | 1/1 en 2,39 s. |
| git diff --check y git diff --cached --check | Pasaron. No incluyen archivos nuevos. |
| pnpm audit | Pendiente por conectividad externa no autorizada. |

Sondas temporales propias, reproducibles mediante los pasos anteriores, sin integrarlas en CI. Se ejecutaron bash ../migration, node --test apps/api/test/auth81.mjs, node apps/api/test/bar81.mjs, node --test apps/web/test/ind.mjs, node --test --test-name-pattern='review|mixed' apps/web/test/bypass.mjs y node --test por separado sobre http81.mjs, fault81.mjs y expiry81.mjs en apps/web/test. No se suman al resultado de regresiones. Las dos esperas fallidas de las sondas se detallan en F81-01 y barrera HTTP.

## Cobertura pendiente y conservación

Además de los NV indicados, falta inyectar AbortError y fallos antes y después de cada apertura, versionchange bloqueado por conexión retenida, interrupción de bootstrap en todos sus puntos, pérdida de notificación, cierre global simultáneo con publicación y cambio de cuenta en cada ventana. Falta encadenar ingrediente → receta → plan → compras, rechazo, conflicto y archivo bajo una misma rotación con pérdida de acuse y comparar toda la cola. No se acredita convergencia universal ni ausencia de reactivación tardía en todas las intercalaciones. Priorizar estas pruebas junto con las regresiones de los hallazgos antes de reconsiderar el dictamen.

Se detuvieron los dos contenedores desechables y la consulta local posterior no devolvió ninguno de sus nombres. Manifiesto original y copia cotejados sin discrepancias. Única adición prevista en el árbol de trabajo, este documento. Sin cambios en ROADMAP por la restricción expresa del encargo, sin correcciones, commits, operaciones Git remotas, despliegues ni inicio de F8.2A.
