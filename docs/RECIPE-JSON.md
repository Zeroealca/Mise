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
