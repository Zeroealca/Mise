# Mise — instrucciones para agentes
- Lee docs/PRODUCT.md, docs/ARCHITECTURE.md y docs/ROADMAP.md antes de implementar. Respeta AGENTS.md específicos de cada aplicación.
- Usa TypeScript estricto, pnpm workspaces, módulos por dominio, contratos Zod compartidos. No añadas dependencias sin justificar.
- Offline-first es obligatorio: IndexedDB es la fuente inmediata de la UI; toda mutación local y su outbox se escriben en una misma transacción. No bloquear la UI por red.
- El servidor valida identidad, pertenencia al workspace, permisos, versiones e idempotencia. Nunca confiar en identificadores de usuario enviados por el cliente.
- No introducir Supabase, Resend, SSR, WebSockets ni IA. No almacenar PDF en servidor. No implementar V2 sin aprobación.
- No guardar secretos ni tokens en logs; usar .env.example sin valores reales. No ejecutar migraciones destructivas ni despliegues sin autorización.
- Interfaz en español, código y nombres técnicos en inglés. Accesibilidad, mobile-first y modo claro/oscuro.
- Antes de cada fase: inspeccionar repositorio, indicar plan y supuestos. Después: ejecutar lint, typecheck y pruebas pertinentes; informar resultados reales, pendientes y riesgos. Actualizar ROADMAP con evidencia; no marcar tareas no verificadas.
- Usar skills de .agents/skills según el módulo. Si una herramienta o versión no está disponible, informar y no inventar resultados.
