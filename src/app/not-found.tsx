import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold tracking-tight">Page not found</h1>
      <p className="text-sm text-muted-foreground">That tool or page doesn&apos;t exist.</p>
      <Button variant="secondary" asChild>
        <Link href="/">Back to all tools</Link>
      </Button>
    </main>
  );
}
