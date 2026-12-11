import type { Metadata } from "next";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { USER_ROLE_LABELS, type UserRole } from "@/shared/domain/enums";
import { Card, CardBody, CardHeader, PageHeader } from "@/frontend/components/ui";
import { ChangePasswordForm } from "../../(portal)/portal/cambiar-password/change-password-form";
import { TwoFactor } from "./two-factor";

export const metadata: Metadata = { title: "Mi cuenta" };

/** Cuenta del usuario del equipo: su contrasena y la verificacion en dos pasos. */
export default async function CuentaPage() {
  const session = await requireStaff();
  const user = await db.user.findUniqueOrThrow({
    where: { id: session.userId },
    select: { fullName: true, email: true, role: true, totpEnabledAt: true },
  });

  return (
    <>
      <PageHeader
        title="Mi cuenta"
        subtitle={`${user.fullName} · ${user.email} · ${USER_ROLE_LABELS[user.role as UserRole] ?? user.role}`}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Cambiar contrasena" subtitle="Cierra las demas sesiones abiertas" />
          <CardBody>
            <ChangePasswordForm />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Verificacion en dos pasos" subtitle="Un codigo del celular ademas de la contrasena" />
          <CardBody>
            <TwoFactor enabled={Boolean(user.totpEnabledAt)} />
          </CardBody>
        </Card>
      </div>
    </>
  );
}
