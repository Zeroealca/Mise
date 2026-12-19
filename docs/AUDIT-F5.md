# Auditoría técnica independiente de F5

## 1. Veredicto ejecutivo

**NO APROBADO.** Mantener F5 abierta y aplazar Neon. El SQL aditivo pasó los dos ensayos locales. La aplicación deja un documento privado accesible en otra sesión cuando falta el fin de impresión y permite confirmar una cantidad sobre una revisión que el usuario no había visto al comenzar a editar.

Corte local del 18 de diciembre de 2026 sobre `a37f23d52669a0d3a96229d7db1bde17268010bf` más los cambios F5 sin publicar. Se revisaron las instrucciones, los contratos y [producto](PRODUCT.md), [arquitectura](ARCHITECTURE.md), [hoja de ruta](ROADMAP.md), [F5](F5.md), [F4.2](F4.2.md) y [bloqueos](VERIFY-F4.1.md). Las pruebas adicionales se ejecutaron con sondas desechables sobre datos sintéticos. Los recuentos de la suite original se informan aparte. No se consultaron bases remotas.

## 2. Hallazgos priorizados

| ID | Prioridad y evidencia | Impacto |
| --- | --- | --- |
| F5-01 | P0 reproducido en Chrome headless con impresión inconclusa | B puede imprimir el calendario y las recetas de A en la misma pestaña. |
| F5-02 | P1 reproducido con dos pestañas offline y confirmado en PostgreSQL | El formulario de totales acepta una revisión intermedia sin decisión y reemplaza la compra. |
| F5-03 | P2 por inspección y pruebas de límites | Un exceso de tamaño o raíces bloquea la exportación con un error genérico sobre importación. No se indica qué límite se excedió. |
| F5-04 | P2 por inspección | El conflicto muestra fechas y producto, omite el plan. Dos planes con el mismo intervalo y producto resultan difíciles de distinguir al resolver. |

Para F5-03 distinguir errores de salida, indicar bytes y raíces y evitar recomendar descartar datos. Para F5-04 mostrar nombre e identidad breve del plan y unidad en ambas propuestas, también cuando falta la fuente. No se identificó un P3 que condicione la decisión.

## 3. Reproducciones y corrección mínima

### F5-01 · Documento superviviente

1. Usar Chrome 159.0.8154.110 sin interfaz gráfica, un único contexto con Nest, Better Auth y PostgreSQL 17 locales. Crear el plan «Año completo» de la [prueba web](../apps/web/test/shopping.test.mjs). Elegir 18–26 de diciembre de 2026 y las tres secciones.
2. Observar eventos de impresión y mutaciones de todo el body. Invocar el botón con la función nativa restaurada. Se registró solo `beforeprint`. Abrir Respaldo JSON, exportar y cargar la vista previa, reconectar, esperar sincronización, salir y crear la cuenta Bea en la misma pestaña sin recargar.
3. En ingreso y en «Hola, Bea» las cuatro últimas observaciones dieron falso para «Limón» en el texto visible de React y verdadero en el texto de body. Persistía `#print-plan`. Al emular medio print apareció «Año completo», el intervalo, cuatro personas y «Té de mañana». Es contenido interno del documento. La descarga voluntaria no interviene en la lectura de B.

[print.ts](../apps/web/src/print.ts) añade el nodo a body y solo lo retira con afterprint o la siguiente impresión. [styles.css](../apps/web/src/styles.css) oculta el resto al imprimir. [main.tsx](../apps/web/src/main.tsx) desmonta la sesión en React. El nodo hermano sobrevive. La reproducción depende de que afterprint no llegue a tiempo. No establece la frecuencia en Chrome con diálogo gráfico.

**Corrección mínima.** Hacer que el documento pertenezca al ámbito de sesión. Retirarlo al ocultar, invalidar o desmontar el ámbito, al fallar la llamada y al terminar de imprimir. Cancelar la carga diferida si se desmonta la vista. Mantener la comprobación de autorización. Regresión con y sin afterprint, cambio de cuenta, expiración, revocación y cierre entre pestañas. Comprobar body completo y medio print antes de mostrar otra identidad.

### F5-02 · Total obsoleto

1. Con dos pestañas de la misma cuenta sin red, abrir la lista anual de Limón con compra inicial de 728/3 g. Abrir «Opciones» en ambas y escribir 10 en A sin confirmar.
2. Registrar 50 en B. Esperar en A «Comprado 50 g». El campo conserva 10. Pulsar «Registrar compra» en A. B muestra «Comprado 10 g · Pendiente 1426/3 g». No hubo conflicto, aviso ni confirmación de sustitución. Tras reconectar, la fila en PostgreSQL quedó en versión 3 con 10.
3. [shopping.tsx](../apps/web/src/shopping.tsx#L430) conserva el input sin controlar, mientras liveQuery reemplaza el contexto del manejador. [LocalStore.write](../packages/sync/src/store.ts#L323) recibe la revisión reciente y acepta la segunda escritura. El valor anterior sigue en eventos pero desaparece del total activo. El riesgo se extiende a cambiar de unidad en un manual mientras se escribe un total. Esta variante no se reprodujo.

**Corrección mínima.** Fijar valor, unidad, identidad y EditContext al comenzar la edición. Si cambia la revisión mientras el campo está sucio, conservar la propuesta y pedir recarga o confirmación explícita contra el nuevo total. Limpiar tras éxito. Probar dos pestañas, pull de otro dispositivo, acuse de la propia edición y cambio de unidad. El campo expresa total acumulado, por lo que sumar propuestas automáticamente sería incorrecto.

## 4. Consolidación exacta

Oráculo independiente en Python con fractions.Fraction, semilla 91, acumulación entrada por entrada y comparación de cadenas reducidas con [dominio](../packages/domain/src/index.ts). En cada zona, Pacific/Kiritimati y America/Santiago, coincidieron 500 casos y 2240 grupos. Cada caso usó 21 entradas, siete fichas, dos identidades con igual nombre, subintervalo aleatorio y porciones y personas hasta 2147483647. Incluyó 999999999999.999999999999, 0,000000000001, 1/999999999999, fracciones variadas, g/kg, ml/l, unidades, tazas, cucharaditas y al gusto. La misma muestra se repitió en ambas zonas.

Solo kg y l multiplican por 1000. Las familias permanecieron separadas. La prueba original añade nombres históricos y nota tamizada. Se preserva el orden de primera aparición. Las claves no dependen del catálogo activo. Las entradas de usuario admiten hasta 12 dígitos por componente positivo, sin signo, exponente ni denominador cero. Los totales de compra aceptan cero o racionales de hasta 6000 caracteres. Una cadena de 6000 nueves sobrevivió a PostgreSQL JSONB, bootstrap, Dexie simulado, exportación, lectura y copias. Con 6001 se obtuvo invalid-data. Un total calculado con numerosos denominadores coprimos podría superar el contrato y no poder marcarse. Riesgo de límite, sin redondeo observado.

## 5. Identidad, compras y fechas

[Identidad](../packages/validation/src/shopping.ts) determinista sobre plan e intervalo inclusivo y después lista, UUID de ingrediente y unidad base. El workspace separa PK y base local. Los UUID por sí solos pueden repetirse entre espacios. Los manuales usan UUID aleatorios. El servidor comprueba la derivación para filas de ingrediente y conserva lista e ingrediente al editar. No hay restricción SQL sobre la semántica interna de JSONB. La separación frente a manuales depende del generador y de que no se ocupe deliberadamente un UUID derivado. No se observó colisión accidental.

Ensayo adicional con LocalStore y fake-indexeddb, una comida diaria, base de una porción, primero 100 g y después 0.1 kg con otro nombre. Se guardaron los cambios del plan y se leyó la misma fila de compra en cada paso.

| Personas o cambio | Necesidad g | Comprado g | Pendiente g |
| --- | ---: | ---: | ---: |
| 5 | 500 | 500 | 0 |
| 8 | 800 | 500 | 300 |
| 4 | 400 | 500 | 0 |
| Sustitución por otro UUID | Ausente | 500 | Fuera del progreso |
| Regreso con 8 | 800 | 500 | 300 |

Veinte exportaciones mantuvieron siete operaciones, correspondientes al alta del plan, una compra y cinco revisiones del plan. Abrir la lista solo consulta. La prueba Chrome marca, añade Papel, duplica personas y recupera el parcial tras recarga. En día registra 1/2 g y quedan 5/6 g. Excluir y reincorporar da 0 de 0 y 0 de 1. Por inspección, desmarcar pone cero, al gusto y manual sin cantidad usan booleanos. El progreso cuenta filas activas completas. «Todos» conserva excluidos y «Ya no se necesita». El manual se edita aparte y su baja es lógica. Las exclusiones no escriben el plan.

Mismas fechas y plan comparten lista. Rangos solapados diferentes tienen compras, exclusiones y manuales independientes. El PDF anual incluía Papel y 728/3 g comprados, los subintervalos iniciaron en cero. Falta explicar esta independencia junto al selector. Semana desde miércoles 2027-12-29 hasta 2028-01-04 y desde 2028-02-23 hasta el día 29 en ambas zonas. Se rechazó un inicio fuera de las entradas. UI y adaptador acotan ambos extremos. El plan eliminado deja de ser visible y no se exportan sus compras. Se verificó rechazo de actualización y recuperación de la fila tras restaurar el plan.

## 6. Concurrencia y sincronización

PostgreSQL 17 real, dos llamadas simultáneas a SyncService.push por carrera. La [persistencia](../apps/api/src/shopping/persist.ts) se ejecuta bajo bloqueo del workspace. Resultados adicionales sobre la misma cuenta sintética.

| Carrera | Resultado |
| --- | --- |
| Crear la misma clave con 1/2 y 1/3 | Una aplicación, un conflicto |
| Excluir frente a registrar 4/5 sobre v1 | Una aplicación, un conflicto |
| Editar derivado y crear manual | Dos aplicaciones |
| Eliminar y editar el mismo manual | Un conflicto, una aplicación |
| Cambiar personas y registrar 6000 dígitos | Dos aplicaciones |
| Actualizar compra tras baja del plan | missing-source, posterior restauración aplicada |

Antes de las copias había 12 eventos y 17 recibos incluidos los de las fuentes y del plan. Las cinco diferencias corresponden a conflictos y rechazos. Cada operación aplicada avanza cursor y versión. La prueba original comprueba actor ajeno, derivación incorrecta, dos ediciones v1, baja inválida, reversión de un lote fallido y repetición del recibo. Chrome perdió el primer acuse de compras, repitió el mismo cuerpo y terminó sincronizado. No se envió el plan para cada marca. El bloqueo del servidor no detecta F5-02 porque la base ya avanzó en el formulario.

## 7. Privacidad y funcionamiento sin red

Chrome real, IndexedDB, Nest, PostgreSQL y dos identidades sintéticas. Se probaron creación, compra parcial, exclusión, reincorporación, manual, recálculo, recarga, copia, vista previa y reconexión. En la transición A → B se observó el DOM continuamente desde la vista previa con la lista y documento abiertos. F5-01 impide certificar el aislamiento integral. No se detectaron datos de A dentro del árbol React de B. La prueba inició la salida con la cola ya sincronizada.

La base se abre por usuario y espacio. BackupPanel comprueba autorización antes de procesar y antes de descargar o presentar, y commitImport vuelve a comprobarla por fila. Las regresiones originales cubren expiración de la autorización según el reloj de acceso, denegaciones, cambio de identidad, respuestas antiguas y preservación de pendientes en distintos recorridos del motor. No se extrapola esa cobertura a cada combinación de pantalla y sesión. Descargar un archivo privado sin cifrar o copiar texto lo deja fuera del control de Mise.

## 8. Service worker y compatibilidad

La instalación nueva esperó navigator.serviceWorker.ready y se desconectó antes de abrir compras, imprimir o abrir respaldos. Los tres módulos cargaron. El build contiene sus chunks en precache y clientsClaim está activo. No se ensayó la desconexión antes de que acabase la instalación.

Se compiló HEAD en un directorio aislado. En el mismo origen se sirvió F4.2, se crearon dos operaciones offline y se mantuvieron dos pestañas. Se cambió el directorio servido a F5 con API bloqueada y navegador online. Tras registration.update se aceptó el aviso en una pestaña y se descartó en otra. Ambas mostraron «Respaldo JSON», «Té de mañana» y dos pendientes. La segunda recargó sin red y la primera confirmó sincronización al recuperar el backend. Sin error de módulo observado.

Con protocolo 2, formato 1 y Dexie v4, el LocalStore real de F4.2 devolvió «Unsupported aggregate» al aplicar un bootstrap con shopping. La transacción impide avanzar parcialmente. Mantener el mecanismo actual de actualización y coordinar los dispositivos antes de producir eventos. No borrar almacenamiento. Queda sin probar una pestaña que permanece suspendida durante toda la actualización.

## 9. PDF y navegadores

Chrome 159, viewport 375 × 812, sin red. Generación directa de bytes mediante page.pdf con preferCSSPageSize sobre el DOM preparado por Mise. El diálogo del sistema no participa en esas mediciones.

| Selección completa | Páginas | Bytes | Tiempo de acción a bytes en ms |
| --- | ---: | ---: | ---: |
| Día | 1 | 97 781 | 96,9 |
| Semana | 2 | 101 015 | 95,4 |
| Dos semanas | 3 | 104 577 | Sin medir |
| Personalizado de nueve días | 2 | 102 358 | Sin medir |
| 52 semanas | 34 | 159 499 | 163,7 |

Para nueve días se imprimieron las siete combinaciones no vacías. Calendario, compras y recetas por separado dieron una página cada una. Calendario con compras o recetas dio dos, compras con recetas una. Solo las selecciones con fichas contenían «Preparación». Se contaron 1, 7, 14, 9 y 364 desayunos respectivamente cuando correspondía. El plan anual tenía 364 fechas distintas, una ficha, las 130 repeticiones del texto largo y 1456/3 g de necesidad. Día, semana, dos semanas e intervalo dieron 4/3, 28/3, 56/3 y 12 g. Las calorías desconocidas se rotularon «Sin datos de calorías». La proyección que alimenta impresión y portapapeles excluye apartados y necesidades desaparecidas e incluye manuales activos sin depender del filtro.

Se renderizaron con Poppler las 34 páginas anuales, todas con tinta interior a más de 20 píxeles del borde a 520 píxeles de alto. pdfplumber comprobó todas las páginas de los once archivos de la tabla y combinaciones. A4 dentro de 2 puntos, margen mínimo observado 45 puntos frente a 16 mm CSS, ninguna intersección vertical de líneas consecutivas superior a 1 punto. Hubo avisos de FontBBox ausente. Se contrastaron conteos y márgenes contra el raster anual. Son controles automáticos, no una garantía tipográfica para otras fuentes.

La aplicación llama a window.print. El usuario debe elegir destino PDF y papel. En otra sonda nativa se recibió beforeprint y una solicitud directa posterior dio «Page is already being printed». Las pruebas de bytes y la de transición de identidad se separaron. No se confirmó cancelación gráfica ni guardado mediante diálogo real. Firefox y WebKit de Playwright no estaban instalados. Safari gráfico, modo standalone y teléfonos físicos quedan sin verificar. No hay evidencia suficiente para afirmar que guardar o compartir falle en una PWA móvil. Mantener esa aceptación en F6.

## 10. Seguridad del documento

Se importó offline un respaldo con etiquetas de imagen y estilo, URL de prueba, comillas, manejador que asignaría una marca JS, ampersand y ñ en nombres, nota, paso y producto manual. Cero solicitudes fuera del origen, cero nodos img o style dentro del documento y la marca no se activó. El generador usa textContent, sin interpretar HTML ni consultar credenciales.

Documento adicional de 30 páginas A4 y 156 103 bytes. Se conservaron 999 manuales «Fila» y el manual con marcado, al gusto, un nombre de 120 letras Ñ, dos bloques de 2000 letras ú y dos preparaciones para tres índices de ficha con dos versiones de la misma receta. Se deduplicó la copia idéntica. El bucle itera pasos en el orden validado. Sin cruces de líneas según la misma comprobación. El límite de 2 millones de caracteres UTF-16 o 20 000 bloques aborta antes de adjuntar el nuevo documento. No se forzaron ambos máximos.

## 11. Exportación e importación

[Formato y copia](../packages/sync/src/backup.ts) y [contrato](../packages/validation/src/backup.ts). mise-workspace-v1 contiene ingredientes, recetas completas o incompletas, planes con entradas y snapshots, filas de compra con totales, manuales y exclusiones, y UUID históricos necesarios. La proyección superpone borradores guardados a registros remotos. Incluye intenciones locales rechazadas o en conflicto si forman un grafo válido. Una referencia activa rota o un nombre duplicado puede impedir exportar.

No incluye formularios sin guardar, bajas como agregados activos, compras de planes eliminados, alternativas remotas, recovery, referencias auxiliares de borrador, outbox, recibos, cursores, cuentas, cookies ni credenciales de sesión. Los textos libres se conservan tal cual. Es una copia portátil de la vista local y no permite reconstruir PostgreSQL ni la secuencia de sincronización.

Se importó en una base vacía de otro ámbito, en el original y dos veces contra un catálogo ya sincronizado. Aparecieron Harina (copia 1) y Harina (copia 2). Las cinco operaciones de cada copia se aplicaron y reprodujeron con el mismo acuse y cero pendientes. Se conservaron versiones de snapshots y cantidades. Los UUID de raíces cambian, los internos están acotados por raíz. Se remapean ingrediente, receta, plan, lista y producto. El catálogo histórico ausente se representa mediante altas y bajas técnicas. La muestra grande ejercitó ambas clases de archivo localmente. No se verificó su ciclo remoto completo en esa muestra.

## 12. Interrupciones y recuperación

La transacción local abarca filas y outbox. La prueba de autorización fallida conservó exactamente las dos operaciones iniciales. El servidor procesa las operaciones por separado. No hay confirmación atómica de todo el archivo.

Se simuló que el catálogo local vacío ignoraba una Harina ya creada en PostgreSQL. Tras confirmar la copia de ingrediente, receta, plan y compra parcial excluida se obtuvieron duplicate, missing-ingredient y dos missing-source. Las cuatro intenciones seguían en outbox y se pudo exportar el estado local en 3919 bytes. Se corrigió a «Harina 2» con resolve y se conservaron explícitamente receta, plan y compra en ese orden. Cuatro aplicaciones y cola vacía. Cada envío se repitió antes de aplicar el acuse y devolvió el mismo resultado. Esta sonda usó el motor real con fake-indexeddb y PostgreSQL. No cubre todas las decisiones de descarte desde la interfaz.

La vista previa advierte duplicación y posibles conflictos. «Copias guardadas localmente» distingue el commit. Pendientes, sincronización y errores se muestran a nivel de espacio, sin estado separado por archivo. Si se descarta la única alta de una fuente necesaria, el plan puede requerir reconstrucción manual. Conviene conservar el JSON hasta comprobar el destino.

En Chrome se recargó 200 ms después de confirmar el archivo de 5000 raíces. Lectura directa de IndexedDB tras reapertura, cero drafts y cero operaciones. Al confirmar de nuevo hasta finalizar y recargar se pudo exportar el contenido. Es una interrupción por navegación. No se simuló pérdida de energía o terminación forzada del sistema.

Como control de privacidad adicional, se marcó y desmarcó Limón, se creó Papel, se editó a Cartón y se eliminó sin red. Quedaron cinco borradores y ocho operaciones. Con lista y vista previa abiertas y sin documento de impresión, se restableció Internet interceptando el acceso con 503. Se mantuvieron la vista y los conteos. Después se respondió 401 y se recuperó el foco. Apareció el bloqueo de autenticación, cero push, mismos cinco borradores y ocho operaciones. Ninguna de las cuatro observaciones del DOM tras ocultar la cuenta contenía los marcadores privados. Esto acota el defecto F5-01.

## 13. Límites y rendimiento

El límite es decimal, 10 000 000 bytes UTF-8. Se ejercitaron JSON roto, formato ajeno, propiedad __proto__, campo token, UUID repetido, referencia activa inexistente, archivo histórico incompleto, plan ausente para una compra, nombre de 121 caracteres, denominador cero, 5001 raíces y 10 000 001 bytes. Resultaron rechazados en los distintos controles de archivo, esquema o preview. Un primer archivo con acentos de 10 006 254 bytes no llegó a confirmación. Al ajustar por bytes se aceptó el límite exacto. No se observó truncamiento. Los UUID raíz son únicos entre colecciones. Las claves de lista y producto se recalculan antes de aceptar. El límite por operación se aplica en preview mediante problem, 1 000 000 bytes por plan y 16 000 por las demás entidades. El exportador vuelve a analizar el archivo antes de ofrecerlo. No se probó exhaustivamente cada combinación de referencias cruzadas, Unicode o agregado en el último byte.

Mediciones de dominio Node, ficha repetida de una línea, tres comidas diarias, 31 iteraciones. El recálculo vuelve a ejecutar consolidate.

| Semanas | Primera ms | Mediana ms |
| ---: | ---: | ---: |
| 1 | 0,0125 | 0,0039 |
| 2 | 0,0074 | 0,0040 |
| 4 | 0,0082 | 0,0061 |
| 12 | 0,0185 | 0,0105 |
| 52 | 0,0470 | 0,0360 |

Mil productos en 12 semanas, 4,17 ms en una ejecución frente a 0,84 ms del informe inicial. No basta para inferir regresión. Los cuerpos individuales de checklist y manual midieron 459 y 429 bytes, sin HTTP. JS inicial 496,89 kB y 156,28 gzip, compras 8,74 kB, respaldo 2,83 kB e impresión 1,50 kB. Precache de 10 a 14 recursos y de 567,76 a 590,08 KiB. Sin cambios de manifiestos de dependencias ni lockfile.

Ensayo Chrome offline con 3997 borradores de recetas, 1000 manuales, un plan y dos referencias archivadas. Contenido de 9 060 908 bytes completado con espacios hasta 10 000 000. Tiempos únicos de extremo a extremo con Playwright, incluyen espera de UI.

| Acción | ms |
| --- | ---: |
| Cargar y mostrar confirmación | 1014 |
| Confirmar hasta mensaje local | 2844 |
| Abrir lista de 1002 filas hasta progreso | 2787 |
| Marcar manual hasta progreso actualizado | 2076 |
| Exportar tras recarga hasta archivo disponible | 931 |
| Añadir manual en lista pequeña en otra prueba | 54,5 |

La exportación tras cambiar false por true ocupó 9 060 907 bytes. IndexedDB estimada por el navegador pasó de 147 456 a 6 909 952 bytes. Mayor muestra del heap JS en ese recorrido, 70 974 870 bytes tras confirmar. En el PDF anual se observaron 15 523 948 bytes al terminar. No son memoria total ni un pico continuo. Una medición separada con fake-indexeddb y 5000 recetas incompletas dio 99 ms de preview, 4393 ms de commit, 58 ms de exportación y máximo RSS de Node de 514 032 KiB. No se atribuye ese consumo al navegador.

La latencia de listas extremas merece seguimiento. La vista lee la proyección local completa y carga contextos por producto. Se midió tiempo hasta actualización visible, sin aislar CPU de React, GC y lectura Dexie. No hay red en esas cifras. No se midió latencia pura de transporte ni sincronización completa de las 5000 raíces. El volumen de eventos y recibos se contó en la carrera de la sección 6.

## 14. Migración 20261218120000_shopping

Dos contenedores PostgreSQL 17 independientes, puertos de loopback 54971 y 54972, base mise_test y las tres variables de conexión forzadas al entorno local. Desde vacío se aplicaron seis migraciones. En la segunda ruta se extrajo HEAD con git archive, se instalaron las cinco previas, se pobló mediante las pruebas de API de planes, recetas e importación y se aplicó exclusivamente [shopping](../apps/api/prisma/migrations/20261218120000_shopping/migration.sql). PostgreSQL 17.12 en la ruta poblada.

Los 15 conteos y huellas MD5 de filas completas serializadas y ordenadas antes y después coincidieron. User 8, Account 0, Session 0, Verification 0, workspaces 8 incluidos cursores, workspace_members 8, ingredients 24, recipes 94 (28 con pasos y 66 sin pasos), recipe_ingredients 89, recipe_steps 29, meal_plans 3, meal_plan_entries 84, plan_snapshots 24, sync_events 148 y sync_receipts 181. El recuento de pasos distingue la muestra, no sustituye el criterio completo de elegibilidad.

Los cinco archivos previos coinciden con HEAD y los seis SHA-256 con el historial Prisma de la ruta poblada. SHA-256 nuevo `97ec1ff360b21b9df678c7a38415912b87fe427ea64ba08dd2f7bef1b62fc0e3`. Prisma migrate diff con --from-config-datasource --to-schema prisma/schema.prisma --exit-code devolvió cero en ambas rutas.

SQL aditivo. Tres restricciones validadas, PK por workspace e id, FK compuesta al plan con cascada y versión positiva. Dos índices válidos y listos, incluida la búsqueda por workspace, plan y lista. La FK evita asociar un plan de otro espacio. La referencia de ingrediente en JSONB se valida por aplicación y admite históricos de baja. La unicidad concurrente quedó cubierta en la sección 6. No se modificó el historial anterior.

## 15. Controles de calidad

Node 24.14.0 de nvm, pnpm 11.21.0. Se ejecutaron sin desactivar pruebas ni cambiar límites.

| Comando | Resultado |
| --- | --- |
| pnpm install --frozen-lockfile | Correcto, instalación de trabajo al día y copia aislada de HEAD instalada |
| pnpm format:check | Correcto, docs está excluido por configuración |
| pnpm lint | Correcto |
| pnpm typecheck | Correcto |
| pnpm test | 75/75, cero omitidas, 68,93 s |
| pnpm test:offline | 2/2, cero omitidas, 19,13 s |
| pnpm build | Correcto |
| pnpm audit | Sin vulnerabilidades conocidas reportadas |
| git diff --check | Correcto |

Las sondas temporales se corrigieron al localizar un selector de alcance por rol, separar impresión nativa y captura de bytes, contar UTF-8 y esperar el progreso reactivo tras el clic. La comprobación inmediata de checkbox había fallado en la lista grande. Se mantuvieron intactas las pruebas del repositorio.

## 16. Riesgos residuales y decisiones

- Pendientes de verificación específica la expiración con impresión activa, la transición directa entre workspaces compartidos, el cierre forzado durante el commit, la recuperación remota completa de referencias archivadas y las variantes de conflictos de edición de manuales. Las invitaciones y la colaboración V2 quedan fuera.
- Los resultados de los navegadores disponibles se limitan a Chrome de escritorio headless. Faltan pruebas físicas, diálogo real, impresoras, Safari, Firefox, WebKit, standalone, presión de almacenamiento y CI remoto. No se certifica la ausencia universal de fugas, cortes o pérdida de datos.
- Se aceptan como decisiones de diseño del alcance actual los intervalos independientes, las copias con aviso, la impresión nativa y el envío por operaciones recuperables. No se exige un segundo motor PDF ni una transacción global.

## 17. Preparación para Neon

La migración es candidata técnica por los resultados locales. **Aplazar su aplicación** hasta resolver los dos bloqueantes y repetir las comprobaciones afectadas. Coordinar versiones de API y clientes antes de generar shopping. Un eventual ensayo remoto requiere autorización aparte y verificación del estado real del destino. Esta auditoría no verificó el historial de Neon ni autoriza cambios allí.

## 18. Recomendación de cierre técnico

Mantener F5 abierta. Incorporar las dos regresiones de la sección 3, demostrar aislamiento de impresión en cambio de identidad y protección de ediciones obsoletas, volver a ejecutar las 77 pruebas más las regresiones nuevas y revisar el resultado antes de reconsiderar el cierre. Permanecen pendientes todos los criterios funcionales del propietario de F2 a F5. Sin inicio de F6, commits, publicación ni despliegue.

## Seguimiento F5.1 · Pendiente de verificación independiente

El veredicto y las reproducciones anteriores corresponden al corte auditado. [Informe de estabilización](F5.1.md). Se reprodujeron ambos bloqueantes antes de modificar producción. Después, el documento de impresión se retiró al perder autorización aun sin afterprint. El editor conservó los 200 g propuestos frente a 500 g vigentes y exigió una decisión explícita. Pasaron 86/86 pruebas generales y 2/2 offline en local. F5-03 y F5-04 permanecen fuera de esta corrección. El seguimiento no reemplaza el dictamen independiente ni da por cerrada F5.

## Verificación independiente de F5.1

[Verificación y reproducción de F5-05](VERIFY-F5.1.md). Los escenarios originales de impresión y total comprado pasaron. Una compra desde otra pestaña puede borrar la cantidad y nota en edición de un producto manual. Dictamen NO APROBADO. F5 sigue abierta.

## Seguimiento F5.2

[F5-05 reproducido y corregido localmente](F5.2.md). Tras la compra de 1 L en B, A conserva 3 L y «Botella retornable» al guardar y reconectar. El dictamen histórico corresponde al corte anterior. F5 sigue abierta hasta la verificación independiente.

## Cierre técnico de F5

[Verificación final y migración](VERIFY-F5.2.md). F5.1 y F5.2 completadas y verificadas. Los tres bloqueantes se resolvieron y F5 quedó cerrada técnicamente. Los resultados anteriores corresponden a sus respectivos cortes. La aceptación funcional del propietario sigue pendiente.
