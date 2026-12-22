# VERIFY-F8.1C — Verificación independiente local

## 1. Dictamen

**APROBADO CON OBSERVACIONES NO BLOQUEANTES** exclusivamente para considerar el desarrollo local de F8.1D, con autorización posterior. No encontré un P0 o P1 abierto en las cuatro correcciones. El intento histórico de push sigue sin explicación. En el cliente 3 actual encontré evidencia positiva de bloqueo antes del transporte, incluso con un lote ya construido. Reproduje una regresión acotada del diálogo de perfil (V81C-01, P2).

**Mantener cerradas las incorporaciones externas y cualquier despliegue de F8.** F81-T1 continúa siendo P1 condicionado. No se inició otra fase.

## 2. Alcance y entorno

Auditoría dirigida de las rutas de consentimiento, continuidad de edición, visibilidad histórica y repetición transaccional. Referencias locales [auditoría](AUDIT-F8.1.md), [correcciones](F8.1C.md), [servidor](F8.1A.md), [cliente](F8.1B.md), [diseño](F8.0.1.md), PRODUCT, ARCHITECTURE, ROADMAP y antecedentes de privacidad, recuperación, compras y despliegue. Instrucciones raíz, API y web, skills quality-gates, monorepo, offline-sync y auth-security.

Node 24.14.0 de nvm (el predeterminado era 26.5.0), pnpm 11.21.0 por Corepack sin red, Prisma y PrismaPg 7.10.1, PostgreSQL 17.12, Chrome 159.0.8154.110, Playwright, IndexedDB, Web Locks y Service Worker reales. Datos sintéticos. Copias con HOME temporal, env -i, almacén y caché locales. El sandbox denegó el socket de Docker. Se ejecutaron los procesos locales con permiso ampliado y entorno saneado. Imagen postgres:17-alpine local, --pull=never, --rm y tmpfs. Sustituí el primer contenedor antes de las pruebas para ajustar usuario y nombre a las precondiciones del script de migración.

Verifiqué igualdad de DATABASE_URL, DIRECT_URL y TEST_DATABASE_URL y destino 127.0.0.1:55494/mise_test. El validador compartido exige base de prueba local sin parámetros. El script usó psql por loopback dentro del contenedor, con comprobaciones de usuario f8synthetic, base, versión y puerto publicado. No se usó una BD del proyecto.

## 3. Árbol identificado

Rama feature/f8-shared-kitchen, HEAD y base del cliente anterior `4fde38e2855bc1014acf24ff44650ae7f7755342`. Índice sin diferencias. El diff local incluía 35 archivos, 1165 inserciones y 282 eliminaciones. Se incluyeron 18 archivos sin seguimiento (SQL, active.ts, cuatro pruebas/scripts API, ocho pruebas web y cuatro informes). No existe un commit intermedio en este corte que permita atribuir cada línea a A, B o C.

Inventario de trabajo con `git ls-files -co --exclude-standard`, excluido .env.example. 174 archivos, sin .git, entornos reales, importaciones privadas ni artefactos heredados. SHA-256 de la lista ordenada por Git con las sumas de cada archivo (salida de xargs shasum -a256) `67238205759d0010922212fbaba65faf32c9827ab1699d2818bbb9997f2eb4f0`. SHA-256 de AUDIT-F8.1.md `30e98bbab0cbcd969fe0e9480f2ec8543f012029bdda1143b3bc8148ed84253c`, coincide.

## 4. Matriz de decisión

| Original | Estado | Evidencia decisiva |
| --- | --- | --- |
| F81-01 P1 | RESUELTO Y VERIFICADO INDEPENDIENTEMENTE | Rechazo transaccional de revisiones antiguas, ninguna emisión hasta una decisión válida y lote exacto posterior. |
| F81-02 P1 | RESUELTO Y VERIFICADO INDEPENDIENTEMENTE | La pérdida original de campos no reapareció con los eventos del caso. Una sola vista al volver y ausencia de la edición tras invalidar. Alcance sintético, con incidencia modal separada. |
| F81-03 P2 | RESUELTO Y VERIFICADO INDEPENDIENTEMENTE | El recibo de la baja v3 siguió oculto con cabeza activa v4 y baja visible v5. |
| F81-04 P2 | RESUELTO Y VERIFICADO INDEPENDIENTEMENTE | Ambos SQLSTATE reales produjeron un reintento de la víctima y un solo efecto para el mismo UUID. |

En lo que sigue, las ejecuciones permanentes se distinguen de las sondas nuevas, la lectura de código y las inferencias.

## 5. Push aislado y rutas de envío

**No reproducido. Origen histórico inconcluso. Riesgo residual bajo para avanzar localmente con 3.** El contador histórico carece de cuerpo, instante, pestaña y resultado. La búsqueda previa por nombre no identifica un intento abortado, una denegación ni una operación distinta.

Inspección de packages/sync/src/index.ts, líneas 69–159 y 165–285, apps/web/src/sync-panel.tsx, 321–405 y 484–509, session.ts y access.ts. Inicio, nueva secuencia pendiente vía liveQuery, reanudación aceptada, botón manual, online, foco, pageshow, visibilidad visible y reintento confluyen en el mismo motor. Cada montaje inicializa otro ciclo. Las señales durante ejecución se agrupan mediante running/again. El temporizador de red o error temporal tiene hasta seis reintentos. Liberar el lock permite otro turno que vuelve a leer access. Una respuesta perdida deja la operación original. No encontré un emisor paralelo de push en el worker.

El lock por nombre de base cubre access, comprobación de vigencia, scope y contexto, publicación validada contra active, bootstrap si falta cursor, lectura de review, batch, push, acuse y pull. El cambio de cuenta o alta abandona el turno. prepareOwner (access.ts 137–175) toma el mismo lock y prepara snapshot, owner y review antes de publicar la generación. El marcador y la continuidad se comprueban también al cerrar o sustituir sesión. El motor se cancela al desmontar. El servidor deriva actor y sesión, exige contexto y en 3 comprueba membershipId bajo bloqueo.

**Ventanas.** review y batch son lecturas separadas. La exclusión con prepareOwner impide insertar la marca por esa ruta entre ambas. Las ediciones ordinarias pueden continuar. Hay comprobación tras batch y al entrar en send. request construye el JSON y llama a fetch sin otra espera. No hay atomicidad entre pestañas, cookies, fetch y servidor. Un cambio remoto aún desconocido puede llegar a producir una petición con alta vieja, que 3 debe denegar. Un resultado tardío se vuelve a comprobar antes de aplicarlo. No se presupone que abortar revierta PostgreSQL.

## 6. Repeticiones y cronología

Primero ejecuté las suites sin instrumentar. Después añadí trazas en la copia compilada, el fixture y sondas temporales. Perfiles, usuarios y cocinas nuevos por caso. Registro por pestaña, reloj del observador, UUID sintético, huella SHA-256 abreviada del payload, eventos y contadores. Sin cabeceras privadas. Los tiempos son aproximados por entrega asíncrona de consola y eventos. El inicio de transacción corresponde a entrada al callback y el fin a resolución de Prisma.

- 12 recorridos nuevos completos, cruce de cuatro decisiones (añadir otra receta por UI, cambiar porciones, cambiar porciones y operationId, cancelar) con tres condiciones (online y sincronización manual de la otra pestaña, reconectar la segunda antes de decidir, reconectar el perfil inmediatamente después). Las dos sustituciones modificaron outbox y borrador en IndexedDB como estímulo controlado. Foco y visibilitychange en ambas, barrera de Web Lock, consulta SQL y recarga antes de la decisión válida.
- 8 recorridos del caso retenido de expiración, rotación, cierre y otra cuenta, uno normal y siete trazados. Además, cuatro ejecuciones de doble aprobación y acuse perdido, una normal y tres trazadas. El recorrido original Uno/Dos también pasó en la general. No cuento los casos internos de una misma ejecución como repeticiones separadas.
- **Ocho intentos incompletos** de la sonda de reconexión previa. Al esperar setOffline(false) global o la señal de la segunda pestaña con ese cambio global, el clic que mantenía confirm abierto agotó 6500 ms. No se alcanzó la decisión. Las cuatro variantes se completaron cambiando solo la conexión de la segunda pestaña por CDP y esperando navigator.onLine y el lock. No se demostró reconexión global completa dentro de confirm. Sin aumentos de timeout.

Ejemplo de dos altas, tiempos en ms desde creación de pestaña A. Operaciones 87fddf14 y f485fbf4, huellas eef0600f3c9f y aabce478d1e8.

| ms | Observado |
| ---: | --- |
| 0–1098 | A online, primer lote vacío, offline a 139, guarda la primera receta. Preparación con cero POST. |
| 1110–1310 | Tras alta y retirada externa, online, nuevo turno, revisión de una fila, batch bloqueado. B nace a 1228 y lee la misma revisión. |
| 1320–2268 | Diálogo de A retenido. B guarda la segunda, lee dos filas y mantiene batch vacío. |
| 2371–2435 | A vuelve de confirmar, relee dos, resume rechaza. Tras señales de ambas pestañas hay cero solicitudes, eventos, recibos, recetas y cursor 0. |
| 2515–2535 | B recargada confirma la revisión actual. Lectura de dos, delete de review, commit local y liderazgo. |
| 2542–2552 | Lote de dos, llamada lógica, fetch y solicitud vista por Chrome. Middleware a 2546, callback SQL a 2549, ámbito aceptado a 2552. |
| 2570–2612 | Commit y HTTP 200, respuesta, acuse local. Dos recetas v1, eventos en cursores 1 y 2, dos recibos para los UUID originales, cola vacía. |

## 7. Transporte y persistencia

En las 12 variantes, cero emisiones antes de una nueva confirmación, marca presente y operaciones completas iguales a las esperadas. Después, exactamente un POST por recorrido, 15 operaciones en total. Se consultaron por cocina los UUID de recibos, agregados, versiones, cursores, recetas y contador. Las sondas compararon el lote con IndexedDB. La preparación quedó contabilizada por separado.

- **Acuse perdido 7f05b719.** Llamada y fetch en t0, navegador +1, backend +13, transacción +20, autorización +26, commit y HTTP 200 +56, requestfailed +59 por aborto intencional después de route.fetch. Sin acuse local. Tras rotar, dos diálogos, ambos resume a +295, un commit local y un rechazo. Nuevo fetch +326, replay +334, acuse +339. Misma operación, una receta, un recibo y un evento.
- **Respuesta retenida 6fe43af9.** Commit previo al cambio. Con la respuesta en espera se guardó otra receta offline, se rotó el alta y se desconectó el portal. Al liberar la respuesta se aplicó el primer acuse. Ambas pestañas mostraron revisión con una pendiente. Un único UUID enviado, coincidente con el único recibo, una receta y un evento.
- **Cierre entre lote y envío.** Barrera temporal tras devolver batch en cualquiera de las dos pestañas. La otra cerró sesión. Liberé al observar closing o signed-out. Ambas volvieron al ingreso, cero solicitudes y recibos.
- **Expiración y rotación.** La traza del primer caso de diálogo muestra cola bloqueada, expiración sin liberación, posterior resume abortado tras rotación y cierre sin fetch de push. La prueba compara marca y cola y cuenta las tres tablas.

Quedan plausibles para el caso histórico una carrera durante la preparación, un intento sin entrega o una diferencia del código anterior. En los recorridos actuales se descartaron un POST de preparación confundido con el principal, un envío nuevo por foco con review y un segundo efecto del replay. No se atribuye al incidente ninguna de esas causas.

## 8. Revisión y concurrencia

Inspección de store.ts 49–80, 364–440 y 592–704 y validation/src/sync.ts 44–53. La clave incluye usuario, cocina, rol, alta, contexto, generación, cola por clave con secuencia, estado, resultado, operación íntegra y versiones remotas del agregado y sus referencias. Sigue ingredientes, snapshots de planes, plan y posible ingrediente de compra. Depende de que una versión remota sea inmutable. No firma los textos auxiliares de drafts. No vi persistencia ni salida a logs de la revisión canónica en producción.

Se ordenan claves de objetos, se preservan arrays, null y cadenas de fracciones. JSON equipara 1 y 1.0, y omite undefined en propiedades. No son dos intenciones JSON distintas. No utilizar esta equivalencia para valores arbitrarios fuera del contrato. En Chrome invertir propiedades conservó la revisión y cambiar porciones la invalidó. La retirada se decide dentro de una sola transacción rw sobre meta, remote y outbox con validación de acceso a ambos lados. La UI explica cola completa, estados, dependencias, versiones divergentes y acuse perdido. No muestra un diff completo del payload.

Las permanentes ejercitaron en fake-indexeddb sucesores, borrado, rechazo, conflicto, sustitución, generación, contexto, cambio remoto relacionado e independiente, aborto y doble decisión. La combinada con PostgreSQL añadió archivo y dependencias. En Chrome se comprobaron cambios de igual tamaño, doble decisión, conservación tras bloqueo, una confirmación offline válida y una creación posterior con un nuevo POST. No se rebasaron versiones en silencio.

## 9. Portal y privacidad

main.tsx 110–131 y 251–318, access.ts 76–107. El host sale del documento en pagehide persistido. React conserva componentes, efectos, temporizadores y suscripciones. stillPublished contrasta active y closing en una lectura local, esquema, plazos, generación, continuidad, contexto y ámbito. Número de restauración, señal y allowed condicionan la reinserción. Al invalidar, hide cancela y desmonta. No equivale a demostrar recolección inmediata de todas las referencias.

En las permanentes se conservaron edición y creación, cantidad, orden de pasos, plan, parcial, producto, nota y cantidad opcional. Se ejercitaron desconexión, transporte abortado, timeout, 429 y 500/502/503/504, cambio de nombre y hasOtherMembers. Se comprobó selección de categoría en el flujo de guardado, sin aserción exhaustiva de cada selección o posición del cursor. Rotación, vencimiento simulado, cambio de cocina y respuestas tardías no restauraron el campo anterior en los observadores ensayados.

**Actividad con host retirado.** Dos ejecuciones con pagehide sintético, pendiente normal y reconexión antes de pageshow produjeron access, push autorizado y pull con cero vistas conectadas. La misma condición con review produjo lote vacío y cero recibos. El motor sigue activo en un documento ejecutable con autorización vigente. Desconectar el portal no congela JavaScript. No observé sincronización de una cocina conocida como inactiva, sondeo periódico ni keep-alive añadido. No extrapolar a una página congelada físicamente.

El diálogo de perfil vive dentro del host. print.ts 105–134 sí añade un documento auxiliar a body. El aborto lo retira y shopping.tsx 329–356 cancela la importación diferida al salir. Pasaron impresión nativa, cambio de identidad, logout y ausencia de afterprint.

## 10. Autenticación y montaje

El efecto de montaje depende de pathname además de lifetime y estado. Así vuelve a insertar el host cuando Navigate deja paso al outlet. Con el worker instalado probé recarga privada, cierre, apertura directa de /ingresar, ingreso por formulario con la misma cuenta, /ingresar y /registro autenticados y nueva identidad tras cerrar. Una .shell en los controles de llegada. En otro recorrido el observador no detectó el campo antiguo tras cierre en otra pestaña y reingreso. Varias restauraciones sintéticas consecutivas dejaron una sola vista.

El proveedor simulado de la suite cubrió inicio, callback y proxy en servidor. No se navegó al proveedor real ni se completó OAuth de extremo a extremo en Chrome. Las verificaciones por puntos y los observadores de mutaciones no descartan cada fotograma vacío ni todos los cambios de valor sin mutación DOM.

## 11. bfcache

Chrome 159.0.8154.110, exclusión predeterminada de Playwright retirada, cabeceras intactas. Navegación desde la aplicación al PNG local, atrás y adelante en la permanente, repetición de retorno independiente. pagehide.persisted=false registrado en la sonda y pageshow.persisted=false al volver. Razones masked, response-cache-control-no-store y response-cache-control-no-store-with-js-network-request. Sin acierto real. La prueba permanente permite recarga normal cuando persisted es falso. Mantener pendiente la aceptación física.

## 12. Privacidad histórica y recibos

SyncService, sync.service.ts 30–102 y 125–230. Bootstrap filtra la cabeza, pull comprueba cursor, continuidad y límite inferior, push examina el estado oculto antes del adaptador. El replay exige ámbito, actor y huella. Para MEMBER la huella incorpora el alta y una baja guardada requiere el evento exacto de esa versión. La política comparte activos anteriores y snapshots funcionales de planes.

**Sonda HTTP independiente** sobre la preparación sintética de kitchen-integrity. Con cinco agregados borrados y un activo, 12 eventos y minCursor 12, pull desde 11 dio 410 y desde 12 devolvió lista vacía. Bootstrap mostró solo el activo. La baja v3 del ingrediente estaba en el límite. Un create recibió exactamente operationId, status rejected, reason forbidden y record null. Inyecté en su recibo el conflicto antiguo v3 conservando la huella. Tras restore OWNER v4 el replay siguió opaco. Lo mismo con evento inexistente simulado mediante versión 99 y al restituir el recibo v3 y borrar de nuevo en v5. Pull desde 12 devolvió exactamente v4 y v5. Una operación nueva pudo ver el conflicto v5. Tras retirada y reincorporación con mínimo 14, ambos recibos antiguos devolvieron id-reused sin registro. El nuevo rechazo fue opaco también en BD. Final de 14 eventos y cursor 14.

La permanente comparó cuerpos completos y recibos concurrentes para create, update, delete y restore sobre ingrediente, receta, borrador, plan y compra manual, incluidas bajas anteriores al mínimo. Cubrió UUID ajeno e inexistente con update y record null. La nueva secuencia de épocas completa se hizo con ingrediente. Un UUID libre puede admitir creación, uno oculto queda reservado. Esto permite inferir ocupación con un UUID conocido, sin aportar nombre, versión, fechas ni referencias en la negativa. Considero aceptable esta distinción para impedir resurrecciones. No se garantiza indistinguibilidad de todas las respuestas ni de tiempos. Un rechazo deja borrador y fila rejected, fuera de la selección pending. Sin descarte ni bucle automático observado.

## 13. Reintentos y efectos externos

workspaces/active.ts 102–134 limita a tres intentos. Exige error conocido de Prisma, P2034 o P2010 con meta.code o driverAdapterError.cause.originalCode igual a 40P01 o 40001. Acceso acotado por propiedades propias, sin buscar texto. No reintenta P2010 genérico. Revisé lectura, push, workspaces e import/run.ts. La resolución de autorización queda dentro del callback. Colecciones, operaciones y cálculos del importador se reconstruyen dentro del intento. No encontré un envío externo ni acumulación compartida que duplique efectos.

**Sonda nueva con dos PrismaService.** Dos advisory locks transaccionales en orden inverso con barrera, y después dos instantáneas Repeatable Read sobre la misma cocina. En cada pareja se presentó la misma operación. Se observaron P2010 anidados 40P01 y 40001 respectivamente, intentos ordenados [1,2], respuestas idénticas y un único evento, recibo e ingrediente adicional por pareja. Dos actualizaciones divergentes desde v1 dieron applied y conflict. Resultado de dos ingredientes con versiones 1 y 2, cuatro recibos, tres eventos y cursor 3. Otra conexión invalidó tres instantáneas sucesivas, con fallo final al tercer intento.

La permanente usó además bloqueos de filas reales, unicidad P2002, FK P2003 y timeout de lock P2010 sin repetición. Retirada entre instantánea y reintento dio 409 en segundo intento y cero efectos. Desconexión y commit ambiguo se probaron mediante errores sintéticos. No se cortó físicamente PostgreSQL.

## 14. Actualización de PWA

Cliente anterior compilado aparte desde git archive de la base indicada, sin .env.example, con lockfile congelado. Código con protocol 2, bundle index-Dc26AMjV.js, concordante con la auditoría original. Es la referencia local anterior a los cambios sin commit, no una reconstrucción exacta del árbol intermedio F8.1B. Cliente auditado index-G8euK0Vd.js antes de instrumentar.

La permanente pasó de mise-access nativo 20 a 30 en los recorridos de transición y mantuvo LocalStore 40 con el mismo nombre OWNER. Comprobó interrupción, primera apertura offline bloqueada, fallo de publicación, recuperación en dos pestañas, pendientes, conflicto y archivo sintéticos, cero API en caché y recarga offline posterior. La prueba de edición usa el worker anterior como candidato distinto en sentido inverso y verifica que sigue esperando bajo mise-update.

**Combinación independiente.** En la actualización real 2 → 3 añadí un envío HTTP 2 de la operación pendiente por el contexto de prueba sin entregar el acuse al motor antiguo. Roté el alta mediante ingreso y retirada antes de actualizar. Separé ese envío del contador del navegador. Un recibo por operationId, un evento v1 del agregado y cursor de cocina 2 antes de actualizar, durante la revisión en dos pestañas y después de aceptar. Cero reenvíos automáticos. El único replay explícito devolvió applied sin incrementar cursor. El conflicto quedó local. La omisión fue controlada, no una pérdida física de paquetes.

## 15. Calidad de las cinco pruebas de F8.1C

| Archivo | Valor y límite |
| --- | --- |
| API kitchen-integrity.test.mjs | Aserciones de cuerpo y persistencia, concurrencia real. El restore final por sí solo no comprueba replay con cabeza restaurada. Cubierto en la sonda. |
| Web kitchen-integrity.test.mjs | IndexedDB real y modelo falso complementarios. Promise.race acepta un estado alternativo a la advertencia. Las comprobaciones posteriores reducen el riesgo. La sonda exigió la advertencia en nueve decisiones obsoletas. |
| kitchen-publication.test.mjs | Interrupción real de versión y fallo de escritura inyectado. Se tolera el fallo de fulfill tras cancelación, por lo que el DOM final no prueba entrega de toda respuesta. |
| kitchen-dialog.mjs | Contador temprano con fronteras explícitas y comprobación SQL. En fallo temprano puede perderse el diagnóstico final. El replay usa route.fetch y aborto deliberado. |
| kitchen-update-edit.mjs | Comprueba lock, aviso y valor del editor. Requiere dist distinto y no certifica por sí misma la migración histórica. |

Las sesiones y relaciones se crearon en entornos sintéticos con Better Auth y triggers reales. Reloj acelerado, filas editadas directamente y recibos antiguos inyectados son estímulos controlados. Las pruebas separadas arrancaron servidores propios, sin cambiar límites ni timeouts. Esto evita agotar el contador de altas de un mismo proceso. No certifica una ráfaga prolongada bajo 429. No observé dependencia obligatoria de datos de un archivo anterior. No se permutaron todos los órdenes.

## 16. Controles reproducidos

Desde la raíz de la copia actual, con los puertos compartidos en secuencia. Las sondas adicionales usaron puertos propios o se ejecutaron después de liberar el correspondiente.

| Comando | Resultado observado |
| --- | --- |
| pnpm install --offline --frozen-lockfile con --store-dir y --cache-dir locales | 672 reutilizados, cero descargas en la copia actual. También se compiló la base. |
| pnpm db:generate y pnpm --filter @mise/api exec prisma validate | Correctos. |
| pnpm db:migrate | Siete migraciones aplicadas en limpio. |
| pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script | Vacío. No acredita por sí solo los triggers e índices parciales. |
| bash apps/api/test/kitchen-migration.sh mise-f8-vjpns9 | 10/10, clean, populated, missing, orphan, duplicate, wrong, absent, external, cycle, chain. |
| pnpm format:check, pnpm lint, pnpm typecheck y pnpm build | Pasaron. Aviso de chunk mayor de 500 kB. |
| pnpm test | 128/128, 203,90 s. |
| pnpm test:offline | 2/2, 19,77 s. |
| node --test apps/web/test/kitchen-dialog.mjs | 3/3, 8,87 s. |
| MISE_PREVIOUS_DIST=$PWD/../old/apps/web/dist node --test --test-concurrency=1 apps/web/test/kitchen-{upgrade,update-edit,privacy}.mjs | 3/3, 11,60 s. |
| git diff --check y git diff --cached --check | Limpios. Inventario y revisión aparte de archivos nuevos. |
| pnpm audit | Pendiente por aislamiento. |

Los totales permanentes coinciden, sin omisiones. Las sondas se ejecutaron con node --test en la copia temporal (ind, race, reconnect, peer, late, portal, modal, mixed, bench y gate), además de repetir kitchen-dialog. Los ocho timeouts de instrumentación se excluyen de los éxitos. La instrumentación posterior cambió el tamaño del bundle y se excluyó de las métricas de producción.

## 17. Rendimiento dirigido

| Compilación | JS principal | JS gzip | CSS gzip | Precaché |
| --- | ---: | ---: | ---: | ---: |
| Base local 2 | 502,04 kB | 158,28 kB | 5,72 kB | 698,21 KiB, 18 entradas |
| Trabajo actual | 511,17 kB | 161,11 kB | 5,75 kB | 707,52 KiB, 18 entradas |

Bloqueo offline al actualizar en 1092 ms y reintento con dos pestañas en 63 ms. Recarga offline de la revisión ya instalada en 66 ms en una sonda instrumentada. Son recorridos distintos. En Chrome, 21 lecturas de review con 100 filas sintéticas de receta y 35 772 caracteres canónicos dieron mediana 2,9 ms y máximo 8,8 ms, incluida lectura IndexedDB. No es un presupuesto móvil.

Diez ciclos sintéticos online produjeron diez access y diez pull, sin push adicional. Con GC solicitado por CDP, en la repetición instrumentada pasaron de 219 a 214 nodos, 393 a 492 listeners globales y 5,64 a 6,21 MB de heap usado. Tras cierre, reingreso y 13 s adicionales, 160 nodos, 363 listeners y 6,37 MB, un documento. Las pantallas finales difieren. No demuestran fuga ni liberación exhaustiva. No observé multiplicación progresiva de turnos o raíces.

## 18. Hallazgo nuevo V81C-01 · P2

**Mi cuenta pierde modalidad al reinsertar el portal.** apps/web/src/main.tsx 257–286 y apps/web/src/shell.tsx 95–126. Al retirar el ancestro de un dialog modal se pierde su pertenencia a la capa superior. Al insertar el mismo nodo persiste open y no se restablece showModal.

**Reproducción.** Con autorización vigente, abrir una receta en edición y Perfil y preferencias. Emitir pagehide persistido, volver online y emitir pageshow persistido. Esperar el editor y contar dialog[open], :modal y .shell. Intentar enfocar y activar el botón de perfil subyacente.

**Esperado.** Conservar el diálogo modal y el foco dentro o cerrarlo de manera coherente. **Observado dos veces**, incluida una compilación funcional sin trazas, [1,1,1] antes, [0,0,0] al retirar y [1,0,1] al volver. En la segunda ejecución el botón exterior aceptó foco y su activación programática produjo InvalidStateError. Cerrar el diálogo permitió continuar. Afecta teclado e interacción, sin pérdida de edición ni cruce de identidad demostrado. No se acreditó frecuencia física.

**Recomendación mínima.** Cerrar el diálogo de perfil antes de retirar el host y gestionar el foco al volver, o restaurar explícitamente su modalidad tras validar. Añadir regresión con estos contadores, foco, Escape y reapertura sin excepción. No se corrigió.

## 19. Límites

Quedan sin comprobar la solicitud histórica exacta, el instante físico de cada commit, todas las combinaciones A → B → A con cada callback, reconexión global completada dentro de confirm, todos los modales e impresoras, renovación natural de plazos, bfcache físico y descarte del proceso con texto sin guardar. Tampoco se probaron otros navegadores, móviles, carga F8.4 ni dependencias externas. Las pruebas de navegador cubren las rutas principales. Parte de la matriz de conflictos, dependencias y errores transaccionales conserva cobertura de modelo.

## 20. F81-T1

Sigue abierto. SyncController y requireScope permiten al OWNER activo en protocolo 2 operar sin presentar el UUID de alta. La huella compatible recupera recibos pero no fecha una intención inédita. La prueba mixta verifica el replay legítimo, no elimina la ruta de la auditoría anterior. No se retiró el protocolo ni se habilitaron altas.

## 21. Recomendación

Autorizar por separado solo el desarrollo local de F8.1D para abordar F81-T1. Exigir antes de cualquier apertura evidencia del corte de clientes obsoletos, pestañas mixtas, conservación de pendientes y recuperación de acuses. Registrar V81C-01 para corrección y repetir en aceptación física. Esta decisión no aprueba F8.2A ni producción.

## 22. Conservación

Se retiraron ambos contenedores propios y se comprobó que no figuraban en Docker. Se eliminó la carpeta temporal con perfiles, copias, pruebas y trazas. Sin consultas externas a Neon, Google, Render, Vercel o GitHub, operaciones Git remotas, commits, despliegue ni cambios funcionales. El único entregable permanente es este archivo. ROADMAP y los informes históricos permanecen intactos.
