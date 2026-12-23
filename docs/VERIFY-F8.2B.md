# Verificación independiente de F8.2B

**Aprobada con una observación P3. Recomiendo cerrar F8.2B localmente y autorizar el inicio de F8.3.** Sin P0, P1 ni P2 confirmados en las rutas ensayadas. Producción sigue cerrada. Este informe no cambia el roadmap ni inicia otra fase.

## Alcance

Base `2aa874a`, implementación `bd0fe84`, revisión de `ccbad0f`. 31 rutas, 13 de código y pruebas web y 18 de documentación y capturas. Sin cambios en API, esquema, paquetes compartidos, worker ni dependencias. Aplicados AGENTS raíz y de ambas apps, [F8.0.1](F8.0.1.md) §§11–17, [F8.2B](F8.2B.md) y [VERIFY-F8.2A](VERIFY-F8.2A.md). Se tomó la auditoría previa como antecedente para permisos de servidor, consistencia SQL y cuotas. No se repitieron sus matrices ni se sumaron sus resultados.

## V82B-01 · P3 · Confirmación obsoleta tras expulsión

**Reproducido en Chrome.** Renombrar el destino a «Externa», incorporarse y dejar sin pulsar «Entendido». Expulsar desde la cuenta titular y provocar la validación por foco. El encabezado volvió a «Mi cocina» y access confirmó el UUID de la original. El aviso seguía diciendo «Te uniste a la cocina. Cocina activa · Mi cocina». Puede inducir a editar en la cocina equivocada. No observé acceso indebido ni traslado de datos.

[main.tsx](../apps/web/src/main.tsx#L346) conserva el resultado por contexto de sesión. La sesión sobrevive al cambio de alta. [sync-panel.tsx](../apps/web/src/sync-panel.tsx#L500) concatena el nombre vigente al resultado histórico. Recomiendo vincular el resultado al primer acceso reconciliado y retirarlo al siguiente cambio de alta. Regresión propuesta para F6.5, repetir sin descartar el aviso y exigir que desaparezca al recuperar la original. No bloquea la sincronización colaborativa.

## Sondas propias temporales

Secuencias y aserciones independientes con los helpers de arranque, navegación y datos sintéticos de la web. Tres pruebas de Node, 3/3, sin incorporarlas al repositorio.

1. **Tres pestañas y cierre del coordinador** (13,21 s). Una pestaña con nombre modificado, otra limpia con diálogo abierto y una tercera confirmando la incorporación. Dos intentos consecutivos volvieron inerte el diálogo limpio y luego reactivaron las tres vistas. En ambos casos navigator.locks.query devolvió tres lectores de mise-kitchen-edit y cero solicitudes pendientes. Nombre intacto, cero accept. La limpia pudo abrir miembros. Al descartar explícitamente el nombre se incorporó una vez. Una receta sin guardar en otra pestaña bloqueó leave y conservó el texto. Cerrada esa pestaña, se retuvo el 200 real de leave, se desconectó el contexto y se cerró la coordinadora antes de entregar la respuesta. La superviviente mostró «Reintentar» antes y después de recargar, sin shell privada. Al reconectar volvió el UUID original. Un único leave.
2. **Total, privacidad y solicitudes** (6,03 s). Con un plan y una lista reales, escribir 334 en «Total comprado g» impidió accept desde otra pestaña y mantuvo el valor. Al vaciar el campo se pudo entrar. Tras expulsar y revalidar se reprodujo V82B-01. Al final, en tres páginas de dos contextos, el código literal no apareció en texto del cuerpo, localStorage, sessionStorage ni valores serializados de las tablas IndexedDB enumeradas. Tampoco en las URL observadas desde antes de emitir. No se registró el secreto.
3. **Interrupción antes de llegar al servidor y reingreso** (7,22 s). Interceptar accept sin reenviarlo, desconectar y recargar dejó vista neutra. Al reconectar se conservó la misma alta original sin reenvío automático. Nueva previsualización y confirmación explícita con el mismo código permitieron entrar. Se insertó una marca sintética en recovery de la primera alta externa. Tras expulsión, foco y regreso a la original, un código nuevo abrió el mismo destino con UUID de alta distinto. Recuentos de recovery en ambas bases, 1 anterior y 0 nueva. Se comprobó conservación y aislamiento, sin purgar.

## Pruebas permanentes y lectura del delta

| Control | Evidencia de esta ejecución |
|---|---|
| Pendientes en ambas direcciones | kitchen-transition bloqueó borrador huérfano, waiting, conflict, incompatible y rejected, y ensayó pull 429. Sin POST de cambio en los bloqueos. Nombre de destino cambiado exigió repetir preview. |
| Exclusión y fallo de red | [kitchen-transition.ts](../apps/web/src/kitchen-transition.ts#L100) adquiere acceso y turno, cuenta toda la outbox y drafts y comprueba review en transacción. Marca checking y elimina active antes del envío. La prueba observó el DOM desmontado al despachar, perdió un 200 de accept y recargó offline sin vista privada. |
| Permisos y privacidad | kitchen-sharing verificó falta de controles de invitación y expulsión para MEMBER, copia por gesto, Web Share simulado y retirada del código. [sharing.ts](../apps/web/src/sharing.ts#L23) valida contratos y envía el ámbito observado y el código en cuerpo. Respaldo reservado al titular. |
| Recuperación | kitchen-sharing cortó la entrega tras 200 en rename, issue, revoke, accept, leave y remove. Recuperó la receta original y distinguió la nueva alta. Verificó cursor 410 con reinicio y 429 sin bucle. |
| Regresión | kitchen-dialog, kitchen-privacy, offline y f2-browser cubrieron cierre entre pestañas, aprobación caducada, readmisión, respuesta tardía, revocación, reinicio, almacenamiento degradado y aislamiento entre cuentas. Sin regresión observada en esos recorridos. |

**Consumo.** La prueba permanente contó cero listas al iniciar, editar, guardar, sincronizar, abrir perfil y renombrar. Una al abrir miembros y otra al abrir invitaciones. En la segunda sonda, desde la apertura de las dos páginas adicionales hasta el retorno tras expulsión, ambos contextos sumaron 15 GET access (incluidas dos comprobaciones propias), 3 bootstrap, 8 pull, 1 listado de invitaciones y 2 de miembros (apertura y reconciliación). Un POST por rename, emisión, preview, accept y remove. El intento bloqueado ya había hecho sincronización. Sin temporizador administrativo en el delta. Mantener V82A-01 en F8.3, excluir listas del sondeo y medir por separado la revalidación por pestaña. Sin comparación de latencia ni extrapolación a proveedores.

## Entorno y reproducción

Copia de git archive HEAD sin configuración real, env -i, HOME y TMPDIR temporales, cachés locales, Node 24.14.0, pnpm 11.21.0 directo y Chrome 159.0.8154.113. Seatbelt en integración con red limitada a loopback y sockets Unix temporales. Docker Desktop local fuera del perfil, imagen precargada 84962f84a57f con --pull=never, --rm y tmpfs. Puerto 127.0.0.1:55862, PostgreSQL 17.12, f8synthetic, mise_test y cero tablas públicas antes de migrar. Las tres URL de base apuntaron a ese mismo destino. Contenedor ca9a5f2b1783 detenido y ausencia comprobada. Sin servicios remotos ni despliegue.

- `pnpm install --offline --frozen-lockfile --ignore-scripts` con edad mínima cero solo en instalación, `pnpm build`, `pnpm lint`, `pnpm typecheck` y `pnpm db:migrate` correctos. Ocho migraciones sobre la base vacía. Precaché de 18 entradas y 726,22 KiB.
- `node --test --test-concurrency=1 apps/web/test/kitchen-{sharing,transition,dialog,privacy}.mjs apps/web/test/{offline,f2-browser}.mjs` pasó 10/10 sin omisiones en 64,79 s. Sondas ejecutadas aparte con `node --test` por archivo temporal. `git diff --check 2aa874a HEAD` limpio.
- Incidencias de entorno. Corepack no tenía pnpm en el HOME temporal y la red estaba deshabilitada. Se usó el binario instalado. La primera tanda registró tres fallos de arranque y se interrumpió. Se reprodujo la denegación de bind de SingletonSocket, se permitió la ruta física temporal de macOS y se verificó Chrome antes de la tanda final. Se excluyó kitchen-update-edit de la tanda final porque requiere dist histórico.

## Mejoras de F6.5

- Simplificar la navegación simultánea «Volver a Mi cocina», «Volver al perfil» y «Cerrar». Conservar foco y confirmación de descarte.
- Acortar los textos de emisión, incorporación y salida. Mantener visibles las consecuencias sobre permisos, códigos, datos y otros equipos.
- Sustituir los prefijos UUID visibles por referencias comprensibles que sigan permitiendo localizar una emisión sin acuse.
- Unificar jerarquía, contraste y foco de Abandonar, Expulsar y Revocar en ambos temas. Diferenciar la confirmación destructiva de la navegación.

## Límites para el cierre

Verificación focalizada. No se ejecutaron la suite general completa, actualización histórica, dos dispositivos físicos, suspensión prolongada, Web Share nativo ni accesibilidad integral. No se forzó cada combinación de dependencias, review, fallo de almacenamiento y cancelación. Los contextos independientes de Chrome simulan perfiles. Los Web Locks solo coordinan pestañas del mismo origen y perfil. La expulsión desconectada depende de revalidación o vencimiento. Se mantienen VE-01, VE-02 y las verificaciones de F8.4 antes de producción.
