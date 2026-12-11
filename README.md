# Renta

CRM para inmobiliarias argentinas: equipo comercial (setters, closers, captadores), bandeja de WhatsApp compartida, sitio web con catálogo, administración de alquileres, consorcios y contabilidad de fondos de terceros.

Next.js 16 · React 19 · Prisma 7 · PostgreSQL · Tailwind 4.

## Arranque en desarrollo

```bash
npm install
cp .env.example .env          # completar DATABASE_URL, AUTH_SECRET y ENCRYPTION_KEY
npm run db:generate           # genera el cliente Prisma al clonar el proyecto
npx prisma migrate deploy     # crea las tablas
npm run indices:import        # descarga ICL y UVA del BCRA
npm run db:seed               # cartera de demostración
npm run dev
```

Abrir http://localhost:3000. Usuarios de demostración (contraseña `demo1234`):

| Usuario | Rol | Qué ve |
|---|---|---|
| `admin@renta.ar` | Administrador (dueño) | Todo, incluida Configuración |
| `gerencia@renta.ar` | Gerente | Todo el equipo en vivo, comercial y administración |
| `lucas@renta.ar`, `valentina@renta.ar`, `tomas@renta.ar` | Agente (setter / closer) | Lo comercial: prospectos, publicaciones, agenda, operaciones, WhatsApp |
| `contable@renta.ar` | Contable | Cobranzas, liquidaciones, consorcios, contabilidad |
| `lucia@mail.com` | Inquilina | Portal del inquilino |
| `alicia@mail.com` | Propietaria | Portal del propietario |

Sitio público de la inmobiliaria: http://localhost:3000/p/renta-propiedades

### Windows (PowerShell)

Necesitás Git, Node.js 22 (22.12 o posterior dentro de la serie 22) o 24, y PostgreSQL local en ejecución. Si PostgreSQL usa un puerto distinto de `5432`, ajustalo en los ejemplos.

1. Cloná el repositorio y copiá la plantilla de configuración.

   ```powershell
   git clone https://github.com/Igna-07/nexo-inmobiliario-tfi.git
   Set-Location nexo-inmobiliario-tfi
   Copy-Item .env.example .env
   ```

2. Creá una base vacía llamada `nexo_tfi` en el PostgreSQL local. En pgAdmin, abrí **Databases → Create → Database**. Si tenés `psql` disponible en PowerShell, también podés usar este comando (te pedirá la contraseña de PostgreSQL).

   ```powershell
   psql -h localhost -p 5432 -U postgres -d postgres -c 'CREATE DATABASE nexo_tfi;'
   ```

3. Editá `.env` y apuntá `DATABASE_URL` a la base de demo. Reemplazá `TU_CONTRASENA` por la contraseña local de PostgreSQL. Si tiene caracteres especiales, codificalos para URL (por ejemplo, `@` como `%40`).

   ```dotenv
   DATABASE_URL="postgresql://postgres:TU_CONTRASENA@localhost:5432/nexo_tfi?sslmode=disable"
   ```

   Generá dos valores distintos con este comando y guardalos en `.env`: el primero en `AUTH_SECRET` y el segundo en `ENCRYPTION_KEY`.

   ```powershell
   node -e "const crypto = require('node:crypto'); for (let i = 0; i < 2; i++) console.log(crypto.randomBytes(32).toString('base64'))"
   ```

4. Instalá las dependencias, aplicá las migraciones y cargá los datos.

   **Ejecutá `db:seed` solo sobre una base local de demo.** El comando borra datos existentes en la base indicada por `DATABASE_URL`. Confirmá que la URL efectiva apunta a `nexo_tfi` en tu equipo. Si ya tenés `DATABASE_URL` definida en PowerShell, esa variable tiene prioridad sobre `.env`.

   ```powershell
   npm.cmd ci
   npm.cmd run db:generate
   npx.cmd prisma migrate deploy
   npm.cmd run indices:import
   npm.cmd run db:seed
   npm.cmd run dev
   ```

   La importación de índices necesita acceso al BCRA. Si un paso falla, resolvelo antes de seguir. Los comandos `npm.cmd` y `npx.cmd` funcionan en PowerShell aunque esté bloqueada la ejecución de los scripts `.ps1` de npm.

### Prueba rápida de la demo

1. Abrí [el estado del servidor](http://localhost:3000/api/health). La respuesta esperada es `{"ok":true}`.
2. Entrá en [el panel](http://localhost:3000/ingresar) como `admin@renta.ar` con `demo1234` y comprobá que se abre el tablero.
3. Abrí [el catálogo público](http://localhost:3000/p/renta-propiedades) y comprobá que aparecen publicaciones. Abrí una ficha.
4. En una ventana privada, entrá en [el portal](http://localhost:3000/ingresar) con `lucia@mail.com` y `demo1234`. Comprobá que se muestran el contrato, el saldo y las cuotas de la inquilina.

## Credenciales

**Dónde va cada clave (servidor, WhatsApp, Mercado Pago, email): [`docs/CREDENCIALES.md`](docs/CREDENCIALES.md).**
Resumen: las del servidor en `.env` (nunca se sube a git); las de cada inmobiliaria en el panel → Configuración → Integraciones (se guardan cifradas).

## Estructura

```
src/
  app/                   PANTALLAS Y RUTAS (Next.js: cada carpeta es una URL)
    (app)/               panel interno: un módulo por carpeta (prospectos, conversaciones, contratos...)
    (portal)/            portal del inquilino y del propietario
    (print)/             comprobantes imprimibles (recibos, liquidaciones, contratos)
    (auth)/              ingreso, verificación en dos pasos, registro
    p/[orgSlug]/         sitio público con el catálogo
    feed/[orgSlug]/      feed XML para portales inmobiliarios
    api/                 puntos de entrada HTTP: app móvil, webhooks, corrida diaria, búsqueda
  backend/               SERVIDOR
    actions/             acciones que llaman los formularios, un archivo por módulo
    auth/                sesión, roles, contraseñas, PIN, dos pasos, cifrado, límite de intentos
    database/            conexión a PostgreSQL y cliente Prisma generado
    integrations/        WhatsApp, Mercado Pago, email, OpenAI (clientes HTTP)
    services/            reglas de negocio, por área:
      properties/        cartera, titularidad, mantenimiento
      rentals/           contratos, inquilinos, portal, índices de ajuste, riesgo
      finance/           cuotas, cobranzas, liquidaciones, contabilidad, conciliación
      sales/             prospectos, publicaciones, operaciones, agenda
      messaging/         bandeja, bot, automatizaciones, envío de mensajes
      consortium/        expensas y sueldos de consorcios
      organization/      alta de inmobiliaria, equipo, numeración
      reports/           tablero y reportes
      system/            corrida diaria, importación, CSV, búsqueda
    utils/               almacenamiento de archivos, URL pública
  frontend/              INTERFAZ
    components/          piezas compartidas (ui.tsx), layout/ (barra lateral) y print/
    config/              menú de navegación
    utils/               etiquetas y colores de los estados
  shared/                COMÚN A AMBOS (sin base de datos ni React)
    domain/              enumeraciones, etiquetas y permisos por rol
    validation/          validación de formularios
    utils/               dinero y fechas
mobile/                  APP MÓVIL de inquilinos (React Native + Expo)
  App.tsx                entrada: decide entre ingreso e inicio
  src/                   screens/, components/, services/, types/, constants/, theme/, utils/
prisma/
  schema.prisma          modelo de datos (comentado)
  migrations/            una carpeta por cambio de esquema
tests/                   pruebas (npm run test)
scripts/
  seed/                  datos de demostración (npm run db:seed)
  ops/                   producción: corrida diaria, alta de inmobiliaria, backup, índices
  dev/                   herramientas: sesión de prueba, prueba de humo, simulador de WhatsApp
docs/
  TFI-CUMPLIMIENTO.md    objetivos del anteproyecto y dónde está cada uno
  MEJORAS-PARA-ORIGINAL.md  cambios para llevar al proyecto original
  CREDENCIALES.md        dónde va cada credencial
  DEPLOY.md              cómo publicarlo
  ROADMAP.md             fases del producto
  PROGRESS.md            decisiones de diseño y deuda técnica
```

Dónde va cada cosa: las pantallas y los formularios propios de un módulo viven junto a su ruta en `src/app`; si una pieza se usa en varios módulos, va a `src/frontend`. Las reglas de negocio y las escrituras van en `src/backend`. `src/shared` no importa nada de los otros dos.

Convenciones: cada acción de servidor valida sesión y rol y filtra por inmobiliaria (`orgId`); la plata son enteros en centavos; las fechas de negocio son fechas civiles; el panel está en castellano sin tildes y el sitio público con tildes.

## Verificación

```bash
npm run typecheck && npm run lint && npm run test
npx tsx scripts/dev/smoke.ts http://localhost:3000   # entra a todas las pantallas con cada rol
```

Para ver la bandeja de WhatsApp en vivo sin Meta: `npx tsx scripts/dev/simular-whatsapp.ts 5491155504433 "Hola"`.
