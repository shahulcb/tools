import { CircleCheck, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { brand } from "@/config/brand";
import { getCurrentAdmin } from "@/lib/admin/auth";
import { FreshOnVisit } from "../fresh-on-visit";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Admin sign in" };

/** Someone already signed in goes straight to the panel. This reads the request, so it waits behind its own boundary. */
async function SkipIfSignedIn() {
  if (await getCurrentAdmin()) redirect("/admin");
  return null;
}

/** Why the visitor is back on this page, when something sent them here on purpose. It reads the address, so it waits behind its own boundary. */
async function Notice({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { notice } = await searchParams;
  if (notice !== "password-changed") return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-subtle p-3 text-sm font-medium text-success">
      <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      Your password was changed and you were signed out. Sign in with the new password.
    </p>
  );
}

export default function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-2xl border border-border bg-surface p-8 shadow-sm">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
            <ShieldCheck className="size-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Admin sign in</h1>
            <p className="mt-1 text-sm text-muted-foreground">{brand.name}</p>
          </div>
        </div>
        <Suspense>
          <SkipIfSignedIn />
        </Suspense>
        <Suspense>
          <Notice searchParams={searchParams} />
        </Suspense>
        <FreshOnVisit>
          <LoginForm />
        </FreshOnVisit>
      </div>
    </main>
  );
}
