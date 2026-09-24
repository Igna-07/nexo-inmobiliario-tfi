# RENTA · Puesta en producción

Guía para el piloto con una inmobiliaria. Todo lo que dice acá está probado en
desarrollo contra PostgreSQL 18, salvo lo marcado **(sin probar)**.

---

## Qué hace falta

| Pieza | Recomendado | Por qué |
|---|---|---|
| Servidor | DigitalOcean App Platform (o un Droplet con Docker) | Ya lo usaste para RapiElectro |
| Base | PostgreSQL 16+ administrado (DigitalOcean Managed Postgres) | Respaldos automáticos diarios y recuperación a un momento dado |
| Dominio | `app.<tu-dominio>` con HTTPS | Mercado Pago y WhatsApp exigen HTTPS para los webhooks |
| Cron | El cron de la plataforma, o cron-job.org | Dispara la corrida diaria |

## Variables de entorno

| Variable | Obligatoria | Qué es |
|---|---|---|
| `DATABASE_URL` | sí | `postgresql://usuario:clave@host:puerto/renta?sslmode=require` en producción |
| `AUTH_SECRET` | sí | `openssl rand -base64 32`. Cambiarlo cierra todas las sesiones |
| `ENCRYPTION_KEY` | sí | `openssl rand -base64 32`. **Si se pierde, hay que recargar todas las credenciales de integraciones.** Guardarla en un gestor de contraseñas |
| `CRON_SECRET` | sí | `openssl rand -base64 32`. Sin esto, `/api/cron/daily` queda apagado |
| `APP_URL` | **sí** | `https://app.<tu-dominio>`. Todos los links (emails, retorno de Mercado Pago, calendario, webhooks) salen de acá y nunca del encabezado Host: sin `APP_URL`, esas funciones se niegan a armar links en producción |
| `SIGNUP_CODE` | no | Código de invitación para que una inmobiliaria se dé de alta sola en `/registro`. Vacío = registro cerrado (alta por `scripts/ops/create-org.ts`) |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_URL` | sí en contenedores | Fotos de las publicaciones en DigitalOcean Spaces (o S3/R2). Sin esto se guardan en el disco del contenedor y **se pierden en cada despliegue** |

## Primera puesta en marcha

```bash
# 1. Crear la base vacía y aplicar las migraciones (desde tu máquina o CI)
DATABASE_URL="postgresql://..." npx prisma migrate deploy

# 2. Cargar la serie de índices del BCRA (necesita salida a internet)
DATABASE_URL="postgresql://..." npm run indices:import

# 3. Dar de alta la inmobiliaria del piloto (imprime la contraseña temporal UNA vez)
DATABASE_URL="postgresql://..." npx tsx scripts/ops/create-org.ts \
  --name "Inmobiliaria Sur" --slug inmobiliaria-sur \
  --admin-email duena@inmobiliariasur.com.ar --admin-name "Laura Paz" \
  --cuit 30-12345678-9 --phone "+54 11 5555-0000" --city "Ciudad Autonoma de Buenos Aires"

# 4. Construir y correr la aplicación
docker build -t renta .
docker run -p 3000:3000 --env-file .env.production renta
```

En App Platform, el paso 4 es conectar el repositorio: detecta el `Dockerfile`
solo. Health check: `GET /api/health` (consulta la base; 503 si no llega).

**Nunca correr `npm run db:seed` en producción:** borra todas las tablas para
cargar la demo.

## Corrida diaria

Todos los días a las 9:00 de Argentina (12:00 UTC), que es cuando abre la
franja de envío de los avisos: a esa hora salen en la misma corrida.

```
GET https://app.<tu-dominio>/api/cron/daily
Authorization: Bearer <CRON_SECRET>
```

Actualiza índices, recalcula mora, evalúa las reglas de aviso y despacha la
cola de mensajes. Responde 200 si todo salió bien y 500 si algún paso falló
(el detalle viene en el cuerpo).

## Respaldos

- **Base administrada**: activar los respaldos diarios y la recuperación a un
  momento dado desde el panel del proveedor. Es la primera línea.
- **Segunda copia, fuera del proveedor**: `scripts/ops/backup.sh` con `pg_dump`
  en formato custom, conserva 14 días:

  ```
  0 3 * * *  DATABASE_URL=... BACKUP_DIR=/var/backups/renta /app/scripts/ops/backup.sh
  ```

- **Probar la restauración una vez por mes** (un respaldo que nunca se
  restauró no está probado):

  ```bash
  createdb renta_restore
  pg_restore --no-owner -d renta_restore backups/renta-AAAAMMDD-HHMMSS.dump
  psql -d renta_restore -c 'SELECT count(*) FROM "Payment";'
  dropdb renta_restore
  ```

  Probado en desarrollo: la copia restaurada coincide exacto (cobros, asientos
  y publicaciones).

## Integraciones (se cargan desde Configuración > Integraciones)

| Integración | URL del webhook a registrar en el proveedor |
|---|---|
| WhatsApp (Meta) | `https://app.<tu-dominio>/api/webhooks/whatsapp` |
| Mercado Pago | `https://app.<tu-dominio>/api/webhooks/mercadopago/<slug>` |
| Email (Resend) | No usa webhook. Verificar el dominio del remitente en Resend (registros DNS) y crear una API key de solo envío |

Mercado Pago **(sin probar contra la API real)**: firma, idempotencia y
caminos de error están probados; falta un pago de prueba de punta a punta con
credenciales de prueba. Es lo primero a hacer al cargar las credenciales.

## Actualizar a una versión nueva

1. `DATABASE_URL=... npx prisma migrate deploy` (las migraciones van ANTES de la
   imagen nueva, y no al arrancar: dos réplicas arrancando a la vez competirían
   por la misma migración).
2. Desplegar la imagen nueva.
3. `GET /api/health` → `{"ok":true}`.

## Pendiente conocido

- La imagen de Docker **(sin probar)**: en esta máquina no hay Docker. El build
  autónomo que usa (`.next/standalone`) sí está probado: arranca y sirve el
  panel, el sitio público y el health check contra PostgreSQL.
- La subida de fotos a Spaces/S3 **(sin probar contra el servicio real)**: la
  firma está probada como función y la subida a disco local de punta a punta.
- El email **(sin probar con una cuenta real de Resend)**: el camino completo
  (cola, pedido a la API de Resend, clasificación de errores) está probado
  contra la API real con una clave inválida, que responde 401 como corresponde.
  Falta un envío real con el dominio verificado.
- En una máquina con antivirus que inspecciona HTTPS (Avast), Node no confía en
  su certificado: arrancar el servidor con `NODE_USE_SYSTEM_CA=1`. En el
  servidor de producción no hace falta.
