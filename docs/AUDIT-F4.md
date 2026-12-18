# Mise · Auditoría técnica independiente de F4

17 de diciembre de 2026 · Árbol local de main sobre c6757ee, incluidos los archivos nuevos de F4. El commit solo no reproduce la entrega. Copia temporal sin .env, datos sintéticos, pruebas adicionales separadas y sin cambios productivos.

## 1. Veredicto ejecutivo

**NO APROBADO.** El algoritmo encuentra asignaciones factibles y la migración aditiva pasó las dos rutas locales. Un propietario con versión vigente puede enviar una revisión que cambia el contenido de un plato mientras permanece bloqueado. El servidor la publica como válida. Mantener F4 abierta, aplazar Neon y no iniciar F5. La corrección propuesta afecta al adaptador y al protocolo de resolución, sin necesidad demostrada de cambiar el SQL.

## 2. Hallazgos priorizados

| ID | Prioridad | Resultado y alcance |
| --- | --- | --- |
| F4-01 | P1 | Reproducido en SyncService con PostgreSQL. Se aceptan cambios de receta y cantidad bajo bloqueo continuo. Afecta a la integridad de la revisión vigente. Requiere escritura autorizada. |
| F4-02 | P2 | El archivo conserva el contenido histórico pero la reconstrucción por la UI depende de recetas disponibles. No hay instrucciones específicas para planes con fuentes desaparecidas. El MVP admite reconstrucción manual. |
| F4-03 | P3 | El paso 4 de la guía puede quedar sin alternativas si se sigue el paso 3 con exactamente siete desayunos y regla semanal. Añadir una octava receta o usar otro plan de prueba con repetición libre. |

Sin P0 observado. El coste de revisiones completas y los límites de continuidad local se tratan como riesgos operativos. No encontré evidencia de que exijan compactación para el MVP.

## 3. Reproducción de F4-01 y corrección mínima

1. Crear un propietario, ingrediente y dos recetas A y B del mismo espacio. Enviar un plan libre de una semana con 21 entradas, todas apuntando a A. Marcar la primera como bloqueada. Guardar v1.
2. Con otro operationId y baseVersion 1, añadir B a snapshots y apuntar solo la primera entrada a B. Mantener id, fecha, comida y locked=true. Resultado real `applied`, v2.
3. Con baseVersion 2 y nuevo operationId cambiar la cantidad de esa ficha de 1/3 a 999 sin tocar el bloqueo. Resultado `applied`, v3. Como control, cambiar el plan repetido a NO_REPEAT_PLAN sin regenerar produjo `invalid-data`.

[Persistencia](../apps/api/src/plans/persist.ts#L22) solo contrasta UUID, fecha y comida del estado previo. [El contrato](../packages/validation/src/plans.ts) valida la revisión recibida de forma aislada. La UI normal protege el plato. El servidor no puede distinguir una regeneración de una sustitución por agregado. Los eventos anteriores conservan la historia. No hubo cruce de cuentas ni se necesitó falsificar identidad.

**Corrección mínima propuesta.** Antes de reemplazar las filas, comparar por UUID el contenido canónico completo de cada ficha previamente bloqueada con la entrante, independientemente del índice. Exigir desbloqueo previo para modificarla. Permitir desbloquear sin cambiar contenido y reindexar fichas equivalentes. Devolver un rechazo accionable sin avanzar versión ni cursor. Considerar expresamente la elección de una versión divergente que implique desbloquear, para que conservar la edición no provoque un ciclo de rechazos. Probar actualización, restauración, cambio de regla, aceptación remota, desbloqueo offline encadenado y resolución concurrente. No exigir coincidencia con la receta actual.

## 4. Algoritmo

En cada ámbito se quitan posiciones fijas y sus UUID reservados. Sean D(S) la demanda abierta de las comidas de S y N(S) la unión de candidatos. Hall exige |N(S)| ≥ D(S). Para cualquier subconjunto de posiciones, completar todas las de las mismas categorías mantiene la vecindad y maximiza la demanda. Bastan los siete subconjuntos no vacíos. Al asignar una comida c a una receta de máscara k, cada holgura cambia en 1[c∈S] − 1[k intersecta S]. Solo puede romperse una igualdad de un conjunto que excluye c y usa k. [assign](../packages/domain/src/planner.ts) evita exactamente esos casos. Existe una arista admisible por el emparejamiento previo. Por inducción se completa el plan. Con repetición libre basta cobertura individual.

- Oráculo independiente de caminos aumentantes por posición, sin máscaras de holgura. Exhaustivo sobre los 792 multiconjuntos de 0–5 recetas de los siete tipos, 26 demandas no vacías de 0–2 por categoría, tres reglas y semillas 1 y 99999. Bloques sintéticos de tres para ejercitar cortes pequeños. 123 552 comparaciones, 90 884 factibles. Otras 1 200 con 0–149 recetas, 1–5 semanas reales, todas las selecciones y reglas, 1 031 factibles. Cero falsos positivos, falsos negativos o violaciones de categoría o unicidad.
- Caso voraz de la suite con siete recetas desayuno/almuerzo y siete solo desayuno. Reservar las compartidas para almuerzo es imprescindible. Retirar una exclusiva deja cobertura individual suficiente y unión insuficiente. Cuarenta semillas. En 7 000 sorteos adicionales para una posición y siete candidatos distribuidos en cuatro grupos se observaron 1 028, 967, 998, 998, 982, 1 039 y 988 selecciones. No se infiere uniformidad de calendarios.
- Calendario de 52 semanas en America/New_York, Europe/Madrid, Pacific/Kiritimati y America/Guayaquil. Inicios 1999-12-31, 2028-02-28, 2026-03-07 y 2027-10-29, siete selecciones por inicio. Las 112 series coincidieron posición por posición con el día inicial más el desplazamiento civil, incluyendo bisiesto, cambio de año y horario de verano. La semana se ancla al inicio. La validación rechaza 53 semanas, desbordamiento de año, fechas, índices, categorías o UUID de entrada incoherentes.

## 5. Snapshots, cantidades y calorías

La ficha incluye recipeId, versión observada, categorías, nombre, porciones, kcal, líneas con UUID, ingredientId, posición, cantidad textual, unidad, nota, nombres alineados y pasos ordenados. Zod verifica forma, posiciones, unicidad interna y cardinalidad. La procedencia es declarada por el cliente, incluidas revisiones offline. El servidor comprueba pertenencia de recetas e ingredientes, admite bajas lógicas y no certifica fidelidad a una versión canónica. Es adecuado para borradores. Las filas se reemplazan en cada revisión, la historia está en eventos.

La deduplicación usa JSON de la ficha completa. Dos versiones del mismo UUID coexistieron y mantuvieron una única identidad para repetición. Una modificación del objeto fuente no mutó el plan. La prueba aislada cambió porciones a cinco, nombre y cantidad a 0,000000000001. Para 1, 10, 2 147 483 647 y 2 personas se obtuvieron 1/5000000000000, 1/500000000000, 2147483647/5000000000000 y 1/2500000000000. El escalado vuelve a la fracción original con BigInt. 1/3 para tres a dos da 2/9. Al gusto conserva null.

Las kcal se suman por persona para las comidas seleccionadas del día y semana. 140 y 0 son completos, 140 y null dan 140 parcial, solo null da sin datos. Cambiar personas no multiplica ese indicador. La interfaz no presenta un total para el grupo.

## 6. Regeneración y bloqueos

[Planificador](../apps/web/src/plans.tsx) filtra bajas, datos inválidos, incidencias y recetas sin ingredientes disponibles. Admite pendientes. En la suite y sondas, día, semana y plan conservaron los UUID y reservas exteriores. Se comparó el contenido resuelto de las fichas, pues su índice puede cambiar. Con todo bloqueado y catálogo vacío el resultado fue idéntico. Endurecer la regla con bloqueos duplicados falló. Sin candidatos se conserva el original. Sustituir excluye el UUID corriente y los reservados, incluso multicategoría. Se verificaron cero, una y varias alternativas. El selector filtra incompatibles. La regeneración puede refrescar una ficha sin cambiar UUID y lo comunica. Si no cambia nada muestra un aviso. El formulario requiere elegir «Regenerar y aplicar regla». F4-01 limita estas garantías en servidor.

## 7. Límites del protocolo

Se midió JSON UTF-8 con contenido multibyte y pasos largos sintéticos. Plan de 52 semanas, tres comidas y 1 092 entradas. El límite corresponde a la operación completa. El generador puede construir un objeto mayor en memoria. [LocalStore](../packages/sync/src/store.ts#L275) ejecuta problem antes de escribir. El servidor lo repite. La interfaz explica el exceso.

| Operación B | Solicitud B | Respuesta B | Resultado real |
| ---: | ---: | ---: | --- |
| 999 999 | 1 000 069 | 1 000 056 | IndexedDB y HTTP 200 applied |
| 1 000 000 | 1 000 070 | 1 000 057 | applied y replay idéntico |
| 1 000 001 | 1 000 071 | 111 | Local too-large y envío directo HTTP 200 rejected |
| 2 × 1 000 000 | 2 000 071 | 55 | HTTP 413 antes del controlador |

Chrome real para el almacenamiento y peticiones autenticadas con el contexto de Playwright contra Nest. El conteo transaccional adicional con fake-indexeddb permaneció en una fila de cola y un borrador tras el exceso. Dos operaciones grandes válidas dieron lote de una. El cliente usa X-Mise-Plan 1 y application/json exacto para habilitar 1 MiB. El controlador con esa cabecera exige un único plan. Los demás cuerpos conservan 64 KiB. Bootstrap devolvió 2 004 581 B y pull 2 000 041 B, ambos con el plan máximo íntegro en número de entradas y tamaño. El parser de entrada no limita esas respuestas.

Con 1 092 fichas mínimas distintas se generaron 598 359 B de operación. Con 252 fichas y dos pasos adicionales de 2 000 caracteres por receta se superó el límite. El tamaño depende del contenido. La ficha sintética cercana a 1 MB prueba el transporte, excede lo que admite una receta individual de F3. Un aumento de dígitos de versión también puede consumir el último byte de margen. Se revalida al guardar y al resolver.

## 8. Consumo y almacenamiento

Repetición aislada del benchmark de [F4](F4.md), 21 muestras por duración, 300 recetas, seis líneas y cuatro pasos, sin repetición global. Los tamaños coincidieron exactamente. Las medianas varían con la carga.

| Semanas | Mediana ms | Fichas B | Operación B |
| ---: | ---: | ---: | ---: |
| 1 | 0,45 | 33 947 | 36 605 |
| 2 | 0,64 | 67 770 | 72 773 |
| 4 | 1,14 | 135 532 | 145 225 |
| 12 | 3,41 | 405 980 | 434 586 |

Segundo catálogo de una receta, tres comidas diarias. Bytes serializados del arreglo de fichas, plan, operación, cuerpo de push y resultado de SyncService en PostgreSQL. Sin cabeceras, TLS ni compresión.

| Semanas | Fichas | Plan | Operación | Push | Resultado |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 436 | 5 228 | 5 405 | 5 475 | 5 462 |
| 4 | 436 | 9 876 | 10 053 | 10 123 | 10 110 |
| 12 | 436 | 28 469 | 28 646 | 28 716 | 28 703 |
| 52 | 436 | 121 429 | 121 606 | 121 676 | 121 663 |

Chrome reprodujo los cinco pushes de F4 de dos comidas durante 52 semanas, 81 991 B dos veces por pérdida de acuse y 81 990, 81 990 y 81 989 B.

**Treinta modificaciones offline.** Plan de dos semanas y dos comidas. Alternar bloqueo y desbloqueo del primer plato 30 veces tras el alta. Primera revisión con 430 B de fichas, 3 693 B de plan, 3 870 B de operación y 3 940 B de solicitud.

- IndexedDB real, tamaño lógico de los arreglos de filas de plan serializados. Outbox de 1 a 31 filas, 3 905 a 121 055 B. Un borrador de 3 876 a 3 877 B. Tras reconectar quedaron cero operaciones, cero borradores y 3 845 B de estado remoto local.
- 31 pushes correctos, 122 146 B enviados y 121 744 B de respuestas, 243 890 B en total sin Content-Encoding. No incluye lecturas de acceso, pull, cabeceras ni tráfico de otros agregados.
- PostgreSQL, 31 eventos y 31 recibos del plan correlacionados por espacio, UUID y versión. Suma de pg_column_size sobre filas de 64 848 y 73 320 B respectivamente. Sobre payload y result, 62 276 y 68 478 B. Son estimaciones de datos almacenados, no tamaños físicos de ficheros, índices, WAL o cuota facturable.
- Crecimiento lineal con revisiones completas. El padre mantiene la revisión actual, reemplaza fichas y entradas. Se liberan pendientes confirmados. Eventos, recibos y archivo local permanecen según el modelo vigente. No se observó bloqueo durante el drenaje.

## 9. Atomicidad, concurrencia y recuperación

En PostgreSQL 17 se instaló sucesivamente un trigger temporal BEFORE INSERT que lanzaba una excepción en plan_snapshots, meal_plan_entries, sync_events y sync_receipts durante una actualización. Tras cada fallo coincidieron todas las filas del plan, entradas, fichas, eventos, recibos y workspace con cursor respecto del estado anterior. La suite también abortó un lote tras escribir el plan y una transacción local al insertar en outbox.

El bloqueo de workspace, la versión base y el recibo por operación preservaron un único efecto tras perder el acuse. Las cinco carreras de la suite, mismo plato, platos distintos, regeneración, personas y bloqueos, dieron una aplicación y un conflicto con la misma revisión canónica por pareja. La edición obsoleta tras eliminación recibió tombstone. En Chrome se resolvieron dos conflictos sucesivos con cambio de cuenta intermedio. El bootstrap final v5 coincidió con el plan local completo incluidas sus fichas. La elección es por agregado y descarta la otra intención explícitamente. En otro recorrido, bloquear offline, eliminar remotamente en v2 y elegir «Restaurar explícitamente» en Chrome produjo v3 con el bloqueo y todas las fichas originales.

**Archivo real.** Se introdujeron dos planes con UUID de receta inexistente mediante LocalStore de producción en Chrome offline. Tras recargar y conectar se obtuvo missing-source sin opción de aceptar una versión inexistente. Se confirmó el descarte de uno. Tras otra recarga, el JSON visible coincidió en entradas y fichas con el enviado y en payload con la operación archivada. Regenerar el otro con una fuente válida y conservar la edición vació la cola. Se añadieron veinte copias sintéticas para consultar la página 2 y se verificó el conteo de 21 al volver a la cuenta. La suite de F3.1 cubrió la paginación extensa. En otra sonda de plan se abortó la transacción nativa de IndexedDB en el éxito del borrado del borrador. Archivo, borradores, outbox y estado remoto permanecieron idénticos. Al confirmar otra vez sin inyección quedó una sola copia.

En otro recorrido se reconstruyó manualmente desde el JSON el nombre, inicio, semanas, personas, selección y regla, con una única receta equivalente disponible. Coincidieron los platos salvo nuevos UUID de entrada y se sustituyó la procedencia inválida. La cola sobrevivió al logout offline, se envió el alta al regresar y la copia siguió intacta. Para F4-02 documentar cómo comparar cada fecha, recrear fuentes que falten, sustituir y bloquear antes de dar por recuperado el contenido. Una recreación manual no garantiza los UUID históricos. Conservar el archivo original.

## 10. Privacidad y continuidad

Chrome 159.0.8154.110, PWA compilada, Better Auth, IndexedDB y PostgreSQL locales. La suite abrió, generó, modificó y navegó offline sin solicitudes API en el tramo observado, recargó y reabrió, recibió 503, recuperó conectividad y reenvió el mismo cuerpo. Las sondas añadieron 502 y 504 con navegador online, drenaje automático y retención del acceso durante 13 s frente a timeout de 12 s. La operación pendiente se confirmó al recuperarse. El motor limita los reintentos automáticos y permite sincronizar manualmente.

MutationObserver activo antes de sustituir la cuenta, comprobando texto visible y valores de input y select desde el cambio de cookie de continuidad. Con archivo, detalle, ficha y controles de regeneración hubo siete observaciones sin coincidencias. Con conflicto desplegado, historial y formulario modificado en tres pestañas hubo 4, 4 y 5 comprobaciones sin coincidencias y cero pushes observados durante el cambio a B. La lectura manual con el contexto anterior al volver a A recibió 401. Con el contexto renovado funcionó. La suite cubrió envío pendiente, vuelta a A y denegación entre espacios. Se acortó una autorización local a 4,5 s y el formulario modificado desapareció al vencer sin red.

Esto acota la evidencia a transiciones observables en el DOM, sin garantía sobre cada fotograma. Se mantiene el modelo de F2 para sesión local aún vigente, revocación desconocida sin red y acceso físico al perfil.

## 11. Preparación para F5

La prueba de concepto temporal leyó exclusivamente entradas y fichas de dos semanas, dos comidas, recetas repetidas, UUID compartidos y nombres históricos distintos. Filtró fechas inclusivas y escaló por línea con fracciones y BigInt, agrupando por ingredientId y dimensión compatible. No requirió catálogo, incluso para identidades ausentes. Se mantuvieron aparte tazas, masa, volumen y al gusto.

- A igual escala, 500 g + 1/2 kg dieron 1 000 g, 250 ml + 3/4 l dieron 1 000 ml y 1/3 + 2/3 de taza dieron una taza.
- Bases de 2 y 4, para dos personas, dieron 750 g, 625 ml y 2/3 de taza al día. La semana y el intervalo de días 4–10 dieron 5 250 g y 4 375 ml. El plan dio 10 500 g y 8 750 ml. Las doce combinaciones de cuatro alcances con 2, 4 y 6 personas coincidieron con los valores previstos. Al gusto siguió separado.
- Decidir en F5 el nombre a mostrar entre alias del mismo UUID, categoría de compras histórica o de respaldo, tratamiento de notas y líneas al gusto, presentación de fracciones y conservación de marcas al recalcular. Nunca unir UUID distintos por texto ni inferir masa a partir del volumen.

Hay datos suficientes para consolidar cantidades sin consultas activas. F4-01 podría modificar esas cantidades bajo bloqueo. No se implementaron compras, conversiones productivas ni PDF.

## 12. Migraciones

[20261217120000_plans](../apps/api/prisma/migrations/20261217120000_plans/migration.sql) crea RepeatRule, tres tablas e índices y añade restricciones solo sobre las nuevas tablas. Los tres SQL previos y el archivo de bloqueo no difieren de HEAD. Dos contenedores nuevos con PostgreSQL 17.12 y mise_test en loopback. Se aplicaron las cuatro migraciones desde cero. En el otro destino se aplicaron las tres primeras, se poblaron con 18 pruebas de autenticación y recetas y se aplicó únicamente F4.

Se compararon por tabla conteo y MD5 de las filas convertidas a JSONB textual y ordenadas antes y después. Coincidieron User 4, Account 2, Session 2, Verification 1, workspaces 4, workspace_members 4, ingredients 1, recipes 1, recipe_ingredients 1, recipe_steps 2, sync_events 15 y sync_receipts 25. Cursores 0, 0, 6 y 9. Prisma migrate diff entre datasource y schema terminó sin diferencias en ambos destinos. En ambos se comprobaron nueve restricciones validadas y siete índices válidos.

Claves compuestas por workspace para plan, ficha, receta y entrada. Unicidad de fecha y comida por plan. El borrado físico de fichas en una actualización elimina sus entradas por cascada dentro de la transacción. Las líneas JSONB requieren validación de aplicación. El CHECK no impone por sí solo la matriz completa de fechas ni repetición. La autorización y las referencias cruzadas se probaron en servicio.

## 13. Controles de calidad

Node 24.14.0 vía nvm, pnpm 11.21.0. Copia con archivos versionados y nuevos no ignorados. Sin credenciales de producción. La suite completa corrió sobre la migración limpia. La ruta poblada se verificó con las pruebas de siembra y comparación de datos y esquema.

| Comando | Resultado |
| --- | --- |
| pnpm install --frozen-lockfile | Correcto, Prisma Client generado |
| pnpm format:check | Correcto en los archivos incluidos por Prettier |
| pnpm lint | Correcto, cero advertencias ESLint |
| pnpm typecheck | Correcto |
| pnpm test | 60/60, cero omitidas |
| pnpm test:offline | 2/2, cero omitidas |
| pnpm build | Correcto, advertencia de tamaño de chunk de Vite |
| pnpm audit | Sin vulnerabilidades conocidas reportadas |
| git diff --check | Correcto en el árbol local |

Se conservaron todas las pruebas. Las sondas temporales reutilizaron las instalaciones de [API](../apps/api/test/plans.test.mjs), [Chrome](../apps/web/test/recipes.test.mjs) y [archivo](../apps/web/test/stability.test.mjs). Incidencias de instrumentación fuera de la suite oficial incluyeron un EPIPE al cortar la salida del benchmark, un selector de repetición corregido a combobox y un contexto de sesión caducado. Se repitieron los casos afectados con la salida completa, el rol accesible y el contexto vigente.

## 14. Interfaz, aceptación y riesgos residuales

Móvil 375 × 812 y escritorio 1366 × 900 sin desbordamiento horizontal en el detalle probado. Modo claro por defecto y oscuro emulado. Se ejercitaron estados vacíos, catálogo insuficiente, navegación semanal, bloqueo, sustitución manual y aleatoria, regeneración de día, semana y plan, ajustes, historia, conflictos, archivo, confirmación al salir y consulta de fichas. Etiquetas de formularios, botones por nombre, controles nativos, encabezados, details y role=alert facilitan el uso. Los botones repetidos «Bloquear» y «Al azar» podrían incluir fecha y comida en el nombre accesible. No se certifican contraste, lector de pantalla ni dispositivos físicos.

En Chrome se creó Pan de ayer offline con Trigo, cantidad 1/3 y paso Tostar. Tras sincronizar se cambió a 0,025, cinco porciones, Dorar y nombre Cereal para el ingrediente. Regenerar el primer día produjo una ficha nueva junto a la antigua. Tras sustituir manualmente, volver al azar, dar de baja el origen y sustituir un plato al azar, las 27 posiciones restantes conservaron exactamente sus fichas. La primera lectura anticipada devolvió v4 mientras PostgreSQL acabó en v5. Se descartó esa medición y se esperó por sondeo explícito de versión remota en IndexedDB en cada edición. Bootstrap y almacén coincidieron en v5, con tres fichas, dos históricas del mismo UUID. Un 401 inyectado durante el ajuste retiró el formulario.

La [guía del propietario](F4.md#aceptación-del-propietario-pendiente) es utilizable con la precisión de F4-03. Para la prueba de kcal parciales mezclar recetas con y sin kcal en un mismo intervalo. Siguen pendientes los diez criterios de F2, los cinco recorridos de F3 y todos los de F4. Esta auditoría no constituye aceptación funcional.

Bootstrap carga todos los últimos agregados y pull limita por registros, 50 por defecto y 100 máximo. Muchas revisiones próximas al límite podrían tensionar memoria y timeout. No se midieron producción, perfiles de años ni redes móviles físicas. Evaluar paginación por bytes, coste de retención, compresión y carga del historial si la telemetría lo justifica. Actualizar clientes antiguos que no conocen plan. CI remoto y proxy desplegado quedan fuera de esta revisión.

## 15. Preparación para Neon

El SQL es técnicamente apto en las dos rutas locales ensayadas. **Posponer su aplicación en Neon** hasta resolver F4-01 y autorizar el cambio por separado. No se consultó Neon ni se verificó su estado real. Antes de aplicar, seguir la secuencia de F4.md para destino, respaldo restaurable, historial, checksums, drift, trigger, huellas y cursores. Confirmar una única migración pendiente y coordinar actualización de API y PWA. No hubo migración remota, commit, push ni despliegue.

## 16. Recomendación de cierre técnico

Mantener abierta F4. Repetir la reproducción de F4-01 contra PostgreSQL y comprobar que se rechaza sin alterar el plan, que el reintento devuelve el mismo recibo y que siguen funcionando desbloqueo voluntario, reindexación, restauración y resolución offline. Conservar las regresiones completas y revisar los resultados de CI antes del cierre. F4-02 y F4-03 pueden resolverse con documentación.

## 17. Estabilización F4.1

17 de diciembre de 2026. **F4-01 corregido y verificado localmente.** Las secciones anteriores conservan el dictamen y los resultados previos a la corrección. Recomiendo aprobar técnicamente F4.1 para el MVP. F4-02 y F4-03 siguen como observaciones no bloqueantes y la aceptación del propietario continúa pendiente.

### Antes y después

Reproducción HTTP con Better Auth, contexto de sesión, protocolo 2, X-Mise-Plan y PostgreSQL 17.12 en mise_test aislada. Una semana libre con 21 platos, un ingrediente y dos recetas del propietario. Antes, POST /api/sync/push creó v1 con la primera entrada bloqueada, aceptó su sustitución por B en v2 y la cantidad 999 en v3. Después de la corrección se repitió desde v1 con nuevos datos. Tanto apuntar a B como alterar la cantidad original de A produjeron `rejected / locked-entry` con v1 vigente. Son dos intentos contra v1 porque ya no se crea v2.

La UI filtraba sustituciones y reservaba los bloqueos al regenerar. El contrato validaba una revisión aislada. El adaptador remoto comprobaba UUID, fecha y comida pero no leía el bloqueo ni la ficha de origen. Esto permitía modificar también ingredientes, pasos, porciones, notas, nombres, versión y kcal. [persistPlan](../apps/api/src/plans/persist.ts) ahora contrasta el contenido completo persistido dentro de la transacción, antes de escribir. Permite reindexar fichas iguales y exige separar desbloqueo de sustitución. [SyncPanel](../apps/web/src/sync-panel.tsx) explica el rechazo. Se mantienen el algoritmo, la cola, las versiones y los esquemas existentes.

### Regresiones permanentes

- [PostgreSQL](../apps/api/test/plans.test.mjs). Once alteraciones de contenido o sustitución, incluso mediante ficha compartida y desbloqueo simultáneo, más cuatro casos de eliminación, UUID y permutas de posiciones. Tras cada rechazo y replay se compararon padre, entradas, fichas, eventos y cursor completos y se contó un único recibo por operación. La primera ejecución de la prueba nueva esperaba un registro remoto incluso al eliminar una entrada. Se corrigió la aserción para exigir null en ese caso, que Zod rechaza antes de consultar la versión. Para los rechazos de transición se exige la revisión vigente.
- La misma prueba acepta nombre, personas, sustitución libre con reindexación, regeneración de día, semana y plan, cambio a regla semanal, bloqueo, desbloqueo y sustitución posterior. Cubre edición obsoleta, baja entera, restauración alterada rechazada y restauración fiel aplicada. La regresión previa de Chrome mantiene el recorrido de eliminación confirmada.
- [Chrome 159.0.8154.110](../apps/web/test/recipes.test.mjs). Dos contextos autenticados. Uno sustituyó Pan por Torta offline y otro bloqueó Pan en v2. El primer envío obsoleto produjo conflicto. Elegir conservar la edición generó un intento sobre v2, rechazado por bloqueo. Tras recargar se mantuvieron el aviso y Torta. Solo al aceptar expresamente el servidor volvió Pan bloqueado.
- Sin conexión se desbloqueó Pan y se sustituyó por Torta. Tras recargar quedaban dos operaciones en IndexedDB. Se perdió la respuesta del desbloqueo después del commit. Se comprobaron bases 2, 2 y 3, igualdad de las dos primeras operaciones incluido operationId, ficha original en el desbloqueo, sustitución posterior, cola vacía y bootstrap íntegro v4. No hubo reintento automático del rechazo de negocio.

### Controles y límites

Node 24.14.0 y pnpm 11.21.0 en una copia sin .env ni datos personales. Pasaron pnpm install --frozen-lockfile, pnpm format:check, pnpm lint, pnpm typecheck, pnpm test (62/62), pnpm test:offline (2/2), pnpm build, pnpm audit sin vulnerabilidades conocidas y git diff --check. Cero omisiones. Persiste la advertencia de tamaño de chunk de Vite. Las dos regresiones de F4.1 también pasaron aisladas. No se repitió el recorrido exhaustivo histórico del generador.

Las huellas de los cuatro SQL coincidieron antes y después. Cuatro migraciones aplicadas desde cero en PostgreSQL 17.12 local. Prisma migrate status al día y migrate diff sin diferencias. No se alteraron PostgreSQL ni IndexedDB en su estructura. Sin nuevas dependencias ni acceso a Neon.

La resolución sigue siendo por agregado. Aceptar el servidor sustituye el borrador completo por decisión del propietario. Si se conserva una edición incompatible, hay que resolver el bloqueo antes de volver a enviarla. La comparación protege la historia persistida desde el bloqueo, sin certificar contenido anterior ni reparar retrospectivamente versiones ya alteradas. Pendientes CI remoto y aceptación funcional. No se autoriza por este informe ninguna operación remota.

## 18. Resultado de la verificación final

La [verificación de F4.1](VERIFY-F4.1.md) sustituye el dictamen previo a la corrección. F4-01 superó las 15 alteraciones y la secuencia concurrente y offline. F4-02 y F4-03 siguen como P2 y P3 no bloqueantes. La guía explica la reconstrucción y la reserva de alternativas. Migración de planes verificada en Neon. Aceptación funcional pendiente.
