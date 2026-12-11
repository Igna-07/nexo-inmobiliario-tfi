import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runDaily } from "@/backend/services/system/daily-run";

/**
 * Disparador de la corrida diaria para un cron gestionado (ROADMAP 6.1).
 *
 * Se protege con `Authorization: Bearer <CRON_SECRET>`, que es lo que mandan
 * los cron gestionados (Vercel Cron, GitHub Actions, cron-job.org). Sin el
 * secreto configurado el endpoint queda APAGADO: un endpoint que recalcula la
 * mora de toda la cartera no puede quedar abierto por omision.
 *
 * Es POST y GET: Vercel Cron solo sabe hacer GET. No tiene efectos que un
 * prefetch pueda disparar sin querer, porque sin el encabezado responde 401.
 */
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET no configurado: el disparador esta deshabilitado." },
      { status: 503 },
    );
  }

  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  // Comparacion en tiempo constante: no filtra por timing cuantos caracteres
  // del secreto acerto un atacante.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const result = await runDaily();
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const GET = handle;
export const POST = handle;

// La corrida recorre toda la cartera y consulta al BCRA: puede tardar.
export const maxDuration = 300;
