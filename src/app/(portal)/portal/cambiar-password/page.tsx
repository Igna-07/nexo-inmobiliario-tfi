import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";
import { requireSession } from "@/backend/auth/auth";
import { Card, CardBody, CardHeader } from "@/frontend/components/ui";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Cambiar contrasena" };

/**
 * Pantalla simple del portal para reemplazar la contrasena temporal (D21) por
 * una propia. La verificacion de rol la hace el layout del portal: cualquiera
 * que llegue aca ya es TENANT o LANDLORD con sesion valida.
 */
export default async function CambiarPasswordPage() {
  await requireSession();

  return (
    <>
      <Link
        href="/portal"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Volver a mi cuenta
      </Link>

      <Card className="mx-auto max-w-md">
        <CardHeader title="Cambiar contrasena" />
        <CardBody>
          <ChangePasswordForm />
        </CardBody>
        {/* Quien entra con documento y PIN no tiene contrasena que cambiar: la
            puerta de al lado va al PIN. */}
        <div
          className="border-t px-5 py-4"
          style={{ borderColor: "var(--border)" }}
        >
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Si entras con tu documento y un PIN, cambialo aca.
          </p>
          <Link
            href="/ingresar/cambiar-pin"
            className="inline-flex items-center gap-1.5 py-2 text-xs font-medium"
            style={{ color: "var(--accent-text)" }}
          >
            <KeyRound size={13} />
            Cambiar mi PIN
          </Link>
        </div>
      </Card>
    </>
  );
}
