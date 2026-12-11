import "dotenv/config";
import { db } from "@/backend/database/db";

/** Imprime enlaces utiles para revisar el sistema a mano. */
async function main() {
  const [payment, settlement, lease, property, contact] = await Promise.all([
    db.payment.findFirst({
      where: { status: { not: "VOID" }, allocations: { some: {} } },
      orderBy: { paymentDate: "desc" },
      select: { id: true, receiptNumber: true },
    }),
    db.ownerSettlement.findFirst({
      orderBy: { createdAt: "desc" },
      select: { id: true, number: true },
    }),
    db.lease.findFirst({ where: { status: "ACTIVE" }, select: { id: true, number: true } }),
    db.property.findFirst({ select: { id: true, name: true } }),
    db.contact.findFirst({ where: { isOwner: true }, select: { id: true, displayName: true } }),
  ]);

  const base = "http://localhost:3000";
  const rows: [string, string][] = [
    ["Tablero", `${base}/tablero`],
    ["Contratos", `${base}/contratos`],
    ["  ficha", `${base}/contratos/${lease?.id ?? ""}`],
    ["  nuevo", `${base}/contratos/nuevo`],
    ["Cobranzas", `${base}/cobranzas`],
    ["Liquidaciones", `${base}/liquidaciones`],
    ["Indices", `${base}/indices`],
    ["Inmuebles", `${base}/inmuebles`],
    ["  ficha", `${base}/inmuebles/${property?.id ?? ""}`],
    ["Contactos", `${base}/contactos`],
    ["  ficha propietario", `${base}/contactos/${contact?.id ?? ""}`],
    [`Recibo ${payment?.receiptNumber ?? ""}`, `${base}/recibos/${payment?.id ?? ""}`],
    [`Liquidacion ${settlement?.number ?? ""}`, `${base}/liquidaciones/${settlement?.id ?? ""}`],
  ];

  for (const [label, url] of rows) console.log(`${label.padEnd(24)} ${url}`);
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
