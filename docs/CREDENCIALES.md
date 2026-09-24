# Dónde va cada credencial

Hay **dos lugares**, y la regla es simple:

| Qué | Dónde | Quién lo carga |
|---|---|---|
| Secretos del **servidor** (base de datos, claves de la app, almacenamiento de fotos) | Archivo `.env` en desarrollo; variables de entorno del hosting en producción | Vos, al instalar |
| Credenciales de **cada inmobiliaria** (WhatsApp, Mercado Pago, email, OpenAI, ARCA) | Panel → **Configuración** → Integraciones. Se guardan **cifradas** en la base | El administrador de la inmobiliaria (o vos, entrando como administrador) |

Nunca se escribe una credencial en el código ni en `.env.example` (ese archivo se sube a git: es solo la plantilla).

---

## 1. Servidor: `.env`

Copiá la plantilla y completala:

```bash
cp .env.example .env
```

`.env` está en `.gitignore`: **no se sube nunca**. En producción no hay archivo: los mismos nombres se cargan como variables de entorno en el panel del hosting (DigitalOcean App Platform, Railway, etc.). La lista completa, con cuáles son obligatorias, está en [`DEPLOY.md`](DEPLOY.md).

| Variable | Para qué | Cómo se consigue |
|---|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL | La da el proveedor de la base (o tu PostgreSQL local) |
| `AUTH_SECRET` | Firma las sesiones | `openssl rand -base64 32` |
| `ENCRYPTION_KEY` | Cifra las credenciales de las integraciones | `openssl rand -base64 32`. **No se cambia nunca** una vez en uso: si cambia, hay que volver a cargar todas las integraciones |
| `APP_URL` | URL pública (links de emails, webhooks, vuelta de Mercado Pago) | Tu dominio, ej. `https://app.rentapropiedades.com.ar`. Obligatoria en producción |
| `CRON_SECRET` | Protege la corrida diaria (`/api/cron/daily`) | `openssl rand -base64 32`; el programador de tareas lo manda como `Authorization: Bearer <valor>` |
| `S3_*` | Fotos de publicaciones en DigitalOcean Spaces o S3 (opcional) | Panel del proveedor de almacenamiento |
| `SIGNUP_CODE` | Alta autogestionada de inmobiliarias en `/registro` (vacío = cerrado) | `openssl rand -base64 18` |

---

## 2. Integraciones de la inmobiliaria: Configuración

Entrar como **Administrador** → **Configuración** → sección **Integraciones**. Cada tarjeta tiene sus campos, un botón para probar la conexión y un interruptor para activarla. Los secretos se cifran con `ENCRYPTION_KEY` antes de guardarse; en pantalla nunca se vuelven a mostrar.

### WhatsApp (Cloud API de Meta), la bandeja del equipo y el bot

Se sacan de [Meta for Developers](https://developers.facebook.com) → tu app → WhatsApp → Configuración de la API.

| Campo | Dónde está en Meta |
|---|---|
| ID del número de teléfono (`phoneNumberId`) | WhatsApp → Configuración de la API → "Identificador de número de teléfono" |
| ID de la cuenta de WhatsApp Business | La misma pantalla, "Identificador de la cuenta de WhatsApp Business" |
| Token de acceso | Configuración del negocio → Usuarios del sistema → generar token **permanente** con permisos `whatsapp_business_messaging` y `whatsapp_business_management` |
| Secreto de la app (`appSecret`) | Configuración de la app → Básica → "Clave secreta de la app". **Obligatorio**: sin él, el sistema rechaza todos los mensajes entrantes |
| Token de verificación | Lo inventás vos (una frase larga) y ponés el mismo valor en Meta |

En Meta → WhatsApp → Configuración → **Webhook**:
- URL de devolución de llamada: `https://TU-DOMINIO/api/webhooks/whatsapp`
- Token de verificación: el mismo que cargaste en el panel
- Suscribirse al campo **messages**

> El número que se conecte a la Cloud API es el que usa todo el equipo desde el panel (Conversaciones). Lo que se responda desde un celular con la app de WhatsApp Business no se ve en el sistema.

### Mercado Pago (pago online desde el portal del inquilino)

[Mercado Pago Developers](https://www.mercadopago.com.ar/developers) → Tus integraciones → la aplicación → Credenciales **de producción**.

| Campo | Dónde |
|---|---|
| Access token | Credenciales de producción → Access Token (`APP_USR-...`) |
| Public key (opcional) | Misma pantalla |
| Secreto del webhook | Webhooks → configurar notificaciones → "Clave secreta" |

Webhook: `https://TU-DOMINIO/api/webhooks/mercadopago`, evento **Pagos**.

### Email (Resend)

[resend.com](https://resend.com) → API Keys → crear una con permiso de **solo envío** (`re_...`). El dominio del remitente tiene que estar verificado en Resend → Domains (registros DNS).

### OpenAI (bot de WhatsApp para inquilinos, opcional)

[platform.openai.com](https://platform.openai.com) → API keys. Sin esta integración, todo mensaje entrante va directo al equipo.

### ARCA (factura electrónica, opcional)

CUIT, punto de venta, certificado y clave privada en PEM generados en ARCA para el servicio de facturación. Probar primero en homologación.

---

## Checklist al recibir las credenciales del cliente

1. Servidor: completar `DATABASE_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY`, `APP_URL` y `CRON_SECRET` en el hosting.
2. Correr las migraciones (`npx prisma migrate deploy`) y crear la inmobiliaria (`scripts/ops/create-org.ts`, ver `DEPLOY.md`).
3. Entrar como administrador → Configuración → cargar los datos de la inmobiliaria (CUIT, matrícula, honorarios).
4. Integraciones: WhatsApp → probar → activar. Configurar el webhook en Meta.
5. Mercado Pago y email, igual.
6. Equipo: dar de alta a setters, closers y gerentes (cada uno con su usuario; pueden activar la verificación en dos pasos desde "Mi cuenta").
