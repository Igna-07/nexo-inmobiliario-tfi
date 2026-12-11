import { NextResponse } from "next/server";
import { db } from "@/backend/database/db";

/**
 * Verificacion de salud para el balanceador o la plataforma de hosting.
 *
 * Consulta la base de verdad: un proceso vivo que no llega a PostgreSQL no
 * esta sano, y es justo lo que hay que detectar para reiniciarlo.
 */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
