"use client";

import { useActionState, useEffect, useRef, type KeyboardEvent } from "react";
import { useFormStatus } from "react-dom";
import { Send } from "lucide-react";
import { Alert, Button } from "@/frontend/components/ui";
import { WHATSAPP_WINDOW_HOURS } from "@/shared/domain/automation-enums";
import { replyAction, type ChatState } from "@/backend/actions/conversaciones";

/**
 * Caja de texto para responder.
 *
 * Enter envia, Shift+Enter hace un salto de linea. El textarea es un
 * elemento sin estado de React (se limpia con `form.reset()`, no con
 * `value`), asi que un `router.refresh()` disparado por `LiveRefresh` no
 * pisa lo que el vendedor esta escribiendo a medio terminar.
 */
export function Composer({
  conversationId,
  windowOpen,
}: {
  conversationId: string;
  windowOpen: boolean;
}) {
  const [state, formAction] = useActionState<ChatState, FormData>(replyAction, {});
  const formRef = useRef<HTMLFormElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      textRef.current?.focus();
    }
  }, [state]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  }

  return (
    <div className="border-t p-3" style={{ borderColor: "var(--border)" }}>
      {state.error ? (
        <div className="mb-2">
          <Alert tone="danger">{state.error}</Alert>
        </div>
      ) : null}

      <form ref={formRef} action={formAction} className="flex items-end gap-2">
        <input type="hidden" name="conversationId" value={conversationId} />
        <textarea
          ref={textRef}
          name="text"
          rows={1}
          disabled={!windowOpen}
          onKeyDown={onKeyDown}
          placeholder={windowOpen ? "Escribi un mensaje..." : "Ventana de 24 h cerrada"}
          className="block max-h-32 flex-1 resize-none rounded-lg border bg-[var(--surface)] px-3 py-2 text-sm placeholder:text-[var(--text-subtle)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
          style={{ borderColor: "var(--border-strong)" }}
        />
        <SendButton disabled={!windowOpen} />
      </form>

      {!windowOpen ? (
        <p className="mt-2 text-xs" style={{ color: "var(--text-subtle)" }}>
          Pasaron mas de {WHATSAPP_WINDOW_HOURS} horas desde el ultimo mensaje del cliente.
          WhatsApp no permite escribir texto libre fuera de esa ventana: hay que usar una
          plantilla aprobada.
        </p>
      ) : null}
    </div>
  );
}

function SendButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={disabled || pending} aria-label="Enviar">
      <Send size={14} />
    </Button>
  );
}
