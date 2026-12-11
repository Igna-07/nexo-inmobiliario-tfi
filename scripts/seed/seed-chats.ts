import { db } from "@/backend/database/db";

/**
 * Bandeja de WhatsApp de demostracion: compradores e interesados escribiendo
 * al numero de la inmobiliaria, repartidos entre los vendedores. Hay chats al
 * dia, uno que espera hace rato (lo que un gerente tiene que ver) y dos
 * consultas nuevas en la cola sin asignar.
 */

type Turn = [role: "USER" | "ASSISTANT" | "AGENT", minutesAgo: number, body: string];

interface ChatSpec {
  name: string;
  phone: string;
  agent: string | null;
  interest: "BUY" | "RENT";
  leadStatus: string;
  closed?: boolean;
  turns: Turn[];
}

const GREETING = (name: string) =>
  `¡Hola ${name}! Gracias por escribir a Renta Propiedades. En un momento te responde alguien del equipo.`;

const CHATS: ChatSpec[] = [
  {
    name: "Martina Sosa",
    phone: "5491155502211",
    agent: "Lucas Ferrari",
    interest: "RENT",
    leadStatus: "CONTACTED",
    turns: [
      ["USER", 52, "Hola! Vi el 2 ambientes de Palermo con balcón, sigue disponible?"],
      ["ASSISTANT", 52, GREETING("Martina")],
      ["AGENT", 47, "Hola Martina, soy Lucas de Renta. Sí, está disponible. ¿Para cuándo lo necesitarías?"],
      ["USER", 40, "Para el 1 de octubre. Aceptan garantía de seguro de caución?"],
      ["AGENT", 36, "Sí, aceptamos seguro de caución o garantía propietaria. ¿Querés verlo esta semana?"],
      ["USER", 4, "Dale! Puedo el jueves a la tarde, tipo 18?"],
    ],
  },
  {
    name: "Federico Díaz",
    phone: "5491155503322",
    agent: "Valentina Rios",
    interest: "BUY",
    leadStatus: "VISIT_SCHEDULED",
    turns: [
      ["USER", 180, "Buenas, me interesa la casa con pileta en Núñez. Acepta permuta?"],
      ["ASSISTANT", 180, GREETING("Federico")],
      ["AGENT", 171, "Hola Federico, soy Valentina. El propietario no toma permuta, pero hay margen para conversar el precio."],
      ["USER", 160, "Ok. La quiero ver con mi señora"],
      ["AGENT", 155, "Perfecto. Te agendo el sábado a las 11 en la propiedad. Te paso la dirección exacta el viernes."],
      ["USER", 150, "Genial, gracias!"],
      ["AGENT", 149, "A vos. Cualquier cosa me escribís por acá 🙌"],
    ],
  },
  {
    name: "Julieta Paz",
    phone: "5491155504433",
    agent: "Tomas Rey",
    interest: "BUY",
    leadStatus: "QUALIFIED",
    turns: [
      ["USER", 1500, "Hola, estoy buscando un monoambiente para inversión, hasta USD 140.000"],
      ["ASSISTANT", 1500, GREETING("Julieta")],
      ["AGENT", 1480, "Hola Julieta, soy Tomás. Tenemos uno a estrenar en Colegiales a USD 132.000, apto profesional."],
      ["USER", 1470, "Me interesa. Qué renta da alquilado?"],
      ["AGENT", 1440, "Ronda el 5% anual en dólares. Te paso fotos y el plano."],
      ["USER", 38, "Tomás, lo pensé y quiero hacer una oferta. Me llamás?"],
    ],
  },
  {
    name: "Gonzalo Méndez",
    phone: "5491155505544",
    agent: "Lucas Ferrari",
    interest: "BUY",
    leadStatus: "OFFER",
    turns: [
      ["USER", 1300, "Lucas, el propietario respondió la oferta del PH?"],
      ["AGENT", 1290, "Todavía no, hoy a la tarde lo llamo y te cuento."],
      ["AGENT", 900, "Gonzalo: acepta USD 182.000 con seña del 10%. ¿Avanzamos?"],
      ["USER", 880, "Sí! Cómo seguimos?"],
      ["AGENT", 870, "Te llamo mañana temprano para coordinar la firma de la reserva."],
    ],
  },
  {
    name: "Camila Herrera",
    phone: "5491155506655",
    agent: null,
    interest: "BUY",
    leadStatus: "NEW",
    turns: [
      ["USER", 11, "Hola, vi en Zonaprop la casa de Villa Devoto. Sigue a la venta?"],
      ["ASSISTANT", 11, GREETING("Camila")],
      ["USER", 9, "Tiene cochera para dos autos?"],
    ],
  },
  {
    name: "Bruno Castillo",
    phone: "5491155507766",
    agent: null,
    interest: "RENT",
    leadStatus: "NEW",
    turns: [
      ["USER", 2, "Buenas! Tienen algo en alquiler en Caballito cerca del subte?"],
      ["ASSISTANT", 2, GREETING("Bruno")],
    ],
  },
  {
    name: "Sofía Luna",
    phone: "5491155508877",
    agent: "Valentina Rios",
    interest: "RENT",
    leadStatus: "LOST",
    closed: true,
    turns: [
      ["USER", 3000, "Hola, el loft de Chacarita admite mascotas?"],
      ["AGENT", 2990, "Hola Sofía, lamentablemente el reglamento no permite mascotas."],
      ["USER", 2980, "Uh, qué pena. Gracias igual!"],
    ],
  },
];

export async function seedChats(orgId: string): Promise<void> {
  const staff = await db.user.findMany({
    where: { orgId, role: { in: ["AGENT", "MANAGER", "ADMIN"] } },
    select: { id: true, fullName: true },
  });
  const byName = new Map(staff.map((u) => [u.fullName, u.id]));
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

  for (const c of CHATS) {
    const agentId = c.agent ? (byName.get(c.agent) ?? null) : null;
    const lastUser = Math.min(...c.turns.filter((t) => t[0] === "USER").map((t) => t[1]));
    const last = c.turns[c.turns.length - 1]!;
    // Espera a una persona si lo ultimo que llego del cliente no tuvo respuesta del equipo.
    const lastAgent = c.turns.filter((t) => t[0] === "AGENT").map((t) => t[1]);
    const answered = lastAgent.length > 0 && Math.min(...lastAgent) < lastUser;
    const firstUnanswered = c.turns
      .filter((t) => t[0] === "USER" && (lastAgent.length === 0 || t[1] < Math.min(...lastAgent)))
      .map((t) => t[1]);

    const lead = await db.lead.create({
      data: {
        orgId,
        fullName: c.name,
        phone: `+${c.phone}`,
        source: "WHATSAPP",
        interest: c.interest,
        status: c.leadStatus,
        assignedToId: agentId,
        budgetCurrency: c.interest === "BUY" ? "USD" : "ARS",
        message: c.turns[0]![2],
        lostReason: c.leadStatus === "LOST" ? "No admiten mascotas" : null,
      },
    });

    const conversation = await db.conversation.create({
      data: {
        orgId,
        channel: "WHATSAPP",
        address: c.phone,
        leadId: lead.id,
        assignedToId: agentId,
        handledBy: c.closed ? "CLOSED" : "HUMAN",
        windowExpiresAt: new Date(ago(lastUser).getTime() + 24 * 3_600_000),
        lastMessageAt: ago(last[1]),
        escalatedAt: ago(c.turns[0]![1]),
        escalationReason: "Consulta nueva por WhatsApp",
        awaitingSince: !c.closed && !answered ? ago(Math.max(...firstUnanswered)) : null,
      },
    });

    await db.chatMessage.createMany({
      data: c.turns.map(([role, minutes, body]) => ({
        conversationId: conversation.id,
        role,
        body,
        userId: role === "AGENT" ? agentId : null,
        createdAt: ago(minutes),
      })),
    });
  }

  console.log(`  ${CHATS.length} conversaciones de WhatsApp con compradores e interesados.`);
}
