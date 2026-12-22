# Mise — Todo en su lugar

[F5 cerrada técnicamente](docs/ROADMAP.md#cierre-técnico-de-f5). [F5.1 y F5.2 completadas y verificadas](docs/VERIFY-F5.2.md). [F6.1 revisada](docs/F7.0.md). [F7.1 local](docs/F7.1.md) y [plan de despliegue](docs/DEPLOYMENT-PLAN.md). Neon de desarrollo tiene las seis migraciones hasta compras aplicadas y verificadas. Para las pruebas automatizadas utiliza exclusivamente PostgreSQL local aislado. La aceptación funcional del propietario sigue pendiente. Consulta el [estado del proyecto](docs/ROADMAP.md).

## La cocina de hoy

Al entrar o recargar, **Hoy** presenta las comidas del día local. Si coinciden varios planes, elige uno. Abre el nombre del plato para leer sus ingredientes y preparación. **Compras** recupera el último intervalo consultado por plan durante la sesión. **Recetas** incluye el catálogo de ingredientes. El perfil permite cambiar el tema, sincronizar, revisar copias, importar o exportar JSON y cerrar sesión.

Consulta el [sistema visual](docs/DESIGN-SYSTEM.md) y el [recorrido aislado con Chrome](docs/F6.1.md#revisión-local). Para revisar F6.1 usa la base de pruebas local. El arranque habitual de desarrollo puede conectar a Neon.

## Recetas incompletas e importación F4.2

Guarda una receta con nombre y categoría. El recetario señala los datos pendientes y permite completarlos sin conexión. Solo las recetas completas aparecen en las opciones del planificador. Usa clientes actualizados en todos los dispositivos y conserva los datos del navegador.

Para simular una [importación incremental](docs/F4.2.md#importación-incremental) en una base ya compatible, indica el archivo local y el UUID del espacio personal. El informe puede contener datos privados.

```sh
pnpm import:recipes --file "$FILE" --workspace "$WORKSPACE_ID" --dry-run
```

## Planificador F4

[F4 cerrada técnicamente y F4.1 completada](docs/ROADMAP.md#cierre-técnico-de-f4). Antes de abrir datos personales, usa una versión de la API y la web compatible con el esquema y los datos actuales de desarrollo. Si la base avanzó más allá de F4, reserva el commit de F4 para un entorno aislado con las cuatro migraciones de esta entrega. Con nvm cargado, pnpm 11.21.0 y el .env existente, ejecuta desde la raíz de la versión compatible.

```sh
(
  set -e
  nvm use 24.14.0
  unset TEST_DATABASE_URL DATABASE_URL DIRECT_URL NODE_ENV
  pnpm install --frozen-lockfile
  pnpm dev
)
```

Abre [Mise](http://localhost:5173/) y sigue la [prueba con el recetario personal](docs/F4.md#prueba-con-el-recetario-personal). Detén los servidores con Ctrl+C. Para probar recargas totalmente offline usa la PWA compilada en el entorno aislado.

Con la cuenta habitual sincronizada, abre **Planes → Nuevo plan**. Elige de 1 a 52 semanas y al menos una comida. La generación usa el recetario local. Con pocas recetas, elige expresamente «Permitir repeticiones» o añade las que falten. Abre el nombre del plato para ver su ficha histórica. Los cambios se guardan en este dispositivo antes de enviarse al servidor.

Consulta la [guía de aceptación](docs/F4.md) y la [verificación técnica](docs/VERIFY-F4.1.md). Conserva el .env existente y evita ejecutar migraciones al arrancar. La aceptación del propietario sigue pendiente.

## Desarrollo con Neon sin Docker

Usa Node 24.14.0 (CI y `.nvmrc`), pnpm 11.21.0. Para la primera instalación ejecuta desde la raíz

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
openssl rand -hex 32
```

Neon es la base de desarrollo habitual. Si ya tienes el archivo raíz `.env` configurado, conserva sus valores. Para una nueva instalación copia las dos URL de la misma rama, base y rol de Neon, con TLS y los parámetros originales. Usa el valor aleatorio como secreto de Better Auth solo si aún no tienes uno. Mantén las URL fuera del historial de shell y de Git.

| Variable                                        | Uso                                                                                            |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PORT` | Solo pruebas en Docker. Compose usa mise, mise y 5432 por defecto.                             |
| `POSTGRES_PASSWORD`                             | Solo pruebas en Docker. Contraseña local inicial del volumen. Usa otro valor aleatorio.        |
| `DATABASE_URL`                                  | Conexión agrupada de Neon (host con `-pooler`) para la API y Better Auth.                      |
| `DIRECT_URL`                                    | Conexión directa de Neon (host sin `-pooler`) para Prisma CLI.                                 |
| `BETTER_AUTH_SECRET`                            | Secreto estable de al menos 32 caracteres.                                                     |
| `BETTER_AUTH_URL`                               | Origen público exacto de la web, por defecto `http://localhost:5173`, sin barra final ni /api. |
| `PORT`, `WEB_PORT`                              | API 3000 y Vite 5173. Pasa WEB_PORT en la terminal y ajusta BETTER_AUTH_URL si cambia.         |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`      | Opcionales, se requieren ambas para habilitar Google.                                          |
| `TEST_DATABASE_URL`                             | Solo en la terminal de pruebas, apunta a mise_test local.                                      |

Con la base de Neon ya migrada, el arranque diario desde la raíz solo requiere conexión a Internet y este comando.

```sh
pnpm dev
```

La instalación genera el cliente Prisma y el arranque no aplica migraciones. Para cambios de esquema revisados y autorizados, confirma la base de destino antes de ejecutar `pnpm db:migrate` (prisma migrate deploy). Reinicia la API al cambiar de conexión. Si usas variables de shell para Neon, define ambas URL juntas.

Abre [Mise](http://localhost:5173/), crea una cuenta y comprueba el saludo y «Mi cocina». Recarga, cierra sesión y vuelve a entrar. En otra ventana privada registra otra cuenta. Comprueba en la pestaña Red que cada respuesta de `GET /api/workspaces/access` muestra únicamente la cocina activa de esa cuenta. Comprueba [salud](http://127.0.0.1:3000/health) y [Swagger](http://localhost:5173/api/docs). Ctrl+C detiene los servidores.

## Autenticación y API

Vite reenvía /api a la API local. Usa siempre el mismo origen en el navegador. Mantén secretos en el archivo raíz ignorado y fuera de VITE_ y apps/web. La web no guarda tokens. No se exige verificar correo y la recuperación por correo está pendiente.

- Nest publica GET /health y GET /api/providers. GET /api/me requiere sesión. GET /api/workspaces/access requiere además `X-Mise-Sync: 3`. Las rutas de lista, personal y detalle arbitrario están retiradas. OpenAPI está disponible en /api/docs-json solo fuera de producción.
- [API de cocina compartida e invitaciones](docs/F8.2A.md#contrato-http) para verificación local con PostgreSQL aislado y cuentas sintéticas. Las rutas nuevas están cerradas en producción. No compartas códigos en URLs ni los guardes en la aplicación.
- Bajo /api/auth, Better Auth recibe POST JSON con Origin igual a BETTER_AUTH_URL. Usa /sign-up/email (name, email, password), /sign-in/email (email, password), /sign-out (objeto vacío), /change-password (currentPassword, newPassword) y /sign-in/social (provider google, callbackURL). GET /get-session consulta la sesión. GET /callback/google y /error completan el flujo OAuth. Evita registrar respuestas, cookies o parámetros OAuth.
- Para Google configura un cliente OAuth web en Google Cloud con origen `http://localhost:5173` y redirección exacta `http://localhost:5173/api/auth/callback/google`. Configura los usuarios de prueba del consentimiento si corresponde. Copia ambas variables privadas, reinicia la API y pulsa «Continuar con Google». No se vinculan cuentas automáticamente. Ver [guía de Google para Better Auth](https://better-auth.com/docs/authentication/google).
- En producción solo se admite Google verificado y autorizado mediante ALLOWED_EMAILS. La función de Vercel y la API requieren MISE_PROXY_SECRET. El registro por correo y las contraseñas quedan para desarrollo. Ver [matriz de variables y controles previos](docs/DEPLOYMENT-PLAN.md). No hay despliegue activo preparado por esta fase.

## Pruebas con PostgreSQL aislado

El runner de `pnpm test` sustituye ambas URL antes de cargar las pruebas. Sin TEST_DATABASE_URL se omiten los grupos de integración y se puede probar sin Docker. Las integraciones solo admiten una URL PostgreSQL de localhost o 127.0.0.1, base mise_test y sin parámetros. Para ejecutarlos como en CI, usa una subshell POSIX y un proyecto Compose nuevo. Los datos de prueba permanecen en su volumen.

```sh
(
  set -e
  export COMPOSE_PROJECT_NAME=mise-test-$$ POSTGRES_PORT=55438 POSTGRES_USER=mise POSTGRES_DB=mise_test
  export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
  export TEST_DATABASE_URL="postgresql://mise:${POSTGRES_PASSWORD}@127.0.0.1:55438/mise_test"
  export DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL"
  trap 'docker compose down' EXIT
  pnpm db:up
  NODE_ENV=test pnpm db:migrate
  pnpm test
)
```

## Aceptación manual de F2

Guía diferida a F4 por decisión del propietario. Los [criterios de aceptación](docs/ROADMAP.md#criterios-de-aceptación-manual-de-f3) siguen pendientes.

Usa Chrome en un perfil persistente dedicado, con dos cuentas propias distintas y el mismo origen `http://localhost:5173`. No borres datos del sitio. No copies cookies, respuestas privadas ni códigos OAuth. Usa un entorno de aceptación con F4 migrada y las dos URL del mismo destino.

### Sesiones y sincronización con pnpm dev

1. Ejecuta `pnpm dev` en la raíz y abre [Mise](http://localhost:5173/). Entra con correo y contraseña. Si tu sesión viene de F1, sal y vuelve a entrar para obtener el marcador de continuidad.
2. En Red de DevTools comprueba que `/api/workspaces/access` y, en el primer acceso del perfil, `/api/sync/bootstrap` responden 200. Espera «Sincronizado». Recarga y verifica el mismo saludo y espacio. En los siguientes turnos puede aparecer `/api/sync/pull` en lugar del bootstrap.
3. Abre otra pestaña. Pulsa «Cerrar sesión» con red y verifica que ambas oculten la cuenta. Recarga. Pulsa «Continuar con Google», autoriza una cuenta distinta y comprueba el retorno a Mise y la persistencia al recargar. Ninguna pestaña debe mostrar el saludo anterior. Comprueba el aislamiento de espacios según el apartado de desarrollo. Cierra sesión y vuelve a la primera cuenta.
4. Con la página abierta selecciona Offline en Red de DevTools. Comprueba que el saludo permanece y aparece «Sin conexión». Vuelve a Online y pulsa «Sincronizar ahora». Espera «Sincronizado». Para recargas sin red usa el siguiente recorrido.

### Instalación, reinicio y caídas con el build local

Detén `pnpm dev` con Ctrl+C. Ejecuta `pnpm build` y luego `pnpm --filter @mise/api start`. En otra terminal ejecuta `pnpm --filter @mise/web exec vite preview --host localhost --port 5173 --strictPort`. Usa otro perfil persistente para evitar que el worker controle el servidor de desarrollo.

1. Entra con red y espera «Sincronizado». En Aplicación de DevTools comprueba el manifiesto y el worker activo. Recarga para que controle la página. En Cache Storage verifica que no se guardan respuestas de /api. Instala Mise desde el menú del navegador y ábrela en su propia ventana.
2. Desconecta el equipo de la red, recarga y comprueba el saludo local. Cierra todas las ventanas de Mise, vuelve a abrir la instalación aún sin red y verifica la misma cuenta mientras siga vigente el acceso. El modo Offline de una pestaña puede perderse al cerrarla.
3. Reconecta Internet y espera la sincronización. Detén solo la API con Ctrl+C en su terminal. Recarga manteniendo la vista previa activa. Debe abrir la cuenta local y avisar de la indisponibilidad. Reinicia `pnpm --filter @mise/api start`, recupera el foco y comprueba que vuelve automáticamente a «Sincronizado». Registra si fue necesario intervenir.
4. Sin red, cierra sesión y confirma si aparece un aviso. La vista privada debe quedar bloqueada en todas las pestañas incluso después de reabrir. Recupera la red y reabre para completar la salida remota. Comprueba que pide iniciar sesión.

### Recorrido con recetas reales para el propietario

Los diez puntos siguen pendientes. Anota por separado dispositivo, navegador, resultado y cualquier incidencia. Mantén vigente la autorización local.

1. Entra con correo y luego prueba Google con otra cuenta. Comprueba el nombre del espacio y vuelve a la primera.
2. Instala y abre la PWA del build como se indica arriba. Activa el modo sin conexión.
3. Crea «Pan casero» para dos personas, Desayuno y Merienda. Crea Harina desde la receta con 1/3 de taza y Sal al gusto. Ordena Amasar antes de Hornear. Guarda, busca por harina, filtra por categoría y ajusta a cuatro porciones. Debes ver 2/3 de taza y la sal sin cambios. Al volver al detalle la base sigue en dos.
4. Edita el nombre. Crea y elimina otra receta. Intenta eliminar Harina en Ingredientes y comprueba que se impide mientras esté en uso.
5. Cierra y reabre la PWA sin red. Comprueba la edición, la baja y el contador de pendientes.
6. Vuelve a tener Internet con la API detenida. Recarga, edita otro paso y guarda sin esperar la red ni introducir PIN.
7. Restablece la API durante los reintentos. Espera la sincronización automática y comprueba en otro perfil que cada operación se aplicó una sola vez. Si necesitas «Sincronizar ahora», registra la incidencia.
8. Repite con una edición pendiente y cierra sesión sin red. Confirma la advertencia, comprueba el bloqueo al reiniciar y el cierre remoto al reconectar. Entra en la otra cuenta y verifica que ni la receta ni la cola anterior estén visibles.
9. Regresa a la primera cuenta y verifica que converge sin duplicados. Abre la misma receta en dos dispositivos, cambia un paso en cada uno y guarda. Revisa ambas versiones, elige una explícitamente y comprueba que ambos reciben el agregado elegido.
10. Cierra sesión con red, confirma el bloqueo en todas las pestañas y recarga. Registra el resultado junto con el cierre offline del punto 8.

### Recuperar una receta en F3.1

Si un ingrediente figura como «no disponible», abre la receta y pulsa «Editar». Selecciona un reemplazo para cada línea afectada. Comprueba cantidades y notas, guarda y elige «Conservar mi edición» en el rechazo de esa receta. Si dos dispositivos crearon el mismo ingrediente, puedes elegir el existente sin perder las líneas. La intención de alta duplicada se resuelve por separado.

Sin versión en el servidor, «Descartar receta local» retira la única copia activa y sus cambios pendientes tras confirmar. Queda una copia de consulta en «Copias locales sin enviar». Para una baja remota puedes elegir «Aceptar eliminación remota» o «Restaurar explícitamente». Cancelar una decisión mantiene el trabajo pendiente.

Para consultar una copia, vuelve a la misma cuenta, espacio y perfil del navegador. Abre «Copias locales sin enviar» y usa «Siguiente página» y «Página anterior» para recorrer grupos de 20, incluso sin conexión. Antes de recrear una receta, comprueba si ya figura en el recetario o en los pendientes. Consulta el contenido de `payload` y busca el nombre anterior de cada línea por su `id` en `original.draft.references`. En «Nueva receta», elige ingredientes disponibles y reproduce cantidades, unidades, notas, líneas al gusto, orden, pasos, categorías, porciones y kcal. Guarda una vez y comprueba el resultado al sincronizar. Se crean identificadores nuevos. La copia permanece en el dispositivo y no se envía sola. Borrar los datos del navegador puede destruirla.

Al cerrar sesión voluntariamente se avisa si el formulario tiene cambios sin guardar, aunque la cola esté vacía. Cancela para continuar editando. Si confirmas, los campos sin guardar se pierden y las operaciones ya guardadas permanecen en este dispositivo. Una revocación o un cambio de identidad bloquea el acceso sin esperar confirmación.

### Qué esperar al recuperar la sesión

Tras iniciar sesión con F2.2, Mise abre la cuenta local vigente cuando coinciden la concesión, la generación y el marcador de continuidad del navegador. La red puede estar activa aunque la API sea inaccesible. La validación ocurre en segundo plano y los cambios quedan en IndexedDB hasta poder sincronizar. Prueba a detener solo la API, recargar y recuperar el servicio. No se requiere PIN.

Si cambia la identidad, falta el marcador o vence la autorización, la vista privada espera una validación remota. Una denegación conocida bloquea el acceso. Para disponer de apertura offline al migrar desde versiones sin marcador, inicia sesión de nuevo con el servidor y el cliente 2.2. Las operaciones antiguas incompatibles se conservan sin reinterpretarlas. Acepta el aviso para actualizar el service worker. Si existe una versión antigua en otra pestaña, ciérrala y vuelve a abrir Mise. Evita borrar el almacenamiento del sitio.

### Regresiones

`pnpm test` incorpora los diagnósticos del motor y del servidor. Con TEST_DATABASE_URL también requiere Chrome instalado y los puertos locales 51563, 51564, 51572 y 51585 libres para observar el DOM desde antes del cambio de cuenta y comprobar la recuperación integrada de IndexedDB tras perder el acuse con Better Auth y PostgreSQL. Usa exclusivamente la base desechable del apartado de integración porque la prueba de precisión crea un workspace con un contador sintético. `pnpm test:offline` incluye dos pruebas en Chrome, una de ellas cierra y reabre el perfil y verifica el DOM durante el cambio de cuenta. Ambas usan un servidor local de pruebas. Con los motores correspondientes de Playwright instalados, también puedes ejecutar `MISE_BROWSER=webkit node --test apps/web/test/offline.mjs` o cambiar webkit por firefox después del build. Las pruebas con motores de escritorio no acreditan dispositivos físicos.

## Estructura

- `apps/web` contiene la SPA React, React Router, Vite y Tailwind con tema automático.
- `apps/api` contiene NestJS con Express, salud, Prisma, autenticación y autorización de espacios.
- `packages/types` y `packages/validation` comparten contratos de salud, identidad, formularios y espacios.
- `packages/domain` normaliza nombres y escala cantidades exactas. `packages/sync` contiene Dexie y el motor sin dependencias de React.

TypeScript compila los paquetes y la API en orden de dependencias. Vite compila la web. Las versiones directas están fijadas y pnpm exige motores y dependencias pares compatibles. Se eligió TypeScript 6.0.3 porque typescript-eslint 8.76.0 requiere una versión inferior a 6.1. Consulta las guías de [Vite](https://vite.dev/guide/), [Nest](https://docs.nestjs.com/first-steps) y [pnpm](https://pnpm.io/workspaces).

## Compilación por proyecto

Ejecuta `pnpm --filter @mise/api build` y sustituye `api` por `web`, `domain`, `types`, `validation` o `sync` según corresponda. Los proyectos TypeScript referenciados se compilan automáticamente. La web se empaqueta con Vite y se comprueba con `pnpm --filter @mise/web typecheck`. Para ejecutar solo la API después de compilar usa `pnpm --filter @mise/api start`. El comando raíz `pnpm watch` recompila paquetes y API sin iniciar servidores.

## Validación

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

`pnpm format` aplica Prettier. `pnpm typecheck` también genera los artefactos de los proyectos referenciados. `pnpm test` incluye el build y usa el runner de Node para probar HTTP local, el contrato de salud, CORS, puertos inválidos y los recursos de la web. GitHub Actions ejecuta los controles y prueba PostgreSQL en cada push y pull request.

El despliegue queda pendiente. La arquitectura prevista usa Vercel para la SPA, Render para la API y Neon para PostgreSQL. Ver [arquitectura](docs/ARCHITECTURE.md) y [plan](docs/ROADMAP.md).

En la verificación con Firefox de Playwright se utilizó la recuperación manual tras alternar la red simulada. En Chrome y WebKit se verificó la reconexión automática. El ensayo de WebKit no sustituye una prueba en Safari real.

## Compras, impresión y respaldo local (F5)

En Planes abre un plan y pulsa **Lista de compras y PDF**. Elige las fechas, registra lo comprado o añade productos. Para obtener el PDF selecciona las secciones y usa **Guardar como PDF** en el diálogo de impresión A4. Para transferir datos usa **Respaldo JSON** en la cuenta activa. La importación crea copias y requiere confirmación.

La sexta migración se aplicó y verificó en Neon. Actualiza la API y todas las pestañas antes de crear compras. Los clientes antiguos no reconocen los eventos de compras. Consulta [modelo, límites y aceptación](docs/F5.md) y [verificación de F5.2](docs/VERIFY-F5.2.md).
