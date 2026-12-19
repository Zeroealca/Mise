# Verificación focalizada de F5.2

## Dictamen previo a Neon

**APROBADO CON OBSERVACIONES NO BLOQUEANTES.** Se verificaron los cambios locales sobre a37f23d. No se reprodujeron F5-05, F5-01 ni F5-02. Persisten las observaciones de presentación F5-03 y F5-04 de la [auditoría](AUDIT-F5.md). No se realizó la aceptación del propietario.

## Formularios manuales

Además de las regresiones permanentes, una sonda temporal utilizó dos pestañas de Chrome 159.0.8154.110, perfiles desechables, IndexedDB real, Nest y PostgreSQL 17 aislado actualizado desde F4.2. Se leyó FormData antes del cambio, al recibir la compra y tras sincronizar. Se inspeccionaron directamente drafts, remote y outbox y se cotejó el JSON completo y la versión con shopping_items por UUID.

| Producto inicial | Propuesta de A sin guardar | Compra de B | Resultado guardado |
| --- | --- | --- | --- |
| Leche, 1 L | 2 L, Deslactosada | 1 L | 2 L necesarios, 1 L comprado, 1 L pendiente, Deslactosada |
| Aceite, 2 L | 3 L, Botella retornable y total separado de 1/2 | 1 L | 3 L necesarios, 1 L comprado, 2 L pendientes, Botella retornable |

Sin red, escribir no encoló operaciones. La revisión 2 conservó la necesidad anterior y la nota vacía, con 1 L comprado. El editor de A mantuvo la propuesta íntegra. Solo al guardar apareció la segunda operación, con bases ordenadas 1 y 2. B mostró el saldo esperado. Tras reconectar coincidieron ambas persistencias en revisión 3 y la cola quedó vacía.

La [prueba original](../apps/web/test/shopping-manual.test.mjs) también reprodujo la secuencia de pollo previa a Aceite. Se verificaron filtros, reordenamiento, cambio de personas, producto independiente, alta, eliminación sin restauración, cambio de unidad, confirmación y descarte ante divergencias y una tercera revisión. Dos perfiles probaron pull y un único push de shopping sin snapshots. La comparación mantiene la fila inicial y trata cantidad y unidad como una medida antes de utilizar la revisión actual. Una carrera más tardía sigue sujeta al control de escritura y conflictos del servidor.

Las regresiones de contexto, privacidad y edición cubrieron salida voluntaria y offline, cambio de cuenta y espacio, autorización vencida o revocada, respuesta tardía, impresión y total parcial obsoleto. El borrador sin enviar termina al abandonar el intervalo o perder autorización. Quedan pendientes dispositivos físicos y diálogos gráficos.

## Controles locales

Node 24.14.0 y pnpm 11.21.0. Pasaron instalación congelada, formato, lint, tipos, pnpm test (91/91 en 134,28 s), pnpm test:offline (2/2 en 19,62 s), build, auditoría sin vulnerabilidades conocidas y git diff --check. Sin omisiones. Las dos sondas adicionales no se cuentan entre las 93 pruebas.

Dos instalaciones aisladas con seis checksums correctos y diff Prisma vacío. Desde cero y desde F4.2 extraída de HEAD y poblada con 18 pruebas. En la segunda solo se aplicó 20261218120000_shopping. Se conservaron conteos y SHA-256 de filas completas ordenadas de las quince tablas, 94 recetas, 3 planes, 84 entradas, 24 snapshots, 148 eventos, 181 recibos y 8 workspaces con cursores. Se compararon también índices, restricciones y trigger personal. El SQL añade shopping_items y su índice, con clave primaria compuesta, FK al plan y versión positiva.

## Respaldo, ensayo y migración de desarrollo

Las conexiones directa y agrupada coincidieron con proyecto, rama, base y rol autorizados en PostgreSQL 17.12, con TLS 1.3 y certificado verificado. Antes de migrar se compararon los cinco checksums, el esquema de F4.2 y la única migración pendiente. Se generó un respaldo privado en formato personalizado con pg_dump 17 por conexión directa, verify-full y channel binding obligatorio. Permisos 0700 y 0600, SHA-256 comprobado. Conservar fuera de Git hasta la aceptación.

Se restauró con pg_restore en PostgreSQL 17 aislado. La primera comparación detectó paréntesis adicionales en valid_plan. La expresión original BETWEEN 1 AND 52 se presentó con las dos desigualdades agrupadas o encadenadas con los demás AND. Se comprobaron expresamente ambas formas equivalentes sin alterar el SQL ni las restricciones. Con el mismo respaldo coincidieron las quince tablas, las restricciones, los índices y la función y trigger user_workspace. El ensayo aplicó solo la sexta migración y pasó sin drift antes y después.

Tras cotejar de nuevo las huellas y comprobar la actividad de clientes, Prisma migrate deploy por DIRECT_URL aplicó únicamente 20261218120000_shopping. Seis checksums válidos, cero pendientes, diff vacío. shopping_items vacía, versión positiva, PK por espacio e id, FK compuesta al plan y dos índices válidos. En ambas conexiones se conservaron las huellas de las quince tablas, incluidos usuarios, espacios, recetas completas e incompletas, ingredientes, planes, entradas, snapshots, eventos, recibos y cursores. No se observaron escrituras concurrentes. Ninguna prueba ni importación en Neon.

## Cierre técnico

F5 cerrada técnicamente. F5.1 y F5.2 completadas y verificadas. Los cambios productivos se publicaron juntos en 4c6a249 porque las estabilizaciones ya estaban integradas en el árbol local. Las regresiones se agruparon en 9b00a81, la evidencia en 951a3bd y el cambio de CI en deacf41.

[GitHub Actions sobre deacf41](https://github.com/Zeroealca/Mise/actions/runs/50537449441) completó todos los pasos. El workflow usa [pnpm/action-setup v6.1.1](https://github.com/pnpm/action-setup/releases/tag/v6.1.1) con Node 24, caché del store y comprobación explícita de pnpm 11.21.0. Se mantuvieron instalación congelada, formato, lint, tipos, PostgreSQL aislado, Chrome y pruebas offline. Build y auditoría tienen pasos propios.

Siguen pendientes la [aceptación del propietario](VERIFY-F5.1.md#decisión-y-aceptación-pendiente) y las comprobaciones físicas. Antes de crear eventos shopping, actualizar todas las pestañas y dispositivos. La importación de prueba debe realizarse en un espacio desechable. F6 requiere autorización.
