import { redirect } from "next/navigation";
import { destroySession, getSession } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { Sidebar } from "@/frontend/components/layout/sidebar";
import { SearchPalette } from "@/frontend/components/search-palette";
import {
  USER_ROLE_LABELS,
  isStaffRole,
  type UserRole,
} from "@/shared/domain/enums";

/**
 * Shell del panel interno.
 *
 * La verificacion de sesion vive aca, en el layout del grupo de rutas: toda
 * pantalla debajo de (app) queda protegida por construccion, sin depender de
 * que cada pagina se acuerde de comprobarlo.
 */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await getSession();
  if (!session) redirect("/login");

  // Inquilinos y propietarios no trabajan aca: van a su portal. Redirigir en el
  // layout evita que cada pantalla del panel tenga que rechazarlos con un error.
  if (!isStaffRole(session.role)) redirect("/portal");

  /**
   * La sesion tiene que apuntar a una organizacion y a un usuario que sigan
   * existiendo.
   *
   * El token va firmado y es valido durante siete dias, pero eso no garantiza
   * que lo que nombra siga en la base. Si no se verifica, una sesion huerfana
   * (por ejemplo despues de correr el seed, que borra y recrea la organizacion
   * con un id nuevo) muestra TODAS las pantallas vacias en silencio: las
   * consultas filtran por un orgId que ya no existe y devuelven cero filas sin
   * error. El operador cree que perdio los datos.
   *
   * Verificar aca cuesta una consulta por navegacion y convierte una falla
   * silenciosa y confusa en un pedido de iniciar sesion de nuevo.
   */
  const org = await db.organization.findUnique({
    where: { id: session.orgId },
    select: { name: true },
  });

  if (!org) {
    await destroySession();
    redirect("/login?motivo=sesion-invalida");
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <Sidebar
        orgName={org.name}
        userName={session.fullName}
        userRole={USER_ROLE_LABELS[session.role as UserRole] ?? session.role}
        role={session.role}
      />
      <SearchPalette />
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1400px] px-5 py-6 lg:px-8 lg:py-8">
          {children}
        </div>
      </main>
    </div>
  );
}
