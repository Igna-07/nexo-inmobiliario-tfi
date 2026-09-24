"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Check } from "lucide-react";
import { Button } from "@/components/ui";
import { markActivityDoneAction, type AgendaState } from "./actions";

/** Boton "Hecha" de un item de agenda. Cada uno es su propia mini-forma. */
export function MarkDoneButton({ activityId }: { activityId: string }) {
  const [, formAction] = useActionState<AgendaState, FormData>(markActivityDoneAction, {});

  return (
    <form action={formAction}>
      <input type="hidden" name="activityId" value={activityId} />
      <SubmitButton />
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" size="sm" disabled={pending}>
      <Check size={13} />
      {pending ? "..." : "Hecha"}
    </Button>
  );
}
