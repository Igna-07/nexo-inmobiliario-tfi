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
