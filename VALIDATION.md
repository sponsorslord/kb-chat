# Registro de validación

## Actualización: dos aplicaciones, Atlas, sin Docker

La arquitectura inicial se reemplazó por apps/frontend + apps/backend. Solo se persiste en MongoDB Atlas. Presencia y rate limits en memoria; cola de notificaciones persistida en MongoDB; binarios mediante GridFS. Se eliminaron las dependencias y configuraciones de Redis, BullMQ, AWS SDK/R2 y Docker. Se actualizaron rutas, scripts, README, CI, integración y E2E.

Validado con el compilador TypeScript recuperado de la caché local, sin modificar las dependencias del proyecto:

- 38 archivos TS/TSX y 14 JSON analizados, **0 diagnósticos de sintaxis/transpilación**.
- 26 aserciones sobre el limitador, presencia, separación entre tenants y resolución de rutas: **26/26 pasaron**.
- 5 aserciones de streaming de adjuntos: bytes válidos, contenido incompatible, tamaño real y declarado incorrecto: **5/5 pasaron**.
- Typecheck aislado de rutas y tipos compartidos.
- Sintaxis del service worker verificada.
- Búsqueda de referencias en código/configuración activa: sin dependencias de Redis, R2 o Docker.

Las 12 aserciones de Zod de la versión previa también habían pasado con los contratos reales. No se reemplazan por datos simulados.

## Bloqueos pendientes

La consulta al registro npm volvió a producir ENOTFOUND registry.npmjs.org. No hay lockfile generado ni dependencias completas instaladas. Tampoco se proporcionó una URI real de Atlas. No se ejecutaron el typecheck y el build completos, Vitest con todas las dependencias, integración Atlas/GridFS, navegador Playwright, VAPID, ni la prueba de carga.

Docker dejó de ser requisito y su ausencia ya no bloquea el proyecto.

**No interpretar las verificaciones aisladas como aprobación de producción.** Configurar .env con MONGO_URI y JWT_SECRET, instalar dependencias y ejecutar los pasos de README.md.
