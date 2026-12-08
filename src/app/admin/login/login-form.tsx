"use client";

import { LockKeyhole, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { controlClass, Field } from "@/components/tool/controls";
import { Button } from "@/components/ui/button";
import { login, type LoginState } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, undefined);

  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Username" htmlFor="admin-username">
        <input
          id="admin-username"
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
      <Field label="Password" htmlFor="admin-password">
        <input id="admin-password" name="password" type="password" autoComplete="current-password" required className={`${controlClass} w-full`} />
      </Field>
      <Link href="/admin/forgot" className="-mt-1 self-start text-sm text-muted-foreground underline underline-offset-2 hover:no-underline">
        Forgot password?
      </Link>
      {state?.error && (
        <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="h-11 text-base">
        <LockKeyhole aria-hidden="true" />
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
