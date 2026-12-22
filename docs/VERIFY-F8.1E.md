# VERIFY-F8.1E · Auditoría local de la actualización

## 1. Veredicto ejecutivo

**APROBADO CON OBSERVACIONES NO BLOQUEANTES**. La repetición con PostgreSQL 17.12 completó la evidencia pendiente. Los tres hallazgos quedaron resueltos en el alcance local. Se conservaron las ediciones, cada operación produjo un único efecto persistido incluso tras reenvío, la instalación rechazó los seis fallos de entrega y las esperas comprobaron el booleano real. Sin P0 ni P1 reproducido. Recomiendo el cierre técnico de F8.1 y autorizar por separado el desarrollo local de F8.2A. No se ha cerrado ni iniciado ninguna fase.

D indica observación directa del artefacto original, T una sonda, barrera o API sintética, P ejecución propia de pruebas permanentes, L lectura, I inferencia y NV falta de verificación. En T se usaron los builds intactos salvo las variaciones indicadas. Las pruebas con doble de API no certifican el servidor. Se identifican por separado las sondas con las API compiladas y PostgreSQL.

## 2. Estado inicial

D · Rama feature/f8-shared-kitchen, HEAD 4fde38e2855bc1014acf24ff44650ae7f7755342. 157 rutas rastreadas, 46 modificadas sin preparar, 30 adicionales y 187 totales. Índice sin cambios preparados. Histórico por git archive HEAD y actual por tar del inventario completo, en directorios separados. Se excluyeron ignorados y secretos. Solo figuraba .env.example. Sin reconstruir F8.1D.

Reproducción de las huellas SHA-256 desde la raíz, omitiendo este informe. El apéndice identifica todo el delta. Las rutas restantes corresponden al histórico.

```sh
export LC_ALL=C
git ls-files -co --exclude-standard | grep -vxF docs/VERIFY-F8.1E.md | sort | shasum -a256
git ls-files -co --exclude-standard | grep -vxF docs/VERIFY-F8.1E.md | sort | xargs shasum -a256 | shasum -a256
git ls-files -s | shasum -a256
git status --porcelain -uall | grep -vF '?? docs/VERIFY-F8.1E.md' | shasum -a256
```

| Entrada | SHA-256 |
|---|---|
| Rutas | d0ec679d483c8cdf031f4dfcdffcf7fbf6b3c36b36a57a5d5a70906bced0523a |
| Contenidos y rutas | a814bcba48bcf0a8a11dfd6f858982bf7144b4c672235dcb7b9f008180a3bbd4 |
| Índice lógico | 5e2467469a943215d8c1d1a4f85050f77b77649de526fd59704fbafcf9e664a6 |
| Estado | 307ef2e3c0a58c852b858fc2b2c326b00ccfffd839472c75fd8dfe7ba1cf6790 |

## 3. Entorno y aislamiento

D · macOS, Node 24.14.0, pnpm 11.21.0 directo desde la distribución local, Chrome 159.0.8154.113, Playwright Core 1.66.0. env -i, HOME y TMPDIR propios, PATH acotado, copia de store v11, metadata y metadata-full y motores Prisma. COREPACK_ENABLE_NETWORK=0, PNPM_CONFIG_OFFLINE=true, PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false, PNPM_CONFIG_PM_ON_FAIL=error, gestión automática y avisos desactivados, PRISMA_GENERATE_SKIP_AUTOINSTALL=true, CHECKPOINT_DISABLE=1, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1, mirrors de Prisma y Playwright a 127.0.0.1:1. PNPM_CONFIG_MINIMUM_RELEASE_AGE=0 solo al instalar. Las dos instalaciones congeladas con scripts omitidos terminaron cada una con 672 reutilizados, 672 añadidos y cero descargados.

Instalación y compilación inicial en sandbox del entorno. Anidar sandbox-exec falló con Operation not permitted. Para suites de navegador y sondas se utilizó Seatbelt separado con deny network*, IP localhost y sockets Unix temporales. Sin captura integral del equipo. Las variables por sí solas no garantizan aislamiento.

**Primer intento sin Docker**. /var/run/docker.sock enlazaba a ~/.docker/run/docker.sock ausente durante toda la primera ronda. Tampoco se localizó initdb en PATH, /Applications, /opt/homebrew o /usr/local. Ningún arranque global, descarga ni contenedor. Para generación y validación estáticas se fijaron DATABASE_URL, DIRECT_URL y TEST_DATABASE_URL al mismo literal postgresql://synthetic@127.0.0.1:55679/mise_test y se exigió igualdad en shell. Era un destino nominal sin servidor. NV identidad SQL, versión 17 y base vacía. No se migró ni se apuntó a otro servicio. Suites sin URL de base. Sin pnpm audit ni operaciones remotas.

**Repetición con Docker a petición del propietario.** D · Mismo HEAD, rama, índice y SHA-256 de las 187 rutas originales. El inventario de la segunda copia incluyó además el informe de la primera ronda. Se volvió a generar el histórico con git archive y se repitieron ambas instalaciones y builds en temporales nuevos. En cada instalación, 672 reutilizados, 672 añadidos y 0 descargas. Mismos scripts principales y mismo SHA-256 de sw.js.

Esta vez existía el socket local. El sandbox inicial denegó la inspección y se repitió con acceso autorizado. Imagen local postgres:17-alpine sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325, docker run --pull=never --rm, tmpfs en /var/lib/postgresql/data, puerto 127.0.0.1:55679 y autenticación trust solo para la instancia sintética efímera. Perfil Seatbelt con el socket Unix de Docker además de las excepciones locales. El daemon queda fuera del perfil. No se reinició ni reconfiguró Docker.

Antes de migrar se exigió que las tres variables fueran exactamente postgresql://f8synthetic@127.0.0.1:55679/mise_test. Se cotejaron el identificador del contenedor, el puerto publicado y por psql current_user, current_database(), current_setting('server_version_num')::int/10000, show server_version y ausencia de tablas en public. Resultado f8synthetic, mise_test, 17, 17.12 y 0 tablas. Primer pg_isready sin respuesta durante el arranque, siguiente disponible. Se revalidó el destino al iniciar las suites y la sonda independiente.

## 4. V81D-01 · Conservación

T · Servidor HTTP en 127.0.0.1 con directorio conmutable y perfiles nuevos. Cuenta OWNER sintética con cookie de continuidad, UUID de usuario, cocina y contexto constantes. Access 2 inicial y página vacía con cursor. Tras el corte exigir X-Mise-Sync 3, responder 426 al anterior y entregar alta y vigencia en 3. Se observó el script de documento, registro activo y waiting, eventos de carga, storage, controllerchange, mensajes, peticiones y outbox de mise:<usuario>:<cocina>. Activar mediante cierre natural. Tiempo de acciones 6500 ms. Sin modificar las pruebas permanentes.

| Caso | Observación T |
|---|---|
| A y B | Histórico index-Dc26AMjV.js controlado, Nueva receta, Prueba, Desayuno, 7 porciones. Corte después de editar o antes con focus y aviso de actualización. Repetición con Pollo y cantidad 735, A desconectado al crear el ingrediente. Servir 3, registration.update(), aceptar confirm y descartar eventual salida. Dos confirmaciones históricas y dos MISE_UPDATE_BUSY en la muestra. Activo activated, candidato installed. Otra pestaña recibió 2. Cero cargas nuevas del emisor, sin eventos de marcador ni de controlador durante la espera. Longitud 36 y base 20. Cantidad y porciones intactas. Se cambió a Prueba final y se guardó. Cola de ingrediente y receta idéntica tras reapertura, cero push previo, lote de dos tras revisión y cola vacía. |
| C | Dos editores históricos Prueba y Otra, actualización desde el primero, pestañas al frente por turno. Ambas recetas guardadas con sufijo final. Igualdad profunda de cola al volver, cero push prematuro y dos recetas en el lote tras aceptar. |
| D | Retrasar 800 ms la respuesta de sw.js o el JS principal. Abrir otra pestaña al recibir la solicitud o durante installing. También abrir en waiting sin demora. Se pudo editar, guardar y revisar en los tres casos. Barreras de publicación en §9. |
| E | CDP Network.enable y setBypassServiceWorker solo en la segunda pestaña, controlador previo activo en el registro. Documento index-CrjSusLo.js neutro, sin llamadas API en la muestra. Con update explícito y waiting confirmado, guardar en 2, cerrar y reabrir llevó a revisión. Sin esperar instalación véase §13. Con sw.js histórico 404, editor sin controlador y otra ventana 3, la primera instalación produjo controllerchange sin desmontarlo. También se retrasó 850 ms la descarga del worker nuevo y se vio la pantalla neutra antes de tener activo. Ambos recorridos recuperaron la receta. |
| F | Revisión compatible de 3 variando solo la revisión de manifiesto en sw.js temporal. Durante waiting se conservaron 200 g y el texto de nota de producto adicional. Registro, alta del producto, sincronización simulada, cierre y nueva apertura offline con cantidades y nota visibles. |
| G | Simulación de matchMedia para standalone en el emisor y pestaña normal. Guardado y revisión correctos. NV ventana instalada real. |

I · La defensa principal es que el candidato no toma el control por mensaje. No se necesitó cancelar una salida. Cerrar un proceso con datos aún sin guardar queda fuera de esa garantía.

## 5. V81D-02 · Instalación y continuidad offline

D/L · vite.config.ts usa injectManifest sin registro inyectado. main.tsx monta Account tras prepareShell. updates.ts registra /sw.js, observa updatefound y no fuerza recarga. En dist/sw.js se comprobó la ausencia de update-guard.js, importScripts y llamada a skipWaiting. SHA-256 del worker 87b48d2008fd7e351a411701e7b0c0f0833892913825f9a87a51156ea5612edf. Se extrajo el array JSON y se comparó sha256 en base64 contra cada archivo. Coinciden 16/16 SRI. T también se calcularon los hashes de los 17 cuerpos reales de Cache Storage y coincidieron con dist.

L · install.waitUntil incluye Cache.addAll con reload, redirect error, credentials omit e integrity. manifest.webmanifest participa con revisión, sin SRI. I un 200 distinto podría alterar metadatos de instalación. No es un módulo ejecutable ni se demostró rotura de la shell. T en navegación, fromServiceWorker fue false para /api/auth/get-session y /api/workspaces/access (426 del doble) y /health (200), true para /ingresar. Solo GET del mismo origen, lista estática y navegación SPA fuera de api y health. Ninguna entrada privada en la caché inspeccionada.

T · Con control histórico se guardó Durable sin red y se leyó una operación. Tras cortar API y reconectar se sirvió el mismo sw.js nuevo en todos los intentos. Inyectar cada fallo en el servidor, observar updatefound y statechange, desconectar, recargar, abrir Recetas y comparar la cola completa antes de continuar.

| Fallo | Solicitudes estáticas incluido worker | Resultado |
|---|---:|---|
| Principal 404 | 18 | installing → redundant |
| recipes 500 | 18 | installing → redundant |
| Destruir conexión del principal | 19 | installing → redundant |
| recipes con HTML 200 | 18 | installing → redundant |
| Principal 200 con comentario añadido | 18 | installing → redundant |
| CSS 404 | 18 | installing → redundant |

En los seis casos sin waiting, activo anterior activated, recarga con index-Dc26AMjV.js, Durable y cola idéntica. Restauración con 800 ms de demora artificial del principal, 18 solicitudes, waiting confirmado a 828 ms. Cierre y navegación offline con index-CrjSusLo.js activado, aviso de conexión obligatoria y sin receta visible. Tras reconectar, revisión con cola idéntica. Nueva recarga offline con receta. Sin borrar almacenamiento. Se comprobó la recarga histórica en cada negativo y la navegación nueva en la reparación. NV navegación fría separada por cada negativo.

## 6. V81D-03 · Esperas

D/T · En Chrome la sonda original con waitForFunction async y contador mayor que dos devolvió false con contador 1. Con untilTrue la sonda propia async ++n === 3 terminó en 3. Falso permanente rechazado a presupuesto de 30 ms y excepción de lectura propagada. Web Lock slow solicitado tras 150 ms, waitForLock positivo, liberación diferida 130 ms, espera de ausencia y readquisición con ifAvailable verdadera. En §5 waiting dio false antes de terminar la instalación demorada y true solo con activo y candidato instalados en sus estados esperados.

L · 13 llamadas a waitForFunction, todas síncronas. kitchen-install 4, kitchen-dialog 3 y una en cada uno de kitchen-continuity, kitchen-integrity, kitchen-publication, kitchen-upgrade, kitchen.test y shopping-context. observe.mjs exige (await read()) === true y cede con setImmediate. El plazo entre lecturas no interrumpe una lectura que nunca resuelva. Sin falso positivo observado en el helper.

## 7. Recuperación integrada

T · Perfil histórico sincronizado, desconexión y creación por UI de Pollo, Pollo al horno, Desayuno, dos porciones, 800 g, nota Comprar sin piel y paso Hornear. Menú privado para dos personas, una semana con repetición, alcance Día. Mantener sin enviar 200 g y nota de producto adicional al reconectar con API estricta y aceptar la oferta. Guardar compra y añadir Aceite. La fila derivada de Pollo guarda bought 200 y note vacío. Su nota proviene del ingrediente del snapshot. La fila manual de Aceite sí guarda note no vacío. La UI separa estos campos.

- Cinco pendientes. Tras cierre y reapertura, igualdad profunda de las cinco entradas y ningún push. Reanudar cambios de mi cocina y aceptar. Lotes [ingredient, recipe], [plan], [shopping, shopping]. Coincidieron los operationId ordenados y los payload completos. Cola final vacía.
- El doble devolvió applied con versión 1 y conservó registros en memoria para bootstrap. Otro contexto con continuidad sintética recibió cinco filas remote idénticas por aggregateId, incluido el snapshot, recipeId, ingredientId, planId y listId. El orden físico de getAll difería. Cinco identificadores distintos. Ejemplo de referencias sintéticas, ingrediente 4e9632d2-1736-4ed8-897b-816a737a605d, receta 72ef515a-418f-4b6b-a6f6-847286f262a4 y plan d07e0fff-b37c-4e03-a379-846ea290882b.
- UI en el segundo perfil y tras recargar offline, «800 g · Comprado 200 g · Pendiente 600 g · Comprar sin piel». También visible la nota manual.
- El doble de la primera ronda no implementaba garantías transaccionales. La evidencia de persistencia procede del recorrido independiente con Docker que se detalla a continuación.

### Segunda ronda con PostgreSQL y las dos API compiladas

D/T · Tres recorridos independientes en Chrome, 3/3 en 17,935 s. Script temporal externo a ambas copias con node --test --test-concurrency=1. Reutilicé el servidor de recipe-fixture, los selectores de shopping-fixture y la lectura de waiting de observe. El flujo, las comparaciones y el reenvío se escribieron aparte. Ningún endpoint simulado. Se creó una cuenta sintética distinta por recorrido mediante el registro local. Consulta de access con protocolo 2 comprobado, Sincronizado y controller efectivo antes de editar. Misma URL de loopback durante el cambio de API y de directorio estático, MISE_PREVIOUS_DIST apuntando al dist histórico.

1. En A se desconectó el contexto y se editó la receta antes de cambiar la API y reconectar. En B se cortó primero, se disparó focus y se esperó el aviso de versión antes de editar. Ambos conservaron Pollo al horno, 735 g y siete porciones. Tras aceptar la oferta y abrir otro documento histórico se cambió el nombre a Pollo final y se guardó. Una oferta por caso, dos pendientes por caso y un lote de dos tras revisar. Dos eventos y dos recibos sin cambio al reenviar. Otra sesión recuperó la receta online y offline.
2. En la cadena se creó offline Pollo, receta de dos porciones y plan como en §7. Se mantuvo la compra de 200 g sin enviar y, en Producto adicional, Limón con la nota «Comprar dos unidades». Tras el corte de API, reconexión y aviso, se publicó el dist nuevo. Se aceptaron dos ofertas históricas. Se abrió otra pestaña, se verificaron ambos campos, se registró la compra y se añadió Limón. La nota «Comprar sin piel» se mostró en Pollo desde la línea incluida en el snapshot. Se comprobó por separado la nota no vacía de la fila manual.
3. En los tres casos el documento conservó index-Dc26AMjV.js durante waiting. Cero recargas, salidas, eventos de storage del marcador o controllerchange durante la observación. Marcador idéntico de longitud 36. Una solicitud access desde la publicación hasta el guardado por recorrido. Tras cerrar ambas pestañas apareció index-CrjSusLo.js con revisión. Se comparó la cola completa antes y después del cierre. Cero push y cero eventos, recibos o filas de dominio en la cocina antes de confirmar.
4. Tras Reanudar y aceptar, la cadena envió lotes de 2, 1 y 2 operaciones. Se compararon las operaciones completas en orden con la cola, base 0, versión 1, actor del recibo, operationId, resultado applied, aggregateId, payload y evento ordenado por cursor contra IndexedDB. Se cotejaron línea, cantidades, unidad, porciones, referencias, snapshot completo y datos de los dos productos en tablas de dominio. La cola terminó vacía.
5. Se repitió cada POST con su cuerpo original, sesión, contexto y protocolo 3. Respuestas 200 iguales a los resultados guardados. Sin variación en eventos ni recibos completos. Tras el reenvío persistieron cinco eventos, cinco recibos, un ingrediente, una receta, un plan y dos compras. Identificadores de ingrediente, receta y plan respectivamente d704e7e5-835c-415e-8100-bf40f034d747, 4b279c20-aee0-487d-aa4a-f8be8dd89fb4 y 84faa5c8-a8d8-4548-acfb-3f5e5eb198b5.
6. Segundo contexto limpio con nuevo inicio de sesión por correo y contraseña sintéticos. Tras sincronizar y luego tras recargar offline, igualdad completa de remote con la primera instalación y outbox vacía. La UI mostró «800 g · Comprado 200 g · Pendiente 600 g · Comprar sin piel» y la nota manual. Tiempo offline hasta terminar navegación, abrir la lista y comparar IndexedDB, 1032 ms.

## 8. Privacidad

T · Con 3 y candidato installed, un editor abierto perdió el campo y mostró Iniciar sesión tras cerrar sesión por UI desde otra pestaña. En perfiles separados se cambió usuario, workspace o respuesta a 401 y se disparó focus. El campo desapareció con el candidato aún instalado. También desapareció al vencer una sesión sintética de 5,5 s. Estas sondas sintéticas observan la retirada del campo, sin certificar cada cuadro del DOM ni una revocación SQL. P offline cubrió aislamiento, reinicio y degradación de almacenamiento. L access.ts mantiene comprobaciones de continuidad, generación, alcance, vigencia y preparación de OWNER antes de publicar. NV rotación real del alta durante waiting. P con Docker, las tres tandas de instalación comprobaron logout real en otra pestaña, nueva identidad y revocación de sesión mediante PostgreSQL durante waiting. La suite de actualización y privacidad cubrió readmisión, rotación e interrupción de descubrimiento. La sonda de cambio de alcance exactamente durante waiting sigue siendo sintética.

## 9. Detección y ciclo de cachés

L/T · En limpio se abrió la cuenta 3 y se observó mise-access nativa 30. En 2, marcador de 36 caracteres y versión 20. Antes de abrir Dexie, updates.ts:21–55 consulta indexedDB.databases si la longitud coincide. El activo debe responder ready por MessageChannel. sw.ts cuenta ventanas incluidas las no controladas y exige coincidencia con el emisor único. SKIP_WAITING recibe busy. Un worker anterior no entiende la consulta.

- T con una receta pendiente, ocultar databases, forzar rechazo de inventario u ocultar navigator.serviceWorker en el nuevo documento histórico en transición produjo aviso neutro, marcador de longitud 36 y cero llamadas API. Al restaurar la capacidad y reabrir, revisión y cola intacta en cada caso. Sin marcador, en ventana única, se consultó access, bootstrap y se llegó a revisión. L la ausencia omite la barrera, pero la autorización del editor también depende del marcador. No se demostró pérdida legítima.
- T dos barreras independientes en postMessage del documento. Abrir otra ventana 3 antes de enviar MISE_PREPARE_UPGRADE mantuvo v20 sin API. Retener la respuesta ready ya obtenida en un canal intermedio, abrir otra ventana 3 y liberarla permitió pasar a v30 con dos eventos mise-access-v2 en la otra. Ambos documentos eran nuevos, ninguno era un editor histórico. Se recuperó la cola en ambos ensayos. La fotografía de ventanas no es atómica. NV frecuencia natural o daño a una edición por esa carrera.
- P sin IndexedDB apareció el diagnóstico de almacenamiento. T rechazo sobre v30 en §14.
- T caché Workbox histórica única de 18 cuerpos y 720261 bytes. Cada fallo dejó esa caché más una mise-shell vacía reutilizada. Reparación y primera activación dejaron Workbox y 17 cuerpos por 724405 bytes. Tres revisiones sucesivas compatibles alterando el primer dígito de revision del manifiesto web a 1, 2 y 3. En cada waiting hubo tres cachés con 2169071 bytes de cuerpos. Tras cada cierre y navegación quedaron dos con 1444666 bytes. Cambió la clave mise-shell y desapareció la anterior, sin perder Durable ni su cola. L activate elimina solo otras mise-shell- y ejecuta clients.claim. No hubo crecimiento por activación correcta ni interferencia de Workbox. NV acumulación de revisiones distintas fallidas sin activación posterior. Tamaños sin sobrecarga de disco.

## 10. Fiabilidad de las pruebas

L/P · observe.test.mjs pasó 2/2 también de forma aislada. f2-browser espera adquisición antes del cierre y comprueba ausencia y readquisición. kitchen-update-edit exige lock, waiting inicial falso, aviso, valor y waiting final. kitchen-install conserva comprobaciones de texto, porciones, eventos, cola y efecto remoto. Llevar la pestaña al frente antes del clic reduce problemas de accionabilidad. La oferta inicial se valida, los diálogos posteriores se descartan y se cuentan las salidas. T se vio una segunda oferta idéntica. No se comprueba el contenido de cada diálogo secundario. identity.test.mjs drena rutas con unrouteAll({ behavior: "wait" }) tras las aserciones y antes de cerrar el contexto. No vi supresión de errores en ese drenaje. Sin IndexedDB prepareShell delega el diagnóstico al arranque habitual. No identifiqué una aserción esencial perdida en estos cambios. La repetición con Docker confirmó las tres tandas de instalación y el cierre de contexto en la general.

## 11. Controles independientes

| Comando desde la copia salvo Git | Resultado |
|---|---|
| pnpm install --offline --frozen-lockfile --ignore-scripts | D dos instalaciones completas por ronda, §3 |
| pnpm build | D ambos builds, incluye pnpm db:generate |
| pnpm --filter @mise/api exec prisma validate | D esquema válido |
| pnpm format:check, pnpm lint, pnpm typecheck | D correctos antes de añadir sondas temporales |
| pnpm test | P primer intento sin base, 55 aprobadas, 53 omitidas, un fallo en 31,676 s. Con Docker 133/133 en 215,997 s, sin omisiones. Pasaron el caso inicialmente fallido y ambas barreras del motor F8.1D. |
| pnpm test:offline | P 2/2 en ambas rondas, 24,508 y 19,606 s |
| node --test apps/web/test/observe.test.mjs | P 2/2 |
| pnpm db:migrate, pnpm --filter @mise/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script | D 7 migraciones desde vacío y diff vacío |
| bash apps/api/test/kitchen-migration.sh mise-f8-ve-nnisxop6 | P 10/10 clean, populated, missing, orphan, duplicate, wrong, absent, external, cycle y chain |
| node --test apps/web/test/kitchen-dialog.mjs | P 3/3 en 8,421 s |
| node --test --test-concurrency=1 apps/web/test/kitchen-{upgrade,update-edit,privacy}.mjs | P 6/6 en 24,414 s |
| node --test apps/web/test/kitchen-install.mjs | P 7/7, 7/7 y 7/7 en 31,975, 32,055 y 31,439 s. Siete escenarios distintos. |
| git diff --check y git diff --cached --check | D limpios |

## 12. Rendimiento acotado

D · Histórico 502,04 kB de JS, 158,28 kB gzip, 698,21 KiB y 18 entradas. Actual según Vite 511,42 kB y 161,23 kB gzip, CSS 5,75 kB gzip, 707,15 KiB y 17 entradas. Medición adicional sobre bytes finales con gzipSync de Node, JS 511423 → 159580 y CSS 19669 → 5733 bytes. Difiere de la estimación de Vite según compresión. Worker 3411 bytes y 1787 con gzip -nc. Avisos de chunk mayor de 500 kB e inlineDynamicImports obsoleto.

T · Recarga offline autorizada hasta ver Durable en 849 ms, una muestra. En cada revisión compatible se solicitaron los 17 recursos y sw.js incluso sin variar los cuerpos de los recursos. Las solicitudes no equivalen a transferencia de producción. En espera neutra mixta no hubo API en la ventana observada. En una actualización histórica, cero hasta waiting y dos access sin versión al abrir otra ventana y guardar. En compra compatible al reconectar se observaron access, push y pull de 3 durante la actualización. L sin polling o keep-alive añadido en el registro o el worker. T sin evidencia de bucle en estos intervalos breves.

P con Docker · Apertura offline de instalación en 872, 875 y 854 ms. Actualización completa con 18 solicitudes en cada tanda. Desconexión con 19, 20 y 19 solicitudes. Los demás negativos permanentes registraron 18 cada uno. En actualización con reintento de dos ventanas se observaron cuatro access, un bootstrap y un pull. Recarga offline sin API en 863 ms. Las muestras miden recorridos distintos al de §7.

## 13. Incidencias y repeticiones

- Infraestructura. Falló la anidación de Seatbelt y se ejecutó el perfil independiente. Docker sin socket en la primera ronda. El fallo general inicial fue «F8.1B competing original, revoked preview, suspended tab and incompatible server», Missing DATABASE_URL al instanciar el proveedor. Sin resultado funcional para ese caso.
- T documento mixto. Primer timeout de revisión a 6500 ms con bypass sin Network.enable, que entregó el script 2. Segundo timeout con Network.enable, documento 3 neutro pero sin candidato instalado antes del cierre. Otra ejecución confirmó que la primera reapertura a los 700 ms seguía en 2. Solicitar update al registro, esperar installed y cerrar recuperó la revisión. También funcionó solicitando update antes del primer cierre. No hay garantía de que un cierre por sí solo instale una versión aún no descargada. NV plazo de actualización espontánea.
- T cadena histórica y compra compatible. En ambas venció la espera de 600 g a 6500 ms con una porción base para dos personas. La vista indicaba 8/5 kg requeridos y 7/5 kg pendientes. Con dos porciones base ambas pasaron. Se conservó la exigencia de 600 g.
- T primera navegación a /health recibió ERR_HTTP_RESPONSE_CODE_FAILURE porque el servidor de estáticos devolvía 404 vacío. Al servir una respuesta de salud sintética 200 se verificó el origen de red de las tres rutas excluidas y la navegación SPA de control.
- Sin cambios de timeout, correcciones del producto ni alteraciones de pruebas permanentes. Las sondas temporales se ejecutaron por separado.

## 14. Clasificación

En la tabla, producción se refiere al bloqueo causado por cada fila individual. La publicación global queda pendiente.

| Caso | Grado y estado | Bloquea F8.2A | Bloquea cierre F8.1 | Bloquea producción |
|---|---|---|---|---|
| V81D-01 | P1 previo resuelto en A, B y cadena D/T con PostgreSQL, dos editores P | No | No | No por sí solo |
| V81D-02 | P2 previo resuelto en los seis negativos de Chrome | No | No | No por sí solo |
| V81D-03 | P2 previo resuelto para los predicados inspeccionados | No | No | No |
| Infraestructura SQL | Bloqueo inicial resuelto y controles completos | No | No | No |
| VE-01 inventario rechazado en perfil migrado | P2 recuperable, T | No | No por sí solo | Sí hasta validar compatibilidad de navegadores objetivo |
| VE-02 oferta histórica repetida y cierre sin candidato | P3, aviso y oportunidad de actualización | No | No | No por sí solo |
| Manifiesto sin SRI, Workbox residual y descargas repetidas | P3, compatibilidad y consumo | No | No | No por sí solos |
| Barrera no atómica entre dos documentos nuevos | T sin daño observado, riesgo residual | No | No | No por sí sola |

**VE-01.** En 3 ya sincronizado, con acceso vigente, marcador de 36 caracteres y mise-access 30, desconectar, guardar Prueba y cerrar. En la siguiente página, antes del JS, hacer que indexedDB.databases rechace con Error aunque la base sea accesible. Se esperaba acceso offline. Se mostró solo el aviso de actualización, cero API y longitud 36. Reabrir offline sin la inyección restauró Prueba y la misma operación. L updates.ts:21–55 consulta el inventario antes de saber que el perfil ya migró y el catch se limita a notify. I el aviso puede repetirse mientras persista el rechazo. No se demostró un navegador real permanentemente incompatible ni pérdida de datos. Verificar soporte efectivo del inventario en F8.4.

**VE-02.** En A y B aceptar cada confirm de actualización del histórico intacto produjo dos avisos iguales y dos respuestas busy, sin recarga. En el mixto sin waiting la reapertura pudo seguir en 2 (§13). Son limitaciones de experiencia del cliente distribuido y del ciclo del navegador. No se atribuye al worker nuevo la generación de los diálogos.

## 15. Límites y F8.4

Sin prueba física de PWA, móviles, bfcache, otros motores, suspensión prolongada, expulsión de almacenamiento, MIME y cachés de proveedor, redes reales ni auditoría externa de dependencias. Tampoco se midió la frecuencia natural de carreras ampliadas. Estos límites por sí solos no impiden desarrollo local.

## 16. Cierre técnico de F8.1

Recomiendo aprobar el cierre técnico local de F8.1. La segunda ronda cubrió los controles pendientes y demostró el efecto único tras reenvío con PostgreSQL. Mantener VE-01 y VE-02 en seguimiento para F8.4. La decisión formal de cierre queda en manos del propietario.

## 17. F8.2A

Recomiendo autorizar el avance local de F8.2A por separado. No se inició esa fase ni se implementaron invitaciones. Sin cambios de ROADMAP, commits ni despliegues.

## 18. Conservación

El único entregable es este informe, actualizado en la segunda ronda. Se comprobaron los contenidos de las otras 187 rutas, el índice lógico y el estado de Git contra las huellas iniciales. Sin cambios en archivos de implementación o pruebas permanentes. Procesos propios terminados. Contenedor efímero detenido por su ID, con cero coincidencias posteriores en docker ps -a. Retirada limitada a los temporales propios. Sin reiniciar ni reconfigurar servicios globales.

### Apéndice · Delta inicial

Estado, SHA-256 y ruta. Para reconstruir el inventario completo, tomar las 157 rutas del commit, sustituir las M y añadir las ??.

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
M bfffb350a8882a0fd021d1ed5cb54919b78adb0922d04c21093fc44c81ebc56b apps/web/src/main.tsx
M e557e03e755856a5d6252b10172476c20c3ccdfda2d7281f0c8b647cf6f1ac37 apps/web/src/plans.tsx
M e46eedb9417e5b93cfbba3b954143f364288ed037c6f9db3a111a291503e7f16 apps/web/src/recipes.tsx
M 0d7826f330a4a1fafe2c276737abafbe25b3d40ee9ff6474f1ab09ddf3eaa76d apps/web/src/session.ts
M d5602c1b16b90aa4e35fb910c29ded1b77b8e347e9edfc29f8aa13a839bb00c2 apps/web/src/shell.tsx
M 051b98e431a4a6129c169e93fa18220a6477dcc08748e86fa5cb8756c5b97440 apps/web/src/shopping.tsx
M 0fd351170385e3e62c25cf83a1546aab7a6e225ceff0b6d9b4f7f5aac9ca0345 apps/web/src/sync-panel.tsx
M 352b19fdbf156f46d466eab9f36792cedad2a41935e3c978141ee299338d3a07 apps/web/test/auth.test.mjs
M 643b9c78eb1200acced977daf81cf69db30b65ca0c633e38823951bf3ac5bbe5 apps/web/test/f2-audit.mjs
M fa107b7f05e564790485e0b46b4effc0ff634e0a9868b890cca5b7430f00347f apps/web/test/f2-browser.mjs
M 1e2c0d16caea1a5975d4fdb7ec3dbadfe085f966519e7016b3fa73179a3e425c apps/web/test/identity.test.mjs
M 753053aa24086be794a1b07bdce16f8f4f632d88d287c213ee8cca65f73ed32f apps/web/test/offline.mjs
M a45e5f53102da4e0eae91b4c4ae6dbb6f4b427b3383aa0ee28d570ba3993be18 apps/web/test/recipe-fixture.mjs
M ca99d510ec5b2b384b79ce82b890ecdb5c1857534aafc19e56ecaf0d36444034 apps/web/test/recipes.test.mjs
M f6543df47951a4040c4db19a8c8be84b900d0411ac83d7445bba194ffc7f5217 apps/web/test/recovery.test.mjs
M d9bbbb6bd4db8ae4650f0b92bf9f7f7558272b2acc96ea1608d9a83d02d39c56 apps/web/test/shopping-context.test.mjs
M d6e9436990c36d5ebf3f3aa189cb54b914111cf254770119f56e28f8bc78ab67 apps/web/test/shopping-edits.test.mjs
M 71b232c9c72acc99032e2d147fedb8a8f3a502eaa8551fd5d62d3d77d3ced499 apps/web/test/shopping-fixture.mjs
M c204193d7953ffca24a8666e03066b2b05037941577c1ce9e3fdc5d640299657 apps/web/test/stability.test.mjs
M 0494d073eb41b86a4055363f416eeb0836629c22cf6a7a0fa81ac3cbdf212c4c apps/web/test/sync.test.mjs
M bdd85739a0820a5288734aba8c5bf62e3ecc0247fa06af42a48aef0d8227acae apps/web/test/today.test.mjs
M 9a77afdabbbd8d1d72ab1acd1f49218fe49c7336d6536f3a16085c814b960403 apps/web/vite.config.ts
M 6708798c9245d2dd4d55e2a7f9ead0bb782f8c17bee9805cad27ef845f2dc847 docs/ARCHITECTURE.md
M af62103efee19beab58ecdf281401aa88ecba3f7ad7e761787b636561d54c07c docs/DEPLOYMENT-PLAN.md
M ae41009e20eaff3b4478f47c4b9f80f797074828e33f0aca3401c75dcb3557f6 docs/ROADMAP.md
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
?? 369257ade98b5e0300dec5f43a9d80e743e93c6533c72d709975536286ee9aea apps/web/src/sw.ts
?? 0b6aa5410705a4187b966cc4f3c6339f06384381619f1507dee917b9fbed8bc6 apps/web/src/updates.ts
?? 14414a10d7d0a6837b31d42438a5088b07f39b5c0cfd410ddf9e4a6336ce315e apps/web/test/kitchen-continuity.test.mjs
?? 3133c9640b826f9a276a4c98fec69212c0472a41d4b0b2eb99784e8ee3fc6134 apps/web/test/kitchen-dialog.mjs
?? cb5a01f7d980578aff75b9c89f21c3f277caf334f028aec5487a67c31fe8b0b5 apps/web/test/kitchen-install.mjs
?? efbfecf19f3c75fbd09e198f0bf538d77c4d51244e3924d344518ce28f36b0b5 apps/web/test/kitchen-integrity.test.mjs
?? f9552859a02b0a265ce0ddde8ac2adbc5d5e3caafca288ba124aa6884db09585 apps/web/test/kitchen-privacy.mjs
?? f6c0a6f6f87f0cfa0acbe6607cdc6ae9b45503a2bfd328e4aa016e1cfd685b2a apps/web/test/kitchen-profile.test.mjs
?? d75ededc1a58187941040d4567d11c894ae9558d592ede7dbfa4df6b6b7915b9 apps/web/test/kitchen-publication.test.mjs
?? b10416b2b68b2dbcc3260c179c25b370542b0f8fa2391e4b801aec187d438b3e apps/web/test/kitchen-update-edit.mjs
?? 0f6460dc1d9858ab9e830be9e55abe30ca46e0c360a41c87eb22a533cbdf41ae apps/web/test/kitchen-upgrade.mjs
?? 2374212922fdc808a22cdaeb6cf647127447f527d7264a02bb8e467e9f2d5a99 apps/web/test/kitchen.test.mjs
?? d68361a0a404a667ae1247a74a3641ad5ab9366fb8a6705b088264da9f68dac9 apps/web/test/observe.mjs
?? fe2192d26c72579872f95b232257722e2afb349a9094c3f5f445be5f12dd9c90 apps/web/test/observe.test.mjs
?? 30e98bbab0cbcd969fe0e9480f2ec8543f012029bdda1143b3bc8148ed84253c docs/AUDIT-F8.1.md
?? ed2a7d836a42b9a2070eeed4e372cac3bd2c3b52010425b2e13112d6aa1c8e96 docs/F8.1A.md
?? 16845fc4d85a1acc5b00fb75528d35521c5e4c45a42e66b10137e9a09f7d0816 docs/F8.1B.md
?? d53b6b91498eac15703d4d65509da92e7cd6e626b6468dc460c1b5e65e5e2000 docs/F8.1C.md
?? fda67ac9b123f3d991a3cebe2274d5d21d23862681da31889dd5a10fede4f2f3 docs/F8.1D.md
?? 4340de6f8e3571ae8d47ab098275ed193c28009e015f9eeed475ed67ac53a8ae docs/F8.1E.md
?? dd29d5bc167e2b31fbc00fb023bdf55e9c9a1cf8a098e15dfb17456f0633bd5e docs/VERIFY-F8.1C.md
?? 00c914505b0f06ac9ac8b0dc70eee90403b0b909c0acc3e42fc798cbedeca07d docs/VERIFY-F8.1D.md
```
