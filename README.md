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
prisma/
  schema.prisma          modelo de datos (comentado)
  migrations/            una carpeta por cambio de esquema
src/
  app/
    (app)/               panel interno: un módulo por carpeta (prospectos, conversaciones, contratos...)
    (portal)/            portal del inquilino y del propietario
    (print)/             comprobantes imprimibles (recibos, liquidaciones, contratos)
    (auth)/              ingreso, verificación en dos pasos, registro
    p/[orgSlug]/         sitio público con el catálogo
    feed/[orgSlug]/      feed XML para portales inmobiliarios
    api/                 webhooks (WhatsApp, Mercado Pago), corrida diaria, búsqueda, calendario
  components/            piezas de interfaz compartidas (ui.tsx, barra lateral, buscador)
  lib/
    services/            reglas de negocio: un archivo por área (deals, billing, settlements, inbox...)
    domain/              enumeraciones, etiquetas y permisos por rol
    integrations/        WhatsApp, Mercado Pago, email, OpenAI (clientes HTTP)
    auth.ts, crypto.ts, db.ts, money.ts, dates.ts ...
scripts/
  seed/                  datos de demostración (npm run db:seed)
  tests/                 pruebas (npm run test)
  ops/                   producción: corrida diaria, alta de inmobiliaria, backup, índices
  dev/                   herramientas: sesión de prueba, prueba de humo, simulador de WhatsApp
docs/
  CREDENCIALES.md        dónde va cada credencial
  DEPLOY.md              cómo publicarlo
  ROADMAP.md             fases del producto
  PROGRESS.md            decisiones de diseño y deuda técnica
```

Convenciones: cada acción de servidor valida sesión y rol y filtra por inmobiliaria (`orgId`); la plata son enteros en centavos; las fechas de negocio son fechas civiles; el panel está en castellano sin tildes y el sitio público con tildes.

## Verificación

```bash
npm run typecheck && npm run lint && npm run test
npx tsx scripts/dev/smoke.ts http://localhost:3000   # entra a todas las pantallas con cada rol
```

Para ver la bandeja de WhatsApp en vivo sin Meta: `npx tsx scripts/dev/simular-whatsapp.ts 5491155504433 "Hola"`.
