"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { submitInquiryAction, type InquiryState } from "@/backend/actions/sitio-publico";

/**
 * Formulario de consulta de la ficha publica. Colores literales, como el resto
 * de la ficha: es una pagina para el publico, no usa el tema del panel.
 */
export function InquiryForm({ orgSlug, code }: { orgSlug: string; code: string }) {
  const [state, formAction] = useActionState<InquiryState, FormData>(
    submitInquiryAction,
    {},
  );

  if (state.ok) {
    return (
      <div className="rounded-xl p-4 text-sm" style={{ background: "#E3ECE6", color: "#1F4D3A" }}>
        Gracias. Recibimos tu consulta y te vamos a contactar a la brevedad.
      </div>
    );
  }

  const input =
    "w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[#1F4D3A]";
  const err = (k: string) =>
    state.fieldErrors?.[k] ? (
      <p className="mt-1 text-xs" style={{ color: "#9E2A2B" }}>
        {state.fieldErrors[k]}
      </p>
    ) : null;

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="code" value={code} />
      {/* Campo trampa para bots: oculto a la vista y a los lectores de pantalla. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px" }}>
        <label>
          No completar
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <div>
        <label className="text-xs font-medium" style={{ color: "#3A372F" }}>
          Nombre
          <input name="fullName" required maxLength={120} className={input} style={{ borderColor: "#CFC7B7", background: "#fff" }} />
        </label>
        {err("fullName")}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="text-xs font-medium" style={{ color: "#3A372F" }}>
            Teléfono
            <input name="phone" type="tel" maxLength={40} className={input} style={{ borderColor: "#CFC7B7", background: "#fff" }} />
          </label>
          {err("phone")}
        </div>
        <div>
          <label className="text-xs font-medium" style={{ color: "#3A372F" }}>
            Email
            <input name="email" type="email" maxLength={160} className={input} style={{ borderColor: "#CFC7B7", background: "#fff" }} />
          </label>
          {err("email")}
        </div>
      </div>
      <div>
        <label className="text-xs font-medium" style={{ color: "#3A372F" }}>
          Mensaje
          <textarea
            name="message"
            rows={3}
            maxLength={1000}
            defaultValue="Hola, me interesa esta propiedad. ¿Cuándo la puedo visitar?"
            className={input}
            style={{ borderColor: "#CFC7B7", background: "#fff" }}
          />
        </label>
      </div>
      {state.error ? (
        <p className="text-sm" style={{ color: "#9E2A2B" }}>
          {state.error}
        </p>
      ) : null}
      <SubmitButton />
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="h-11 w-full rounded-lg text-sm font-semibold text-white disabled:opacity-60"
      style={{ background: "#1F4D3A" }}
    >
      {pending ? "Enviando..." : "Enviar consulta"}
    </button>
  );
}
