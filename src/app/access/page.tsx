import { LockKeyhole } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { AccessReason } from "./access-reason";

export const metadata: Metadata = { title: "Open from your main website" };

export default function AccessPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-surface p-8 text-center shadow-sm">
        <span className="flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent-strong">
          <LockKeyhole className="size-6" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-semibold tracking-tight">Open Tools from your main website</h1>
        <Suspense fallback={<p className="text-base text-muted-foreground">&nbsp;</p>}>
          <AccessReason />
        </Suspense>
        <Button asChild className="mt-2 h-11 px-5 text-base">
          {/* /leave redirects to the main website, so a full page load, not client routing. */}
          { }
          <a href="/leave">Go to main website</a>
        </Button>
      </div>
    </main>
  );
}
