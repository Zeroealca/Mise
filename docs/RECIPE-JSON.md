# Crear una receta desde texto o JSON

En **Recetas → Nueva receta → Importar receta JSON**, pega un objeto o abre un archivo UTF-8. Esta opción solo aparece con el formulario nuevo vacío. Revisa los campos, corrige o quita líneas y pulsa **Añadir al borrador**. Después puedes seguir editando y pulsar **Guardar receta**. Cancelar la vista previa deja intactos el formulario y el catálogo.

En General y en cada sección, **Pegar ingredientes** y **Pegar pasos** añaden líneas al final. Usa una línea por elemento. Se quitan viñetas y números de paso como «1.», «2)» o «Paso 3:». Se admiten «200g de harina», «1 ½ tazas de leche», «0,5 L de agua», «2 huevos» y «Sal al gusto». Una cifra seguida de un nombre se interpreta como unidades. Revisa especialmente las medidas poco habituales. Si falta la cantidad o la línea queda pendiente, corrige el nombre y la medida o conserva el borrador.

El catálogo compara nombres ignorando mayúsculas y espacios sobrantes. Puedes editar el nombre para vincularlo con una entrada existente. Al confirmar, las altas del catálogo se guardan individualmente aunque después canceles la receta o falle otra alta. Todo funciona sin conexión.

## Ejemplo para copiar

```json
{
  "name": "Arroz con salsa de limón",
  "categories": ["LUNCH", "DINNER"],
  "portions": 2,
  "calories": null,
  "ingredients": [
    {"name": "Arroz", "quantity": "150", "unit": "g"},
    {"name": "Agua", "quantity": "300", "unit": "ml"},
    {"name": "Sal", "quantity": null, "unit": "taste"}
  ],
  "steps": ["Cocer el arroz con el agua y la sal."],
  "sections": [
    {
      "name": "Salsa",
      "ingredients": [
        {"name": "Limón", "quantity": "1/2", "unit": "unit", "note": "Solo el jugo"},
        {"name": "Aceite de oliva", "quantity": null, "unit": "pending"}
      ],
      "steps": ["Mezclar el jugo con el aceite.", "Aliñar el arroz."]
    }
  ]
}
```

## Instrucción para ChatGPT

Copia el ejemplo y el siguiente texto junto con tu receta. Mise procesa el resultado localmente sin conectarse a ChatGPT.

> Devuelve solo un objeto JSON válido con la estructura del ejemplo, sin Markdown, identificadores ni campos adicionales. Usa name (1 a 120 caracteres), categories (una o más sin repetir entre BREAKFAST para desayuno, LUNCH para almuerzo y DINNER para merienda) y portions (entero positivo). Si faltan esos datos, pregúntame. calories es opcional, entero desde cero por persona o null. No inventes cantidades ni calorías.
>
> ingredients y steps de la raíz corresponden a General. sections es una lista opcional de objetos con name, ingredients y steps, sin anidación adicional. Omite las listas vacías si quieres. Conserva el orden y escribe cada paso como texto sin numerar de hasta 2000 caracteres.
>
> Cada ingrediente lleva name, quantity, unit y opcionalmente note de hasta 300 caracteres. Usa quantity como texto positivo entero, decimal o fracción simple, por ejemplo "3/2". Usa g, kg, ml, l, unit (unidad), tsp (cucharadita), tbsp (cucharada), cup (taza), clove (diente) o pinch (pizca). Solo si dice al gusto usa unit "taste" y quantity null. Para medidas ausentes o dudosas usa unit "pending", quantity null y conserva los detalles en note.

## Encabezados y revisión del catálogo

Guarda el título solo en `sections[].name`. Al pegar texto, crea primero la sección y pega dentro únicamente sus ingredientes. Cada línea sin medida puede interpretarse como ingrediente pendiente. La vista previa bloquea esos nombres terminados en dos puntos y pide confirmación ante títulos coincidentes o con marcas de encabezado. Un título sin marcas y sin sección correspondiente puede pasar inadvertido.

Para revisar datos anteriores, exporta un respaldo JSON y comprueba las operaciones pendientes en cada dispositivo. En Ingredientes abre «Revisar posible encabezado» y consulta «En recetas». La coincidencia es una pista. Un ingrediente legítimo puede llamarse igual que una sección. No hay evidencia de procedencia suficiente para decidir automáticamente.

Si confirmas un error, abre cada receta afectada. Crea el bloque si falta, mueve las líneas y pasos que correspondan y quita únicamente la línea espuria. Guarda y verifica la sincronización antes de considerar la baja individual del registro sin usos. Puedes conservarlo. No modifiques planes históricos ni restaures todo el respaldo para corregir una línea, ya que la importación crea copias.

## Acompañamientos

Añade `"isSide": true` a una receta para importarla como acompañamiento. Una vez guardada, puedes referenciarla en un plato mediante `"sides": ["Arroz al limón"]`. Cada nombre debe identificar un solo acompañamiento guardado en la cocina. Se ignoran mayúsculas y diferencias de espacios. No incluyas los ingredientes, pasos ni las calorías de un acompañamiento por segunda vez en el plato. No se admiten vínculos anidados.

Los nombres de ingredientes fusionados resuelven al principal. En el respaldo de cocina se conservan las identidades originales y al importar se reasignan los UUID de toda la copia, incluidos los vínculos.
