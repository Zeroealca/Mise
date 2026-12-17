# Mise · Revisión técnica independiente de F3

17 de diciembre de 2026 · Árbol local sobre `751aef0`, incluidos los archivos nuevos sin seguimiento. El SHA identifica la base. La entrega de F3 todavía no tiene commit.

## 1. Veredicto ejecutivo

**NO APROBADO.** Dos problemas P1 impiden cerrar F3. Una receta guardada sin conexión puede perder la asociación entre cantidades y nombres cuando desaparecen ingredientes. Además, una acción presentada como aceptación de la versión del servidor puede borrar la única copia de una receta rechazada. Ambos caminos se reprodujeron con Chrome e IndexedDB reales. No observé exposición entre cuentas ni escrituras parciales en PostgreSQL.

| Decisión | Recomendación |
| --- | --- |
| MVP y cierre técnico | Corregir los dos P1 y repetir sus regresiones antes de aprobar. |
| Migración en Neon | SQL aditivo apto para ensayo autorizado. Mantener en pausa la aplicación real hasta revisar la corrección y reconfirmar el esquema. |
| F4 | El modelo admite planificación. Esperar al cierre de F3 para que el planificador no consuma borradores con referencias irresueltas. |
| Aceptación del propietario | Los [diez criterios](ROADMAP.md#criterios-de-aceptación-manual-de-f3) continúan pendientes. |

Revisión realizada por el mismo asistente que implementó F3. La independencia corresponde al método de contraste, con copia limpia, nuevas entradas, fallos inyectados y comprobaciones de estado intermedio. No hubo un segundo revisor humano. Alcance limitado a F3 y sus puntos de contacto con F2.2.

## 2. Hallazgos y evidencia reproducible

### F3-01 · P1 · Se pierde el nombre que identificaba cada cantidad pendiente

**Impacto.** La receta conserva UUID, posiciones y cantidades, pero dos líneas quedan indistinguibles por nombre. La persona que retoma el trabajo tiene que recordar qué correspondía a cada UUID. Es posible guardar una sustitución equivocada. El servidor protege la integridad de las recetas ya confirmadas. El problema afecta al borrador local pendiente.

**Reproducción A, baja remota.** Se repitió dos veces con el mismo resultado.

1. Crear Comino y Canela en el catálogo, sin recetas activas que los referencien. Sincronizar el primer perfil.
2. Sin red, guardar «Salsa» con Comino de 1/3 g y Canela de 3 g. Usar «Mezclar» como único paso y comprobar una operación pendiente.
3. Mientras el perfil sigue offline, eliminar ambos ingredientes mediante el servicio de sincronización con el mismo propietario y las versiones vigentes. Las dos bajas son válidas para el servidor.
4. Reconectar el perfil, esperar el rechazo y recargar. El detalle muestra «Ingrediente no disponible · 1/3 g» e «Ingrediente no disponible · 3 g». Ambos selectores muestran «No disponible». Guardar de nuevo pide sustituir el ingrediente.
5. En IndexedDB quedaron dos tombstones con payload nulo, una operación con `missing-ingredient`, las dos cantidades intactas y cero copias en recovery. Ninguno de los dos nombres se encontró en remote, drafts, outbox o recovery. La API normal de recuperación no ofrece el vínculo anterior.

**Reproducción B, duplicados concurrentes.** Con dos contextos de Chrome de la misma cuenta, ambos sin red, crear Tomate y Pimiento con UUID distintos en cada perfil. Guardar «Sopa roja» en A y «Sopa verde» en B. En B crear también Ajo. Reconectar A y después B.

- B recibió dos `duplicate` y un `missing-ingredient`. Ajo avanzó independientemente. Los dos borradores de catálogo y la receta estaban disponibles antes de resolver.
- Siguiendo la [guía de recuperación](ARCHITECTURE.md#f3--recetas-e-ingredientes), aceptar el servidor en ambos conflictos de catálogo y recargar antes de editar la receta. Quedaron un borrador, una operación y cero copias de recuperación. Ninguno de los dos UUID referenciados por la receta coincidía con los ingredientes de remote. Ambos selectores ofrecían exactamente las mismas alternativas sin indicar qué ingrediente reemplazar.
- Como control, con un solo duplicado y conociendo su nombre, seleccioné el Tomate canónico, guardé y confirmé «Conservar mi edición». Ambas recetas terminaron vinculadas al mismo UUID, con cero pendientes. La recuperación manual es viable cuando la relación original aún se conoce.

**Causa.** [La línea solo guarda ingredientId](../packages/validation/src/recipes.ts#L28). [La vista omite tombstones](../packages/sync/src/store.ts#L147) y [merge reemplaza el valor](../packages/sync/src/store.ts#L445). [resolve](../packages/sync/src/store.ts#L317) elimina la cadena y el borrador al elegir remoto sin comprobar dependientes, aunque [append](../packages/sync/src/store.ts#L228) sí protege el borrado normal. El [detalle](../apps/web/src/recipes.tsx#L296) y el [editor](../apps/web/src/recipes.tsx#L530) dependen del catálogo activo. El [test local existente](../apps/api/test/recipes.test.mjs#L115) ya conoce el sustituto y lo suministra directamente.

**Corrección mínima propuesta.** Retener, dentro del ámbito de la cuenta y el espacio, el último nombre conocido por UUID mientras una edición pendiente lo necesite. Preservarlo también durante pull, bootstrap y resolución del catálogo. Mostrar el nombre anterior junto a cada línea que necesite sustitución y pedir una reasignación explícita. Impedir descartar la última correspondencia antes de completar o archivar esa decisión. Conservar intactas las operaciones posiblemente enviadas. Generar una nueva intención solo al resolver. No hace falta fusionar automáticamente ni reactivar ingredientes eliminados.

**Prueba de salida.** Repetir A y B, cerrar el perfil entre la recepción de bajas o resolución del catálogo y la reparación, verificar ambos nombres y cada pareja cantidad/unidad antes de elegir, resolver y comprobar las referencias finales en ambos clientes y PostgreSQL.

### F3-02 · P1 · Aceptar una versión inexistente elimina la única receta

**Reproducción.** Continuar la reproducción B con la receta nueva rechazada. Cancelar el editor y, en el rechazo de la receta que indica «Servidor: Sin datos», pulsar «Aceptar versión del servidor». Confirmar «¿Resolver todas las ediciones pendientes de este elemento?». La cola pasó de uno a cero. Tras la acción había cero borradores, cero copias de recuperación y ninguna aparición de «Sopa verde» en los cuatro almacenes inspeccionados. El servidor había rechazado el alta y carecía de una versión canónica recuperable.

**Alcance.** Hubo clic y confirmación. El mensaje no comunica que se va a descartar la única copia. A diferencia de aceptar una versión existente, aquí no hay contenido que la sustituya. No observé un borrado automático por reconexión.

**Causa.** [SyncPanel](../apps/web/src/sync-panel.tsx#L245) permite siempre la opción remota para rechazos compatibles. [LocalStore.resolve](../packages/sync/src/store.ts#L328) admite remoteVersion cero y elimina entradas y borrador sin archivarlos. El recibo de rechazo con registro nulo no recupera la receta.

**Corrección mínima propuesta.** Distinguir ausencia de registro, baja y versión activa. Sin registro, priorizar «Corregir receta». Reservar el descarte para una acción con nombre, efecto y alcance explícitos. Archivar en recovery el agregado y su cadena en la misma transacción antes de retirarlos. Mantener la comprobación de revisión de F2. Probar cancelar, corregir, descartar, recargar y recuperar sin envío automático.

### F3-03 · P2 · Cierre voluntario sin aviso de cambios en el formulario

Con la cola vacía, abrir una receta sincronizada, modificar el primer paso y pulsar «Cerrar sesión». Chrome llegó al ingreso con cero diálogos y cero borradores. [Cancelar](../apps/web/src/recipes.tsx#L122) pide confirmación, pero [logout](../apps/web/src/main.tsx#L216) solo observa el número de operaciones. El producto documenta que solo se conserva lo guardado. Este caso afecta a texto no guardado y no invalida la persistencia de la outbox.

**Propuesta.** Consultar el estado modificado de ambos formularios antes de una salida voluntaria. Aclarar qué texto se perderá y qué pendientes ya están guardados. Nunca demorar el bloqueo por revocación, expiración o cambio de identidad.

### F3-04 · P3 · La prueba de cambio de cuenta observa principalmente el resultado final

El [recorrido de recetas](../apps/web/test/recipes.test.mjs#L180) comprueba el DOM después de recargar y la desaparición de una receta ya eliminada. Por sí solo tiene poca capacidad para detectar una exposición transitoria de una receta activa. [La regresión de identidad](../apps/web/test/identity.test.mjs#L122) sí utiliza un observador con un recurso de prueba. Incorporar la sonda de la sección 4 con una receta visible y examinar los UUID enviados. No se reprodujo una exposición.

## 3. Pruebas automatizadas del proyecto

Copia temporal de los archivos versionados y nuevos, sin .env ni dependencias preinstaladas. Node **24.14.0** de .nvmrc y CI, pnpm **11.21.0**, Chrome **159.0.8154.59**, PostgreSQL **17.12**. Variables de conexión sustituidas por loopback antes de instalar o ejecutar Prisma.

| Comando | Resultado |
| --- | --- |
| pnpm install --frozen-lockfile | Pasó en copia limpia. |
| pnpm format:check, pnpm lint, pnpm typecheck | Pasaron. |
| pnpm test | 45/45 desde cero y 45/45 sobre F2 poblada, sin omisiones. Misma suite repetida. |
| pnpm test:offline | Primer intento con una prueba aprobada y otra cancelada por el límite de 60 s en f2-browser.mjs. Segunda ejecución sin cambios de producto, 2/2 en 19,36 s. Causa del primer timeout sin determinar. |
| pnpm build | Pasó. Diez entradas de precaché. |
| pnpm audit | Sin vulnerabilidades conocidas reportadas. |
| git diff --check | Pasó en el repositorio original. Los archivos nuevos se inspeccionaron aparte. |

Las pruebas existentes verifican el recibo del segundo editor, la restauración y el orden de los envíos. La prueba SQL existente provoca un fallo posterior con un UUID inválido. El caso local de duplicados simula los rechazos. Las sondas adicionales usaron transacciones reales y el formulario productivo. En una primera sonda se buscó el estado de pendiente como texto aislado aunque comparte párrafo con la categoría. Se corrigió únicamente el selector de la sonda y se repitió el recorrido.

## 4. Comprobaciones independientes del agente

**Privacidad.** Con una receta «Plato secreto» y «Trufa secreta» pendientes en A, instalé un MutationObserver antes de cambiar la sesión a B. Desde el cambio del marcador público no se detectó el saludo de A ni los nombres privados en las mutaciones observadas. La búsqueda en B no mostró la receta. Cero pushes bajo B. Al regresar a A se registró un solo envío con los dos operationId originales. Tras un 401 inducido en access, la página ocultó la receta y al recargar offline quedó bloqueada. Cerrar sesión sin red ocultó la receta y conservó una operación. Las regresiones oficiales cubren cierre, revalidación y aislamiento adicionales. El observador de DOM no certifica cada fotograma físico.

**Autorización.** Se conservaron [el contexto y la guardia](../apps/api/src/sync/sync.module.ts#L50), [membresía, rol y bloqueo](../apps/api/src/sync/sync.service.ts#L44) y la comprobación de ingredientes activos dentro del espacio. Las pruebas rechazaron escritura ajena y referencia cruzada al UUID de un ingrediente existente en otro espacio. No encontré acceso cruzado reproducible.

**Offline y disponibilidad.** Chrome con IndexedDB y worker reales. El recorrido oficial creó y eliminó sin red, recargó y reabrió la pestaña. En la sonda adicional guardé una modificación después de cada recarga con 502, 503, 504 y petición retenida hasta el timeout de 12 s. navigator.onLine siguió verdadero, quedó una operación local en cada caso y al retirar el fallo se recuperó automáticamente. Sin PIN. La reapertura de pestaña con recetas y el reinicio de perfil con datos de F2 son pruebas distintas.

**Atomicidad local.** Aborté la transacción real de IndexedDB al añadir a outbox tras modificar el paso. El formulario mostró el aviso de espacio insuficiente. Cero drafts y cero entradas de cola. Se conservó el editor y fue posible volver a guardar. Se simuló el error, sin llenar el disco.

**Atomicidad del servidor.** Con una receta existente de cinco líneas y tres pasos, una extensión temporal del cliente Prisma lanzó una excepción primero en recipeStep.createMany, después en syncReceipt.create en otra ejecución. Se compararon raíz, hijos ordenados, conteos de eventos y recibos y cursor antes y después de cada fallo. Coincidieron en ambos casos. Puntos revisados en [persist](../apps/api/src/recipes/persist.ts#L54) y [SyncService.apply](../apps/api/src/sync/sync.service.ts#L175).

**Reintento y concurrencia.** Intercepté un push de ingrediente y receta después de recibir HTTP 200 del servidor y aborté la entrega al navegador. Hubo dos peticiones con los mismos dos UUID y cero pendientes al recuperar. En otra prueba dos escrituras de base 1 rotaron de manera distinta ingredientes y pasos. Hubo un applied y un conflict con el mismo registro canónico. El orden SQL coincidió con el ganador. Sobre 400 altas iniciales quedaron 401 eventos, cursor 401 y 402 recibos. Se mantienen los controles de revisión de F2 para ediciones obsoletas, sucesivas y restauración. No observé sobrescritura silenciosa en esas carreras.

**Interfaz.** Formularios de 375 × 812 en claro y 1366 × 768 en oscuro sin desbordamiento horizontal medido. Se usaron etiquetas, controles de orden y botones accesibles por nombre. Se probaron categorías múltiples, catálogo, detalle, escalado, cancelación, eliminación y estados vacíos. El error de dependencia se anuncia, pero no identifica la línea perdida. Sin certificación WCAG completa, dispositivos físicos ni lector de pantalla. No aparecen funciones excluidas del alcance.

## 5. Integridad del modelo y cantidades

[Contratos Zod](../packages/validation/src/recipes.ts#L22) y [aritmética](../packages/domain/src/index.ts#L4). Nombres recortados de 1 a 120 caracteres. Categorías únicas y no vacías. Porciones enteras positivas y kcal enteras no negativas o null, hasta 2 147 483 647. Al menos una línea y un paso, identificadores únicos en cada colección y posiciones contiguas desde cero. Unicidad del catálogo por espacio, NFC, minúsculas y espacios normalizados con acentos preservados. Renombrar conserva UUID. La baja de ingredientes con referencias activas se rechaza.

| Cantidad base para tres | Dos | Cuatro | Siete |
| --- | --- | --- | --- |
| 1/3 taza | 2/9 | 4/9 | 7/9 |
| 1/2 cucharadita | 1/3 | 2/3 | 7/6 |
| 1,5 kg | 1 | 2 | 7/2 |
| 0,125 l | 1/12 | 1/6 | 7/24 |
| Al gusto | Al gusto | Al gusto | Al gusto |

Se repitió la secuencia 2, 4, 7 desde la base sin deriva. Comparé el texto exacto en PostgreSQL y el agregado deserializado en IndexedDB con las entradas originales. Tras mover líneas y pasos en Chrome se conservaron UUID y cantidades. La aritmética interna usa BigInt y el protocolo solo transporta cadenas o null. Se rechazaron cero, signos negativos, denominador cero, exponente, separadores múltiples y 5000 dígitos. El máximo probado de doce cifras por lado con destino 2 147 483 647 produjo una fracción exacta.

0.5 y 1/2 escalan igual. La huella del recibo distingue escrituras textuales distintas. El reintento debe conservar el texto y el UUID originales. El resultado de scale puede exceder las doce cifras admitidas a la entrada. Es seguro para la vista actual, que recalcula desde el original. No reingresar el texto de presentación para seguir operando.

## 6. Preparación para F4 y F5

No encontré impedimentos estructurales para filtrar por categoría, elegir semanas sin un límite impuesto por Recipe ni ajustar personas desde porciones base. Al crear planes, capturar la versión y el contenido completo, incluidos nombres de ingredientes, cantidades originales y unidades. Un UUID o un tombstone por sí solos no mantienen el significado histórico ante renombrados o bajas. Evitar seleccionar borradores con referencias pendientes de reparación.

Para compras, agrupar por identidad de catálogo dentro del espacio y dimensión compatible. Dos recetas con el mismo UUID pueden compartir grupo. Conceptualmente 500 g + 1/2 kg dan 1000 g y 250 ml + 3/4 l dan 1000 ml. La representación permite esos cálculos con racionales y factores enteros. Mantener separados masa, volumen, unidades domésticas incompatibles y al gusto. Si se reutiliza el nombre tras una baja, el nuevo UUID sigue siendo otra identidad. No se implementaron ni probaron algoritmos de planificación o compras.

## 7. Migraciones y preparación de Neon

[SQL revisado](../apps/api/prisma/migrations/20261217000000_recipes/migration.sql). Adición de un enum, cuatro tablas, cuatro PK, cinco índices secundarios, cinco FK y cuatro CHECK. Sin cambios en los archivos de migraciones anteriores. Las claves compuestas incluyen workspaceId. Las reglas de orden contiguo, unidades, actividad y normalización dependen además del servicio.

- Proyecto 55881 en loopback. Apliqué identidad y sync, ejecuté 13 pruebas de autenticación y sincronización para poblar F2 y apliqué solo recetas. Coincidieron conteos y huellas ordenadas de cuatro usuarios, dos cuentas, dos sesiones, una verificación, cuatro espacios con sus cursores, cuatro membresías, 47 eventos y 59 recibos.
- Proyecto 55882 en loopback. Las tres migraciones se aplicaron desde vacío.
- Ambos reportaron 13 restricciones validadas y nueve índices válidos en las tablas nuevas. Prisma migrate diff entre datasource de prueba y esquema no detectó diferencias. El catálogo PostgreSQL complementó la comparación de Prisma.

**Neon.** No se accedió al servicio. Antes de autorizar, repetir sobre el artefacto corregido el [procedimiento de F3](F3.md#procedimiento-de-neon-pendiente-de-autorización), verificar respaldo restaurable, rama y rol, historial y drift contra F2, migración pendiente única y huellas posteriores. Si se mantienen las correcciones en el cliente, los hallazgos no obligan por sí mismos a modificar el SQL. Los dos proyectos, contenedores, redes, volúmenes y la copia temporal con las sondas se retiraron.

## 8. Rendimiento y consumo

| Medición independiente | Resultado |
| --- | --- |
| Entrada JS minificada, sin compresión HTTP / gzip estimado por Vite | 480,00 / 150,35 kB |
| Recetario / gzip | 11,34 / 3,89 kB |
| Módulo compartido de formulario / gzip | 41,21 / 14,31 kB |
| CSS / gzip | 14,82 / 3,83 kB |
| Precaché generado | 10 entradas, 546,12 KiB |
| Navegación inicial de escritorio | 553 714 bytes de cuerpos y 555 514 bytes de transferSize para HTML, CSS y cuatro JS según Resource Timing en loopback sin compresión. |
| Recuperación oficial de Pan casero | Cuerpos de solicitud de 908 y 683 bytes, iguales al informe inicial. |

La medición de navegación excluye API, instalación del worker en segundo plano y tráfico de TLS. No es el coste total de instalar la PWA. No se deben sumar directamente precaché y navegación, que pueden compartir recursos.

**Volumen.** Creé 300 recetas de cinco ingredientes y tres pasos y 100 ingredientes mediante el servicio de sincronización. El bootstrap inicial devolvió 400 769 bytes de JSON y el primer pull vacío 100. Buscar «Item 88» dejó 15 recetas en unos 29 ms en una medición de escritorio desde completar el control hasta observar el DOM filtrado. Tras editar una receta se observaron respuestas de 1356 bytes de push y 1371 de pull, sin otro bootstrap. En una sonda separada hubo cero llamadas API durante búsqueda y escritura con 1,6 s adicionales de observación. El [motor](../packages/sync/src/index.ts#L206) se activa por eventos y reintentos acotados. No observé polling continuo ni reenvíos de confirmadas en el recorrido normal.

Se reproducen las mediciones de F3. [La lectura local](../packages/sync/src/store.ts#L147) recorre remote y drafts, y [la vista](../apps/web/src/recipes.tsx#L48) vuelve a validar y filtrar. El coste crece con el volumen. No hay evidencia de bloqueo del MVP por rendimiento. No se añadieron librerías externas para F3.

## 9. Riesgos residuales y cierre

La caducidad local, la cuota, la revocación desconocida sin red y la confianza en el perfil mantienen los límites aceptados de F2.2. No se verificaron OAuth real, proxies públicos, Safari, instalación física ni CI remoto. El primer timeout de la regresión offline merece seguimiento si reaparece.

Para cerrar F3, exigir regresiones de las dos variantes de F3-01 y del descarte de F3-02 con reapertura, comprobar los datos intermedios y repetir las puertas de calidad. Mantener separados la aprobación técnica, la autorización de migración y el [recorrido manual del propietario](../README.md#recorrido-con-recetas-reales-para-el-propietario). Este informe no aprueba ninguno de los diez criterios manuales.

---

## Anexo F3.1 · Correcciones locales del 17 de diciembre de 2026

Se conserva el veredicto original sobre F3. El anexo registra las correcciones del implementador, pendientes de verificación final. Los cuatro casos se contrastaron sobre una copia de la entrega auditada antes de modificar el código. La sonda temporal imprimió los fallos A y B, los almacenes vacíos tras el descarte y la ausencia de aviso. Se interrumpió su proceso al quedar pendiente durante el cierre del laboratorio. Es evidencia de reproducción, no una ejecución aprobada. La nueva prueba cierra Chrome antes del servidor.

| Hallazgo | Causa y evidencia previa | Corrección y comprobación |
| --- | --- | --- |
| F3-01 · P1 | Comino y Canela perdieron sus nombres tras ambas bajas. Tomate y Pimiento también al aceptar las intenciones de alta duplicadas. La vista dependía del catálogo activo. | [LocalStore](../packages/sync/src/store.ts) guarda la asociación por UUID de línea y de catálogo en el borrador. [El formulario](../apps/web/src/recipes.tsx) indica el nombre anterior y permite elegir sustitutos válidos. En Chrome se mantuvieron los nombres al recargar, se invirtió el orden y se repararon las dos referencias sin red. El primer acuse se perdió y el mismo UUID terminó en una sola versión. Se verificaron dos recetas con ingredientes duplicados, la corrección de una y la conservación de la otra. |
| F3-02 · P1 | La opción remota eliminaba la única receta aun sin registro canónico. Tras confirmar quedaron cero borradores y cero copias. | [SyncPanel](../apps/web/src/sync-panel.tsx) separa versión activa, baja y ausencia. El almacén comprueba la decisión y archiva borrador y cadena al descartar. Cancelar mantuvo la intención original. Tras confirmar y recargar se verificaron contenido y operación archivados. Un fallo simulado al archivar revirtió toda la decisión. |
| F3-03 · P2 | Al desconectar la cuenta con un paso modificado y la cola vacía se observaron cero diálogos. | [Cierre voluntario](../apps/web/src/main.tsx) con aviso del formulario y de la cola por separado. Se comprobó cancelación, confirmación offline, conservación del UUID, cierre remoto y 401. Una denegación durante la edición ocultó los datos sin pedir confirmación. |
| F3-04 · P3 | La cobertura previa de recetas comprobaba principalmente el estado final. | [Prueba de estabilidad](../apps/web/test/stability.test.mjs) con observadores instalados antes del cambio, en cinco pestañas con detalle, listado, búsqueda, editor y catálogo, además del panel de rechazos y pendientes. Sin detecciones de texto o valores privados durante las mutaciones observadas y sin pushes bajo B. Al volver a A se comparó la operación completa. |

### Regresiones y método

- [Pruebas de almacén](../apps/api/test/recipes.test.mjs) con fake-indexeddb. Una baja, varias referencias al mismo ingrediente, dos recetas, 1/3, 0,125, al gusto, notas diferentes, orden inverso, UUID ajeno al catálogo, reconstrucción, rechazo sucesivo, restauración, aceptación de una versión activa, bootstrap de borradores anteriores y rollback durante el archivo.
- [Pruebas de navegador](../apps/web/test/stability.test.mjs) con Chrome 159, IndexedDB, Better Auth, Nest y PostgreSQL 17 aislado. Las bajas remotas se introdujeron con SyncService y el propietario del espacio. Se usaron dos contextos para altas concurrentes. Ajo se confirmó pese al resto de rechazos. El caso de reconexión compara el contenido canónico completo, incluida la identidad de las líneas, con el resultado esperado.
- Durante el desarrollo se corrigió la sonda que elegía la primera base IndexedDB tras cambiar de cuenta. Ahora abre el nombre exacto de la cuenta A. Una prueba de reconexión usaba la desaparición del saludo, anterior al fin de la invalidación local. Ahora exige el estado de bloqueo offline antes de reactivar la red y verifica el sign-out y la denegación posterior. Estos fallos de las sondas nuevas son distintos del timeout histórico de F2.

### Investigación del timeout anterior

El registro histórico de f2-browser.mjs indicaba cancelación al superar 60 s y 218,68 s transcurridos. El último mensaje correspondía al aislamiento después de validar la identidad. No identificaba la espera exacta ni incluía métricas del host. En una copia temporal de F3 se midieron las fases intermedias con performance.now y monitorEventLoopDelay sin alterar las aserciones ni los plazos. Se ejecutaron juntos los dos archivos de la suite offline.

| Fase | Duración observada |
| --- | --- |
| Arranque, reapertura e identidad | 2099 ms |
| Liberación y readquisición de Web Locks | 121 ms |
| Respuestas 502, 503 y 504 | 114 ms |
| Petición retenida hasta el timeout de 12 s | 12 369 ms |
| Recuperación | 112 ms |
| Resto de comprobaciones y cierre del contexto | 4937 ms y 57 ms |

La mayor demora del bucle de eventos medida fue 43 ms. El diagnóstico pasó 2/2 en 19,99 s. La suite oficial de F3.1 pasó 2/2 en 18,92 s. La espera deliberada explica la mayor parte de la duración normal. El exceso histórico es compatible con una pausa externa o demora de ejecución, pero no se puede atribuir de manera concluyente a infraestructura, carrera o inestabilidad de Chrome con los datos disponibles. No se reprodujo el atasco en Web Locks. No se ampliaron timeouts ni se añadieron reintentos. Si reaparece, registrar también suspensión del equipo, carga del runner y fase exacta antes de cambiar los límites.

Los resultados de calidad y los riesgos pendientes están en [F3.1](F3.md#estabilización-f31). Las pruebas del propietario siguen sin ejecutar.

## F3.1 · Seguimiento del archivo del 17 de diciembre

Se mantienen los dictámenes originales de esta auditoría y de la [verificación posterior](VERIFY-F3.1.md). Al iniciar esta ronda ya estaban aplicadas las correcciones iniciales. Los recorridos de Salsa, Sopa roja y Sopa verde, cambio de cuenta y salida pasaron en Chrome antes de modificar el panel. La evidencia de los fallos previos a F3.1 procede de las reproducciones originales.

La nueva regresión reprodujo el bloqueo residual de F3-02. Con 21 filas, el panel presentaba 20 y no ofrecía avance. La consulta fija se sustituyó por navegación reactiva en páginas de 20. La prueba parte de dos descartes de ingredientes y uno de receta, y amplía el archivo con copias sintéticas de esas filas. Tras recargar offline comprobó la fila 21 y comparó las 41 filas de tres páginas con IndexedDB, también tras volver a la cuenta. Sin exposición observada del archivo durante el cambio ni envíos al navegar. Reconstruir manualmente la última receta produjo una sola alta y conservó el archivo.

El diagnóstico permanente de f2-browser.mjs midió 87 ms hasta readquirir el Web Lock, otros 120 ms para 502/503/504 y 12 371 ms para la petición retenida. El grupo offline pasó en 18,83 s. Sin evidencia suficiente para clasificar el timeout histórico. Se mantienen plazos y aserciones. [Resultados locales](F3.md#seguimiento-del-archivo-de-recuperación).

## Resolución definitiva de los hallazgos

La [verificación focalizada de F3.1](VERIFY-F3.1.md#11-verificación-focalizada) cierra F3-02 tras comparar 100 copias y añadir una más desde otra pestaña. Los cuatro hallazgos quedan resueltos técnicamente. Se conservan el dictamen inicial y la evidencia de cada etapa. El timeout anterior de Chrome no se reprodujo y sigue sin causa determinada.
