# Plan de ejecución
Cada fase requiere revisión antes de iniciar la siguiente. F0 aprobada por el usuario tras validación local y en GitHub Actions. F1 aprobada funcionalmente por el propietario.
- [x] F0: scaffold pnpm, apps y packages, TS estricto, lint, format, CI, Docker Compose, .env.example, scripts y README ejecutable. Verificar builds y tests básicos.
- [x] F1: esquema Prisma, migraciones, Better Auth, Google opcional por env, workspace personal, guards, Swagger. Tests de aislamiento, sesión y registro. Sin credenciales reales.
- [x] F2: [cierre técnico](#cierre-definitivo-de-f2) con aceptación manual diferida a F4. Dexie, app shell PWA, outbox, bootstrap/push/pull, conflictos, estados de sync y separación por cuenta. Probar dos clientes, pérdida de respuesta, duplicados, concurrencia, borrado, cursor expirado, backend caído, recarga offline. No avanzar si hay pérdida de datos.
- [x] F3: [cerrada técnicamente](#cierre-técnico-de-f3). F3.1 completada. Los [diez criterios de aceptación manual](#criterios-de-aceptación-manual-de-f3) y los recorridos adicionales se difieren a F4.
- [x] F4: [cierre técnico](#cierre-técnico-de-f4) con aceptación manual pendiente. Generador con semilla opcional para pruebas, restricciones, detección de inviabilidad, snapshots, calendario, edición y regeneración atómica. Probar bloqueos, reglas globales y fechas locales sin desfases UTC.
- [ ] F5: compras derivadas, checks, manuales, PDF local y respaldo JSON. Probar cambios de cantidades, unidades incompatibles, kcal desconocidas, PDF offline y restauración validada.
- [ ] F6: UX responsive, accesibilidad, tema, instalación y actualizaciones PWA, E2E con red interrumpida, seguridad, documentación de deploy. Verificar Vercel/Render/Neon y OAuth con credenciales aportadas por usuario; no desplegar sin autorización.
- [ ] V2 restante fuera de alcance. Las invitaciones y cocinas compartidas pasan al diseño de F8.

## Criterios de aceptación manual de F3

El propietario difiere a F4 la aceptación funcional de F2 y F3 para probar el recetario junto al planificador. Ningún criterio se ha ejecutado ni aprobado en este cierre. La [guía manual](../README.md#aceptación-manual-de-f2) queda como referencia.

- [ ] Autenticarse con correo y contraseña y con Google mediante flujos reales.
- [ ] Alternar entre dos cuentas y comprobar que los datos y pendientes de cada una permanecen aislados.
- [ ] Instalar la PWA y abrirla desde el dispositivo.
- [ ] Crear, editar y eliminar recetas sin conexión.
- [ ] Cerrar y reabrir la aplicación sin red y verificar que persisten los cambios y las bajas.
- [ ] Con Internet disponible y el backend detenido, abrir la aplicación con acceso local vigente y editar recetas.
- [ ] Restablecer el servicio o la conexión y comprobar la recuperación y sincronización automáticas sin intervención.
- [ ] Verificar que las operaciones pendientes sobreviven a reinicios y cambios de cuenta y se aplican una sola vez.
- [ ] Editar una misma receta en dos dispositivos, revisar ambas versiones y resolver el conflicto explícitamente. Verificar el resultado en ambos.
- [ ] Cerrar sesión con y sin conexión, comprobar el bloqueo local y la conservación de pendientes y verificar el cierre remoto al recuperar la red.

### Recorridos adicionales del recetario para F4

- [ ] Buscar por nombre e ingrediente, combinar categorías, crear una receta offline con fracciones, decimales, notas y líneas al gusto, reordenar y revisar tras recargar.
- [ ] Planificarla para distintos números de personas, contrastar el escalado exacto, las unidades y las kcal opcionales sin cambiar la receta base.
- [ ] Editar o eliminar la receta de origen y comprobar que el plan anterior conserva su contenido y orden hasta solicitar su actualización.
- [ ] Resolver bajas y duplicados entre dispositivos antes de planificar, contrastar cantidades y pasos y reconstruir una copia de una página posterior sin duplicar el alta.
- [ ] Cancelar y confirmar la salida con cambios sin guardar y operaciones pendientes. Volver a la cuenta y verificar el aislamiento del archivo y del plan.

## Evidencia F0 · 2026-12-15

- Copia limpia con Node 24.14.0 y pnpm 11.21.0. Pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm test` con build incluido. Tres pruebas aprobadas de HTTP, contrato Zod y recursos compilados de la SPA.
- Node 26.5.0. Pasaron `pnpm build` y `pnpm dev`. Se comprobó la pantalla en el navegador y la respuesta de `GET /health`. `pnpm audit --audit-level=high` no reportó vulnerabilidades.
- Compose validado con `docker compose config --quiet`. PostgreSQL 17 alcanzó estado saludable con `pnpm db:up` y devolvió 1 para `SELECT 1` en un proyecto temporal ya retirado.
- Workflow configurado en `.github/workflows/ci.yml`. Pendiente la ejecución remota en GitHub Actions. No se inició F1.

## Auditoría final F0 · 2026-12-15

- La [ejecución remota de CI](https://github.com/Zeroealca/Mise/actions/runs/49668250458) del commit `94652ea` falló en `setup-node` al buscar pnpm antes de instalarlo. Se desactivó la caché automática en ese paso. El workflow corregido queda pendiente de ejecución remota.
- En macOS, copia limpia con Node 24.14.0 y pnpm 11.21.0. Pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build` y `pnpm test` (4/4, incluidos CORS y puertos inválidos). Pasaron los seis builds por filtro, con limpieza de artefactos de TypeScript entre proyectos. Se verificaron enlaces internos, ausencia de ciclos y entradas ESM.
- `pnpm audit` sin avisos conocidos y `pnpm dedupe --check` sin cambios propuestos. Las cuatro excepciones de antigüedad de pnpm están limitadas a Nest 12.7.0 y Vite 8.4.4. La instalación experimental sin ellas falló por antigüedad. Revisarlas después de la ventana de 24 horas.
- Otra instancia de Vite impidió iniciar la web en el directorio original. En una copia aislada, `WEB_PORT=15173 PORT=13000 pnpm dev` inició ambas aplicaciones. Navegador verificado, salud HTTP 200, acceso al archivo privado de prueba bloqueado con 403 y marcador privado ausente del build.
- Compose y consulta SQL comprobados con PostgreSQL 17.12 en un proyecto temporal retirado. F0 pendiente de aprobación. F1 sin iniciar.

## Evidencia inicial F1 · 2026-12-15

- Copia limpia, Node 24.14.0, pnpm 11.21.0 y PostgreSQL 17 local aislado con Docker Compose. Pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test` (13/13, sin omisiones, incluidas las cuatro de F0), `pnpm build` y `pnpm audit`. Se corrigió la generación de UUID de Better Auth y se fijó la dependencia indirecta effect tras la primera auditoría.
- `pnpm db:migrate` aplicó 20261215000000_identity sobre base vacía. Prisma migrate diff sin diferencias. Se comprobaron dos cuentas, 404 en ambos sentidos, unicidad concurrente, sesión persistida y revocada, credenciales inválidas, Origin, cookies, límites, Swagger y salud con PostgreSQL inaccesible.
- `pnpm dev` en copia independiente por bloqueo de Vite preexistente. Chrome a 375 × 780 mediante Playwright temporal, puertos 15179 y 13019. Validación de campos, registro, recarga, salida, ingreso, interrupción de /api/me, reintento y salida correctos. Los servidores se detuvieron al finalizar. No se detectaron las credenciales temporales en archivos versionables ni en los recursos compilados.
- Se verificó el inicio OAuth sin salir a Google con credenciales ficticias y callback HTTPS. Pendientes el flujo real con Google y la ejecución remota de CI de F1. Sin despliegue, commit, push ni inicio de F2.

### Diagnóstico local de acceso

- Se corrigió la URL de conexión local y se inicializó PostgreSQL de desarrollo con la migración de F1. A través de Vite, el inicio de Google devolvió HTTP 200 y el callback esperado, y el ingreso con credenciales ficticias recibió 401. Pendiente completar el consentimiento real.
- La interfaz distingue errores HTTP 5xx de fallos de conexión. Pasaron lint, typecheck y las cuatro pruebas web, incluida la nueva regresión de mensajes.

### F1 · Neon como base habitual de desarrollo

- Ambas conexiones de Neon apuntaron a la misma base PostgreSQL 17 con TLS verificado por el cliente. Se confirmó que estaba vacía antes de aplicar 20261215000000_identity mediante prisma migrate deploy por DIRECT_URL. Migrate status al día y diff sin diferencias. Se verificaron checksum, seis tablas de aplicación, 14 índices válidos (incluidas seis PK y cuatro índices únicos adicionales), cinco FK y el trigger activo con su función.
- NestJS consultó las seis tablas con DATABASE_URL agrupada incluso sin una conexión directa utilizable. Health y consulta de sesión respondieron 200. Usuario privado sin sesión y acceso con credenciales ficticias respondieron 401. Las seis tablas permanecieron vacías. Registro y acceso exitoso se probaron en PostgreSQL aislado.
- Pasaron formato, lint, typecheck y build. Sin URL de prueba pasaron nueve pruebas y se omitieron dos grupos de integración. Con Compose aislado pasaron 15/15. Prisma CLI en modo test rechazó destinos remotos, inválidos y ausentes. Workflow actualizado, pendiente de ejecución remota. F1 sigue en revisión.

### Cierre funcional de F1

- El propietario confirmó el registro con correo y contraseña, el flujo completo de Google OAuth, la persistencia de sesiones, la creación de workspaces y la persistencia en Neon. Neon sigue siendo la base principal de desarrollo. Docker queda para pruebas aisladas y desarrollo local alternativo.
- [GitHub Actions](https://github.com/Zeroealca/Mise/actions/runs/49676857388) completó correctamente el workflow CI de `main` en `d45d4f3`, incluida la integración con PostgreSQL.
- En una copia limpia de ese commit con Node 26.5.0 y pnpm 11.21.0 pasaron `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` y `pnpm build`. `pnpm audit` no detectó vulnerabilidades conocidas.
- La revisión de archivos versionados e historial local no detectó credenciales reales ni coincidencias con los secretos locales. Git ignora `.env` y solo versiona `.env.example`.
- Se aplicó la migración de F1 en PostgreSQL 17 temporal (mise_test). Pasaron las 15 pruebas de `pnpm test` sin omisiones y `git diff --check`. Se retiraron el contenedor, la red y el volumen de prueba.

- El [CI del cierre documental](https://github.com/Zeroealca/Mise/actions/runs/49697255982) de `42ea0a3` pasó en main antes de iniciar F2.

## Evidencia F2 · implementación local en revisión

Las entradas de F2 se conservan en orden cronológico. Los pendientes reflejan cada corte. Consulta el [estado final](#cierre-definitivo-de-f2) para las decisiones vigentes.

- Copia limpia, Node 24.14.0 y pnpm 11.21.0. Pasaron instalación congelada, formato, lint, typecheck, build y auditoría sin vulnerabilidades conocidas. `git diff --check` correcto. Se fijó glob 14.0.6 solo para workbox-build tras cuatro avisos moderados de glob y minimatch. Reevaluar la excepción cuando Workbox actualice su dependencia.
- PostgreSQL 17 temporal en mise_test. Migraciones de identidad y sincronización aplicadas desde cero, Prisma diff sin diferencias. `pnpm test` pasó 22/22 sin omisiones. Incluye las regresiones F0 y F1, snapshot concurrente, paginación, eventos y recibos, autorización, idempotencia tras perder la respuesta, bajas, conflictos, rollback por cuota, migración Dexie, coordinación y recuperación del cursor. Sin cambios en Neon.
- Chrome con perfil temporal a 375 × 780, build PWA y API simulada. `node --test apps/web/test/offline.mjs` pasó 1/1. Recarga de ruta sin red, exclusión de API de caché, reconexión, 503, actualización de service worker con pendientes, salida offline entre pestañas, cambio de cuenta, expiración y revocación. Se incorporó el paso al workflow, aún sin ejecución remota de F2.
- Acceso aprobado hasta el vencimiento conocido de la sesión. Se conservan datos y operaciones por cuenta. Pendientes la aceptación funcional, la instalación manual en dispositivos físicos, la autorización de migración en Neon y la publicación de F2. F3 sin iniciar.

## Estabilización F2.1 · 2026-12-16 · pendiente de auditoría

F2 continúa abierta. Esta etapa atiende los diez hallazgos del [informe original y su matriz de remediación](AUDIT-F2.md#matriz-de-remediación). La política aprobada mantiene una pantalla neutra ante identidad online desconocida, con reintento. Reabrir sin red exige concesión compatible, vigente y sin bloqueo.

- Identidad y cancelación. Comprobación de identidad antes de la vista online, cierre entre pestañas independiente de la escritura en IndexedDB, contexto por sesión, cancelación en esperas y solicitudes, denegaciones terminales y recuperación manual.
- Integridad. Contextos de edición, restauración explícita, conservación de conflictos y rechazos, validación de Unicode, adaptadores de prueba separados de producción, cabezas indexadas y actualización de esquema Dexie sin eliminación de pendientes.
- Copia aislada sin .env con Node 24.14.0 y pnpm 11.21.0. Pasaron instalación congelada, formato, lint, typecheck, build, auditoría de dependencias, git diff --check y pnpm test (35 de 35). pnpm test:offline pasó 2 de 2 en Chrome 159. La suite de Node incluye diagnósticos L y P. La suite de navegador incluye C y el ciclo de la PWA.
- PostgreSQL 17 en mise_test temporal. Se migró desde cero y desde F1 con tres conjuntos sintéticos de usuarios, cuentas, sesiones, membresías y espacios. Huella de los datos preservada y tres cursores en cero. Prisma migrate diff sin diferencias en ambos recorridos. La suite sobre F1 actualizada también pasó 35 de 35. Sin cambios en las migraciones de F1 o F2.
- GitHub Actions actualizado, pendiente de ejecución remota. No se modificó Neon. F3 sin iniciar. Pendientes la revisión independiente, dispositivos físicos y la autorización de publicación y migración.
- Compatibilidad local. El recorrido PWA adicional pasó en WebKit 27.2 y Firefox 162 de Playwright. Firefox necesitó perfil temporal específico y reintento manual de conectividad. Tras observar fallos intermitentes de recarga se añadió detección nativa de activación del worker y se repitió la prueba secuencialmente con éxito en los tres motores. No se verificaron Safari, Android ni iOS reales. Se cuentan 37 pruebas oficiales y dos ejecuciones adicionales del recorrido PWA.

## Estabilización F2.2 · 2026-12-16 · pendiente de verificación independiente

F2 sigue abierta. La [reauditoría de F2.1 y matriz de correcciones](REAUDIT-F2.md#regresiones-incorporadas) complementa la [auditoría original](AUDIT-F2.md). La [decisión de acceso local](ARCHITECTURE.md#estabilización-f22) reemplaza la barrera online de F2.1. Sin PIN. El servidor rota una señal pública al cambiar la cookie de sesión. La concesión vigente y coincidente abre IndexedDB sin esperar al backend. Una identidad dudosa requiere confirmación remota. El motor revalida antes de sincronizar.

- Node 26.5.0 y pnpm 11.21.0. Pasaron pnpm format:check, pnpm lint, pnpm typecheck, pnpm build, git diff --check y pnpm audit --audit-level=high. El registro de paquetes requirió acceso de red. Sin dependencias nuevas para F2.2.
- PostgreSQL 17 local en dos proyectos Compose aislados con mise_test. Desde cero se aplicaron ambas migraciones. En el segundo se aplicó el SQL de F1 y se registró con migrate resolve antes de poblar cinco usuarios, sesiones, cuentas, espacios y membresías. Tras pnpm db:migrate la huella ordenada de las filas se mantuvo y los cinco syncCursor eran cero. Prisma migrate diff sin diferencias en ambos recorridos. No se editaron las migraciones.
- pnpm test pasó 40 de 40 sin omisiones sobre cada base. Incluye F0 y F1, el cambio de sesión con Chrome 159 y Better Auth reales, la respuesta antigua retenida, la segunda retenida o fallida, ingreso entre pestañas, conflicto del agregado compuesto, copias divergentes, escritura durante validación detenida y migración de operaciones incompatibles. Las escrituras de dominio se probaron con adaptadores experimentales.
- pnpm test:offline pasó 2 de 2 en Chrome 159 con API controlada, perfil persistente y fallos inyectados. Una ejecución previa expuso una carrera en el ensayo de denegación. Se espera a que la segunda pestaña termine su turno antes de inyectar el error. La suite final y la repetición de node --test apps/web/test/f2-browser.mjs pasaron. El recorrido de apps/web/test/offline.mjs pasó también en WebKit 27.2 y Firefox 162 de Playwright. Firefox requirió un perfil temporal aislado y el ensayo admite reconexión manual.
- Pendientes la revisión independiente, CI remoto, equipos móviles y Safari reales, Google OAuth y el proxy HTTPS con el nuevo marcador. No se probaron caídas reales de proveedores. No se modificó Neon, no se publicó ni se inició F3.

## Verificación focalizada de F2.2 · 2026-12-16

Dictamen técnico [APROBADO CON OBSERVACIONES NO BLOQUEANTES](VERIFY-F2.2.md). Aceptación del propietario y autorización de F3 pendientes. Se verificó el árbol local sobre 42ea0a3, sin cambiar el producto. Node 24.14.0 y pnpm 11.21.0. Pasaron instalación congelada, formato, lint, typecheck, build, audit y git diff --check. PostgreSQL 17 local en dos bases aisladas. pnpm test pasó 40/40 en cada recorrido y pnpm test:offline pasó 2/2 en Chrome 159. Sin diferencias de esquema. Se conservaron seis grupos de datos F1 y sus cursores iniciales quedaron en cero.

Las sondas adicionales comprobaron observación temprana del DOM, cierre concurrente, marcador sin privilegios, revocación entre pestañas, cuatro resoluciones de un agregado compuesto, reintento tras perder el acuse en Chrome y tres cadenas Dexie v3 incompletas. Pendientes CI remoto, dispositivos físicos y validación de proxy y OAuth desplegados. Sin acceso a Neon, publicación ni inicio de F3.

## Cierre técnico de F2

El 16 de diciembre de 2026 el propietario aprobó F2 para el MVP con las observaciones de [VERIFY-F2.2](VERIFY-F2.2.md). F2.1 corrigió los hallazgos iniciales y la reauditoría motivó F2.2. La verificación focalizada superó R1–R5 dentro del modelo documentado. Se aceptan los límites de continuidad y almacenamiento local. F2-07 queda para medición y evaluación de compactación en F6 junto con dispositivos físicos, actualización PWA, proxy HTTPS, cookies, OAuth y arranque en frío. F2-10 incorpora las regresiones de DOM temprano y recuperación integrada en pnpm test y en el paso de integración de CI.

- Node 26.5.0, pnpm 11.21.0 y Chrome 159. PostgreSQL 17 temporal en mise_test, ambas migraciones desde cero y Prisma diff sin diferencias. Pasaron pnpm test (41/41 sin omisiones) y pnpm test:offline (2/2). Se retiraron contenedor, red y volumen y se detuvo Docker Desktop. Sin pruebas automatizadas en Neon.
- Pasaron pnpm install --frozen-lockfile, pnpm format:check, pnpm lint, pnpm typecheck, pnpm build y git diff --check. pnpm audit sin vulnerabilidades conocidas al reintentar con acceso al registro tras un fallo DNS. Sin coincidencias con los secretos locales en archivos candidatos a Git. Se revisaron también los archivos nuevos. pnpm dev arrancó con configuración temporal de loopback sin Docker ni Neon. La raíz web, /health y /api/providers vía proxy respondieron 200. Esta comprobación no cubre autenticación ni conectividad de base de datos.
- Neon en pausa antes de escribir. Las URL coinciden en destino y rol. Prisma informó solo 20261216000000_sync pendiente. El checksum aplicado de identidad coincide con Git. El SQL de sincronización coincide con la copia auditada y solo añade estructuras. Una consulta adicional de metadatos del trigger devolvió P2010. Faltan confirmar destino y recuperación, completar comprobaciones previas, migrar y verificar datos, esquema y conexión agrupada.
- Siguen pendientes la [aceptación funcional](../README.md#aceptación-manual-de-f2) y CI remoto. F2 permanece abierta. Sin publicación, despliegues ni inicio de F3.

## Migración F2 en Neon de desarrollo · 2026-12-16

- Destino confirmado por el propietario. PostgreSQL 17.12. En una transacción de solo lectura se aisló P2010 en pg_trigger.tgenabled. El adaptador de Prisma indicó UnsupportedNativeDataType para el tipo interno "char". La consulta con tgenabled::text devolvió O. Se verificaron en los catálogos la tabla User, AFTER INSERT por fila, la función pública y su cuerpo de F1. El trigger user_workspace quedó intacto.
- Sin confirmación de la ventana de recuperación de Neon. Respaldo lógico directo con pg_dump 17.12 en formato personalizado fuera del repositorio, directorio 0700 y archivo 0600. pg_restore verificó el listado y restauró sin propietarios ni permisos en PostgreSQL 17 local aislado sin red. Se verificaron las huellas, el SQL de sync y el rollback de escrituras sintéticas en esa copia. Se corrigió la omisión de payload en la sonda local.
- Prisma sin diferencias frente a F1, solo sync pendiente, sin otras consultas activas ni bloqueos observados sobre workspaces. Una ejecución de prisma migrate deploy por DIRECT_URL aplicó exclusivamente 20261216000000_sync en 4,7 s de CLI. Migrate status al día y migrate diff sin diferencias frente a F2. Ambas migraciones finalizadas con sus checksums esperados.
- Lecturas directa y agrupada confirmaron conteos y huellas SHA-256 preservados de las seis tablas de F1, propietarios y membresías, trigger y función sin cambios, 17 índices válidos y siete FK validadas, incluidos los 14 índices y cinco FK originales. Todos los syncCursor en cero y ambas tablas nuevas vacías. Sin pruebas automatizadas en Neon. Pendientes [aceptación manual](../README.md#aceptación-manual-de-f2) y CI remoto. F3 sin iniciar.

## Cierre definitivo de F2

El 17 de diciembre de 2026 se cerró técnicamente F2 en main con autorización del propietario y las observaciones no bloqueantes de [F2.2](VERIFY-F2.2.md). Se conservan la [auditoría inicial](AUDIT-F2.md), la [reauditoría](REAUDIT-F2.md) y los pendientes de F6. La migración de Neon quedó verificada el día anterior. El respaldo privado permanece fuera del repositorio.

- El [CI inicial](https://github.com/Zeroealca/Mise/actions/runs/50062108408) de `3b60562` falló al solicitar un Web Lock inmediatamente después de cerrar la pestaña que lo retenía. En `9abb5fa` la prueba espera hasta cinco segundos a observar su liberación y comprueba que puede adquirirlo. Se mantienen todos los controles.
- [CI de la corrección](https://github.com/Zeroealca/Mise/actions/runs/50068767173) en main. Pasaron instalación congelada, formato, lint, tipos, compilación, 41/41 pruebas con PostgreSQL aislado y 2/2 offline en Chrome, sin omisiones. GitHub avisó de la transición de Node 20 a 24 en `pnpm/action-setup@v4`.
- En local pasaron formato, lint, tipos, compilación, `git diff --check` y `pnpm audit` sin vulnerabilidades conocidas. Con acceso a loopback, 27 pruebas pasaron y cinco grupos quedaron para CI por requerir base aislada. Chrome 159 pasó 2/2. La revisión de los 47 archivos de F2 no detectó secretos locales, respaldos, temporales ni datos personales en su contenido.
- **Aceptación funcional manual diferida por decisión del propietario del proyecto.** Queda sin ejecutar y sin aprobar hasta F3. F3 sigue sin iniciar y requiere instrucciones específicas.

## F3 · Implementación local del 17 de diciembre de 2026

[Informe, evidencia y límites](F3.md). Recetas, catálogo, escalado exacto, edición offline, referencias por workspace y resolución explícita implementados sobre F2.2. Sin cambios de infraestructura, publicación ni migración de Neon.

- Node 26.5.0 y pnpm 11.21.0. Instalación congelada, formato, lint, tipos, build y git diff --check superados. Audit sin vulnerabilidades conocidas reportadas.
- PostgreSQL 17 aislado. Migración sobre F1 y F2 pobladas con huellas preservadas y desde cero. Diff de Prisma limpio en ambos casos. La misma suite de pnpm test pasó 45/45 en cada base, sin omisiones. Se probaron rollback, referencias cruzadas, duplicados, reintentos, dependencias, concurrencia, bajas y restauración.
- Chrome 159. pnpm test incluye un recorrido de recetas reales con IndexedDB, red bloqueada, API en 503, búsqueda, categoría, pasos, escalado, catálogo, recarga, reapertura, cambio de cuenta, dos editores y baja remota. Se corrigieron los selectores, la espera del recibo del segundo editor y la confirmación en la pestaña reabierta. pnpm test:offline pasó 2/2 con las regresiones previas.
- F3 queda pendiente de revisión, CI remoto y los diez criterios manuales del propietario. La ejecución automatizada no representa aprobación funcional.

## Revisión técnica de F3 · 17 de diciembre de 2026

[Auditoría de F3](AUDIT-F3.md) con veredicto **NO APROBADO**. Dos P1 pendientes de corrección y nueva prueba. Se pierde el vínculo entre nombre y cantidad en borradores con ingredientes dados de baja o duplicados, y aceptar una versión inexistente puede descartar la única receta. Node 24.14.0, 45/45 en ambas rutas de migración aisladas y 2/2 offline al repetir tras un timeout. Sin cambios productivos ni acceso a Neon. F3 y los diez criterios manuales siguen abiertos. F4 no iniciada.

## Estabilización F3.1 · 17 de diciembre de 2026

Correcciones locales de F3-01 a F3-04 listas para verificación. Se conserva el [dictamen original y la matriz de evidencia](AUDIT-F3.md). Referencias por línea en borradores, descarte explícito con archivo transaccional, aviso de cambios sin guardar y observación temprana del cambio de cuenta en Chrome.

- [Resultados y límites](F3.md#estabilización-f31). Node 24.14.0 y pnpm 11.21.0. Instalación congelada, formato, lint, tipos, build, audit y diff superados. 53/53 con PostgreSQL local y 2/2 offline. El timeout histórico no se reprodujo y su causa precisa sigue indeterminada.
- SQL de F1, F2 y F3 sin modificaciones. Neon sin cambios. F3 sigue abierta. Pendientes verificación final, CI remoto y los diez criterios manuales originales. F4 sin iniciar.

## Verificación final F3.1 · 17 de diciembre de 2026

[Informe de verificación](VERIFY-F3.1.md) con veredicto **NO APROBADO**. F3-01, F3-03 y F3-04 superaron los casos comprobados. F3-02 conserva 21 copias completas en IndexedDB y solo permite consultar las primeras 20. Pendiente habilitar y verificar el acceso a todas. Ambas rutas de migración local superadas, 53/53 en cada una y tres ejecuciones offline consecutivas de 2/2. Neon sin acceso. F3 abierta, diez criterios manuales pendientes y F4 sin iniciar.

## F3.1 · Seguimiento de F3-02 · 17 de diciembre de 2026

[Corrección y evidencia](F3.md#seguimiento-del-archivo-de-recuperación). Se reprodujo la inaccesibilidad de la copia 21 y se verificó la navegación de 41 copias mixtas sin conexión y tras cambiar de cuenta. Pasaron 54/54 pruebas con PostgreSQL aislado y 2/2 offline. El timeout histórico sigue sin causa confirmada. F3 abierta para nueva verificación, CI remoto y los diez criterios manuales pendientes. Sin cambios de esquema ni acceso a Neon.

## Migración de F3 · 17 de diciembre de 2026

[Verificación focalizada aprobada](VERIFY-F3.1.md#11-verificación-focalizada) y [migración de desarrollo verificada](F3.md#migración-verificada-en-neon). F3.1 completada. La aceptación funcional del propietario se difiere a F4 con los diez criterios originales y cinco recorridos adicionales pendientes.

## Cierre técnico de F3

17 de diciembre de 2026. **F3 cerrada técnicamente y F3.1 completada.** [GitHub Actions de main](https://github.com/Zeroealca/Mise/actions/runs/50155150840) aprobó ad02b7a con 54/54 pruebas y 2/2 offline, sin omisiones. Migración de recetas verificada en Neon y respaldo privado conservado. La aceptación funcional manual queda diferida a F4. Ningún recorrido del propietario figura como ejecutado o aprobado. F4 está preparada para iniciar y todavía sin implementar.

## F4 · Implementación local del 17 de diciembre de 2026

[Informe, límites y guía de aceptación](F4.md). F4 queda en revisión. Sin aceptación del propietario, CI remoto ni migración en Neon. Se mantienen los diez criterios y los cinco recorridos previos.

- Node 24.14.0 y pnpm 11.21.0. Instalación congelada y auditoría sin vulnerabilidades conocidas. PostgreSQL 17 aislado desde vacío y desde F3 poblada con huellas preservadas. Prisma sin diferencias en ambos destinos.
- pnpm test pasó 60/60 en cada base sin omisiones. pnpm test:offline pasó 2/2. Chrome 159 comprobó planes de 52 semanas offline, reapertura, 503, pérdida del acuse, reenvío idéntico de 81 991 bytes, aislamiento y conservación histórica. El benchmark aislado de 12 semanas registró una mediana de 3,29 ms.

### Recorridos manuales adicionales de F4

- [ ] Generar con recetas reales, comprobar los tres modos de repetición y la explicación de combinaciones imposibles.
- [ ] Sustituir, bloquear y regenerar por alcance. Contrastar cantidades, calendario, calorías y fichas históricas.
- [ ] Verificar historial y edición tras reabrir sin red y con backend inaccesible. Recuperar conectividad y comprobar la cola.
- [ ] Comparar ediciones concurrentes, eliminación remota y recuperación explícita en ambos perfiles.

## F4 · Auditoría técnica del 17 de diciembre de 2026

[Auditoría independiente de F4](AUDIT-F4.md). **NO APROBADO** por F4-01. El servidor aceptó cambios de receta y cantidad con el plato bloqueado. Pendientes corrección y nueva verificación. Coincidencia con el oráculo en 124 752 casos, migración local sin drift desde cero y desde F3 poblada, 60/60 pruebas y 2/2 offline. Sin acceso a Neon ni inicio de F5. Continúa pendiente toda la aceptación del propietario.

## Ensayo previo de importación

El primer importador procesaba únicamente recetas completas. La verificación local cubrió reejecución, concurrencia, aislamiento y lectura por bootstrap y pull. La [consolidación de F4.2](F4.2.md) incorpora borradores y reemplaza el ensayo privado por datos sintéticos en CI.

## F4.1 · Estabilización de bloqueos del 17 de diciembre de 2026

[F4-01 corregido y verificado localmente](AUDIT-F4.md#17-estabilización-f41). El servidor conserva íntegra la ficha al desbloquear y exige otra revisión para sustituir. Chrome verificó conflicto, rechazo, recuperación tras recarga y reenvío idempotente de la secuencia offline. PostgreSQL 17.12 sin drift, cuatro migraciones intactas. Pasaron 62/62 pruebas generales y 2/2 offline sin omisiones. Recomendación de aprobación técnica pendiente de revisión y CI remoto. Siguen pendientes los diez criterios de F2, los cinco recorridos de F3 y todos los de F4. Sin migración remota ni inicio de F5.

## Verificación final de F4.1

[Dictamen favorable con observaciones no bloqueantes](VERIFY-F4.1.md). Pasaron 62/62 pruebas y 2/2 offline, respaldo restaurado y migración exclusiva de planes verificada en Neon sin drift ni cambios en las doce tablas anteriores. Pendientes los diez criterios de F2, cinco recorridos de F3 y los de F4. F5 sin iniciar.

## Borradores de recetas · antecedentes de F4.2

La migración de borradores se ensayó en PostgreSQL temporal antes de aplicarla en desarrollo con respaldo y autorización. Chrome verificó creación offline, recarga, sincronización con otra sesión y elegibilidad al completar los datos. La importación incremental preservó las versiones previas. Los informes individuales permanecen fuera del repositorio.

## Cierre técnico de F4

**F4 cerrada técnicamente y F4.1 completada.** [CI de main](https://github.com/Zeroealca/Mise/actions/runs/50206756925) aprobó 4841324 con la implementación cb76a2d. Se mantienen abiertas todas las comprobaciones del propietario de F2, F3 y F4. Conservar el respaldo previo a F4 hasta la aceptación. Sin inicio de F5 ni despliegues.

## F4.2 · Consolidación de recetas incompletas e importación

[Informe y procedimiento](F4.2.md). Sobre el cierre f25d912, las 64 pruebas existentes y seis regresiones nuevas pasaron sin omisiones. Las dos pruebas offline también pasaron. Node 24.14.0 y pnpm 11.21.0. Instalación congelada, formato, lint, tipos, build, auditoría y revisión del diff superados. El ensayo desde F4 poblada conservó las quince tablas y el ensayo desde cero aplicó las cinco migraciones. El historial de desarrollo coincide con los cinco archivos SQL. La revisión de Neon fue de solo lectura, sin reimportación. La aceptación funcional del propietario sigue pendiente. F5 sin iniciar.

## F5 · Implementación local en revisión

[Informe, mediciones y guía de aceptación](F5.md). PostgreSQL 17 aislado desde cero y desde F4.2 poblada, sin drift y con huellas previas conservadas. Con Node 24.14.0 y pnpm 11.21.0 pasaron 75/75 pruebas generales y 2/2 offline sin omisiones. Chrome 159 generó PDF A4 de 1, 2 y 34 páginas sin conexión, recuperó compras tras recarga y comprobó el reintento tras perder el acuse. Se verificaron la copia JSON con vista previa, la reversión local y los conflictos por producto.

Se mantienen las aceptaciones manuales anteriores y la de F5 pendientes. Sin migración remota, CI remoto ni autorización de F6.

## F5 · Auditoría técnica independiente

[Auditoría y reproducciones](AUDIT-F5.md). **NO APROBADO** por persistencia del documento de impresión entre sesiones cuando no llega afterprint y sustitución de una compra desde un formulario obsoleto. Pasaron 75/75 pruebas generales y 2/2 offline. PostgreSQL 17 local sin drift en dos rutas y con las quince tablas previas conservadas. Pendientes correcciones, regresiones, nueva verificación y todas las aceptaciones del propietario. Sin acceso a Neon ni inicio de F6.

## F5.1 · Estabilización local de impresión y compras

[Informe, regresiones y límites](F5.1.md). F5-01 y F5-02 reproducidos antes del cambio y corregidos localmente. Pasaron 86/86 pruebas generales y 2/2 offline sin omisiones, con once regresiones nuevas. PostgreSQL 17.12 desde cero y desde F4.2 poblada, seis migraciones intactas, sin drift y con las quince tablas anteriores conservadas. F5 sigue abierta a la espera de verificación independiente. Pendientes todas las aceptaciones funcionales del propietario. Sin acceso a Neon ni inicio de F6.

## Verificación independiente de F5.1

[NO APROBADO](VERIFY-F5.1.md). Pasaron 86/86 pruebas generales y 2/2 offline. F5-01 y F5-02 verificados. F5-05 bloquea el cierre por pérdida de edición manual. Seis migraciones verificadas solo en local. Neon, publicación y aceptaciones pendientes. F6 sin iniciar.

## F5.2 · Estabilización local de productos manuales

[F5-05 reproducido y corregido](F5.2.md). Cinco regresiones adicionales y comprobaciones de privacidad ampliadas. Pasaron 91/91 pruebas generales y 2/2 offline sin omisiones. PostgreSQL 17.12 aislado, seis migraciones y esquema intactos, sin drift. F5 continúa abierta, pendiente de verificación independiente. Se mantienen pendientes Neon, publicación y aceptaciones funcionales de F2, F3, F4, F4.2 y F5. F6 sin iniciar.

## Cierre técnico de F5

**F5 cerrada técnicamente. F5.1 y F5.2 completadas y verificadas.** [Dictamen y evidencia](VERIFY-F5.2.md). F5-01, F5-02 y F5-05 resueltos. Pasaron 91 pruebas generales y 2 offline, el ensayo de restauración y la [CI de implementación](https://github.com/Zeroealca/Mise/actions/runs/50537449441). En Neon se aplicó solo la sexta migración, con las quince tablas anteriores conservadas y sin drift. Mantener el respaldo privado hasta completar la aceptación.

F5-03 y F5-04 quedan como observaciones no bloqueantes. Se conservan pendientes todos los criterios manuales de F2, F3, F4, F4.2 y F5, incluidos Android, iOS, Safari y diálogos gráficos. [Recorrido consolidado](VERIFY-F5.1.md#decisión-y-aceptación-pendiente). F6 pendiente de autorización.

## F6.0 · Inspección visual local

[Diagnóstico y alcance](F6.0-UX-REVIEW.md). Chrome 159, IndexedDB y PostgreSQL 17.12 aislado con datos sintéticos. 64 vistas y estados numerados, 369 capturas de interfaz y siete páginas de impresión fuera de Git. F5-04 reproducida y F5-03 revisada documentalmente. Sin rediseño. Pendientes revisión visual del propietario, dispositivos físicos y aceptaciones anteriores. F6.1 sin iniciar.

## F6 · Secuencia propuesta tras la revisión del propietario

La entrada de F6.0 anterior registra el estado al terminar la inspección. El propietario revisó los informes y autorizó únicamente la implementación local de F6.1. Se mantienen los criterios pendientes de F2 a F5, las observaciones F5-03 y F5-04 y los requisitos originales de F6.

- F6.0 · [Auditoría visual](F6.0-UX-REVIEW.md) completada y revisada.
- F6.1 · [Sistema de diseño](DESIGN-SYSTEM.md), navegación y [Hoy](F6.1.md). Implementación local del 19 de diciembre de 2026 pendiente de revisión independiente y aceptación visual. Build de producción con 688,25 KiB de precache. Pasaron instalación congelada, formato, lint, tipos, 92/92 generales, 2/2 offline en Chrome, build, auditoría y git diff --check. Evidencia privada de 152 capturas y cuatro PDF en ~/.mise-reviews/f6.1/.
- F6.2 · Recetario e ingredientes.
- F6.3 · Planificación.
- F6.4 · Compras y PDF. Verificado en Chrome el caso [V83-02](VERIFY-F8.3.md#v83-02--p3--f52-depende-del-momento-del-acuse). Se comprobó la propuesta antes y después del acuse del cambio de nombre.
- F6.5 · Perfil, sincronización y recuperación. [Implementación local y capturas](F6.4-5/README.md).
  - [x] Actualizar la PWA con un toque en Chrome con ventanas compatibles. Coordinar la activación y la recarga entre pestañas sin exigir su cierre manual. Conservar formularios, sesión y cambios pendientes, incluida la cola offline. Si alguna pestaña no puede preservar su trabajo, aplazar la recarga y avisar al usuario.
- F6.6 · Auditoría integral y aceptación. Incluir accesibilidad, seguridad, modo oscuro, responsive, dispositivos físicos, PWA, actualización y recorridos con cortes de red. Revisar [señales redundantes](VERIFY-F8.3.md#señales-ordinarias-y-consumo) al coincidir visibilidad y foco, preservando la revalidación de F81-02.
- F6.7 · Preparación y despliegue. Conservar las validaciones pendientes de Vercel, Render, Neon, proxy, cookies y OAuth. Requiere autorización expresa antes de desplegar.

F6.2 y siguientes sin iniciar. La evidencia técnica de F6.1 no sustituye la aceptación del propietario.

## F7.0 · Prioridad vigente del 19 de diciembre de 2026

Se prioriza preparar el despliegue personal. F6.2–F6.5 se aplazan hasta después del despliegue y uso real. Se conserva la planificación anterior como historial y la aceptación funcional sigue pendiente.

- [x] [Revisión independiente local de F6.1 y diagnóstico de producción](F7.0.md) sobre 7025af4 confirmado en main remoto. PostgreSQL 17.12 aislado, Chrome 159, 92/92 generales y 2/2 offline sin omisiones. Instalación congelada, formato, lint, tipos, build, audit y diff correctos. Aviso de tamaño en Vite.
- [ ] Antes del piloto, restringir altas, validar proxy, cookies, Google, límites de acceso, arranque frío, cuotas y recuperación. Publicación aplazada. Sin autorización de cambios productivos, migraciones remotas ni despliegue.

## F7.1 · Preparación local del piloto personal

- [x] [Implementación y verificación local](F7.1.md) sobre 87b7c91. Google simulado, lista autorizada y revocación, función de proxy autenticada, límites y recuperación de arranque frío. PostgreSQL 17.12 aislado y Chrome 159. 98/98 generales y 2/2 offline sin omisiones. Instalación congelada, generación Prisma, formato, lint, tipos, build, audit y diff correctos. Persiste el aviso de tamaño.
- [ ] [Plan F7.2–F7.6](DEPLOYMENT-PLAN.md). Sin iniciar F7.2. Verificar titularidad y vínculo Google antes de separar entornos con autorización. Pendientes proxy y cookies alojados, registros, OAuth real, suspensión y recuperación, cuotas y aceptación. No publicado.

## F7.1.1 · Build reproducible

- [x] [Generación explícita de Prisma antes de TypeScript](F7.1.md#f711--cliente-prisma-antes-de-typescript). TS2307 reproducido sobre 87b7c91. Regeneración sin reinstalar, producción limpia y VERCEL=1 verificados sin URL de base. Desarrollo, formato, lint, tipos, 98/98 generales, 2/2 offline, build, audit y diff correctos.
- [ ] Validar los [comandos de producción](DEPLOYMENT-PLAN.md) en los proveedores tras autorización. Sin despliegue ni inicio de F7.2.

## F7.1.2 — Production sync bootstrap diagnosis and fix

- [x] [Diagnóstico y regresión local](F7.1.2.md) sobre 8174aa4. El compilador de Vercel 6.6.4 añadía path. Con gateway real y Nest autenticado se reprodujo el 400 y se verificó 200 al unificar la captura en __misePath. Sin cambios al protocolo ni al backend.
- [x] Node 26.5.0, pnpm 11.21.0, PostgreSQL 17 temporal con tablas creadas desde Prisma y provisión sintética, Google simulado y Chrome 159. Pasaron pnpm format:check, pnpm lint, pnpm typecheck, build incluido en pnpm test (99/99), pnpm test:offline (2/2) y git diff --check. Sin migraciones ni acceso a Neon.
- [ ] Tras desplegar solo Vercel, confirmar con Google autorizado bootstrap y pull en perfil nuevo y sincronización del perfil habitual. Sin despliegue en esta intervención.

## F8.0 · Diseño de cocinas compartidas

- [x] El propietario confirma que la sincronización de F7.1.2 funciona en producción. Esta confirmación general no documenta por separado los recorridos de perfil nuevo y habitual del apartado anterior.
- [x] [Revisión de arquitectura y diseño técnico](F8.0.md) sobre `23402479806055df5f47c7772fd97211c25aa8e6`. Inspección estática y documentación. Sin pruebas funcionales, cambios de código, acceso a Neon ni despliegue.

## F8.0.1 · Una cocina activa por usuario

- [x] [Revisión del diseño](F8.0.1.md) sobre `23402479806055df5f47c7772fd97211c25aa8e6`. Sustituye el alcance funcional de [F8.0](F8.0.md) donde difieran. Se comparte la cocina existente, sin selector, creación adicional ni copia entre cocinas. Solo análisis documental, sin validación funcional ni acceso a Neon.
- [x] [F8.1A · Backend local de cocina activa única](F8.1A.md). PostgreSQL 17.12 desechable, 10 escenarios de migración, huellas idénticas en 16 tablas. Pruebas finales 106/106 y offline 2/2. Pasaron formato, lint, tipos, generación, validación y build. Auditoría de dependencias pendiente por aislamiento. Sin despliegue.
- [x] [F8.1B · Cliente de protocolo 3, acceso v3 y aislamiento por alta](F8.1B.md). LocalStore v4 conservado. Node 24.14.0, PostgreSQL 17.12 y Chrome 159. F8.1A repetida 106/106, diez escenarios de migración y 16 tablas conservadas. Suite final 113/113, offline 2/2, actualización instalada 1/1 y privacidad adicional 1/1. Formato, lint, tipos, Prisma y build aprobados. Auditoría de dependencias pendiente por aislamiento.
- [x] [Auditoría local conjunta F8.1A/B](AUDIT-F8.1.md) realizada. Dictamen NO APROBADO, dos P1 y dos P2. F81-T1 sigue siendo un P1 condicionado a la transición.
- [x] [F8.1C · Integridad, continuidad, privacidad y concurrencia](F8.1C.md). F81-01 a F81-04 verificados. [Verificación independiente](VERIFY-F8.1C.md) aprobada con observaciones únicamente para avanzar a F8.1D. Continúa pendiente bfcache físico.
- [x] [F8.1D · Retirada del transporte 2 y actualización de PWA](F8.1D.md). Implementación local con F81-T1 y V81C-01 reproducidos y corregidos. 131/131 generales, 2/2 offline, 3/3 diálogos en tres ejecuciones finales, 6/6 actualización y privacidad, 10/10 migración. Se documentaron un intento de push abortado sin efectos durante rotación, su corrección y la descarga automática de pnpm en la preparación. [VERIFY-F8.1D](VERIFY-F8.1D.md) no aprobó el cierre por la transición de PWA. Sin autorización de despliegue ni altas externas.
- [x] [F8.1E · Actualización segura y continuidad offline](F8.1E.md). Implementada y comprobada localmente. Activación natural, transición histórica sin publicación anticipada, instalación íntegra y esperas corregidas. Última corrida 133/133 generales, 2/2 offline, 3/3 diálogos, 6/6 actualización y privacidad, 7/7 instalación en tres tandas y 10/10 migraciones. [Verificación independiente](VERIFY-F8.1E.md) completada.
- [x] **F8.1 — APROBADO CON OBSERVACIONES NO BLOQUEANTES**, cierre técnico local de V1. V81D-01, V81D-02 y V81D-03 verificados. Sin publicación ni despliegue.
- [x] F8.2 · Invitaciones y gestión de miembros.
  - [x] [F8.2A · Implementación y pruebas locales de backend](F8.2A.md). Octava migración aditiva comprobada desde vacío y con 16 tablas conservadas. PostgreSQL 17.12, 152/152 generales incluyendo 19 nuevas, 2/2 offline, 3/3 diálogos, 6/6 actualización y privacidad. Instalación 6/7 tras interrumpir una espera, luego 7/7 en dos repeticiones. Formato, lint, tipos, Prisma y build correctos. Rutas nuevas cerradas en producción.
  - [x] **F8.2A · APROBADA CON OBSERVACIONES NO BLOQUEANTES**. [Verificación independiente](VERIFY-F8.2A.md) y cierre técnico local. 152/152 generales, 2/2 offline, 9/9 dirigidas y 21/21 de instalación en tres ejecuciones. Se comprobaron seis respuestas interrumpidas, carreras y cuotas persistentes. Sin autorización de producción.
  - [x] [F8.2B · Implementación y pruebas locales de Perfil → Mi cocina](F8.2B.md). Administración online bajo demanda, protección de formularios y colas entre pestañas, recuperación tras respuestas perdidas y retorno a la original. Chrome y PostgreSQL 17 sintético, 4/4 nuevas, 152/152 generales, 2/2 offline y 16/16 dirigidas de F8.1. Formato, lint, tipos, Prisma y build correctos. [16 capturas](F8.2B.md#capturas).
  - [x] [Verificación independiente](VERIFY-F8.2B.md) y cierre técnico local de F8.2B sobre bd0fe84 y ccbad0f. 10/10 dirigidas y 3/3 sondas temporales. P3 sin bloqueo.
  - [x] F6.5 · V82B-01. Verificada la retirada de la confirmación de incorporación al cambiar de alta tras expulsión sin descartar el aviso. Para las mejoras visuales se siguió [la revisión](VERIFY-F8.2B.md#mejoras-de-f65).
  - [ ] Mantener producción cerrada y comprobar Web Share nativo, accesibilidad y suspensión en equipos físicos en F8.4.
- [x] [F8.3 · Sincronización colaborativa](F8.3.md). Cierre local aprobado. Compras visible y compartida, coordinación por alta y relevo entre pestañas. Suite final 153/153, offline y cocina 7/7, recorrido colaborativo 1/1. Dos usuarios, tres pestañas, dos access y dos pull en un ciclo vacío, 5437 bytes HTTP. Sin consultas administrativas. Seguimiento de la espera intermitente de F5.2 en el informe.
  - [x] [F8.3.1 · V83-01](F8.3.1.md). Espera y presupuesto por alta entre pestañas. 28/28 pruebas focalizadas y una sonda sintética de F81-02. La revisión independiente detectó un turno duplicado al ganar la sincronización directa.
  - [x] [F8.3.2 · Coordinación de sincronización directa y sondeo](F8.3.2.md). Ambos órdenes verificados en Chrome y Node. Suite general final 160/160 y F81-02 integral 9/9 con PostgreSQL 17.12. [Verificación independiente](VERIFY-F8.3.2.md) 47/47, ambos P2 cerrados, 5433 bytes HTTP en el ciclo vacío final. Producción cerrada.
- [ ] F8.4 · Auditoría integral y preparación de despliegue. La publicación requiere autorización separada. Antes de producción validar VE-01 en dispositivos objetivo. Mantener compatibilidad de navegadores objetivo, PWA física, Android e iOS, bfcache real, suspensión prolongada, comportamiento del proveedor de estáticos, auditoría externa de dependencias y los demás [riesgos residuales](VERIFY-F8.1E.md).
  - [x] [F8.4A · Auditoría local](F8.4A.md). PostgreSQL 17.12 en vacío y poblado, huella de 5.000 filas estable tras restaurar y limpieza concurrente 32 + 32. VE-01 confirmado. A84-01 bloquea habilitar colaboración. Continuar solo en local.
  - [x] [F8.4A.1 · A84-01 y VE-01](F8.4A.1.md). Retirada operativa bajo cierre, altas bloqueadas y arranque offline sin inventario verificados en PostgreSQL 17.12 y Chrome 159 locales. Suite general 164/164 y ocho recorridos adicionales de Chrome. Revisión independiente en F8.4B, 8/8 focalizadas.
  - [x] [F8.4B · Preparación local y procedimiento de publicación](F8.4B.md). V82A-01 verificado con 180 páginas y recuperación tras 429. VE-02 con acceso 3 y efecto único. Prisma 6→8 y restauración sobre PostgreSQL 17.12, 19 tablas verificadas. Corregida la gestión en Vercel según modo. 12/12 dirigidas de producción simulada y transición, 164/164 generales y 2/2 offline.
  - [ ] F8.4B · Antecedente de publicación. Ver la decisión V1.0 al final. [CI de ccbad0f](https://github.com/Zeroealca/Mise/actions/runs/51203821634) falló por puerto ocupado y visibilidad del borrador antes del 409. Pruebas ajustadas con puertos fuera del rango efímero habitual de Linux y espera del borrador antes de revocar. Tras reconstruir la web, F81-02 y F8.1B stale membership pasaron 7/7 en Chrome con Node 24.14.0 y PostgreSQL 17.12 local. Lint y tipos correctos. Auditoría de red con una vulnerabilidad alta, sin cambios de lockfile respecto de main. Pendientes su revisión y CI del candidato.
  - [x] [F6.6 · A84-02 y consumo](F6.6.md). Búsqueda de cuotas, admisión concurrente, equidad por IP, paginación, historial, avisos de actualización y mensajes tras 429 verificados localmente.
  - [ ] Antes de publicar, completar dispositivos físicos y auditoría externa. Con autorización, comprobar volumen y respaldo reales, proxy, OAuth, cachés, registros y drenaje de clientes antiguos antes de activar. Ver procedimiento de F8.4B.

Las validaciones técnicas futuras usarán PostgreSQL 17 local, aislado y desechable con datos sintéticos. F7.1.3 queda aplazada indefinidamente y F6.2–F6.6 hasta finalizar F8. La base Neon habitual es producción y queda excluida de pruebas y experimentos.

### Google OAuth · recuperación local

- Antes del cambio, repetir un callback consumido con Better Auth 1.7.30 produjo 302 a `/api/auth/error?error=state_mismatch` y 404 por la lista de rutas de producción. Con verificación existente y cookie ausente o sustituida, el destino fue `/ingresar`. El incidente de Android no distingue entre verificación consumida, eliminada u otro estado desconocido.
- Se configuró el destino de respaldo, la recuperación de enlaces antiguos y el reintento explícito. Cookie firmada de 300 a 600 segundos, igual que la verificación. Dos pestañas aún comparten una cookie y solo el intento que coincide puede continuar.
- Node 24.14.0, PostgreSQL 17 desechable, gateway local, Google simulado y Chrome 159. Lint, tipos y build web correctos. 26/26 en auth y production de API y web, 2/2 offline. Repetición de producción API 6/6 con expiración simulada.
- [ ] Validar en Chrome Android físico, con Google y la infraestructura real, tras autorización de publicación. Sin despliegue.

## F6.2 y F6.3 · Implementación conjunta local

Autorizadas para esta entrega tras F8.4B. [Comparativa interactiva](F6.2-3/index.html) sobre dbcca6c. Abrir el HTML localmente con las carpetas de imágenes adyacentes. Pendiente de revisión del propietario.

- Recetario por tarjetas, búsqueda, categoría, orden y filtro de borradores. Catálogo con recetas vinculadas. Editor con guardado visible y navegación entre ingredientes y pasos, ficha con escalado y columnas de lectura.
- Historial con búsqueda por nombre o fecha cuando hay varios planes. Formulario compacto, acceso directo a semana, conservación de semana al ajustar, bloqueo visible y sustituciones en «Cambiar». Confirmación al regenerar y recuento de platos cambiados. Sin cambios de esquema, protocolo, reglas ni persistencia.
- `node apps/web/test/visual.mjs` con Chrome 159, API sintética, IndexedDB y service worker reales. Para el antes, indicar en `MISE_PREVIOUS_DIST` la ruta del build de referencia. Siete vistas en 320, 390, 768 (oscuro) y 1440 px. 56 PNG en total. Sin desbordamiento horizontal del documento ni del contenedor en las 28 vistas nuevas. Se corrigieron los cortes del indicador de conexión y de Eliminar en el catálogo.
- Recorrido sin conexión con búsqueda, borrador, validación, edición, escalado, catálogo, plan de 14 días, sustituciones manual y aleatoria, regeneración de día, semana y plan, ajustes en segunda semana, recarga y desbloqueo. Se comprobó la permanencia del plato bloqueado.
- Pasaron `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm format:check` y `pnpm test:offline` (2/2). En `pnpm test`, 65 pasaron, 75 omitidas y un fallo de entorno en kitchen-continuity.test.mjs (Missing DATABASE_URL). Sin TEST_DATABASE_URL local ni contenedor activo. Queda pendiente la integración con PostgreSQL, incluida cocina compartida y sincronización entre sesiones. Sin migraciones. Faltan dispositivos reales, teclado virtual y lector de pantalla.

### F6.2 y F6.3 · Continuación local

- Pasaron 10/10 pruebas con Node 24.14.0, Chrome y PostgreSQL 17 temporal mediante `node --test --test-concurrency=1 apps/web/test/{recipes,kitchen-continuity,kitchen}.test.mjs`. Se verificaron la continuidad antes bloqueada, edición como miembro, cambio de cuenta, sincronización entre sesiones, conflictos y bloqueo remoto. Se usó el esquema de Prisma con disparadores e índices parciales en una base vacía. Esta ejecución cubre los tres archivos indicados.
- Pasó `MISE_SKIP_SCREENSHOTS=1 node apps/web/test/visual.mjs` sin reemplazar la comparativa anterior. Se añadieron comprobaciones del foco al saltar entre secciones del editor con Enter en 390 × 480 y al abrir Cambiar y avanzar con Tab a Al azar. Siguen pendientes la revisión del propietario, el dispositivo físico, el teclado virtual y el lector de pantalla.

## Planificador · Variedad de proteínas

Generación, regeneración y sustitución aleatoria priorizan evitar la misma familia en días contiguos para la misma comida y luego equilibrar frecuencias del plan. La clasificación local usa nombres del catálogo y fichas históricas. Puede dejar recetas ambiguas sin clasificar. La preferencia nunca excluye una opción válida.

Pasaron `pnpm lint`, `pnpm typecheck` y `node --test apps/api/test/plans.test.mjs` (11 aprobadas, 4 de PostgreSQL omitidas). Se probaron clasificación, rotación, escasez y vecinos conservados entre semanas. Tras compilar con `pnpm test:offline`, el sandbox bloqueó el servidor local. Al repetir `node --test apps/web/test/offline.mjs apps/web/test/f2-browser.mjs` con permiso, pasaron ambas pruebas generales offline.

Verificación posterior con Node 24.14.0 y PostgreSQL 17 desechable en memoria. Se inicializó el esquema vacío con Prisma y las definiciones de disparadores e índices parciales, sin ejecutar migraciones. Pasaron las 16 pruebas de `node --test apps/api/test/plans.test.mjs`, incluidas las cuatro omitidas antes y la subprueba de miembro. Se comprobó el desempate por título, la ambigüedad de dos proteínas y la prioridad de ambos vecinos sobre la frecuencia global.

## Secciones opcionales de recetas

Implementación local con secciones plegables, edición y orden independientes, traslado de elementos y dos opciones al eliminar. Se mantienen las listas globales, la preparación General y las fichas históricas. Ver [contrato y despliegue](ARCHITECTURE.md#secciones-opcionales-de-recetas).

Verificado con Node 26.5.0, pnpm 11.21.0, PostgreSQL 17 temporal y Chrome 159. Pasaron `pnpm lint`, `pnpm typecheck`, `pnpm build` y `git diff --check`. Las nueve migraciones aplicaron desde cero en mise_test. Prisma no detectó diferencias.

- 31/31 con `node --test --test-concurrency=1 apps/api/test/{plans,recipes}.test.mjs apps/web/test/{recipes,sections,shopping}.test.mjs apps/web/test/{offline,f2-browser}.mjs`. Incluye edición offline, recarga, segundo navegador, conflicto entre miembros, cliente anterior con HTTP 426, consolidación, rotación de proteínas, fichas, PDF A4 y respaldo JSON.
- 6/6 con `node --test apps/api/test/production.test.mjs`, incluido el reenvío de X-Mise-Sections por el gateway local.

Pendientes la aceptación manual y el despliegue. No se aplicaron migraciones a entornos persistentes.

## Entrada rápida e importación individual de recetas

General y cada sección permiten pegar pasos e ingredientes con vista previa editable. El JSON se abre desde una receta nueva vacía mediante archivo o texto. [Formato, ejemplo e instrucción para ChatGPT](RECIPE-JSON.md). Se conserva el guardado manual. Cada alta confirmada en el catálogo mantiene su propia transacción local con outbox. Sin cambios adicionales de esquema ni dependencias.

- Pasaron `pnpm lint`, `pnpm typecheck`, `pnpm --filter @mise/web build` y `git diff --check`. Vite advierte sobre el tamaño de un bloque y la opción obsoleta inlineDynamicImports.
- 6/6 con `node --test apps/web/test/quick-entry.test.mjs apps/web/test/offline.mjs` en Node 26.5.0 y Chrome 159. Incluye cantidades ambiguas, fracciones, numeración, contrato y ejemplo JSON, cancelación, archivo, edición, adición por sección, reutilización del catálogo y pendientes offline. La prueba de PWA cubre recarga, reconexión y aislamiento de cuentas.
- Las pruebas de navegador usaron respuestas de API simuladas. La verificación posterior con PostgreSQL y un segundo navegador se detalla a continuación.

## Verificación integrada del recetario y la variedad de proteínas

Pruebas locales con Node 26.5.0, pnpm 11.21.0, Chrome 159 y PostgreSQL 17 temporal en memoria. Se aplicaron ocho migraciones, se insertaron una receta y una ficha anteriores y se aplicó la novena con `pnpm db:migrate`. Se conservaron cantidad, paso y huella de la ficha, con ambas referencias de sección nulas. Prisma migrate diff no detectó diferencias. Contenedor retirado.

- 30/30 con `node --test --test-concurrency=1 apps/api/test/{plans,recipes,production}.test.mjs`. Rotación, bloqueos, historial, conflictos, reintentos y gateway. Se amplió el rechazo 426 a recibos repetidos y respuestas de escritura con secciones. Tras ampliar las aserciones de protección de planes y de restauración y reexportación, pasaron de nuevo los tres casos afectados con `node --test --test-name-pattern='F5 PostgreSQL|Sections preserve' apps/api/test/plans.test.mjs`.
- 13/13 con `node --test --test-concurrency=1 apps/web/test/{sections,quick-entry,recipes,shopping}.test.mjs apps/web/test/{offline,f2-browser}.mjs`. Importación y creación offline, recarga, catálogo, escalado, sincronización real, edición de vuelta entre dos contextos Chrome independientes, compras, PDF A4 y copia JSON. Se corrigieron medidas compuestas y alternativas ambiguas para conservar la línea pendiente. Repetición final 7/7 con `node --test --test-concurrency=1 apps/web/test/{quick-entry,sections}.test.mjs`.
- Pasaron `pnpm lint`, `pnpm typecheck`, `pnpm build` y `git diff --check`. Persisten los avisos de tamaño de bloque y de inlineDynamicImports de Vite.
- [Procedimiento de migración, publicación y contingencia](DEPLOYMENT-PLAN.md#actualización-del-recetario-con-secciones). Sin intervención en Neon ni publicación.

### Cierre en feat/protein-variety

Se conserva la evidencia anterior de 43 pruebas y las repeticiones dirigidas. Formato verificado con `pnpm format:check`. El bloque principal de Vite pesa 524,24 kB minificado y 165,37 kB con gzip. La advertencia de inlineDynamicImports procede del empaquetado del worker de vite-plugin-pwa. Se mantiene la configuración probada de precaché. Revisar la opción al actualizar el plugin y el tamaño del bloque si aumenta el coste de arranque.

La rama desactiva su despliegue Git en Vercel. La publicación en producción queda separada del cierre de código. [Orden de migración, compatibilidad y protección de pendientes offline](DEPLOYMENT-PLAN.md#actualización-del-recetario-con-secciones).

### Neon · Migración de secciones aplicada

El 28 de diciembre de 2026 se aplicó únicamente `20261228000000_recipe_sections` desde 9c41084 con `pnpm db:migrate`. Antes se verificaron los ocho checksums vigentes y se restauró el respaldo cifrado en PostgreSQL 17 aislado. Un intento histórico revertido de active_kitchen tenía una aplicación posterior correcta. No se observaron otras consultas activas al comprobar el destino. No se impuso un corte de tráfico.

Tras la migración se verificaron nueve checksums vigentes, estado actualizado y diff de Prisma sin diferencias. Se conservaron los conteos de 35 recetas, 232 líneas de ingredientes, 67 pasos y 5 fichas. Cero secciones y referencias nuevas. Queda pendiente la publicación coordinada de API y después gateway y web, con verificación de pendientes offline en los dispositivos.

## F6.4 y F6.5 · 29 de diciembre de 2026

[Galería de 26 capturas](F6.4-5/README.md) y [activación coordinada](ARCHITECTURE.md#f65--activación-coordinada). Node 26.5.0, pnpm 11.21.0, Chrome 159 y PostgreSQL 17.12 desechable con las nueve migraciones existentes. Sin dependencias nuevas, migraciones adicionales, cambios en Neon ni publicación.

- Compras reúne intervalo, progreso, producto manual, copia y PDF antes de las filas. La impresión usa las fichas históricas con secciones. V83-02 distingue el acuse propio por operación y versión. Se comprobaron ambas secuencias sin relajar las decisiones ante cambios ajenos.
- Perfil y sincronización incluyen acceso directo a recuperación y contexto de cada compra. F5-03 diferencia errores de salida y entrada, 10 MB y 5000 registros. F5-04 verificado con dos perfiles y resolución de 120 frente a 160 g en `shopping-conflict.test.mjs`. V82B-01 verificado tras expulsión. El recetario vacío vuelve a soltar el bloqueo de edición al borrar el nombre.
- Pasaron 8/8 con `node --test --test-concurrency=1 apps/web/test/kitchen-{sharing,transition,privacy,dialog}.mjs` y 2/2 compatibles de `kitchen-install.mjs` con el filtro `compatible worker waits|waiting never delays`. Se probó el veto de una compra parcial, la revocación y el cambio de cuenta. Sin repetir las instalaciones históricas.
- Pasaron 2/2 con `node --test --test-concurrency=1 apps/web/test/{offline,f2-browser}.mjs`. La actualización se aplazó ante una receta sin guardar y una ventana sin protocolo. Con las dos pestañas compatibles disponibles, un toque recargó ambas sin conexión y conservó identidad y pendiente. El consentimiento de una ventana antigua, suspendida o sin respuesta no se presupone.
- Pasaron `pnpm test` (179/179 sin omisiones), la regresión adicional de F5-04 ejecutada aparte, `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, build, `pnpm audit` y `git diff --check`. Chrome generó PDF A4 de 1, 2 y 33 páginas para día, semana y 52 semanas. Se mantienen los avisos de tamaño del bloque principal y empaquetado del worker.
- Pendientes F6.6, aceptación visual, teclado virtual, lector de pantalla, Android e iOS físicos, suspensión prolongada y proveedores reales. Vercel Git deshabilitado para la rama de revisión y main. Mantener la publicación de API, gateway y web separada de CI.

## Recetario · Encabezados en el catálogo

- Reproducido al pegar «Para la salsa:» como línea sin cantidad. El editor, el contrato JSON, IndexedDB y PostgreSQL separan bloques e ingredientes. No se atribuye a esta vía ningún registro real sin revisar su origen. [Revisión y recuperación manual](RECIPE-JSON.md#encabezados-y-revisión-del-catálogo).
- Pasaron `pnpm lint`, `pnpm typecheck`, `pnpm --filter @mise/web build` y `node --test --test-concurrency=1 apps/web/test/sections.test.mjs apps/web/test/quick-entry.test.mjs` (7/7, Chrome, PostgreSQL 17.12 temporal). Incluye homónimo legítimo, edición offline y sincronización entre navegadores.
- No se modificaron datos de producción.

## V1.0 · Acompañamientos, fusión y actualización PWA

- [Contratos y sincronización](ARCHITECTURE.md#referencias-del-recetario), [importación](RECIPE-JSON.md#acompañamientos) y [procedimiento de publicación](DEPLOYMENT-PLAN.md#v10--recetario-vinculado-y-actualización-de-pwa). Migración aditiva `20261230000000_recipe_links` aplicada solo a PostgreSQL 17.12 temporal. No se modificaron migraciones previas.
- `node --test apps/web/test/links.test.mjs` pasó 3/3 con conversión offline, compra parcial y exclusión, fusión de tres nombres, importación por alias, dos dispositivos, historial, bloqueo de eliminación, 426 y reversión de conversión con reintento idempotente. Respaldo y reasignación de UUID pasaron 2/2 en `backup-limits.test.mjs`.
- La primera ejecución local de `pnpm test` detectó etiquetas ocultas duplicadas en el catálogo. Se corrigió el montaje del selector y pasaron los recorridos de `recipes.test.mjs` y `stability.test.mjs`. La página de transición se excluyó del precache después de un fallo de instalación con el servidor estático de F2.
- Chrome 159, `node --test apps/web/test/{build-transition,offline,f2-browser}.mjs` pasó 4/4 entre builds reales con una y dos pestañas, sesión, edición aplazada, guardado offline, una recarga por pestaña y outbox preservada. `legacy-bridge.mjs` verificó la transición en la misma pestaña desde el frontend 9c41084. El aviso antiguo de cierre no incorpora el botón de F6.5.
- Pasaron instalación congelada offline, formato, lint, tipos, build, auditoría y `git diff --check`. El parche de minimatch 11.0.25 corrige GHSA-p9q2-3w37-w9wr sin añadir dependencias directas. La verificación integral corresponde a CI. Pendientes instalación nativa, dispositivos físicos y publicación autorizada.

## V1.0 · Cierre técnico de F6.6 y preparación de main

- [x] [Evidencia y límites de F6.6](F6.6.md). En la coincidencia medida de foco y visibilidad, cuatro solicitudes pasaron a dos. Se mantiene la revalidación con access en curso. En 50.000 claves vigentes y dos vencidas la selección de limpieza pasó de 50.394 aciertos de búfer a cinco. Sin índices nuevos ni cambios de cuota. Pasaron 5/5 y 9/9 pruebas dirigidas con PostgreSQL local y Chrome.
- [x] [Corte, respaldo y reversión de V1.0](DEPLOYMENT-PLAN.md#publicación-de-v10). Ensayo d74a7cc → candidato en PostgreSQL 17.12 aislado, solo `20261230000000_recipe_links` pendiente, 19 tablas comparadas, 10 migraciones vigentes y diff vacío. Se reutiliza [CI aprobado de 17a0813](https://github.com/Zeroealca/Mise/actions/runs/52760029079) para la revisión anterior, incluida la auditoría corregida.
- [ ] Integrar únicamente el SHA revisado con CI verde. Comprobar protección de main y mantener los despliegues automáticos deshabilitados. La integración y la publicación se autorizan por separado.
- [ ] Aceptación final del propietario, dispositivos físicos, auditoría externa y controles de proveedores descritos en F6.6. Antes de publicar, comprobar el historial real, restaurar la copia de corte y aprobar la ventana. Sin acceso a Neon ni despliegue en este cierre.

### Ajustes locales del recetario tras V1.0

- Selector múltiple con búsqueda para acompañamientos y fusión. El recetario oculta acompañamientos hasta activar «Mostrar acompañamientos». Limpiar filtros restaura esa vista.
- Verificación local con pnpm lint, typecheck y build. Chrome sin conexión en visual.mjs a 320, 390, 768 y 1440 px, incluida la variante MISE_SHOPPING_SHOTS. links.test.mjs pasó 3/3 con PostgreSQL temporal, incluida la fusión y la lectura desde otro cliente. Pendiente validación en dispositivos físicos.

## V1.1 · Despensa

- [x] Diario por cocina, ajustes y mínimos, historial compensatorio, fusión por alias, compras con descuento opcional e incorporación confirmada, preparación en Hoy y Planes y copia JSON. Véanse [producto](PRODUCT.md#v11--despensa) y [arquitectura](ARCHITECTURE.md#v11--diario-de-despensa).
- [x] PostgreSQL temporal 17.12 en loopback, migración aditiva sobre las diez de V1.0. Pasaron pnpm format:check, lint, typecheck y build. Primera pasada de pnpm test con 185 pruebas antes de ampliar los casos de despensa.
- [x] pnpm test:offline pasó 2/2 y build-transition.mjs con MISE_AUTO_RETRY=1 pasó 2/2 desde el build de 7d93816, con una y dos pestañas y cola offline.
- [x] Sobre el build final local, pantry.test.mjs y el caso real de miembro de kitchen.test.mjs pasaron 4/4 en serie. Incluyen compra parcial, unidades incompatibles, acompañamiento y alias, recarga offline, consumo insuficiente, corrección, eliminación del plan, copia restaurada, dos perfiles, miembro y propietario, 426, retiros concurrentes y repetición de recibos. Una ejecución simultánea con la reconstrucción de dist agotó la espera inicial. La repetición con dist estable pasó.
- [ ] Aceptación en dispositivos físicos. Sin aplicar migraciones remotas, integrar en main ni publicar.
- [x] pnpm test pasó 188/188 sobre 7419cf5. El [primer CI](https://github.com/Zeroealca/Mise/actions/runs/52876604393) pasó pruebas y build, pero pnpm audit informó tres avisos de glob en Workbox. Se actualizó la resolución existente a 15.0.5 sin añadir dependencias directas. Instalación congelada local con scripts omitidos, pnpm audit sin avisos, formato, lint, tipos, build con 20 recursos en precaché, transición PWA 2/2 y test:offline 2/2.

### Acompañamientos sin categorías y conversión de varias secciones

- [x] Se permite crear acompañamientos sin categorías y elegir por sección si se restan las kcal. La conversión guarda todos los acompañamientos y el plato en un único lote. La prueba previa de categorías se incorpora a la migración consolidada de V1.1.
- [x] Pasaron pnpm format:check, lint, typecheck, build y 46/46 pruebas dirigidas de API y web en recipes, plans, import-recipes, links, sections, quick-entry, backup-limits y pantry. Chrome verificó recarga offline, dos secciones con distinta política de kcal, lectura en otro dispositivo, rechazo de clientes antiguos y reversión del lote ante conflicto.

### Cierre técnico de V1.1

- [x] Se reutiliza el [CI aprobado de 0250c3b](https://github.com/Zeroealca/Mise/actions/runs/52877975460) como referencia de Despensa y la verificación anterior de acompañamientos. Sobre el cierre local pasaron 11/11 casos dirigidos de links, pantry, backup-limits y pantry-history con PostgreSQL temporal y Chrome. El plan solo contiene el plato principal. De 500 kcal se descuentan 100 y se incorporan acompañamientos de 100 y 40. La ficha histórica conserva 540 al cambiar el primero a 125 y obtener 565 en vivo. Tras restaurar el JSON se conservan cantidades, crédito, preparación y saldo de 2 g, partiendo de 2 g comprados más 6 g manuales y descontando 6 g. Se probaron fallo local sin borradores ni outbox parciales y conflicto remoto sin cambios de cursor ni altas parciales, incluido el reintento.
- [x] [Procedimiento de publicación](DEPLOYMENT-PLAN.md#publicación-de-v11). Ensayo en PostgreSQL 17.12 local desde las diez migraciones de 7d93816 con datos sintéticos, incluidos 28 registros de recetas, 26 snapshots, 126 entradas de plan y 117 recibos. Copia con pg_dump y restauración en otra base. Coincidieron las huellas completas de las 19 tablas antes, al restaurar y después de aplicar únicamente `20261231020000_v11`. Once checksums coincidentes, estado actualizado y diff Prisma vacío. Sin acceso remoto a la base.

#### Historiales extensos de despensa

Ejecutar tras pnpm build con TEST_DATABASE_URL de una mise_test local desechable y migrada. Usar `node --test apps/web/test/pantry-history.mjs` y `MISE_HISTORY_ROWS=20000 node --test apps/web/test/pantry-history.mjs`. El ensayo siembra movimientos sintéticos de una línea, alterna entradas y salidas, añade tres lotes de veinte operaciones, repite sus recibos, comprueba el saldo y abre la despensa sin conexión. En las columnas de 4 960 se compara el mismo escenario antes y después de la corrección.

| Medida local | 4 960 antes | 4 960 después | 20 060 después |
| --- | ---: | ---: | ---: |
| Push de 20, mediana de 3 en PostgreSQL | 295 ms | 36 ms | 85 ms |
| Apertura sin red en Chrome | 896 ms | 844 ms | 833 ms |
| Ajuste local hasta ver el saldo en Chrome | 1 206 ms | 218 ms | 845 ms |
| Tarjetas iniciales, incluido inventario | 4 961 | 81 | 81 |
| Confirmar importación en fake-indexeddb | 60 041 ms | 856 ms | Supera el límite |

Son observaciones de laboratorio, una muestra por escenario salvo el push. La restauración mide el commit local tras la vista previa, no la red ni el rendimiento de almacenamiento de un teléfono. Se comprobaron también el acceso a movimientos anteriores y el rechazo explícito de la exportación al superar 5 000 registros. El diario completo sigue en memoria durante la proyección. Los límites JSON de 5 000 registros totales y 10 MB siguen vigentes.

## Recetario posterior al cierre de V1.1

- Cambio de categorías en tarjetas de platos con guardado inmediato en IndexedDB y outbox. Se conserva al menos una categoría. Los acompañamientos quedan fuera del selector.
- Descarga local del recetario completo con índice y referencias navegables. Se usa pdf-lib bajo demanda para generar un archivo descargable con enlaces internos. La PWA precarga el módulo para uso offline.
- Verificación local en Chrome y PostgreSQL aislado. Nueve casos de recetario, vínculos y planificación superados tras repetir los dos casos corregidos. A 320 px sin conexión se comprobó añadir, quitar, recargar, filtrar y descargar las cuatro fichas con un acompañamiento compartido. Se revisó visualmente la paginación A4. Build, lint y tipos correctos.
