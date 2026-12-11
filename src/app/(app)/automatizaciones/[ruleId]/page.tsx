import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageRole } from "@/backend/auth/auth";
import { db } from "@/backend/database/db";
import { PageHeader } from "@/frontend/components/ui";
import { RuleForm } from "../rule-form";

export const metadata: Metadata = { title: "Editar regla" };

export default async function EditarReglaPage({ params }: PageProps<"/automatizaciones/[ruleId]">) {
  const session = await requirePageRole("ADMIN", "MANAGER");
  const { ruleId } = await params;
  const rule = await db.automationRule.findFirst({ where: { id: ruleId, orgId: session.orgId } });
  if (!rule) notFound();

  return (
    <>
      <PageHeader title="Editar regla" subtitle={rule.name} />
      <RuleForm
        initial={{
          ruleId: rule.id,
          name: rule.name,
          event: rule.event,
          audience: rule.audience,
          channel: rule.channel,
          offsetDays: rule.offsetDays,
          repeatEveryDays: rule.repeatEveryDays,
          maxRepeats: rule.maxRepeats,
          sendAfterHour: rule.sendAfterHour,
          sendBeforeHour: rule.sendBeforeHour,
          sendOnWeekends: rule.sendOnWeekends,
          bodyTemplate: rule.bodyTemplate ?? "",
          templateName: rule.templateName ?? "",
        }}
      />
    </>
  );
}
