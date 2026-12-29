# KB Chat — frontend + backend, MongoDB Atlas

SaaS de atención al cliente multi-tenant con un único almacén persistente: MongoDB Atlas.

**Dos aplicaciones desplegables, un repositorio:** el frontend muestra la landing comercial, las páginas y chats de cada empresa, y el panel de operadores. El backend sirve REST, Socket.IO y tareas de notificación. No necesita Docker, Redis, almacenamiento externo de archivos ni procesos de base de datos locales.

> Estado: código fuente inicial. La instalación y ejecución completas no están verificadas: el registro de npm no fue accesible desde la máquina de creación y todavía no se proporcionó una URL de Atlas. Consultar VALIDATION.md.

## 1. Ejecutar localmente

Requisitos: Node.js 22 LTS y pnpm 10.15.1. Crear un cluster de Atlas, un usuario de base de datos con acceso únicamente al proyecto, permitir la IP de la máquina que ejecuta el backend y obtener la URI de conexión. No usar credenciales reales directamente en el código ni compartirlas en texto.

En la raíz del repositorio:

```bash
corepack enable
corepack prepare pnpm@10.15.1 --activate
cp .env.example .env
# Generar el secreto JWT:
openssl rand -hex 32
```

Editar **.env** con la URI real de Atlas y el secreto generado:

```dotenv
MONGO_URI=mongodb+srv://USUARIO:CONTRASENA@TU-CLUSTER.mongodb.net/kbchat?retryWrites=true&w=majority
JWT_SECRET=TU_SECRETO_ALEATORIO
```

El nombre de la base es parte de la URI (por ejemplo, kbchat). El backend crea los índices necesarios al arrancar. MongoDB Atlas debe admitir transacciones de replica set, usadas para mensajes y recibos. No se requiere otra URL de base de datos. El resto de variables de desarrollo se encuentran preconfiguradas en .env.example.

```bash
pnpm install
pnpm seed
pnpm dev
```

O en dos terminales, si preferís separar los procesos:

```bash
pnpm dev:backend
pnpm dev:frontend
```

| Aplicación                      | URL local                         |
| ------------------------------- | --------------------------------- |
| Perfil público del tenant demo  | http://localhost:5173/            |
| Chat del tenant demo            | http://localhost:5173/app         |
| Panel de operadores (CRM)       | http://localhost:5173/app/admin   |
| Web comercial                   | http://localhost:5173/marketing   |
| Salud del backend               | http://localhost:4000/api/health  |

Credenciales del **seed de desarrollo**:

- Empresa: demo
- Owner: owner@demo.kb
- Operadores: lucia@demo.kb, mateo@demo.kb
- Contraseña: DemoPass2026!

No usar esas credenciales ni ejecutar el seed de demo contra una base de producción. El seed es idempotente.

Para comprobar el circuito, iniciar sesión como operador en el panel, abrir el chat público en otra pestaña, identificarse y enviar un mensaje. El operador debe verlo y poder responder. Probar también identificación después de recargar, adjuntos, asignación, etiquetas, notas privadas y cierre/reapertura.

## 2. Estructura

```text
apps/
  backend/        NestJS, REST, WebSockets, Mongoose, MongoDB Atlas
  frontend/       React, Vite, Router, Zustand, TanStack Query
    src/
      dashboard/  Panel privado
      customer/   Landing y chat público
      marketing/  Web comercial
packages/
  shared-types/   DTO y eventos
  validations/    Contratos de entrada (Zod)
  ui/             Componentes y cliente API compartidos
  config/         Configuración compartida (reservado)
```

El monorepo permite instalar y mantener versiones desde un solo lugar, pero **solo tiene dos apps**, cada una con su build y despliegue independiente. Los paquetes internos evitan duplicar contratos, validaciones e interfaz.

## 3. Arquitectura simplificada

### Datos, privacidad y autenticación

MongoDB Atlas contiene tenants, operadores, clientes, conversaciones, mensajes, notas, sesiones, auditoría, metadata de archivos, suscripciones y trabajos de notificación. Los binarios también se guardan en Atlas mediante GridFS.

La identidad del operador viene de una sesión JWT verificada en el backend. La del visitante usa una sesión segura persistente por tenant sin registro obligatorio. Cookies HttpOnly de acceso y refresh separadas por superficie; las del visitante llevan el slug para que visitar una segunda empresa no pierda la sesión de la primera. El backend nunca acepta tenantId del frontend como autoridad: verifica el actor contra MongoDB y valida los recursos por tenant. Notas internas y configuración privada no llegan al visitante.

El login del CRM solicita email y contraseña (sin slug). Cada email normalizado debe pertenecer a un solo usuario de una empresa; se reserva globalmente al crear usuarios y al iniciar sesión con cuentas anteriores. Si existieran cuentas antiguas con el mismo email en distintas empresas, ese login se rechaza hasta que se corrija la ambigüedad, sin modificar ni fusionar cuentas. Las sesiones de staff se renuevan hasta 24 horas de inactividad en navegador o 90 días en la PWA instalada; las del visitante conservan 30 días. Los JWT de acceso siguen durando 15 minutos, con renovación automática y rotación atómica del refresh en MongoDB. Al abrir la PWA se amplía una sesión existente al modo instalado; si una PWA y el navegador comparten las mismas cookies, comparten esa sesión persistente. Cerrar sesión o eliminar las cookies requiere volver a iniciar sesión.

Contraseñas con bcrypt, access tokens cortos, refresh tokens aleatorios hasheados y rotados, permisos owner/admin/agent, CORS y control de origen, rate limiting y registro de acciones administrativas.

### Tiempo real, presencia y asignaciones

Socket.IO conserva sus rooms de tenant/cliente/operador. El servidor persiste y actualiza el mensaje dentro de una transacción, recién después emite mensaje/ACK. El índice único actor/conversación/clientMessageId protege reintentos. Se conserva historial, lectura/entrega, escritura y reconexión.

**El backend está diseñado para UNA instancia de Node.js en esta primera versión.** Presencia online, conversaciones actualmente visualizadas y límites de frecuencia son datos efímeros en memoria, no se escriben en Atlas por cada heartbeat. Se reconstruyen con las reconexiones del navegador; no se pierden mensajes ni datos de negocio si reinicia el proceso. El limitador tiene un tamaño máximo y elimina ventanas vencidas.

Asignación manual o automática a operadores disponibles en línea, con menor carga activa. Los datos y los estados de negocio siempre están persistidos en MongoDB.

La capacidad de 1000 conexiones es un objetivo: debe medirse. Si luego hacen falta varias réplicas, se requerirá un adaptador de Socket.IO compatible con MongoDB y presencia/rate limits distribuidos. No levantar varias réplicas ahora: los eventos y el estado efímero no se comparten entre procesos.

### Archivos: GridFS

No se requiere R2 ni S3. La aplicación sube archivos a través de una ruta autenticada al backend, que transmite el contenido a GridFS en Atlas. Comprueba el tenant y la conversación, tamaño, extensión y cabecera del formato; limita el tamaño declarado y real y la cantidad de subidas concurrentes. La descarga se realiza mediante un endpoint privado que comprueba la pertenencia del adjunto al mensaje y conversación. Los archivos se sirven como attachment.

El límite por archivo es 20 MiB, reducible con MAX_UPLOAD_BYTES. Formatos JPEG, PNG, WebP, GIF, PDF y TXT. GridFS divide los binarios en chunks y evita el límite de tamaño de un documento único de MongoDB. Conviene controlar el almacenamiento, transferencia y retención del cluster: actualmente no hay antivirus ni limpieza programada de adjuntos huérfanos ante caídas abruptas. Si el volumen de archivos se vuelve muy grande, se podría evaluar almacenamiento de objetos en otra etapa.

### Notificaciones

Opcional: Web Push con VAPID y service worker, sin servicios de cola externos. Generar claves con:

```bash
pnpm --filter @kb/backend exec web-push generate-vapid-keys
```

Configurar VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT. Un worker en el backend toma trabajos persistidos en una colección MongoDB usando un lease atómico, los procesa asíncronamente y reintenta hasta tres veces con backoff; los trabajos vencen por TTL. Es entrega al menos una vez (puede repetirse una notificación ante interrupciones; el browser agrupa por conversación). Evita notificar a destinatarios que tienen esa conversación abierta y enfocada. No usa otro motor de colas.

Los mensajes funcionan aunque las notificaciones Web Push no estén configuradas. Nunca se simula una entrega.

### PWA del administrador (KBchat)

La instalación está disponible únicamente en el CRM (`/app/admin`), con manifest `/admin.webmanifest`, iconos propios y service worker `/admin-sw.js` limitado a `/app/admin`. La página pública y el chat de clientes no anuncian el manifest. El CRM instalado tiene las mismas funciones que la web y las notificaciones abren directamente la conversación. No se almacenan conversaciones ni datos privados en la caché del service worker; sin internet se muestra una pantalla de reconexión.

Para impedir avisos duplicados después de una actualización, el backend envía notificaciones del CRM únicamente a las suscripciones del canal `admin-pwa`. Al abrir el panel con notificaciones ya activadas se migra la suscripción del worker actual y se retira, para ese usuario, la del worker antiguo si existe en el mismo navegador. Después de desplegar esta actualización, abrir KBchat una vez en cada dispositivo con notificaciones habilitadas; si el panel indica «Activar notificaciones», activarlas nuevamente. La cola usa un identificador único por mensaje persistido y conserva los endpoints que ya recibieron el aviso para no reenviarles durante un reintento. Como con cualquier entrega Web Push, una interrupción entre la aceptación por el proveedor y la confirmación en MongoDB aún puede causar un reintento excepcional.

En Android/Chrome, usar «Instalar KBchat» (o el menú del navegador). En iPhone/iPad con iOS 16.4 o posterior, abrir el CRM en Safari, Compartir → Agregar a pantalla de inicio, y luego abrir KBchat desde el icono. Desde el menú del CRM, tocar «Activar notificaciones» para aceptar el permiso. El estado se comprueba contra la suscripción guardada en MongoDB y se desactiva en ese dispositivo al cerrar sesión. El backend debe estar disponible y tener las tres variables VAPID configuradas; generar una sola vez las claves con el comando anterior y guardarlas **solo en el backend**. No rotar las claves sin necesidad, porque invalidaría las suscripciones existentes.

Para móviles, los campos de texto usan un tamaño mínimo de 16 px para evitar el zoom automático al enfocar y el chat/CRM se adaptan al espacio visible cuando aparece el teclado. Se conserva el zoom manual de accesibilidad y el diseño de escritorio.

## 4. Despliegue sin Docker

### Backend: Node.js nativo

Puede ejecutarse como servicio Node en un hosting que admita procesos permanentes y WebSockets, o en un VPS con systemd/PM2 y un reverse proxy HTTPS. No desplegar la API como función serverless de corta duración.

Build desde la raíz:

```bash
pnpm install
pnpm build:backend
pnpm start:backend
```

Configurar Node 22, una única instancia y reinicio automático, health check /api/health, WebSocket Upgrade y HTTPS. Usar las variables de entorno en el proveedor, nunca pegar secretos en el frontend. Ejemplo para producción:

```dotenv
NODE_ENV=production
PORT=4000
MONGO_URI=mongodb+srv://...
JWT_SECRET=...
ROOT_DOMAIN=ejemplo.com
DASHBOARD_ORIGIN=https://ejemplo.com
CUSTOMER_ORIGIN=https://ejemplo.com
ALLOWED_ORIGINS=https://ejemplo.com
DEFAULT_TENANT=demo
CROSS_SITE_COOKIES=false
TRUST_PROXY_HOPS=1
```

TRUST_PROXY_HOPS depende del proxy real; no confiar en cabeceras reenviadas desde Internet directamente. Permitir acceso en Atlas exclusivamente desde el backend y máquinas administrativas autorizadas. No publicar el URI en ninguna variable VITE_*.

### Frontend: hosting estático (por ejemplo Vercel)

```bash
pnpm build:frontend
# Resultado: apps/frontend/dist
```

Crear **un solo proyecto** frontend. Si se selecciona apps/frontend como Root Directory, permitir acceso a los packages del monorepo. Configurar:

```dotenv
VITE_API_URL=https://api.ejemplo.com
VITE_ROOT_DOMAIN=ejemplo.com
VITE_DEFAULT_TENANT=demo
VITE_DASHBOARD_URL=/app/admin
```

El mismo frontend sirve el perfil principal en `/`, el chat en `/app` y el CRM en `/app/admin`. La web comercial queda en `/marketing`. Los enlaces antiguos `/t/demo` y `/t/demo/chat` redirigen a las nuevas rutas; los demás tenants conservan `/t/<slug>` y `/t/<slug>/chat`. Los subdominios dedicados siguen disponibles si se configuran sus orígenes correctamente.

| Host | Servicio |
| --- | --- |
| ejemplo.com | Frontend (perfil, chat y CRM) |
| api.ejemplo.com | Backend Node |

Usar un dominio registrable común para las sesiones seguras. Para un frontend estático, configurar un rewrite `/*` a `/index.html` (no redirect).

#### Render con URLs onrender.com

En Render mantener Root Directory vacío para ambos servicios, y el frontend como Static Site con publish directory `apps/frontend/dist`. Configurar `VITE_ROOT_DOMAIN=localhost`, `VITE_DEFAULT_TENANT=demo`, `VITE_DASHBOARD_URL=/app/admin` y `VITE_API_URL` con la URL HTTPS del backend (sin `/api`). En el backend usar `ROOT_DOMAIN=localhost`, `DEFAULT_TENANT=demo` y poner la URL HTTPS exacta del frontend como `DASHBOARD_ORIGIN`, `CUSTOMER_ORIGIN` y `ALLOWED_ORIGINS`. Para dominios Render separados, activar `CROSS_SITE_COOKIES=true`: usa cookies Secure, HttpOnly y Partitioned, requiere navegador compatible con CHIPS. En un dominio propio común mantener `false`. No usar `onrender.com` como dominio wildcard de CORS.

Si `/app/admin` o `/app` muestran un error de sesión, comprobar en Network (herramientas de desarrollo del navegador) cuál solicitud falló. `POST /api/auth/session` debe devolver HTTP 200 con `{"session":null}` al entrar sin autenticación. `POST /api/auth/login` devuelve 401 si el email y contraseña no corresponden a una cuenta activa y única. Si el login devuelve 201 pero la comprobación posterior devuelve sesión nula, verificar `NODE_ENV=production`, `CROSS_SITE_COOKIES=true`, los orígenes exactos y la aceptación de cookies por el navegador. Desplegar el frontend y el backend de la misma versión; `/api/auth/me` y las rutas privadas continúan exigiendo autenticación.

#### Edición del perfil

Entrar como owner/admin a `/app/admin/settings`. Se pueden cambiar nombre, alias, textos, contacto, Telegram, logo, portada, avatar y hasta 9 fotos de galería con descripción. Las cargas JPG, PNG, WebP o AVIF de hasta 15 MB se redimensionan y convierten a JPEG (160 KB por imagen como máximo) en el navegador. MongoDB conserva las imágenes Base64 dentro de la configuración de la empresa; el backend verifica el formato, tamaño real y dimensiones. Guardar cambios para publicar. Los enlaces HTTPS existentes continúan siendo compatibles.

### Primer tenant de producción

En terminal autorizada del backend y con variables de producción cargadas:

```bash
SEED_TENANT=miempresa \
SEED_TENANT_NAME="Mi Empresa" \
SEED_OWNER_EMAIL=admin@miempresa.com \
SEED_OWNER_PASSWORD='CONTRASENA-LARGA-UNICA' \
pnpm seed
```

No hay alta pública autónoma ni facturación SaaS todavía. Desde el dashboard, el owner puede personalizar la página y crear operadores.

## 5. Tests y verificación

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Los tests unitarios no necesitan Atlas. Los tests de integración necesitan una base **separada** llamada kbchat_integration (incluir ese nombre en la URI; no usar producción).

```bash
MONGO_URI='mongodb+srv://.../kbchat_integration?retryWrites=true&w=majority' \
RUN_INTEGRATION=1 \
pnpm --filter @kb/backend test:integration
```

La suite cubre aislamiento de tenant, permisos, mensajes persistidos, ACK/idempotencia, lectura y asignación. Para CI, el secret MONGO_TEST_URI permite activar la integración sin instalar una base local.

Para E2E usar un cluster/base de prueba con el seed demo, configurar MONGO_URI y JWT_SECRET en .env o variables de ejecución, y ejecutar:

```bash
pnpm seed
pnpm exec playwright install chromium
pnpm test:e2e
```

La prueba abre las dos superficies reales, envía mensajes, recarga historial, verifica notas privadas y adjunta un TXT por GridFS. No ejecutar sobre datos de producción.

Carga: usar una base separada kbchat_load, iniciar el backend apuntando a esa URI y, en otra terminal con la misma URI/secret, ejecutar LOAD_CLIENTS=1000 pnpm load. El script mide confirmaciones, recepción y reconexiones de cinco tenants; no es un resultado de capacidad por adelantado.

## 6. Antes de producción

Instalar dependencias y generar pnpm-lock.yaml, verificar lint/typecheck/build, tests de integración y de navegador, adjuntos y push reales, y medir latencia y memoria. Hacer revisión de seguridad, backups y restauración de Atlas, retención/limpieza de archivos y auditoría, configuración TLS, observabilidad y rotación de claves.

La simplificación permite empezar con menos servicios. Si la carga crece, migrar la coordinación efímera a un mecanismo distribuido sobre Atlas, evaluar una cola de notificaciones más robusta y separar almacenamiento de adjuntos solo si las métricas lo justifican.
