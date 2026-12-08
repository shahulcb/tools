"use client";

import { CircleCheck, KeyRound, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { recoverAccount, type RecoverState } from "../actions";

export function ForgotForm() {
  const [state, action, pending] = useActionState<RecoverState, FormData>(recoverAccount, undefined);

  if (state && "recoveryCode" in state) {
    return (
      <div className="flex flex-col gap-4">
        <p className="flex items-start gap-2 text-sm font-medium text-success">
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Your password has been changed.
        </p>
        <div className="rounded-xl border border-border bg-subtle p-4">
          <p className="text-xs font-medium text-muted-foreground">Your new recovery code</p>
          <p data-testid="recovery-code" className="mt-1 select-all font-mono text-base font-semibold tracking-wide">
            {state.recoveryCode}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Write it down and keep it safe. It is shown only now, and it is the way back in if you forget your password again.
            The old code no longer works.
          </p>
        </div>
        <Button asChild className="h-11 text-base">
          <Link href="/admin/login">Go to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Username" htmlFor="forgot-username">
        <input
          id="forgot-username"
          name="username"
          defaultValue={state?.username}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          autoFocus
          className={`${controlClass} w-full`}
        />
      </Field>
      <Field label="Recovery code" htmlFor="forgot-code">
        <input
          id="forgot-code"
          name="code"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
          className={`${controlClass} w-full font-mono`}
        />
      </Field>
      <Field label="New password" htmlFor="forgot-password">
        <input id="forgot-password" name="password" type="password" autoComplete="new-password" required className={`${controlClass} w-full`} />
      </Field>
      <Field label="Type it again" htmlFor="forgot-confirm">
        <input id="forgot-confirm" name="confirm" type="password" autoComplete="new-password" required className={`${controlClass} w-full`} />
      </Field>
      {state?.error && (
        <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="h-11 text-base">
        <KeyRound aria-hidden="true" />
        {pending ? "Changing…" : "Set new password"}
      </Button>
    </form>
  );
}
