"use client";

import { useState, useTransition } from "react";
import { Eye, Play, Send } from "lucide-react";
import { Alert, Button, Card, CardBody, CardHeader } from "@/frontend/components/ui";
import {
  dispatchNowAction,
  previewRunAction,
  runNowAction,
  type AutomationState,
} from "@/backend/actions/automatizaciones";

/**
 * Panel de ejecucion manual.
 *
 * En produccion el motor lo dispara un cron, pero la ejecucion a mano importa
 * por dos razones: probar una regla recien creada sin esperar al dia siguiente,
 * y ponerse al dia despues de una caida.
 *
 * La vista previa va primero y separada del boton de correr: una regla mal
 * configurada puede escribirle a toda la cartera, y eso no se deshace.
 */
export function RunPanel() {
  const [state, setState] = useState<AutomationState>({});
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<AutomationState>) =>
    startTransition(async () => setState(await action()));

  return (
    <div className="space-y-6 xl:sticky xl:top-6">
      <Card>
        <CardHeader
          title="Ejecutar ahora"
          subtitle="En produccion lo dispara un cron diario"
        />
        <CardBody className="space-y-3">
          {state.error ? <Alert tone="danger">{state.error}</Alert> : null}
          {state.ok && state.message ? (
            <Alert tone="ok">{state.message}</Alert>
          ) : null}

          <Button
            variant="secondary"
            className="w-full"
            disabled={pending}
            onClick={() => run(previewRunAction)}
          >
            <Eye size={14} />
            Ver que se enviaria
          </Button>

          <Button
            className="w-full"
            disabled={pending}
            onClick={() => run(runNowAction)}
          >
            <Play size={14} />
            Evaluar reglas y encolar
          </Button>

          <Button
            variant="secondary"
            className="w-full"
            disabled={pending}
            onClick={() => run(dispatchNowAction)}
          >
            <Send size={14} />
            Despachar la cola
          </Button>

          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            Evaluar es seguro de repetir: cada aviso lleva una clave que impide
            que el mismo hecho genere dos mensajes.
          </p>
        </CardBody>
      </Card>

      {state.preview && state.preview.length > 0 ? (
        <Card>
          <CardHeader
            title="Vista previa"
            subtitle={`${state.preview.length} mensajes`}
          />
          <CardBody>
            <ul className="space-y-3">
              {state.preview.map((p, i) => (
                <li
                  key={i}
                  className="border-b pb-3 last:border-0 last:pb-0"
                  style={{ borderColor: "var(--border)" }}
                >
                  <p className="tnum text-xs font-medium">{p.to}</p>
                  <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                    {p.body}
                  </p>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
