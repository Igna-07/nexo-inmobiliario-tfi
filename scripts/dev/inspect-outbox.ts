import "dotenv/config";
import { db } from "@/backend/database/db";
import { formatDate } from "@/shared/utils/dates";

/** Muestra que hay en la cola de salida y por que. */
async function main() {
  const rules = await db.automationRule.findMany({
    orderBy: { event: "asc" },
    select: {
      name: true,
      event: true,
      offsetDays: true,
      repeatEveryDays: true,
      channel: true,
      audience: true,
      isActive: true,
    },
  });

  console.log("\nREGLAS CARGADAS");
  console.log("-".repeat(96));
  for (const r of rules) {
    console.log(
      `${r.isActive ? "ON " : "off"}  ${r.event.padEnd(20)} ${String(r.offsetDays).padStart(4)}d  ` +
        `${r.channel.padEnd(9)} ${r.audience.padEnd(7)}  ${r.name}`,
    );
  }

  const messages = await db.outboundMessage.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      channel: true,
      toAddress: true,
      status: true,
      dedupeKey: true,
      body: true,
      lastError: true,
      scheduledFor: true,
    },
  });

  console.log(`\nCOLA DE SALIDA (${messages.length} mensajes)`);
  console.log("-".repeat(96));

  if (messages.length === 0) {
    console.log("  vacia");
  }

  for (const m of messages) {
    const evento = m.dedupeKey.split(":")[0];
    console.log(
      `${m.status.padEnd(10)} ${m.channel.padEnd(9)} ${String(evento).padEnd(18)} -> ${m.toAddress.slice(0, 30)}`,
    );
    if (m.body) console.log(`           "${m.body.slice(0, 110)}"`);
    if (m.lastError) console.log(`           ERROR: ${m.lastError}`);
  }

  const byChannel = await db.outboundMessage.groupBy({
    by: ["channel", "status"],
    _count: { _all: true },
  });

  console.log("\nRESUMEN POR CANAL");
  console.log("-".repeat(96));
  for (const g of byChannel) {
    console.log(`  ${g.channel.padEnd(10)} ${g.status.padEnd(10)} ${g._count._all}`);
  }

  // Contexto: por que se encolo (o no) cada aviso de mora.
  const invoices = await db.invoice.findMany({
    where: { status: { in: ["ISSUED", "PARTIAL", "OVERDUE"] } },
    orderBy: { dueDate: "asc" },
    select: { number: true, dueDate: true, totalCents: true, paidCents: true },
  });

  const now = new Date();
  console.log("\nCUOTAS IMPAGAS (para entender la regla de mora cada 7 dias)");
  console.log("-".repeat(96));
  for (const i of invoices) {
    const daysLate = Math.floor(
      (now.getTime() - i.dueDate.getTime()) / 86_400_000,
    );
    const elapsed = daysLate - 3; // offsetDays de la regla de mora
    const toca = elapsed >= 0 && elapsed % 7 === 0;
    console.log(
      `  ${i.number}  vencio ${formatDate(i.dueDate)}  ${String(daysLate).padStart(3)} dias de mora  ` +
        `ciclo=${elapsed}  ${toca ? "<-- HOY TOCA AVISO" : ""}`,
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
