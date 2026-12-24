# Verificación independiente de F8.3.2 · 24 de diciembre de 2026

**Aprobado para cerrar F8.3 localmente e iniciar F8.4.** Se cierran los dos P2 en la candidata sobre `ed288a2`. Pasaron 47/47 pruebas dirigidas, sin cancelaciones ni omisiones. No inicié F8.4 ni modifiqué el roadmap. Producción sigue cerrada.

## Evidencia de los dos P2

### V83-01 · El relevo respeta la espera y el presupuesto

Reproduje la secuencia de [VERIFY-F8.3](VERIFY-F8.3.md) mediante un cliente temporal propio con Engine.start, request, ShoppingPoll, IndexedDB y Web Locks de Chrome. Tres pestañas del mismo contexto, reloj de Playwright y rutas interceptadas. Tras el primer pull periódico con 429 y `Retry-After: 120`, oculté la líder por propiedad y evento, cerré la sucesora a los 80 s y envié foco a la tercera a los 119 999 ms. Comprobé el relevo consultando los locks. Hasta entonces solo constaba el par inicial. A los 120 000 ms se añadió exactamente un access y un pull, con retorno a ready.

En Chrome y Node alterné dos conexiones durante siete fallos 429 en pull. Verifiqué cada plazo de 120 s, el contador de 1 a 7 y el bloqueo de la señal ordinaria a 1 ms del vencimiento. Cinco minutos después del último plazo, poll y startup seguían sin producir un octavo intento. Una nueva alta pudo sincronizar sin borrar el agotamiento anterior. Al restituir la identidad original, una orden ordinaria reabrió el ciclo. La prueba permanente de 503 cubrió además los límites del jitter.

### F8.3.2 · Directa y sondeo comparten un único turno vencido

Sonda independiente de [las pruebas permanentes](../apps/web/test/shopping-retry.test.mjs). En vez de retener access, ocupé el lock de la base antes de ambos solicitantes. Cerré la conexión que recibió el 429 inicial, comprobé el bloqueo a 119 999 ms y a 120 000 ms encolé los dos Engine.run en el orden indicado. Observé primero uno y después dos solicitantes pendientes con navigator.locks.query antes de liberar el lock. Usé el disparador poll explícito y la llamada directa sin coordinadora. Chrome procesó Retry-After en formato fecha HTTP mediante request. Node usó HttpError de 120 000 ms, fake-indexeddb y Web Locks. En ambos controlé Date.now y simulé transporte y acuses.

Recuentos de access / push / pull al vencer, excluidos el 429 inicial y las órdenes nuevas.

| Primero | Compra en espera | Chrome | Node |
| --- | --- | --- | --- |
| Directa | No | 1 / 0 / 1 | 1 / 0 / 1 |
| Sondeo | No | 1 / 0 / 1 | 1 / 0 / 1 |
| Directa | Sí | 1 / 1 / 1 | 1 / 1 / 1 |
| Sondeo | Sí | 1 / 1 / 1 | 1 / 1 / 1 |

En los ocho casos desapareció la espera y quedó vacía la outbox. Una directa nueva añadió 1 / 0 / 1 antes del siguiente plazo periódico. Guardar otra compra y ordenar sincronización añadió 1 / 1 / 1. Comparé las operaciones completas, incluidos UUID y contenido, y releí los nombres desde la otra conexión tras el acuse.

**Edición tardía.** En ambos entornos intercalé un tercer solicitante del lock entre sondeo y directa. Tras terminar el sondeo y comprobar que el reintento ya se había eliminado, guardé una compra antes de dar paso a la directa ya en cola. La secuencia posterior al 429 fue access, pull, access, push, pull. Se envió la operación exacta una vez y la cola quedó vacía. Este segundo turno es necesario.

La lectura de [Engine.run](../packages/sync/src/index.ts), [ShoppingSchedule](../packages/sync/src/shopping-poll.ts) y [RetryWindow.turn](../packages/sync/src/retry.ts) concuerda con los resultados. El éxito compartido final publica el siguiente plazo bajo el lock antes de retirar la espera. El sondeo relee ese plazo. La directa que observó un reintento ya consumido comprueba si hay trabajo pendiente antes de omitirlo.

## Revisión de los ajustes de prueba

- [kitchen-transition](../apps/web/test/kitchen-transition.mjs) lee meta sin borrar el registro, exige 429, un fallo y ausencia de accept. Conserva el pull y el bloqueo por huérfano, espera, conflicto, incompatibilidad y rechazo tanto al entrar como al salir. En copia temporal añadí Retry-After de 2 s y otro clic inmediato. Tras 250 ms aún quedaban 1674 ms, seguía el aviso y no hubo access, sync ni accept. El recorrido completo pasó 1/1 con las aserciones posteriores intactas.
- [kitchen-integrity](../apps/web/test/kitchen-integrity.test.mjs) separa los fallos 429 y 500/502/503/504 mediante recuperación comprobada. Exige pull correcto, estado sincronizado y texto privado conservado tras cada uno. [f2-audit](../apps/web/test/f2-audit.mjs) usa una base nueva por código para asegurar que se inyecta el error correspondiente. Estos casos dejan de representar una caída continua. El agotamiento se comprobó por separado con 503 y 429 sucesivos. No se amplió ningún timeout.
- [sync.test](../apps/web/test/sync.test.mjs) añade cobertura sin retirar casos. Chrome permanente fuerza la competición real de temporizador y directa sin edición. La matriz independiente amplía esa cobertura con productos manuales reales de LocalStore. No encontré indicios de regresión ocultos por los ajustes.

## Ejecución y aislamiento

Dos copias de git archive de ed288a2, delta local superpuesto solo en la candidata y dependencias clonadas sin instalación. Comparé los archivos modificados y nuevos de apps y packages con el original. Entorno env -i, HOME y TMPDIR temporales, pnpm_config_verify_deps_before_run=false, Seatbelt para loopback y sockets Unix. Node 24.14.0, pnpm 11.21.0 y Chrome 159.0.8154.113. PostgreSQL 17.12 local en Docker, imagen 84962f84a57f, --pull=never, --rm y tmpfs. Las tres URL apuntaron a mise_test en 127.0.0.1:55868. Cero tablas públicas de partida y ocho migraciones existentes aplicadas. Contenedor detenido y ausencia verificada. Copias, perfiles y sondas temporales eliminados.

Pasaron `pnpm db:migrate`, `pnpm build` en ambas copias, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `git diff --check ed288a2`. Vite avisó del chunk superior a 500 kB y de inlineDynamicImports obsoleto. Precaché candidata de 18 entradas y 730,29 KiB.

```sh
# 8/8 · 134,44 s
node --test --test-concurrency=1 apps/web/test/{kitchen-transition,kitchen-sharing,kitchen-privacy,offline,f2-browser,shopping-poll}.mjs
# 9/9 · 44,52 s
MISE_PREVIOUS_DIST=$PWD/../prev/apps/web/dist node --test --test-concurrency=1 --test-name-pattern=F81-02 apps/web/test/kitchen-{integrity.test,publication.test,dialog,update-edit}.mjs
# 28/28 · 6,08 s
node --test --test-concurrency=1 apps/web/test/{sync.test,f2-audit,shopping-retry.test}.mjs
# 2/2 · 0,58 s
node --test --test-name-pattern="F81-01 revision|F81-01 authorization" apps/web/test/kitchen-integrity.test.mjs
```

El recorrido colaborativo con temporizadores reales y PostgreSQL duró 87,92 s. Dos usuarios y tres pestañas produjeron dos access y dos pull en el ciclo vacío, 5433 bytes HTTP sumando solicitudes y respuestas. La suplente no emitió tráfico. Pasaron relevo, conflicto offline y expulsión.

Sondas adicionales fuera del recuento mediante `node apps/web/test/check.mjs`, `node apps/web/test/extra.mjs`, `node apps/web/test/late.mjs` y `node --test --test-name-pattern="blocks both" apps/web/test/early.mjs`. En la preparación de extra, la respuesta con el alta nueva para la conexión anterior provocó el 401 esperado por identidad distinta. Corregí la identidad simulada antes de probar la reapertura. El primer salto del reloj congelado tampoco disparó el sondeo inicial. Avancé 200 ms para inicializar los temporizadores y exigí observar el 429 antes de medir el relevo.

## Límites

El historial real informó persisted=false por no-store. La restauración persistida se cubrió con eventos sintéticos. Las carreras controladas prueban coordinación dentro del mismo perfil y origen, sin simular suspensión del equipo. Sin repetir auditorías históricas ni suite general. Se mantienen [V83-02 para F6.4 y las señales redundantes para F6.6](ROADMAP.md). Ninguno bloquea el paso a [F8.4](F8.0.1.md).
