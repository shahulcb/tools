"use client";

import { KeyRound, TriangleAlert } from "lucide-react";
import { useActionState } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { changeAdminPassword, type PasswordState } from "../actions";

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changeAdminPassword, undefined);

  return (
    <form action={action} className="flex max-w-sm flex-col gap-4">
      <Field label="Current password" htmlFor="pw-current">
        <input id="pw-current" name="current" type="password" autoComplete="current-password" required className={`${controlClass} w-full`} />
      </Field>
      <Field label="New password" htmlFor="pw-new">
        <input id="pw-new" name="password" type="password" autoComplete="new-password" required className={`${controlClass} w-full`} />
      </Field>
      <Field label="Type the new password again" htmlFor="pw-confirm">
        <input id="pw-confirm" name="confirm" type="password" autoComplete="new-password" required className={`${controlClass} w-full`} />
      </Field>
      {state?.error && (
        <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.error}
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={pending} className="self-start">
        <KeyRound aria-hidden="true" />
        {pending ? "Changing…" : "Change password and sign out"}
      </Button>
    </form>
  );
}
