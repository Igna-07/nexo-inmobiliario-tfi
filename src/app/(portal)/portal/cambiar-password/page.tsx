import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { Card, CardBody, CardHeader } from "@/components/ui";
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
      </Card>
    </>
  );
}
