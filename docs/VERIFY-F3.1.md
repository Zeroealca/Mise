# Mise · Verificación técnica final de F3.1

**Veredicto técnico definitivo de F3.1 · APROBADO.** La [verificación focalizada](#11-verificación-focalizada) resuelve el bloqueo residual de F3-02. Se conserva la revisión anterior como evidencia histórica.

17 de diciembre de 2026 · Árbol local de main sobre 751aef0, incluidos los cambios y archivos sin seguimiento de F3 y F3.1. El commit por sí solo no reproduce esta revisión.

## 1. Veredicto histórico anterior a la paginación

**NO APROBADO.** Queda un bloqueo P1 en F3-02. La aplicación promete conservar una copia al descartar la única receta activa. Al descartar la número 21 comprobé que la transacción conserva todo su contenido en IndexedDB, pero la aplicación deja esa receta fuera del alcance del usuario. El problema se reproduce con 20 copias previas en el mismo espacio, incluso si la receta recién descartada es la única que interesa recuperar.

## 2. Matriz de resolución

| Hallazgo de la [auditoría](AUDIT-F3.md) | Resultado | Evidencia decisiva |
| --- | --- | --- |
| F3-01 · Correspondencia de ingredientes | Resuelto en los casos probados | Las líneas conservan UUID y propiedades al sustituir y reordenar. El reintento produjo una única versión. |
| F3-02 · Única copia de una receta rechazada | Parcial, bloqueante | Se impide aceptar una versión inexistente. El archivo resistió un aborto transaccional. Solo 20 de 21 copias resultaron consultables. |
| F3-03 · Cambios sin guardar | Resuelto en los casos probados | Cancelar conserva el formulario. Confirmar mantiene la cola. El bloqueo obligatorio sigue siendo inmediato al conocer la causa. |
| F3-04 · Privacidad | Resuelto en los casos probados | Sin contenido anterior observado bajo la nueva identidad ni envíos cruzados en las transiciones ensayadas. |

## 3. Evidencia independiente

Revisé el código y las regresiones y ejecuté escenarios adicionales con datos nuevos y sondas temporales separadas de la suite. La independencia corresponde al método de comprobación, sin un segundo revisor humano. Usé una copia sin archivos de entorno, Chrome real 159.0.8154.59, IndexedDB, service worker, API local y PostgreSQL aislado. Contrasté el DOM, las filas locales, las peticiones y el estado persistido por el servidor. No cambié el producto ni las pruebas del repositorio.

### F3-01 · Bajas, duplicados y reintentos

- Creé sin red Salsa y Salsa dos. El propietario eliminó Comino y Canela en el servidor antes de reconectar. Tras el rechazo y otra recarga offline aparecieron ambos nombres originales. Salsa conservó Comino 1/3 g con nota «primera», Canela 3 g «segunda», Comino al gusto «al final» y Arroz 0,125 kg «sin cambiar».
- Durante la corrección offline seleccioné un reemplazo y moví líneas. El orden final fue Canela molida, Comino fino, Arroz y Comino fino al gusto. Contrasté cada UUID de línea con la referencia original y su sustitución elegida, cantidad exacta, unidad, nota y posición. Arroz siguió en 1/8 kg, equivalente exacto de la entrada decimal. La segunda receta se corrigió por separado con 1,5 cucharaditas. Ninguna resolución sobrescribió la otra.
- Interrumpí la primera respuesta de envío después de que el servidor aplicara la operación. Dos envíos con el mismo UUID y cuerpo dejaron un recibo y un evento de versión 1.
- Dos contextos de la misma cuenta crearon Tomate y Pimiento con identificadores distintos. Hubo dos rechazos `duplicate` y un `missing-ingredient`. Ajo se sincronizó de forma independiente. Descarté los duplicados por separado con recarga intermedia y sustituí las referencias en orden inverso. Pimiento conservó 2,50 unidades y «rojo», Tomate 1/2 taza y «maduro». El contenido canónico coincidió con el esperado y quedaron cero pendientes.

El vínculo por línea se conserva en el borrador local de `packages/sync/src/store.ts` y se utiliza en `apps/web/src/recipes.tsx`. Los nombres anteriores a esta corrección solo pueden reconstruirse cuando queda evidencia suficiente.

### F3-02 · Ausencia remota y baja registrada

Ante la creación rechazada por dependencia inválida no apareció la opción de aceptar una versión remota inexistente. La corrección y el envío posterior funcionaron en las dos recetas anteriores. En otra prueba, con el editor abierto en versión 1, una baja remota de versión 2 ofreció aceptar la baja o restaurar, sin descarte local. Restaurar explícitamente conservó el contenido en versión 3 sin crear copia de descarte. El método `resolve` de `store.ts` contrasta operación, revisión local y versión remota y rechaza decisiones incompatibles con la existencia de la entidad.

### F3-03 · Cierre voluntario y bloqueo obligatorio

El editor limpio permitió salir sin aviso. Con solo una nota modificada y la cola vacía, cancelar conservó el texto. Guardé offline y reordené pasos. El aviso identificó un cambio pendiente y los campos sin guardar. Cancelar mantuvo ambos y permitió seguir editando. Confirmar sin red ocultó el editor, la recarga permaneció bloqueada y la operación guardada siguió en la cola. Al reconectar se observó 401.

Acorté a cuatro segundos la vigencia local de una autorización de prueba sin red. Al vencer desapareció el formulario modificado sin diálogo. También revoqué en PostgreSQL las sesiones del usuario sintético durante la edición de un ingrediente. El 401 al sincronizar bloqueó la interfaz sin pedir confirmación. El cambio obligatorio de cuenta tampoco pidió permiso.

### F3-04 · Transiciones e identidad

La regresión de Chrome de `apps/web/test/stability.test.mjs` mantuvo observación continua en cinco pestañas con listado, búsqueda, detalle, formulario, catálogo, recuperación de rechazos y operaciones pendientes. Añadí un recorrido con archivo desplegado, conflicto real por edición concurrente, formulario modificado e ingrediente pendiente.

Instalé el observador antes del cambio de sesión y comprobé texto visible y valores de campos desde el cambio de marcador de identidad. En ocho observaciones de mutación bajo B hubo cero coincidencias con los datos privados de A, cero diálogos y cero envíos. B tenía archivo y cola vacíos. Al volver a A se conservaban sus 21 copias, el conflicto seguía pendiente de decisión y el UUID en cola se envió una vez.

Para separar cuenta y espacio probé además dos workspaces del mismo propietario en el mismo origen de Chrome. Usé directamente LocalStore con un rechazo sintético en el primero. Se bloqueó aceptar la ausencia remota y el descarte dejó una copia en el primero y cero en el segundo, sin borradores ni operaciones en el segundo. Esta última comprobación cubre el almacén, sin simular un selector de espacios en la UI.

## 4. Archivo de recuperación y reproducción del bloqueo

1. En un perfil con archivo vacío, crear Puerro y Sal y sincronizarlos. Desconectar Chrome y crear Caldo privado 01 a 21 con Puerro. En 01 usar 1/3 de taza de Puerro picado, Sal al gusto con nota «al final» y dos pasos. Guardar otra edición del segundo paso. En las otras veinte usar 0,125 kg de Puerro.
2. Eliminar ambos ingredientes desde el servidor como propietario y reconectar. Comprobar 21 creaciones rechazadas y 22 operaciones contando la edición encadenada. Volver a desconectar. Cancelar el primer descarte conserva el estado.
3. Confirmar individualmente los descartes del 01 al 21. Recargar offline y abrir «Copias locales sin enviar». Buscar 21 y comprobar los controles disponibles.
4. **Resultado**. IndexedDB contiene 21 filas completas. El DOM muestra 20 bloques, del 01 al 20, sin el 21 ni controles para avanzar. Reconectar no reenvía las operaciones descartadas. La lectura instrumental de la base permite comprobar la existencia de la última copia, pero exige acceso técnico fuera de la aplicación.

**Causa.** En [sync-panel.tsx](../apps/web/src/sync-panel.tsx#L171) la consulta `db.recovery.limit(20).toArray()` recorre las claves autoincrementales en orden ascendente. El panel solo presenta esos resultados como JSON. Otras copias, incluidos ingredientes descartados, también ocupan posiciones. El [informe de F3](F3.md) reconoce el límite. La orientación del README no ofrece una vía para llegar al resto.

**Integridad y atomicidad.** Antes del descarte efectivo provoqué un aborto de la transacción nativa de IndexedDB al completarse el borrado del borrador, después de escribir el archivo y retirar la cadena. Apareció el aviso de fallo. Archivo, cola, borradores y estado remoto local coincidieron exactamente con el estado anterior. Tras recargar y confirmar sin inyección comprobé en las 21 filas la igualdad de `payload`, `original.draft` y `original.chain` con los originales, incluidos los resultados de rechazo y la edición posterior de 01. Véase [store.ts](../packages/sync/src/store.ts#L389).

**Recuperación manual comprobada para una copia visible.** Revisar primero si la receta ya está activa o pendiente. Abrir la copia, tomar el contenido de `payload` y relacionar el identificador de cada línea con `original.draft.references[id].name`. Seleccionar o recrear los ingredientes ausentes y transcribir en Nueva receta las cantidades, unidades, notas, líneas al gusto, pasos, porciones, categorías y calorías. Guardar una sola vez y comprobar la sincronización antes de repetir. Usando solo el texto mostrado para 01 reconstruí offline el contenido. Tras reconectar y recargar se enviaron dos altas de ingredientes y una de receta. Quedó una sola receta activa equivalente con UUID nuevos de receta, líneas y pasos. Repetir manualmente el alta podría duplicarla.

**Ciclo de vida.** El descarte confirmado sustituye el borrador activo y su cadena por una copia local aislada por cuenta y espacio. Persiste al recargar, cambiar de cuenta y volver, y recrear la receta. No observé purga, consumo automático ni respaldo del archivo en servidor. Depende del perfil, origen, cuota y conservación de los datos del navegador. Borrar el almacenamiento puede destruir la única copia. El procedimiento manual es laborioso y la documentación existente resulta insuficiente para las copias ocultas.

**Corrección mínima propuesta, sin implementar.** Añadir «Mostrar más» por clave de recuperación dentro del ámbito activo, reiniciar la navegación al cambiar de identidad o espacio y documentar la reconstrucción manual y la comprobación previa de duplicados. Invertir el orden seguiría ocultando copias. Conservar la transacción y evitar reenvíos o purgas automáticas. Probar 21 y 41 copias mixtas en Chrome con acceso a la primera, intermedia y última tras recarga offline y nueva autenticación, aislamiento y una sola alta al reconstruir. Basta con poder consultar íntegramente cada copia.

## 5. Controles de calidad

Node 24.14.0 y pnpm 11.21.0. Ejecución local.

| Control | Resultado |
| --- | --- |
| `pnpm install --frozen-lockfile` | Correcto |
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | Correctos |
| `pnpm test` | 53/53 sin omisiones desde cero y 53/53 desde F2 poblada. Misma suite en ambas rutas |
| `pnpm test:offline` | Tres ejecuciones consecutivas de 2/2 |
| `pnpm build` | Correcto |
| `pnpm audit` | Sin vulnerabilidades conocidas reportadas |
| `git diff --check` | Sin errores |

Se ejecutaron las regresiones de F2 sobre escrituras obsoletas, atomicidad, cursores y reintentos, las de F3 sobre cantidades, dependencias, bajas, conflictos y aislamiento y el grupo de Chrome de F3.1. La primera sonda adicional confundió la versión lógica 4 de Dexie con la versión nativa 40. Corregí solo esa aserción de diagnóstico y completé el recorrido. No hubo cambios de esquema.

## 6. Estabilidad offline

Las tres ejecuciones consecutivas duraron 19,148 s, 18,900 s y 19,254 s. Sin reintentos automáticos ni ampliación de plazos. El timeout histórico no reapareció. Su causa y fase exacta siguen indeterminadas. No hay evidencia adicional para considerarlo bloqueante.

## 7. Migraciones y compatibilidad

PostgreSQL 17.12 y Prisma 7.10.1 en dos proyectos Compose aislados y accesibles por loopback.

- Desde vacío apliqué las tres migraciones. Desde F2 ejecuté primero 13 pruebas previas de autenticación y sincronización para poblar la base y añadí únicamente `20261217000000_recipes`.
- Antes y después de actualizar F2 coincidieron los conteos y las huellas MD5 de filas completas ordenadas en las ocho tablas previas. Se conservaron 4 usuarios, 2 cuentas, 2 sesiones, 1 verificación, 4 espacios con sus cursores, 4 membresías, 47 eventos y 59 recibos.
- En ambas rutas `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` terminó con código 0. En las cuatro tablas de producto se verificaron 13 restricciones validadas y 9 índices válidos.
- F1 y F2 coinciden con HEAD. Las huellas SHA-1 locales coinciden con las registradas antes de estabilizar F3. La migración de recetas sigue sin seguimiento en Git, así que su comparación se basa en la huella previa disponible.

| SQL | SHA-1 |
| --- | --- |
| F1 | `ff5b0d32d19e70df43f85295534068ab6cd5b08e` |
| F2 | `7cd951a85a09f97faeeaa53f31745dc69ef50411` |
| F3 | `e35e22364fea24575286fdad1f5d955a169b19e8` |

Se mantiene Dexie v4. Se reutiliza el almacén de recuperación y se conservan las referencias en el borrador local. La regresión con borrador previo y los recorridos de envío, recepción, rechazo y repetición no revelaron incompatibilidades con el protocolo de F2 y F3. No se requiere cambiar SQL para corregir el límite observado.

## 8. Riesgos residuales

La observación del DOM cubre las transiciones ensayadas bajo el modelo de F2. No certifica cada fotograma ni protege frente a inspección directa del perfil local. La revocación remota requiere que el cliente la conozca. Los campos sin guardar se pierden al confirmar la salida o bloquear obligatoriamente. Siguen pendientes dispositivos físicos, CI remoto, entorno desplegado y los diez criterios funcionales manuales del propietario.

## 9. Preparación para Neon

El SQL superó ambos ensayos locales. No se accedió a Neon y se desconoce el estado real del destino. Recomiendo aplazar la aplicación hasta corregir y verificar F3-02 y contar con autorización. Antes de ejecutarla, comprobar destino, historial y huellas de F1 y F2, ausencia de divergencias y disponibilidad de recuperación. Confirmar que solo queda pendiente la migración de recetas.

## 10. Cierre técnico

Mantener F3 abierta y posponer F4. La nueva verificación puede centrarse en el acceso completo al archivo, su aislamiento y la recuperación sin duplicados, junto con las regresiones existentes. No se identificó otro impedimento específico para F4 o F5 dentro del alcance revisado. Ningún criterio manual se registra como aprobado.

## 11. Verificación focalizada

17 de diciembre de 2026. Chrome real, IndexedDB, Better Auth y PostgreSQL 17 local. En la [regresión oficial](../apps/web/test/stability.test.mjs) se combinaron tres descartes reales con filas sintéticas de recetas e ingredientes con la misma fecha. Se recorrieron cinco páginas completas de veinte copias y se comparó el contenido de cada una con la secuencia de claves primarias de IndexedDB. No hubo omisiones ni duplicados. Una segunda pestaña añadió la copia 101 en la página cuatro. La vista conservó sus filas, habilitó una sexta página y permitió consultar la última copia.

La navegación sin red generó cero solicitudes a la API. El mismo propietario tuvo un archivo independiente en otro espacio simulado mediante LocalStore. La transición de cuenta se observó en el DOM con el archivo abierto. Al regresar se recorrieron las seis páginas. Cero envíos automáticos. El recorrido automatizó la reconstrucción manual de la última receta a partir del contenido visible y sus referencias. Se envió una sola alta y el archivo permaneció intacto.

F3-01, F3-03 y F3-04 conservan los resultados favorables de la ronda anterior. F3-02 queda resuelto. La aprobación técnica no implica aceptación funcional del propietario.
