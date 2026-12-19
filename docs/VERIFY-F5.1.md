# Verificación independiente de F5.1

**NO APROBADO.** Sobre a37f23d52669a0d3a96229d7db1bde17268010bf y los cambios locales de F5 y F5.1, las dos reproducciones originales pasaron. Una prueba adicional detectó pérdida silenciosa de ediciones de productos manuales. F5 continúa abierta.

## F5-05 · P1 · Se pierde la edición de un producto manual

Chrome 159.0.8154.110, IndexedDB real, dos pestañas de un perfil desechable, API local y PostgreSQL 17.12. Reproducción adicional con la [preparación sintética](../apps/web/test/shopping-fixture.mjs).

1. Crear Aceite de 2 L sin nota, esperar la sincronización, abrir el mismo día en A y B y desconectar el perfil. Abrir Opciones de Aceite en ambas.
2. En A escribir 3 en Cantidad opcional y «Botella retornable» en Nota opcional. Dejar también 1/2 en Total comprado. Leer los campos antes de guardar.
3. En B registrar solo 1 L comprado. Esperar en A «Comprado 1 L» sin salir de la lista.
4. Leer de nuevo FormData del formulario de producto en A. La cantidad volvió de 3 a 2 y la nota quedó vacía sin aviso. El total propuesto de 1/2 siguió visible en el otro formulario.
5. Pulsar Guardar producto en A. La cola pasó de tres operaciones a cuatro, incluidas dos de pollo del escenario anterior. Reconectar y esperar cero pendientes. Persistieron 2 L, nota vacía y 1 L comprado. En otra ejecución, B cambió la cantidad a 5 L y A perdió su propuesta de 3 L al recibir los 5 L.

El [formulario manual](../apps/web/src/shopping.tsx#L370) usa baseVersion como clave de React y defaultValue para los campos. Una compra incrementa la versión del producto y React sustituye los controles. Guardar lee los controles nuevos con el contexto vigente. El texto perdido nunca alcanzó la transacción local, por lo que ni la outbox ni la recuperación pueden restituirlo. No se observó corrupción de registros ya confirmados. El bloqueo se debe a la pérdida inadvertida de una edición activa, incluso cuando B solo toca otro campo.

Para levantar el bloqueo, conservar los campos modificados y la revisión de apertura por producto, mostrar la divergencia antes de sustituir datos y verificar ambas decisiones ante una tercera revisión. Repetir con pestañas offline y con pull remoto. No se aplicó una corrección.

## F5-01 · Impresión

Se ejecutaron [privacidad](../apps/web/test/shopping-privacy.test.mjs) y [contexto](../apps/web/test/shopping-context.test.mjs). La observación continua de mutaciones de body, nodos añadidos, marcador privado, iframe, aperturas y URL Blob no detectó exposición en las transiciones probadas. Chrome nativo registró beforeprint con el documento presente y ningún afterprint durante la observación. Con el diálogo interceptado y sin eventos finales, la salida online y entrada de Bea en la misma pestaña dejaron cero raíces privadas, también en medio print. La salida offline desde otra pestaña, cambio de workspace, caducidad sin interacción y 401 limpiaron el documento. Un 503 con permiso vigente permitió imprimir.

Retener la descarga del módulo hasta después del cambio de cuenta produjo cero llamadas a imprimir. Dos solicitudes consecutivas dejaron una raíz y un afterprint tardío no retiró la segunda. Escape simuló volver tras cancelar. En una prueba adicional se activaron Volver al plan y Cerrar sesión mediante click programático, sin pointerdown ni tecla que limpiaran antes. El desmontaje retiró la raíz y el cierre eliminó el contenido privado. Tras entrar de nuevo con la cuenta original se pudo imprimir y descargar un JSON con la ficha sintética.

La primera aserción auxiliar buscaba ausencia del paso en todo body al volver al plan autorizado. El propio plan muestra ese paso. Se comprobó allí la ausencia de raíz e iframe y se mantuvo la comprobación completa al salir. La [impresión](../apps/web/src/print.ts) retira escuchas mediante abort y elimina afterprint al retornar. No requiere temporizador, ventana auxiliar ni Blob. El [respaldo JSON](../apps/web/src/backup.tsx) sí usa una URL con revocación programada a 30 s, comprobada por inspección. Los archivos descargados, diálogo y cola del sistema quedan fuera del control de Mise.

## F5-02 · Totales y persistencia

En la [suite de edición](../apps/web/test/shopping-edits.test.mjs) y en la reproducción adicional sobre 800 g, A conservó 200 g frente a 500 g de B. La aplicación expresa dejó 200 g. En el recorrido adicional B pasó a 650 g durante la revisión. Desapareció la decisión anterior y conservar dejó solo las dos operaciones de B pendientes. Dos perfiles independientes simularon dispositivos con pull de 500 y 600 g. A no envió operaciones al conservar. Sal al gusto y pollo de 1/3 g se enviaron por separado sobre bases 0 y 2, sin plan ni snapshots.

Pasaron el recálculo de dos a cuatro personas (800 g a 8/5 kg) sin conflicto artificial, exclusión y reincorporación con 2/3 sin enviar, recarga con cuatro operaciones, cambio manual de L a ml sin reinterpretación, baja y restauración. La propuesta de total es temporal y la recarga conserva las operaciones guardadas. F5-05 afecta a los campos descriptivos y la cantidad necesaria del manual.

Las [pruebas de persistencia](../apps/api/test/plans.test.mjs) y de sincronización comprobaron rollback, aislamiento, versiones competidoras, recuperación, orden de cola, acuse perdido y reenvío idempotente. El rechazo conservó fila, versión, eventos y cursor, con un recibo estable al repetir. Pasaron consolidación exacta, PDF A4, exportación, vista previa, importación sintética, reversión, service worker y reinicio offline.

## PostgreSQL aislado y calidad

Tras una interrupción de Docker se recrearon ambos destinos y se repitió la preparación de F4.2 desde git archive de HEAD con 18/18 pruebas. Se aplicaron seis migraciones desde cero y únicamente 20261218120000_shopping sobre las cinco de F4.2. Coincidieron los cinco SQL con HEAD y los seis SHA-256 con ambos historiales. Prisma migrate diff vacío en ambos. SQL aditivo, PK por espacio e id, FK compuesta al plan y versión positiva validadas, dos índices válidos y listos.

Coincidieron conteos y huellas MD5 de filas completas JSONB ordenadas de las quince tablas previas. Se conservaron 8 usuarios, 8 espacios con cursores, 8 membresías, 24 ingredientes, 94 recetas incluidas incompletas, 89 líneas, 29 pasos, 3 planes, 84 entradas, 24 snapshots, 148 eventos y 181 recibos. Account, Session y Verification estaban vacías.

Node 24.14.0 y pnpm 11.21.0. Instalación congelada, pnpm test 86/86 en 109,11 s y pnpm test:offline 2/2 en 22,91 s sin omisiones. Build con 14 entradas y 592,56 KiB de precache. pnpm audit sin vulnerabilidades conocidas. Las sondas adicionales fueron temporales y no cuentan entre las 88 pruebas.

## Decisión y aceptación pendiente

Sin conexión a Neon, respaldo nuevo, restauración de datos personales ni migración remota. El estado actual de Neon queda sin verificar. No se publicó ni se ejecutó Actions. Se mantiene pnpm/action-setup@v4 y queda pendiente verificar v5 y la advertencia de Node 20 en F6. Persisten F5-03 y F5-04 de la [auditoría](AUDIT-F5.md). F6 sin iniciar.

Se mantienen todos los criterios manuales de [F2, F3, F4, F4.2 y F5](ROADMAP.md). Recorrido posterior en entorno compatible y aislado:

1. Autenticarse, crear y editar una receta, dejar otra incompleta y comprobar que solo la completa participa en la generación.
2. Generar un plan, sustituir un plato, bloquearlo y comprobar su conservación al regenerar.
3. Abrir la lista diaria, registrar una compra parcial, cambiar personas y revisar el saldo. Excluir y reincorporar un ingrediente. Añadir un manual y repetir F5-05.
4. Revisar calendario, compras y fichas en PDF. Exportar JSON y verificar la vista previa e importación solo en un espacio desechable con datos de prueba.
5. Desconectar, editar y recargar. Reconectar y comprobar cola, conflictos y totales. Salir, cambiar de cuenta y verificar aislamiento. Volver a entrar y revisar impresión y respaldo.
6. Repetir en Android, iOS y Safari y comprobar cancelación y salida en diálogos gráficos reales. Todo el recorrido del propietario sigue pendiente.

## Seguimiento F5.2

[F5-05 reproducido y corregido localmente](F5.2.md). Tras la compra de 1 L en B, A conserva 3 L y «Botella retornable» al guardar y reconectar. El dictamen histórico corresponde al corte anterior. F5 sigue abierta hasta la verificación independiente.

## Cierre técnico de F5

[Verificación final y migración](VERIFY-F5.2.md). F5.1 y F5.2 completadas y verificadas. Los tres bloqueantes se resolvieron y F5 quedó cerrada técnicamente. Los resultados anteriores corresponden a sus respectivos cortes. La aceptación funcional del propietario sigue pendiente.
