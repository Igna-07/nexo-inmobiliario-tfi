# Nexo Inmobiliario — Cumplimiento del anteproyecto (TFI 2026)

Copia del proyecto para el Trabajo Final Integrador (UTN FRLR). Independiente
del repositorio original: sin remoto git y con base de datos propia (`nexo_tfi`).

## Objetivos especificos vs. implementacion

| # | Objetivo del anteproyecto | Donde esta |
|---|---|---|
| 1 | Base de datos en PostgreSQL con Prisma | `prisma/schema.prisma`, `prisma/migrations/` |
| 2 | Servidor Node.js + TypeScript, compartido por web y movil | Next.js (route handlers + server actions). La app movil usa `src/app/api/movil/*` |
| 3 | Inicio de sesion y control de acceso por roles | `src/backend/auth/auth.ts` (ADMIN, MANAGER, AGENT, ACCOUNTANT, TENANT, LANDLORD), 2FA TOTP, ingreso por PIN |
| 4 | Clientes, oportunidades y mensajes en tiempo real | `prospectos/` (setter = `assignedTo`, closer = `closer`), `operaciones/`, `conversaciones/` (bandeja con WhatsApp) |
| 5 | Panel de gestion y tablero de metricas (Next.js) | `src/app/(app)/tablero`, `reportes/`, `equipo/` |
| 6 | Calculo automatico de cuotas y ajustes por indice | `src/backend/services/finance/billing.ts`, `src/backend/services/rentals/index-engine.ts`, `indices/` (ICL, IPC, UVA, CER, CVS) |
| 7 | **App movil para inquilinos (React Native + Expo)** | **`mobile/`** — ver `mobile/README.md` |
| 8 | Catalogo web publico, adaptable a celulares | `src/app/p/[orgSlug]` |
| 9 | Pruebas y despliegue en la nube | `tests/` (`npm test`, 31 suites), `Dockerfile`, `docs/DEPLOY.md` |

## Correspondencia DER (anteproyecto) → modelos Prisma

El DER del anteproyecto es una vista simplificada. En el codigo las entidades
tienen nombre en ingles y algunas estan desdobladas:

| DER | Prisma | Nota |
|---|---|---|
| INMOBILIARIA | `Organization` | multi-inmobiliaria por `orgId` |
| USUARIO | `User` | `role` define el acceso |
| PROPIEDAD | `Property` + `Unit` | un edificio tiene N unidades; se alquila la unidad |
| IMAGEN_PROPIEDAD | `Listing.photoUrls` | una URL por linea |
| CLIENTE | `Contact` | ficha unica con flags (propietario, inquilino, garante, prospecto) |
| OPORTUNIDAD | `Lead` (+ `Deal` al cerrar) | `assignedToId` = setter, `closerId` = closer |
| MENSAJE | `Conversation` + `ChatMessage` | historial queda en el sistema |
| INQUILINO | `Contact` con `isTenant` + `User` rol TENANT | `User.contactId` (0..1) |
| CONTRATO | `Lease` + `LeaseParty` | admite co-inquilinos y garantes |
| INDICE_AJUSTE | `IndexValue` + `Lease.adjustmentIndex` | serie historica por indice |
| CUOTA | `Invoice` + `InvoiceItem` | |
| PAGO | `Payment` + `PaymentAllocation` | pagos parciales imputados por concepto |

## Desvio declarado respecto de la Tabla 1

- **Socket.IO**: no se usa. La bandeja de conversaciones se actualiza sola
  consultando `GET /api/conversaciones/version` cada pocos segundos
  (`conversaciones/live-refresh.tsx`). Cumple el objetivo ("el panel se
  actualiza sin recargar") sin servidor de WebSockets aparte, que el hosting
  serverless no admite. Socket.IO exigiria un servidor Node propio corriendo
  junto a Next.js.

## Como levantar todo

```
npm install
npx prisma migrate deploy
npm run db:seed
npm run dev            # panel web en http://localhost:3000
```

App movil: ver `mobile/README.md`. Usuario de prueba: documento `37665544`,
PIN `407213` (inquilina con deuda, ver `docs/CREDENCIALES.md`).
