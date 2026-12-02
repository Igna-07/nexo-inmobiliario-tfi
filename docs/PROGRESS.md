# RENTA · Estado del proyecto

> Este archivo es el punto de retome. Se actualiza al cerrar cada tarea.
> Última actualización: **18/09/2026**

---

## Dónde está el proyecto ahora

**RENTA es un CRM inmobiliario completo**: lo comercial (publicaciones,
prospectos, operaciones, agenda, sitio público) y la administración de
alquileres (contratos, cobranzas, liquidaciones, contabilidad) en un solo
sistema. **255 pruebas automatizadas en 14 suites, todas pasan**; typecheck,
lint y build de producción en verde.

**Fases 1, 2 y 3 completas**, con el rediseño visual (2.11) aplicado y la migración a PostgreSQL (8.1) hecha.

**Giro del 18/09/2026: de administrador de alquileres a CRM de agencia.** Hasta
ese día el sistema era muy bueno administrando alquileres, pero una agencia
vive de sus avisos y no tenía dónde cargarlos. Se agregó:

- **Publicaciones** (venta en USD, alquiler en ARS) con autorización del
  propietario, fotos, ficha pública para compartir por WhatsApp y feed XML
  para portales.
- **Búsquedas** en cada prospecto y **cruce automático**: cada publicación
  muestra sus interesados compatibles y cada prospecto sus propiedades
  sugeridas, con el WhatsApp listo para mandar la ficha.
- **Sitio público** con catálogo y **consulta online** que entra como
  prospecto asignado al agente del aviso.
- **Operaciones**: reserva → boleto → escritura (o caída), con honorarios por
  punta separados por moneda.
- **Agenda** del equipo y **tablero** con lo comercial arriba.

También en esa jornada: contabilidad por partida doble con control de fondos
de terceros (3.1-3.3), histórico de titularidad (3.7), reportes con
exportación a Excel (3.5-3.6), conciliación bancaria (3.4), cobro online con
Mercado Pago (4.4), documentos de la operación (5.6: reserva, autorización y
contrato de locación), riesgo de morosidad (6.5), corrida diaria por cron
(6.1), y cierre de las deudas D1, D9, D10, D12, D13, D14, D20
y D21.

**Se corrigieron dos defectos de plata de terceros** (decisiones 57 y 59): las
anulaciones se restaban dos veces en el balance, y en un condominio el segundo
condómino no podía cobrar nunca su parte.

**Se cerraron tres agujeros de seguridad** encontrados en la revisión: un
gerente podía restablecer la contraseña de un administrador; desactivar un
acceso no cortaba las sesiones abiertas; y varias acciones aceptaban ids de
otra inmobiliaria (decisión 64).

Verificado y funcionando de punta a punta:

- `npm run verify:accounting`: cada asiento cuadra, el balance cuadra, los
  fondos de terceros cierran en $0 y el libro coincide con recibos y
  liquidaciones
- `npm run verify:owners`: en todos los propietarios la columna cierra exacto
- 2.248 valores diarios reales del ICL del BCRA; 24 ajustes recalculados, 0
  diferencias
- Cada pantalla nueva probada contra el servidor real (HTTP y navegador),
  incluidos los caminos de acceso denegado

## Comandos

```bash
npm run dev                  # servidor de desarrollo
npm run build                # build de producción
npm run typecheck            # tsc --noEmit
npm run lint                 # eslint (incluye las reglas del React Compiler)

npm run db:migrate           # aplicar migraciones
npm run db:seed              # cargar la cartera de demostración
npm run db:studio            # explorador visual de la base
npm run db:reset             # borrar y recrear la base

npm run indices:import       # traer ICL y UVA del BCRA (idempotente)
npm run daily                # corrida diaria: índices + mora + ajustes pendientes
npm run verify:adjustments   # auditar el motor de ajuste contra la serie oficial
npm run verify:owners        # controlar que las liquidaciones por condominio cierren
npm run test                 # las 14 suites (255 casos)
npm run verify:accounting    # auditar el libro contable contra los documentos
npx tsx scripts/ops/backfill-settled-shares.ts  # una vez, al migrar una base con liquidaciones previas
```

**Acceso de demostración:** `admin@renta.ar` / `demo1234`
(también `gerencia@renta.ar` y `contable@renta.ar`, misma clave)

---

## Stack

| Capa | Elección | Por qué |
|---|---|---|
| Framework | Next.js 16.3.3 (App Router, Turbopack) | Un solo repo cubre panel, portales y API |
| Lenguaje | TypeScript estricto | El dominio es financiero; los errores se atrapan al compilar |
| ORM | Prisma 7.10.0 | Migraciones versionadas y tipos generados |
| Base | PostgreSQL vía `@prisma/adapter-pg`, en desarrollo y producción | El mismo motor en los dos lados; SQLite quedó en el historial (18/09/2026) |
| Estilos | Tailwind CSS 4 | Tokens en CSS, sin dependencia de configuración JS |
| Diseño | "Papel de escribanía": Newsreader + Hanken Grotesk, hueso/tinta/verde botella | Diseñado en claude.ai (canvas "RENTA · Rediseño"); tokens en `globals.css` |
| Despliegue | Build autónomo + Dockerfile, ver `DEPLOY.md` | Respaldos con `scripts/ops/backup.sh`, alta con `scripts/ops/create-org.ts` |
| Sesión | JWT propio (`jose`) en cookie httpOnly | Control explícito del `orgId` firmado |
| Contraseñas | bcrypt, coste 12 | ~250 ms por hash |

---

## Decisiones tomadas, y por qué

### 1. El dinero es un entero de centavos (`BigInt` en base, `number` en la app)

Los decimales binarios de IEEE-754 no representan 0,10 exactamente. En un
sistema que liquida fondos de terceros ese error se acumula y termina en un
descuadre que hay que explicarle a un propietario. Rango seguro en memoria:
9,007e15 centavos ≈ 90 billones de ARS.

### 2. Sin enums nativos: `String` en base + union types en TypeScript

SQLite no tiene enums y en Postgres complican las migraciones. Los valores
válidos viven en `src/lib/domain/enums.ts`, que es la única fuente de verdad y
además provee las etiquetas en castellano.

### 3. `payableTo` en cada renglón de la cuota

**La decisión más importante del sistema.** Cada importe facturado sabe de quién
es antes de cobrarse: `OWNER`, `AGENCY` o `THIRD_PARTY`. Eso permite que la
liquidación al propietario sea exacta y no estimada.

Ejemplo: cuota de $500.000 = $400.000 de alquiler (propietario) + $100.000 de
expensas (consorcio). El inquilino paga $250.000. Un sistema que imputa "a la
factura" no sabe cuánto de eso es del propietario. Acá se cancelan primero las
expensas (hay que girarlas sí o sí), quedan $150.000 para el alquiler, y el
propietario cobra sobre esos $150.000.

### 4. Orden de imputación de pagos parciales

Prioridad ascendente = se cancela primero. Criterio adoptado: primero los
pass-through que la inmobiliaria debe girar sí o sí (expensas 10, impuestos 20),
después el alquiler del propietario (40), y al final los punitorios que son
ingreso propio de la inmobiliaria (90). Es el orden que menos perjudica al
tercero y al propietario, y el más defendible ante un reclamo.

### 5. La liquidación se hace sobre lo COBRADO, no sobre lo devengado

Si el inquilino no pagó, no hay nada que girar. El sistema nunca le promete al
propietario plata que no entró. Corte por **fecha de cobro**: en la liquidación
de marzo entra todo lo que ingresó en marzo, aunque corresponda a la cuota de
enero. Es como funciona una rendición de fondos y es lo que el propietario puede
cruzar contra su resumen bancario.

### 6. Sellado anti-doble-rendición (`PaymentAllocation.settledAt`)

Al incluirse en una liquidación, cada imputación se sella con la fecha. Es
imposible rendir dos veces el mismo peso, aunque dos operadores corran el
proceso al mismo tiempo: la verificación se repite dentro de la transacción.

> **Reemplazada por la decisión 59**: el sellado por imputación entera dejaba
> sin cobrar al segundo condómino. Hoy se sella por (imputación, propietario).

### 7. Encadenamiento del ajuste

`coeficiente = índice(fecha_ajuste) / índice(fecha_ancla)`, y el ancla se corre
a la fecha de cada ajuste aplicado. Medir siempre contra el inicio del contrato
aplicaría los aumentos dos veces, porque el alquiler vigente ya los incorpora.

### 8. El motor de índices nunca extrapola

Si se pide una fecha anterior al primer dato disponible, falla en vez de
inventar un número. Para series diarias, un dato de más de 45 días se considera
inutilizable. Un ajuste mal calculado es peor que un ajuste que no se pudo
calcular.

### 9. Reparto de condominio por resto mayor

Un alquiler de $100.000 entre tres condóminos al 33,33% deja un centavo
huérfano. `distribute()` en `src/lib/money.ts` reparte la parte entera y asigna
los sobrantes de a uno a los restos decimales más altos, garantizando que la
suma sea exactamente el total.

### 10. Fechas civiles en UTC medianoche

Argentina es UTC-3: `new Date("2026-01-10")` en hora local daría el 9 de enero a
las 21:00. Una cuota vencida un día antes de lo pactado es un punitorio mal
cobrado.

### 11. Numeradores en base, dentro de la transacción del documento

Los recibos no pueden tener huecos ni repetidos. Si la creación falla, el
rollback devuelve el número.

### 12. Los comprobantes se anulan, no se borran

`VOID` con motivo. En un sistema que mueve fondos de terceros, un comprobante
nunca desaparece.

### 13. Prisma 7 exige driver adapters

Cambio de ruptura respecto de v6. `npm` había resuelto `prisma@8.0.0-rc` contra
`@prisma/client@7`, majors cruzados: se fijó el CLI en `^7`. Bajó las
vulnerabilidades reportadas de 13 a 3 (todas dev-only, en el toolchain del CLI).

### 14. `skipDuplicates` no existe en SQLite

Es exclusivo de Postgres y MySQL. El importador filtra contra lo ya cargado, que
funciona igual en los tres motores.

### 15. `hashPassword` vive en `password.ts`, no en `auth.ts`

`auth.ts` importa `server-only` y no se puede cargar desde un script de línea de
comandos. El seed necesita crear usuarios.

### 16. El estado de la cuota está denormalizado y lo sincroniza una corrida diaria

`Invoice.status` y `punitiveCents` se guardan en la fila para que los listados
no recalculen mora en cada consulta. `scripts/ops/daily.ts` es lo que los mantiene
al día con el calendario. Se detectó justamente porque una cuota vencida el
10/08 seguía figurando "Emitida" el 26/08.

### 17. La corrida diaria NO aplica ajustes sola

Subir un alquiler es una decisión que la inmobiliaria confirma. El proceso
avisa qué contratos tienen ajuste vencido; la persona decide. Automatizarlo
sería trasladar al software una responsabilidad contractual.

### 18. Toda Server Action empieza por `requireStaff()`

Una Server Action es un endpoint invocable directamente. Que la interfaz no
muestre un botón no es una medida de seguridad.

### 19b. La calculadora usa la misma función que aplica el ajuste

`computeAdjustment` es compartida por la calculadora de la pantalla de índices,
el simulador de la ficha del contrato y el proceso que aplica el ajuste real.
Si se separaran, un operador podría prometerle un número por teléfono a un
inquilino y que el sistema después facture otro.

### 19c. Nada de leer el reloj durante el render

El React Compiler marca `Date.now()` y `new Date()` en el cuerpo de un
componente como impuro, y con razón: el servidor y el cliente pueden caer en
días distintos y romper la hidratación. Las fechas por defecto de los
formularios se calculan en el servidor y bajan por props. Lo detectó
`npm run lint`, que ahora es parte del ciclo junto con typecheck y build.

### 19d. Los listados redondean a pesos; las fichas financieras muestran centavos

Un listado con 400 filas se escanea mejor sin centavos. Pero en la ficha de un
propietario, redondear cada fila **y además** redondear el total hace que la
columna no cierre: un condominio al 50% da $1.443.269 sumando las filas contra
$1.443.268 en el encabezado. Una columna que no cierra destruye la confianza en
toda la pantalla, así que las vistas de conciliación llevan precisión completa.
`npm run verify:owners` controla que cierre en todos los propietarios.

### 20. El CUIT se valida con su dígito verificador, no solo por longitud

Un CUIT mal tipeado que entra al sistema reaparece meses después en una factura
electrónica rechazada por ARCA, y para entonces nadie se acuerda de dónde salió.
`isValidCuit` en `src/lib/validation/contact.ts` calcula el módulo 11 con los
pesos oficiales. Probado contra CUITs reales de AFIP e YPF.

### 21. La validación vive en el servidor, dentro de la Server Action

`required` en un input es una ayuda al usuario, no un control. Una Server Action
es un endpoint invocable directamente, así que el esquema de zod corre del lado
del servidor y devuelve `fieldErrors` por campo: un formulario de veinte campos
que solo dice "hay un error" arriba obliga a buscarlo a ojo.

### 22. El duplicado por documento se avisa, no se bloquea en la base

Hay contactos legítimos sin documento, así que no se puede poner una
restricción de unicidad. Pero antes de crear una segunda ficha de la misma
persona el sistema avisa y nombra al contacto existente: unificar fichas
duplicadas después es mucho más caro que evitarlas.

### 23. No se borra un contacto con vínculos

El modelo ya lo impide con `onDelete: Restrict`, pero la acción verifica antes
y dice el motivo concreto ("tiene 3 unidades a su nombre, 2 contratos") en vez
de dejar salir un error de base de datos.

### 24. La titularidad debe sumar exactamente 100%

Es una invariante del dominio, no una preferencia de la pantalla. Si sumara
menos, habría una parte del alquiler que no se le liquida a nadie; si sumara
más, se rendiría más plata de la que entró. `distribute()` reparte el bruto
cobrado según estas fracciones, así que el control vive en
`validateOwnership` (servidor) y el editor solo muestra el total en vivo por
comodidad. Se acepta una tolerancia de 0,01 punto porcentual para poder cargar
33,33 / 33,33 / 33,34 sin pelear con el formulario; el redondeo fino lo
resuelve `distribute()` al liquidar.

### 25. Una función exportada desde un módulo `"use client"` no se puede llamar desde el servidor

Las constantes cruzan la frontera, las funciones no. `emptyUnit()` vivía en
`unit-form.tsx` y la página de servidor la invocaba: HTTP 500 con
*"Attempted to call emptyUnit() from the server but emptyUnit is on the
client"*. Los tipos y los valores por defecto de los formularios pasaron a
`form-values.ts`, un módulo neutral, para que el error no pueda repetirse.
Lo detectó el smoke test contra el servidor, no el typecheck ni el build.

### 26. La titularidad se reemplaza entera al guardar

Es la forma más simple de mantener la invariante del 100%. El histórico de
titularidad (cambio de dueño con fecha de corte) queda para Fase 3; hoy la
ficha refleja la situación vigente y el modelo ya tiene `startDate`/`endDate`
preparados para cuando haga falta.

### 27. Dos contratos no pueden superponerse sobre la misma unidad

Es la validación más importante del formulario de contrato. Dos contratos
solapados generarían dos cuotas al mes por el mismo inmueble y dos
liquidaciones al propietario. Se compara por **cruce de rangos**
(`inicio_a <= fin_b AND fin_a >= inicio_b`), no solo por la fecha de inicio,
que es el error típico. Probado con los cinco casos de borde, incluido el
contrato que empieza exactamente el día que termina el anterior.

### 28. Al editar un contrato, el ancla del ajuste NO se mueve

Si ya se aplicaron ajustes, mover el ancla recalcularía el próximo aumento
desde una fecha equivocada. Al editar se conserva `adjustmentAnchorDate` y solo
se recalcula `nextAdjustmentDate` a partir de ella. La pantalla avisa cuando el
contrato ya tiene cuotas o ajustes, y aclara que editar no recalcula lo ya
facturado.

### 29. Un contrato se rescinde, no se borra

`terminateLeaseAction` marca TERMINATED con la fecha de desocupación, que el
motor de devengo usa para prorratear el último mes, y libera la unidad. De un
contrato cuelgan cuotas, cobros y liquidaciones: es la prueba de una relación
que existió.

### 30. Los comprobantes son HTML con CSS de impresión, no una librería de PDF

Cuatro razones concretas: reutiliza el sistema de diseño sin mantener dos
plantillas del mismo papel; no agrega cientos de kilobytes al bundle para algo
que se usa de vez en cuando; el navegador ya genera el PDF con Ctrl+P usando
los márgenes del sistema operativo; y si mañana hace falta adjuntar el PDF a un
email, se renderiza la misma ruta del lado del servidor sin tocar la plantilla.

Los documentos viven en el grupo de rutas `(print)`, con su propio layout sin
barra lateral: lo que se ve en pantalla es exactamente lo que sale en papel. El
tema se fuerza a claro con colores literales, no tokens — un comprobante se
imprime en papel blanco y el modo oscuro gastaría el tóner.

### 31. El recibo detalla la imputación, no solo el total

Es lo que le permite al inquilino verificar que su pago parcial se aplicó donde
corresponde, y a la inmobiliaria defender el criterio si lo discute. Un recibo
que solo dice "recibí $250.000" no prueba nada sobre qué quedó cancelado.

### 19. El registro de cobro no pide imputación manual

El motor imputa en cascada. Pedirle al operador que decida a qué renglón va
cada peso le trasladaría una decisión que el sistema toma mejor y siempre
igual. La imputación manual existe en el servicio para casos excepcionales.

---

## Datos verificados contra la fuente oficial

Serie del ICL importada de `https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/40`
(las versiones v2 y v3 responden 410; **hay que usar v4.0**).

- ICL = `idVariable 40`, diario, base 30/6/2020 = 1
- UVA = `idVariable 31`, diario, base 31/3/2016 = 14,05
- CER no está expuesto como variable independiente en esa API

Ejemplo real del contrato CTR-000001 (inicio 01/10/2024, $310.000, ICL trimestral):

| Fecha | ICL desde | ICL hasta | Coef. | Anterior | Nuevo | Var. |
|---|---|---|---|---|---|---|
| 01/01/2025 | 18,99 | 21,54 | 1,1343 | $310.000 | $351.627 | 13,4% |
| 01/04/2025 | 21,54 | 23,42 | 1,0873 | $351.627 | $382.317 | 8,7% |
| 01/07/2025 | 23,42 | 26,03 | 1,1114 | $382.317 | $424.924 | 11,1% |
| 01/10/2025 | 26,03 | 27,75 | 1,0661 | $424.924 | $453.002 | 6,6% |
| 01/01/2026 | 27,75 | 29,39 | 1,0591 | $453.002 | $479.774 | 5,9% |
| 01/04/2026 | 29,39 | 31,22 | 1,0623 | $479.774 | $509.647 | 6,2% |
| 01/07/2026 | 31,22 | 34,24 | 1,0967 | $509.647 | $558.947 | 9,7% |

Acumulado +80,3%. `npm run verify:adjustments` recalcula los 24 ajustes de la
cartera contra la serie cruda: **0 diferencias**.

---

## Decisiones de la capa de automatización

### 32. WhatsApp: Cloud API de Meta directa, sin BSP

Somos el proveedor de software, no el usuario final, así que el consejo estándar
de "una PyME conviene que arranque con un BSP" no aplica: el equipo de
desarrollo somos nosotros. Y un BSP cobra margen sobre CADA mensaje, que con
cientos de inmobiliarias enviando avisos todos los meses sería el costo variable
más grande del producto. La infraestructura de la Cloud API es gratis; solo se
paga a Meta por plantilla. Toda la superficie de Meta vive en
`src/lib/integrations/whatsapp.ts`, así que cambiar a un BSP es reimplementar
una interfaz.

### 33. El 1/10/2026 cambia el costo del bot

Hoy los mensajes dentro de la ventana de 24 h del usuario son gratis; desde esa
fecha Meta cobra todo mensaje de servicio saliente. Por eso el bot está diseñado
para resolver en pocos turnos y no para conversar: modelo chico, tope duro de
tokens de salida, historial viejo resumido.

### 34. El bot NUNCA inventa un dato

Cuando preguntan cuánto deben, el modelo llama a `consultar_saldo` y esa función
lee la base. Un modelo que responde de memoria puede decir $300.000 cuando son
$450.000, y esa conversación queda por escrito en el WhatsApp del inquilino.
Las siete herramientas devuelven texto ya formateado por el mismo código que usa
la pantalla, porque si devolvieran números crudos el modelo tendría que
formatearlos y ahí aparecen los errores.

### 35. La identidad la arma el servidor, no el modelo

Las herramientas reciben `orgId` y `contactId` del contexto del servidor, nunca
de los argumentos que produce el modelo. El bot no puede pedir el saldo de otra
persona porque no tiene cómo nombrarla.

### 36. El bot no toca plata

Cinco herramientas de consulta, más abrir un reclamo de mantenimiento y derivar
a una persona. Registrar pagos, dar de baja deudas, modificar contratos o
acordar planes de pago escalan a un humano. Un error del modelo sobre la cuenta
corriente de alguien es mucho más caro que una derivación de más.

### 37. Cifrado autenticado para las credenciales

AES-256-GCM y no CBC: GCM detecta la manipulación, así que si alguien modifica
el texto cifrado en la base el descifrado FALLA en vez de devolver basura
silenciosamente. Sal por registro para que dos credenciales iguales no produzcan
el mismo cifrado, lo que delataría por comparación qué clientes comparten
configuración.

### 38. Patrón outbox: el motor no envía, encola

`runAutomation` escribe filas en `OutboundMessage` y `dispatchPending` las
despacha. Si Meta está caído el aviso no se pierde; la deduplicación es
verificable por `dedupeKey`; y queda constancia de qué se avisó y cuándo, que es
lo que hace falta si un inquilino dice que nunca le avisaron.

### 39. La repetición compara lo debido contra lo enviado, no el calendario

**Corrección de un defecto propio.** La primera versión preguntaba "¿hoy cae
justo en el ciclo de 7 días?". Si el proceso no corría el día exacto (servidor
caído, feriado), el aviso se perdía PARA SIEMPRE: una cuota vencida hace 77 días
quedaba sin ningún recordatorio porque 74 no es múltiplo de 7. Ahora se cuenta
cuántos avisos corresponden y cuántos salieron, así que el proceso se recupera
solo. Encola **uno por corrida**: mandar tres reclamos juntos sería peor que no
mandar ninguno. Verificado: converge a cero en tres corridas.

### 40. El recordatorio de mora arranca al tercer día

Entre la transferencia y la acreditación pasan dos días hábiles. Reclamarle a
alguien que ya pagó es la forma más rápida de perder un inquilino bueno.

### 41. Franja horaria obligatoria en toda regla

Un aviso de deuda a las 3 de la mañana enoja al inquilino y le baja la
calificación de calidad al número de WhatsApp de la inmobiliaria, lo que encarece
todos los envíos siguientes. Por defecto: de 9 a 20, días hábiles.

### 42. Se avisa solo al inquilino principal

Con cuatro co-inquilinos, mandarle el mismo aviso a los cuatro cuadruplica el
costo y hace que cada uno asuma que se ocupa otro.

### 53. En el portal, toda consulta filtra por orgId Y contactId de la sesión

Es la regla más estricta del sistema y no admite excepciones. Las funciones de
`portal.ts` **no reciben ids de recursos**: reciben la identidad y devuelven lo
que le corresponde. Un portal donde el id del contrato viaja en la URL y se
consulta sin verificar de quién es, deja que cualquier inquilino lea la cuenta
corriente de otro cambiando un número.

Para los comprobantes imprimibles, donde el id SÍ viaja en la URL por
necesidad, hay verificación explícita: `tenantOwnsPayment` y
`ownerOwnsSettlement`. `npm run test` incluye 11 casos que prueban el
aislamiento contra la base real.

### 54. El portal muestra el mismo saldo que el panel interno

Sale del mismo motor (`getOpenItems`). Dos cálculos distintos del mismo saldo es
la forma más rápida de perder una discusión por escrito con un inquilino.

### 55. Un rol equivocado se redirige, no se rechaza

`requireRole` lanza, y eso está bien dentro de una Server Action, pero en una
página produce un **500**: pantalla de error fea y registro de falla del sistema
por algo que no es una falla. El layout del panel manda a los usuarios de portal
a `/portal`, y cada portal manda al otro rol al suyo.

### 49. Una reparación no se puede descontar dos veces al propietario

Cierra la deuda D2. `findDeductibleWorkOrders` excluye las órdenes que ya tienen
un renglón en una liquidación no anulada, usando el vínculo
`SettlementLine.workOrderId`. Antes el descuento se cargaba a mano y nada
impedía que un operador que rehacía una liquidación volviera a escribir el
importe. Además, una orden ya liquidada queda bloqueada para edición: cambiarle
el costo después dejaría al propietario con un descuento que no coincide con
ningún comprobante.

### 50. Para dar una orden por terminada hace falta el costo real

No el presupuestado. Lo que se le descuenta al propietario es lo que se gastó,
no lo que se estimó, y una orden presupuestada pero no ejecutada no se le cobra
a nadie.

### 51. La antigüedad se mide con el reloj real, no con `today()`

Un reclamo abierto hoy a las 16:00 comparado contra la medianoche UTC de hoy da
**menos un día**. La antigüedad es tiempo transcurrido, no diferencia de fechas
civiles. El cálculo vive en `ageInDays`, en la capa de datos: leer el reloj
durante el render viola la regla de pureza de React.

### 52. Los reclamos se ordenan por urgencia y antigüedad, no por fecha

Un reclamo de tres semanas importa más que uno de hoy, y una emergencia importa
más que ambos. La antigüedad promedio de lo abierto es mejor métrica que la
cantidad de tickets: muestra si el equipo se está atrasando.

### 44. Los secretos nunca vuelven al navegador, ni enmascarados

El campo de credencial llega vacío con un texto que aclara que dejarlo así
conserva el valor guardado. Mandar el secreto al cliente para mostrarlo tachado
sería mandarlo igual: cualquiera con la consola abierta lo lee.

### 45. Configurar integraciones exige rol ADMIN, no solo staff

Quien carga la credencial de WhatsApp o la clave de OpenAI puede generar gasto
real y hablar en nombre de la inmobiliaria. Un agente que gestiona contratos no
necesita ese poder.

### 46. La vista previa va antes y separada del botón de correr

Una regla mal configurada puede escribirle un aviso de deuda a toda la cartera,
y eso no se deshace. `previewRunAction` calcula todo sin escribir nada.

### 47. Un mensaje cancelado no cuenta como enviado

`countSentByKeyPrefix` excluye los CANCELLED a propósito: si un operador cancela
un aviso a mano, el próximo ciclo lo vuelve a intentar en vez de darlo por
hecho.

### 48. Las llamadas a herramientas se muestran en el historial

En la bandeja aparecen como nota técnica, no como globo de chat: no las vio el
inquilino, pero explican de dónde salió cada número que dijo el bot. Sin eso,
un operador que revisa una queja no puede auditar la respuesta.

### 56. Contabilidad: método del agente en bruto, con barrido a cuenta propia

Cada cuota, cobro, liquidación, pago de liquidación y orden de trabajo genera su
asiento **en la misma transacción** que el documento (`src/lib/services/accounting.ts`).
Todo peso que pasa a ser de la inmobiliaria (honorarios, punitorios, conceptos
propios, reparaciones recuperadas) sale de la cuenta de terceros en el mismo
asiento: si quedara ahí, la cuenta de terceros mezclaría plata propia con ajena
y el control estructural dejaría de dar cero. Lo facturado por cuenta propia va
a `1.2.02`, no a deudores por alquileres, por el mismo motivo.
`npm run verify:accounting` controla que cada asiento cuadre, que el balance
cuadre, que los fondos de terceros cierren y que el libro coincida con recibos y
liquidaciones.

### 57. Los asientos se anulan con contraasiento, y el balance cuenta los dos

Anular un cobro o una liquidación genera el asiento inverso y marca el original
`REVERSED`. El balance suma todo lo que no es borrador: original y reverso juntos
dan cero. La primera versión sumaba solo `POSTED` y restaba cada anulación dos
veces.

### 58. Las operaciones de venta no generan asientos

Se pactan en USD y el libro es solo ARS. Mezclar monedas en un mismo libro sin
tipo de cambio registrado es peor que no registrarlas. Queda para multi-moneda
(8.6); los honorarios comerciales se informan en el reporte comercial separados
por moneda.

### 59. La liquidación sella por condómino, no por imputación

**Corrección de un defecto que retenía plata de terceros.** Al liquidarle a un
condómino se sellaba la imputación entera y el otro no podía cobrar nunca su
parte: en la demo, Héctor Sosa (50% de Cabildo 3A) no recibió los $259.699,75 de
agosto. Ahora cada parte rendida es una fila `SettledShare`, única por
(imputación, propietario): la base impide rendir dos veces al mismo titular
aunque dos operadores liquiden a la vez. `settledAt` pasa a significar "rendida a
todos sus titulares". `scripts/ops/backfill-settled-shares.ts` reconstruye el sellado
de liquidaciones emitidas antes del cambio (se corre una vez al migrar una base
existente). `scripts/tests/test-settlements.ts` controla los invariantes.

### 60. Cada peso es de quien era titular el día del cobro

Cierra la deuda D12. La titularidad tiene vigencia (`startDate` inclusive,
`endDate` exclusivo) y al editarla se cierra el reparto vigente en la fecha
indicada en vez de borrarlo. El reparto con el que nace una unidad vale "desde
siempre" (`SINCE_ALWAYS`). Un cambio retroactivo sobre cobros ya liquidados se
rechaza: el titular nuevo volvería a cobrar lo que ya se le giró al anterior.

### 61. La corrida diaria vive en un servicio y se dispara por cron con secreto

`runDaily` la usan la terminal y `/api/cron/daily`. El endpoint exige
`Authorization: Bearer $CRON_SECRET` comparado en tiempo constante, y sin el
secreto configurado queda apagado (503): no puede quedar abierto por omisión.

### 62. Los CSV neutralizan fórmulas

Una celda que empieza con `=`, `+`, `@` o tabulador se ejecuta en Excel. Los
nombres de contactos los carga cualquiera (hasta por importación), así que se
prefijan con apóstrofo. Un `-` seguido de dígito es un importe negativo y se
respeta.

### 63. Mercado Pago: el webhook avisa, la API decide

El cuerpo del webhook no se usa para nada más que saber qué pago consultar. El
importe, el estado y el contrato (`external_reference = lease:<id>`) se leen de
la API con el token de la inmobiliaria: un webhook falsificado no puede
registrar un cobro. La firma `x-signature` se valida si hay secreto cargado.
`Payment.externalId` es único por organización, así que un webhook repetido no
duplica el cobro. No hay modo simulado: un "pagado" falso le cancelaría deuda a
un inquilino que no pagó.

### 64. Todo id que viene del cliente se verifica contra la organización

Prisma no impide guardar una referencia a un contacto, usuario o publicación
de OTRA inmobiliaria: la clave foránea existe igual. `findForeignRef`
(`src/lib/services/org-refs.ts`) lo verifica en publicaciones, prospectos,
agenda y operaciones. Lo encontró la revisión, no los tests.

### 65. Desactivar un acceso corta las sesiones abiertas

La firma del token prueba que lo emitimos, no que el usuario siga habilitado.
`getSession` verifica en cada render que el usuario esté activo y que el token
sea posterior a `sessionsRevokedAt`, que se mueve al desactivar, restablecer o
cambiar la contraseña. Restablecer y desactivar solo operan sobre usuarios de
portal: antes un gerente podía tomar la cuenta de un administrador.

### 66. Venta en USD, alquiler en ARS, y nunca se suman

Las publicaciones y operaciones guardan su moneda. Todo total de honorarios o
precios se agrupa por moneda. El cruce con búsquedas exige misma moneda: un
presupuesto de 150.000 no es comparable entre dólares y pesos.

### 67. Email por Resend, con la clave de idempotencia del mensaje

Resend y no SMTP: es un `fetch` con JSON (sin dependencias ni puertos
bloqueados por el hosting) y acepta `Idempotency-Key`. El despachador manda
el id del mensaje como clave, así que un reintento tras un timeout en el que
Resend sí lo había recibido no duplica el aviso. 401/422 (clave o dominio mal)
fallan en el primer intento; 429 y 5xx se reintentan. La prueba de conexión
manda un email real a quien la aprieta: una clave de solo envío no puede
consultar nada más, y lo que suele fallar (el dominio sin verificar) solo
aparece al enviar.

La contraseña temporal del portal sale **directo**, no por la cola: la cola
guarda el cuerpo de cada mensaje, y la contraseña no puede quedar en la base en
texto plano.

### 68. La franja de envío es en hora argentina

`nextAllowedSlot` comparaba horas UTC como si fueran de acá: la franja "de 9 a
20" era en realidad de 6 a 17. Ahora calcula sobre UTC-3 (Argentina no tiene
horario de verano). Por lo mismo, la corrida diaria pasó a las 9:00 de
Argentina (12:00 UTC): a las 6 los avisos del día se agendaban para las 9 y
esperaban a la corrida del día siguiente.

### 69. Consorcios: un módulo aparte, no una variante de Inmuebles

Un edificio administrado tiene su propia plata (la cuenta del consorcio), sus
propias unidades funcionales con coeficiente y sus propios propietarios. Las
unidades de Inmuebles son las que la inmobiliaria alquila, con contratos y
titularidad con fechas. Mezclarlas obligaba a cargar como "unidad en alquiler"
cada departamento del edificio. Por eso: Consortium, ConsortiumUnit, gastos,
liquidaciones, cargos y cobros, y nada de eso toca la contabilidad de la
inmobiliaria (el consorcio lleva su propia caja).

### 70. La liquidación de expensas sella gastos y cobros, y se congela

Cada gasto y cada cobro entra en UNA liquidación: al emitir se marcan con su
`liquidationId`. La rendición de caja es entonces exacta: saldo anterior (el
final de la liquidación previa) + cobros sellados - gastos sellados. Los
totales, la caja y el fondo de reserva se guardan en la liquidación: es el
papel que se entregó y se reimprime igual. Solo se anula la última emitida,
porque la siguiente arrancó con sus saldos; anularla libera sus gastos y cobros.
El reparto por coeficiente usa `distribute` (resto mayor) sobre el
coeficiente en diezmilésimos: la suma por unidad es exactamente el total.

### 71. Intereses de expensas sin anatocismo

El interés por mora se calcula sobre el capital vencido: la deuda vencida
menos los intereses todavía impagos (art. 770 CCyC: no se capitalizan
intereses sin pacto). Los cobros se imputan primero a intereses (art. 903), y
con esa regla los intereses impagos salen de una resta (intereses cobrados -
pagos), sin tabla de imputaciones. Lo que todavía no venció no genera interés.

### 72. Cada cuota se factura con el alquiler de su período

`draftInvoice` usaba `currentRentCents` (el alquiler de hoy) para cualquier
período. Facturar un mes atrasado cobraba ajustes que todavía no regían; en la
demo, todas las cuotas desde agosto 2025 salían con el alquiler de septiembre
2026. Ahora `rentForPeriod` toma el último ajuste aplicado vigente al inicio
del mes (o el alquiler previo al primer ajuste).

### 73. Las notificaciones internas se ven en el tablero

Se escribían (derivaciones del bot, emergencias) pero ninguna pantalla las
leía. Ahora las de severidad WARN sin leer aparecen en "Requiere atención"
hasta que alguien toca "Listo".

### 74. Un evento con regla tiene que tener emisor

PAYMENT_RECEIVED y SETTLEMENT_ISSUED tenían reglas por defecto pero nadie
emitía el evento. `WIRED_EVENTS` lista los que sí se disparan; el editor de
reglas solo ofrece esos, y cada variable del texto se valida contra
`EVENT_VARIABLES`.

### 75. Registro abierto solo con código de invitación

Sin verificación de email a nivel plataforma, un alta pública fabrica cuentas
basura. `SIGNUP_CODE` vacío = cerrado; con valor, `/registro` crea la
inmobiliaria con el mismo servicio que `scripts/ops/create-org.ts`.

### 76. El link del calendario lleva su propia credencial

Un calendario no manda cookies: la URL es el id del usuario firmado con
AUTH_SECRET, y la firma incluye `sessionsRevokedAt`. Restablecer la
contraseña o desactivar al agente invalida el link.

### 77. Sueldos de consorcio: el sistema calcula, la escala la carga el administrador

Las escalas del CCT 589/10 cambian con cada paritaria. El administrador carga
básico, antigüedad por año y adicionales; el sistema calcula antigüedad por
años cumplidos, SAC proporcional y descuentos, y al emitir el recibo genera
los dos gastos del rubro 1 (neto y F.931) que entran en la próxima liquidación
de expensas. Las contribuciones del empleador se cargan del F.931 de AFIP.

### 78. Auditoría de seguridad (19-09-2026)

Revisado: las 93 acciones de servidor (todas con guarda salvo login, registro y
consulta pública), las 12 rutas de API, las 8 páginas imprimibles (sesión y,
en el portal, pertenencia del documento), las escrituras por id que viene del
formulario (todas verificadas contra la organización), SQL crudo (solo
parametrizado), secretos en el cliente (ninguno) y dependencias. Arreglado:

- **Rol vigente**: `getSession` toma el rol de la base; antes, bajarle el rol
  a alguien no le quitaba permisos hasta que vencía el token (7 días).
- **Webhook de WhatsApp**: aceptaba mensajes sin firma si faltaba el secreto de
  la app. Ahora la firma es obligatoria y solo cuentan las organizaciones cuyo
  secreto la validó (una inmobiliaria no puede inyectar mensajes en otra).
- **Fuerza bruta y spam**: límites en la base (atómicos, en UTC) para login,
  registro, consultas del sitio, cambio de contraseña y código de 2 pasos.
- **Encabezados**: CSP, X-Frame-Options, nosniff, Referrer-Policy,
  Permissions-Policy, COOP y HSTS; sin X-Powered-By.
- **Links**: emails, retorno de Mercado Pago, calendario y webhooks salen de
  APP_URL (obligatoria en producción), nunca del encabezado Host.
- **Equipo sin "Mi cuenta"**: el personal no podía cambiar su contraseña.
  Ahora sí, con mínimo de 10 caracteres.
- **Verificación en dos pasos (TOTP)** opcional para el equipo, probada contra
  los vectores del RFC 6238. Restablecer la contraseña desde Equipo la apaga
  (recuperación de cuenta).

Riesgos aceptados, anotados: CSP con 'unsafe-inline' (quitarlo requiere nonce
por pedido); un código de 2 pasos se puede reusar dentro de su minuto de
validez; el alta de usuarios revela si un email ya existe (hace falta ser
administrador o tener código de invitación); las vulnerabilidades de
`npm audit` restantes están en la CLI de Prisma (dependencia de desarrollo,
no entra en la imagen).

### 79. Sitio público: animado, pero sin JavaScript de más

Todas las animaciones del sitio (frases que rotan, collage flotante, carrusel
infinito de recién publicadas, marquesina de barrios, brillo de los botones)
son CSS puro en `src/app/p/site.css`, dentro de `@layer components` para que
las utilidades de Tailwind sigan ganando. El único componente de cliente es
el carrusel de fotos de la ficha. Con `prefers-reduced-motion` se apaga todo.
Las reservadas siguen en el sitio con la etiqueta "Reservada" (la consulta
sirve para quedar en lista de espera) pero no van al feed de portales.

### 80. Un solo número de WhatsApp para todo el equipo

La inmobiliaria atiende con un número y todos responden desde el panel, no
desde un teléfono: es lo único que permite supervisar. Cada conversación tiene
un responsable (o está en la cola sin asignar) y cada mensaje del equipo queda
firmado por quien lo escribió (`ChatMessage.userId`).

- **Quién escribe**: un vendedor, en las suyas o en las sin dueño; gerentes y
  administradores, en todas; el contable solo mira. Responder una sin dueño la
  toma. Evita que dos vendedores le contesten al mismo cliente.
- **Número nuevo = prospecto**: antes el bot (pensado para inquilinos) le
  decía "no te conozco" a un comprador. Ahora crea el prospecto (o lo cruza
  con uno abierto del mismo teléfono y hereda su vendedor), saluda y lo pasa
  al equipo.
- **Espera**: `awaitingSince` arranca al derivar o cuando el cliente escribe
  mientras lo atiende una persona, y se borra cuando alguien responde. El
  tiempo de respuesta por vendedor se calcula de los mensajes del día.
- **En vivo**: la pantalla consulta una huella de la bandeja cada 3 s y se
  redibuja solo si cambió. Con muchos usuarios a la vez, pasar a SSE.
- Los mensajes repetidos de Meta (reintentos del webhook) se descartan por id.
- Pendiente: si el número usa la app de WhatsApp Business en un teléfono a la
  vez (coexistencia), lo que se responda desde el teléfono no se ve en el
  panel hasta procesar los ecos de mensajes. Audios e imágenes todavía no entran.

### 81. Setter → closer, en dos pasos

El prospecto tiene setter (`assignedToId`) y, cuando está avanzado (calificado,
visita u oferta), el setter se lo pasa a un closer (`closerId`, `handedOffAt`)
con una nota: queda en la bitácora y el closer recibe el aviso en su tablero.
El closer registra la reserva (la operación nace con él como closer) o se lo
devuelve con el motivo. "Para cerrar" filtra lo que le pasaron a cada uno y
el ranking cuenta los pasados a cierre de cada setter.

### 82. Cada rol ve lo suyo, y el servidor lo exige

`NAV_ROLES` decide qué módulos ve cada rol; un layout por módulo redirige al
que entra por la dirección y las acciones rechazan. Vendedores: lo comercial.
Cobros, liquidaciones, consorcios, índices y reportes: administración, gerencia
y contable (antes cualquier vendedor podía emitir una liquidación). El tablero
muestra a cada uno sus cifras. Las pantallas que un rol no puede ver redirigen
en vez de dar error 500 (`requirePageRole`).

### 83. Revisión de lógica del 20-09-2026

Cuatro revisiones por área más una prueba de humo de 74 pantallas × 7 roles
(`scripts/dev/smoke.ts`). Arreglado: ajuste de alquiler aplicable a un contrato
de otra inmobiliaria; captador + closer por encima del 100% (la agencia quedaba
en negativo); dos operaciones a la vez sobre la misma publicación, dos recibos
de sueldo del mismo mes y la misma reparación descontada dos veces (locks de
Postgres por transacción, `lockFor`); en un condominio el segundo titular no
pagaba su parte de una reparación; editar una publicación con operación en
curso le cambiaba la moneda; corregir una orden terminada le movía la fecha;
webhooks de WhatsApp repetidos o simultáneos (`providerId` único, upsert de la
conversación, un solo prospecto y un solo saludo); los avisos personales ahora
los ve solo su destinatario; la consulta del sitio avisa al agente del aviso.

### 43. Plantillas en categoría UTILITY, no MARKETING

Meta cobra MARKETING mucho más caro. Un aviso de vencimiento se refiere a una
transacción en curso y califica legítimamente como UTILITY. Clasificarlo como
MARKETING "por las dudas" multiplicaría el costo sin necesidad.

---

### 84. El inquilino, con su piso y su departamento

`Unit.floor` existía pero nadie lo cargaba: el piso y la puerta vivían juntos
dentro de `label` ("3 B"). Ahora son dos datos (`floor` y `number`), una
migración los separó en los que ya estaban, y el alta de inquilino los elige
en cascada (edificio → piso → departamento), mostrando quién vive en cada uno
y sin dejar elegir los ocupados. La pantalla **Inquilinos** mira la cartera
desde la persona (quién vive dónde, cuánto debe, si puede entrar al portal);
el contrato sigue siendo el que ata unidad y persona, y se carga después con
la unidad ya precargada.

### 85. Ingreso por PIN, y por qué además pide el documento

Los inquilinos entran todos por `/ingresar` con **documento + PIN de 6
dígitos** (hash bcrypt, generado al azar por el equipo, se muestra una sola
vez). El documento no es un segundo secreto: es el nombre de usuario. Sin él,
probar PINs al azar entra en la cuenta de *cualquiera* (con 300 inquilinos,
uno de cada 3.300 intentos acierta); con él, cada intento apunta a una sola
persona. Tres límites: 5 por documento y 20 por IP cada 15 minutos, más un
contador por inmobiliaria que avisa en el tablero si alguien está probando al
azar. La sesión abierta con PIN dura 1 día y no 7. Solo abre cuentas de
portal: un PIN nunca entra a una cuenta del equipo.

**Riesgo aceptado y anotado (D32):** sigue siendo un solo factor. El revisor
de seguridad recomendó pedir un código al teléfono la primera vez en cada
dispositivo; no se hizo porque todavía no están cargadas las credenciales de
WhatsApp ni de email del cliente.

### 86. Nada sin forma de corregirse

Barrido de callejones sin salida: valores de índice (ICL, IPC, CER, CVS, UVA)
cargables y editables a mano con aviso de cuántos ajustes los usaron; agenda
editable, reprogramable y con "deshacer"; reclamos editables y reasignables a
otra unidad salvo que ya se hayan liquidado; nombre y email del equipo
editables; acceso al portal reactivable.

## Deuda técnica conocida

| # | Asunto | Impacto | Cuándo |
|---|---|---|---|
| D1 | ~~Asientos de partida doble~~ **CERRADA**: cada documento genera su asiento en la misma transacción (decisión 56) | — | Fase 3.1 ✅ |
| D2 | ~~Doble descuento de reparaciones~~ **CERRADA** en 2.4 | — | Fase 2.4 ✅ |
| D3 | El IPC no se importa automáticamente: el INDEC no expone una API equivalente. Hoy solo por `importIndexValues` | Medio | Fase 4 |
| D4 | ~~Alta y edición por interfaz~~ **CERRADA**: contactos, inmuebles, unidades y contratos ✅ | — | Fase 2.9 ✅ |
| D13 | ~~Rescindir contrato sin botón~~ **CERRADA**: bloque "Rescindir" en la ficha del contrato | — | Fase 2 ✅ |
| D14 | ~~Estado de cuenta imprimible~~ **CERRADA**: `/estado-de-cuenta/[leaseId]`, también desde el portal | — | Fase 2 ✅ |
| D12 | ~~Histórico de titularidad~~ **CERRADA**: vigencia por fechas, cada peso es de quien era titular el día del cobro (decisión 60) | — | Fase 3.7 ✅ |
| D5 | `refreshOverdueInvoices` recorre las cuotas de a una. Con 5.000 contratos hay que pasar a lotes | Bajo hoy | Fase 7 |
| D6 | El seed liquida solo el último período; las cobranzas históricas quedan sin rendir e inflan "sin rendir" en el tablero | Solo cosmético en la demo | Fase 1.21 |
| D9 | ~~Anular cobro y liquidación~~ **CERRADA**: con motivo obligatorio y contraasiento contable | — | Fase 2 ✅ |
| D11 | `listProperties` y `listContacts` traen las relaciones y agregan en memoria. Con 3 inmuebles es instantáneo; con 400 hay que pasar a agregaciones en SQL | Bajo hoy | Fase 7 |
| D10 | ~~Listado de cuotas sin paginar~~ **CERRADA**: 50 por página | — | Fase 2 ✅ |
| D15 | ~~Sin pantalla de automatizaciones ni bandeja~~ **CERRADA** | — | Fase 2.8c ✅ |
| D16 | ~~Email~~ **CERRADO** con Resend (avisos, prueba de conexión, contraseña temporal del portal). Falta SMS, que no tiene proveedor elegido | Bajo | Fase 2 |
| D17 | La identificación del contacto por teléfono compara en memoria contra todos los contactos, porque los teléfonos están guardados como los tipeó cada operador. Con carteras grandes hay que guardar el teléfono normalizado en una columna indexada | Medio | Fase 8 |
| D18 | Las plantillas de WhatsApp usan parámetros posicionales ({{1}}, {{2}}) y el orden se fija en `templateVariableOrder`. Es frágil por diseño de Meta: crear una plantilla con otro orden rompe el mensaje | Medio | Fase 2.8c |
| D19 | El bot no resume el historial viejo todavía: `Conversation.summary` existe pero nada lo escribe. Conversaciones largas van a crecer en costo | Bajo hoy | Fase 6 |
| D20 | ~~Portal: pagar y abrir reclamos~~ **CERRADA**: pago con Mercado Pago (4.4) y reclamos desde el portal, con el mismo servicio que el bot. Las emergencias y las derivaciones del bot aparecen en "Requiere atencion" del tablero hasta marcarlas como atendidas | — | ✅ |
| D21 | ~~Alta de usuarios de portal~~ **CERRADA**: desde la ficha del contacto, contraseña temporal mostrada una vez, revocación de sesiones | — | Fase 2 ✅ |
| D7 | Cobertura: 239 casos en 13 suites, incluidas contabilidad, liquidación por condómino, reportes, operaciones y Mercado Pago. El devengo y la imputación en cascada siguen sin pruebas unitarias propias (los cubren `verify:*`) | Medio | Fase 3 |
| D22 | Las operaciones de venta no generan asientos: son en USD y el libro es solo ARS (decisión 58) | Medio | Fase 8.6 |
| D23 | Mercado Pago: el tramo "consultar el pago en la API" no se probó contra Mercado Pago real (no hay credenciales ni red en desarrollo). Firma, idempotencia y caminos de error sí están probados | Medio | al cargar credenciales |
| D24 | ~~Fotos solo por URL~~ **CERRADA**: subida desde el formulario (varias, portada, cámara del celular), validada por bytes, a disco o a Spaces/S3 | — | ✅ |
| D25 | ~~Unidades en venta en la ocupación~~ **CERRADA**: una unidad a la venta y sin inquilino no cuenta como vacante | — | ✅ |
| D26 | `scripts/tests/test-accounting.ts` deja un cobro anulado en la base en cada corrida (efecto financiero neto cero) | Bajo | — |
| D27 | ~~Sueldos CCT 589/10~~ **CERRADA**: empleados, recibo de haberes (antigüedad, adicionales, SAC, descuentos) y gastos del rubro 1 automáticos. Falta: vacaciones, horas extra y liquidación final | Bajo | Fase 7.1c |
| D28 | ~~Expensas en el portal y por email~~ **CERRADA**: el propietario ve sus unidades, saldo y liquidaciones en el portal; "Enviar por email" encola un aviso por unidad (deduplicado, con reintentos) | — | ✅ |
| D29 | Consorcios: el fondo de reserva se acumula por lo liquidado (devengado), no por lo cobrado. Si una unidad no paga, el fondo informado es mayor que la plata efectivamente reservada | Bajo | Fase 7.1b |
| D30 | Saldo a favor: un cobro cargado a mano ya no puede superar la deuda; uno de Mercado Pago que sobra queda a cuenta sin aplicarse solo a la cuota siguiente (falta aplicarlo con su asiento) | Bajo | — |
| D31 | Audios, fotos y documentos de WhatsApp entran como nota ("[Mensaje de voz]"); falta descargarlos al panel desde la Graph API | Medio | — |
| D32 | El ingreso por PIN es un solo factor: falta el código al teléfono la primera vez en cada dispositivo (requiere WhatsApp o email configurados) | Medio | — |
| D8 | 3 vulnerabilidades `high` en el toolchain del CLI de Prisma (dev-only, no llegan al runtime) | Bajo | revisar al actualizar Prisma |

---

## Mapa del código

```
prisma/schema.prisma            modelos + migraciones versionadas
src/lib/
  money.ts / dates.ts           aritmética en centavos, fechas civiles UTC
  auth.ts                       sesión, guards por rol, revocación de sesiones
  navigation.ts                 barra lateral: Inicio, Comercial, Administración...
  domain/enums.ts, display.ts   ÚNICA fuente de verdad de estados y sus colores
  integrations/                 whatsapp.ts, mercadopago.ts, llm.ts, registry.ts
  services/
    listings.ts                 publicaciones, cruce con búsquedas, cara pública
    crm.ts / deals.ts / agenda.ts  prospectos, operaciones, agenda
    index-engine.ts             motor de ajuste (ICL/IPC/UVA)
    billing.ts / collections.ts devengo, punitorios, cobranza en cascada
    settlements.ts / ownership.ts  liquidación por condómino y titularidad con vigencia
    accounting.ts               partida doble, fondos de terceros, balances
    reports.ts                  reportes + toCsv
    daily-run.ts                corrida diaria (terminal y cron)
    org-refs.ts                 verificación de ids del cliente contra la organización
src/app/
  (app)/                        panel: tablero, agenda, publicaciones, prospectos,
                                operaciones, contratos, cobranzas, liquidaciones,
                                mantenimiento, inmuebles, contactos, reportes,
                                contabilidad, índices, automatizaciones...
  (portal)/                     portales de inquilino y propietario
  (print)/                      recibo, liquidación, estado de cuenta (A4)
  p/[orgSlug]/                  sitio público, ficha y consulta online (sin sesión)
  feed/[orgSlug]/               feed XML para portales
  api/cron/daily, api/webhooks/ whatsapp y mercadopago
scripts/
  seed.ts + seed-comercial.ts   cartera de demostración completa
  verify-*.ts                   auditorías contra la base real
  test-*.ts                     las 11 suites de `npm run test`
```

---

## Próximo paso concreto

1. **Mostrárselo a una inmobiliaria real.** Ya no queda nada por construir que
   cambie si una agencia dice que sí; lo que falta depende de sus credenciales
   y de su feedback.
2. **Cargar credenciales reales** (Mercado Pago de prueba, WhatsApp, Resend con
   el dominio verificado) y cerrar D23 con un pago de prueba de punta a punta.
3. **4.1 — Facturación electrónica ARCA** de los honorarios: necesita el
   certificado de la inmobiliaria y firmar CMS para WSAA (evaluar `node-forge`
   o un microservicio; `node:crypto` no firma PKCS#7).
4. **7.1b — Consorcios, segunda vuelta**: sueldos CCT 589/10 (D27).
