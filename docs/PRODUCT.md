# Requerimientos de producto
## MVP
- Producción personal desde F7.1 exclusivamente con Google, correo verificado y lista autorizada del servidor. Sin registro público ni contraseña. Desarrollo conserva el registro con correo/contraseña sin verificación obligatoria; Google OAuth. Cambio de contraseña autenticado. Sin recuperación por correo, informar al usuario. No vincular cuentas automáticamente por correo no verificado.
- Workspace personal creado al registrarse; modelo preparado para compartir, invitaciones V2.
- Recetas: nombre, una o varias categorías (desayuno, almuerzo, merienda), porciones base positivas, kcal aproximadas por porción opcionales, ingredientes estructurados y pasos ordenados. Sin fotos, etiquetas, tiempos ni favoritos en MVP.
- Ingredientes: catálogo por workspace, nombre, categoría de compras, unidad y cantidad positiva; permitir indicación sin cantidad (al gusto). Normalizar g/kg y ml/L; no convertir masa a volumen ni unidades domésticas sin equivalencia explícita. No sumar unidades incompatibles.
- Plan: fecha inicial, semanas enteras positivas, personas, tres comidas diarias por defecto; permitir elegir categorías. Sin límite fijo de cuatro semanas; validar límites técnicos razonables y documentarlos. Reglas: sin repetir en plan, sin repetir dentro de semana, libre. Advertir si no hay solución; nunca relajar reglas silenciosamente.
- Sustituir manual o aleatoriamente, bloquear/desbloquear platos, regenerar día, semana o plan respetando bloqueos y restricciones globales. Mostrar conflicto si selección manual viola regla y solicitar decisión. Guardar historial y duplicar planes. Conservar snapshot de receta/porciones en entradas históricas; actualizar explícitamente si se desea.
- Compras: por semana, rango o plan completo; consolidar cantidades escaladas, agrupar por categoría, añadir ítems manuales y marcar comprados. Recalcular tras editar plan; preservar checks solo si identidad y cantidad no cambian; señalar cambios.
- PDF local: completo (calendario, compras y recetas), compras, recetas. Incluir nombre, ingredientes, kcal y preparación, porciones y rango; deduplicar snapshots idénticos. Calorías desconocidas no cuentan como cero; indicar total parcial.
- Inicio con comidas del día, Recetas, Planes (historial), Compras, Ajustes. Español, mobile-first, tema claro/oscuro. Exportar respaldo JSON versionado e importar con validación y vista previa.
## V2
Favoritos con ponderación configurable sin romper restricciones; invitaciones por código revocable, de un uso y con caducidad; workspaces compartidos y presupuesto. Sin correo transaccional.

## Recetario de F3

El recetario y el catálogo se consultan en el espacio activo. Para planificar una receta se requiere al menos un ingrediente y un paso. El recetario permite guardar solo el nombre y las categorías con dos porciones por defecto. Muestra «Borrador» si faltan ingredientes, cantidades o preparación, o si hay una nota de revisión sin resolver. Las calorías siguen siendo opcionales. Desayuno, Almuerzo y Merienda se pueden combinar. Las porciones base son enteros positivos. Las kcal por persona pueden quedar vacías. Cambiar las porciones en el detalle solo modifica la vista.

Una línea lleva cantidad positiva decimal o fraccionaria, unidad y nota opcional. «Al gusto» omite la cantidad por decisión explícita. «Cantidad pendiente» conserva el ingrediente sin suponer una medida y mantiene la receta fuera de los planes. Crear un ingrediente lo guarda inmediatamente en el catálogo aunque se cancele la receta. Editar el nombre actualiza su presentación en las recetas vinculadas. Eliminarlo requiere quitar antes sus referencias en recetas activas. La categoría de compras y la consolidación quedan para F5.

Solo se conserva lo guardado. Cancelar pide confirmación. Al resolver un conflicto se elige el agregado completo. Restaurar una baja remota exige decisión expresa.

## Planificador de F4

Planes presenta primero los últimos modificados, incluidos los pasados. El nombre sugerido parte del inicio local. El formulario propone hoy, dos personas, una semana, las tres comidas y ninguna repetición semanal. Se admiten 1–52 semanas completas desde cualquier día y al menos una comida. El límite adicional de 1 000 000 bytes por operación se comprueba antes de guardar.

El propietario puede cambiar nombre, personas y regla. Si la regla exige cambiar platos, se ofrece regenerar explícitamente. Para variar fechas, duración o comidas se crea otro plan. Sustitución y regeneración respetan los bloqueos y las reservas fuera del intervalo. Las fichas conservan las cantidades originales y muestran el escalado exacto. Las kcal son aproximadas por persona y los totales incompletos se identifican como parciales. Duplicar un plan y las compras quedan fuera de esta entrega.

## Completar una receta en F4.2

La indicación «Borrador» describe el contenido. Puede aparecer en una receta ya sincronizada. Tras resolver alternativas, retirar la nota de revisión, completar las cantidades y guardar al menos un ingrediente y un paso, se puede elegir la receta si el catálogo y la sincronización permiten usarla. El contador de cada categoría, la generación, la regeneración y las sustituciones manuales o aleatorias comparten esta restricción. Quitar un paso o ingrediente imprescindible devuelve la receta a borrador sin alterar los planes ya guardados.

La [importación incremental](F4.2.md#importación-incremental) omite las coincidencias activas sin completarlas ni modificar sus categorías. Las similitudes solo orientan la revisión.

## Compras de F5

Desde un plan se puede elegir día, semana desde el inicio del plan, intervalo inclusivo o duración completa. Cada intervalo tiene su propio progreso. Los ingredientes aparecen por orden alfabético, sin exigir categorías de supermercado. Se permite copiar la lista, apartar necesidades, anotar la cantidad total comprada y mantener productos manuales. Los sobrantes se conservan aunque cambie la demanda. Editar compras deja intacto el plan.

La impresión local A4 ofrece calendario, compras y fichas históricas. El respaldo portátil cubre los datos visibles guardados. Importar crea copias tras una vista previa. Ver [F5](F5.md).

## Secciones opcionales de recetas

«+ Agregar sección» crea un bloque plegable con nombre, ingredientes y preparación. Los elementos previos quedan en General. Cada bloque permite ordenar ingredientes y pasos por separado, moverlos a otra sección y cambiar el orden de los bloques. Al quitar una sección se puede mover su contenido a General o confirmar su eliminación. Los pasos se numeran desde uno en cada bloque.

Una sección puede tener solo ingredientes o solo pasos. Se evalúan los requisitos de planificación para la receta completa. Todas las secciones comparten porciones, kcal y categorías. El planificador considera el plato una sola vez para las reglas de repetición y usa todos sus ingredientes para estimar la familia de proteína. Compras consolida las cantidades compatibles entre secciones.

## Acompañamientos y fusión de ingredientes

En Recetas se puede crear un acompañamiento desde «Nueva receta», vincular varios a un plato o convertir varias secciones al guardar. Los acompañamientos no requieren categorías de comida. Desayuno, Almuerzo y Merienda se eligen en el plato principal. Cada vínculo sirve una porción del acompañamiento por comensal. El plato usa la versión local vigente. Un acompañamiento no puede vincular otro ni participar solo en un menú. Para eliminarlo hay que desvincularlo de todos los platos activos.

Las kcal del plato principal excluyen sus acompañamientos. Al convertir secciones, cada una tiene su propia cantidad de kcal por persona y una casilla «Restar estas kcal del total del plato». Déjala marcada si la cantidad ya estaba incluida en el total. Desmárcala si debe sumarse al servir. Por ejemplo, de 500 kcal con una sección de 100 marcada y otra de 40 desmarcada, se guardan 400 para el plato principal y se muestran 540 al servir. Si se desconoce una cantidad, el total compuesto queda indeterminado. Si además está marcada la resta, también queda indeterminado el valor del plato principal. El total compuesto es desconocido si falta cualquier valor. Los planes guardados conservan sus fichas, incluidas las cantidades y las kcal de entonces.

En Ingredientes, «Fusionar ingredientes» permite elegir dos o más registros, revisar las recetas afectadas, elegir el nombre principal y confirmar. Los demás nombres siguen reservados como alias. Las líneas originales conservan cantidad, unidad y nota. La lista, la copia y el PDF suman medidas compatibles. En planes anteriores se pueden ajustar compras y exclusiones por origen. Los productos manuales se mantienen separados.

## V1.1 · Despensa

Despensa comparte el catálogo de la cocina. Busca por nombre o alias, selecciona una unidad y registra una entrada, una salida o un mínimo. Deja vacío el mínimo para quitarlo. Se aceptan decimales y fracciones. Los filtros muestran agotados y productos bajo el mínimo. Los saldos se combinan al fusionar ingredientes. Para cada unidad compatible se muestra el último mínimo registrado. El catálogo conserva los ingredientes con historial.

En Compras, «Descontar existencias» se activa por vista y empieza apagado. Las listas no reservan productos. Las compras ya incorporadas cuentan por su saldo actual en la despensa, sin volver a descontarlas como compras externas. La copia y la impresión usan la vista consolidada. «Incorporar compras a la despensa» propone el resto comprado de cada producto. Se puede reducir la cantidad o dejarla vacía. Los manuales requieren nombre o alias del catálogo y unidad reconocida. Los productos al gusto o sin medida no generan cantidades.

En Hoy y Planes, «Marcar como preparada» abre el consumo para las porciones indicadas. Se usa la ficha histórica, incluidos los acompañamientos. Se avisa si falta producto y solo se retira lo disponible. Una preparación pertenece a la entrada del menú. Los cambios y bajas del plan dejan intactos los movimientos. Para rectificar usa «Corregir movimiento» en el historial. La inversión afecta al registro completo y conserva el original. Después puedes confirmar las cantidades correctas. Si una entrada ya se consumió y no se puede invertir completa, registra un ajuste manual por la diferencia.

Cada confirmación queda en el dispositivo y se sincroniza al recuperar conexión. Si otra persona ya registró la misma comida o cambió el saldo, revisa los movimientos rechazados antes de repetir la operación. Importar un respaldo crea copias independientes, incluidos el historial y los mínimos.

## Mi recetario

En la tarjeta de un plato, abre «Cambiar categorías» y marca todas las que correspondan. Cada cambio se guarda en el dispositivo y se sincroniza al recuperar conexión. Para sustituir la única categoría, marca primero la nueva. Si quitas la categoría del filtro activo, la tarjeta desaparece de esa vista. Los acompañamientos se gestionan por separado.

«Descargar recetario PDF» incluye todas las recetas guardadas, incluso los borradores y los acompañamientos ocultos por los filtros. El índice y las opciones de acompañamiento enlazan a sus fichas. Las referencias de página también sirven en papel. El archivo se genera en el dispositivo y queda en tus descargas.
