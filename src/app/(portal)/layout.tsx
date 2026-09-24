import { redirect } from "next/navigation";
import { destroySession, getSession } from "@/lib/auth";
import { db } from "@/lib/db";
import { PortalHeader } from "@/components/portal-header";

/**
 * Shell del portal externo.
 *
 * Lo usan inquilinos y propietarios, que NO son empleados de la inmobiliaria.
 * Tres cuidados que no tiene el panel interno:
 *
 *   1. Solo entran los roles TENANT y LANDLORD. Un usuario del staff que llega
 *      aca se va al panel, que es donde tiene que trabajar.
 *
 *   2. La sesion tiene que tener `contactId`. Sin ficha de contacto no hay a
 *      quien mostrarle datos, y dejar pasar significaria mostrar los de otro.
 *
 *   3. Se verifica que el contacto siga existiendo. Un inquilino dado de baja
 *      no puede seguir consultando con una cookie vieja.
 */
export default async function PortalLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/login");

  if (session.role !== "TENANT" && session.role !== "LANDLORD") {
    redirect("/tablero");
  }

  if (!session.contactId) {
    await destroySession();
    redirect("/login?motivo=sesion-invalida");
  }

  const [org, contact] = await Promise.all([
    db.organization.findUnique({
      where: { id: session.orgId },
      select: { name: true, phone: true, email: true },
    }),
    db.contact.findFirst({
      where: { id: session.contactId, orgId: session.orgId },
      select: { id: true, displayName: true },
    }),
  ]);

  if (!org || !contact) {
    await destroySession();
    redirect("/login?motivo=sesion-invalida");
  }

  return (
    <div className="min-h-screen">
      <PortalHeader
        orgName={org.name}
        orgPhone={org.phone}
        orgEmail={org.email}
        userName={contact.displayName}
        isOwner={session.role === "LANDLORD"}
      />
      <main className="mx-auto max-w-4xl px-5 py-8 lg:px-6">{children}</main>
    </div>
  );
}
