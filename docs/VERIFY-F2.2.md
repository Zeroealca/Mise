# Verificación focalizada de F2.2 · 16 de diciembre de 2026

**APROBADO CON OBSERVACIONES NO BLOQUEANTES.** Recomiendo aceptar F2 para el MVP y autorizar F3 por separado. No encontré una exposición reproducible de A durante B, pérdida de pendientes, sobrescritura silenciosa ni envío con identidad incorrecta en los casos verificados. Este dictamen técnico no autoriza publicación ni cambios remotos.

## Alcance y trazabilidad

Se verificó el árbol de trabajo, incluidos los archivos nuevos sin seguimiento, sobre main en 42ea0a3. Ese SHA solo identifica la base. No identifica la entrega completa. Se usó una copia sin .env, Node 24.14.0, pnpm 11.21.0, PostgreSQL 17 en loopback y Chrome 159.0.8154.59. Se revisaron los requisitos, instrucciones, [auditoría](AUDIT-F2.md), [reauditoría](REAUDIT-F2.md), sus reproducciones y las [decisiones de F2.2](ARCHITECTURE.md#estabilización-f22).

La verificación fue independiente de las aserciones oficiales mediante variaciones y sondas adicionales. La realizó el mismo asistente que intervino en F2.2. No hubo un segundo revisor humano. El anexo Mise-F2.2-diagnosticos.zip contiene las sondas y los registros de las suites oficiales. No se modificó el producto.

## Resultado por bloqueante

| Caso | Dictamen | Evidencia |
| --- | --- | --- |
| R1 · Privacidad | Superado en el modelo de perfil confiable | Chrome, Better Auth y PostgreSQL reales. Con respuesta de Ana retenida, ingreso directo de Luis, liberación de Ana y segunda respuesta retenida o fallida, no reapareció el borrador ni hubo pushes. Otra prueba retuvo la salida de Ana durante el ingreso de Carla y conservó la sesión de Carla. |
| R2 · Revocación | Superado | La suite bloqueó tras 401 y recarga offline con fallos de lectura o escritura local, borrado en IndexedDB y combinación de fallos. Al revocar una sesión sintética en PostgreSQL con escritura de localStorage fallida, ambas pestañas ocultaron la cuenta y siguieron bloqueadas al recargar sin acceso a la API. Permaneció exactamente una operación con el UUID original. |
| R3 · Edición | Superado | Una edición abierta sobre el borrador v2 se guardó tras aceptar otra v2. PostgreSQL mantuvo la elegida, con dos ingredientes y los tres pasos originales. La edición con cuatro porciones quedó en recovery. Después de reabrir y repetir tres conflictos quedaron cuatro copias, cinco eventos canónicos y cero operaciones pendientes. |
| R4 · Offline-first | Superado | Arranque con perfil reiniciado sin red, recargas con red activa y 502/503/504, solicitud detenida hasta el timeout, recuperación y actualización de la PWA. La vista local abrió antes del timeout sin PIN. En Chrome se escribió mientras access estaba retenido, se recargó y se comprobó el mismo UUID. Con B y con otra sesión de A se rechazó el contexto anterior antes del push. Tras perder el acuse, dos envíos con el mismo UUID produjeron un evento y un recibo. |
| R5 · Legado | Superado para el MVP | Además de los put antiguos de la suite, se migraron tres cadenas v3 de formato 1 sin draftId, con cabeza pendiente, en conflicto o rechazada y un seguidor. Cero operaciones elegibles. Se rechazó la resolución normal y se revirtió una reconstrucción inválida. Con adaptador explícito se creó otro UUID y se conservó la cadena completa en recovery. |

### Qué se midió y qué queda fuera

- **R1.** En [identity.test.mjs](../apps/web/test/identity.test.mjs) el observador del recorrido con concesión vigente se arma después de ocultar A. En la sonda adicional se instaló antes del cambio y se comprobó la cookie pública durante las mutaciones. Cero observaciones de datos de Ana con el marcador cambiado antes del siguiente ingreso legítimo. Al confirmar B tampoco había datos de A en pantalla. Es correcto ver A antes del cambio mientras A esté autorizada. No se acredita un cambio de píxeles instantáneo entre procesos del navegador.
- **Marcador.** La cookie pública por sí sola recibió 401 tanto en access como en bootstrap, incluso con cabeceras de contexto. Ausente o incoherente y con API en 503, la vista se mantuvo neutra. En el [plugin](../apps/api/src/auth/auth.module.ts) la correspondencia es operacional. La emisión de la sesión produce otro UUID aleatorio y la concesión conserva el valor observado. No hay vínculo criptográfico con el token. El [cliente](../apps/web/src/access.ts) comprueba además vigencia, generación y contexto. El [servidor](../apps/api/src/sync/sync.module.ts) exige autenticación, contexto y permisos independientemente.
- **Cookies.** Con origen HTTPS configurado y transporte de laboratorio HTTP se verificaron __Host-mise-continuity, __Secure-better-auth.session_token, Secure, SameSite=Lax, Path=/, ausencia de Domain y coincidencia de Max-Age. Solo la sesión era HttpOnly. El registro rotó el marcador y la salida normal dejó access en 401. El inicio de OAuth sintético pasó. En Better Auth 1.7.30 se revisó que el callback exitoso establece la sesión antes de redirigir y que el router procesa onResponse. No se hizo una autorización real de Google.
- **R2.** Se distinguió una expiración real provocada en PostgreSQL de la caducidad local simulada en la PWA. Las pruebas de almacenamiento inyectan fallos, no llenan un disco. Si fallan todas las vías persistentes, no se garantiza el veto tras reiniciar. Una revocación desconocida sin red solo se detecta al reconectar o al vencer la concesión local.
- **R3 y R4.** El agregado compuesto de [f2-audit.mjs](../apps/api/test/f2-audit.mjs) usa PostgreSQL y Dexie simulado. La prueba adicional de persistencia y reintento usó IndexedDB real en Chrome, LocalStore, Engine, el transporte de la SPA, Better Auth y PostgreSQL con adaptador de nota solo para la prueba. Se renovó expresamente el contexto del cliente instrumental antes de reintentar con la identidad válida. Es evidencia de infraestructura. No existen aún formularios de recetas en producción.
- **R5.** El [almacén](../packages/sync/src/store.ts) exige un adaptador para reconstruir. Sin él, se conserva la operación incompatible. No se promete recuperación automática de formatos desconocidos. El ensayo v3 usó fake-indexeddb.

## Diez hallazgos originales

| Hallazgo | Estado independiente | Fundamento |
| --- | --- | --- |
| F2-01 | Resuelto para el MVP | R1 y R4, marcador, DOM y validación demorada. |
| F2-02 | Resuelto | R3, restauración explícita, linaje y conflictos sucesivos. |
| F2-03 | Resuelto | Cancelación en esperas y transporte, cero envíos después de detener bootstrap. Un commit previo se reconcilia por UUID. |
| F2-04 | Resuelto | Datos no persistibles rechazados, avance de operaciones sanas y corrección con UUID nuevo. |
| F2-05 | Resuelto | Un 403 no produjo un ciclo al recargar. 401, 404, 426 y temporales diferenciados. |
| F2-06 | Resuelto en infraestructura | Registro productivo vacío y adaptadores experimentales de prueba. |
| F2-07 | Parcial, no bloqueante | Selección indexada en lotes y turnos acotados. La migración recorre la cola. Faltan medidas en móviles y compactación. |
| F2-08 | Resuelto en el alcance probado | R5, rechazo del cliente antiguo y actualización del worker con pendientes. No se ensayaron todas las combinaciones desplegadas. |
| F2-09 | Resuelto para el modelo definido | R2 y salida entre pestañas con fallos separados de persistencia. |
| F2-10 | Resuelto con observación | Los dos comandos oficiales cubren R1–R5. Conviene incorporar el observador temprano de R1 y el reintento integrado de R4. La ejecución remota sigue pendiente. |

## Calidad y migraciones

| Comprobación | Resultado |
| --- | --- |
| pnpm install --frozen-lockfile | Pasó en copia limpia. |
| pnpm format:check, pnpm lint, pnpm typecheck, pnpm build | Pasaron. |
| pnpm test | 40/40 desde cero y 40/40 sobre F1 actualizada, sin omisiones. Es la misma suite repetida. |
| pnpm test:offline | 2/2 en Chrome. Incluye actualización de la PWA y reinicio del perfil. |
| pnpm audit | Sin vulnerabilidades conocidas reportadas. |
| git diff --check | Pasó en el repositorio original. No inspecciona archivos sin seguimiento. |
| Prisma migrate diff | Sin diferencias en ambas bases. |

Se conservaron los controles de TEST_DATABASE_URL. Se usaron dos proyectos Compose distintos con mise_test en 127.0.0.1. En el primero se aplicaron ambas migraciones desde cero. En el segundo se aplicó el SQL de identidad, se registró con migrate resolve y se insertaron seis usuarios, cuentas y sesiones con sus espacios y membresías. Tras migrate deploy la huella ordenada de las filas anteriores coincidió y los seis cursores quedaron en cero. Las primeras ejecuciones de una sonda adicional tuvieron un error de alcance de variable en la propia prueba. Se corrigió solo en la copia y se repitió el escenario completo con éxito.

## Decisión de avance

**Neon.** La migración es candidata para un ensayo autorizado. No se verificó la base remota actual. Antes de aplicar, comprobar rama, respaldo restaurable, historial y drift de F1, probar sobre una rama aislada y validar datos, cursores y esquema después. Mantener la conexión directa para migraciones. No hubo acceso a Neon.

**Despliegue.** Verificar en Vercel y Render el origen público, reenvío separado de los dos Set-Cookie, HTTPS, retorno real de Google, cierre, cookies tras redirecciones y arranque en frío. Una versión sin marcador necesita autenticarse de nuevo para tener continuidad offline. El navegador no expone la cookie HttpOnly. La manipulación privilegiada del perfil o la alteración aislada de cookies quedan fuera del modelo. En navegadores sin eventos de cookies una vista ya abierta depende de las comprobaciones al retomar o sincronizar. Repetir en móviles reales. Esta ronda solo certifica los escenarios locales de Chrome indicados.

**F3.** La infraestructura admite avanzar tras autorización. El siguiente módulo debe conservar el contexto original de edición, validar referencias de ingredientes dentro del espacio y confirmar receta, hijos, evento y recibo en una misma transacción. El ejercicio de documento compuesto no certifica esas relaciones.
