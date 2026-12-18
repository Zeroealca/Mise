# Verificación focalizada de F4.1

**APROBADO CON OBSERVACIONES NO BLOQUEANTES** para pasar a las comprobaciones previas en Neon. Base c6757ee más los cambios de planes, separados de importación y borradores de recetas. El dictamen local no autoriza aplicar otra migración.

## Protección y atomicidad

La [regresión PostgreSQL](../apps/api/test/plans.test.mjs) ejecutó SyncService.push con el bloqueo del workspace. En 11 intentos se rechazó con `locked-entry` cambiar la receta o la ficha compartida, incluidos identificador de ingrediente, cantidad original, nota, nombre, pasos, porciones, kcal y versión. Incluye desbloquear y sustituir o alterar la cantidad en una sola revisión. La eliminación individual, el UUID nuevo y los intercambios de fecha o comida dieron cuatro `invalid-data`.

Tras repetir cada operación hubo una respuesta idéntica y un único recibo por UUID. La baja individual con calendario incompleto devolvió registro nulo. Los demás rechazos devolvieron el registro canónico. Coincidieron cabecera con versión, entradas, fichas, eventos y cursor. La comparación canónica de la ficha persistida admite reindexación sin alterar su contenido. Se aceptaron nombre, personas, cambio a regla semanal, regeneración de día, semana y plan, baja completa, restauración fiel, desbloqueo y sustitución posterior. Se rechazó la restauración alterada.

## Chrome 159.0.8154.110 e IndexedDB

La [regresión HTTP](../apps/web/test/recipes.test.mjs) usó dos contextos autenticados con Nest y PostgreSQL locales. El bloqueo remoto en v2 provocó conflicto al sustituir desde v1. Conservar la edición produjo rechazo explícito. Tras recargar seguían el aviso y Torta. Aceptar el servidor recuperó Pan bloqueado. Sin red se guardaron desbloqueo y sustitución. Sobrevivieron ambos a la recarga. Tras perder el acuse de v3 se observaron bases 2, 2, 3, con los dos primeros cuerpos de operación idénticos. Recuperación automática, cero pendientes y bootstrap v4 idéntico al plan esperado. Se verificó también la conservación histórica con cambios de origen y el calendario offline de 52 semanas.

## Observaciones

- F4-02 (P2). La [auditoría](AUDIT-F4.md) comprobó reconstrucción manual y conservación del archivo. La regresión de recuperación mantiene la copia del rechazo. La consulta conserva las fichas aunque falten fuentes activas. Recrearlas requiere intervención y puede cambiar los UUID. Borrar el perfil puede destruir la única copia.
- F4-03 (P3). Siete desayunos distintos ocupan las siete plazas semanales sin repetición. Las pruebas de alternativas y restricciones confirman que se necesita una octava opción o permitir repeticiones. Es una condición del recorrido. No se encontró pérdida de integridad ni bloqueo de la aplicación.

## Calidad y ensayo local

Node 24.14.0 y pnpm 11.21.0. Pasaron pnpm install --frozen-lockfile, pnpm format:check, pnpm lint, pnpm typecheck, pnpm test (62/62), pnpm test:offline (2/2), pnpm build, pnpm audit sin vulnerabilidades conocidas y git diff --check. Sin omisiones ni dependencias nuevas. El recurso JS principal ocupa 498,95 kB antes de gzip.

PostgreSQL 17 aislado desde vacío y desde F3 con usuario, workspace, receta, ingrediente, evento, recibo y cursor. Checksums de Prisma correctos, doce tablas anteriores con huellas SHA-256 idénticas en la ruta poblada, trigger y función intactos. Sin drift en F3 ni tras ambas rutas a F4. Nueve restricciones validadas, incluidas cuatro FK, y siete índices válidos y listos. El SQL aditivo crea RepeatRule y tres tablas y solo altera esas tablas nuevas. SHA-256 de 20261217120000_plans · `2b064081eb52e43d5e42162f69332a95b199ee5e17ad90502221299748b48600`.

## Neon de desarrollo

La configuración raíz directa y agrupada coincidió en endpoint, proyecto, rama, rol y base. Ambas sesiones verificaron el certificado y negociaron TLS 1.3. Con las tres huellas del historial correctas y sin drift frente a c6757ee, Prisma identificó únicamente la migración de planes en la entrega aislada. Se excluyó expresamente la propuesta local de borradores.

Se creó un respaldo directo de datos y esquema con pg_dump 17 en formato personalizado, verify-full y channel binding obligatorio, sin propietarios ni privilegios. Se verificó SHA-256 y se restauró con pg_restore en PostgreSQL 17 aislado. Directorio privado 0700 fuera de Git, dump y checksum 0600. Conservar hasta la aceptación. El ensayo pasó sin drift antes y después de migrate deploy, con idénticas huellas y trigger.

Tras repetir las comprobaciones se aplicó solo `20261217120000_plans` por DIRECT_URL con Prisma migrate deploy. Status al día, cuatro checksums correctos y diff vacío. En ambas conexiones se verificaron meal_plans, meal_plan_entries y plan_snapshots vacías, nueve restricciones validadas, cuatro FK sin filas huérfanas posibles y siete índices válidos. Las huellas ordenadas del contenido de las doce tablas anteriores coincidieron con el respaldo, incluidos usuarios, espacios, recetas, ingredientes, líneas, pasos, eventos, recibos y cursores. Sin cambios en user_workspace ni en su función. No se ejecutaron suites ni se insertaron datos de prueba en Neon.

La [hoja de ruta](ROADMAP.md) registra el cierre y la aceptación manual pendiente.

## CI de main

La [primera ejecución](https://github.com/Zeroealca/Mise/actions/runs/50205959143) aprobó las regresiones de planes. R1 agotó la espera de 4 s del encabezado de ingreso tras salir y R4 agotó 30 s. Varias suites de Chrome mostraron latencias altas simultáneas. Para reducir la competencia por recursos, pnpm test ejecuta los archivos en serie. Se mantienen límites, aserciones, cobertura y carreras concurrentes dentro de cada prueba. La suite local completa y la [ejecución posterior](https://github.com/Zeroealca/Mise/actions/runs/50206756925) pasaron. La duración sigue dependiendo de la carga del runner.

## Alcance temporal

El resultado de cero migraciones pendientes y ausencia de drift corresponde al corte inmediatamente posterior a F4. Durante CI el entorno de desarrollo avanzó por otra operación. Una lectura posterior confirmó una quinta migración externa a esta entrega y coincidencia de las huellas originales de recetas (campos de F4), ingredientes, eventos y recibos. La base actual ya no equivale al esquema aislado de F4. Para la aceptación personal se requiere la versión compatible con el destino. CI verifica exclusivamente la entrega publicada.
