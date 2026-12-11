import { NextResponse } from "next/server";
import { destroySession } from "@/backend/auth/auth";

/**
 * Cierre de sesion.
 *
 * Es POST y no GET a proposito: un GET podria dispararse desde un <img> o un
 * prefetch del navegador y desloguear al usuario sin que lo pidiera.
 */
export async function POST(request: Request) {
  await destroySession();
  return NextResponse.redirect(new URL("/login", request.url), {
    status: 303,
  });
}
