# Compras, PDF y cuenta

Capturas de Chrome 159 con datos sintéticos. Las vistas de compras usan una quincena sin conexión. Se comprobó el ancho de la página, el contenedor y los diálogos en cada tamaño.

| Vista | Móvil compacto | Móvil | Tablet oscura | Escritorio |
| --- | --- | --- | --- | --- |
| Compras | [320 px](f6-compras-320.png) | [390 px](f6-compras-390.png) | [768 px](f6-compras-768.png) | [1440 px](f6-compras-1440.png) |
| PDF | [320 px](f6-pdf-320.png) | [390 px](f6-pdf-390.png) | [768 px](f6-pdf-768.png) | [1440 px](f6-pdf-1440.png) |
| Perfil | [320 px](f6-perfil-320.png) | [390 px](f6-perfil-390.png) | [768 px](f6-perfil-768.png) | [1440 px](f6-perfil-1440.png) |
| Respaldo | [320 px](f6-respaldo-320.png) | [390 px](f6-respaldo-390.png) | [768 px](f6-respaldo-768.png) | [1440 px](f6-respaldo-1440.png) |
| Cocina | [320 px](f6-cocina-320.png) | [390 px](f6-cocina-390.png) | [768 px](f6-cocina-768.png) | [1440 px](f6-cocina-1440.png) |

## Sincronización y cocina compartida

- [Actualización disponible](actualizar.png) con una operación local pendiente y el servidor temporalmente indisponible.
- [Comparar compras](conflicto.png) tras registrar 120 g sin conexión y 160 g en otro perfil.
- Miembros en [móvil](miembros-390.png) y [escritorio oscuro](miembros-1366.png). Confirmación de salida en [móvil](salida-390.png) y [escritorio oscuro](salida-1366.png).

## Reproducción

Usar el build de producción con Chrome y la base de pruebas local aislada. El servidor visual simula la cuenta. Las pruebas de conflictos y de cocina usan PostgreSQL y dos perfiles. La captura del aviso de actualización usa un servidor de prueba que sirve dos revisiones del worker.

```sh
MISE_SHOPPING_SHOTS=/tmp/mise-capturas node apps/web/test/visual.mjs
MISE_SHOPPING_SHOTS=/tmp/mise-capturas node --test --test-concurrency=1 apps/web/test/{offline,shopping-conflict.test}.mjs
MISE_SHOTS=/tmp/mise-cocina node --test apps/web/test/kitchen-sharing.mjs
```
