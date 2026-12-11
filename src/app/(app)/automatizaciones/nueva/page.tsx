import type { Metadata } from "next";
import { requirePageRole } from "@/backend/auth/auth";
import { PageHeader } from "@/frontend/components/ui";
import { RuleForm } from "../rule-form";

export const metadata: Metadata = { title: "Nueva regla" };

/** Una regla nueva nace apagada: se activa desde la lista, despues de revisarla. */
export default async function NuevaReglaPage() {
  await requirePageRole("ADMIN", "MANAGER");
  return (
    <>
      <PageHeader title="Nueva regla" subtitle="Se crea apagada: activala desde la lista cuando este lista" />
      <RuleForm
        initial={{
          ruleId: "",
          name: "",
          event: "RENT_DUE_SOON",
          audience: "TENANT",
          channel: "WHATSAPP",
          offsetDays: -3,
          repeatEveryDays: 0,
          maxRepeats: 1,
          sendAfterHour: 9,
          sendBeforeHour: 20,
          sendOnWeekends: false,
          bodyTemplate: "Hola {{nombre}}, ",
          templateName: "",
        }}
      />
    </>
  );
}
