"use client";

import { Button, Card, CardBody } from "@/frontend/components/ui";

/**
 * Red de contencion del portal.
 *
 * Un inquilino que entra a ver cuanto debe no tiene como interpretar una
 * pantalla en blanco: le decimos que fue nuestro, que no perdio ningun pago, y
 * le damos un boton para reintentar.
 */
export default function PortalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Card className="mx-auto max-w-md">
      <CardBody className="text-center">
        <p className="caps" style={{ color: "var(--text-muted)" }}>
          Algo se rompio
        </p>
        <h1 className="mt-2 font-serif text-3xl leading-tight font-normal tracking-tight">
          No pudimos mostrar tu cuenta
        </h1>
        <p className="mt-3 text-sm" style={{ color: "var(--text-muted)" }}>
          Fue un problema nuestro, no tuyo: no se perdio ningun pago ni ningun
          reclamo. Proba de nuevo y, si sigue pasando, escribinos o llamanos al
          telefono de arriba.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button size="lg" className="h-11" onClick={reset}>
            Probar de nuevo
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
