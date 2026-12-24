# Verificación independiente de F8.3

**Mantener F8.3 abierta y aplazar el inicio formal de F8.4.** V83-01 incumple [F8.0.1 §11](F8.0.1.md#11-pendientes-conflictos-y-sincronización) al cambiar de coordinadora. No observé pérdida de compras ni acceso cruzado en los casos probados. Producción sigue cerrada.

Base y HEAD `ed288a2`. Comparé el árbol local, incluidos shopping-poll.ts y shopping-poll.mjs sin seguimiento. Revisé AGENTS raíz, web y API, PRODUCT, ARCHITECTURE, ROADMAP, F8.0.1 §§11, 16 y criterios de salida y [F8.3](F8.3.md). Tomé F8.2A/B como antecedentes para permisos y transiciones. El delta operativo afecta a Engine, ShoppingPoll, SyncPanel y request. Sin cambios en SQL, API, contratos, store o editor de compras.

## V83-01 · P2 · El relevo omite Retry-After

Reproducción propia en Chrome, dos perfiles y tres páginas. Oculté a la titular, dejé dos pestañas de la invitada en Compras y respondí al primer pull periódico de la líder con 429 y `Retry-After: 120`. Tras 1,4 s sin reintento oculté solo la líder. La suplente ya estaba visible, sin foco ni acción manual. Registro en ms desde el inicio de la ventana, limitado a rutas y tiempos.

| Página | access | pull |
|---|---:|---:|
| Titular oculta | 0 solicitudes | 0 solicitudes |
| Líder inicial | 28 326 | 28 370 |
| Suplente | 29 781 | 29 804 |

Entre solicitudes de pull pasaron **1,434 s**. La segunda llegó antes del mínimo de 120 s incluso contando desde el envío de la primera. Riesgo de agravar la limitación por cuota con relevos repetidos. No observé dos líderes simultáneas.

[Engine.start](../packages/sync/src/index.ts#L221) guarda el contador y el temporizador por instancia. El aborto cancela el reintento. [ShoppingPoll](../packages/sync/src/shopping-poll.ts#L20) comparte únicamente el calendario de éxitos. Al tomar el lock, la suplente encuentra el plazo anterior vencido. Un disparador ordinario también puede cancelar el temporizador local. El límite de seis reintentos funciona en una instancia estable.

**Condición de cierre.** Conservar por ámbito el plazo mínimo y el presupuesto de reintentos al ceder el turno. Releerlos bajo el bloqueo de la base antes de enviar. Verificar con 429 en pull, relevo por ocultación y cierre, foco durante la espera y agotamiento. Exigir cero reintentos anticipados, un solo turno al vencer y aislamiento al rotar el alta. Si se pospone, aplicar la alternativa de §F8.3 y desactivar el sondeo hasta verificarlo.

## Señales ordinarias y consumo

En una cocina personal con Compras abierta durante 32 s observé cero solicitudes y cero locks de sondeo al inicio y al final. Al emitir juntos visibilitychange visible y focus, sin editar, aparecieron dos pares access/pull a 32 105/32 214 y 32 260/32 267 ms. Son turnos consecutivos. [El manejo de again](../packages/sync/src/index.ts#L231) ya existía en la base. Conviene agrupar señales equivalentes sin perder una revalidación posterior a un cambio real, cubierta por F81-02. La prueba sintética no indica la frecuencia de esa combinación en uso normal.

Medición HTTP local con Playwright request.sizes(), cabeceras y cuerpos en ambos sentidos. Una ventana de reposo por tamaño, tras sincronizar y hasta 400 ms después del último primer pull. Excluye preparación, acciones administrativas, TLS y costes externos.

| Cuentas | Páginas | access | pull | Bytes totales | Finales de pull en s |
|---:|---:|---:|---:|---:|---:|
| 2 | 3 | 2 | 2 | 5 429 | 20,28–23,86 |
| 5 | 5 | 5 | 5 | 13 595 | 23,59–26,93 |
| 10 | 10 | 10 | 10 | 27 217 | 19,81–27,70 |

En los tres ciclos hubo dos solicitudes por cuenta. Cero bootstrap, push o consultas administrativas. La suplente de la primera muestra aportó cero bytes. Para 5 y 10 cuentas usé una cocina compartida, comprobé un lock por perfil tras foco y empecé a medir 800 ms después, lo que explica tiempos relativos inferiores a 20 s. Las duraciones HTTP de pull fueron 11–35 y 9–22 ms respectivamente. El primer ensayo completó la ventana de cinco y falló al registrar la sexta cuenta por 429 de autenticación. Para diez repetí la preparación con una pausa de 62 s tras la quinta alta, sin cambiar cuotas.

## Coordinación, compras y bajas

- [Recorrido colaborativo](../apps/web/test/shopping-poll.mjs) en 86,61 s. Una líder y una solicitud pendiente en el perfil invitado. La espera no generó tráfico durante el ciclo. Al cerrar la líder, la suplente recibió el cambio de pollo de 200 g y la titular vio la sal marcada. El campo de 334 g sobrevivió y exigió decidir. Se eligió conservar la compra actual. Sin red, los totales 330 y 440 g aparecieron localmente. Al reconectar primero a la titular, la invitada vio conflicto. La prueba llega al conflicto y después expulsa a la invitada, sin resolver ese segundo conflicto. Se liberó el lock al ocultar, navegar, desconectar y detectar la baja. La invitada recuperó OWNER en su original.
- Sonda propia con Engine real, FixtureStore, IndexedDB simulado, Web Locks de Node y reloj acelerado. Con cursor inicial, las esperas en ms fueron 28 297, 22 658, 60 000, 60 000, 120 000, 29 312 y 28 391. El quinto pull periódico trajo un registro. En el último access se retiró hasOtherMembers. Total de ocho access, siete pull y cero locks finales. El test permanente de intervalos verificó también la clave nueva al rotar membershipId.
- Segunda sonda del motor. Retuve el primer pull periódico e hice que el transporte ignorase la cancelación. Ocultar abortó la señal y liberó el lock. La respuesta tardía con cursor distinto dejó el original intacto. Al volver, tras un éxito ordinario, siete 429 consecutivos con mínimo de 4 s produjeron seis esperas de 4 000, 4 000, 4 000, 4 567, 9 533 y 18 715 ms. No hubo octavo intento en la ventana.
- Sonda Chrome posterior al relevo de V83-01. Retuve un pull manualmente provocado por foco tras obtener un 200 real, expulsé a la invitada, reactivé la otra pestaña y liberé la respuesta 200 ms después. Desaparecieron las opciones de Pollo en ambas y no reaparecieron al comprobar un segundo después. Cero locks de sondeo, access de la invitada en OWNER. El bloqueo de turno puede retrasar la detección. Esta secuencia demuestra el estado final tras el commit, sin asumir que el cliente ya conociera la baja al recibir el 200.

- **Recuperación independiente en Chrome, 9,06 s.** Registré sin red 311 g y 422 g en dos cuentas, recargué la invitada todavía desconectada y recuperé 422 g en el alcance Día, sin líder. Reconecté a la titular y luego a la invitada. El conflicto mostró local 422 y servidor 311. Tras confirmar «Conservar mi edición» y provocar foco en la titular, ambas mostraron 422 g y la invitada quedó con cero pendientes.

## V83-02 · P3 · F5.2 depende del momento del acuse

[El caso original](../apps/web/test/shopping-manual.test.mjs#L199) pasó sin cambios en 4,62 s. Otra ejecución con la CPU del segundo perfil ralentizada 4× por CDP pasó en 4,97 s. Desde la instrumentación del segundo perfil hubo dos secuencias access/push/pull y un access/pull final. Cocina personal, sin líder periódico.

**Comparación controlada.** Compilé por separado el archivo Git de ed288a2 y la copia con el delta. En ambos repetí la secuencia hasta renombrar Aceite a Vinagre. Retuve el 200 real de push hasta 150 ms después de cerrar y reabrir las opciones. Liberé el acuse, esperé «Sincronizado», introduje 1/3 y pulsé «Registrar compra». A los 700 ms ambos mostraron un aviso «La compra cambió», cero coincidencias de «Comprado 1/3 L» y el campo intacto en 1/3. La sonda distingue los dos estados de UI sin esperar los 30 s del test permanente.

[El editor](../apps/web/src/shopping.tsx#L642) fija la revisión al abrir. [sameRevision](../apps/web/src/shopping.tsx#L41) compara también draftId y remoteVersion. El acuse propio puede cambiar esa identidad antes de registrar el total. Es una explicación reproducible de la espera de la línea 220, anterior al pull manual. No demuestra la causa de aquella ejecución ni una regresión de F8.3. Conviene probar por separado la apertura tras el acuse y la apertura con acuse pendiente, comprobando la propuesta y la decisión explícita. Aumentar el timeout no resuelve ese estado.

## Entorno y ejecución

Dos copias de git archive, con el delta de apps y packages superpuesto solo en la candidata. Dependencias locales clonadas sin instalación ni descargas. env -i, HOME y TMPDIR temporales, Node 24.14.0, pnpm 11.21.0 directo, Chrome 159.0.8154.113, Seatbelt para loopback y sockets Unix locales. Docker local con imagen precargada 84962f84a57f, --pull=never, --rm, tmpfs y PostgreSQL 17.12 en 127.0.0.1:55864. Las tres URL se limitaron a mise_test sintética. Sin .env habitual. El primer intento de pnpm abortó al comprobar las dependencias clonadas. Se fijó pnpm_config_verify_deps_before_run=false para usar las existentes.

- Pasaron `pnpm db:migrate` (ocho migraciones), `pnpm build`, `pnpm lint`, `pnpm typecheck` y `git diff --check ed288a2`. Build también en la base. Avisos de tamaño de chunk y opción obsoleta de Vite.
- `node --test --test-concurrency=1 apps/web/test/{shopping-poll.mjs,sync.test.mjs,today.test.mjs}` pasó 8/8, sin omisiones, en 93,97 s. Hoy solo descargó el módulo local al navegar.
- `node --test --test-concurrency=1 --test-name-pattern="remote pull merges|F5-05 offline manual|persisted show, suspended" apps/web/test/{shopping-manual.test,slow,kitchen-integrity.test}.mjs` pasó 5/5 en 33,75 s. Tres casos permanentes, incluido F81-02 con fallo de access por foco. La copia temporal slow repitió también F5-05 sin ralentización.
- Sondas temporales con `node --test --test-concurrency=1 apps/web/test/{audit,solo}.mjs` y `node --test apps/web/test/<sonda>.mjs` para timer, cancel, ack en ambas versiones, load, ten y resolve. Los resultados de diagnóstico se interpretan por sus mediciones, aunque la sonda termine correctamente.
- Al terminar detuve el contenedor y comprobé su ausencia.

## Límites y siguiente decisión

Muestras de un ciclo en un equipo, contextos separados de Chromium y visibilidad simulada mediante propiedad y evento. Los tiempos largos se ensayaron con reloj acelerado. No se midió contención SQL sostenida ni se simuló suspensión del sistema. El titular inmóvil de una cocina personal depende del siguiente disparador ordinario para descubrir al primer invitado. Una baja offline depende de revalidación o vencimiento. Sin repetir suite completa, matriz histórica de permisos, actualización PWA entre versiones, restauración ni pruebas en dispositivos físicos.

Para reconsiderar el cierre basta una verificación focalizada de V83-01 y del tráfico tras el relevo, preservando F81-02 y los turnos con ediciones pendientes. Mantener V83-02 en seguimiento separado. El roadmap queda intacto. F8.4 y producción siguen pendientes.
