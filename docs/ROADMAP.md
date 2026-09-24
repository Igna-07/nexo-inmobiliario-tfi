# RENTA · Roadmap

Suite inmobiliaria para el mercado argentino, en modelo **SaaS
multi-inmobiliaria**, con arquitectura preparada para multi-país.

**Objetivo declarado:** tomar lo mejor de los líderes mundiales del rubro y
construir un producto superior, adaptado a un mercado que ninguno de ellos
atiende.

---

## 1. El mercado, con datos

### Tamaño

| Métrica | Valor |
|---|---|
| Mercado global de software de gestión inmobiliaria | **USD 29.190M en 2026**, CAGR 9,7% |
| Segmento multifamily + consorcios | **USD 1.500M (2026) → 3.230M (2035)**, CAGR 8,84% |
| Peso de los alquileres dentro del uso | **63%** |
| Distribución regional | Norteamérica 38%, Europa 27% |
| Propiedades gestionadas con software en el mundo | ~41 millones |

### La IA dejó de ser diferencial y pasó a ser requisito

| Métrica | Valor |
|---|---|
| Adopción de IA en operadores multifamily | **21% (2024) → 34% (2025)** |
| Reportan baja de costos operativos | **77%** |
| Mejoraron conversión de consulta a contrato | **85%** |
| Proveedores con comunicación al inquilino asistida por IA | **67%** |
| Crecimiento de cartera proyectado 2026: con IA vs sin IA | **31% vs 12%** |
| Ahorro de AppFolio Realm-X | **+10 horas semanales por persona** |
| Impacto de EliseAI en ocupación | **+2%** a 12 meses |

### De dónde sale cada idea

| Referente | Posición | Qué le tomamos |
|---|---|---|
| **AppFolio** | #1 G2 Grid 2026, 50 a 10.000+ unidades | Reportería (+80 reportes), agente IA (Realm-X), portales, mobile-first |
| **Buildium** | Mayor base instalada en carteras chicas | Resident Center, leasing online, screening crediticio |
| **DoorLoop** | #1 en facilidad de uso (94%) | "Todo en uno, un login, sin add-ons", Workflows |
| **Yardi** | Enterprise, 8.500 edificios | Trust accounting, conciliación a tres vías |
| **RealPage** | Enterprise, 11M unidades | Analítica de cartera |
| **EliseAI** | Asistente de leasing líder | Bot 24/7 multicanal, agenda de visitas |
| **Tokko Broker** | CRM #1 LatAm | CRM inmobiliario, integración con portales |
| **RentaControl / Ubiquo** | Locales en alquileres | Ajuste ICL/IPC, liquidación, recibos, ARCA |
| **Adminia / SIRO** | Locales en consorcios | Ley 941, expensas, bot de WhatsApp |

### El hueco que ocupamos

Los cinco internacionales son excelentes pero **no sirven en Argentina**: no
manejan ajuste por índices, ni expensas, ni liquidación a propietario, ni ARCA.
Los locales resuelven el dominio con experiencias de uso de hace quince años y
recién ahora incorporan IA.

**Motor de AppFolio + interfaz de DoorLoop + agente de EliseAI + dominio
argentino.**

### Hallazgo con fecha límite

> **Desde el 1 de octubre de 2026, Meta cobra TODO mensaje de servicio saliente
> por WhatsApp API.** Hoy los que responden dentro de la ventana de 24 h del
> usuario son gratis. Esto cambia el costo del bot y ya está incorporado al
> diseño: resolver en pocos turnos, no conversar.

---

## 2. Los cuatro productos

El alcance elegido son cuatro verticales. Comparten contactos, inmuebles,
cobranzas, contabilidad, automatizaciones y bot; se diferencian en el modelo de
la operación.

| # | Vertical | Estado | Competidor local | Por qué |
|---|---|---|---|---|
| **A** | **Alquiler residencial y comercial** | ✅ | RentaControl, Ubiquo | Donde el ajuste por ICL nos da ventaja real |
| **B** | **Administración de consorcios** | ⬜ | Adminia, SIRO | Mayor ticket, comparte ~70% de la infraestructura |
| **C** | **Alquiler temporario** | ⬜ | Hostaway, Guesty | Lógica muy distinta: canales, calendario, precios dinámicos |
| **D** | **Venta de propiedades** | 🔨 CRM comercial listo | Tokko Broker | CRM comercial, reservas, señas, comisiones |

**Secuencia recomendada: A → B → D → C.** B comparte casi toda la
infraestructura de A y le sube el ticket al mismo cliente. C es el que más se
aleja y el que tiene competidores globales más fuertes.

---

## 3. Estado por fase

Leyenda: ✅ terminado · 🔨 en curso · ⬜ pendiente

### Fase 1 — Núcleo de alquileres ✅ COMPLETA

21 de 21 tareas. Modelo de datos, aritmética monetaria en enteros, motor de
ajuste ICL/IPC/UVA con serie real del BCRA, devengo con prorrateo, punitorios,
cobranza con imputación en cascada, liquidación con sellado anti-doble-rendición,
condominio, numeradores, autenticación multi-tenant, y nueve pantallas.

### Fase 2 — Operación, portales y automatización ✅

| # | Entregable | Estado |
|---|---|---|
| 2.1 | Portal del inquilino: saldo, recibos, contrato, reclamos | ✅ |
| 2.2 | Portal del propietario: rendimiento, liquidaciones, documentos | ✅ |
| 2.3 | Mantenimiento: tickets, órdenes de trabajo, proveedores | ✅ |
| 2.4 | Descuento automático de reparaciones en la liquidación (deuda D2) | ✅ |
| 2.5 | CRM: prospectos, visitas, bitácora | ✅ |
| 2.6 | Configuración: integraciones, organización, numeradores | ✅ |
| 2.7 | Recibo y liquidación imprimibles | ✅ |
| **2.8** | **Motor de automatización y cola de mensajes** | ✅ |
| **2.8b** | **Bot de WhatsApp con function calling** | ✅ |
| 2.8c | Pantalla de automatizaciones y bandeja de conversaciones | ✅ |
| 2.8d | Bandeja de WhatsApp del equipo en vivo: un número, asignación por vendedor, mensajes firmados, supervisión | ✅ |
| 2.9 | Alta y edición de todas las entidades | ✅ |
| 2.10 | Carga masiva por CSV para migrar desde otro sistema | ✅ |
| 2.11 | Rediseño visual completo | ✅ "Papel de escribanía", diseñado en claude.ai y aplicado a todo el sistema |

### Fase 3 — Contabilidad y análisis ✅

| # | Entregable | Estado |
|---|---|---|
| 3.1 | Asientos de partida doble automáticos (deuda D1) | ✅ |
| 3.2 | Plan de cuentas editable y mayor por cuenta | ✅ |
| 3.3 | Trust accounting: fondos de terceros segregados | ✅ |
| 3.4 | Conciliación bancaria | ✅ Extracto CSV contra recibos; muestra lo que está en el banco sin recibo y los recibos sin acreditar |
| 3.5 | Reportes: rent roll, morosidad, flujo de caja, rentabilidad, comercial | ✅ |
| 3.6 | Exportación a Excel y CSV | ✅ |
| 3.7 | Histórico de titularidad (deuda D12) | ✅ (cierre de período pendiente) |

### Fase 4 — Fiscal y pagos (Argentina) ⬜

| # | Entregable | Nota técnica verificada |
|---|---|---|
| 4.1 | Facturación electrónica ARCA | WSFEv1 en `servicios1.arca.gob.ar/wsfev1`, homologación en `wswhomo`. CAE en tiempo real obligatorio para RI desde 1/8/2026. `CondicionIVAReceptorId` ahora obligatorio |
| 4.2 | Recibo de alquiler RG 4004 | |
| 4.3 | Retenciones impositivas | |
| 4.4 | Cobro online: Mercado Pago | ✅ Links de pago desde el portal + webhook. Débito automático pendiente |
| 4.5 | Conciliación automática de acreditaciones | |

### Fase 5 — Leasing y captación ⬜

| # | Entregable | Nota verificada |
|---|---|---|
| 5.1 | Publicación sincronizada a portales | ✅ Feed XML propio en `/feed/<inmobiliaria>`; adaptarlo al esquema de cada portal cuando haya acuerdo |
| 5.2 | Sitio web público de la inmobiliaria | ✅ Catálogo y fichas en `/p/<inmobiliaria>`, animado, con filtros por operación y barrio |
| 5.3 | Consulta online | ✅ Entra como prospecto asignado al agente del aviso |
| 5.4 | Screening del inquilino | Veraz (Equifax) y Nosis. Seguro de caución: 4-7% del contrato; Finaer lo acepta el 90% del mercado |
| 5.5 | Firma digital de contratos | |
| 5.6 | Documentos de la operación | ✅ Reserva con recibo de seña, autorización de venta/alquiler y contrato de locación, generados con los datos cargados |

### Fase 6 — Automatización avanzada ⬜

| # | Entregable |
|---|---|
| 6.1 | Corridas programadas en producción (cron gestionado) ✅ `/api/cron/daily` |
| 6.2 | Editor visual de reglas para la inmobiliaria ✅ días, repetición, franja, canal y texto con variables y vista previa |
| 6.3 | Asistente interno en lenguaje natural sobre la cartera (tipo Realm-X) |
| 6.4 | Inspecciones con análisis de fotos |
| 6.5 | Predicción de morosidad ✅ regla explicable por contrato (puntualidad, atraso, deuda vieja) |
| 6.6 | Sugerencia de precio por comparables ✅ mediana por m² de avisos y contratos vigentes, del grupo más parecido con al menos 3 |
| 6.7 | Bot en el sitio web y por email, además de WhatsApp |

### Fase 7 — Verticales nuevas ⬜

| # | Entregable |
|---|---|
| 7.1 | **Consorcios**: expensas, Ley 941 CABA, fondo de reserva, portal y email del propietario, sueldos CCT 589/10 con recibo de haberes ✅ |
| 7.2 | **Venta**: operaciones, reservas, señas, comisiones, escrituración ✅ (sin asientos: USD) |
| 7.3 | **Temporario**: channel manager, calendario, precios dinámicos, limpieza |

### Fase 8 — Escala ⬜

| # | Entregable |
|---|---|
| 8.1 | Migración a PostgreSQL |
| 8.2 | Onboarding autogestionado ✅ (`/registro` con código de invitación, primeros pasos en el tablero) · facturación por suscripción pendiente |
| 8.3 | Aplicación móvil ✅ instalable (PWA): ícono en la pantalla de inicio, abre sin barra del navegador |
| 8.4 | API pública documentada y webhooks |
| 8.5 | Multi-país: México, Chile, España |
| 8.6 | Multi-moneda con contratos en dólares |

---

## 4. Cómo se retoma el trabajo

1. Leer `PROGRESS.md`: estado exacto, decisiones tomadas y deuda técnica.
2. Tomar la primera tarea 🔨 o ⬜ de la fase más baja.
3. Al terminar: `npm run typecheck && npm run lint && npm run build && npm run test`.
4. Actualizar `PROGRESS.md` y commitear.
