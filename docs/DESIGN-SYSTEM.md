# Mise · Sistema de diseño F6.1

El contenido central es la comida. La fecha y el momento del día usan terracota. El verde identifica las acciones y la navegación. La marca conserva el cuenco, Mise y «Todo en su lugar». En el encabezado estrecho se muestra solo la marca con el cuenco. No se necesitan fotos, iconos de terceros ni conexión para representar las pantallas.

## Color y estados

[styles.css](../apps/web/src/styles.css) amplía Tailwind 4 mediante @theme y variables de :root. Los pares se resuelven mediante color-scheme y light-dark(). En navegadores sin light-dark() se conservan los colores claros de respaldo. Los componentes heredan las variables. La impresión mantiene su hoja A4.

| Variable | Claro | Oscuro |
| --- | --- | --- |
| --background | #F7F8F3 | #151D18 |
| --surface | #FFFFFF | #232F27 |
| --surface-elevated | #FFFFFF | #2A382E |
| --foreground | #243B2D | #EAF1E8 |
| --muted-foreground | #52665A | #ACBFAF |
| --primary | #315D45 | #A7CEAB |
| --primary-foreground | #FFFFFF | #15291B |
| --secondary | #E4EDDF | #314538 |
| --accent | #98462E | #E8A080 |
| --border | #D6E1D4 | #3E5344 |
| --input | #748475 | #829887 |
| --focus-ring | #A34B30 | #FFB391 |
| --success | #206644 | #9CDBB6 |
| --warning | #84550A | #F8CA79 |
| --destructive | #A12832 | #FFACAE |
| --destructive-foreground | #FFFFFF | #401116 |

Se oscureció el terracota de referencia para texto pequeño. La salvia clara se usa como fondo suave. Los bordes de campos son más marcados que los separadores. La nube con marca de comprobación indica sincronización completada. Los problemas llevan texto. Los errores de formulario usan alertas y cerrar sesión se presenta como acción de bajo énfasis.

Contrastes calculados con luminancia relativa sRGB, en orden claro y oscuro. Texto del botón principal 7,55 y 8,84 a 1. Acento sobre crema o superficie oscura 6,05 y 6,48. Contorno de campo sobre superficie 3,96 y 4,50. Foco sobre crema o superficie oscura 5,46 y 8,03. Es una muestra, queda pendiente la evaluación completa WCAG 2.2 AA.

## Tipografía y medidas

- Lora variable 400–700 para títulos y nombres destacados. Inter variable 100–900 para lectura, cantidades y controles. Solo estilo normal y subconjunto latino con caracteres españoles. WOFF2 locales, font-display swap, alternativas Georgia y system-ui. Los archivos sin modificar proceden de @fontsource-variable/lora 5.3.1 e inter 5.3.2. [Licencia de Lora](../apps/web/src/fonts/lora-LICENSE.txt) y [licencia de Inter](../apps/web/src/fonts/inter-LICENSE.txt), SIL OFL 1.1.
- Base de 1 rem, metadatos de 0,875–0,9 rem y navegación compacta de 0,8 rem. Títulos de módulo de 1,6 a 2,2 rem, Hoy de 1,8 a 3,25 y platos de 1,25 a 1,55. Permitir que los nombres pasen a la línea siguiente.
- Unidad de 0,25 rem. Separación habitual de 0,5 a 1,5 rem y margen exterior de 1 a 3,5 rem. Radios de 0,8 y 1,35 rem, sombra difusa al 4 %. Transición de fondo de 150 ms, anulada con prefers-reduced-motion.
- Iconos SVG con caja de 24, trazo de 1,7 y color heredado. El texto aporta el nombre accesible. Los momentos del día usan amanecer, sol y luna.

## Componentes y disposición

[AppShell e Icon](../apps/web/src/shell.tsx) reúnen navegación, perfil, estado y preferencias. Hoy usa fichas desplegables de Dish compartidas con Planes. Botones, campos, selectores, casillas, artículos, mensajes y estados de carga aprovechan HTML nativo y la misma capa base. Se mantienen confirmaciones nativas. El perfil usa dialog modal con cierre explícito y Escape. El indicador también abre el perfil. No hay biblioteca de widgets nueva.

- Hasta 64 rem, cuatro destinos inferiores fijos con icono, texto, relleno y aria-current. Se reserva la altura medida de la barra, incluidos los márgenes seguros. El área desplazable usa dvh. Desde 42 rem las acciones pueden ocupar su ancho natural. Las comidas se distribuyen según espacio disponible con un mínimo de 16 rem por columna.
- Desde 64 rem, lateral de 15 rem, marca y navegación persistentes. Perfil al pie con altura suficiente o en la cabecera si la ventana es baja. Contenido general hasta 70 rem. Lectura, compras y formularios hasta 48 rem.
- Controles principales de 46 px como mínimo con tamaño de texto predeterminado. Foco de 3 px separado otros 3. Las acciones repetidas de receta, ingrediente y plato incluyen descripciones contextuales. Probar también con teclado virtual, zoom, lector de pantalla y equipos reales antes de aceptar.

## F6.4 y F6.5 · Compras y cuenta

El selector de plan comparte cabecera con el regreso a Planes. El intervalo, las personas, el filtro y el progreso preceden a las herramientas. El resumen permanece visible al desplazarse desde 42 rem de altura y deja espacio para el foco. Casilla y tachado distinguen los productos comprados. La configuración PDF se expande en la lista y la impresión A4 usa fuentes locales y colores fijos sobre blanco.

Perfil agrupa identidad, cocina, apariencia, sincronización y respaldo. El cierre permanece accesible al desplazarse. Mi cocina ofrece un nivel de regreso por pantalla. Los conflictos muestran las dos versiones antes de las acciones. La confirmación de salida usa los colores destructivos. Ver [capturas de referencia](F6.4-5/README.md).
