import { Suspense, type ReactNode } from "react";

/**
 * What every signed-in admin page waits behind. Its content reads who is signed in, so it can't be prepared in advance;
 * until it arrives the visitor sees a short note on an empty page.
 */
export function AdminPage({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center p-6 text-sm text-muted-foreground">Checking your sign-in…</main>}>
      {children}
    </Suspense>
  );
}
