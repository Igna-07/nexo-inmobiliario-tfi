import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { PageHeader } from "@/frontend/components/ui";
import { ContactForm, EMPTY_CONTACT } from "../contact-form";

export const metadata: Metadata = { title: "Nuevo contacto" };

export default async function NuevoContactoPage({
  searchParams,
}: PageProps<"/contactos/nuevo">) {
  await requireStaff();
  const params = await searchParams;

  // Permite llegar con un rol preseleccionado desde el listado filtrado:
  // /contactos/nuevo?rol=propietarios ya viene con el check puesto.
  const rol = typeof params.rol === "string" ? params.rol : "";

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/contactos"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        Contactos
      </Link>

      <PageHeader
        title="Nuevo contacto"
        subtitle="Propietario, inquilino, garante o proveedor"
      />

      <ContactForm
        mode="create"
        initial={{
          ...EMPTY_CONTACT,
          isOwner: rol === "propietarios",
          isTenant: rol === "inquilinos",
          isGuarantor: rol === "garantes",
          isVendor: rol === "proveedores",
        }}
      />
    </div>
  );
}
