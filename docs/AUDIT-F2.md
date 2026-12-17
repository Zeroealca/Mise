# Mise · Auditoría técnica independiente de F2

**Veredicto — NO APROBADO.** Base de comparación `42ea0a3` en main, incluidos los archivos nuevos de F2 aún sin seguimiento. Sin cambios productivos. Las referencias de línea corresponden al árbol local revisado.

## Resumen ejecutivo

La suite original pasa, pero Chrome mostró el texto privado de una cuenta anterior al abrir una sesión simulada distinta. PostgreSQL aceptó como restauración una edición obsoleta de un elemento eliminado. El motor también siguió enviando trabajo después de detenerlo en un ensayo con transporte simulado. Son motivos suficientes para bloquear F3. No encontré evidencia de lectura cruzada a través de los endpoints de PostgreSQL ni de pérdida física de la cola por fallo de red.

**Neon queda pendiente.** La migración es aditiva y conservó los datos ensayados. Esa prueba no certifica las condiciones de operación del servicio remoto. No se utilizó Neon, no se modificó el roadmap ni se publicó nada.

## Alcance y método

Revisé las instrucciones de raíz, API y web, las seis skills locales, PRODUCT, ARCHITECTURE, ROADMAP, el diff y archivos nuevos, migraciones, configuración, módulos, contratos, pruebas y build. Separé la revisión estática, los experimentos con dobles y las pruebas reales. La copia limpia excluyó el .env local. Todos los identificadores y datos de ensayo fueron sintéticos. PostgreSQL y Chrome se ejecutaron en loopback. Las sondas diagnósticas nuevas quedan fuera del patrón automático *.test.mjs.

El grafo de dependencias internas de los seis proyectos no tiene ciclos. Web depende de sync, types y validation. API depende de types y validation. Sync depende de validation, y validation de types. La integración de API importa el build de sync solo desde pruebas. No encontré Prisma en la SPA ni conversiones a any en el núcleo revisado. El cliente recibe JSON como unknown y lo valida. Los genéricos de SQL crudo no validan en ejecución. El snapshot sí vuelve a pasar por Zod. La estructura por módulos es razonable. La separación entre transporte y modelo funcional todavía es insuficiente.

### Fuentes de evidencia

- **L** — [Motor y almacenamiento](../apps/web/test/f2-audit.mjs), Dexie con fake-indexeddb, transporte y eventos simulados, Web Locks de Node.
- **P** — [Pruebas con PostgreSQL](../apps/api/test/f2-audit.mjs), motor y servicio reales, enlace directo sin HTTP, IndexedDB simulado. La suite original cubre HTTP y Better Auth.
- **C** — [Chrome persistente](../apps/web/test/f2-browser.mjs), SPA compilada, Service Worker, Web Locks e IndexedDB reales. La API usa identidades sintéticas y permite reproducir cambios y demoras. No emula el flujo real de OAuth.
- **E** — Suite original de [API](../apps/api/test/sync.mjs), [motor](../apps/web/test/sync.test.mjs) y [PWA](../apps/web/test/offline.mjs).

## Hallazgos por prioridad

### F2-01 · P0 · Exposición de la cuenta anterior durante la revalidación

**Confirmado en C con cambio de identidad simulado.** `apps/web/src/main.tsx:71–76,199–216`, `apps/web/src/sync-panel.tsx:51–85,111–136`, `packages/sync/src/index.ts:28–32`.

**Reproducción e impacto.** Guardar un conflicto de Ana, cerrar Chrome, reabrir el perfil y hacer que la API ya represente a Luis. Con 1,8 s de demora en access, a los 450 ms se veía «Local: Private-A». Tras validar a Luis desapareció. Se montan la cuenta y los controles del conflicto antes de verificar la continuidad de identidad. Se confirmó la lectura, no se intentó alterar datos reales. La prueba original comprueba el estado final y omite el intervalo previo. La salida normal que retira la concesión sí pasó. No se probó que un logout normal deje esa ventana.

**Corrección y regresión.** Introducir una generación de sesión local invalidada antes de cambiar de cuenta, también en OAuth y otras pestañas. Vincular el desbloqueo a evidencia local de continuidad que no sea una credencial. Si la identidad es ambigua, mostrar shell neutro y requerir desbloqueo, conservando la apertura offline de una cuenta autorizada. Probar que el DOM nunca muestra nombres, recuentos, borradores ni controles de A durante la transición a B, incluso con 503 o respuesta pendiente. La revocación invisible sin red es una limitación distinta.

### F2-02 · P1 · Un editor obsoleto puede restaurar una baja sin conflicto

**Confirmado en L y P.** `packages/sync/src/store.ts:68–101`, `packages/validation/src/sync.ts:12–16`, `apps/api/src/sync/sync.service.ts:130–163`.

**Reproducción e impacto.** Abrir v1, borrar desde otro dispositivo, aplicar v2 por pull y guardar el texto del editor original. write vuelve a leer la versión actual y envía baseVersion 2. El servidor confirma v3 con deletedAt nulo. Cola final 0. Lo mismo permite sobrescribir una edición remota recibida mientras el formulario sigue abierto. La historia de eventos se conserva, pero la intención de borrado desaparece del estado actual. La reproducción usa el motor, aún no existe un editor de recetas.

**Corrección y regresión.** Exigir versión observada y revisión del borrador al guardar. Compararlas dentro de la transacción Dexie. Conservar lo editado si cambió la base. Diferenciar restauración explícita de put en servidor. Repetir con baja y edición normales, dos pestañas y rebase después de conflicto. Exigir conflicto o decisión expresa antes de v3.

### F2-03 · P1 · El motor detenido sigue enviando operaciones

**Confirmado en L para el transporte. Riesgo de cambio de cuenta condicionado.** `packages/sync/src/index.ts:27–77,99–108,156–162`, `apps/web/src/session.ts:9–22`, `apps/web/src/sync-panel.tsx:79–108`, `apps/web/src/main.tsx:168–190`.

**Reproducción e impacto.** Validar A, suspender bootstrap, ejecutar stop, cambiar la identidad del transporte a B y liberar bootstrap. Se observó un push posterior a stop con sesión simulada B. El rechazo conservó las tres operaciones. stop elimina listeners, no cancela la ejecución en curso. El bloqueo de sesión y el de sincronización son independientes. El navegador utiliza la cookie vigente al despachar cada fetch. No se demostró una escritura aceptada por otra cuenta. El servidor denegó el workspace ajeno.

**Corrección y regresión.** Propagar AbortSignal a fetch y a la espera del lock, invalidar la generación de la sesión antes de salir, comprobarla tras cada espera y antes de enviar o aplicar. Vincular solicitudes a la sesión validada en servidor sin confiar en un userId del cliente. Probar cambio de identidad en bootstrap, entre lotes y tras commit sin respuesta. Exigir cero envíos nuevos del contexto anterior y reintento idempotente solo al regresar A.

### F2-04 · P1 · Una operación no persistible bloquea las operaciones sanas

**Confirmado en P para validación y rollback. Bloqueo posterior deducido del algoritmo.** `packages/validation/src/sync.ts:4–15`, `apps/api/src/sync/sync.service.ts:104–109,146–167`, `packages/sync/src/store.ts:125–132`, `packages/sync/src/index.ts:43–54,109–128`.

**Reproducción e impacto.** Mezclar una operación válida y texto con una unidad sustituta UTF-16 sin pareja. Zod lo acepta. Prisma lanzó PrismaClientKnownRequestError y se revirtieron evento, contador y recibos del lote. Es correcto revertir. El problema es que la misma cabeza vuelve a seleccionarse, no obtiene rejected y puede impedir también el pull. No se midió el HTTP de este error específico.

**Corrección y regresión.** Validar cadenas Unicode bien formadas en ambos extremos antes de encolar y antes de persistir. Incorporar tratamiento de operaciones heredadas inválidas, conservándolas para corrección. Aislar errores deterministas de operaciones independientes y mantener pull disponible. Comprobar que un elemento inválido no impide confirmar otro válido, incluso tras reiniciar.

### F2-05 · P1 · Un 403 persistente puede provocar un ciclo de autenticación

**Confirmado en C para 403, inferido para 404.** `packages/sync/src/index.ts:105–110`, `apps/web/src/sync-panel.tsx:90–102`, `apps/web/src/main.tsx:71–95,116–124`.

**Reproducción e impacto.** Mantener access válido, devolver tres 403 consecutivos en sync y pulsar una vez sincronizar. C registró tres solicitudes denegadas en un segundo. La aplicación borra la autorización, la obtiene de nuevo y remonta el motor. Se puede perder temporalmente acceso local y multiplicar tráfico sin backoff. El ensayo limitó deliberadamente las denegaciones a tres.

**Corrección y regresión.** Separar sesión inválida, acceso denegado y recurso ausente. Bloquear el ámbito afectado cuando corresponda, sin volver a activarlo automáticamente con la misma identidad y permisos. Exigir un único intento ante 403/404 estable, recuperación tras cambio real de autorización y conservación de outbox.

### F2-06 · P2 · El recurso de texto está acoplado al protocolo y expuesto en ejecución

**Confirmado por inspección.** `packages/validation/src/sync.ts:4–42`, `packages/sync/src/store.ts:76–101,119–123,159–162`, `apps/web/src/sync-panel.tsx:52–68`, `apps/api/src/sync/sync.service.ts:118–167`.

**Reproducción e impacto.** Los contratos y la resolución conocen payload.text. No hay discriminador de agregado ni versión de protocolo. El recurso se admite para propietarios en la API normal, aunque la UI no lo crea. En P, un lote con conflicto, operación independiente y baja inexistente devolvió conflict, applied y rejected. Es coherente para independientes, insuficiente para grupos dependientes. La validación impide dos operaciones del mismo agregado en un lote. No hay semántica para confirmar o rechazar juntas varias entidades de un plan.

**Corrección y regresión.** Separar envoltura, validación por tipo, repositorio de dominio y estrategia de comparación. Aislar el fixture del entorno productivo manteniendo pruebas integrales. Definir la frontera atómica antes de introducir un segundo tipo. Probar dos agregados sintéticos distintos, incompatibilidad de versión y cancelación integral de un grupo dependiente.

### F2-07 · P2 · Trabajo no acotado, bloqueo prolongado y cuota compartida

**Confirmado por diseño y microprueba, impacto de producción no medido.** `packages/sync/src/store.ts:125–141`, `packages/sync/src/index.ts:28–77,109–128`, `apps/web/src/sync-panel.tsx:51–72`, `apps/api/src/sync/sync.service.ts:51–65,95–110`, `apps/api/src/server.ts:27–40`.

**Reproducción e impacto.** Cada lote lee toda la cola y el panel también la materializa. L midió 31–35 ms para diez selecciones con 2.003 entradas en memoria, sin simular rendimiento móvil. Con una cadena de N ediciones se leen hasta N(N+1)/2 filas y se hacen N pushes antes del pull. El lock de navegador permanece ocupado durante la red. El snapshot carga todos los agregados. Hay 180 solicitudes por minuto por socket/IP de origen en cada proceso. Las seis esperas de backoff suman aproximadamente 31,5–63 s. Un proxy o varias pestañas pueden agotar la cuota. Un ciclo puede terminar sin reconexión automática hasta otro disparador. El cliente corta a 12 s y el servidor admite hasta 30 s de transacción.

**Corrección y regresión.** Indexar las cabezas por agregado, observar contadores sin cargar payloads, intercalar pull y limitar tiempo de trabajo por turno. Devolver y respetar Retry-After, aplicar cuotas autenticadas y diseñar snapshots paginados con frontera estable. Medir drenaje de 10.000 operaciones, cadenas largas y dos pestañas detrás de un proxy, con memoria, latencia y progreso de pull.

### F2-08 · P2 · Compatibilidad de versiones y recuperación no demostradas

**Riesgo por inspección.** `apps/web/vite.config.ts:20–41`, `apps/web/src/main.tsx:29–38,97–104`, `packages/sync/src/store.ts:49–66`, `packages/validation/src/sync.ts:26–54`, `apps/web/test/offline.mjs:123–132`.

**Reproducción e impacto.** La prueba cambia un comentario del worker y confirma la recarga con la misma SPA. El ensayo Dexie v1→v2 es independiente. No se negocia la versión del protocolo ni se demuestra la convivencia de una pestaña antigua con una nueva que migra la base. Un formato incompatible podría dejar la cola inaccesible. C confirmó bloqueo total con mensaje al ocultar Web Locks o IndexedDB. No existe degradación funcional. No se observó corrupción en la actualización ensayada.

**Corrección y regresión.** Definir versiones mínimas, manejo de versionchange y bloqueo por actualización, y restauración compatible con datos pendientes. Servir dos builds distintos, interrumpir la descarga y probar pestañas antiguas abiertas. Documentar navegadores admitidos tras probarlos y ofrecer recuperación segura sin vaciar la cola.

### F2-09 · P2 · Invalidar o cerrar sesión depende de poder escribir en IndexedDB

**Riesgo por inspección, sin reproducción con cuota real.** `apps/web/src/main.tsx:168–195,199–218`, `apps/web/src/sync-panel.tsx:89–102`, `apps/web/src/session.ts:9–22`.

**Reproducción propuesta e impacto.** Provocar fallo al contar pendientes, escribir closing o eliminar active durante logout o 401. Los manejadores presentan un error, pero el desmontaje de la cuenta depende de que cambie la tabla. Si la transacción falla, la autorización previa puede seguir disponible. Además, closing se reintenta con la cookie vigente sin asociar el cierre remoto a una sesión concreta. Una sesión posterior podría cerrarse si cambió fuera del flujo habitual.

**Corrección y regresión.** Bloquear la presentación y detener el motor en memoria antes del trabajo de almacenamiento una vez confirmada la salida. Separar la invalidación de los errores al preservar metadatos y verificar la sesión objetivo al reconectar. Inyectar errores de lectura y escritura con dos pestañas, 401 y nueva sesión. Verificar que se oculta la información y se mantiene la cola.

### F2-10 · P3 · Las pruebas de aceptación permiten falsos positivos

**Confirmado por inspección y comparación con C y L.** `apps/web/test/offline.mjs:72–102,123–132,151–167`, `apps/api/test/sync.mjs:105–175`, `.github/workflows/ci.yml:20–31`.

**Reproducción e impacto.** La suite pasa pese a F2-01 a F2-05. La prueba web escribe directamente el borrador, comprueba el usuario final y no inspecciona la transición. El cliente remoto de la prueba API es otro push, no una segunda instalación. La prueba de concurrencia usa una muestra pequeña sin barrera de commit. CI no incluye las sondas adicionales, auditoría npm ni la actualización de una base F1 poblada.

**Corrección y regresión.** Incorporar las aserciones negativas al corregir cada fallo, una barrera de transacción reproducible y dos perfiles completos. Ejecutar también el ensayo de migración con datos de F1 y verificar Chrome en el runner.

## Resultados y matriz de cobertura

| Área | Resultado | Límites de la evidencia |
| --- | --- | --- |
| Instalación y calidad | Node 24.14.0 y pnpm 11.21.0. Pasaron install --frozen-lockfile, format:check, lint, typecheck, build, audit y git diff --check. Sin avisos conocidos en npm | Se revisaron también archivos nuevos fuera del diff. Formato, lint y tipos repetidos con las sondas |
| Suite original | pnpm test 22/22 sin omisiones y pnpm test:offline 1/1 | El navegador usa API simulada. E sí usa HTTP real y Better Auth en PostgreSQL para integración |
| Persistencia | E prueba rollback de cuota simulado y migración IndexedDB. C verificó cierre y reapertura completa del perfil sin red y aborto real sin borrador parcial | No hubo expulsión real del origen, cierre forzoso del SO o disco lleno |
| Operaciones pendientes | P guardó alta, edición y baja previas al primer push, terminó v3 con tombstone y cola vacía. L conservó ediciones posteriores durante acuse y revirtió un lote con último acuse inválido | No se cerró el proceso durante una transacción HTTP real. E simula pérdida de respuesta tras commit y reapertura de Dexie |
| Concurrencia y cursores | E carrera sobre misma versión, snapshot y cola de cambios. P 24 escrituras concurrentes distintas, 8 páginas de 3 sin omisiones ni duplicados, 8 repeticiones del mismo ID y versión única | P comprobó 410 para cursor futuro, inválido y ajeno, y precisión de 9007199254740993 a 9007199254740994. No es prueba formal bajo toda carga |
| Conflictos | E retiene borrador, base y rechazo, comprueba revisión obsoleta local. L y P demuestran F2-02 | Falta enfrentar una resolución abierta a varios pulls sucesivos, especialmente de otra pestaña |
| Seguridad | E valida sesión, separación por membresía, Origin, cookies y revocación. P confirmó 404 entre propietarios distintos. C comprobó F2-01 y F2-05. L confirmó F2-03 | Sin aceptación cruzada observada en servidor. No se probaron sesiones OAuth reales, miembros compartidos V2 ni todos los proxies |
| Disponibilidad | L inyectó 429, 500, 502, 503 y 504 y obtuvo unavailable. C dejó access sin respuesta, mostró la vista local en 48–55 ms, detectó timeout en unos 12,4 s y se recuperó automáticamente | Son ensayos locales. Sin Render, Neon ni caída real del proveedor. No se esperaron días ni se probaron todos los patrones de intermitencia |
| PWA | Build de 8 recursos precargados. E verificó ruta sin red, ausencia de API en Cache Storage, actualización y salida offline entre pestañas. C confirmó persistencia del perfil y liberación del Web Lock al cerrar pestaña | Sin instalación desde menú del sistema, prueba de actualización interrumpida ni garantía de igualdad de indicadores entre pestañas |
| Compatibilidad | Chrome 159.0.8154.59 en macOS sin interfaz, escritorio y viewport móvil 375 × 780. C simuló ausencia de APIs | Safari, Firefox, Android, iOS, instalación nativa y dispositivos físicos sin verificar. El viewport no acredita un teléfono real |
| CI | El workflow construye mise_test en Compose con contraseña efímera y sustituye ambas URLs. El navegador sirve un fixture local. No requiere secretos de Neon | Inspección y reproducción local. No hubo push ni ejecución remota de F2. Se presupone Chrome disponible en Ubuntu |

### Reproducción de las sondas añadidas

Desde una copia desechable sin .env, con dependencias instaladas y build actualizado, se ejecutan estos diagnósticos individualmente. La opción --strict convierte las expectativas de seguridad en aserciones que deben fallar mientras exista la regresión. Las sondas no forman parte de pnpm test.

```sh
node apps/web/test/f2-audit.mjs --strict
node apps/web/test/f2-browser.mjs --strict
```

L falló en modo estricto por un envío en vez de cero. C falló en modo estricto porque el texto anterior estaba visible. Las comprobaciones posteriores a la primera aserción fallida se contrastaron mediante la salida previa. P se ejecutó en modo diagnóstico con la misma configuración de mise_test aislada del README, después de migrar y antes de retirar el proyecto Compose. La opción estricta de P se añadió después de observar v3 y no se volvió a ejecutar.

```sh
node apps/api/test/f2-audit.mjs
```

P crea usuarios sintéticos y modifica el cursor de uno de ellos. Usar exclusivamente una mise_test nueva y desechable. La sonda importa setup.mjs y exige TEST_DATABASE_URL local. No registra credenciales ni necesita usuarios reales.

## PostgreSQL, seguridad y preparación para Neon

El primer arranque de la auditoría apuntó a un puerto local distinto del publicado por Compose y Prisma falló. Se corrigió la configuración temporal. Se retiraron los contenedores, volúmenes y redes de las pruebas. Docker Desktop quedó detenido.

1. Base vacía PostgreSQL 17. Aplicación de 20261215000000_identity y 20261216000000_sync mediante migrate deploy, seguida de migrate diff con código cero.
2. Segunda base vacía independiente. En la copia temporal se apartó la carpeta de migración F2 durante el primer deploy, se crearon tres usuarios, cuentas y sesiones sintéticas con sus workspaces y membresías del trigger y se repuso F2 antes del segundo deploy. La huella ordenada de los datos unidos antes y después fue idéntica excluyendo la nueva columna. Se observaron tres workspaces, mínimo y máximo de syncCursor iguales a cero. Prisma informó que no había diferencias. El trigger siguió operativo al crear usuarios en P.

La [migración](../apps/api/prisma/migrations/20261216000000_sync/migration.sql) añade un contador bigint, PK por workspace y cursor, PK por workspace y operación, unicidad de agregado y versión, y dos FK con cascada al espacio. actorId es un UUID sin FK, útil para conservar procedencia si se borra el actor, pero su política de retención no está definida. No existen garantías SQL para secuencias contiguas o forma del JSON fuera del servicio.

La lectura usa Repeatable Read. La escritura bloquea el workspace antes de comparar recibos y toma FOR SHARE de membresía. Al incrementar el contador dentro de la misma transacción, un escritor posterior del mismo espacio espera al commit o rollback. La prueba de error de P confirmó rollback. La protección de idempotencia combina workspace, UUID, actor y huella del contenido normalizado. El acceso se comprueba antes del recibo. No se observaron deadlocks y no se excluyen futuros órdenes inversos al introducir operaciones sobre varios espacios. No hay orden global entre workspaces ni se necesita.

El guard toma la identidad de Better Auth, sin aceptar un actor aportado en el lote. El servidor exige Origin exacto en POST y no-store para respuestas. El cliente no persiste credenciales ni tokens en los almacenes de F2. La base mise-access sí guarda identidad, correo, espacio y vencimiento. La sesión puede revocarse sin que lo sepa un dispositivo aislado. El reloj manipulable y la lectura directa de IndexedDB por quien controla el perfil son límites inherentes. Exponer el contenido durante un cambio detectado tarde o continuar enviando tras stop son problemas corregibles.

DATABASE_URL alimenta PrismaPg y DIRECT_URL se reserva para CLI. Las consultas no dependen de estado de sesión SQL entre transacciones. La compatibilidad con un pool transaccional es plausible, no comprobada en Neon. Antes de migrar medir espera del ALTER TABLE, duración del bloqueo por workspace, latencia del lote de 20 y límites del pool en una rama de ensayo autorizada. Verificar respaldo y recuperación antes del cambio remoto. Sin autorización no aplicar nada en Neon.

### Compactación futura

Almacenar un checkpoint por workspace con estado canónico, tombstones y cursor de la misma vista. Publicar una frontera mínima y una generación del protocolo. Conservar eventos posteriores y validar reconstrucción antes de retirar historia. Para cursores previos devolver 410 y reconstruir remote sin tocar drafts ni outbox. Preservar una barrera de versión por ID eliminado para evitar recreaciones tardías. Los recibos tienen una vida distinta de los eventos. Conservar al menos identidad de operación, actor, huella y resultado recuperable durante todo el horizonte de reintentos. Sin una política aprobada de expiración de operaciones no purgar recibos por antigüedad. Vigilar bytes por workspace y tiempo de bootstrap.

## Plan de corrección y decisión

1. Bloquear publicación y F3. Corregir F2-01, F2-03, F2-05 y el fallo seguro de F2-09 en un flujo común de sesión. Exigir las pruebas de transición sin exposición ni envíos residuales.
2. Corregir F2-02 y F2-04 con precondiciones observadas, restauración explícita y aislamiento de errores permanentes. Repetir integración real con dos clientes y acuses perdidos.
3. Separar el fixture, definir formato de protocolo, actualizaciones y contratos de agregados. Limitar el trabajo por turno y validar la recuperación con cola grande.
4. Incorporar las regresiones al CI, ensayar la migración en un entorno representativo autorizado y verificar los navegadores objetivo. Solicitar revisión con evidencia nueva antes de publicar o comenzar F3.

**NO APROBADO.** No autorizar el uso de F2 con cuentas reales mientras permanezcan abiertos el P0 y los P1. La migración local satisfactoria no habilita el despliegue.

---

## Apéndice de estabilización F2.1 · 2026-12-16

La auditoría anterior y sus evidencias permanecen como registro de la versión original. Lo siguiente describe correcciones locales posteriores, pendientes de otra auditoría. Las antiguas sondas con --strict se convirtieron en pruebas obligatorias. Las referencias de línea del informe original no se trasladan al código nuevo.

### Matriz de remediación

Las rutas de esta tabla son relativas a los módulos indicados. L corresponde a [f2-audit del motor](../apps/web/test/f2-audit.mjs), P a [f2-audit de PostgreSQL](../apps/api/test/f2-audit.mjs), C a [f2-browser](../apps/web/test/f2-browser.mjs), E a las suites originales de [API](../apps/api/test/sync.mjs), [almacenamiento](../apps/web/test/sync.test.mjs) y [PWA](../apps/web/test/offline.mjs). Cada estado es una evaluación interna de estabilización.

| ID y prioridad | Estado y causa | Corrección y archivos principales | Regresión y resultado observado | Riesgo residual |
| --- | --- | --- | --- | --- |
| F2-01 P0 | Corregido localmente. La concesión anterior se mostraba antes de identificar la cookie | web/src/access.ts, main.tsx y session.ts separan validación online, acceso offline, confirmación y bloqueo | C cerró el perfil, recuperó el borrador sin red y abrió B con una barrera en access. Ni el estado intermedio ni el observador de DOM mostraron A. Un timeout mantuvo la pantalla neutra | Sin red no se conocen revocaciones externas. El perfil y reloj del dispositivo deben ser confiables |
| F2-02 P1 | Corregido localmente. La versión se releía al guardar | sync/src/store.ts, validation/src/sync.ts y api/src/sync/sync.service.ts conservan EditContext y distinguen create, update, delete y restore | P mantuvo v1 tras el pull de una baja v2. El update no restauró. Restore explícito generó v3. Una segunda edición remota volvió a producir conflicto. L conservó la cadena durante un acuse | Todo formulario futuro debe retener el contexto que abrió |
| F2-03 P1 | Corregido localmente. stop solo retiraba listeners | sync/src/index.ts, web/src/session.ts, sync-panel.tsx, api/src/auth/auth.module.ts y sync.module.ts cancelan la generación y verifican el contexto de la cookie | L canceló en acceso, verificación, bootstrap, push, pull y backoff. Cero pushes tras detener bootstrap, lock liberado incluso al demorar la respuesta. HTTP denegó el contexto de otra sesión. E repitió un commit con respuesta perdida sin duplicar | Cancelar no revierte un commit remoto. Conservar el mismo ID al recuperar |
| F2-04 P1 | Corregido localmente. Datos aceptados que Prisma no podía almacenar | validation/src/sync.ts, sync/src/store.ts y sync.service.ts validan datos, aíslan cabezas y conservan motivo y contenido | L rechazó nulos, sustitutos aislados, texto excesivo y tipo inválido. Un dependiente quedó esperando mientras avanzó otro agregado. Corregir creó otro UUID. P confirmó y repitió lote mixto y verificó rollback ante interrupción | Una envoltura estructuralmente ilegible no admite recibo individual. Se requiere validación específica para cada futuro agregado |
| F2-05 P1 | Corregido localmente. Se trataba 403 como expiración | sync/src/index.ts, web/src/access.ts, main.tsx y sync-panel.tsx separan 401, 403, 404, 426, 429 y 5xx | C observó una sola denegación tras un clic y recarga. L comprobó estados terminales, ausencia de nuevos envíos y clasificación de errores temporales | El cambio de permisos requiere revalidación explícita |
| F2-06 P2 | Corregido localmente. El motor conocía el texto de prueba | validation/src/sync.ts, validation/test/fixtures.mjs, sync/src/store.ts y sync.service.ts introducen registro tipado cerrado por defecto | HTTP rechazó el fixture antes de instalar el registro de pruebas. P procesó dos tipos sintéticos y un par atómico. El build normal no envió operaciones de una entidad desconocida | Cada módulo futuro requiere su propio adaptador, autorización y transacción de dominio |
| F2-07 P2 | Corregido localmente. Lectura completa de la cola por lote | sync/src/store.ts usa índice compuesto, cabezas y seguidores. sync/src/index.ts intercala pull y libera el lock entre turnos. sync-panel.tsx cuenta e informa hasta 20 incidencias | L seleccionó diez lotes de 20 con 2.003 filas. En ejecuciones locales de desarrollo se observaron 3–5 ms frente a 31–35 ms de la auditoría | Microprueba en memoria, no un benchmark móvil. El bootstrap completo y la retención requieren vigilancia |
| F2-08 P2 | Corregido en alcance MVP. Faltaban versiones y rechazo de clientes incompatibles | web/index.html, access.ts, validation/src/sync.ts, sync/src/store.ts, sync.module.ts y PWA con activación controlada | E conservó el pendiente al actualizar el worker y al migrar Dexie. L comprobó VersionError al abrir con versión antigua, operación futura conservada y bloqueo de envío. HTTP devolvió 426 | La prueba de actualización cambia el worker, no acredita toda combinación de releases ni interrupciones de instalación |
| F2-09 P2 | Corregido localmente. Se esperaba una escritura para bloquear la UI | web/src/access.ts, main.tsx y api/src/server.ts separan bloqueo de memoria, marcador de generación, mensaje entre pestañas y cierre vinculado a la sesión | C simuló error de escritura al revocar y cuota agotada al salir. Ambas pestañas ocultaron los datos y la recarga offline siguió bloqueada. Sin Web Locks o IndexedDB se mostró un aviso | No puede garantizarse persistencia ante fallo simultáneo de todos los soportes. Las pruebas inyectan errores, no agotan un disco real |
| F2-10 P3 | Corregido localmente. Los diagnósticos no fallaban en la suite normal | package.json, .github/workflows/ci.yml y pruebas L, P, C, E incluyen las regresiones en comandos oficiales | Las barreras sustituyen demoras para el cambio de identidad y cancelación. Se mantuvieron F0 y F1. Las reproducciones originales detectaron el defecto antes de corregirlo | GitHub Actions de F2.1 pendiente de publicación. Las pruebas de navegador usan una API controlada y las de API usan PostgreSQL real |

### Notas para la siguiente auditoría

- Comprobar el bloqueo de las dos pestañas con perfiles compartidos y OAuth real solo en un entorno autorizado. Repetir el cambio de identidad con la validación retenida y comprobar el historial del DOM.
- Mantener por separado las regresiones de push 503 y del build productivo. El servidor de la prueba PWA devuelve 503 en sync y verifica que el fixture no salga del cliente sin registrar. L fuerza además el fallo concreto de push y exige preservar su UUID.
- El control de versiones no transforma intenciones antiguas de put en restauraciones. El upgrade conserva la operación incompatible y exige una transición revisada si se necesitara recuperar el fixture experimental.
- La guía operativa y las garantías actuales se encuentran en [Arquitectura](ARCHITECTURE.md#estabilización-f21). F2 sigue pendiente de decisión.

### Cierre de las verificaciones locales de F2.1

La suite oficial pasó 35 pruebas Node con PostgreSQL aislado y dos pruebas Chrome. El mismo recorrido de PWA pasó además en WebKit 27.2 y Firefox 162 de Playwright. En Firefox el cambio simulado de conectividad no siempre emitió online. Se comprobó la acción manual y no se certifica reconexión automática en ese motor. La prueba detectó recargas intermitentes tras actualizar el worker. La versión final de web/src/main.tsx escucha la activación nativa y controllerchange, evita recargar dos veces y conserva el aviso. Se repitió con éxito el recorrido final de los tres motores. La prueba de privacidad que reinicia el perfil completo y provoca errores de almacenamiento se ejecutó en Chrome. Sin Safari real, hardware móvil ni CI remoto.
