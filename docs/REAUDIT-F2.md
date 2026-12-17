# Mise · Reauditoría independiente de F2 y F2.1

16 de diciembre de 2026 · **NO APROBADO**

## 1. Resumen ejecutivo

El arranque normal con identidad B demorada ya oculta A. Sin embargo, si el navegador cambia de cuenta después de obtener una respuesta de A y antes de entregarla a la SPA, se llega a mostrar el borrador de A. Lo reproduje en Chrome con Better Auth y PostgreSQL. Otra prueba recuperó una concesión después de un 401 conocido. Una tercera confirmó una sobrescritura sin conflicto. Con Internet disponible y el backend caído, la apertura sigue sin dar acceso local. Bloquear publicación, Neon y F3.

Base 42ea0a3124a17289290fb0135b8ca47355a6fdb9, main, incluidos los ficheros sin seguimiento. Comparación con F1, revisión de las instrucciones raíz, web y API, las cuatro skills de monorepo, autenticación, sincronización y calidad, PRODUCT, ARCHITECTURE, ROADMAP, AUDIT-F2, README, contratos, migraciones, pruebas y CI. Copia desechable sin .env. El informe original conserva su alcance y sus evidencias. Todas las referencias de línea siguientes apuntan al árbol de F2.1 auditado. Los diagnósticos adicionales y sus instrucciones se entregan aparte en Mise-reauditoria.zip. Un diagnóstico que reproduce un defecto puede terminar con código cero.

## 2. Matriz de los diez hallazgos originales

| ID original | Dictamen | Causa, alcance de la regresión y riesgo restante |
| --- | --- | --- |
| F2-01 P0 | PARCIALMENTE RESUELTO | La respuesta demorada de B no muestra A durante el arranque en frío. web/test/f2-browser.mjs 127–165 fija B antes de solicitar acceso. Queda abierta la respuesta antigua ya emitida de A, R1. |
| F2-02 P1 | PARCIALMENTE RESUELTO | api/test/f2-audit.mjs 85–152 conserva v1 ante baja v2, exige restauración expresa a v3 y prueba otro conflicto. Se confunden una versión de borrador y una canónica, R3. |
| F2-03 P1 | RESUELTO | sync/src/index.ts 59–114 y 146–242 aborta la generación y la espera del lock. web/test/f2-audit.mjs 186–265 retiene solicitudes y verificación, detiene y libera, sin nuevos envíos. Verificado el reintento del UUID tras cancelar un commit real. Una petición ya despachada puede terminar. La carrera de presentación R1 es distinta. |
| F2-04 P1 | RESUELTO | validation/src/sync.ts 28–73 y sync/src/store.ts 234–267 aíslan datos inválidos. web/test/f2-audit.mjs 268–312 conserva motivo, dependiente y UUID nuevo al corregir. api/test/f2-audit.mjs 190–234 comprueba lote mixto, repetición y rollback. Las envolturas ilegibles siguen siendo errores del lote. La corrección de dominio usa el motor, aún sin formulario. |
| F2-05 P1 | RESUELTO | web/test/f2-browser.mjs 205–215 registró una sola denegación incluso tras recargar. web/test/f2-audit.mjs 236–265 cubre terminales 401/403/404/426. Los temporales se distinguen y hay hasta seis reintentos internos por ciclo. Eventos o acciones nuevas pueden iniciar otros intentos. |
| F2-06 P2 | RESUELTO | validation/src/sync.ts 8–15 y api/test/auth.test.mjs 98–137 muestran el registro productivo vacío y el rechazo del fixture. El agregado complejo se inyectó sin cambiar el motor. Pendiente la integridad relacional de dominio, sección 8. |
| F2-07 P2 | PARCIALMENTE RESUELTO | Lectura indexada de hasta 20 cabezas, pull intercalado y lock por turno. Selección verificada con 2.003 y 10.002 filas. Persisten snapshot completo, cuota por IP, ausencia de Retry-After y espera de red bajo lock. No se midió drenaje completo en móvil. |
| F2-08 P2 | PARCIALMENTE RESUELTO | Protocolo, downgrade, trabajador interrumpido y dos pestañas sintéticas cubiertos. No hay evidencia de dos releases completas coexistiendo ni de recuperación funcional del put histórico. Riesgo R5. |
| F2-09 P2 | PARCIALMENTE RESUELTO | Bloqueo y propagación en dos pestañas con fallos de IndexedDB correctos. web/test/f2-browser.mjs 216–256 usa 403 para revoke. El 401 de arranque sigue otro camino y falla con un único soporte averiado, R2. |
| F2-10 P3 | PARCIALMENTE RESUELTO | package.json 14–16 y .github/workflows/ci.yml 17–32 incorporan los diagnósticos originales. Siguen verdes con R1–R4. Faltan barreras nuevas, migración poblada y comprobaciones de compatibilidad en CI. |

Las rutas web y api de la matriz parten de apps. Las de sync y validation parten de packages. RESUELTO se limita a la causa original y a los escenarios indicados.

## 3. Nuevos hallazgos y variantes bloqueantes

### R1 · P0 · Una respuesta anterior desbloquea la cuenta equivocada

En apps/web/src/access.ts 45–53 y 78–108 se compara un marcador local. Si la cookie cambia sin que haya cambiado aún ese marcador, la respuesta anterior sigue siendo elegible. apps/web/src/main.tsx 120–130 y 225–245 monta la vista antes de que packages/sync/src/index.ts 77–83 contraste la nueva sesión. apps/web/src/auth-form.tsx 30–58 no invalida el acceso global antes de las operaciones de autenticación.

**Evidencia** — apps/api/test/real.mjs 58–77 del anexo. Una SPA real en Chrome, sin worker en este ensayo, cookie HttpOnly de Better Auth y base PostgreSQL local. Se sembró un conflicto sintético y se retuvo la respuesta HTTP ya emitida para Ana. Se registró a Luis por la API en el mismo contexto de navegador y se comprobó su identidad con otra lectura. Se liberó la respuesta de Ana y se retuvo la siguiente, ya de Luis. MutationObserver registró Private-A y el texto era visible. Tras liberar B hubo cero coincidencias. El cierre online posterior dejó access en 401. Es una transición de cookie real controlada por la prueba, no un recorrido OAuth ni un cambio ordinario con logout previo. La variante con servidor simulado y segundo access sin respuesta también mostró el borrador.

**Cierre exigido** — Coordinar antes de iniciar cualquier cambio de autenticación, incluyendo retorno OAuth y otras pestañas. Invalidar generaciones previas y serializar cambios propios con la validación. No publicar una respuesta de una generación reemplazada. Para cambios externos sin señal de continuidad fiable, exigir desbloqueo explícito o aislar perfiles. Una consulta adicional por sí sola desplaza la carrera. Repetir con la segunda respuesta retenida, fallida y sin red. Exigir cero contenido de A en el DOM durante B y cero pushes aceptados fuera de contexto.

### R2 · P1 · Reapertura tras conocer una revocación

apps/web/src/session.ts 49–61 llama a onGuest. En apps/web/src/access.ts 78–85 la escritura signed-out precede al borrado de active. Si lanza una excepción, se omite el borrado y tampoco se ejecuta la ruta independiente de invalidate de las líneas 25–35. Al reabrir offline, las líneas 73–76 aceptan el marcador y la autorización antiguos.

**Evidencia** — apps/web/test/session-check.mjs 178–184. Con IndexedDB real operativo, API sintética en 401 y QuotaExceededError inyectado solo en la escritura de signed-out, la pantalla mostró el aviso de cuota. Sin red, al recargar apareció «Hola, Luis». Se repitió denegando todas las escrituras de esa clave. Reapareció la cuenta y el paso posterior que esperaba sincronización agotó 6 s con el fallo aún activo. No se llenó físicamente el disco. No equivale a una revocación desconocida sin red.

**Cierre exigido** — En el primer 401 bloquear memoria y comunicar a las pestañas. Intentar ambos medios de invalidación aunque uno falle. Mantener el bloqueo al reiniciar con cualquiera de los dos medios sano. Probar errores de lectura, escritura y borrado por separado sin borrar datos de trabajo.

### R3 · P1 · Una edición obsoleta sustituye una resolución explícita

packages/sync/src/store.ts 23–29, 124–183 y 192–231. El contexto de edición conserva un número de versión, pero pierde el identificador y la procedencia del borrador. La comprobación de draftId protege resolve y no el posterior write. El servidor compara baseVersion en apps/api/src/sync/sync.service.ts 165–195.

**Evidencia** — apps/api/test/check.mjs 96–110. Desde v1 se creó un borrador v2 y se abrió un segundo editor sobre él. Otra operación confirmó una v2 diferente con nombre other. El primer conflicto se resolvió aceptando la versión del servidor. El editor obsoleto cambió las porciones y se guardó sin haber visto other. PostgreSQL confirmó v3 con nombre sample, pasos 3 y 1 y un solo ingrediente. Cola final cero. El evento anterior permanece en la historia, pero la resolución del usuario desapareció del estado vigente sin advertencia.

**Cierre exigido** — Distinguir la revisión local de la versión confirmada. Comparar dentro de la transacción de guardado la procedencia y revisión observadas con la base y el borrador actuales. Permitir una transición por acuse únicamente si confirma la misma intención. Conservar la edición divergente y ofrecer conflicto. Probar aceptación remota, rebase, borrado y restauración desde dos editores.

### R4 · P1 · Arranque bloqueado mientras el backend esté inaccesible

apps/web/src/access.ts 71–88, session.ts 15–19 y 63–65, main.tsx 171–176 y 264–278. La política de pantalla neutra autorizada se cumple. El objetivo de trabajo local con Internet disponible y backend caído queda incumplido. El timeout termina la petición, no la dependencia de una respuesta válida.

**Evidencia** — El ensayo oficial sin respuesta mostró reintento a los 12.367 ms y se recuperó manualmente. Con concesión vigente, cuatro recargas 502, 503, 504 y 503 devolvieron en Chrome online verdadero, ausencia de encabezado privado y botón Reintentar. Reabrir realmente sin red recuperó la cuenta. Al volver la red se exige validación. Un fallo de sync dentro de una cuenta ya validada conserva el estado local. Se simuló una demora y una caída, no se midió Render o Neon.

**Decisión pendiente** — Mantener neutra la vista ambigua. Para entrar localmente sin depender de la API, considerar una acción explícita de desbloqueo vinculada a la cuenta y al dispositivo con verificación local independiente, caducidad vigente y ausencia de bloqueo. Alternativamente mantener la política actual y aceptar formalmente la restricción de disponibilidad, revisando el requisito antes de aprobar. Desconectar la red de forma manual es una contingencia, no una solución al requisito. Nunca interpretar un timeout, 5xx o navigator.onLine como prueba de identidad.

### R5 · P2 · Recuperación incompleta de intenciones antiguas

packages/sync/src/store.ts 89–105 solo marca incompatible si la cabeza antigua está pending. Un conflicto o rechazo antiguo conserva su estado. apps/web/src/sync-panel.tsx 164–201 ofrece resolución salvo para incompatible. En formatos antiguos sin draftId o entity, resolve puede rechazar por revisión o validación. El mensaje genérico puede inducir a reintentar sin salida útil. Riesgo por inspección, sin demostrar pérdida ni existencia de estos datos en producción. Clasificar también estados heredados no interpretables, dar instrucciones explícitas y probar la cadena completa antes de publicar una recuperación.

## 4. Evidencia de versiones, rendimiento y compatibilidad

- apps/web/index.html 5, packages/validation/src/sync.ts 2–23, apps/api/src/sync/sync.module.ts 56–66 y packages/sync/src/store.ts 73–105. Frontend 2.1, protocolo 2, operación 1 y Dexie 3. HTTP sin versión devolvió 426. Contexto de otra sesión devolvió 401. El cliente contra access sintético sin protocol ni context pidió actualizar. No se ejecutó una API histórica completa. El contrato F1 carecía de access y un 404 se presenta como espacio ausente.
- En Chrome se interrumpió la instalación introduciendo un recurso ausente en el precache de una revisión de prueba. El worker nuevo pasó a redundant y el anterior quedó activated. La recarga offline conservó el pendiente. Dos pestañas terminaron en la revisión HTML 3 con un pendiente cada una en la misma base. Se modificó la respuesta del servidor de pruebas, sin recompilar otra aplicación. Ver apps/web/test/worker-check.mjs 55–59 y 145–164 del anexo.
- En otra prueba una pestaña sintética mantuvo IndexedDB con el esquema anterior y un put. Recibió versionchange y cerró la conexión. F2.1 conservó el dato y un pendiente, sin pushes. El intento de downgrade a la versión nativa 20 de Dexie 2 devolvió VersionError. No se certifica la convivencia indefinida de dos builds ni el caso de una pestaña que no coopere.
- La lectura de packages/sync/src/store.ts 238–242 usa [state+seq] y limit(20). La confirmación promueve al seguidor en 310–318. Se midieron diez selecciones en 5 ms con 2.003 filas y 2,65 ms con 10.002 filas, 5.000 rechazadas y 4.980 en espera sintéticas, 20 pendientes y un conflicto real con seguidor. Los datos de espera de carga son sintéticos, las cadenas reales se ensayaron aparte. Son muestras independientes de fake-indexeddb, sin comparación estadística. No acreditan coste total de drenaje ni memoria móvil.
- El snapshot completo sigue en apps/api/src/sync/sync.service.ts 67–75. El límite de 180 por minuto por dirección de socket en apps/api/src/server.ts 31–43 se comparte tras un proxy. El cliente espera 12 s y la transacción de push admite 30 s. Medir colas prolongadas y contención antes de escalar.

## 5. Resultados reales de calidad

Node 24.14.0, pnpm 11.21.0, PostgreSQL 17 en loopback y macOS. El árbol revisado se copió antes de agregar sondas. Las pruebas adicionales quedaron fuera de los comandos oficiales.

| Verificación | Resultado |
| --- | --- |
| pnpm install --frozen-lockfile | Correcto. Generación Prisma 7.10.1 |
| pnpm format:check, pnpm lint, pnpm typecheck | Correctos |
| pnpm build | Correcto. Vite avisó de un chunk de 683,41 kB minificado |
| pnpm audit | Sin avisos conocidos en la ejecución |
| git diff --check | Correcto en el árbol original. Por diseño no incluye archivos sin seguimiento |
| pnpm test | 35/35 con base migrada desde cero y 35/35 desde F1 poblada, cero omitidas |
| pnpm test:offline | 2/2 en Google Chrome 159.0.8154.59, motor Chromium |
| Recorrido adicional PWA | 1/1 WebKit 27.2 y 1/1 Firefox 162 con recuperación manual |
| Diagnósticos propios | Exposición, reapertura y sobrescritura reproducidas. Falló la expectativa de reconexión automática en Firefox y se agotó la espera de resincronización con la cuota continuamente bloqueada |

Son 37 pruebas oficiales contando una sola vez cada caso. Se ejecutaron 74 casos satisfactorios contando la segunda base y las dos repeticiones en otros motores, sin sumar las sondas propias ni las tentativas fallidas. Firefox no arrancó inicialmente por el perfil. Se repitió con directorio personal y perfil temporales independientes. Una primera generación vacía de la variante automática se descartó y se volvió a ejecutar con instrumentación efectiva.

En Firefox, apps/web/test/offline.mjs 78–87 y 144–147 usa clic explícito. En la variante instrumentada, tras navegación offline y setOffline(false), navigator.onLine dio true sin evento online registrado. Sin pulsar el botón no apareció el estado esperado de sync 503 en 6,5 s. Es compatible con una limitación de automatización o del motor. No permite imputarla a todos los usuarios de Firefox. Conservar la acción manual, medir focus y pageshow al volver al primer plano y probar red real sin polling permanente. Sin Safari real, iOS ni Android físicos.

## 6. Privacidad y seguridad

El guard usa la cookie y deriva el contexto en apps/api/src/auth/auth.module.ts 97–115. La ruta de Better Auth precede al parser JSON en apps/api/src/server.ts 44–72, acorde con la [integración Express](https://better-auth.com/docs/integrations/express). Se probaron Origin, sesión, autenticación sintética, pertenencia, aislamiento, límites, logout online y offline, expiración, permisos y revocación. La prueba OAuth cubre inicio y configuración de callback, no consentimiento real. El contexto no concede acceso por sí solo. No se observó una escritura aceptada bajo otra identidad. La cancelación en vuelo y el rechazo de un contexto distinto se ensayaron por separado. El registro productivo vacío impide demostrar una mutación de producto real de extremo a extremo.

La separación de bases por cuenta y espacio funciona. La generación no demuestra por sí sola qué cookie tiene ahora el navegador. R1 y R2 son defectos corregibles. La revocación externa todavía desconocida sin red, el reloj del dispositivo, la expulsión del almacenamiento y el acceso directo al perfil sin cifrar son límites inherentes del diseño actual. No usar perfiles compartidos como frontera de seguridad.

## 7. Disponibilidad offline-first

La SPA y los recursos permiten recarga offline. IndexedDB real conservó el conflicto de A tras reiniciar el perfil. Se verificaron rollback de escritura local, bloqueo entre pestañas, falta de Web Locks o IndexedDB y exclusión de la API de Cache Storage. La concesión vigente se conserva durante una indisponibilidad temporal. La recuperación con API inaccesible y navegador online queda bloqueada en R4. La incertidumbre sobre la cookie impide una apertura automática segura. La prioridad de privacidad autorizada permanece intacta.

## 8. Preparación para F3

La prueba apps/api/test/check.mjs 73–110 del anexo registró en memoria un agregado sample con UUID en la envoltura, nombre, categorías, porciones positivas, ingredientes con UUID y cantidades, pasos ordenados y versiones del motor. Rechazó porciones cero antes de encolar. Cerró y reabrió Dexie simulado. Se confirmó la creación mediante una sola operación PostgreSQL. Se canceló el cliente con barrera posterior al commit y anterior al acuse. El reintento mantuvo el UUID, dejó un evento y vació la cola. Lectura y escritura de otro propietario devolvieron 404.

Se modificó una cantidad, se quitó un ingrediente y un paso y se reordenaron los pasos. Hubo conflicto con una segunda intención remota. El estado compuesto se guardó como una unidad, pero la ruta obsoleta de R3 también reemplazó la elección remota. Las pruebas originales verifican ediciones mientras se procesa un acuse, overlays durante pull, tombstones, conflictos sucesivos, reutilización de identificador y rollback. El segundo escritor fue una operación independiente contra el servicio, no dos instalaciones físicas.

**Conclusión** — El transporte puede representar la receta como documento atómico. El adaptador actual solo aporta schema y canWrite. No demuestra que todos los UUID de catálogo pertenezcan al workspace ni persiste tablas relacionales. F3 deberá poder validar referencias y escribir hijos, evento y recibo en la misma transacción del servidor. Eso requiere una extensión del servicio que hoy escribe JSON directamente en sync.service.ts 144–198. No hay evidencia para prometer que bastará registrar un esquema. No se implementó el dominio de recetas. F3 queda bloqueada.

## 9. PostgreSQL y procedimiento futuro para Neon

Dos proyectos Compose distintos, bases mise_test en 127.0.0.1 y puertos diferentes. Desde cero se aplicaron ambas migraciones. Desde F1 se crearon cinco usuarios, cinco sesiones, cinco cuentas y sus espacios y membresías mediante trigger. La huella MD5 ordenada de las filas relacionadas, excluyendo la columna nueva, fue 3cfa920e6bccad1c57afff0874cc84fc antes y después. Cinco espacios, mínimo y máximo de syncCursor cero. Siete claves foráneas validadas en public. Prisma migrate diff sin diferencias en ambos casos. No se probaron borrados destructivos de usuarios reales.

| Migración | SHA-256 observado y registrado por Prisma |
| --- | --- |
| 20261215000000_identity | 081a0eb14348397bd13d456a64b24df4c784ffcb35684565bac71e3315b822d6 |
| 20261216000000_sync | 47d5a4046e0ae1e74b0d973be0538160bde326f3f11c093a91dcbbfff2e6589e |

F1 coincide con 42ea0a3. F2 sigue sin seguimiento en Git. Se verificó la identidad de su fichero con el aplicado en la prueba, sin un hash histórico independiente para demostrar igualdad con toda versión anterior. Ninguna migración se editó.

SyncService 60–101 usa Repeatable Read y 103–119 serializa por workspace con FOR UPDATE y FOR SHARE sobre membresía. Los recibos comparan actor y huella. Las suites probaron carreras sobre una misma versión, páginas ordenadas, reconstrucción de snapshot con cola, cursores inválidos y mayores a la precisión segura de JavaScript, repeticiones y rollback. El contador pertenece a la transacción. El esquema añade dos FK al workspace y unicidad de versión. actorId no tiene FK y queda pendiente definir retención. No se observó dependencia de estado SQL entre transacciones. El diseño es compatible en principio con el [pool transaccional de Neon](https://neon.com/docs/connect/connection-pooling). No se probó el pool remoto.

### Procedimiento propuesto, sin ejecutar en Neon

1. Tras resolver los bloqueantes y recibir autorización específica, identificar proyecto, rama, base y rol. Verificar TLS y coincidencia entre DATABASE_URL agrupada de ejecución y DIRECT_URL directa de CLI. No mostrar cadenas, tokens ni filas privadas. Excluir NODE_ENV=test y TEST_DATABASE_URL de la sesión remota.
2. Confirmar respaldo recuperable y ensayar restauración y migración en una rama aislada autorizada. Registrar versión de PostgreSQL, métricas del pool, tráfico, bloqueos y tiempos. Definir ventana de baja actividad, presupuesto de espera y criterio de aborto antes del ALTER TABLE.
3. Revisar prisma migrate status, _prisma_migrations, checksums, trigger user_workspace, claves e índices, huellas y conteos de F1. Comparar el esquema con el esperado de F1. Exigir solo identity aplicada y sync como única pendiente. Detener ante drift, historial fallido o diferencias inesperadas. [Prisma documenta que migrate deploy no detecta drift](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production).
4. Con el artefacto revisado y aprobación para el destino exacto, ejecutar una única vez pnpm db:migrate por la conexión directa bajo exclusión de otros migradores. Nunca usar reset, db push ni migrate dev en ese destino. No desplegar F2 antes de validar el esquema.
5. Repetir status, diff contra el esquema final y checksums. Verificar los datos F1, trigger, cinco FK previas y dos nuevas, índices válidos, cursores iniciales en cero antes del tráfico y tablas sync vacías. Ensayar la lectura por el pool. Probar escrituras sintéticas y rollback en la rama de ensayo. No introducir fixtures en la base principal.
6. Si falla, mantener F1 y detener escrituras F2. Inspeccionar estado parcial y registros sin secretos. Elegir reparación hacia adelante revisada o recuperación en rama restaurada con reconciliación de cambios posteriores. No borrar tablas ni marcar migraciones resueltas a ciegas. Requerir aprobación separada para recuperación destructiva. Tras verificación, publicar servidor compatible antes que la SPA, observar errores y latencia.

## 10. Riesgos residuales y CI

El workflow crea una contraseña aleatoria, fija mise_test y sustituye las URL por loopback en el paso de PostgreSQL. apps/api/test/setup.mjs y src/database/test-url.ts validan el destino. Las pruebas PWA sirven respuestas locales, sin credenciales reales. El workflow no necesita Neon. No se ejecutó GitHub Actions remoto. Conviene exigir el ensayo F1 poblado, diff, audit y regresiones negativas nuevas, además de fijar la disponibilidad del navegador en el runner. Conservar observabilidad sin registrar contenido privado.

## 11. Límites aceptables del MVP

Con recuperación manual demostrada puede admitirse la incertidumbre de Firefox bajo automatización. También el snapshot completo con volúmenes controlados y vigilancia, la necesidad de navegador compatible, y la revocación externa desconocida hasta reconectar o expirar. No son aceptables la exposición observada, reabrir después de una denegación conocida, la sobrescritura silenciosa ni el incumplimiento de disponibilidad sin decisión expresa.

## 12. Procedimiento de cierre

1. Convertir las sondas en regresiones negativas que fallen en el árbol actual. Corregir R1 y R2 y repetir con dos cuentas, dos pestañas y fallos independientes.
2. Resolver R3 comprobando identidad de la revisión. Probar también dos formularios, acuse concurrente y decisión explícita sobre toda la cadena.
3. Acordar la política de R4 antes de alterar el acceso. Preservar la pantalla neutra ante identidad ambigua. Completar la recuperación de R5 y documentar las excepciones admisibles.
4. Repetir todas las puertas locales, las dos migraciones, el recorrido de navegador y una revisión independiente. Solicitar autorización de publicación solo con evidencia de cierre de los bloqueantes. Verificar CI verde del SHA publicado y la aceptación funcional.
5. Tramitar por separado la migración de Neon. No declarar F2 cerrada ni iniciar F3 sin aprobación.

## 13. Veredicto final

**NO APROBADO.** Seis hallazgos originales parcialmente resueltos y cuatro resueltos. Un P0, tres P1 y un P2 en las variantes documentadas. Sin cambios productivos, commits, push, despliegue, migraciones remotas ni inicio de F3. Se retiraron los dos proyectos Compose con redes y volúmenes, se verificó el inventario vacío para ambos, se detuvo Docker Desktop y se eliminó la copia temporal.

---

## Anexo de ingeniería F2.2 · 16 de diciembre de 2026

La reauditoría anterior corresponde a F2.1 y conserva su veredicto. Esta matriz describe correcciones locales pendientes de revisión independiente. La decisión de producto sobre R4 sustituye la propuesta de desbloqueo manual de la sección 3. Véase [Arquitectura F2.2](ARCHITECTURE.md#estabilización-f22).

### Regresiones incorporadas

| Caso | Causa y cambio | Evidencia reproducible |
| --- | --- | --- |
| R1 · P0 | La generación local sobrevivía a otra cookie de sesión. El plugin rota un marcador público y la SPA invalida generaciones antes del login, contrasta la respuesta y cancela el contexto anterior. | [Prueba real](../apps/web/test/identity.test.mjs) adaptada de real.mjs. Chrome, Better Auth y PostgreSQL. Retiene A, registra B directamente, libera A y retiene B. MutationObserver sin reaparición de A y cero pushes. Con concesión vigente A se ve mientras sigue autorizada, queda oculta antes de liberar su respuesta y permanece oculta al fallar B con 503. Incluye salida e ingreso en dos pestañas. |
| R2 · P1 | El fallo al marcar el 401 impedía borrar la concesión. Se intenta cada soporte independientemente y se notifica a las pestañas. | [Prueba de perfil](../apps/web/test/f2-browser.mjs) basada en session-check y fullquota. Fallos inyectados de lectura y escritura local, borrado IndexedDB y combinación. Verifica la ausencia de active tras el 401 inicial, bloqueo al reiniciar offline, cuota en logout y conservación del trabajo. |
| R3 · P1 | Dos intenciones compartían el número de versión. Se comprueba la revisión observada y se archiva la edición divergente sin enviarla. | [Agregado experimental](../apps/api/test/f2-audit.mjs) adaptado de check.mjs. El servidor conserva other v2, sin v3 ni pendientes residuales. La copia local retiene porciones, ingredientes y pasos. [Motor](../apps/web/test/f2-audit.mjs) comprueba rebase, baja, restauración, acuse y dos editores. |
| R4 · P1 | Se esperaba la red siempre que el navegador indicaba conexión. La concesión vigente y coincidente abre el ámbito local antes de esperar a la API. | Perfil Chrome online con 502, 503, 504 y solicitud detenida hasta el timeout. El motor lee y escribe durante la espera y reenvía el mismo UUID al recuperar acceso. La [PWA](../apps/web/test/offline.mjs) conserva pendientes al actualizar y bloquea por salida, expiración o revocación. Fallos simulados en loopback, sin medir proveedores reales. |
| R5 · P2 | Solo se reconocían cabezas pendientes antiguas. Dexie v4 inspecciona toda la cadena, conserva el original y bloquea las incompatibles. | [Migración](../apps/web/test/sync.test.mjs) con put pendiente, conflicto y rechazo, cada uno con un seguidor. Conserva el cursor, rechaza la resolución y la reconstrucción inválida, y archiva la cadena al reconstruir explícitamente con adaptador de prueba. Sin adaptador de producción la operación permanece incompatible. |

### Estado de los diez hallazgos originales

| ID | Evaluación interna de F2.2 | Riesgo o alcance |
| --- | --- | --- |
| F2-01 | Corregido localmente con R1 y R4 | Depende del marcador en las rutas de autenticación. No acredita manipulación privilegiada del perfil. |
| F2-02 | Corregido localmente con R3 | Cada formulario futuro deberá conservar el contexto de edición original. |
| F2-03 | Regresión superada con R1 | Cancelar una petición no revierte un commit ya enviado. |
| F2-04 | Regresión superada con R5 | La validación de dominio dependerá de cada adaptador. |
| F2-05 | Regresión superada con R2 y R4 | La conectividad solo afecta al envío. La denegación bloquea el ámbito. |
| F2-06 | Regresión superada con R3 | El agregado experimental vive solo en pruebas. La integridad relacional de F3 sigue por diseñar. |
| F2-07 | Parcial, aceptable para revisión del MVP | Selección indexada y turnos acotados. R5 recorre la cola al migrar. Sin certificación de volumen móvil o compactación. |
| F2-08 | Corregido en el alcance probado con R5 | Esquema v4, protocolo 2 y actualización de PWA. Falta certificar coexistencia de versiones publicadas y todas las interrupciones. |
| F2-09 | Corregido localmente con R1 y R2 | Si todos los soportes fallan no se garantiza persistencia del veto. |
| F2-10 | Regresiones R1–R5 en comandos oficiales | La prueba real requiere TEST_DATABASE_URL y Chrome. El ensayo poblado de migración es local. CI remoto pendiente. |

La implementación está lista para revisión independiente. F2 permanece abierta. No iniciar F3, publicar ni migrar Neon sin la autorización correspondiente.
