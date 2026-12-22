# VERIFY-F8.1D · Verificación local independiente

## 1. Dictamen

**NO APROBADO.** Mantener abierta F8.1 y no autorizar todavía F8.2A. El corte de protocolo, el diálogo y las defensas del motor superaron los casos indicados. La actualización de la PWA puede hacer perder una edición aun después de cancelar la salida. También puede sustituir un worker operativo por otro sin arranque offline. Ambos casos se reprodujeron sin modificar el código de los dos clientes.

| ID | Gravedad | Resultado | Bloquea F8.2A / producción |
|---|---|---|---|
| V81D-01 | P1 | Transición insegura con editor histórico | Sí / sí |
| V81D-02 | P2 | Pérdida persistente del arranque offline al faltar el guard | Por sí solo no / sí |
| V81D-03 | P2 | Esperas de prueba que pueden resolverse en falso | No / no por sí solo |

Ningún P0 observado. El texto perdido en V81D-01 aún no se había guardado. No constaté desaparición de operaciones persistidas ni escritura de cocina con protocolo retirado.

Uso **D** para observación directa con artefactos originales, **T** para instrumentación o fixtures temporales, **P** para ejecución propia de pruebas permanentes, **L** para lectura e **I** para inferencias. Los informes anteriores sirvieron para seleccionar casos.

## 2. Árbol y entorno

Rama feature/f8-shared-kitchen. HEAD local 4fde38e2855bc1014acf24ff44650ae7f7755342, árbol 07f46c581d846ae9e28cd4d391b2bbffa47b03b7. git show confirma F8.0.1, solo documentación sobre dae825e. El paquete histórico se obtuvo con git archive de ese commit y se comprobó protocol 2 en ejecución. No se consultó procedencia remota. La copia actual incluye 181 rutas, 45 modificadas y 24 nuevas sin seguimiento. El apéndice enumera el delta. Sin cambios preparados. SHA-256 del índice listado con git ls-files --stage, 5e2467469a943215d8c1d1a4f85050f77b77649de526fd59704fbafcf9e664a6.

Reproducción desde la raíz, excluyendo el propio entregable. El resultado del manifiesto es 978b094fc06a1ba66f035b748d6816cb8c1f5c1a7e0e75573c2c9a69961ef74e. Las rutas de esta muestra no contienen espacios.

```sh
git ls-files -co --exclude-standard | grep -vxF docs/VERIFY-F8.1D.md | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
```

macOS arm64, Node 24.14.0 de nvm, pnpm 11.21.0 directo, Prisma 7.10.1, Chrome 159.0.8154.113, Playwright Core 1.66.0, PostgreSQL 17.12. Chrome difiere del .110 anterior. Se procesaron los documentos requeridos y se contrastaron los pasajes sobre aislamiento, colas, ediciones, impresión, compras y publicación de F2–F8.1D. Instrucciones raíz, API y web y seis skills del repositorio. Se respetó la excepción expresa sobre ROADMAP.

## 3. Aislamiento y precondiciones

- Antes de pnpm se inspeccionaron binarios, versiones en disco, store v11, motores, Playwright y Chrome. HOME y TMPDIR temporales, env -i, PATH controlado, sin Corepack intermediario, sin copiar ignorados. Se clonaron store, cachés locales de metadatos y Prisma. Sin .env privados. Un único PostgreSQL efímero, datos artificiales, OAuth y proxy simulados.
- PNPM_CONFIG_OFFLINE=true, PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false, PNPM_CONFIG_PM_ON_FAIL=error, actualización desactivada, COREPACK_ENABLE_NETWORK=0, sin autoinstalación Prisma, CHECKPOINT_DISABLE=1, sin descarga Playwright, mirrors de descarga a loopback inservible. La lista efectiva de pnpm confirmó offline, pmOnFail, storeDir, updateNotifier y verifyDepsBeforeRun. No se atribuye aislamiento a esas variables por sí solas.
- El sandbox inicial rechazó bind local, socket Docker y anidación de sandbox-exec. Se mantuvo durante las instalaciones. Para las ejecuciones locales se aplicó un perfil Seatbelt independiente con deny network*, entrada y salida IP localhost, socket Unix de Docker y, tras el fallo inicial, sockets Unix del temporal del usuario para Chrome. Sin salida IP externa autorizada a esos procesos. El daemon Docker queda fuera del perfil. No hubo captura de paquetes ni auditoría del tráfico de otros procesos del equipo.
- Imagen local postgres:17-alpine, sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325, docker run --pull=never --rm, tmpfs en datos, puerto 127.0.0.1:55671. Antes de migrar se comprobó igualdad de DATABASE_URL, DIRECT_URL y TEST_DATABASE_URL con la misma URL sintética sin parámetros, mapeo Docker, mise_test, f8synthetic y versión mayor 17 por SQL. El script de escenarios también valida el destino.
- Dos instalaciones incompletas por ERR_PNPM_NO_OFFLINE_META de @apideck/better-ajv-errors, incluso tras copiar metadata-full. Se apartaron los módulos incompletos. Con metadata local y PNPM_CONFIG_MINIMUM_RELEASE_AGE=0 solo para instalación, ambos árboles completaron pnpm install --offline --frozen-lockfile --ignore-scripts, 672 reutilizados, 672 añadidos, **0 descargados** cada uno. Se omitió la consulta de antigüedad, sin alterar lockfile ni configuración del proyecto. El postinstall de generación se ejecutó por medio de build después de ambas instalaciones. Ningún script de proyecto ejecutado con instalación incompleta.

## 4. F81-T1 y superficie privada

**Verificado localmente.** L, apps/api/src/workspaces/protocol.ts:9–15 compara el valor recibido con la representación exacta de 3 después de SessionGuard. Registro de rutas en workspaces.module.ts:37–79 y sync/sync.module.ts:59–151. packages/validation/src/index.ts:56–63 y sync.ts:101–123 exigen el contrato compartido. El descubrimiento devuelve identidad, contexto y cocina activa sin pedir un alta desconocida. GET de lista, personal e id se retiran. Bootstrap y pull leen, push muta. No encontré otro controlador de datos de cocina.

GET /api/me devuelve identidad de sesión, providers configuración pública, health estado, documentación metadatos. Better Auth se limita por método y ruta en apps/api/src/server.ts:12–115. En producción quedan salida, inicio social y callback. api/gateway.js:10–59 reconstruye la ruta, retira __misePath, copia solo cabeceras admitidas y fija proxy e IP. Ningún parámetro de usuario sustituye la sesión. Los adaptadores de recetas, planes y compras se alcanzan tras resolver el alcance. El importador local toma el propietario de la base, exige cocina activa OWNER y usa el alta resuelta al escribir (import/run.ts:53–55,208). P rechazó preview y aplicación sobre la suspendida. No es una interfaz HTTP.

## 5. V81C-01

**Verificado para suspensión sintética.** L, apps/web/src/main.tsx:267–317 cierra el diálogo antes de retirar el host. Comprueba intento, señal, publicación, autorización y conexión del disparador antes de enfocar si el foco está libre. P, kitchen-profile.test.mjs:13–59, tres ciclos, dos offline. Contadores de dialog abierto, :modal y shell de [1,1,1] a [0,0,0] y [0,0,1]. Texto intacto, avatar, Enter, Tab dentro del modal, Escape y reapertura sin errores. P de integridad y publicación cubren logout, vencimiento, generación y respuestas retenidas en escenarios separados.

D adicional con formulario «Edición» y previsualización JSON de un ingrediente. Tras pagehide/pageshow persistidos sintéticos offline hubo cero modales y foco en avatar. Reabrir conservó «Confirmar importación». Cancelar dejó cero pendientes. No apareció una importación automática. P de navegación real con bfcache habilitado dio persisted=false, masked y motivos de no-store con y sin petición JS. Sin relajar protecciones. No equivale a restauración física.

## 6–7. Motor, consentimiento y carrera

L, packages/sync/src/store.ts:369–439,592–630 y index.ts:72–181. La revisión compara en transacción la cola completa ordenada, contexto, generación, alcance y versiones de filas afectadas incluidas dependencias. La confirmación comprueba vigencia antes y después del diálogo y vuelve a comprobarla en la transacción. La publicación OWNER usa el mismo Web Lock que el motor (apps/web/src/access.ts:137–174). Resume puede liberar la marca durante access. No hay exclusión global entre cookie, pestañas y servidor.

1. El motor recuerda si entró con review. Si al volver ya no está, cede el lock y vuelve a pedir access antes de construir un lote. Si falta cursor, bootstrap puede detectar antes el cambio.
2. Al terminar un lote OWNER no vacío relee owner y review juntos y comprueba señal y vigencia. Ante discrepancia se interrumpe. Una revisión presente impide enviar. La última barrera es resolveActive y requireScope dentro de la transacción. Se vuelven a consultar sesión, cocina y altas con bloqueos (active.ts:14–96, sync.service.ts:62–64,125–126).

**T reproducible.** Empaquetar packages/sync/dist/index.js con Vite en modo biblioteca IIFE, exponer Engine y LocalStore en un documento vacío del origen local de recipe-fixture. Chrome, locks, IndexedDB, sesión y servidor reales. Crear ingrediente con store.write, asignar owner y review vigentes. Retener en Requester la primera respuesta de access ya leída. Ejecutar resume(await review()), insertar y retirar MEMBER del usuario en otra cocina mediante Prisma, esperar 0–34 ms aleatorios y devolver aquella respuesta. Repetir con base nueva por caso. Para la serie caliente aplicar antes la página de bootstrap con applyPage(page,true). Observar request del navegador, envolver push y pushInTransaction del servicio y contar eventos y recibos desde otra conexión. El contador de transacción registra entrada en el callback, el commit se contrasta con retorno del servicio y persistencia. Se usó fetch propio en la sonda, sin sustituir el protocolo de servidor.

| Caso | access | Lógica / fetch / navegador / servicio / callback | Autorización y respuesta | Δ eventos / recibos | Cola / review final |
|---|---:|---|---|---|---|
| Sin cursor, 20/20 | 1 | 0/0/0/0/0 | bootstrap 409 | 0/0 | 1 íntegra / ausente |
| Cursor preparado, 20/20 | 2 | 0/0/0/0/0 | cambio detectado, 401 local | 0/0 | 1 íntegra / ausente |
| owner sustituido al devolver batch | 1 | 0/0/0/0/0 | 401 local | 0/0 | 1 / ausente |
| review al devolver batch | 1 | 0/0/0/0/0 | parada local | 0/0 | 1 / presente |
| Rotación remota dentro del transporte antes de fetch | 1 | 1/1/1/1/1 | HTTP 409 sin commit | 0/0 | 1 / ausente |
| Vigente | 1 | 1/1/1/1/1 | 200 y acuse aplicado | 1/1 | 0 / ausente |
| AbortController al recibir 200 | 1 | 1/1/1/1/1 | commit, AbortError antes de aplicar | 1/1 | 1 / ausente |
| Sin reinicio tras consentimiento, caliente | 1 | 1/1/1/1/1 | alta obsoleta, 409 | 0/0 | 1 / ausente |
| Sin segunda lectura, owner local artificialmente cambiado | 1 | 1/1/1/1/1 | alta aún válida en servidor, 200 | 1/1 | 0 / ausente |

Las dos últimas filas desactivan por separado una condición en la carga temporal de Vite. No son un árbol F8.1C ni defectos del build vigente. La primera serie fría tampoco aislaba la primera defensa al desactivarla. El 409 del bootstrap lo impedía. La serie caliente reproduce la emisión evitable. No atribuyo el incidente anterior a esa secuencia exacta. Un aborto tras recibir 200 prueba precisamente que abortar no descarta commit.

| Ventanas solicitadas | Grado de comprobación |
|---|---|
| 1–5 | T 1–2, P revisión retenida y nueva generación, T aparición al terminar batch. Creación y liberación fugaz enteramente dentro de access sin cambio visible, solo L. La publicación normal comparte el lock. |
| 6–8 | T rotación remota durante access, cambio local al devolver lote, P también alta ausente. No se inyectó cada instrucción interna del lote. |
| 9–13 | T rotación posterior a lectura y request preparado, respuesta histórica retenida y aborto tardío. P access previo y cambio de autorización. Sin traza completa de acuse en tránsito durante cambio efectivo de cocina. |
| 14–18 | P kitchen-dialog y kitchen-integrity, logout, expiración, dos confirmaciones, nueva operación y aprobación retenida. Offline y reconexión cubiertos en varios casos, sin aislar todas las combinaciones de consentimiento válido offline. |
| 19–20 | P kitchen-publication y f2-browser, invalidación, dos pestañas y readquisición. Relevo exacto dentro de cada ventana no instrumentado. |

## 8. Fiabilidad Playwright

**V81D-03 · P2 · B, falso positivo de la espera.** Playwright Core 1.66.0, lib/coreBundle.js:26564–26578, evalúa la verdad inmediata de predicate() y llama a fulfill(success). La Promise ya es verdadera como objeto y la resolución adopta el booleano posterior. D, en una página nueva de Chrome, la siguiente sonda devolvió false y contador 1, cuando se esperaba true y 3.

```js
const result = await page.waitForFunction(async () => (window.n = (window.n || 0) + 1) > 2)
console.log(await result.jsonValue(), await page.evaluate(() => window.n))
```

La explicación de F8.1D es correcta para esa espera. No prueba qué petición ocurrió en F8.1C. De 13 llamadas localizadas en apps/web/test, cuatro conservan el patrón. f2-browser.mjs:203–224 puede cerrar antes de adquirir audit-close y luego comprobar un lock que estuvo libre todo el tiempo. La readquisición posterior sí se exige. kitchen-update-edit.mjs:25–56 puede avanzar sin lock o sin worker esperando, pero exige aviso, valor intacto y waiting final. No se demostró que las suites completas oculten un defecto funcional. Sustituir por publicación observable y predicado síncrono o sondeo explícito que espere el booleano. Regresión propuesta con primera lectura falsa y adquisición y liberación diferidas. No bloquea por sí solo desarrollo ni producción.

La carrera con timeout de kitchen-update-edit entrega cadena vacía al vencer y falla la expresión regular. En kitchen-integrity.test.mjs:91–99 la alternativa «Sincronizado» debilita la prueba del aviso específico, aunque se verifican envíos, eventos y revisión. Los catch de fulfill tras invalidar la ventana toleran abortos y no demuestran entrega tardía. Las aserciones de DOM y almacenamiento conservan valor independiente. Las demoras de today y production y los tamaños que aceptan un cuerpo ausente no certifican por sí mismos una transición. No detecté otro falso positivo reproducido en autenticación, aislamiento, publicación, formularios, compras, impresión o recuperación. Distinguir esas limitaciones D de un defecto funcional A y de la incidencia de infraestructura C de la sección 16.

## 9. HTTP, autorización y ABA

D/T, fixture local para dos sesiones y PrismaService independiente. Enviar con node:http, cookie sintética y origin local, usando arrays de cabecera para duplicados reales. Antes y después comparar por workspace la fila completa de cocina, eventos, recibos, ingredientes, recetas, planes y compras. Esto incluye cursor, huellas y versiones. No se incluyen timestamps de sesión en esa igualdad.

| Solicitud | Resultado observado |
|---|---|
| GET /api/workspaces, /personal, /:id, /access bajo workspaces y GET /api/sync/bootstrap, /pull y POST /api/sync/push | Las siete con cabecera ausente, 2, 4, 03, +3, 3.0, «3, 2», doble 2/3, 3/2 y 3/3 dieron 70/70 HTTP 426. Sin id de usuario o cocina en cuerpos ni diferencias persistidas. |
| 3 sobre las tres consultas retiradas | 404 las tres |
| access 3 solo sesión | 200 y alta, sin exigir membershipId |
| push 3, cuerpo histórico sin alta | 400 |
| Alta anterior, ajena o cocina cruzada | 409 |
| Contexto vacío o de B | 401 |
| POST con origen distinto | 403 |
| Sesión borrada, access con 2 o 3 | 401 ambos |
| Gateway simulado, P production.test.mjs:280–333 | 3 aceptado, 2 y «3, 3» devuelven 426 privado no-store. Reescritura y Nest reales locales. |

L, proxy, origen, tamaño, parser, límite de 180 solicitudes sync por IP y minuto o sesión pueden preceder al guard. No hay negociación descendente. El gateway toma un único valor de Headers. No se ensayó un intermediario externo que suprima duplicados o sustituya 2 por 3. La exigencia de alcance y contexto sigue vigente aunque llegue 3.

T, cuatro ciclos consecutivos en la misma cocina original y el mismo ingrediente. Preparar create, update, delete y restore con UUID inéditos, format 1 y bases 0,1,2,3. En cada ciclo insertar MEMBER en la cocina de B, comprobar 409 en la original, borrar MEMBER y redescubrir. Secuencia posterior por ciclo para 2, cuerpo antiguo con 3, alta previa, alta ajena, cocina ajena, contexto ajeno, vacío y origen inválido, respectivamente **426/400/409/409/409/401/401/403**. Igualdad de las filas antes y después de esos rechazos. Con el alta vigente se obtuvieron applied y versiones 1–4, un evento y recibo adicional por ciclo. Reenviar el primer create bajo cada autorización actual devolvió su resultado original. Cambiar el nombre con el mismo UUID dio id-reused sin variar la foto.

Esta matriz usa transporte construido, sin UI ni revisión local simulada como autorización del servidor. La revisión es una decisión del cliente. La ruta real de actualización, la rotación y el consentimiento se verificaron aparte con Chrome. No se repitió cada verbo en la UI de cada agregado.

## 10–11. Recuperación histórica y cadena integrada

**D, dos actualizaciones naturales sin CDP.** Usar fixture de recipe-fixture.mjs con directorio variable y createServer del archivo histórico. Mantener mismo origen y perfil. Esperar Sincronizado y serviceWorker.ready. Desconectar el contexto. Seguir shopping-fixture.mjs desde Nueva receta, omitiendo esperas de sincronización offline. Crear Pollo al horno, Desayuno, Pollo 800 g y Sal al gusto, «Paso privado», plan «Menú privado» solo desayuno, ALLOW_REPEAT, alcance Día y Registrar compra de 200 g. Los cinco registros se crearon mediante UI 2. Leer outbox, remote y drafts en mise:<usuario>:<cocina>.

Cambiar a API 3, reconectar, observar «Actualiza Mise para sincronizar», servir dist 3, pedir registration.update(), rechazar recarga inmediata, cerrar la única pestaña y abrir otra. Antes de «Reanudar cambios de mi cocina» se exigieron cero pushes nuevos e igualdad profunda de la cola con la anterior. Confirmar, esperar Sincronizado y contrastar por operationId cada operación enviada y por aggregateId cada payload remoto. Se conservaron orden, referencias, bases, unidades, cantidades y snapshots. La nota de compra era vacía. No se ensayó nota de compra no vacía en esta cadena.

| Comprobación | Resultado en ambos recorridos |
|---|---|
| Cola inicial | Dos ingredient, recipe, plan y shopping, cinco pending |
| Lotes 3 | [ingredient, ingredient, recipe], [plan], [shopping] |
| Fin local | 0 en cola, 0 borradores, 5 remotos |
| PostgreSQL | 5 eventos y 5 recibos, sin incremento por replay |
| Recarga offline y perfil limpio con nueva sesión autorizada | UI Comprado 200 g y mismo conjunto remoto completo en el segundo perfil. De 800 g quedan 600 g por cálculo, sin aserción separada del rótulo final. |

En la segunda corrida **T** se comprometieron los dos ingredientes mediante POST 2 contra API histórica antes del corte, sin trasladar el acuse a IndexedDB. Se rotó OWNER con inserción y retirada sintética. Las dos filas de recibos originales permanecieron idénticas, huellas incluidas, tras el lote mixto 3. Esto reproduce confirmación parcial de la cola, no una transacción PostgreSQL parcialmente confirmada. P kitchen-upgrade.mjs:280–376 complementa con corte de respuesta real después del commit de una receta, igualdad del bootstrap y rechazo de la alteración.

| Casos | Evidencia y límites |
|---|---|
| A–C | D inéditas y T/P acuse perdido. Interrupción de validación y reconexión P. No se localizó el instante de commit de toda petición interrumpida. |
| D–F | D id-reused. P upgrade inyecta conflicto, rechazo, borradores y archivo en IndexedDB y compara supervivencia. P API produce conflictos y rechazos reales por separado. |
| G–I | D dependencias en la cadena. P cambio de identidad, bases MEMBER separadas, alta anterior y readmisión. La cola de otra cuenta no se trasplantó a mano al perfil actual. |
| J–L | P archivo y sucesora en kitchen-integrity.test.mjs de API:480–524 con revisión anterior rechazada y nueva aprobada. T lote parcialmente recibido como se describe arriba. |

L sync.service.ts:139–181, OWNER conserva huella canónica histórica. MEMBER liga la huella al alta. P apps/api/test/kitchen-integrity.test.mjs:255–282, 409 tras retirada e id-reused tras nueva alta. Se valida la baja de la revisión original contra minCursor aunque se haya restaurado después. No se reunieron conflicto, archivo, receta incompleta y sucesora en una sola cadena de cuatro entidades. El riesgo residual es la interacción entre estados mixtos.

## 12. PWA y hallazgos funcionales

L/D. VitePWA prompt, generateSW con clientsClaim y limpieza. En el sw.js generado importScripts de update-guard.js precede al listener SKIP_WAITING de Workbox. URL fija, revisión de precaché 662e0ba2f5787fe75b361a9c6c45c44a. SHA-256 de sw.js 1a082edfc44819c6ca8a64998df58d2fa215096df026946dd71da1e1321be4db y de update-guard.js b3dce0797ad875ce9c58406561fe2cd23b669d5263a43e6c4a388f8c90d124e1. El listener corta propagación, incluye ventanas no controladas y exige una única ventana con id igual a event.source.id. No hay comprobación explícita de event.origin ni de edición de esa ventana. No observé una suplantación. P dos antiguas, dos nuevas, editor y worker esperando, bloqueo de IndexedDB, cierre y reapertura. La prueba mixta de kitchen-upgrade.mjs:522 usa bypass CDP. Los casos siguientes y la cadena anterior no lo usan.

### V81D-01 · P1 · A · Se pierde la edición después de cancelar la salida

**Ubicación.** apps/web/public/update-guard.js:8–16, apps/web/src/access.ts:291–311, histórico 4fde38e apps/web/src/main.tsx:31–60,82–91,155–170 y sync-panel.tsx:97–103.

**Reproducción D sin instrumentar artefactos, dos variantes positivas.** Servir web y API 2 en un origen con sesión y worker activo. Recargar y esperar sincronización. Abrir Nueva receta y escribir «Retenida» sin guardar. Cambiar primero API a 3 y luego recursos a 3. En la segunda ejecución hacer el corte de API incluso antes de abrir el editor y esperar «Actualiza Mise para sincronizar». Con una ventana pedir update() al registro, aceptar el confirm de actualización y **cancelar beforeunload**. Esperar controllerchange. Leer el campo. Abrir otra ventana del mismo contexto en la raíz y esperar Sincronizado.

**Esperado.** Poder volver a la edición y guardarla tras cancelar la salida. **Observado.** Justo tras cancelar aún se lee «Retenida». Después llegan a la antigua dos eventos storage de mise-access-v2 con longitudes 8 y 36. El campo desaparece y queda «Servidor temporalmente no disponible / Reintentar». Cero eventos load adicionales en la antigua. No hubo cambio de usuario ni logout. La pérdida fue por desmontaje, sin recarga efectiva. No se perdió una operación ya escrita.

**T, ventana entre consulta y activación.** En copia del guard, inmediatamente después de matchAll, enviar a la emisora el número de ventanas y esperar una Promise liberable por otro mensaje. Con resultado 1 abrir una segunda ventana aún histórica, descartar su confirm, editar y liberar la barrera. Descartar también beforeunload. En dos corridas, incluida API estricta previa, llegó controllerchange, la segunda ventana mantuvo una sola carga total y después perdió el campo con los mismos dos eventos. La barrera amplía la ventana y no mide su frecuencia natural.

**Causa sustentada e impacto.** La instantánea no protege al propio emisor ni asegura que todos los documentos antiguos se hayan retirado. El nuevo cliente publica checking y generación, que el cliente distribuido trata como motivo para desmontar. El bloqueo de edición de 3 no existe en 2. La pérdida ocurre incluso sin ganar la carrera estrecha. Bloquea cierre, F8.2A y producción por transición insegura.

**Corrección mínima recomendada y regresión.** Para la transición desde 2, diferir activación solicitada hasta cierre natural de los documentos antiguos y evitar publicar la generación nueva sobre un editor 2 aún vivo. Comprobar también la ruta con documento 3 y controlador previo. No debilitar invalidación por revocación. Exigir en ambos recorridos que se pueda guardar el texto, cerrar, revisar y sincronizar exactamente una vez. Una segunda consulta aislada de ventanas no basta.

### V81D-02 · P2 · A · Un guard ausente deja el origen sin arranque offline

**Ubicación.** apps/web/vite.config.ts:40–63, apps/web/public/update-guard.js:1–19 y dist/sw.js:1 generado.

**Precondiciones y pasos D/T.** Comprobar recarga offline de 2 y guardar receta «Conservar» offline. Cortar API y reconectar. Servir la compilación 3 con solo update-guard.js retirado temporalmente del directorio servido. Ejecutar registration.update(), esperar cambio de estado y cerrar la ventana. Abrir sin conexión. Restaurar el archivo exacto, abrir online, comprobar revisión y receta, pedir update(), cerrar y repetir offline. Finalmente añadir únicamente un comentario a sw.js en la copia servida, actualizar y cerrar. Repetir sin conexión.

**Esperado.** Conservar el worker operativo si falla el recurso obligatorio. **Observado.** El nuevo alcanzó installed y waiting. Dos aperturas offline dieron ERR_INTERNET_DISCONNECTED, incluso después de restaurar el guard. Online workerStart fue 0 y no se instaló sustituto con el mismo sw.js. Tras variar sus bytes apareció otro waiting y volvió la apertura offline con la receta. La revisión seguía disponible online. No se limpió almacenamiento.

**Causa probable.** El import ocurre dentro de la continuación de Promise del cargador generado. La excepción es compatible con que no se registren los manejadores de Workbox ni falle formalmente install. La traza no demuestra todos los detalles internos de Chrome. Impacto de disponibilidad persistente sin pérdida probada de la cola. Bloquea producción. Recomiendo integrar el guard en el worker principal antes del listener y asegurar fallo de instalación ante recursos obligatorios ausentes. Probar 404, desconexión y reparación con revisión nueva, exigiendo apertura offline desde la versión previa durante el fallo.

## 13. Regresiones

P, sin reproducción de F81-01, F81-03 ni F81-04 en el alcance ensayado. Revisión transaccional, bajas históricas, recibos, víctima de deadlock y serialización, timeout y reautorización pasaron. L active.ts:101–125 limita a dos reintentos ante rollback clasificado. Los casos originales de F81-02 sobre editor suspendido, propuestas de compra y plan pasan, pero la continuidad entre versiones falla en V81D-01. También pasaron aislamiento de cuentas y cocinas, recuperación de dependencias, bloqueo y desbloqueo de planes, edición concurrente de cantidades exactas, impresión y retirada del documento al revocar, exportación, importación autorizada, logout y acceso vigente offline.

L apps/api/test/scoped-sync.mjs:1–28. FixtureSync rellena un alcance ausente con el OWNER de la base. Puede ocultar la omisión de alta en pruebas de dominio y evita por diseño la sesión HTTP. No sustituye un alcance explícito ni al actor. No aparece en src ni en dist de la API. Por eso tienen mayor peso para autorización las llamadas HTTP independientes, los negativos explícitos y la simulación del proxy. Los fixtures de dominio conservan utilidad para idempotencia y persistencia. No doy por auditada individualmente cada aserción histórica adaptada.

## 14. Compatibilidad y publicación

| Web / API | Evidencia local |
|---|---|
| 2 / 2 | D sesión, apertura y escrituras sobre PostgreSQL ya migrado |
| 2 / 3 | D/P 426, «Actualiza Mise para sincronizar» con motor activo. Una reconexión y foco adicionales sin otro rechazo en la muestra. V81D-01 también muestra el diagnóstico genérico al volver a descubrir. |
| 3 / 2 | P un access con 3, sin shell ni negociación descendente |
| 3 / 3 | D revisión, recuperación, perfil limpio y recarga |
| 3 / inaccesible | P primera transición bloqueada con 503 y sin publicación privada. D acceso validado vigente offline con worker sano |
| 3 / worker anterior | P combinación inducida por CDP y validación interrumpida. No acredita una transición natural universal |

I. Preparar ambos artefactos, mantener cerradas altas, cortar primero backend en todas las réplicas, comprobar el gateway y publicar web compatible sigue siendo el orden lógico del protocolo. **No ejecutar esta estrategia todavía.** La transición del worker y de la generación privada requiere resolver V81D-01 y V81D-02 antes de actualizar instalaciones y verificar recuperación. Considerar un worker de transición que no fuerce el reemplazo de documentos 2. Una versión puente de UI no alcanza a quienes no la instalen y un aviso por sí solo no protege la edición.

Antes de compartir, preferir reparación hacia delante y solo revertir a artefactos compatibles con el esquema, IndexedDB y el corte. Tras la primera incorporación, jamás restaurar API dual o 2. Suspender tráfico privado si falta una versión estricta segura, conservar recibos, eventos y colas. No borrar perfiles ni degradar bases.

## 15. Consumo

| Build | Principal kB | gzip kB | Precaché KiB | Entradas |
|---|---:|---:|---:|---:|
| Histórico | 502,04 | 158,28 | 698,21 | 18 |
| Actual | 512,37 | 161,46 | 709,34 | 19 |

CSS actual 19,66 kB, gzip 5,75 kB. Coincide con F8.1D. Advertencia de chunk superior a 500 kB en ambos. P apertura histórica access ×2, bootstrap y pull, access de 347 bytes. Un rechazo al reconectar. Actualización con reintento en dos pestañas registró tres access, un bootstrap y un pull. Pantalla bloqueada offline en 1069 ms, reintento en dos pestañas 173 ms, recarga offline 852,5 ms sin solicitudes API registradas. Muestras puntuales.

L index.ts:89–138,183–284. Una lectura de review adicional al entrar como OWNER y bulkGet de dos claves antes de lote no vacío. Una validación extra cuando se libera la revisión durante access, medida en T. Un motor por montaje con exclusión por nombre de base, limpieza de listeners y agrupación de avisos concurrentes. Backoff con máximo seis reintentos temporales por racha, eventos externos pueden iniciar otros turnos. 426 detiene el motor. No encontré polling, keep-alive, bootstrap periódico ni tormenta en las muestras. No se midió actividad de horas ni se prueba ausencia absoluta de bucles.

## 16–17. Controles, incidencias e intentos

Comandos desde cada copia según proceda, con el entorno de §3. La generación se ejecutó dentro de pnpm build.

| Control | Resultado propio |
|---|---|
| pnpm install --offline --frozen-lockfile --ignore-scripts | Ambos completos tras los dos intentos de §3 |
| pnpm db:generate, pnpm --filter @mise/api exec prisma validate | Generación en ambos, validación actual correcta |
| pnpm db:migrate | 7 migraciones en base vacía |
| pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script | Migración vacía |
| bash apps/api/test/kitchen-migration.sh mise-f8-verify81d-8ue | 10/10 clean, populated, missing, orphan, duplicate, wrong, absent, external, cycle, chain |
| pnpm format:check, pnpm lint, pnpm typecheck, pnpm build | Correctos, aviso de tamaño indicado |
| pnpm test | 131/131 en 211,508 s, cero omitidas. Incluye simulación de producción, OAuth local, gateway, regresiones de motor en f2-audit.mjs:485–571 y perfil |
| pnpm test:offline | 2/2 en 19,787 s |
| node --test apps/web/test/kitchen-dialog.mjs | 3/3 cada vez, 8,419 / 8,310 / 8,290 s |
| MISE_PREVIOUS_DIST=$PWD/../old/apps/web/dist node --test --test-concurrency=1 apps/web/test/kitchen-{upgrade,update-edit,privacy}.mjs | 6/6 en 22,266 s |
| git diff --check y git diff --cached --check | Limpios |
| pnpm audit | Pendiente por aislamiento |

Los totales finales coinciden con la referencia. Incidencias adicionales, sin ampliar timeouts ni modificar pruebas permanentes.

- C. El primer pnpm test quedó bloqueado tras fallar dos casos de drafts. La prueba aislada de perfil falló también. Una sonda de Chrome mostró EPERM en SingletonSocket. Se detuvieron los procesos propios y se permitió el socket Unix temporal manteniendo el filtro IP. Las corridas interrumpidas no cuentan como aprobadas.
- T. La primera sonda HTTP escribió el literal null en GET sin enmarcarlo y recibió 400. Al omitir el cuerpo se completó la matriz. La primera serie fría del motor se complementó con cursor caliente. No hubo necesidad de reconstruir una revisión Git ficticia.
- T. Combinar guard ausente y barrera en el mismo registro venció esperando SNAP a 6500 ms. Se separaron los perfiles. La primera prueba de ventana tardía venció buscando inputValue tras desaparecer el campo. Se repitió observando desmontaje, eventos y cargas, y después sin barrera. La primera reparación del guard falló al recargar offline. El control con bytes nuevos del worker recuperó la instalación. Los resultados positivos de las sondas que observan estos fallos significan reproducción, no aceptación funcional.

## 18–20. Riesgos y límites

Hallazgos y regresiones propuestas en §8 y §12. No se asigna gravedad adicional a hipótesis sin reproducción. Quedan sin una matriz completa los mensajes simultáneos o de fuentes no válidas del worker, toda permutación de interrupción durante descarga, las veinte ventanas con telemetría completa de extremo a extremo en UI, cabeceras divergentes introducidas por infraestructura, notas no vacías y estados mixtos en una única actualización. Las sondas temporales se describen para reconstrucción y no se incorporan al repositorio. La inspección documental combinó procesamiento íntegro de archivos con lectura focalizada de secciones, sin cotejo manual línea por línea de toda la documentación.

Para F8.4 quedan bfcache físico, móviles y navegadores adicionales, pestañas suspendidas durante horas, terminación de procesos, redes reales, cachés de proveedores, auditoría de dependencias con autorización, mediciones de carga, restauración y validación de despliegue. Los dos fallos reproducidos de actualización requieren tratamiento previo a publicar. El primero impide cerrar esta fase.

## 21–22. Decisión y conservación

**No cerrar F8.1 ni iniciar F8.2A.** Solicitar autorización separada para corregir y volver a verificar la actualización. Sin invitaciones, incorporaciones reales, publicación, operaciones Git remotas, commits, cambios de ROADMAP ni correcciones en el árbol auditado. Contenedor detenido y ausencia comprobada con docker ps -a. El único entregable es este documento.

## Apéndice. Inventario del delta frente al commit histórico

Estado, SHA-256 y ruta. El resto de rutas auditadas se obtiene del commit y del manifiesto de §2.

```text
 M c067e7a03017bf034da03ab407ff91d0f502a04b25920053469747166e78e2cb apps/api/prisma/schema.prisma
 M 976fea18955741119d410f045a37d60542beead6b405dcb8c8d019e50a9c7b7a apps/api/src/auth/auth.module.ts
 M c21f1698da7c53bef82582b740446867e5411ea4f905d6b84a763721a5b76f49 apps/api/src/import/run.ts
 M f7ec9918a038be98fc2eb9d76d1b35b662bb071d5895c69a3bd9aee38fcb31a8 apps/api/src/sync/sync.module.ts
 M 2caa796fcf1b308f44b0cb5f42f97535927a4d9c6c4a873843f2962221baa8a3 apps/api/src/sync/sync.service.ts
 M f417b62b2d197ea35e4d874dc363a1a7049700aac65b7fba7f4e95f1b839c1bc apps/api/src/workspaces/workspaces.module.ts
 M 64c956238f75904755cc747b4a24fd9b68a2385375a2aeba51e0c89083f65656 apps/api/test/auth.test.mjs
 M f70c05e326d005bd9b5291ba930139ce352e407ebf0315785df6266196197a2c apps/api/test/f2-audit.mjs
 M aeb87ae0ff32c8c12b7b178bcfeec1481998965222fe3e1de13f8765edf4bc84 apps/api/test/import-recipes.test.mjs
 M 6d6cb85279f4a28645cb7500779ee095f0aa2911668e54a99c22ad5d9e064e31 apps/api/test/plans.test.mjs
 M b6cf03f27b5c50630ad6595791a23dd688a0547e9354ab54771fbc834faef0f8 apps/api/test/production.test.mjs
 M 4283ac45ddbc94824a434b34282ac4ec95e88da41fae834dd5f58d054f8b8a0b apps/api/test/recipes.test.mjs
 M 89f9faebb1be9cf3860ba9724ecd0ab1c807ec68e3e2aca609fd187de5940325 apps/api/test/sync.mjs
 M 2bfd5e5cbc7dfb1317fe91ef57f58fac3614a26b996d9fa3c390f431ca56fe95 apps/web/src/access.ts
 M 7ef4de7e1e1636638412e421a4550b688bb8a4a8064eb3112b3d036f26eb0955 apps/web/src/backup.tsx
 M 921bbadf6d16ff88c93d51083e04ee9d3511a213aae521a16cf82e49f0273800 apps/web/src/main.tsx
 M e557e03e755856a5d6252b10172476c20c3ccdfda2d7281f0c8b647cf6f1ac37 apps/web/src/plans.tsx
 M e46eedb9417e5b93cfbba3b954143f364288ed037c6f9db3a111a291503e7f16 apps/web/src/recipes.tsx
 M 0d7826f330a4a1fafe2c276737abafbe25b3d40ee9ff6474f1ab09ddf3eaa76d apps/web/src/session.ts
 M d5602c1b16b90aa4e35fb910c29ded1b77b8e347e9edfc29f8aa13a839bb00c2 apps/web/src/shell.tsx
 M 051b98e431a4a6129c169e93fa18220a6477dcc08748e86fa5cb8756c5b97440 apps/web/src/shopping.tsx
 M 0fd351170385e3e62c25cf83a1546aab7a6e225ceff0b6d9b4f7f5aac9ca0345 apps/web/src/sync-panel.tsx
 M 352b19fdbf156f46d466eab9f36792cedad2a41935e3c978141ee299338d3a07 apps/web/test/auth.test.mjs
 M 643b9c78eb1200acced977daf81cf69db30b65ca0c633e38823951bf3ac5bbe5 apps/web/test/f2-audit.mjs
 M 0209d268ea0e33c76afffdc1f93b56aeb7700ac855980468ad89ca49f085917b apps/web/test/f2-browser.mjs
 M c3ae64e6d615ff38f30e384518f486cde651aa6b8fb7af596124022a29a5ee9c apps/web/test/identity.test.mjs
 M 4332d7e3cee504cf7ecb049502dc9554c8bbce5d22e042829c79ecf7eafad2f6 apps/web/test/offline.mjs
 M d0717389c80da89b2bdc449a55c0302fa680d5d37f64c33047d7b3a43f8500d9 apps/web/test/recipe-fixture.mjs
 M ca99d510ec5b2b384b79ce82b890ecdb5c1857534aafc19e56ecaf0d36444034 apps/web/test/recipes.test.mjs
 M f6543df47951a4040c4db19a8c8be84b900d0411ac83d7445bba194ffc7f5217 apps/web/test/recovery.test.mjs
 M d9bbbb6bd4db8ae4650f0b92bf9f7f7558272b2acc96ea1608d9a83d02d39c56 apps/web/test/shopping-context.test.mjs
 M d6e9436990c36d5ebf3f3aa189cb54b914111cf254770119f56e28f8bc78ab67 apps/web/test/shopping-edits.test.mjs
 M c204193d7953ffca24a8666e03066b2b05037941577c1ce9e3fdc5d640299657 apps/web/test/stability.test.mjs
 M 0494d073eb41b86a4055363f416eeb0836629c22cf6a7a0fa81ac3cbdf212c4c apps/web/test/sync.test.mjs
 M bdd85739a0820a5288734aba8c5bf62e3ecc0247fa06af42a48aef0d8227acae apps/web/test/today.test.mjs
 M 3788f0b8e9ae0fe1fcf0b4a0725a51362166031124716909bab43818586ba3c4 apps/web/vite.config.ts
 M 4ffbe708bc5427b89be4993d0228cef5bfe89529937b1091760f27f58386722b docs/ARCHITECTURE.md
 M 141ec9db28abd508743c095ed9447efa832578f91488addcca1965f85159e2be docs/DEPLOYMENT-PLAN.md
 M 7412602b84aca48d4ac2056e60f4d536498f8f73cc66cdc8c145f3ceee1ed469 docs/ROADMAP.md
 M 7f8f41ab63ccfac6fc56853e17c3b472c996fda484ed7d06247e2947c0502af1 packages/sync/src/backup.ts
 M dc6ecb7ab2e7ededffd787798d291c9574d4962f9097245994cbcbf4feed67f9 packages/sync/src/index.ts
 M c0fd80f3ebc5928fa82ac9568c3c56372bc5b49a3bf0c2edba80ae0221dfe28f packages/sync/src/store.ts
 M 45fcf2fabd2d2fcb69ac5400336ad08b44aacf0ac41a481708e5e966a3adeaba packages/validation/src/index.ts
 M 2de5b8510b820958451b77ba4045b6c6fc1a07024c1dcf05d298b7ac15dc16b8 packages/validation/src/sync.ts
 M 5c3fdd42abee32b3e09309c559a9c8ec8d50aee0c4b39bd03e18b7a3c32cee77 packages/validation/test/fixtures.mjs
?? 4ab4710db703d3e2f148a14da55551e3f2b28bdff13fe2dccc05909c90c94fc8 apps/api/prisma/migrations/20261220000000_active_kitchen/migration.sql
?? f349b2b2ea60f3edb286be560c9857d71c30fc18dd35658c215d1463016c078f apps/api/src/workspaces/active.ts
?? 5e0c21ff6f38701e644f4a916c3e187015b604b1efc6e603791556f43724fd31 apps/api/src/workspaces/protocol.ts
?? d067b5c854635c886f5fa35d4cb4c9d4ca9c6a38543a13e7a6802139fe315837 apps/api/test/kitchen-integrity.test.mjs
?? 2a9b4346ca521e10c36f94a21c71146cbd91c18f2e5234e66811510c7eb1ccae apps/api/test/kitchen-migration.sh
?? af125ebace690768ac3988c1e3d495279d203dc2400f0d8451e6bdb24532af5e apps/api/test/kitchen.mjs
?? f533cee84aa553a290b61e8157f43633b08014d170eb541b30254a1f07294a0e apps/api/test/kitchen.test.mjs
?? 39c30810baa53966cb216e1644ffa9dd9f7eee17c189eb6f363e76573eefb47d apps/api/test/scoped-sync.mjs
?? b3dce0797ad875ce9c58406561fe2cd23b669d5263a43e6c4a388f8c90d124e1 apps/web/public/update-guard.js
?? 14414a10d7d0a6837b31d42438a5088b07f39b5c0cfd410ddf9e4a6336ce315e apps/web/test/kitchen-continuity.test.mjs
?? 3133c9640b826f9a276a4c98fec69212c0472a41d4b0b2eb99784e8ee3fc6134 apps/web/test/kitchen-dialog.mjs
?? efbfecf19f3c75fbd09e198f0bf538d77c4d51244e3924d344518ce28f36b0b5 apps/web/test/kitchen-integrity.test.mjs
?? f9552859a02b0a265ce0ddde8ac2adbc5d5e3caafca288ba124aa6884db09585 apps/web/test/kitchen-privacy.mjs
?? f6c0a6f6f87f0cfa0acbe6607cdc6ae9b45503a2bfd328e4aa016e1cfd685b2a apps/web/test/kitchen-profile.test.mjs
?? d75ededc1a58187941040d4567d11c894ae9558d592ede7dbfa4df6b6b7915b9 apps/web/test/kitchen-publication.test.mjs
?? 3b2bf5348805086f326fccbefa428e509c58638febf8bc83d7d109227b3eb055 apps/web/test/kitchen-update-edit.mjs
?? e2bc73a237f87d9b314534239cac2456decbcf5ecd2f0ed1e0064d308dde9453 apps/web/test/kitchen-upgrade.mjs
?? 2374212922fdc808a22cdaeb6cf647127447f527d7264a02bb8e467e9f2d5a99 apps/web/test/kitchen.test.mjs
?? 30e98bbab0cbcd969fe0e9480f2ec8543f012029bdda1143b3bc8148ed84253c docs/AUDIT-F8.1.md
?? ed2a7d836a42b9a2070eeed4e372cac3bd2c3b52010425b2e13112d6aa1c8e96 docs/F8.1A.md
?? 16845fc4d85a1acc5b00fb75528d35521c5e4c45a42e66b10137e9a09f7d0816 docs/F8.1B.md
?? d53b6b91498eac15703d4d65509da92e7cd6e626b6468dc460c1b5e65e5e2000 docs/F8.1C.md
?? fda67ac9b123f3d991a3cebe2274d5d21d23862681da31889dd5a10fede4f2f3 docs/F8.1D.md
?? dd29d5bc167e2b31fbc00fb023bdf55e9c9a1cf8a098e15dfb17456f0633bd5e docs/VERIFY-F8.1C.md
```
