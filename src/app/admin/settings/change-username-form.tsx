"use client";

import { CircleCheck, TriangleAlert, UserPen } from "lucide-react";
import { useActionState } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { changeUsername, type RenameState } from "../actions";

export function ChangeUsernameForm() {
  const [state, action, pending] = useActionState<RenameState, FormData>(changeUsername, undefined);

  return (
    <form action={action} className="flex max-w-sm flex-col gap-4" key={state?.saved ?? "form"}>
      <Field label="New username" htmlFor="new-username">
        <input
          id="new-username"
          name="username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          className={`${controlClass} w-full`}
        />
      </Field>
      <Field label="Current password" htmlFor="rename-password">
        <input id="rename-password" name="password" type="password" autoComplete="current-password" required className={`${controlClass} w-full`} />
      </Field>
      {state?.error && (
        <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.error}
        </p>
      )}
      {state?.saved && (
        <p role="status" className="flex items-start gap-2 text-sm font-medium text-success">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Username changed to {state.saved}.
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={pending} className="self-start">
        <UserPen aria-hidden="true" />
        {pending ? "Saving…" : "Change username"}
      </Button>
    </form>
  );
}
