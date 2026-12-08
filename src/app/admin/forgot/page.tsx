import { KeyRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/config/brand";
import { FreshOnVisit } from "../fresh-on-visit";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-2xl border border-border bg-surface p-8 shadow-sm">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
            <KeyRound className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Forgot password</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Enter your username and the recovery code you were given when the admin account was made. {brand.name}
            </p>
          </div>
        </div>
        <FreshOnVisit>
          <ForgotForm />
        </FreshOnVisit>
        <Link href="/admin/login" className="text-center text-sm text-muted-foreground underline underline-offset-2 hover:no-underline">
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
