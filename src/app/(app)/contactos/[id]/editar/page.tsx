import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireStaff } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { PageHeader } from "@/frontend/components/ui";
import { ContactForm } from "../../contact-form";

export const metadata: Metadata = { title: "Editar contacto" };

export default async function EditarContactoPage({
  params,
}: PageProps<"/contactos/[id]/editar">) {
  const session = await requireStaff();
  const { id } = await params;

  const contact = await db.contact.findFirst({
    where: { id, orgId: session.orgId },
  });
  if (!contact) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href={`/contactos/${contact.id}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <ArrowLeft size={14} />
        {contact.displayName}
      </Link>

      <PageHeader title="Editar contacto" subtitle={contact.displayName} />

      <ContactForm
        mode="edit"
        initial={{
          id: contact.id,
          kind: contact.kind,
          firstName: contact.firstName ?? "",
          lastName: contact.lastName ?? "",
          companyName: contact.companyName ?? "",
          docType: contact.docType ?? "DNI",
          docNumber: contact.docNumber ?? "",
          taxStatus: contact.taxStatus ?? "",
          email: contact.email ?? "",
          phone: contact.phone ?? "",
          altPhone: contact.altPhone ?? "",
          addressLine: contact.addressLine ?? "",
          city: contact.city ?? "",
          province: contact.province ?? "",
          postalCode: contact.postalCode ?? "",
          isOwner: contact.isOwner,
          isTenant: contact.isTenant,
          isGuarantor: contact.isGuarantor,
          isVendor: contact.isVendor,
          bankName: contact.bankName ?? "",
          bankCbu: contact.bankCbu ?? "",
          bankAlias: contact.bankAlias ?? "",
          bankHolder: contact.bankHolder ?? "",
          notes: contact.notes ?? "",
        }}
      />
    </div>
  );
}
